// Practice setup overlay shared by the lobby (index.html) and the practice page.
// Picking START navigates to practice.html?level=..&coach=..&color=..
// The coach decides how strong the opponent is (`level`, 1-3), so there is no separate
// difficulty picker.
(function () {
  const COACH_META = {
    ava: {
      name: 'Coach Ava',
      tagline: 'New to chess? Start here.',
      intro: "Hi! I'm Ava. Let's play!",
      color: '#c9407d',
      piece: 'wP',
      level: 1,
    },
    max: {
      name: 'Coach Max',
      tagline: 'Basic terms and strategy.',
      intro: "Hello! I'm Max. Let's work on the basics.",
      color: '#3f72b8',
      piece: 'wR',
      level: 2,
    },
    sage: {
      name: 'Coach Sage',
      tagline: 'Learn why each move works.',
      intro: "Welcome! I'm Sage. Let's learn why each move works.",
      color: '#3c8a5a',
      piece: 'wB',
      level: 2,
    },
    knox: {
      name: 'Coach Knox',
      tagline: 'Advanced openings and tactics.',
      intro: "I'm Knox. Let's sharpen your openings and tactics.",
      color: '#c9751a',
      piece: 'wK',
      level: 3,
    },
  };
  // Links and saved settings from before Blitz was renamed to Knox.
  const COACH_ALIASES = { blitz: 'knox' };
  const COLORS = ['random', 'white', 'black'];
  const SETTINGS_KEY = 'cmg_chess_practice_settings_v1';

  function resolveCoach(key) {
    const resolved = COACH_ALIASES[key] || key;
    return COACH_META[resolved] ? resolved : null;
  }

  function readSettings() {
    try {
      const parsed = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null');
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (_) {
      return {};
    }
  }

  function writeSettings(settings) {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch (_) {}
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  // A colored circle with the coach's piece in it.
  function avatar(key, className) {
    const meta = COACH_META[key];
    const node = el('span', className);
    node.style.background = meta.color;
    const img = el('img');
    img.src = 'assets/images/pieces/merida/' + meta.piece + '.svg';
    img.alt = '';
    node.appendChild(img);
    return node;
  }

  // Fills `modal` with the overlay card. Returns { open(closable), close() }.
  function mount(modal, options) {
    const startUrl = (options && options.startUrl) || 'practice.html';
    const saved = readSettings();
    let coach = resolveCoach(saved.coach) || 'ava';
    let color = COLORS.indexOf(saved.color) >= 0 ? saved.color : 'random';

    const card = el('div', 'ai-modal-card chess-modal-inner practice-modal-card');
    const closeBtn = el('button', 'ai-modal-close', '×');
    closeBtn.type = 'button';
    card.appendChild(closeBtn);
    card.appendChild(el('h2', '', 'PRACTICE MODE'));

    function section(title) {
      const wrap = el('div', 'ai-modal-section');
      wrap.appendChild(el('h3', '', title));
      card.appendChild(wrap);
      return wrap;
    }

    function activate(buttons, isActive) {
      buttons.forEach((btn) => btn.classList.toggle('active', isActive(btn)));
    }

    const coachButtons = Object.keys(COACH_META).map((key) => {
      const meta = COACH_META[key];
      const btn = el('button', 'coach-pick');
      btn.type = 'button';
      btn.dataset.value = key;
      const text = el('span', 'coach-pick-text');
      text.appendChild(el('strong', '', meta.name));
      text.appendChild(el('small', '', meta.tagline));
      btn.appendChild(avatar(key, 'coach-avatar'));
      btn.appendChild(text);
      btn.addEventListener('click', () => {
        coach = key;
        refresh();
      });
      return btn;
    });
    const coachWrap = el('div', 'coach-picker');
    coachButtons.forEach((b) => coachWrap.appendChild(b));
    section('Choose your coach').appendChild(coachWrap);

    // The selected coach says hello.
    const bubble = el('div', 'coach-bubble');
    const bubbleAvatarSlot = el('span', 'coach-bubble-avatar');
    const bubbleText = el('span', 'coach-bubble-text');
    bubble.appendChild(bubbleAvatarSlot);
    bubble.appendChild(bubbleText);
    card.appendChild(bubble);

    const colorButtons = COLORS.map((name) => {
      const btn = el('button', 'ai-color-btn');
      btn.type = 'button';
      btn.dataset.value = name;
      btn.appendChild(el('span', 'ai-color-icon ' + name));
      btn.addEventListener('click', () => {
        color = name;
        refresh();
      });
      return btn;
    });
    const colorWrap = el('div', 'ai-colors');
    colorButtons.forEach((b) => colorWrap.appendChild(b));
    section('Choose your color:').appendChild(colorWrap);

    const startBtn = el('button', 'ai-start-btn', 'START');
    startBtn.type = 'button';
    startBtn.addEventListener('click', () => {
      writeSettings({ coach, color });
      window.location.href =
        startUrl + '?level=' + COACH_META[coach].level + '&coach=' + coach + '&color=' + color;
    });
    card.appendChild(startBtn);

    function refresh() {
      activate(coachButtons, (b) => b.dataset.value === coach);
      activate(colorButtons, (b) => b.dataset.value === color);
      bubbleAvatarSlot.innerHTML = '';
      bubbleAvatarSlot.appendChild(avatar(coach, 'coach-avatar'));
      bubbleText.textContent = '“' + COACH_META[coach].intro + '”';
    }

    let closable = true;
    function close() {
      modal.style.display = 'none';
    }
    function open(canClose) {
      closable = canClose !== false;
      closeBtn.style.display = closable ? '' : 'none';
      refresh();
      modal.style.display = 'flex';
    }
    closeBtn.addEventListener('click', close);
    modal.addEventListener('click', (event) => {
      if (event.target === modal && closable) close();
    });

    modal.appendChild(card);
    refresh();
    return { open, close };
  }

  window.PracticeSetup = { COACH_META, resolveCoach, avatar, mount };
})();
