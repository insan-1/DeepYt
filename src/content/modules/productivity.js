'use strict';

/**
 * DeepYt — Verimlilik: Arama Odaklama, Zamanlama Kontrolü ve Günlük İzleme Süresi Takibi
 */
(function initProductivity(global) {
  const DeepYt = (global.DeepYt = global.DeepYt || {});

  let autofocusDone = false;

  function todayKey() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function isWithinSchedule(state) {
    if (!state.schedule_enabled) return false;
    const now = new Date();
    const days = Array.isArray(state.schedule_days) ? state.schedule_days : [];
    if (!days.includes(now.getDay())) return false;

    const [sh, sm] = String(state.schedule_start || '09:00').split(':').map(Number);
    const [eh, em] = String(state.schedule_end || '18:00').split(':').map(Number);
    if (!Number.isFinite(sh) || !Number.isFinite(eh)) return false;

    const nowMins = now.getHours() * 60 + now.getMinutes();
    const startMins = sh * 60 + (sm || 0);
    const endMins = eh * 60 + (em || 0);

    if (startMins <= endMins) {
      return nowMins >= startMins && nowMins <= endMins;
    }
    return nowMins >= startMins || nowMins <= endMins;
  }

  function updateLimitOverlay(state) {
    const existing = document.getElementById('dyt_watch_limit_overlay');
    const limitMins = Number(state.watch_time_limit_minutes) || 0;
    const today = todayKey();
    const seconds = state.watch_time_date === today ? Number(state.watch_time_today_seconds) || 0 : 0;

    const exceeded =
      state.global_enable === true &&
      state.watch_time_enabled === true &&
      limitMins > 0 &&
      seconds >= limitMins * 60;

    if (!exceeded) {
      if (existing) existing.remove();
      return;
    }

    const video = document.querySelector('video.html5-main-video');
    if (video && !video.paused) video.pause();

    if (existing) return;

    const overlay = document.createElement('div');
    overlay.id = 'dyt_watch_limit_overlay';
    overlay.style.cssText = [
      'position:fixed',
      'inset:0',
      'z-index:999999',
      'background:rgba(13,15,20,0.96)',
      'color:#f4f4f5',
      'display:flex',
      'flex-direction:column',
      'align-items:center',
      'justify-content:center',
      'gap:14px',
      'font-family:system-ui,-apple-system,sans-serif',
      'text-align:center',
      'padding:24px',
    ].join(';');

    const title = document.createElement('h2');
    title.textContent = 'DeepYt';
    title.style.cssText = 'margin:0;color:#e11d48;font-size:24px;';

    const msg = document.createElement('p');
    const lang = state.language || 'tr';
    msg.textContent = DeepYt.t ? DeepYt.t('watchLimitReached', lang) : 'Daily limit reached.';
    msg.style.cssText = 'margin:0;font-size:16px;max-width:420px;line-height:1.5;';

    const sub = document.createElement('span');
    sub.textContent = `${Math.floor(seconds / 60)} / ${limitMins} dk`;
    sub.style.cssText = 'font-size:13px;opacity:0.7;';

    overlay.appendChild(title);
    overlay.appendChild(msg);
    overlay.appendChild(sub);
    (document.body || document.documentElement).appendChild(overlay);
  }

  async function flushWatchTime() {
    if (pendingSeconds <= 0) return;
    const add = pendingSeconds;
    pendingSeconds = 0;

    try {
      const today = todayKey();
      const stored = await DeepYt.storage.get(['watch_time_today_seconds', 'watch_time_date']);
      const base = stored.watch_time_date === today ? Number(stored.watch_time_today_seconds) || 0 : 0;
      const next = base + add;
      await DeepYt.storage.set({
        watch_time_date: today,
        watch_time_today_seconds: next,
      });
    } catch {
      // yoksay
    }
  }

  function startWatchTimer() {
    if (watchTimerId) return;
    watchTimerId = global.setInterval(() => {
      const state = DeepYt.state || {};
      if (!state.watch_time_enabled) return;
      if (document.visibilityState !== 'visible') return;

      pendingSeconds += 1;
      if (pendingSeconds >= 5) {
        flushWatchTime();
      }
    }, 1000);

    global.addEventListener('beforeunload', () => {
      flushWatchTime();
    });
  }

  function run({ state } = {}) {
    const cfg = state || DeepYt.state || {};

    // Otomatik arama odaklama
    if (cfg.global_enable === true && cfg.autofocus_search && !autofocusDone) {
      const searchInput = document.querySelector(
        'input#search, input.ytSearchboxComponentInput'
      );
      if (searchInput && document.activeElement !== searchInput) {
        searchInput.focus();
        autofocusDone = true;
      }
    }

    // Zamanlama durumu işaretleme
    const schedActive = isWithinSchedule(cfg);
    document.documentElement.setAttribute('data-dyt-schedule-active', String(schedActive));
    if (schedActive && cfg.schedule_lock_power && cfg.global_enable !== true) {
      DeepYt.storage.set({ global_enable: true }).catch(() => {});
    }

    updateLimitOverlay(cfg);
  }

  DeepYt.modules = DeepYt.modules || {};
  DeepYt.modules.productivity = { run, isWithinSchedule };
})(globalThis);
