'use strict';

/**
 * DeepYt — Clickbait Temizleyici
 * 1. 3 modlu Büyük Harf Başlık Düzeltici ('off' | 'smart' | 'all')
 * 2. Kapakları videonun gerçek karesine (hq1.jpg) çevirme
 */
(function initClickbait(global) {
  const DeepYt = (global.DeepYt = global.DeepYt || {});

  const TITLE_SELECTORS = [
    '#video-title',
    '.ytLockupMetadataViewModelTitle',
    'h1.ytd-watch-metadata yt-formatted-string',
    'ytd-watch-metadata h1 yt-formatted-string',
  ].join(', ');

  const THUMB_IMG_SELECTORS = [
    'ytd-thumbnail img',
    'yt-thumbnail-view-model img',
    'ytd-playlist-thumbnail img',
  ].join(', ');

  let processedTitles = new WeakSet();
  let processedThumbs = new WeakSet();

  function isAllCapsWord(word) {
    const letters = word.match(/\p{L}/gu);
    if (!letters || letters.length < 2) return false;
    return letters.every(
      (ch) =>
        ch === ch.toLocaleUpperCase('tr-TR') &&
        ch !== ch.toLocaleLowerCase('tr-TR')
    );
  }

  function isSmartCapsTarget(text) {
    const letters = text.match(/\p{L}/gu);
    if (!letters || letters.length < 4) return false;
    let upperCount = 0;
    for (let i = 0; i < letters.length; i++) {
      if (
        letters[i] === letters[i].toLocaleUpperCase('tr-TR') &&
        letters[i] !== letters[i].toLocaleLowerCase('tr-TR')
      ) {
        upperCount++;
      }
    }
    if (upperCount / letters.length >= 0.65) return true;

    // En az 3 ardışık TAMAMI BÜYÜK kelime kontrolü
    const words = text.split(/\s+/);
    let streak = 0;
    for (let i = 0; i < words.length; i++) {
      if (isAllCapsWord(words[i])) {
        streak++;
        if (streak >= 3) return true;
      } else {
        streak = 0;
      }
    }
    return false;
  }

  function toSentenceCase(text) {
    const lower = text.toLocaleLowerCase('tr-TR');
    return lower.replace(/(^|[.!?]\s+)(\p{L})/gu, (_m, sep, ch) => {
      return sep + ch.toLocaleUpperCase('tr-TR');
    });
  }

  function processTitles(mode, force) {
    if (mode === 'off') {
      if (!force) return;
      const els = document.querySelectorAll(TITLE_SELECTORS);
      for (let i = 0; i < els.length; i++) {
        const el = els[i];
        if (el.dataset.dytOrigTitle) {
          el.textContent = el.dataset.dytOrigTitle;
          delete el.dataset.dytOrigTitle;
        }
      }
      return;
    }

    const els = document.querySelectorAll(TITLE_SELECTORS);
    for (let i = 0; i < els.length; i++) {
      const el = els[i];
      if (!force && processedTitles.has(el)) continue;
      processedTitles.add(el);

      const orig = el.dataset.dytOrigTitle || (el.textContent || '').trim();
      if (!orig) continue;

      if (mode === 'all') {
        if (!el.dataset.dytOrigTitle) el.dataset.dytOrigTitle = orig;
        el.textContent = toSentenceCase(orig);
      } else if (mode === 'smart') {
        if (isSmartCapsTarget(orig)) {
          if (!el.dataset.dytOrigTitle) el.dataset.dytOrigTitle = orig;
          el.textContent = toSentenceCase(orig);
        } else if (el.dataset.dytOrigTitle) {
          el.textContent = el.dataset.dytOrigTitle;
          delete el.dataset.dytOrigTitle;
        }
      }
    }
  }

  function extractVideoIdFromThumb(src) {
    const m = String(src || '').match(/i\.ytimg\.com\/vi(?:_webp)?\/([A-Za-z0-9_-]{11})\//);
    return m ? m[1] : null;
  }

  function processThumbnails(enabled, force) {
    if (!enabled) {
      if (!force) return;
      const imgs = document.querySelectorAll(THUMB_IMG_SELECTORS);
      for (let i = 0; i < imgs.length; i++) {
        const img = imgs[i];
        if (img.dataset.dytOrigThumb) {
          img.src = img.dataset.dytOrigThumb;
          delete img.dataset.dytOrigThumb;
        }
      }
      return;
    }

    const imgs = document.querySelectorAll(THUMB_IMG_SELECTORS);
    for (let i = 0; i < imgs.length; i++) {
      const img = imgs[i];
      if (!force && processedThumbs.has(img)) continue;
      processedThumbs.add(img);

      const src = img.getAttribute('src') || '';
      if (!src || src.includes('/hq1.jpg')) continue;

      const videoId = extractVideoIdFromThumb(src);
      if (!videoId) continue;

      if (!img.dataset.dytOrigThumb) {
        img.dataset.dytOrigThumb = src;
      }
      img.src = `https://i.ytimg.com/vi/${videoId}/hq1.jpg`;
    }
  }

  function run({ state, force } = {}) {
    const cfg = state || DeepYt.state || {};
    const active = cfg.global_enable === true;
    if (force) {
      processedTitles = new WeakSet();
      processedThumbs = new WeakSet();
    }

    let capsMode = cfg.clickbait_fix_caps || 'off';
    if (capsMode === 'off' && cfg.clickbait_decap_titles === true) {
      capsMode = 'smart';
    }
    if (!active) capsMode = 'off';

    processTitles(capsMode, Boolean(force));
    processThumbnails(active && cfg.clickbait_replace_thumbnails === true, Boolean(force));
  }

  DeepYt.modules = DeepYt.modules || {};
  DeepYt.modules.clickbait = {
    run,
    isAllCapsWord,
    isSmartCapsTarget,
    toSentenceCase,
  };
})(globalThis);
