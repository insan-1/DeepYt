'use strict';

/**
 * DeepYt — "Önerileri Göster" (Reveal Box) Kutuları
 * Ana sayfa, yan menü ve video sonu gizlendiğinde isteğe bağlı açma kutusu sunar.
 */
(function initRevealBoxes(global) {
  const DeepYt = (global.DeepYt = global.DeepYt || {});
  const dismissedIds = new Set();

  const CONFIGS = [
    {
      id: 'dyt_homepage_reveal_box',
      parentSelector: 'ytd-page-manager',
      hideKey: 'hide_homepage',
      revealKey: 'reveal_homepage',
      labelKey: 'revealHomepage',
      page: 'home',
    },
    {
      id: 'dyt_sidebar_reveal_box',
      parentSelector: '#secondary-inner',
      hideKey: 'hide_sidebar_suggestions',
      revealKey: 'reveal_sidebar_suggestions',
      labelKey: 'revealSidebar',
      page: 'watch',
    },
    {
      id: 'dyt_end_of_video_reveal_box',
      parentSelector: '#movie_player',
      hideKey: 'hide_end_of_video',
      revealKey: 'reveal_end_of_video',
      labelKey: 'revealEndOfVideo',
      page: 'watch',
    },
  ];

  function createBox(cfg, lang) {
    const box = document.createElement('div');
    box.id = cfg.id;
    box.className = 'dyt-reveal-box';
    box.style.cssText = [
      'display:flex',
      'align-items:center',
      'gap:10px',
      'width:fit-content',
      'margin:48px auto 16px',
      'padding:10px 16px',
      'border-radius:10px',
      'background:rgba(128,128,128,0.14)',
      'color:var(--yt-spec-text-primary, #f1f1f1)',
      'font-size:13px',
      'font-family:Roboto,Arial,sans-serif',
      'z-index:20',
      'position:relative',
    ].join(';');

    const showBtn = document.createElement('button');
    showBtn.type = 'button';
    showBtn.textContent = DeepYt.t ? DeepYt.t(cfg.labelKey, lang) : cfg.labelKey;
    showBtn.style.cssText = [
      'background:none',
      'border:none',
      'color:inherit',
      'font-weight:600',
      'cursor:pointer',
      'padding:0',
      'text-decoration:underline',
    ].join(';');
    showBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (DeepYt.bootstrap) {
        DeepYt.bootstrap.setTransientAttr(cfg.hideKey, 'false');
      }
      box.remove();
    });

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.textContent = '✕';
    closeBtn.title = DeepYt.t ? DeepYt.t('revealHideAgain', lang) : '✕';
    closeBtn.style.cssText = [
      'background:none',
      'border:none',
      'color:inherit',
      'opacity:0.65',
      'cursor:pointer',
      'font-size:13px',
      'padding:0 2px',
    ].join(';');
    closeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      dismissedIds.add(cfg.id);
      box.remove();
    });

    box.appendChild(showBtn);
    box.appendChild(closeBtn);
    return box;
  }

  function run({ state, context } = {}) {
    const cfg = state || DeepYt.state || {};
    const lang = cfg.language || 'tr';
    const enabled = cfg.global_enable === true;

    for (const item of CONFIGS) {
      const existing = document.getElementById(item.id);
      const attrStillHidden =
        document.documentElement.getAttribute('data-dyt-' + item.hideKey) === 'true';
      const shouldShow =
        enabled &&
        cfg[item.hideKey] === true &&
        cfg[item.revealKey] === true &&
        attrStillHidden &&
        !dismissedIds.has(item.id) &&
        context &&
        context.page === item.page;

      if (!shouldShow) {
        if (existing) existing.remove();
        continue;
      }

      if (existing) continue;
      const parent = document.querySelector(item.parentSelector);
      if (parent) {
        parent.prepend(createBox(item, lang));
      }
    }
  }

  DeepYt.modules = DeepYt.modules || {};
  DeepYt.modules.revealBoxes = { run };
})(globalThis);
