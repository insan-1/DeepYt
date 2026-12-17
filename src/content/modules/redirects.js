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
  const FAST_CFG_KEY = 'dyt_fast_redirect_cfg';
  const GUARD_TTL_MS = 8000;
  const HOME_GUARD_TTL_MS = 2000;
  let logoInterceptorBound = false;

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

  function syncFastConfigCache(cfg) {
    if (!cfg || typeof cfg !== 'object') return;
    writeGuard(FAST_CFG_KEY, {
      global_enable: cfg.global_enable === true,
      redirect_homepage: cfg.redirect_homepage || 'off',
      redirect_shorts_to_watch: Boolean(cfg.redirect_shorts_to_watch),
      disable_logo_link: Boolean(cfg.disable_logo_link),
    });
  }

  function navigateSpaOrFallback(targetPath) {
    const doc = global.document;
    const loc = global.location;
    if (!loc) return;

    if (doc && typeof doc.querySelector === 'function') {
      const safeSelector = `ytd-guide-entry-renderer a[href="${targetPath}"], ytd-mini-guide-entry-renderer a[href="${targetPath}"]`;
      const navLink = doc.querySelector(safeSelector);
      if (navLink && typeof navLink.click === 'function') {
        navLink.click();
        return;
      }

      const appEl = doc.querySelector('ytd-app') || doc;
      if (typeof global.CustomEvent === 'function' && appEl && typeof appEl.dispatchEvent === 'function') {
        const browseMap = {
          '/feed/subscriptions': 'FEsubscriptions',
          '/feed/you': 'FEyou',
          '/feed/playlists': 'FEplaylists',
          '/feed/history': 'FEhistory',
          '/feed/downloads': 'FEdownloads',
          '/playlist?list=WL': 'VLWL',
          '/playlist?list=LL': 'VLLL',
        };
        const browseId = browseMap[targetPath];
        appEl.dispatchEvent(
          new global.CustomEvent('yt-navigate-action', {
            bubbles: true,
            composed: true,
            detail: {
              endpoint: {
                commandMetadata: {
                  webCommandMetadata: {
                    url: targetPath,
                    webPageType: 'WEB_PAGE_TYPE_BROWSE',
                    rootVe: 3854,
                  },
                },
                ...(browseId ? { browseEndpoint: { browseId } } : {}),
              },
            },
          })
        );
        if (typeof global.setTimeout === 'function') {
          global.setTimeout(() => {
            if (loc.pathname + loc.search !== targetPath) {
              loc.href = targetPath;
            }
          }, 80);
        }
        return;
      }
    }

    loc.href = targetPath;
  }

  function handleLogoClick(e) {
    if (!e || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const target = e.target;
    if (!target || typeof target.closest !== 'function') return;

    const logoLink = target.closest(
      'a#logo, ytd-topbar-logo-renderer a, ytm-topbar-logo-renderer a, #masthead a[href="/"], ytd-masthead a[href="/"]'
    );
    if (!logoLink) return;

    const cfg = DeepYt.state || readGuard(FAST_CFG_KEY) || {};
    if (cfg.global_enable !== true || cfg.disable_logo_link) return;

    const homeTargetKey = cfg.redirect_homepage;
    const targetPath = homeTargetKey && homeTargetKey !== 'off' ? HOMEPAGE_TARGETS[homeTargetKey] : '';
    if (!targetPath) return;

    e.preventDefault();
    e.stopPropagation();
    if (typeof e.stopImmediatePropagation === 'function') {
      e.stopImmediatePropagation();
    }

    const loc = global.location;
    if (loc && loc.pathname + loc.search === targetPath) {
      return;
    }

    setHomeGuard(targetPath);
    navigateSpaOrFallback(targetPath);
  }

  function bindLogoClickInterceptor() {
    if (logoInterceptorBound) return;
    const doc = global.document;
    if (!doc || typeof doc.addEventListener !== 'function') return;
    doc.addEventListener('click', handleLogoClick, true);
    logoInterceptorBound = true;
  }

  function run({ state, reason } = {}) {
    const cfg = state || DeepYt.state || {};
    if (state) syncFastConfigCache(cfg);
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

  bindLogoClickInterceptor();

  // document_start önbelleğinden 0ms yönlendirme (sayfa çizilmeden)
  const fastCachedCfg = readGuard(FAST_CFG_KEY);
  if (fastCachedCfg && fastCachedCfg.global_enable === true) {
    run({ state: fastCachedCfg, reason: 'document_start_cache' });
  }

  DeepYt.modules = DeepYt.modules || {};
  DeepYt.modules.redirects = {
    run,
    handleLogoClick,
    HOMEPAGE_TARGETS,
    getShortsId,
  };
})(globalThis);
