(function () {
  function readParams() {
    const levelParam =
      typeof window.getUrlParameter === 'function'
        ? window.getUrlParameter('level')
        : null;
    const colorParam =
      typeof window.getUrlParameter === 'function'
        ? window.getUrlParameter('color')
        : null;

    const level = levelParam ? Number.parseInt(levelParam, 10) : 1;
    let color = colorParam || 'white';
    if (color === 'random') {
      color = Math.random() <= 0.5 ? 'white' : 'black';
    }
    return {
      level: Number.isFinite(level) && level > 0 ? level : 1,
      color,
    };
  }

  function start(options) {
    const level = options && options.level ? options.level : 1;
    const color = options && options.color ? options.color : 'white';

    window.AI_LEVEL = level;
    window.playerColor = color;

    if (typeof window.setupGame === 'function') {
      window.setupGame(window.AI_LEVEL, window.playerColor);
    }
    if (typeof window.bindAiRailControls === 'function') {
      window.bindAiRailControls();
    }
  }

  function startFromUrl() {
    start(readParams());
  }

  window.PlayAiCore = {
    start,
    startFromUrl,
  };
})();
