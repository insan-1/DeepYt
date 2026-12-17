'use strict';

/**
 * DeepYt — Kesin Skip Algılama & Sıfır Yavaşlama Reklam Hızlandırıcı
 * - requestAnimationFrame KESİNLİKLE kullanmaz (main-thread kilidi yok).
 * - #movie_player üzerinde subtree:false, attributeFilter:['class'] ile tek bir hafif
 *   MutationObserver kurar; .ad-showing/.ad-interrupting eklendiği milisaniyede
 *   reklam oturumunu başlatır.
 * - Reklam aktifken <video> öğesine event-driven (loadeddata, playing, durationchange,
 *   ratechange) dinleyicileri bağlar; YouTube hızı 1x'e çekerse anında 16x/8x + muted
 *   uygular ve hazır olduğunda aynı reklam için en fazla 1 kez sona sarar.
 * - .video-ads.ytp-ad-module üzerinde characterData:true dahil dar kapsamlı
 *   MutationObserver + 250ms yedek zamanlayıcı ile skip butonunu pointer/mouse/click +
 *   Firefox wrappedJSObject.click() sekansıyla (250ms WeakMap cooldown) tıklar.
 * - Reklam ve skip butonu kalkınca tüm dinleyicileri ve reklam observer'ını kaldırır.
 */
(function initAds(global) {
  const DeepYt = (global.DeepYt = global.DeepYt || {});

  const SKIP_SELECTORS = [
    'button.ytp-skip-ad-button',
    'button.ytp-ad-skip-button',
    'button.ytp-ad-skip-button-modern',
    '.ytp-skip-ad-button',
    '.ytp-ad-skip-button',
    '.ytp-ad-skip-button-slot button',
    'button[class*="skip-ad"]',
    '[id^="skip-button"] button',
    'button[id^="skip-button"]',
    '.ytp-ad-overlay-close-button',
  ].join(', ');

  const FALLBACK_BUTTON_SELECTORS =
    '.video-ads.ytp-ad-module button, .ytp-ad-player-overlay-layout button';
  const SKIP_TEXT_RE = /^(atla|reklamı atla|skip|skip ad|skip ads)$/i;
  const VIDEO_AD_EVENTS = ['loadeddata', 'playing', 'durationchange', 'ratechange'];

  const AD_POLL_MS = 250;
  const SKIP_COOLDOWN_MS = 250;

  let adActive = false;
  let speedModified = false;
  let savedMuted = false;
  let savedRate = 1;
  let adPollTimer = null;
  let adSkipObserver = null;
  let observedAdRoot = null;
  let playerClassObserver = null;
  let observedPlayer = null;
  let attachedVideo = null;
  let seekedAdSignatures = new Set();
  let clickedButtonTimes = typeof WeakMap === 'function' ? new WeakMap() : null;
  let lastFallbackClickTs = 0;

  function isSkipButtonClickable(btn) {
    if (!btn || typeof btn.click !== 'function') return false;
    if (!btn.isConnected) return false;
    if (btn.disabled === true) return false;
    if (typeof btn.getAttribute === 'function' && btn.getAttribute('aria-disabled') === 'true') {
      return false;
    }
    if (typeof btn.getBoundingClientRect === 'function') {
      const r = btn.getBoundingClientRect();
      if (!r || r.width <= 0 || r.height <= 0) return false;
    }
    if (typeof global.getComputedStyle === 'function') {
      const cs = global.getComputedStyle(btn);
      if (cs) {
        if (cs.display === 'none' || cs.visibility === 'hidden') return false;
        const opacity =
          cs.opacity === '' || cs.opacity === undefined || cs.opacity === null
            ? 1
            : parseFloat(cs.opacity);
        if (Number.isFinite(opacity) && opacity <= 0) return false;
      }
    }
    return true;
  }

  function findSkipButton(scope) {
    const root = scope && typeof scope.querySelectorAll === 'function' ? scope : document;
    const directBtns = root.querySelectorAll(SKIP_SELECTORS);
    for (let i = 0; i < directBtns.length; i++) {
      if (isSkipButtonClickable(directBtns[i])) {
        return directBtns[i];
      }
    }

    const fallbackBtns = root.querySelectorAll(FALLBACK_BUTTON_SELECTORS);
    for (let i = 0; i < fallbackBtns.length; i++) {
      const btn = fallbackBtns[i];
      if (!isSkipButtonClickable(btn)) continue;
      const text = String(btn.textContent || '')
        .replace(/\s+/g, ' ')
        .trim();
      if (SKIP_TEXT_RE.test(text)) {
        return btn;
      }
    }

    return null;
  }

  function dispatchPointerOrMouse(btn, type) {
    if (!btn || typeof btn.dispatchEvent !== 'function') return;
    const opts = {
      bubbles: true,
      cancelable: true,
      composed: true,
      view: global.window || undefined,
    };
    try {
      if (type.startsWith('pointer') && typeof global.PointerEvent === 'function') {
        btn.dispatchEvent(new global.PointerEvent(type, opts));
        return;
      }
      if (typeof global.MouseEvent === 'function') {
        btn.dispatchEvent(new global.MouseEvent(type, opts));
      }
    } catch {
      // yoksay
    }
  }

  function triggerReliableClick(btn) {
    dispatchPointerOrMouse(btn, 'pointerdown');
    dispatchPointerOrMouse(btn, 'mousedown');
    dispatchPointerOrMouse(btn, 'pointerup');
    dispatchPointerOrMouse(btn, 'mouseup');

    let clicked = false;
    try {
      btn.click();
      clicked = true;
    } catch {
      // Fallback aşağıda denenir
    }

    try {
      if (btn.wrappedJSObject && typeof btn.wrappedJSObject.click === 'function') {
        btn.wrappedJSObject.click();
        clicked = true;
      }
    } catch {
      // yoksay
    }

    if (!clicked && typeof global.MouseEvent === 'function' && typeof btn.dispatchEvent === 'function') {
      try {
        btn.dispatchEvent(
          new global.MouseEvent('click', {
            bubbles: true,
            cancelable: true,
            composed: true,
            view: global.window || undefined,
          })
        );
      } catch {
        // yoksay
      }
    }
  }

  function clickSkipButtons(now = Date.now(), scope = null) {
    const targetScope = scope || document.getElementById('movie_player') || document;
    const btn = findSkipButton(targetScope);
    if (!btn) return false;

    if (clickedButtonTimes) {
      const lastTs = clickedButtonTimes.get(btn) || 0;
      if (now - lastTs < SKIP_COOLDOWN_MS) return false;
      clickedButtonTimes.set(btn, now);
    } else {
      if (now - lastFallbackClickTs < SKIP_COOLDOWN_MS) return false;
      lastFallbackClickTs = now;
    }

    triggerReliableClick(btn);
    return true;
  }

  function applySafeAdSpeed(video) {
    if (!video) return;
    if (!speedModified) {
      speedModified = true;
      savedMuted = Boolean(video.muted);
      savedRate = Number(video.playbackRate) > 0 ? Number(video.playbackRate) : 1;
    }
    if (!video.muted) {
      try {
        video.muted = true;
      } catch {
        // yoksay
      }
    }
    if (video.playbackRate < 8) {
      try {
        video.playbackRate = 16;
      } catch {
        try {
          video.playbackRate = 8;
        } catch {
          // Tarayıcı hız değiştirmeye izin vermiyorsa yoksay
        }
      }
    }
  }

  function restoreVideoSpeedAndAudio(video, state) {
    if (!speedModified) return;
    speedModified = false;
    if (!video) return;

    const cfg = state || DeepYt.state || {};
    try {
      video.muted = savedMuted;
      const defaultSpeed = Number(cfg.default_playback_speed);
      const targetRate =
        Number.isFinite(defaultSpeed) && defaultSpeed > 0 && defaultSpeed !== 1
          ? defaultSpeed
          : savedRate || 1;
      video.playbackRate = targetRate;
    } catch {
      // Video elementi henüz hazır değilse yoksay
    }
  }

  function trySeekAdToEnd(video) {
    if (!video) return false;
    const readyState = Number(video.readyState);
    if (!Number.isFinite(readyState) || readyState < 2) return false;
    const duration = Number(video.duration);
    if (!Number.isFinite(duration) || duration <= 1) return false;
    const sig = `${String(video.src || video.currentSrc || '')}|${String(duration)}`;
    if (seekedAdSignatures.has(sig)) return false;
    seekedAdSignatures.add(sig);
    try {
      video.currentTime = Math.max(0, duration - 0.1);
      return true;
    } catch {
      return false;
    }
  }

  function getPlayerVideo(player) {
    return player && typeof player.querySelector === 'function'
      ? player.querySelector('video.html5-main-video')
      : null;
  }

  function onAdVideoEvent() {
    const cfg = DeepYt.state || {};
    const player = document.getElementById('movie_player');
    if (
      !adActive ||
      cfg.global_enable !== true ||
      cfg.speed_through_ads !== true ||
      !player ||
      !isVideoAdPlaying(player)
    ) {
      return;
    }
    const targetVideo = attachedVideo || getPlayerVideo(player);
    if (!targetVideo) return;
    applySafeAdSpeed(targetVideo);
    trySeekAdToEnd(targetVideo);
  }

  function attachVideoListeners(video) {
    if (!video || typeof video.addEventListener !== 'function') return;
    if (attachedVideo === video) return;
    detachVideoListeners();
    attachedVideo = video;
    for (let i = 0; i < VIDEO_AD_EVENTS.length; i++) {
      video.addEventListener(VIDEO_AD_EVENTS[i], onAdVideoEvent);
    }
  }

  function detachVideoListeners() {
    if (!attachedVideo || typeof attachedVideo.removeEventListener !== 'function') {
      attachedVideo = null;
      return;
    }
    for (let i = 0; i < VIDEO_AD_EVENTS.length; i++) {
      attachedVideo.removeEventListener(VIDEO_AD_EVENTS[i], onAdVideoEvent);
    }
    attachedVideo = null;
  }

  function stopSkipObserver() {
    if (adSkipObserver) {
      adSkipObserver.disconnect();
      adSkipObserver = null;
    }
    observedAdRoot = null;
  }

  function stopPlayerClassObserver() {
    if (playerClassObserver) {
      playerClassObserver.disconnect();
      playerClassObserver = null;
    }
    observedPlayer = null;
  }

  function stopAdTimer() {
    if (adPollTimer !== null) {
      clearInterval(adPollTimer);
      adPollTimer = null;
    }
  }

  function stopAdWatchers() {
    stopSkipObserver();
    stopAdTimer();
    detachVideoListeners();
  }

  function resolveAdObserverRoot(player) {
    if (!player) return null;
    if (typeof player.querySelector === 'function') {
      const adModule = player.querySelector('.video-ads.ytp-ad-module');
      if (adModule) return adModule;
    }
    return player;
  }

  function ensurePlayerClassObserver(player) {
    if (!player || typeof global.MutationObserver !== 'function') return;
    if (playerClassObserver && observedPlayer === player) return;

    stopPlayerClassObserver();
    observedPlayer = player;
    playerClassObserver = new global.MutationObserver(() => {
      const cfg = DeepYt.state || {};
      const video = getPlayerVideo(player);
      if (cfg.global_enable !== true || cfg.speed_through_ads !== true) {
        restoreAfterAd(video, cfg);
        return;
      }
      if (isAdSessionActive(player)) {
        handleAdSessionTick(player, video, cfg);
      } else if (adActive) {
        restoreAfterAd(video, cfg);
      }
    });
    playerClassObserver.observe(player, {
      subtree: false,
      attributes: true,
      attributeFilter: ['class'],
    });
  }

  function ensureSkipObserver(player) {
    if (!player || typeof global.MutationObserver !== 'function') return;
    const target = resolveAdObserverRoot(player);
    if (!target) return;
    if (adSkipObserver && observedAdRoot === target) return;

    stopSkipObserver();
    observedAdRoot = target;
    adSkipObserver = new global.MutationObserver(() => {
      if (!adActive) return;
      clickSkipButtons(Date.now(), player);
    });
    adSkipObserver.observe(target, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['style', 'class', 'hidden', 'disabled', 'aria-disabled'],
    });
  }

  function isVideoAdPlaying(player) {
    if (!player || !player.classList) return false;
    return (
      player.classList.contains('ad-showing') ||
      player.classList.contains('ad-interrupting')
    );
  }

  function hasAdOverlayOrSkip(player) {
    if (!player) return false;
    if (typeof player.querySelector === 'function') {
      const adOverlay = player.querySelector('.video-ads.ytp-ad-module .ytp-ad-player-overlay-layout');
      if (adOverlay) return true;
    }
    return Boolean(findSkipButton(player));
  }

  function isAdSessionActive(player) {
    return isVideoAdPlaying(player) || hasAdOverlayOrSkip(player);
  }

  function restoreAfterAd(video, state) {
    stopAdWatchers();
    restoreVideoSpeedAndAudio(video, state);
    if (!adActive) return;
    adActive = false;
    lastFallbackClickTs = 0;
    seekedAdSignatures.clear();
    if (typeof WeakMap === 'function') {
      clickedButtonTimes = new WeakMap();
    }
  }

  function handleAdSessionTick(player, video, cfg) {
    if (!adActive) {
      adActive = true;
      lastFallbackClickTs = 0;
      seekedAdSignatures.clear();
      ensureSkipObserver(player);
      startAdTimer();
    } else {
      ensureSkipObserver(player);
    }

    if (isVideoAdPlaying(player) && video) {
      attachVideoListeners(video);
      applySafeAdSpeed(video);
      trySeekAdToEnd(video);
    } else {
      detachVideoListeners();
      if (speedModified) {
        restoreVideoSpeedAndAudio(video, cfg);
      }
    }
    clickSkipButtons(Date.now(), player);
  }

  function pollAdTick() {
    const cfg = DeepYt.state || {};
    const player = document.getElementById('movie_player');
    const video = getPlayerVideo(player);

    if (
      cfg.global_enable !== true ||
      cfg.speed_through_ads !== true ||
      !player ||
      !isAdSessionActive(player)
    ) {
      restoreAfterAd(video, cfg);
      return;
    }

    handleAdSessionTick(player, video, cfg);
  }

  function startAdTimer() {
    if (adPollTimer !== null) return;
    adPollTimer = setInterval(pollAdTick, AD_POLL_MS);
  }

  function run({ state } = {}) {
    const cfg = state || DeepYt.state || {};
    const player = document.getElementById('movie_player');
    const video = getPlayerVideo(player);

    if (cfg.global_enable !== true || cfg.speed_through_ads !== true) {
      stopPlayerClassObserver();
      restoreAfterAd(video, cfg);
      return;
    }

    if (!player) {
      stopPlayerClassObserver();
      if (adActive) restoreAfterAd(null, cfg);
      return;
    }

    ensurePlayerClassObserver(player);

    if (isAdSessionActive(player)) {
      handleAdSessionTick(player, video, cfg);
    } else if (adActive) {
      restoreAfterAd(video, cfg);
    }
  }

  function _resetForTest() {
    stopPlayerClassObserver();
    stopAdWatchers();
    adActive = false;
    speedModified = false;
    savedMuted = false;
    savedRate = 1;
    lastFallbackClickTs = 0;
    seekedAdSignatures.clear();
    if (typeof WeakMap === 'function') {
      clickedButtonTimes = new WeakMap();
    }
  }

  DeepYt.modules = DeepYt.modules || {};
  DeepYt.modules.ads = {
    run,
    isAdActive: () => adActive,
    findSkipButton,
    isSkipButtonClickable,
    clickSkipButtons,
    stopAdTimer,
    stopAdWatchers,
    AD_POLL_MS,
    SKIP_COOLDOWN_MS,
    _resetForTest,
  };
})(globalThis);
