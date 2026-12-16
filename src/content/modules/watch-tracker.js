'use strict';

/**
 * DeepYt — Sıfır Yük Olay Tabanlı İzleme Zamanı Toplayıcı
 * - Saniyelik setInterval veya doğrudan diske yazma KESİNLİKLE yapmaz.
 * - Yalnızca aktif <video> oynatılırken play/pause/ended/visibilitychange/pagehide/
 *   yt-navigate-finish olayları ve 60sn hafif checkpoint ile wall-clock delta hesaplar.
 * - Reklam oynarken (.ad-showing / .ad-interrupting) süreyi saymaz.
 * - Biriken deltayı extApi.runtime.sendMessage ile service-worker.js kuyruğuna iletir.
 */
(function initWatchTracker(global) {
  const DeepYt = (global.DeepYt = global.DeepYt || {});
  const CHECKPOINT_MS = 15000;

  let attachedVideo = null;
  let globalListenersBound = false;
  let activeStartMs = null;
  let checkpointTimer = null;

  function getExtApi() {
    return DeepYt.extApi || global.browser || global.chrome;
  }

  function formatDateKey(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function hashVideoId(rawId) {
    const str = String(rawId || '');
    if (!str) return '';
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(36);
  }

  function getCurrentVideoIdHash() {
    try {
      const loc = global.location || {};
      const pathname = String(loc.pathname || '');
      if (pathname.startsWith('/shorts/')) {
        const seg = pathname.slice('/shorts/'.length).split('/')[0];
        return hashVideoId(seg);
      }
      const params = new URLSearchParams(String(loc.search || ''));
      const v = params.get('v');
      if (v) return hashVideoId(v);
      return hashVideoId(pathname);
    } catch {
      return '';
    }
  }

  function isShortsPage() {
    try {
      return String((global.location && global.location.pathname) || '').startsWith('/shorts/');
    } catch {
      return false;
    }
  }

  function isAdPlaying() {
    const player = document.getElementById('movie_player');
    if (!player || !player.classList) return false;
    return (
      player.classList.contains('ad-showing') ||
      player.classList.contains('ad-interrupting')
    );
  }

  function getCurrentFolderIds(cfg) {
    const folders = cfg && Array.isArray(cfg.folders) ? cfg.folders : [];
    if (folders.length === 0) return [];
    const foldersMod = DeepYt.modules && DeepYt.modules.folders;
    if (!foldersMod || typeof foldersMod.getFolderIndex !== 'function') return [];

    const ownerLink = document.querySelector(
      'ytd-video-owner-renderer a[href*="/@"], ytd-video-owner-renderer a[href*="/channel/"], ' +
        '#owner a[href*="/@"], #owner a[href*="/channel/"], ' +
        'ytd-reel-player-header-renderer a[href*="/@"], ytd-reel-player-header-renderer a[href*="/channel/"]'
    );
    if (!ownerLink) return [];

    const href = String(ownerLink.getAttribute('href') || '').trim();
    if (!href) return [];

    const index = foldersMod.getFolderIndex(folders);
    const keys = [];
    const handleMatch = /\/(@[^/?#]+)/.exec(href);
    if (handleMatch) keys.push('h:' + handleMatch[1].toLowerCase());
    const idMatch = /\/channel\/(UC[^/?#]+)/.exec(href);
    if (idMatch) keys.push('id:' + idMatch[1]);

    const out = new Set();
    for (let i = 0; i < keys.length; i++) {
      const matched = index.keyToFolders.get(keys[i]);
      if (Array.isArray(matched)) {
        for (let j = 0; j < matched.length; j++) {
          if (matched[j] && matched[j].id) out.add(matched[j].id);
        }
      }
    }
    return Array.from(out);
  }

  function sendDelta(delta, allowRetry = true) {
    try {
      const extApi = getExtApi();
      if (!extApi || !extApi.runtime || typeof extApi.runtime.sendMessage !== 'function') return;
      const res = extApi.runtime.sendMessage({ type: 'dyt-watch-delta', delta });
      if (res && typeof res.catch === 'function') {
        res.catch((err) => {
          if (allowRetry && typeof global.setTimeout === 'function') {
            global.setTimeout(() => sendDelta(delta, false), 400);
          } else if (DeepYt.state && DeepYt.state.debug_logging) {
            console.warn('[DeepYt:watchTracker] sendMessage error:', err);
          }
        });
      }
    } catch (err) {
      if (allowRetry && typeof global.setTimeout === 'function') {
        global.setTimeout(() => sendDelta(delta, false), 400);
      } else if (DeepYt.state && DeepYt.state.debug_logging) {
        console.warn('[DeepYt:watchTracker] sendMessage exception:', err);
      }
    }
  }

  function canTrackNow(video, cfg) {
    if (!cfg || cfg.global_enable === false) return false;
    if (cfg.watch_tracking_enabled === false || cfg.watch_time_enabled === false) return false;
    if (!video || video.paused || video.ended) return false;
    if (video.readyState !== undefined && Number(video.readyState) < 2) return false;
    if (!cfg.watch_track_background && document.visibilityState !== 'visible') return false;
    if (isAdPlaying()) return false;
    return true;
  }

  function clearCheckpointTimer() {
    if (checkpointTimer !== null) {
      global.clearInterval(checkpointTimer);
      checkpointTimer = null;
    }
  }

  function flushDelta(nowMs = Date.now()) {
    if (activeStartMs === null) return 0;
    const elapsedMs = nowMs - activeStartMs;
    const seconds = Math.floor(elapsedMs / 1000);
    if (seconds <= 0) return 0;

    // Kalan milisaniyeyi koru ki kısa aralıklarda süre kaybolmasın
    activeStartMs += seconds * 1000;

    if (isAdPlaying()) return 0;

    const cfg = DeepYt.state || {};
    if (cfg.watch_tracking_enabled === false || cfg.watch_time_enabled === false) return 0;

    const nowDate = new Date(nowMs);
    const delta = {
      dateKey: formatDateKey(nowDate),
      hour: nowDate.getHours(),
      seconds,
      isShorts: isShortsPage(),
      folderIds: getCurrentFolderIds(cfg),
      videoHash: getCurrentVideoIdHash(),
    };
    sendDelta(delta);
    return seconds;
  }

  function startSession(nowMs = Date.now()) {
    if (activeStartMs === null) {
      activeStartMs = nowMs;
    }
    if (checkpointTimer === null) {
      checkpointTimer = global.setInterval(() => {
        const cfg = DeepYt.state || {};
        if (!canTrackNow(attachedVideo, cfg)) {
          stopSession(Date.now());
          return;
        }
        flushDelta(Date.now());
      }, CHECKPOINT_MS);
    }
  }

  function stopSession(nowMs = Date.now()) {
    flushDelta(nowMs);
    activeStartMs = null;
    clearCheckpointTimer();
  }

  function syncPlaybackState() {
    const cfg = DeepYt.state || {};
    const video = attachedVideo || document.querySelector('video.html5-main-video');
    if (canTrackNow(video, cfg)) {
      startSession(Date.now());
    } else {
      stopSession(Date.now());
    }
  }

  function onVideoPlay() {
    syncPlaybackState();
  }

  function onVideoPauseOrEnd() {
    stopSession(Date.now());
  }

  function onVisibilityChange() {
    syncPlaybackState();
  }

  function onPageHide() {
    stopSession(Date.now());
  }

  function onNavigateFinish() {
    stopSession(Date.now());
    bindVideoElement();
    syncPlaybackState();
  }

  function detachVideoElement() {
    if (!attachedVideo || typeof attachedVideo.removeEventListener !== 'function') {
      attachedVideo = null;
      return;
    }
    attachedVideo.removeEventListener('play', onVideoPlay);
    attachedVideo.removeEventListener('playing', onVideoPlay);
    attachedVideo.removeEventListener('loadeddata', onVideoPlay);
    attachedVideo.removeEventListener('pause', onVideoPauseOrEnd);
    attachedVideo.removeEventListener('ended', onVideoPauseOrEnd);
    attachedVideo = null;
  }

  function bindVideoElement() {
    const video = document.querySelector('video.html5-main-video');
    if (video === attachedVideo) return;
    stopSession(Date.now());
    detachVideoElement();
    if (!video || typeof video.addEventListener !== 'function') return;
    attachedVideo = video;
    video.addEventListener('play', onVideoPlay);
    video.addEventListener('playing', onVideoPlay);
    video.addEventListener('loadeddata', onVideoPlay);
    video.addEventListener('pause', onVideoPauseOrEnd);
    video.addEventListener('ended', onVideoPauseOrEnd);
  }

  function ensureGlobalListeners() {
    if (globalListenersBound) return;
    globalListenersBound = true;
    document.addEventListener('visibilitychange', onVisibilityChange);
    global.addEventListener('pagehide', onPageHide);
    global.addEventListener('yt-navigate-finish', onNavigateFinish);
  }

  function run() {
    ensureGlobalListeners();
    bindVideoElement();
    syncPlaybackState();
  }

  function _resetForTest() {
    stopSession(Date.now());
    detachVideoElement();
    if (globalListenersBound) {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      global.removeEventListener('pagehide', onPageHide);
      global.removeEventListener('yt-navigate-finish', onNavigateFinish);
      globalListenersBound = false;
    }
  }

  DeepYt.modules = DeepYt.modules || {};
  DeepYt.modules.watchTracker = {
    run,
    flushDelta,
    syncPlaybackState,
    _resetForTest,
    CHECKPOINT_MS,
  };
})(globalThis);
