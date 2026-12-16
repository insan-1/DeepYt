'use strict';

/**
 * DeepYt — Yönlendirmeler (Shorts -> Watch, YouTube Açılış Sayfası Seçici)
 * - Seçili sayfanın kendi içindeyken, geri tuşu (popstate) veya kısa tekrar guard'ı
 *   devredeyken döngü oluşturmadan güvenli yönlendirme yapar.
 */
(function initRedirects(global) {
  const DeepYt = (global.DeepYt = global.DeepYt || {});
  const SHORTS_GUARD_KEY = 'dyt_shorts_redirect_guard';
  const HOME_GUARD_KEY = 'dyt_home_redirect_guard';
  const GUARD_TTL_MS = 8000;
  const HOME_GUARD_TTL_MS = 2000;

  const HOMEPAGE_TARGETS = {
    subscriptions: '/feed/subscriptions',
    shorts: '/shorts',
    library: '/feed/you',
    playlists: '/feed/playlists',
    history: '/feed/history',
    watch_later: '/playlist?list=WL',
    liked_videos: '/playlist?list=LL',
    downloads: '/feed/downloads',
  };

  function getShortsId(pathname) {
    const match = String(pathname || '').match(/^\/shorts\/([A-Za-z0-9_-]{6,})/);
    return match ? match[1] : null;
  }

  function readGuard(key) {
    try {
      if (!global.sessionStorage) return null;
      const raw = global.sessionStorage.getItem(key);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  function writeGuard(key, payload) {
    try {
      if (!global.sessionStorage) return;
      global.sessionStorage.setItem(key, JSON.stringify(payload));
    } catch {
      // sessionStorage kapalıysa yoksay
    }
  }

  function checkShortsGuard(videoId) {
    const parsed = readGuard(SHORTS_GUARD_KEY);
    return Boolean(parsed && parsed.id === videoId && Date.now() - parsed.ts < GUARD_TTL_MS);
  }

  function setShortsGuard(videoId) {
    writeGuard(SHORTS_GUARD_KEY, { id: videoId, ts: Date.now() });
  }

  function checkHomeGuard(targetPath) {
    const parsed = readGuard(HOME_GUARD_KEY);
    return Boolean(
      parsed && parsed.target === targetPath && Date.now() - parsed.ts < HOME_GUARD_TTL_MS
    );
  }

  function setHomeGuard(targetPath) {
    writeGuard(HOME_GUARD_KEY, { target: targetPath, ts: Date.now() });
  }

  function run({ state, reason } = {}) {
    const cfg = state || DeepYt.state || {};
    if (cfg.global_enable !== true) return false;

    const loc = global.location;
    if (!loc) return false;

    // 1. Shorts -> Normal Oynatıcı (/watch?v=...)
    if (cfg.redirect_shorts_to_watch) {
      const shortId = getShortsId(loc.pathname);
      if (shortId && !checkShortsGuard(shortId)) {
        setShortsGuard(shortId);
        const target = `${loc.origin}/watch?v=${encodeURIComponent(shortId)}`;
        loc.replace(target);
        return true;
      }
    }

    // 2. YouTube Açılış Sayfası (Ana Sayfa -> Seçilen Hedef)
    const homeTargetKey = cfg.redirect_homepage;
    const targetPath = homeTargetKey && homeTargetKey !== 'off' ? HOMEPAGE_TARGETS[homeTargetKey] : '';
    if (targetPath) {
      // Geri tuşuna (popstate) basıldığında takılma/döngü oluşturma
      if (reason === 'popstate') return false;

      const pathname = String(loc.pathname || '');
      const search = String(loc.search || '');
      const isHomePath = pathname === '/' || pathname === '';
      const hasContentQuery = /[?&](?:v|list|search_query)=/i.test(search);
      const currentRel = pathname + search;

      if (isHomePath && !hasContentQuery && currentRel !== targetPath && !checkHomeGuard(targetPath)) {
        const target = `${loc.origin}${targetPath}`;
        if (loc.href !== target) {
          setHomeGuard(targetPath);
          loc.replace(target);
          return true;
        }
      }
    }

    return false;
  }

  DeepYt.modules = DeepYt.modules || {};
  DeepYt.modules.redirects = {
    run,
    HOMEPAGE_TARGETS,
    getShortsId,
  };
})(globalThis);
