'use strict';

/**
 * DeepYt — Çok Dilli (TR + EN) Dinamik DOM İşaretleyici
 * Saf CSS kurallarının hedefleyebilmesi için öğelere data-dyt-* öznitelikleri işler.
 */
(function initDomMarkers(global) {
  const DeepYt = (global.DeepYt = global.DeepYt || {});

  let processedCards = new WeakSet();
  let processedSections = new WeakSet();

  const CARD_SELECTORS = [
    'ytd-rich-item-renderer',
    'ytd-video-renderer',
    'ytd-grid-video-renderer',
    'ytd-compact-video-renderer',
    'yt-lockup-view-model',
    'ytm-video-with-context-renderer',
    'ytm-rich-item-renderer',
  ].join(', ');

  function matchesKw(text, listKey) {
    return DeepYt.matchesKeywordList ? DeepYt.matchesKeywordList(text, listKey) : false;
  }

  function parsePercentFromStyle(el) {
    if (!el) return 0;
    const styleWidth = el.style && el.style.width ? el.style.width : '';
    const m = styleWidth.match(/([\d.]+)%/);
    if (m) return parseFloat(m[1]);
    return 0;
  }

  function markCards(state, context, force) {
    const threshold = Number(state.watched_threshold) || 80;
    const cards = document.querySelectorAll(CARD_SELECTORS);

    for (let i = 0; i < cards.length; i++) {
      const card = cards[i];
      if (!force && processedCards.has(card)) continue;
      processedCards.add(card);

      // Shorts kartı
      if (!card.hasAttribute('data-dyt-is-short')) {
        const shortLink = card.querySelector('a[href*="/shorts/"]');
        const isShortModel = Boolean(card.closest('ytm-shorts-lockup-view-model'));
        if (shortLink || isShortModel) {
          card.setAttribute('data-dyt-is-short', 'true');
        }
      }

      // Playables kartı
      if (!card.hasAttribute('data-dyt-is-playable')) {
        const playableLink = card.querySelector('a[href*="/playables"]');
        if (playableLink) {
          card.setAttribute('data-dyt-is-playable', 'true');
        }
      }

      // Rozetler & Metinler (Üyelere Özel, Canlı, Yaklaşan, İlk Gösterim, VOD)
      const badgeEls = card.querySelectorAll(
        'ytd-badge-supported-renderer, .badge-style-type-members-only, .badge-style-type-live-now-alternate, .yt-badge-shape__text, #metadata-line span'
      );
      let isMembers = false;
      let badgeType = '';
      let isVod = false;

      for (let j = 0; j < badgeEls.length; j++) {
        const txt = badgeEls[j].textContent || '';
        if (!txt.trim()) continue;
        if (!isMembers && matchesKw(txt, 'membersOnly')) isMembers = true;
        if (!badgeType && matchesKw(txt, 'live')) badgeType = 'live';
        else if (!badgeType && matchesKw(txt, 'upcoming')) badgeType = 'upcoming';
        else if (!badgeType && matchesKw(txt, 'premiere')) badgeType = 'premiere';
        if (!isVod && matchesKw(txt, 'vod')) isVod = true;
      }

      if (isMembers) card.setAttribute('data-dyt-members-only', 'true');
      if (badgeType) card.setAttribute('data-dyt-badge', badgeType);
      if (isVod) card.setAttribute('data-dyt-is-vod', 'true');

      // İzlenme çubuğu (%80+)
      if (state.watched_filter_mode && state.watched_filter_mode !== 'off') {
        const progressEl = card.querySelector(
          '#progress.ytd-thumbnail-overlay-resume-playback-renderer, .ytThumbnailOverlayProgressBarHostWatchedProgressBarSegment'
        );
        const pct = parsePercentFromStyle(progressEl);
        if (pct >= threshold) {
          card.setAttribute('data-dyt-watched', 'true');
        } else if (card.hasAttribute('data-dyt-watched')) {
          card.removeAttribute('data-dyt-watched');
        }
      }

      // Ana sayfa ilk satır dışı işaretleme
      if (context && context.page === 'home' && state.hide_all_but_first_row) {
        const row = card.closest('ytd-rich-grid-row');
        if (row) {
          const allRows = row.parentElement
            ? Array.from(row.parentElement.children).filter((el) => el.tagName === 'YTD-RICH-GRID-ROW')
            : [];
          if (allRows.length > 0 && allRows.indexOf(row) > 0) {
            card.setAttribute('data-dyt-hidden-row', 'true');
          }
        }
      }
    }
  }

  function markSections(state, context, force) {
    // Rich sections (Shorts, Playables, En Alakalı)
    const richSections = document.querySelectorAll('ytd-rich-section-renderer');
    for (let i = 0; i < richSections.length; i++) {
      const sec = richSections[i];
      if (!force && processedSections.has(sec)) continue;
      processedSections.add(sec);
      const titleEl = sec.querySelector('#title, #title-text, h2');
      const title = titleEl ? titleEl.textContent : '';
      if (matchesKw(title, 'shorts') || sec.querySelector('ytd-rich-shelf-renderer[is-shorts], ytm-shorts-lockup-view-model')) {
        sec.setAttribute('data-dyt-is-short', 'true');
      }
      if (matchesKw(title, 'playables') || sec.querySelector('a[href*="/playables"]')) {
        sec.setAttribute('data-dyt-is-playable', 'true');
      }
      if (matchesKw(title, 'mostRelevant')) {
        sec.setAttribute('data-dyt-most-relevant', 'true');
      }
    }

    // Arama ekstra rafları ("Sizin İçin / For You", "Trendler", "Kullanıcılar bunları da izledi", vb.)
    if (context && context.page === 'search') {
      const shelves = document.querySelectorAll('ytd-search ytd-shelf-renderer');
      for (let i = 0; i < shelves.length; i++) {
        const shelf = shelves[i];
        if (!force && processedSections.has(shelf)) continue;
        processedSections.add(shelf);
        const titleEl = shelf.querySelector('#title, h2');
        const title = titleEl ? titleEl.textContent : '';
        if (matchesKw(title, 'searchExtraShelves')) {
          shelf.setAttribute('data-dyt-extra-shelf', 'true');
        }
      }
    }

    // Kanal sayfası "Sizin İçin / For You" bölümü
    if (context && context.page === 'channel') {
      const channelShelves = document.querySelectorAll(
        'ytd-browse[page-subtype="channels"] ytd-shelf-renderer, ytd-browse[page-subtype="channels"] ytd-item-section-renderer'
      );
      for (let i = 0; i < channelShelves.length; i++) {
        const shelf = channelShelves[i];
        if (!force && processedSections.has(shelf)) continue;
        processedSections.add(shelf);
        const titleEl = shelf.querySelector('#title, #title-text, h2');
        if (titleEl && matchesKw(titleEl.textContent, 'channelForYou')) {
          shelf.setAttribute('data-dyt-channel-for-you', 'true');
        }
      }
    }

    // Yorum zaman damgası kontrolü
    if (state.hide_non_timestamp_comments) {
      const comments = document.querySelectorAll('ytd-comment-thread-renderer');
      for (let i = 0; i < comments.length; i++) {
        const c = comments[i];
        if (!force && processedSections.has(c)) continue;
        processedSections.add(c);
        if (!c.hasAttribute('data-dyt-timestamp-comment')) {
          if (c.querySelector('#content-text a[href*="t="]')) {
            c.setAttribute('data-dyt-timestamp-comment', 'true');
          }
        }
      }
    }

    // Yan menü ekstra etiketler (ilk "Tümü/All" hariç)
    if (state.hide_extra_sidebar_tags && context && context.page === 'watch') {
      const chips = document.querySelectorAll('#secondary yt-chip-cloud-chip-renderer');
      for (let i = 1; i < chips.length; i++) {
        chips[i].setAttribute('data-dyt-hide-chip', 'true');
      }
    }
  }

  const GEAR_MAP = [
    ['stable-volume', 'gearStableVolume'],
    ['volume-boost', 'gearVolumeBoost'],
    ['ambient', 'gearAmbient'],
    ['annotations', 'gearAnnotations'],
    ['audio-track', 'gearAudioTrack'],
    ['subtitles', 'gearSubtitles'],
    ['sleep-timer', 'gearSleepTimer'],
    ['speed', 'gearSpeed'],
    ['quality', 'gearQuality'],
  ];

  const ACTION_PATTERNS = [
    ['thanks', /^(?:süper\s+teşekkür|teşekkürler|super\s+thanks|thanks)$/i],
    ['save', /^(?:kaydet|save|oynatma\s+listesine\s+kaydet|save\s+to\s+playlist)$/i],
    ['report', /^(?:bildir|report|videoyu\s+bildir|report\s+video)$/i],
    ['clip', /^(?:klip|clip|klip\s+oluştur|create\s+clip)$/i],
    ['ask', /^(?:sor|ask|youtube'a\s+sor|ask\s+about\s+this\s+video|yapay\s+zeka)$/i],
  ];

  function classifyActionLabel(raw) {
    const clean = String(raw || '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!clean || clean.length > 60) return '';
    for (let i = 0; i < ACTION_PATTERNS.length; i++) {
      if (ACTION_PATTERNS[i][1].test(clean)) return ACTION_PATTERNS[i][0];
    }
    // aria-label içinde "Klip oluştur" / "Teşekkürler" gibi ek ifadeler
    const lower = clean.toLocaleLowerCase('tr-TR');
    if (lower.includes('süper teşekkür') || lower.includes('super thanks')) return 'thanks';
    if (/\b(?:teşekkürler|thanks)\b/i.test(lower)) return 'thanks';
    if (/\b(?:bildir|report)\b/i.test(lower)) return 'report';
    if (/\b(?:klip|clip)\b/i.test(lower)) return 'clip';
    if (/\b(?:kaydet|save)\b/i.test(lower) && !lower.includes('taslak')) return 'save';
    if (/\b(?:sor|ask)\b/i.test(lower) && lower.length <= 24) return 'ask';
    return '';
  }

  function isMenuVisible(el) {
    if (!el) return false;
    if (el.hidden === true) return false;
    if (el.style && el.style.display === 'none') return false;
    if ('offsetParent' in el && el.offsetParent === null) return false;
    if (typeof global.getComputedStyle === 'function') {
      const style = global.getComputedStyle(el);
      if (style && (style.display === 'none' || style.visibility === 'hidden')) {
        return false;
      }
    }
    return true;
  }

  function markGearMenuItems(root) {
    const scope = root && typeof root.querySelectorAll === 'function' ? root : document;
    const menu =
      scope !== document && scope.classList && scope.classList.contains('ytp-settings-menu')
        ? scope
        : scope.querySelector
          ? scope.querySelector('.ytp-settings-menu')
          : null;
    if (!menu || !isMenuVisible(menu)) return;

    const items = menu.querySelectorAll('.ytp-menuitem');
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const labelEl = item.querySelector('.ytp-menuitem-label');
      const txt = labelEl ? labelEl.textContent : item.textContent || '';
      if (!txt.trim()) continue;
      for (let j = 0; j < GEAR_MAP.length; j++) {
        const [attrVal, kwKey] = GEAR_MAP[j];
        if (matchesKw(txt, kwKey)) {
          if (item.getAttribute('data-dyt-gear-item') !== attrVal) {
            item.setAttribute('data-dyt-gear-item', attrVal);
          }
          break;
        }
      }
    }
  }

  function markActionButtons(scope) {
    const actionBtns = scope.querySelectorAll(
      '#actions yt-button-view-model, #actions ytd-button-renderer, #top-level-buttons-computed yt-button-view-model, #top-level-buttons-computed ytd-button-renderer, #flexible-item-buttons yt-button-view-model, #flexible-item-buttons ytd-button-renderer'
    );
    for (let i = 0; i < actionBtns.length; i++) {
      const wrap = actionBtns[i];
      if (wrap.hasAttribute('data-dyt-action-item')) continue;
      const innerBtn = wrap.querySelector('button, a');
      const label =
        (innerBtn && (innerBtn.getAttribute('aria-label') || innerBtn.textContent)) ||
        wrap.textContent ||
        '';
      const kind = classifyActionLabel(label);
      if (kind) {
        wrap.setAttribute('data-dyt-action-item', kind);
      }
    }
  }

  function markPopupMenuItems(scope) {
    const popups =
      scope !== document &&
      scope.tagName &&
      (scope.tagName === 'YTD-MENU-POPUP-RENDERER' || scope.tagName === 'YT-SHEET-VIEW-MODEL')
        ? [scope]
        : scope.querySelectorAll('ytd-menu-popup-renderer, yt-sheet-view-model');

    for (let p = 0; p < popups.length; p++) {
      const popup = popups[p];
      if (!isMenuVisible(popup)) continue;
      const popupItems = popup.querySelectorAll(
        'ytd-menu-service-item-renderer, ytd-menu-navigation-item-renderer, tp-yt-paper-item, yt-list-item-view-model'
      );
      for (let i = 0; i < popupItems.length; i++) {
        const item = popupItems[i];
        const txtEl = item.querySelector('yt-formatted-string, .yt-list-item-view-model__title, span');
        const label = (txtEl ? txtEl.textContent : item.textContent) || '';
        const kind = classifyActionLabel(label);
        if (kind && item.getAttribute('data-dyt-action-item') !== kind) {
          item.setAttribute('data-dyt-action-item', kind);
        }
      }
    }
  }

  function markActionMenuAndButtons(root, { includeActions = true, includePopup = true } = {}) {
    const scope = root && typeof root.querySelectorAll === 'function' ? root : document;
    if (includeActions) {
      markActionButtons(scope);
    }
    if (includePopup) {
      markPopupMenuItems(scope);
    }
  }

  function filterMenuNode(node) {
    if (!node || node.nodeType !== 1) return;
    const gearMenu =
      node.classList && node.classList.contains('ytp-settings-menu')
        ? node
        : node.closest
          ? node.closest('.ytp-settings-menu')
          : null;
    if (gearMenu && isMenuVisible(gearMenu)) {
      markGearMenuItems(gearMenu);
    }

    const tag = node.tagName;
    const popupMenu =
      tag === 'YTD-MENU-POPUP-RENDERER' || tag === 'YT-SHEET-VIEW-MODEL'
        ? node
        : node.closest
          ? node.closest('ytd-menu-popup-renderer, yt-sheet-view-model')
          : null;
    if (popupMenu && isMenuVisible(popupMenu)) {
      markPopupMenuItems(popupMenu);
    }

    if (
      tag === 'YT-BUTTON-VIEW-MODEL' ||
      tag === 'YTD-BUTTON-RENDERER' ||
      (node.closest && node.closest('#actions'))
    ) {
      const actionsRoot = node.closest ? node.closest('#actions') || node : node;
      markActionButtons(actionsRoot);
    }
  }

  function run({ state, context, force } = {}) {
    const cfg = state || DeepYt.state || {};
    if (cfg.global_enable !== true) return;
    if (force) {
      processedCards = new WeakSet();
      processedSections = new WeakSet();
    }
    markCards(cfg, context, Boolean(force));
    markSections(cfg, context, Boolean(force));
    // Dişli ve üç nokta menüleri yalnızca gerçekten açık/görünür olduklarında taranır
    markGearMenuItems(document);
    markActionMenuAndButtons(document, {
      includeActions: Boolean(force || (context && context.page === 'watch')),
      includePopup: true,
    });
  }

  DeepYt.modules = DeepYt.modules || {};
  DeepYt.modules.domMarkers = { run, filterMenuNode, classifyActionLabel };
})(globalThis);
