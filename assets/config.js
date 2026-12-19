(function () {
  var isLocal = /^(localhost|127\.0\.0\.1)$/.test(window.location.hostname);
  var backendOrigin = isLocal ? window.location.origin : 'https://chess1.coolmathgames.com';

  function apiUrl(path) {
    return backendOrigin + (path.charAt(0) === '/' ? path : '/' + path);
  }

  function websocketUrl(path) {
    return apiUrl(path).replace(/^https:/, 'wss:').replace(/^http:/, 'ws:');
  }

  // Exponential backoff with jitter: ~1s, 2s, 4s... up to capMs. Keeps clients that
  // cannot connect from hammering the server and spreads out mass reconnects.
  function reconnectDelay(attempt, capMs) {
    var cap = capMs || 30000;
    var base = Math.min(cap, 1000 * Math.pow(2, Math.max(0, attempt)));
    return Math.min(cap, Math.round(base * (0.75 + Math.random() * 0.5)));
  }

  // ---------------------------------------------------------------------------
  // Transport selection: WebSocket first, HTTP long-polling when WebSockets cannot
  // work (e.g. school web filters that strip the `Upgrade` header). Both transports
  // expose the subset of the WebSocket API the pages use: readyState, send, close and
  // addEventListener('open' | 'message' | 'close' | 'error').
  // ---------------------------------------------------------------------------
  var TRANSPORT_KEY = 'cmg_chess_transport';
  var POLL_PREFERENCE_MS = 30 * 60 * 1000;
  var WS_CONNECT_TIMEOUT_MS = 8000;
  var WS_FAILURES_BEFORE_POLL = 2;
  var wsFailureStreak = 0;

  function readPreference() {
    try {
      var saved = JSON.parse(window.localStorage.getItem(TRANSPORT_KEY) || 'null');
      return saved && saved.mode === 'poll' && Date.now() - saved.ts < POLL_PREFERENCE_MS;
    } catch (_) {
      return false;
    }
  }

  function writePreference(usePoll) {
    try {
      if (usePoll) {
        window.localStorage.setItem(TRANSPORT_KEY, JSON.stringify({ mode: 'poll', ts: Date.now() }));
      } else {
        window.localStorage.removeItem(TRANSPORT_KEY);
      }
    } catch (_) {}
  }

  function forcedTransport() {
    try {
      return new URLSearchParams(window.location.search).get('transport');
    } catch (_) {
      return null;
    }
  }

  function PollSocket() {
    var self = this;
    var listeners = { open: [], message: [], close: [], error: [] };
    var base = apiUrl('/api/rt');
    var sid = null;
    var ack = 0;
    var clientSeq = 0;
    var sendQueue = [];
    var draining = false;
    var finished = false;
    var activePoll = null;

    self.readyState = 0;

    function emit(type, event) {
      (listeners[type] || []).slice().forEach(function (fn) {
        try {
          fn(event);
        } catch (err) {
          // Match WebSocket: one failing listener must not break the others.
          setTimeout(function () {
            throw err;
          });
        }
      });
    }

    function sleep(ms) {
      return new Promise(function (resolve) {
        setTimeout(resolve, ms);
      });
    }

    function finish(code) {
      if (finished) return;
      finished = true;
      self.readyState = 3;
      window.removeEventListener('pagehide', onPageHide);
      if (activePoll) activePoll.abort();
      emit('close', { type: 'close', code: code || 1006 });
    }

    function pollLoop() {
      var errorStreak = 0;
      (function next() {
        if (finished) return;
        var controller = typeof AbortController === 'function' ? new AbortController() : null;
        activePoll = controller;
        var abortTimer = setTimeout(function () {
          if (controller) controller.abort();
        }, 40000);
        fetch(base + '/poll?sid=' + sid + '&ack=' + ack, {
          cache: 'no-store',
          signal: controller ? controller.signal : undefined,
        })
          .then(function (res) {
            if (!res.ok) throw new Error('poll http ' + res.status);
            return res.json();
          })
          .then(function (body) {
            clearTimeout(abortTimer);
            errorStreak = 0;
            var messages = body.m || [];
            for (var i = 0; i < messages.length && !finished; i += 1) {
              // Re-delivered messages (lost response) carry old sequence numbers.
              if (messages[i].s > ack) {
                ack = messages[i].s;
                emit('message', { type: 'message', data: messages[i].d });
              }
            }
            if (body.c) {
              finish(1006);
              return;
            }
            next();
          })
          .catch(function () {
            clearTimeout(abortTimer);
            if (finished) return;
            errorStreak += 1;
            if (errorStreak >= 4) {
              finish(1006);
              return;
            }
            sleep(Math.min(5000, 500 * Math.pow(2, errorStreak))).then(next);
          });
      })();
    }

    function drain() {
      if (draining) return;
      draining = true;
      (function next(attempt) {
        if (finished || !sendQueue.length) {
          draining = false;
          return;
        }
        var item = sendQueue[0];
        fetch(base + '/send?sid=' + sid + '&n=' + item.n, {
          method: 'POST',
          // text/plain keeps this a CORS "simple request" (no preflight round trip).
          headers: { 'Content-Type': 'text/plain' },
          body: item.data,
        })
          .then(function (res) {
            if (!res.ok) throw new Error('send http ' + res.status);
            return res.json();
          })
          .then(function (body) {
            if (body.c) {
              draining = false;
              finish(1006);
              return;
            }
            sendQueue.shift();
            next(0);
          })
          .catch(function () {
            if (finished) {
              draining = false;
              return;
            }
            if (attempt >= 3) {
              draining = false;
              finish(1006);
              return;
            }
            // Same sequence number on retry so the server can drop a duplicate.
            sleep(400 * (attempt + 1)).then(function () {
              next(attempt + 1);
            });
          });
      })(0);
    }

    self.addEventListener = function (type, fn) {
      if (listeners[type]) listeners[type].push(fn);
    };

    self.send = function (data) {
      if (self.readyState !== 1) return;
      clientSeq += 1;
      sendQueue.push({ n: clientSeq, data: String(data) });
      drain();
    };

    self.close = function () {
      if (finished) return;
      var closingSid = sid;
      finished = true;
      self.readyState = 3;
      window.removeEventListener('pagehide', onPageHide);
      if (activePoll) activePoll.abort();
      if (closingSid) {
        try {
          fetch(base + '/close?sid=' + closingSid, { method: 'POST', keepalive: true });
        } catch (_) {}
      }
      setTimeout(function () {
        emit('close', { type: 'close', code: 1000 });
      });
    };

    // Release the session promptly when the page goes away (like a WebSocket would),
    // so the server does not wait for the idle timeout during page-to-page handoffs.
    function onPageHide() {
      if (sid && !finished && navigator.sendBeacon) {
        try {
          navigator.sendBeacon(base + '/close?sid=' + sid);
        } catch (_) {}
      }
    }
    window.addEventListener('pagehide', onPageHide);

    fetch(base + '/open', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: '' })
      .then(function (res) {
        if (!res.ok) throw new Error('open http ' + res.status);
        return res.json();
      })
      .then(function (body) {
        if (finished) return;
        sid = body.sid;
        self.readyState = 1;
        // Reaching the server over plain HTTP while WebSockets keep failing is the
        // signature of a WebSocket-hostile network: remember it for later pages.
        writePreference(true);
        emit('open', { type: 'open' });
        pollLoop();
      })
      .catch(function () {
        // The server itself is unreachable, not just WebSockets: go back to probing them.
        wsFailureStreak = 0;
        if (finished) return;
        finished = true;
        self.readyState = 3;
        window.removeEventListener('pagehide', onPageHide);
        emit('error', { type: 'error' });
        emit('close', { type: 'close', code: 1006 });
      });
  }

  function createSocket(path) {
    var forced = forcedTransport();
    var usePoll =
      typeof WebSocket === 'undefined' ||
      forced === 'poll' ||
      (forced !== 'ws' && (readPreference() || wsFailureStreak >= WS_FAILURES_BEFORE_POLL));
    if (usePoll) return new PollSocket();

    var ws = new WebSocket(websocketUrl(path));
    var opened = false;
    var connectTimer = setTimeout(function () {
      if (!opened) {
        try {
          ws.close();
        } catch (_) {}
      }
    }, WS_CONNECT_TIMEOUT_MS);
    ws.addEventListener('open', function () {
      opened = true;
      clearTimeout(connectTimer);
      wsFailureStreak = 0;
      writePreference(false);
    });
    ws.addEventListener('close', function () {
      clearTimeout(connectTimer);
      if (!opened) wsFailureStreak += 1;
    });
    return ws;
  }

  window.ChessRuntime = Object.freeze({
    reconnectDelay: reconnectDelay,
    createSocket: createSocket,
    backendOrigin: backendOrigin,
    apiUrl: apiUrl,
    websocketUrl: websocketUrl,
  });
})();
