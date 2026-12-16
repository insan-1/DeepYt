'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function createStatsHarness() {
  const store = {};
  let messageListener = null;

  const mockExtApi = {
    storage: {
      local: {
        async get(keys) {
          if (keys === null || keys === undefined) return JSON.parse(JSON.stringify(store));
          if (typeof keys === 'string') {
            return keys in store ? { [keys]: JSON.parse(JSON.stringify(store[keys])) } : {};
          }
          if (Array.isArray(keys)) {
            const out = {};
            for (const k of keys) {
              if (k in store) out[k] = JSON.parse(JSON.stringify(store[k]));
            }
            return out;
          }
          return {};
        },
        async set(patch) {
          for (const [k, v] of Object.entries(patch)) {
            store[k] = JSON.parse(JSON.stringify(v));
          }
        },
        async clear() {
          for (const k of Object.keys(store)) delete store[k];
        },
      },
      onChanged: { addListener() {} },
    },
    runtime: {
      onInstalled: { addListener() {} },
      onStartup: { addListener() {} },
      onMessage: {
        addListener(fn) {
          messageListener = fn;
        },
      },
    },
    alarms: {
      create() {},
      onAlarm: { addListener() {} },
    },
  };

  const sandbox = {
    console,
    Date,
    Math,
    Set,
    Map,
    Array,
    Object,
    String,
    Number,
    Boolean,
    JSON,
    RegExp,
    Error,
    TextEncoder,
    Uint8Array,
    Promise,
    crypto: globalThis.crypto,
    browser: mockExtApi,
  };
  sandbox.globalThis = sandbox;

  const root = path.resolve(__dirname, '..');
  for (const rel of [
    'src/shared/browser-api.js',
    'src/shared/defaults.js',
    'src/shared/storage.js',
    'src/background/service-worker.js',
  ]) {
    const code = fs.readFileSync(path.join(root, rel), 'utf8');
    vm.runInNewContext(code, sandbox, { filename: rel });
  }

  return {
    DeepYt: sandbox.DeepYt,
    storage: sandbox.DeepYt.storage,
    store,
    sendMessage: (msg) => messageListener && messageListener(msg, {}),
  };
}

test('Delta birleştirme, 24 saatlik dilim dağıtımı ve çoklu sekme kuyruk güvenliği', async () => {
  const { storage, store, sendMessage } = createStatsHarness();

  // Aynı anda 3 sekmeden gelen deltalar tek kuyrukta yarışsız birleştirilmeli
  sendMessage({
    type: 'dyt-watch-delta',
    delta: {
      dateKey: '2026-12-16',
      hour: 22,
      seconds: 120,
      isShorts: false,
      folderIds: ['fld_oyun'],
      videoHash: 'vid_a',
    },
  });
  sendMessage({
    type: 'dyt-watch-delta',
    delta: {
      dateKey: '2026-12-16',
      hour: 22,
      seconds: 45,
      isShorts: false,
      folderIds: ['fld_oyun'],
      videoHash: 'vid_a', // aynı video -> videoCount tekrar artmamalı
    },
  });
  sendMessage({
    type: 'dyt-watch-delta',
    delta: {
      dateKey: '2026-12-16',
      hour: 23,
      seconds: 30,
      isShorts: true,
      folderIds: [],
      videoHash: 'vid_b',
    },
  });

  // Kuyruğun tamamlanmasını bekle
  await new Promise((r) => setTimeout(r, 30));

  const stats = store.watch_stats_v1;
  assert.ok(stats && stats.days['2026-12-16']);
  const day = stats.days['2026-12-16'];
  assert.equal(day.totalSec, 195);
  assert.equal(day.shortsSec, 30);
  assert.equal(day.videoCount, 2);
  assert.equal(day.hours[22], 165);
  assert.equal(day.hours[23], 30);
  assert.equal(day.folders.fld_oyun, 165);
  assert.equal(day.uncategorizedSec, 30);

  // Doğrudan applyWatchDelta testi
  const next = storage.applyWatchDelta(
    stats,
    { dateKey: '2026-12-16', hour: 0, seconds: 60, isShorts: false, folderIds: ['fld_dev'] },
    true
  );
  assert.equal(next.days['2026-12-16'].hours[0], 60);
  assert.equal(next.days['2026-12-16'].folders.fld_dev, 60);
  assert.equal(next.days['2026-12-16'].videoCount, 3);
});

test('Gece Hırsızı (uyku saati) hesaplaması kesirli ve gece yarısı aşan aralıkları doğru hesaplar', () => {
  const { storage } = createStatsHarness();
  const hours = new Array(24).fill(0);
  hours[0] = 3600; // 00:00-01:00 -> 00:30-07:00 ile yarısı (1800 sn) çakışır
  hours[2] = 1200; // 02:00-03:00 -> tamamı (1200 sn)
  hours[7] = 900;  // 07:00-08:00 -> 0 sn
  hours[15] = 600; // 15:00-16:00 -> 0 sn

  assert.equal(storage.computeSleepSeconds(hours, '00:30', '07:00'), 3000);

  // Gece yarısı öncesi başlayan aralık: 23:00 - 06:00
  const hours2 = new Array(24).fill(0);
  hours2[23] = 500;
  hours2[1] = 400;
  hours2[6] = 300;
  assert.equal(storage.computeSleepSeconds(hours2, '23:00', '06:00'), 900);
});

test('Merge / Replace JSON Import ve bozuk veri reddi (24 saat kontrolü + prototype pollution)', async () => {
  const { storage } = createStatsHarness();

  const h1 = new Array(24).fill(0);
  h1[10] = 100;
  const h2 = new Array(24).fill(0);
  h2[10] = 50;
  h2[20] = 200;

  await storage.importStats(
    {
      schema: 'deepyt-stats',
      version: 1,
      stats: {
        version: 1,
        days: {
          '2026-12-15': { totalSec: 100, shortsSec: 20, videoCount: 1, hours: h1, folders: { f1: 80 }, uncategorizedSec: 20 },
        },
      },
    },
    'replace'
  );

  // Merge: aynı günün saatleri, klasörleri ve toplamları toplanmalı
  await storage.importStats(
    JSON.stringify({
      schema: 'deepyt-stats',
      version: 1,
      stats: {
        version: 1,
        days: {
          '2026-12-15': { totalSec: 250, shortsSec: 0, videoCount: 2, hours: h2, folders: { f1: 150 }, uncategorizedSec: 100 },
        },
      },
    }),
    'merge'
  );

  const exported = await storage.exportStats();
  assert.equal(exported.schema, 'deepyt-stats');
  assert.equal(exported.stats.days['2026-12-15'].totalSec, 350);
  assert.equal(exported.stats.days['2026-12-15'].hours[10], 150);
  assert.equal(exported.stats.days['2026-12-15'].hours[20], 200);
  assert.equal(exported.stats.days['2026-12-15'].folders.f1, 230);

  // Replace: eski veriyi silip yenisini yazmalı
  await storage.importStats(
    {
      schema: 'deepyt-stats',
      version: 1,
      stats: {
        version: 1,
        days: {
          '2026-12-16': { totalSec: 50, shortsSec: 0, videoCount: 1, hours: h2, folders: {}, uncategorizedSec: 50 },
        },
      },
    },
    'replace'
  );
  const afterReplace = await storage.exportStats();
  assert.equal('2026-12-15' in afterReplace.stats.days, false);
  assert.equal(afterReplace.stats.days['2026-12-16'].totalSec, 50);

  // Bozuk 24 elemanlı olmayan hours dizisi reddedilmeli
  await assert.rejects(
    () =>
      storage.importStats({
        schema: 'deepyt-stats',
        version: 1,
        stats: {
          version: 1,
          days: {
            '2026-12-16': { totalSec: 10, shortsSec: 0, videoCount: 1, hours: [1, 2, 3], folders: {}, uncategorizedSec: 10 },
          },
        },
      }),
    /tam 24 eleman/
  );

  // Geçersiz tarih anahtarı reddedilmeli
  await assert.rejects(
    () =>
      storage.importStats({
        schema: 'deepyt-stats',
        version: 1,
        stats: { version: 1, days: { 'gecersiz-tarih': { totalSec: 10, hours: h1 } } },
      }),
    /Geçersiz tarih/
  );

  // Prototype pollution engellenmeli
  const polluted = JSON.stringify({
    schema: 'deepyt-stats',
    version: 1,
    stats: {
      version: 1,
      days: {
        __proto__: { polluted: true },
        '2026-12-16': { totalSec: 10, shortsSec: 0, videoCount: 1, hours: h1, folders: { __proto__: 99 }, uncategorizedSec: 10 },
      },
    },
  });
  await storage.importStats(polluted, 'replace');
  assert.equal({}.polluted, undefined);
});

test('watch-tracker.js wall-clock delta sayar (2x hızı gerçek süre sayar) ve reklamda durur', () => {
  const root = path.resolve(__dirname, '..');
  const code = fs.readFileSync(path.join(root, 'src/content/modules/watch-tracker.js'), 'utf8');

  let nowMs = 1_700_000_000_000;
  const sentMessages = [];
  const videoListeners = new Map();
  const docListeners = new Map();
  const winListeners = new Map();
  const adClasses = new Set();

  const video = {
    paused: true,
    ended: false,
    playbackRate: 2.0, // 2x hızda oynasa bile gerçek wall-clock saniye sayılmalı
    addEventListener(type, fn) {
      videoListeners.set(type, fn);
    },
    removeEventListener(type) {
      videoListeners.delete(type);
    },
  };

  const sandbox = {
    console,
    Math,
    Set,
    Array,
    String,
    Number,
    URLSearchParams,
    Date: class extends Date {
      constructor(val) {
        super(val === undefined ? nowMs : val);
      }
      static now() {
        return nowMs;
      }
    },
    setInterval: () => 1,
    clearInterval: () => {},
    location: { pathname: '/watch', search: '?v=dQw4w9WgXcQ' },
    document: {
      visibilityState: 'visible',
      getElementById: (id) =>
        id === 'movie_player' ? { classList: { contains: (c) => adClasses.has(c) } } : null,
      querySelector: (sel) => (sel === 'video.html5-main-video' ? video : null),
      addEventListener(type, fn) {
        docListeners.set(type, fn);
      },
      removeEventListener(type) {
        docListeners.delete(type);
      },
    },
    addEventListener(type, fn) {
      winListeners.set(type, fn);
    },
    removeEventListener(type) {
      winListeners.delete(type);
    },
    browser: {
      runtime: {
        sendMessage: async (msg) => {
          sentMessages.push(msg);
        },
      },
    },
  };
  sandbox.globalThis = sandbox;
  sandbox.DeepYt = {
    state: {
      global_enable: true,
      watch_time_enabled: true,
      watch_tracking_enabled: true,
      watch_track_background: false,
      folders: [],
    },
  };

  vm.runInNewContext(code, sandbox, { filename: 'src/content/modules/watch-tracker.js' });
  const tracker = sandbox.DeepYt.modules.watchTracker;
  tracker.run();

  // Video başlar -> 10 gerçek saniye geçer -> pause olur (2x hızda bile 10 sn sayılmalı)
  video.paused = false;
  videoListeners.get('play')();
  nowMs += 10_000;
  video.paused = true;
  videoListeners.get('pause')();

  assert.equal(sentMessages.length, 1);
  assert.equal(sentMessages[0].type, 'dyt-watch-delta');
  assert.equal(sentMessages[0].delta.seconds, 10);
  assert.equal(sentMessages[0].delta.isShorts, false);
  assert.ok(sentMessages[0].delta.videoHash.length > 0);

  // Reklam oynarken (.ad-showing) süre sayılmamalı
  adClasses.add('ad-showing');
  video.paused = false;
  videoListeners.get('play')();
  nowMs += 15_000;
  video.paused = true;
  videoListeners.get('pause')();
  assert.equal(sentMessages.length, 1);

  // Video zaten oynuyorken run() çağrıldığında play olayı beklemeden oturum başlamalı ve CHECKPOINT_MS 15sn olmalı
  adClasses.clear();
  tracker._resetForTest();
  assert.equal(tracker.CHECKPOINT_MS, 15000);
  video.paused = false;
  video.readyState = 4;
  tracker.run();
  nowMs += 15_000;
  tracker.flushDelta(nowMs);
  assert.equal(sentMessages.length, 2);
  assert.equal(sentMessages[1].delta.seconds, 15);
});

test('Eski watch_time_today_seconds verisi migrateStorageIfNeeded ile bugünün watch_stats_v1 kaydına aktarılır', async () => {
  const { storage, store } = createStatsHarness();
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const currentHour = now.getHours();

  store.watch_time_date = today;
  store.watch_time_today_seconds = 480; // 8 dakika

  const migrated = await storage.migrateStorageIfNeeded();
  const day = migrated.watch_stats_v1.days[today];
  assert.ok(day);
  assert.equal(day.totalSec, 480);
  assert.equal(day.uncategorizedSec, 480);
  assert.equal(day.hours[currentHour], 480);

  // İkinci kez çağrıldığında çift sayma yapmamalı
  const second = await storage.migrateStorageIfNeeded();
  assert.equal(second.watch_stats_v1.days[today].totalSec, 480);
});
