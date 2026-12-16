'use strict';

/**
 * DeepYt — MV3 Background Event Page (Firefox) / Service Worker (Chromium)
 * Zamanlama (alarms), tek sekme oynatma ve merkezi izleme analizi kuyruğunu yürütür.
 */
if (typeof importScripts === 'function' && (!globalThis.DeepYt || !globalThis.DeepYt.storage)) {
  importScripts('../shared/browser-api.js', '../shared/defaults.js', '../shared/storage.js');
}
const extApi = (globalThis.DeepYt && globalThis.DeepYt.extApi) || globalThis.browser || globalThis.chrome;
const SCHEDULE_ALARM = 'dyt-schedule-check';
const PERIODIC_KEYS = [
  'global_enable',
  'schedule_enabled',
  'schedule_days',
  'schedule_start',
  'schedule_end',
  'watch_time_date',
  'watch_time_today_seconds',
];

function getTodayDateString() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function checkScheduleWindow(settings) {
  if (!settings || !settings.schedule_enabled) return false;
  const now = new Date();
  const days = Array.isArray(settings.schedule_days) ? settings.schedule_days : [];
  if (!days.includes(now.getDay())) return false;

  const [sh, sm] = String(settings.schedule_start || '09:00').split(':').map(Number);
  const [eh, em] = String(settings.schedule_end || '18:00').split(':').map(Number);
  if (!Number.isFinite(sh) || !Number.isFinite(eh)) return false;

  const nowMins = now.getHours() * 60 + now.getMinutes();
  const startMins = sh * 60 + (sm || 0);
  const endMins = eh * 60 + (em || 0);

  if (startMins <= endMins) {
    return nowMins >= startMins && nowMins <= endMins;
  }
  return nowMins >= startMins || nowMins <= endMins;
}

async function runPeriodicChecks() {
  try {
    const data = await extApi.storage.local.get(PERIODIC_KEYS);
    const defaults = (globalThis.DeepYt && globalThis.DeepYt.DEFAULT_SETTINGS) || {};
    const settings = Object.assign({}, defaults, data || {});
    const patch = {};

    const today = getTodayDateString();
    if (settings.watch_time_date !== today) {
      patch.watch_time_date = today;
      patch.watch_time_today_seconds = 0;
    }

    if (settings.schedule_enabled && checkScheduleWindow(settings)) {
      if (settings.global_enable !== true) {
        patch.global_enable = true;
      }
    }

    if (Object.keys(patch).length > 0) {
      await extApi.storage.local.set(patch);
    }
  } catch {
    // Arka plan kontrolü sessizce devam eder
  }
}

extApi.runtime.onInstalled.addListener(async () => {
  try {
    const storageApi = globalThis.DeepYt && globalThis.DeepYt.storage;
    if (storageApi && typeof storageApi.migrateStorageIfNeeded === 'function') {
      await storageApi.migrateStorageIfNeeded();
    } else {
      const current = (await extApi.storage.local.get(null)) || {};
      const defaults = (globalThis.DeepYt && globalThis.DeepYt.DEFAULT_SETTINGS) || {};
      const missing = {};
      for (const [k, v] of Object.entries(defaults)) {
        if (!(k in current) || current[k] === undefined) missing[k] = v;
      }
      if (!('storage_schema_version' in current)) {
        missing.storage_schema_version = 1;
      }
      if (Object.keys(missing).length > 0) {
        await extApi.storage.local.set(missing);
      }
    }
    extApi.alarms.create(SCHEDULE_ALARM, { periodInMinutes: 1 });
  } catch {
    // yoksay
  }
});

extApi.runtime.onStartup.addListener(async () => {
  try {
    const storageApi = globalThis.DeepYt && globalThis.DeepYt.storage;
    if (storageApi && typeof storageApi.migrateStorageIfNeeded === 'function') {
      await storageApi.migrateStorageIfNeeded();
    }
  } catch {
    // yoksay
  }
  extApi.alarms.create(SCHEDULE_ALARM, { periodInMinutes: 1 });
  runPeriodicChecks();
});

extApi.alarms.onAlarm.addListener((alarm) => {
  if (alarm && alarm.name === SCHEDULE_ALARM) {
    runPeriodicChecks();
  }
});

// Tek sekme oynatma eşgüdümü & merkezi izleme zamanı delta kuyruğu
let watchStatsQueue = Promise.resolve();
const seenDailyVideos = new Map();

function markSessionVideoSeen(dateKey, videoHash) {
  if (!dateKey || !videoHash || typeof videoHash !== 'string') return false;
  if (!seenDailyVideos.has(dateKey)) {
    // Eski günlerin oturum içi önbelleğini temizle (bellek sızıntısı yok)
    if (seenDailyVideos.size > 3) {
      seenDailyVideos.clear();
    }
    seenDailyVideos.set(dateKey, new Set());
  }
  const set = seenDailyVideos.get(dateKey);
  if (set.has(videoHash)) return false;
  if (set.size < 5000) {
    set.add(videoHash);
  }
  return true;
}

function enqueueWatchDelta(delta) {
  watchStatsQueue = watchStatsQueue
    .then(async () => {
      if (!delta || typeof delta !== 'object') return;
      const dateKey = String(delta.dateKey || '');
      const sec = Math.round(Number(delta.seconds) || 0);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey) || sec <= 0) return;

      const storageApi = globalThis.DeepYt && globalThis.DeepYt.storage;
      const data = await extApi.storage.local.get([
        'watch_stats_v1',
        'watch_time_date',
        'watch_time_today_seconds',
      ]);

      const isNewVideo = markSessionVideoSeen(dateKey, delta.videoHash);
      let nextStats;
      if (storageApi && typeof storageApi.applyWatchDelta === 'function') {
        nextStats = storageApi.applyWatchDelta(data.watch_stats_v1, delta, isNewVideo);
      } else {
        const base =
          data.watch_stats_v1 && data.watch_stats_v1.days
            ? data.watch_stats_v1
            : { version: 1, days: {} };
        if (!base.days[dateKey]) {
          base.days[dateKey] = {
            totalSec: 0,
            shortsSec: 0,
            videoCount: 0,
            hours: new Array(24).fill(0),
            folders: {},
            uncategorizedSec: 0,
          };
        }
        const day = base.days[dateKey];
        const hr = Math.max(0, Math.min(23, Math.floor(Number(delta.hour) || 0)));
        day.totalSec += sec;
        day.hours[hr] = (day.hours[hr] || 0) + sec;
        if (delta.isShorts) day.shortsSec += sec;
        if (Array.isArray(delta.folderIds) && delta.folderIds.length > 0) {
          for (const fid of delta.folderIds) {
            day.folders[fid] = (day.folders[fid] || 0) + sec;
          }
        } else {
          day.uncategorizedSec += sec;
        }
        if (isNewVideo) day.videoCount += 1;
        nextStats = base;
      }

      const patch = { watch_stats_v1: nextStats };
      const today = getTodayDateString();
      if (dateKey === today) {
        const curTodaySec =
          data.watch_time_date === today ? Number(data.watch_time_today_seconds) || 0 : 0;
        patch.watch_time_date = today;
        patch.watch_time_today_seconds = curTodaySec + sec;
      }

      await extApi.storage.local.set(patch);
    })
    .catch(() => {
      // Kuyruk hatası sonraki deltaları bloklamasın
    });
  return watchStatsQueue;
}

if (extApi.runtime && extApi.runtime.onMessage) {
  extApi.runtime.onMessage.addListener((msg, sender) => {
    if (!msg) return;
    if (msg.type === 'dyt-watch-delta') {
      enqueueWatchDelta(msg.delta);
      return;
    }
    if (msg.type !== 'dyt-tab-playing' || !extApi.tabs) return;
    const senderTabId = sender && sender.tab ? sender.tab.id : null;
    extApi.tabs
      .query({ url: ['*://*.youtube.com/*', '*://youtube.com/*'] })
      .then((tabs) => {
        for (const tab of tabs || []) {
          if (tab.id && tab.id !== senderTabId) {
            extApi.tabs
              .sendMessage(tab.id, { type: 'dyt-pause-playback', tabId: msg.tabId })
              .catch(() => {});
          }
        }
      })
      .catch(() => {});
  });
}
