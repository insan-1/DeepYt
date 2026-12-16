'use strict';

/**
 * DeepYt — Engelli Kelimeler/Regex, Kanal Engelleme (Arama Kanal Kartları Dahil) & Hover Butonu
 * WeakSet önbelleği ile zaten işlenmiş kartları tekrar taramaz.
 */
(function initFilters(global) {
  const DeepYt = (global.DeepYt = global.DeepYt || {});

  const ITEM_SELECTOR = [
    'ytd-channel-renderer',
    'ytd-rich-item-renderer',
    'yt-lockup-view-model',
    'ytm-shorts-lockup-view-model',
    'ytd-video-renderer',
    'ytd-watch-card-compact-video-renderer',
    'ytd-compact-video-renderer',
    'ytd-grid-video-renderer',
    'ytm-rich-item-renderer',
    'ytm-video-with-context-renderer',
    'ytm-compact-video-renderer',
  ].join(', ');

  const TITLE_SELECTOR = [
    '.ytLockupMetadataViewModelTitle',
    '.shortsLockupViewModelHostMetadataTitle',
    '#video-title',
    '#metadata-container #title',
    'yt-formatted-string.title',
    '.media-item-headline',
    '.YtmCompactMediaItemHeadline',
  ].join(', ');

  const SHELF_SELECTOR = [
    'ytd-shelf-renderer',
    'ytd-rich-shelf-renderer',
    'ytd-horizontal-card-list-renderer',
  ].join(', ');

  const SHELF_TITLE_SELECTOR = [
    '#title',
    '#title-text',
    'yt-formatted-string#title',
    'h2',
    '.yt-shelf-header-layout__title',
  ].join(', ');

  const MAX_REGEX_LEN = 200;
  const MAX_KEYWORD_RULES = 500;

  let cachedKeywordsRef = null;
  let compiledMatchers = [];
  let cachedBlockedRef = null;
  let cachedBlockedSet = new Set();
  let cachedBlockedTerms = [];
  let processedCards = new WeakSet();

  function normToken(raw) {
    return String(raw || '')
      .trim()
      .replace(/^https?:\/\/(?:www\.|m\.)?youtube\.com\//i, '')
      .replace(/^\/+/, '')
      .replace(/^@+/, '')
      .split(/[/?#]/)[0]
      .trim()
      .toLocaleLowerCase('tr-TR');
  }

  function hasNestedQuantifier(pattern) {
    const stack = [{ hasQuantifier: false }];
    let inCharClass = false;
    let prevWasQuantifier = false;

    for (let i = 0; i < pattern.length; i++) {
      const ch = pattern[i];
      if (ch === '\\') {
        i += 1;
        prevWasQuantifier = false;
        continue;
      }
      if (inCharClass) {
        if (ch === ']') inCharClass = false;
        continue;
      }
      if (ch === '[') {
        inCharClass = true;
        prevWasQuantifier = false;
        continue;
      }
      if (ch === '(') {
        stack.push({ hasQuantifier: false });
        prevWasQuantifier = false;
        continue;
      }
      if (ch === ')') {
        const frame = stack.length > 1 ? stack.pop() : { hasQuantifier: false };
        const next = pattern[i + 1];
        const isGroupQuantified =
          next === '+' || next === '*' || next === '?' || next === '{';
        if (isGroupQuantified) {
          if (frame.hasQuantifier) return true;
          stack[stack.length - 1].hasQuantifier = true;
        } else if (frame.hasQuantifier) {
          stack[stack.length - 1].hasQuantifier = true;
        }
        prevWasQuantifier = false;
        continue;
      }
      if (ch === '+' || ch === '*') {
        if (prevWasQuantifier) return true;
        stack[stack.length - 1].hasQuantifier = true;
        prevWasQuantifier = true;
        continue;
      }
      if (ch === '?') {
        // '+' veya '*' sonrası '?' tembel nicelikleyicidir (ör. +?), tek başına iç içe sayılmaz
        prevWasQuantifier = false;
        continue;
      }
      if (ch === '{' && /^\{\d+(?:,\d*)?\}/.test(pattern.slice(i))) {
        if (prevWasQuantifier) return true;
        stack[stack.length - 1].hasQuantifier = true;
        prevWasQuantifier = true;
        continue;
      }
      prevWasQuantifier = false;
    }
    return false;
  }

  function isSafeRegexPattern(pattern) {
    if (!pattern || pattern.length > MAX_REGEX_LEN) return false;
    return !hasNestedQuantifier(pattern);
  }

  function compileKeywords(list) {
    if (list === cachedKeywordsRef) return compiledMatchers;
    cachedKeywordsRef = list;
    compiledMatchers = [];

    if (!Array.isArray(list)) return compiledMatchers;
    const limit = Math.min(list.length, MAX_KEYWORD_RULES);
    for (let i = 0; i < limit; i++) {
      const entry = String(list[i] || '').trim();
      if (!entry) continue;
      if (entry.startsWith('/') && entry.lastIndexOf('/') > 0) {
        const lastSlash = entry.lastIndexOf('/');
        const pattern = entry.slice(1, lastSlash);
        const flags = entry.slice(lastSlash + 1) || 'i';
        if (isSafeRegexPattern(pattern)) {
          try {
            compiledMatchers.push({ type: 'regex', re: new RegExp(pattern, flags) });
            continue;
          } catch {
            // Hatalı regex düz metne düşer
          }
        }
      }
      compiledMatchers.push({
        type: 'text',
        needle: entry.toLocaleLowerCase('tr-TR'),
      });
    }
    return compiledMatchers;
  }

  function extractChannelInfo(card) {
    let handle = '';
    let channelId = '';
    let name = '';
    const tokens = new Set();

    const links = card.querySelectorAll('a[href*="/@"], a[href*="/channel/"]');
    for (let i = 0; i < links.length; i++) {
      const href = links[i].getAttribute('href') || '';
      if (href.includes('/@')) {
        const rawHandle = '@' + href.split('/@')[1].split(/[/?#]/)[0];
        if (!handle) handle = rawHandle;
        tokens.add(normToken(rawHandle));
        if (links[i].textContent) {
          const t = links[i].textContent.trim();
          if (!name) name = t;
          tokens.add(normToken(t));
        }
      } else if (href.includes('/channel/')) {
        const cid = href.split('/channel/')[1].split(/[/?#]/)[0];
        if (!channelId) channelId = cid;
        tokens.add(cid.toLocaleLowerCase('tr-TR'));
        if (links[i].textContent) {
          const t = links[i].textContent.trim();
          if (!name) name = t;
          tokens.add(normToken(t));
        }
      }
    }

    const nameEls = card.querySelectorAll(
      '#channel-name yt-formatted-string, ytd-channel-name yt-formatted-string, #channel-title yt-formatted-string, #text.ytd-channel-name, .ytContentMetadataViewModelMetadataRow a, .yt-core-attributed-string'
    );
    for (let i = 0; i < nameEls.length; i++) {
      const txt = (nameEls[i].textContent || '').trim();
      if (!txt || txt.length > 80) continue;
      if (!name) name = txt;
      tokens.add(normToken(txt));
    }

    return { handle, channelId, name, tokens };
  }

  function getBlockedChannelData(list) {
    if (list === cachedBlockedRef) {
      return { set: cachedBlockedSet, terms: cachedBlockedTerms };
    }
    cachedBlockedRef = list;
    const set = new Set();
    const terms = [];
    const seenTerms = new Set();

    if (Array.isArray(list)) {
      for (const item of list) {
        const tok = normToken(item);
        if (tok) {
          set.add(tok);
          if (tok.length >= 2 && !seenTerms.has(tok)) {
            seenTerms.add(tok);
            terms.push(tok);
          }
        }
        const rawLower = String(item || '').trim().toLocaleLowerCase('tr-TR');
        if (rawLower) {
          set.add(rawLower);
          const cleanTerm = rawLower.replace(/^@+/, '').trim();
          if (cleanTerm.length >= 2 && !seenTerms.has(cleanTerm)) {
            seenTerms.add(cleanTerm);
            terms.push(cleanTerm);
          }
        }
      }
    }

    cachedBlockedSet = set;
    cachedBlockedTerms = terms;
    return { set, terms };
  }

  function neutralizeBlockedCard(el) {
    if (!el || el.nodeType !== 1) return;
    if ('inert' in el) el.inert = true;
    const videos = el.querySelectorAll('video');
    for (let i = 0; i < videos.length; i++) {
      const v = videos[i];
      try {
        if (!v.paused) v.pause();
        if (v.preload !== 'none') v.preload = 'none';
      } catch {
        // yoksay
      }
    }
  }

  function restoreBlockedCard(el) {
    if (!el || el.nodeType !== 1) return;
    if ('inert' in el && el.inert) el.inert = false;
  }

  function isCardBlockedAttr(card) {
    return (
      card.getAttribute('data-dyt-blocked') === 'true' ||
      card.getAttribute('data-dyt-channel-blocked') === 'true' ||
      card.getAttribute('data-dyt-keyword-blocked') === 'true'
    );
  }

  function isShelfTitleBlocked(shelf, blockedTerms) {
    if (!blockedTerms || blockedTerms.length === 0) return false;
    const titleEl = shelf.querySelector(SHELF_TITLE_SELECTOR);
    if (!titleEl) return false;
    const text = (titleEl.textContent || '').trim().toLocaleLowerCase('tr-TR');
    if (!text) return false;

    for (let i = 0; i < blockedTerms.length; i++) {
      const term = blockedTerms[i];
      if (!term) continue;
      const idx = text.indexOf(term);
      if (idx === -1) continue;
      // Kelime sınırını kontrol et ki kısa isimler alakasız kelimeleri yakalamasın
      const before = idx === 0 ? ' ' : text[idx - 1];
      const after = idx + term.length >= text.length ? ' ' : text[idx + term.length];
      const boundaryRe = /[\s.,:;!?'"()[\]{}\-–—/\\|@#]/;
      if (boundaryRe.test(before) && boundaryRe.test(after)) {
        return true;
      }
    }
    return false;
  }

  function evaluateShelf(shelf, blockedTerms, chEnabled, kwEnabled) {
    if (!shelf || shelf.nodeType !== 1) return;
    if (!chEnabled && !kwEnabled) {
      shelf.removeAttribute('data-dyt-blocked');
      restoreBlockedCard(shelf);
      return;
    }

    if (chEnabled && isShelfTitleBlocked(shelf, blockedTerms)) {
      shelf.setAttribute('data-dyt-blocked', 'true');
      neutralizeBlockedCard(shelf);
      return;
    }

    const cards = shelf.querySelectorAll(ITEM_SELECTOR);
    let totalCards = 0;
    let blockedCards = 0;
    for (let i = 0; i < cards.length; i++) {
      const c = cards[i];
      if (c.parentElement && c.parentElement.closest(ITEM_SELECTOR)) continue;
      totalCards += 1;
      if (isCardBlockedAttr(c)) blockedCards += 1;
    }

    if (totalCards > 0 && blockedCards === totalCards) {
      shelf.setAttribute('data-dyt-blocked', 'true');
      neutralizeBlockedCard(shelf);
    } else if (shelf.hasAttribute('data-dyt-blocked')) {
      shelf.removeAttribute('data-dyt-blocked');
      restoreBlockedCard(shelf);
    }
  }

  function evaluateCard(card, { kwEnabled, chEnabled, matchers, blockedSet }) {
    let isKwBlocked = false;
    if (kwEnabled && matchers.length > 0) {
      const titleEl = card.querySelector(TITLE_SELECTOR);
      const titleText = titleEl ? titleEl.textContent.trim() : '';
      const lowerTitle = titleText.toLocaleLowerCase('tr-TR');
      isKwBlocked = matchers.some((m) =>
        m.type === 'regex' ? m.re.test(titleText) : lowerTitle.includes(m.needle)
      );
      if (isKwBlocked) card.setAttribute('data-dyt-keyword-blocked', 'true');
      else card.removeAttribute('data-dyt-keyword-blocked');
    } else if (card.hasAttribute('data-dyt-keyword-blocked')) {
      card.removeAttribute('data-dyt-keyword-blocked');
    }

    const info = extractChannelInfo(card);
    const isChBlocked = chEnabled && isChannelBlocked(info, blockedSet);
    if (isChBlocked) {
      card.setAttribute('data-dyt-channel-blocked', 'true');
    } else if (card.hasAttribute('data-dyt-channel-blocked')) {
      card.removeAttribute('data-dyt-channel-blocked');
    }

    if (isChBlocked || isKwBlocked) {
      card.setAttribute('data-dyt-blocked', 'true');
      neutralizeBlockedCard(card);
    } else if (card.hasAttribute('data-dyt-blocked')) {
      card.removeAttribute('data-dyt-blocked');
      restoreBlockedCard(card);
    }

    return info;
  }

  function filterNode(node, state) {
    if (!node || node.nodeType !== 1) return;
    const cfg = state || DeepYt.state || {};
    if (cfg.global_enable !== true) return;

    const kwEnabled = cfg.enable_keyword_filter === true;
    const chEnabled = cfg.enable_channel_blocker === true;
    if (!kwEnabled && !chEnabled) return;

    const matchers = kwEnabled ? compileKeywords(cfg.blocked_keywords) : [];
    const { set: blockedSet, terms: blockedTerms } = chEnabled
      ? getBlockedChannelData(cfg.blocked_channels)
      : { set: new Set(), terms: [] };

    const evalOpts = { kwEnabled, chEnabled, matchers, blockedSet };

    if (typeof node.matches === 'function' && node.matches(ITEM_SELECTOR)) {
      if (!node.parentElement || !node.parentElement.closest(ITEM_SELECTOR)) {
        evaluateCard(node, evalOpts);
      }
    } else if (typeof node.querySelectorAll === 'function') {
      const cards = node.querySelectorAll(ITEM_SELECTOR);
      for (let i = 0; i < cards.length; i++) {
        const card = cards[i];
        if (card.parentElement && card.parentElement.closest(ITEM_SELECTOR)) continue;
        evaluateCard(card, evalOpts);
      }
    }

    // Yeni eklenen raf veya raf içi öğe varsa anında değerlendir
    if (typeof node.matches === 'function' && node.matches(SHELF_SELECTOR)) {
      evaluateShelf(node, blockedTerms, chEnabled, kwEnabled);
    } else {
      const parentShelf = typeof node.closest === 'function' ? node.closest(SHELF_SELECTOR) : null;
      if (parentShelf) {
        evaluateShelf(parentShelf, blockedTerms, chEnabled, kwEnabled);
      }
      if (typeof node.querySelectorAll === 'function') {
        const childShelves = node.querySelectorAll(SHELF_SELECTOR);
        for (let i = 0; i < childShelves.length; i++) {
          evaluateShelf(childShelves[i], blockedTerms, chEnabled, kwEnabled);
        }
      }
    }
  }

  function isChannelBlocked(info, blockedSet) {
    if (blockedSet.size === 0) return false;
    for (const tok of info.tokens) {
      if (tok && blockedSet.has(tok)) return true;
    }
    return false;
  }

  async function blockChannelFromCard(info) {
    const token = info.handle || info.channelId || info.name;
    if (!token) return;
    const current = Array.isArray(DeepYt.state.blocked_channels)
      ? DeepYt.state.blocked_channels.slice()
      : [];
    const normNew = normToken(token);
    const exists = current.some((c) => normToken(c) === normNew);
    if (!exists) {
      current.push(token);
    }
    await DeepYt.storage.set({
      blocked_channels: current,
      enable_channel_blocker: true,
    });
  }

  function ensureBlockButton(card, info, state) {
    const existing = card.querySelector(':scope > .dyt-hover-block-btn');
    if (!state.show_channel_block_button || (!info.handle && !info.name && !info.channelId)) {
      if (existing) existing.remove();
      return;
    }
    if (existing) return;

    card.classList.add('dyt-pos-rel');

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'dyt-hover-block-btn';
    const lang = state.language || 'tr';
    const label = DeepYt.t ? DeepYt.t('blockChannel', lang) : 'Engelle';
    btn.title = `${label}: ${info.name || info.handle}`;
    btn.textContent = '🚫';
    btn.style.cssText = [
      'position:absolute',
      'top:6px',
      'left:6px',
      'z-index:20',
      'display:none',
      'align-items:center',
      'justify-content:center',
      'width:26px',
      'height:26px',
      'border:none',
      'border-radius:6px',
      'background:rgba(17,19,24,0.86)',
      'color:#fff',
      'cursor:pointer',
      'font-size:13px',
      'box-shadow:0 2px 6px rgba(0,0,0,0.4)',
    ].join(';');

    card.addEventListener('mouseenter', () => {
      btn.style.display = 'flex';
    });
    card.addEventListener('mouseleave', () => {
      btn.style.display = 'none';
    });

    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      blockChannelFromCard(info);
    });

    card.appendChild(btn);
  }

  function run({ state, force } = {}) {
    const cfg = state || DeepYt.state || {};
    const enabled = cfg.global_enable === true;
    const kwEnabled = enabled && cfg.enable_keyword_filter === true;
    const chEnabled = enabled && cfg.enable_channel_blocker === true;

    if (!kwEnabled && !chEnabled && !cfg.show_channel_block_button && !force) {
      return;
    }

    if (force) {
      processedCards = new WeakSet();
    }

    const matchers = kwEnabled ? compileKeywords(cfg.blocked_keywords) : [];
    const { set: blockedSet, terms: blockedTerms } = chEnabled
      ? getBlockedChannelData(cfg.blocked_channels)
      : { set: new Set(), terms: [] };
    const evalOpts = { kwEnabled, chEnabled, matchers, blockedSet };

    const cards = document.querySelectorAll(ITEM_SELECTOR);
    for (let i = 0; i < cards.length; i++) {
      const card = cards[i];
      if (!force && processedCards.has(card)) continue;
      if (card.parentElement && card.parentElement.closest(ITEM_SELECTOR)) continue;
      processedCards.add(card);

      const info = evaluateCard(card, evalOpts);

      if (enabled) {
        ensureBlockButton(card, info, cfg);
      }
    }

    // Boş kalan veya başlığı engelli kanal içeren arama/akış raflarını temizle
    const shelves = document.querySelectorAll(SHELF_SELECTOR);
    for (let i = 0; i < shelves.length; i++) {
      evaluateShelf(shelves[i], blockedTerms, chEnabled, kwEnabled);
    }
  }

  DeepYt.modules = DeepYt.modules || {};
  DeepYt.modules.filters = {
    run,
    filterNode,
    normToken,
    compileKeywords,
    isSafeRegexPattern,
    getBlockedChannelData,
    isChannelBlocked,
    evaluateCard,
  };
})(globalThis);
