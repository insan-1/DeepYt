'use strict';

/**
 * DeepYt — Oynatıcı UX, Güç Araçları, Tekerlek OSD, Mini Oynatıcı,
 * Tek Sekme Oynatma, Tam Ekran Kalitesi, Yorum Sıralama & Özel CSS
 */
(function initPlayerUx(global) {
  const DeepYt = (global.DeepYt = global.DeepYt || {});

  const QUALITY_MAP = {
    '2160p': 'hd2160',
    '1440p': 'hd1440',
    '1080p': 'hd1080',
    '720p': 'hd720',
  };

  const TAB_ID = 'dyt_' + Math.random().toString(36).slice(2, 10);
  const extApi = DeepYt.extApi || global.browser || global.chrome;

  let lastVideoId = '';
  let theaterAppliedForVideo = '';
  let descExpandedForVideo = '';
  let qualityAppliedForVideo = '';
  let speedAppliedForVideo = '';
  let lastAppliedDefaultSpeed = null;
  let autoplayRetryTimer = null;
  let audioCheckedForVideo = '';
  let commentsSortedForVideo = '';
  let preFullscreenQuality = '';

  function applyPlaybackSpeed(player, video, rate) {
    const safeRate = Math.max(0.25, Math.min(4.0, Math.round(Number(rate) * 100) / 100));
    if (!Number.isFinite(safeRate)) return;
    if (player) {
      try {
        const unwrapped = player.wrappedJSObject || player;
        if (unwrapped && typeof unwrapped.setPlaybackRate === 'function') {
          unwrapped.setPlaybackRate(safeRate);
        }
      } catch {
        // Xray veya oynatıcı API hatasında video.playbackRate'e düş
      }
    }
    if (video) {
      try {
        if (Math.abs((video.playbackRate || 1) - safeRate) > 0.001) {
          video.playbackRate = safeRate;
          video.dispatchEvent(new Event('ratechange'));
        }
      } catch {
        // yoksay
      }
    }
  }

  function ensureAutoplayOff(triesLeft = 5) {
    clearTimeout(autoplayRetryTimer);
    autoplayRetryTimer = null;
    const cfg = DeepYt.state || {};
    if (cfg.global_enable !== true || !cfg.disable_autoplay) return;

    const btn = document.querySelector(
      '.ytp-autonav-toggle-button, button[data-tooltip-target-id="ytp-autonav-toggle-button"], .ytp-autonext-toggle-button'
    );
    if (btn) {
      if (btn.getAttribute('aria-checked') === 'true') {
        btn.click();
      }
      if (btn.getAttribute('aria-checked') === 'false') {
        return;
      }
    }
    if (triesLeft > 1) {
      autoplayRetryTimer = setTimeout(() => ensureAutoplayOff(triesLeft - 1), 400);
    }
  }

  // Web Audio API Boost
  let audioCtx = null;
  let gainNode = null;
  let connectedVideo = null;

  // A-B Loop & Tek tık Loop & Yatay Ayna
  let loopA = null;
  let loopB = null;
  let videoFlipped = false;
  let lastControlBarSig = '';
  let lastControlBarVideo = null;
  let lastControlBarPlayer = null;
  let lastControlBarCount = -1;

  function buildControlBarSig(video, state) {
    return JSON.stringify([
      state.player_bar_position || 'under',
      state.language || 'tr',
      Boolean(state.player_bar_show_speed),
      Boolean(state.player_bar_show_boost),
      Boolean(state.enable_ab_loop_button),
      Boolean(state.player_bar_show_loop),
      Boolean(state.enable_screenshot_button),
      Boolean(state.player_bar_show_lights),
      Boolean(state.player_bar_show_viewport),
      Boolean(state.player_bar_show_flip),
      state.volume_boost_level || 100,
      Boolean(state.player_lights_off),
      Boolean(state.player_viewport_fill),
      loopA !== null,
      loopB !== null,
      Boolean(video && video.loop),
      videoFlipped,
      video ? video.playbackRate : 1,
    ]);
  }

  // Bound element guards (tekrar dinleyici eklememek için)
  let boundVideo = null;
  let boundWheelPlayer = null;
  let rmbHeld = false;
  let osdTimer = null;
  let pausedByBg = false;

  // IntersectionObserver (Mini Oynatıcı)
  let miniObserver = null;
  let miniObservedTarget = null;
  let miniDismissed = false;

  function getCurrentVideoId() {
    try {
      return new URL(global.location.href).searchParams.get('v') || '';
    } catch {
      return '';
    }
  }

  function formatDuration(secs) {
    const s = Math.max(0, Math.floor(secs));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const rem = s % 60;
    const mm = h > 0 ? String(m).padStart(2, '0') : String(m);
    const ss = String(rem).padStart(2, '0');
    return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
  }

  function showOsd(player, text) {
    if (!player) return;
    let osd = player.querySelector('.dyt-player-osd');
    if (!osd) {
      osd = document.createElement('div');
      osd.className = 'dyt-player-osd';
      player.appendChild(osd);
    }
    osd.textContent = text;
    osd.classList.add('is-visible');
    clearTimeout(osdTimer);
    osdTimer = setTimeout(() => {
      osd.classList.remove('is-visible');
    }, 1000);
  }

  function applyVolumeBoost(video, level) {
    if (!video) return;
    const pct = Math.max(100, Math.min(300, Number(level) || 100));
    const gainValue = pct / 100;
    if (pct <= 100 && !gainNode) return;

    try {
      if (!audioCtx) {
        const Ctx = global.AudioContext || global.webkitAudioContext;
        if (!Ctx) return;
        audioCtx = new Ctx();
      }
      if (connectedVideo !== video) {
        const source = audioCtx.createMediaElementSource(video);
        gainNode = audioCtx.createGain();
        source.connect(gainNode);
        gainNode.connect(audioCtx.destination);
        connectedVideo = video;
      }
      if (audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {});
      }
      if (gainNode) gainNode.gain.value = gainValue;
    } catch {
      // yoksay
    }
  }

  function takeScreenshot(video, lang) {
    if (!video || !video.videoWidth || !video.videoHeight) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `deepyt-frame-${Date.now()}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      if (DeepYt.state && DeepYt.state.debug_logging) {
        console.info('[DeepYt]', DeepYt.t ? DeepYt.t('screenshotTaken', lang) : 'PNG saved');
      }
    }, 'image/png');
  }

  function updateRealRemainingTime(video, state) {
    const display = document.querySelector('.ytp-time-display');
    if (!display) return;
    let span = display.querySelector('.dyt-real-remaining');

    const active =
      state.global_enable === true &&
      state.player_real_remaining_time === true &&
      video &&
      Number.isFinite(video.duration) &&
      video.duration > 0 &&
      Math.abs((video.playbackRate || 1) - 1) > 0.01;

    if (!active) {
      if (span) span.remove();
      return;
    }

    if (!span) {
      span = document.createElement('span');
      span.className = 'dyt-real-remaining';
      display.appendChild(span);
    }
    const realLeft = Math.max(0, (video.duration - video.currentTime) / video.playbackRate);
    span.textContent = `(-${formatDuration(realLeft)} @${Number(video.playbackRate).toFixed(2).replace(/\.?0+$/, '')}x)`;
  }

  function bindVideoEvents(video) {
    if (!video || boundVideo === video) return;
    boundVideo = video;

    video.addEventListener('timeupdate', () => {
      if (loopA !== null && loopB !== null && loopB > loopA) {
        if (video.currentTime >= loopB || video.currentTime < loopA - 0.5) {
          video.currentTime = loopA;
        }
      }
      updateRealRemainingTime(video, DeepYt.state || {});
    });

    video.addEventListener('play', () => {
      const cfg = DeepYt.state || {};
      if (cfg.global_enable !== true) return;

      // Arka plan sekmesinde otomatik oynatmayı engelle
      if (cfg.player_prevent_bg_autoplay && document.visibilityState === 'hidden') {
        const isPlaylist = new URL(global.location.href).searchParams.has('list');
        if (!(cfg.player_allow_playlist_autoplay && isPlaylist)) {
          pausedByBg = true;
          video.pause();
          return;
        }
      }

      // Tek sekme oynatma (diğer YouTube sekmelerini duraklat — eklenti bağlamı üzerinden)
      if (
        cfg.player_single_tab_playback &&
        document.visibilityState === 'visible' &&
        extApi &&
        extApi.runtime &&
        typeof extApi.runtime.sendMessage === 'function'
      ) {
        try {
          const p = extApi.runtime.sendMessage({ type: 'dyt-tab-playing', tabId: TAB_ID });
          if (p && typeof p.catch === 'function') p.catch(() => {});
        } catch {
          // yoksay
        }
      }
    });
  }

  // Sekme öne gelince arka planda duraklatılan videoyu başlat
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && pausedByBg) {
      pausedByBg = false;
      const v = document.querySelector('#movie_player video.html5-main-video');
      if (v && v.paused) v.play().catch(() => {});
    }
  });

  if (extApi && extApi.runtime && extApi.runtime.onMessage) {
    extApi.runtime.onMessage.addListener((data) => {
      if (!data || data.type !== 'dyt-pause-playback' || data.tabId === TAB_ID) return;
      const cfg = DeepYt.state || {};
      if (cfg.global_enable === true && cfg.player_single_tab_playback) {
        const v = document.querySelector('#movie_player video.html5-main-video');
        if (v && !v.paused) v.pause();
      }
    });
  }

  function bindWheelControls(player, video) {
    if (!player || boundWheelPlayer === player) return;
    boundWheelPlayer = player;

    player.addEventListener('mousedown', (e) => {
      if (e.button === 2) rmbHeld = true;
    });
    global.addEventListener('mouseup', (e) => {
      if (e.button === 2) rmbHeld = false;
    });

    player.addEventListener(
      'wheel',
      (e) => {
        const cfg = DeepYt.state || {};
        if (cfg.global_enable !== true) return;

        const wantSpeed = cfg.player_wheel_speed && e.ctrlKey;
        const wantVol =
          cfg.player_wheel_volume && !e.ctrlKey && (!cfg.player_wheel_require_rmb || rmbHeld);

        if (!wantSpeed && !wantVol) return;

        e.preventDefault();
        e.stopPropagation();

        const rawDir = e.deltaY < 0 ? 1 : -1;
        const dir = cfg.player_wheel_invert ? -rawDir : rawDir;
        const v = player.querySelector('video.html5-main-video') || video;
        if (!v) return;

        if (wantSpeed) {
          const step = Number(cfg.player_wheel_speed_step) || 0.1;
          const nextRate = Math.max(0.25, Math.min(4.0, Math.round((v.playbackRate + dir * step) * 100) / 100));
          applyPlaybackSpeed(player, v, nextRate);
          showOsd(player, nextRate.toFixed(2).replace(/\.?0+$/, '') + 'x');
        } else if (wantVol) {
          const step = (Number(cfg.player_wheel_volume_step) || 5) / 100;
          const nextVol = Math.max(0, Math.min(1, Math.round((v.volume + dir * step) * 100) / 100));
          v.muted = nextVol === 0;
          v.volume = nextVol;
          if (typeof player.setVolume === 'function') {
            try {
              player.setVolume(Math.round(nextVol * 100));
            } catch {
              // yoksay
            }
          }
          showOsd(player, `🔊 ${Math.round(nextVol * 100)}%`);
        }
      },
      { passive: false }
    );
  }

  // =========================================================================
  // Mini Oynatıcı (IntersectionObserver)
  // =========================================================================
  function clearMiniPlayer(player) {
    if (!player) return;
    player.classList.remove(
      'dyt-mini-player-fixed',
      'size-320x180',
      'size-400x225',
      'size-480x270',
      'pos-top-left',
      'pos-top-right',
      'pos-bottom-left',
      'pos-bottom-right'
    );
    const closeBtn = player.querySelector('.dyt-mini-close-btn');
    if (closeBtn) closeBtn.remove();
  }

  function setupMiniObserver(state, player) {
    const outer = document.querySelector('#player-container-outer, #primary-inner #player');
    if (!state.player_scroll_mini || !outer || !player) {
      if (miniObserver) {
        miniObserver.disconnect();
        miniObserver = null;
        miniObservedTarget = null;
      }
      clearMiniPlayer(player);
      return;
    }

    if (miniObservedTarget === outer && miniObserver) return;
    if (miniObserver) miniObserver.disconnect();

    miniObservedTarget = outer;
    miniObserver = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        const cfg = DeepYt.state || {};
        if (!entry || cfg.global_enable !== true || !cfg.player_scroll_mini) {
          clearMiniPlayer(player);
          return;
        }
        if (entry.isIntersecting) {
          miniDismissed = false;
          clearMiniPlayer(player);
        } else if (!miniDismissed && !document.fullscreenElement && !cfg.player_viewport_fill) {
          const size = cfg.player_scroll_mini_size || '320x180';
          const pos = cfg.player_scroll_mini_pos || 'bottom-right';
          clearMiniPlayer(player);
          player.classList.add('dyt-mini-player-fixed', 'size-' + size, 'pos-' + pos);
          if (!player.querySelector('.dyt-mini-close-btn')) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'dyt-mini-close-btn';
            btn.textContent = '×';
            btn.addEventListener('click', (e) => {
              e.stopPropagation();
              miniDismissed = true;
              clearMiniPlayer(player);
            });
            player.appendChild(btn);
          }
        }
      },
      { threshold: 0.05 }
    );
    miniObserver.observe(outer);
  }

  // =========================================================================
  // Işıkları Kapat & ESC Kısayolu
  // =========================================================================
  function syncLightsOff(state) {
    const active = state.global_enable === true && state.player_lights_off === true;
    let backdrop = document.getElementById('dyt-lights-off-backdrop');
    if (!active) {
      if (backdrop) backdrop.remove();
      return;
    }
    if (!backdrop) {
      backdrop = document.createElement('div');
      backdrop.id = 'dyt-lights-off-backdrop';
      backdrop.addEventListener('click', () => {
        DeepYt.storage.set({ player_lights_off: false });
      });
      document.body.appendChild(backdrop);
    }
    const op = Math.max(50, Math.min(95, Number(state.player_lights_off_opacity) || 80)) / 100;
    backdrop.style.background = `rgba(0, 0, 0, ${op})`;
  }

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const cfg = DeepYt.state || {};
    if (cfg.player_viewport_fill) {
      DeepYt.storage.set({ player_viewport_fill: false });
    }
    if (cfg.player_lights_off) {
      DeepYt.storage.set({ player_lights_off: false });
    }
  });

  // =========================================================================
  // Tam Ekran Kalite Yönetimi
  // =========================================================================
  document.addEventListener('fullscreenchange', () => {
    const cfg = DeepYt.state || {};
    if (cfg.global_enable !== true) return;
    const player = document.getElementById('movie_player');
    if (!player || typeof player.setPlaybackQualityRange !== 'function') return;

    if (document.fullscreenElement) {
      if (typeof player.getPlaybackQuality === 'function') {
        preFullscreenQuality = player.getPlaybackQuality() || '';
      }
      const fsKey = QUALITY_MAP[cfg.player_fullscreen_quality];
      if (fsKey) {
        try {
          player.setPlaybackQualityRange(fsKey, fsKey);
        } catch {
          // yoksay
        }
      }
    } else if (cfg.player_restore_quality) {
      const restoreKey = QUALITY_MAP[cfg.default_quality] || preFullscreenQuality;
      if (restoreKey) {
        try {
          player.setPlaybackQualityRange(restoreKey, restoreKey);
        } catch {
          // yoksay
        }
      }
    }
  });

  // =========================================================================
  // Özelleştirilebilir Kontrol Çubuğu (under / inside)
  // =========================================================================
  function buildBarButtons(player, video, state, isInside) {
    const btns = [];
    const cls = isInside ? 'ytp-button dyt-player-bar-btn-in' : 'dyt-player-bar-btn';

    function makeBtn(label, title, active, onClick) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = cls + (active ? ' is-active' : '');
      b.textContent = label;
      b.title = title;
      if (isInside) {
        b.style.cssText = 'font-size:11px;font-weight:700;width:auto;padding:0 5px;vertical-align:top;';
      }
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        onClick(b);
      });
      return b;
    }

    if (state.player_bar_show_speed) {
      btns.push(
        makeBtn('−', 'Speed -0.25x', false, () => {
          if (!video) return;
          const nextRate = Math.max(0.25, Math.round((video.playbackRate - 0.25) * 100) / 100);
          applyPlaybackSpeed(player, video, nextRate);
          showOsd(player, nextRate + 'x');
        })
      );
      btns.push(
        makeBtn((video ? video.playbackRate : 1) + 'x', 'Reset 1x', false, () => {
          if (!video) return;
          applyPlaybackSpeed(player, video, 1);
          showOsd(player, '1x');
        })
      );
      btns.push(
        makeBtn('+', 'Speed +0.25x', false, () => {
          if (!video) return;
          const nextRate = Math.min(4, Math.round((video.playbackRate + 0.25) * 100) / 100);
          applyPlaybackSpeed(player, video, nextRate);
          showOsd(player, nextRate + 'x');
        })
      );
    }

    if (state.player_bar_show_boost) {
      const boosted = Number(state.volume_boost_level) > 100;
      btns.push(
        makeBtn(
          `🔊${state.volume_boost_level || 100}%`,
          'Volume Boost (100/200/300%)',
          boosted,
          () => {
            const cur = Number(state.volume_boost_level) || 100;
            const next = cur < 200 ? 200 : cur < 300 ? 300 : 100;
            DeepYt.storage.set({ volume_boost_level: next });
          }
        )
      );
    }

    if (state.enable_ab_loop_button) {
      const lbl = loopA === null ? 'A-B' : loopB === null ? 'A→?' : 'A⇄B';
      btns.push(
        makeBtn(lbl, 'A-B Loop', loopA !== null, () => {
          if (!video) return;
          if (loopA === null) loopA = video.currentTime;
          else if (loopB === null) {
            loopB = Math.max(loopA + 0.5, video.currentTime);
            video.currentTime = loopA;
          } else {
            loopA = null;
            loopB = null;
          }
          renderControlBar(player, video, DeepYt.state);
        })
      );
    }

    if (state.player_bar_show_loop) {
      const looping = Boolean(video && video.loop);
      btns.push(
        makeBtn('🔁', 'Loop Video', looping, () => {
          if (!video) return;
          video.loop = !video.loop;
          renderControlBar(player, video, DeepYt.state);
        })
      );
    }

    if (state.enable_screenshot_button) {
      btns.push(
        makeBtn('📷', 'PNG Screenshot', false, () => {
          takeScreenshot(video, state.language || 'tr');
        })
      );
    }

    if (state.player_bar_show_lights) {
      btns.push(
        makeBtn('💡', 'Lights Off', state.player_lights_off === true, () => {
          DeepYt.storage.set({ player_lights_off: !(state.player_lights_off === true) });
        })
      );
    }

    if (state.player_bar_show_viewport) {
      btns.push(
        makeBtn('⛶', 'Viewport Fill', state.player_viewport_fill === true, () => {
          DeepYt.storage.set({ player_viewport_fill: !(state.player_viewport_fill === true) });
        })
      );
    }

    if (state.player_bar_show_flip) {
      btns.push(
        makeBtn('⇄', 'Flip Horizontal', videoFlipped, () => {
          videoFlipped = !videoFlipped;
          if (player) player.classList.toggle('dyt-video-flipped', videoFlipped);
          renderControlBar(player, video, DeepYt.state);
        })
      );
    }

    return btns;
  }

  function renderControlBar(player, video, state) {
    const pos = state.player_bar_position || 'under';
    let underBar = document.getElementById('dyt-player-under-bar');
    const rightControls = player ? player.querySelector('.ytp-right-controls') : null;
    const sig = buildControlBarSig(video, state);

    if (
      sig === lastControlBarSig &&
      video === lastControlBarVideo &&
      player === lastControlBarPlayer &&
      lastControlBarCount >= 0
    ) {
      if (lastControlBarCount === 0 && !underBar) return;
      if (pos === 'inside' && rightControls && rightControls.querySelector('.dyt-player-bar-btn-in')) {
        return;
      }
      if (pos !== 'inside' && underBar && underBar.isConnected) {
        return;
      }
    }

    // Eski içi butonları temizle
    if (rightControls) {
      rightControls.querySelectorAll('.dyt-player-bar-btn-in').forEach((el) => el.remove());
    }

    const buttons = buildBarButtons(player, video, state, pos === 'inside');
    lastControlBarSig = sig;
    lastControlBarVideo = video;
    lastControlBarPlayer = player;
    lastControlBarCount = buttons.length;

    if (buttons.length === 0) {
      if (underBar) underBar.remove();
      return;
    }

    if (pos === 'inside' && rightControls) {
      if (underBar) underBar.remove();
      buttons.reverse().forEach((b) => rightControls.prepend(b));
      return;
    }

    // 'under' konumu: video oynatıcının altında ortalı
    const anchor = document.querySelector('#below, ytd-watch-metadata');
    if (!anchor || !anchor.parentElement) return;
    if (!underBar) {
      underBar = document.createElement('div');
      underBar.id = 'dyt-player-under-bar';
      underBar.className = 'dyt-player-under-bar';
      anchor.parentElement.insertBefore(underBar, anchor);
    }
    underBar.textContent = '';
    buttons.forEach((b) => underBar.appendChild(b));
  }

  // =========================================================================
  // Yorumları "En Yeni" Sırala & Özel CSS
  // =========================================================================
  function sortCommentsNewest(videoId) {
    if (!videoId || commentsSortedForVideo === videoId) return;
    const sortMenu = document.querySelector('#comments yt-sort-filter-sub-menu-renderer');
    if (!sortMenu) return;

    const items = sortMenu.querySelectorAll('tp-yt-paper-listbox a.yt-simple-endpoint');
    if (items.length > 1) {
      for (let i = 0; i < items.length; i++) {
        const txt = items[i].textContent || '';
        if (DeepYt.matchesKeywordList && DeepYt.matchesKeywordList(txt, 'newestComments')) {
          commentsSortedForVideo = videoId;
          items[i].click();
          return;
        }
      }
    } else {
      const trigger = sortMenu.querySelector('#trigger, tp-yt-paper-button');
      if (trigger && !sortMenu.dataset.dytSortTriggered) {
        sortMenu.dataset.dytSortTriggered = '1';
        trigger.click();
        setTimeout(() => {
          const menuItems = sortMenu.querySelectorAll('tp-yt-paper-listbox a.yt-simple-endpoint');
          for (let i = 0; i < menuItems.length; i++) {
            if (
              DeepYt.matchesKeywordList &&
              DeepYt.matchesKeywordList(menuItems[i].textContent || '', 'newestComments')
            ) {
              commentsSortedForVideo = videoId;
              menuItems[i].click();
              break;
            }
          }
        }, 120);
      }
    }
  }

  function sanitizeCssFallback(rawCss) {
    if (typeof rawCss !== 'string') return '';
    let css = rawCss.slice(0, 32768).replace(/\/\*[\s\S]*?\*\//g, '');
    css = css
      .replace(/@import[^;]*(;|$)/gi, '')
      .replace(/url\s*\([^)]*\)/gi, 'none')
      .replace(/expression\s*\([^)]*\)/gi, '')
      .replace(/-moz-binding\s*:[^;]*(;|$)/gi, '')
      .replace(/behavior\s*:[^;]*(;|$)/gi, '');
    const check = css.replace(/\\/g, '');
    if (/(@import\b|url\s*\(|expression\s*\(|-moz-binding\s*:|behavior\s*:)/i.test(check)) {
      return '';
    }
    return css.trim();
  }

  function syncCustomCss(state) {
    let styleEl = document.getElementById('dyt-custom-css');
    const rawCss = state.custom_css || '';
    const safeCss =
      DeepYt.storage && typeof DeepYt.storage.sanitizeCustomCss === 'function'
        ? DeepYt.storage.sanitizeCustomCss(rawCss)
        : sanitizeCssFallback(rawCss);
    const active = state.global_enable === true && state.custom_css_enabled === true && safeCss;
    if (!active) {
      if (styleEl) styleEl.remove();
      return;
    }
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'dyt-custom-css';
      (document.head || document.documentElement).appendChild(styleEl);
    }
    if (styleEl.textContent !== safeCss) {
      styleEl.textContent = safeCss;
    }
  }

  function dismissStillWatching() {
    const dialogs = document.querySelectorAll('yt-confirm-dialog-renderer, tp-yt-paper-dialog');
    for (let i = 0; i < dialogs.length; i++) {
      const dlg = dialogs[i];
      if (dlg.offsetParent === null) continue;
      const text = dlg.textContent || '';
      if (DeepYt.matchesKeywordList && DeepYt.matchesKeywordList(text, 'stillWatching')) {
        const confirmBtn = dlg.querySelector(
          '#confirm-button button, yt-button-renderer#confirm-button, button[aria-label]'
        );
        if (confirmBtn && typeof confirmBtn.click === 'function') confirmBtn.click();
      }
    }
  }

  function preferOriginalAudio(player, videoId) {
    if (!player || audioCheckedForVideo === videoId) return;
    audioCheckedForVideo = videoId;
    try {
      if (
        typeof player.getAvailableAudioTracks === 'function' &&
        typeof player.setAudioTrack === 'function'
      ) {
        const tracks = player.getAvailableAudioTracks();
        if (Array.isArray(tracks) && tracks.length > 1) {
          const orig = tracks.find((tr) => {
            const name = (tr && (tr.name || tr.displayName || '')).toString();
            return (
              (tr && tr.isDefault) ||
              (DeepYt.matchesKeywordList && DeepYt.matchesKeywordList(name, 'originalAudio'))
            );
          });
          if (orig) player.setAudioTrack(orig);
        }
      }
    } catch {
      // yoksay
    }
  }

  function run({ state, context, changedKeys } = {}) {
    const cfg = state || DeepYt.state || {};
    syncCustomCss(cfg);

    if (cfg.global_enable !== true) {
      syncLightsOff({ global_enable: false });
      return;
    }

    if (context && context.page === 'channel' && cfg.disable_channel_autoplay) {
      const chVideo = document.querySelector('ytd-channel-video-player-renderer video');
      if (chVideo && !chVideo.paused) chVideo.pause();
    }

    if (cfg.auto_dismiss_still_watching) {
      dismissStillWatching();
    }

    if (!context || context.page !== 'watch') {
      syncLightsOff({ global_enable: false });
      return;
    }

    const videoId = getCurrentVideoId();
    if (videoId && videoId !== lastVideoId) {
      lastVideoId = videoId;
      loopA = null;
      loopB = null;
      miniDismissed = false;
      pausedByBg = false;
    }

    const player = document.getElementById('movie_player');
    const video = player ? player.querySelector('video.html5-main-video') : null;
    const isAdActive = DeepYt.modules.ads && DeepYt.modules.ads.isAdActive();

    if (video) bindVideoEvents(video);
    if (player && video) {
      bindWheelControls(player, video);
      setupMiniObserver(cfg, player);
      renderControlBar(player, video, cfg);
    }

    syncLightsOff(cfg);

    if (cfg.comments_sort_newest && videoId) {
      sortCommentsNewest(videoId);
    }

    if (cfg.disable_autoplay) {
      ensureAutoplayOff(5);
    } else {
      clearTimeout(autoplayRetryTimer);
      autoplayRetryTimer = null;
    }

    if (cfg.disable_ambient_mode) {
      const cinematics = document.getElementById('cinematics');
      if (cinematics) cinematics.style.display = 'none';
    }

    if (cfg.enable_theater_mode && videoId && theaterAppliedForVideo !== videoId) {
      const flexy = document.querySelector('ytd-watch-flexy');
      if (flexy && !flexy.hasAttribute('theater')) {
        const sizeBtn = document.querySelector('.ytp-size-button');
        if (sizeBtn) {
          sizeBtn.click();
          theaterAppliedForVideo = videoId;
        }
      } else if (flexy && flexy.hasAttribute('theater')) {
        theaterAppliedForVideo = videoId;
      }
    }

    if (cfg.auto_expand_description && videoId && descExpandedForVideo !== videoId) {
      const expandBtn = document.querySelector('ytd-watch-metadata #description #expand');
      if (expandBtn && expandBtn.offsetParent !== null) {
        expandBtn.click();
        descExpandedForVideo = videoId;
      }
    }

    const speedSettingChanged =
      Array.isArray(changedKeys) && changedKeys.includes('default_playback_speed');
    const desiredRate = Number(cfg.default_playback_speed) || 1;
    if (
      !isAdActive &&
      video &&
      videoId &&
      (speedAppliedForVideo !== videoId ||
        speedSettingChanged ||
        (lastAppliedDefaultSpeed !== null && lastAppliedDefaultSpeed !== desiredRate))
    ) {
      if (desiredRate !== 1 || speedSettingChanged || lastAppliedDefaultSpeed !== null) {
        applyPlaybackSpeed(player, video, desiredRate);
        renderControlBar(player, video, cfg);
      }
      speedAppliedForVideo = videoId;
      lastAppliedDefaultSpeed = desiredRate;
    }

    if (!isAdActive && player && videoId && qualityAppliedForVideo !== videoId) {
      const qKey = QUALITY_MAP[cfg.default_quality];
      if (qKey && typeof player.setPlaybackQualityRange === 'function') {
        try {
          player.setPlaybackQualityRange(qKey, qKey);
          qualityAppliedForVideo = videoId;
        } catch {
          // yoksay
        }
      }
    }

    if (cfg.prefer_original_audio && player && videoId) {
      preferOriginalAudio(player, videoId);
    }

    if (video) {
      applyVolumeBoost(video, cfg.volume_boost_level);
      updateRealRemainingTime(video, cfg);
    }
  }

  DeepYt.modules = DeepYt.modules || {};
  DeepYt.modules.playerUx = { run };
})(globalThis);
