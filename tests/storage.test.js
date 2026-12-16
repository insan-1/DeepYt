'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

async function createStorageHarness() {
  const store = {};
  const attrs = new Map();

  const mockExtApi = {
    storage: {
      local: {
        async get(keys) {
          if (keys === null || keys === undefined) {
            return JSON.parse(JSON.stringify(store));
          }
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
      onChanged: {
        addListener() {},
      },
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
    crypto: globalThis.crypto,
    browser: mockExtApi,
    document: {
      documentElement: {
        setAttribute(k, v) {
          attrs.set(k, v);
        },
        getAttribute(k) {
          return attrs.get(k) ?? null;
        },
      },
    },
    location: { href: 'https://www.youtube.com/' },
  };
  sandbox.globalThis = sandbox;

  const root = path.resolve(__dirname, '..');
  const scripts = [
    'src/shared/browser-api.js',
    'src/shared/defaults.js',
    'src/shared/storage.js',
    'src/content/core/bootstrap.js',
  ];

  for (const rel of scripts) {
    const code = fs.readFileSync(path.join(root, rel), 'utf8');
    vm.runInNewContext(code, sandbox, { filename: rel });
  }

  await sandbox.DeepYt.bootstrap.init();
  return { DeepYt: sandbox.DeepYt, store, attrs };
}

test('3 modlu JSON Export/Import: settings, folders (merge & replace), full', async () => {
  const { DeepYt } = await createStorageHarness();
  const { storage } = DeepYt;

  await storage.set({
    hide_all_shorts: true,
    general_shrink_columns: '7',
    folders: [
      {
        id: 'fld_1',
        name: 'Oyun',
        icon: '🎮',
        color: '#e11d48',
        order: 0,
        channels: [{ handle: '@kanalA', name: 'Kanal A' }],
      },
    ],
  });

  // 1. Sadece Ayarlar Export / Import
  const exportedSettings = await storage.exportSettings({ includeFolders: false });
  assert.equal(exportedSettings.schema, 'deepyt-settings');
  assert.equal(exportedSettings.settings.hide_all_shorts, true);
  assert.equal(exportedSettings.settings.general_shrink_columns, '7');
  assert.equal('folders' in exportedSettings.settings, false);

  await storage.set({ hide_all_shorts: false, general_shrink_columns: '5' });
  const resSet = await storage.importSettings(JSON.stringify(exportedSettings));
  assert.ok(resSet.importedKeys > 0);
  const afterSet = await storage.getAll();
  assert.equal(afterSet.hide_all_shorts, true);
  assert.equal(afterSet.general_shrink_columns, '7');

  // 2. Sadece Klasörler Export / Import (merge & replace)
  const exportedFolders = await storage.exportFolders();
  assert.equal(exportedFolders.schema, 'deepyt-folders');
  assert.equal(exportedFolders.folderCount, 1);

  const incomingMerge = {
    schema: 'deepyt-folders',
    version: 1,
    folders: [
      {
        id: 'fld_1',
        name: 'Oyun',
        channels: [{ handle: '@kanalB', name: 'Kanal B' }],
      },
      {
        id: 'fld_2',
        name: 'Yazılım',
        channels: [{ handle: '@kanalC', name: 'Kanal C' }],
      },
    ],
  };

  const mergeRes = await storage.importFolders(incomingMerge, 'merge');
  assert.equal(mergeRes.mode, 'merge');
  assert.equal(mergeRes.folderCount, 2);
  const mergedData = await storage.get('folders');
  assert.equal(mergedData.folders[0].channels.length, 2);

  const replaceRes = await storage.importFolders(exportedFolders, 'replace');
  assert.equal(replaceRes.mode, 'replace');
  assert.equal(replaceRes.folderCount, 1);

  // 3. Tam Yedek Export / Import
  const full = await storage.exportFullBackup();
  assert.equal(full.schema, 'deepyt-full-backup');
  assert.equal(full.folders.length, 1);
  await storage.resetAll({ preserveFolders: false });
  const fullRes = await storage.importFullBackup(JSON.stringify(full), 'replace');
  assert.equal(fullRes.folderCount, 1);
  const afterFull = await storage.getAll();
  assert.equal(afterFull.hide_all_shorts, true);
  assert.equal(afterFull.folders.length, 1);
});

test('Bozuk JSON ve hatalı şema reddedilir', async () => {
  const { DeepYt } = await createStorageHarness();
  const { storage } = DeepYt;

  await assert.rejects(() => storage.importSettings('{bozuk-json'), /Geçersiz JSON/);
  await assert.rejects(() => storage.importSettings({ schema: 'unknown', version: 1, settings: {} }), /geçerli bir DeepYt ayar yedeği değil/);
  await assert.rejects(() => storage.importFolders({ schema: 'deepyt-folders', version: 99, folders: [] }), /Desteklenmeyen/);
  await assert.rejects(() => storage.importFullBackup({ schema: 'wrong', version: 1 }), /tam yedeği değil/);
});

test('Eski DerinYt yedekleri geriye dönük sorunsuz içe aktarılır', async () => {
  const { DeepYt } = await createStorageHarness();
  const { storage } = DeepYt;

  const legacySettings = {
    schema: 'derinyt-settings',
    version: 1,
    settings: { hide_voice_search: true, hide_homepage: true },
  };
  await storage.importSettings(legacySettings);
  let all = await storage.getAll();
  assert.equal(all.hide_voice_search, true);
  assert.equal(all.hide_homepage, true);

  const legacyFolders = {
    schema: 'derinyt-folders',
    version: 1,
    folders: [{ id: 'old_1', name: 'Eski Klasör', channels: [{ handle: '@eski', name: 'Eski' }] }],
  };
  await storage.importFolders(legacyFolders, 'replace');
  all = await storage.getAll();
  assert.equal(all.folders.length, 1);
  assert.equal(all.folders[0].name, 'Eski Klasör');

  const legacyFull = {
    schema: 'derinyt-full-backup',
    version: 1,
    settings: { hide_create_button: true },
    folders: [{ id: 'old_2', name: 'Tam Eski', channels: [{ handle: '@tam', name: 'Tam' }] }],
  };
  await storage.importFullBackup(legacyFull, 'replace');
  all = await storage.getAll();
  assert.equal(all.hide_create_button, true);
  assert.equal(all.folders[0].name, 'Tam Eski');
});

test('PRIVATE_STORAGE_KEYS <html> data-dyt-* özniteliklerine asla yansıtılmaz', async () => {
  const { DeepYt, attrs } = await createStorageHarness();

  for (const key of DeepYt.PRIVATE_STORAGE_KEYS) {
    DeepYt.bootstrap.setHtmlAttr(key, 'hassas-deger');
    assert.equal(attrs.has('data-dyt-' + key), false, `Gizli anahtar yansıtılmamalı: ${key}`);
  }

  // Normal ilkel ayar yansıtılır
  DeepYt.bootstrap.setHtmlAttr('hide_all_shorts', true);
  assert.equal(attrs.get('data-dyt-hide_all_shorts'), 'true');
});

test('custom_css enjeksiyonu ve JSON import dış istek vektörlerini temizler', async () => {
  const { DeepYt } = await createStorageHarness();
  const { storage } = DeepYt;

  assert.equal(storage.isCustomCssSafe('ytd-app { color: red; }'), true);
  assert.equal(storage.isCustomCssSafe('@import url("https://evil.tld/a.css");'), false);
  assert.equal(storage.isCustomCssSafe('body { background: url(https://evil.tld/leak); }'), false);
  assert.equal(storage.isCustomCssSafe('div { width: expression(alert(1)); }'), false);
  assert.equal(storage.isCustomCssSafe('div { -moz-binding: url("x"); }'), false);
  assert.equal(storage.isCustomCssSafe('a'.repeat(40000)), false);

  const maliciousBackup = {
    schema: 'deepyt-settings',
    version: 1,
    settings: {
      custom_css_enabled: true,
      custom_css:
        '@import "https://evil.tld/x.css"; body { background: url("https://evil.tld/p"); color: #fff; -moz-binding: url(x); }',
    },
  };
  await storage.importSettings(JSON.stringify(maliciousBackup));
  const after = await storage.getAll();
  assert.equal(after.custom_css_enabled, false);
  assert.equal(after.custom_css.includes('@import'), false);
  assert.equal(after.custom_css.includes('url('), false);
  assert.equal(after.custom_css.includes('-moz-binding'), false);
  assert.equal(after.custom_css.includes('color: #fff'), true);
});

test('customIcon yalnızca raster (webp/png/jpeg) ve <=32KB kabul eder; svg+xml reddedilir', async () => {
  const { DeepYt } = await createStorageHarness();
  const { storage } = DeepYt;

  const svgIcon = 'data:image/svg+xml;base64,PHN2Zy8+';
  const webpIcon = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=';
  const pngIcon = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk';
  const hugeIcon = 'data:image/png;base64,' + 'A'.repeat(40000);

  assert.equal(storage.sanitizeCustomIcon(svgIcon), '');
  assert.equal(storage.sanitizeCustomIcon(hugeIcon), '');
  assert.equal(storage.sanitizeCustomIcon(webpIcon), webpIcon);
  assert.equal(storage.sanitizeCustomIcon(pngIcon), pngIcon);

  await storage.importFolders(
    {
      schema: 'deepyt-folders',
      version: 1,
      folders: [
        { id: 'f_svg', name: 'SVG', customIcon: svgIcon, channels: [] },
        { id: 'f_ok', name: 'OK', customIcon: webpIcon, channels: [] },
      ],
    },
    'replace'
  );
  const { folders } = await storage.get('folders');
  assert.equal(folders[0].customIcon, '');
  assert.equal(folders[1].customIcon, webpIcon);
});

test('Prototype pollution, dev JSON ve lock_password_hash sızıntısı engellenir', async () => {
  const { DeepYt } = await createStorageHarness();
  const { storage } = DeepYt;

  // 5 MB üstü JSON reddedilir
  const oversized = '{"schema":"deepyt-settings","version":1,"settings":{},"pad":"' + 'x'.repeat(5 * 1024 * 1024 + 10) + '"}';
  await assert.rejects(() => storage.importSettings(oversized), /çok büyük/);

  // __proto__ anahtarları temizlenir
  const pollutedJson =
    '{"schema":"deepyt-settings","version":1,"settings":{"hide_all_shorts":true,"__proto__":{"polluted":true},"custom_profile_snapshot":{"__proto__":{"x":1},"ok":true}}}';
  await storage.importSettings(pollutedJson);
  assert.equal({}.polluted, undefined);
  const all = await storage.getAll();
  assert.equal(all.hide_all_shorts, true);
  assert.equal(Object.prototype.hasOwnProperty.call(all.custom_profile_snapshot, '__proto__'), false);

  // lock_password_hash dışa aktarımda yer almaz + PBKDF2 doğrulama
  const pbkdfHash = await storage.hashPassword('gizli123');
  assert.ok(pbkdfHash.startsWith('pbkdf2$'));
  assert.equal(await storage.verifyPassword('gizli123', pbkdfHash), true);
  assert.equal(await storage.verifyPassword('yanlis', pbkdfHash), false);

  // Eski SHA-256 geriye dönük uyumluluk
  const legacyHash = await storage.sha256('eski123');
  assert.equal(await storage.verifyPassword('eski123', legacyHash), true);

  await storage.set({ lock_password_hash: pbkdfHash });
  const expSet = await storage.exportSettings();
  const expFull = await storage.exportFullBackup();
  assert.equal('lock_password_hash' in expSet.settings, false);
  assert.equal('lock_password_hash' in expFull.settings, false);
});

test('Kanal silme ve klasör düzenleme tüm klasörlerin hideShorts, pinned, ikon, renk ve customIcon alanlarını korur', async () => {
  const { DeepYt } = await createStorageHarness();
  const { storage } = DeepYt;
  const webpIcon = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=';

  let folders = [
    {
      id: 'fld_oyun',
      name: 'Oyun',
      icon: '🎮',
      customIcon: webpIcon,
      color: '#3b82f6',
      order: 0,
      pinned: true,
      collapsed: false,
      hideShorts: true,
      channels: [
        { handle: '@kanal1', name: 'Kanal 1' },
        { handle: '@kanal2', name: 'Kanal 2' },
      ],
    },
    {
      id: 'fld_film',
      name: 'Film/Dizi',
      icon: '🎬',
      customIcon: '',
      color: '#e11d48',
      order: 1,
      pinned: false,
      collapsed: false,
      hideShorts: true,
      channels: [{ handle: '@sinema', name: 'Sinema' }],
    },
  ];

  // Oyun klasöründen 1. kanalı sil -> her iki klasörün hideShorts ve meta alanları korunmalı
  folders = storage.removeChannelFromFolder(folders, 'fld_oyun', 0);
  assert.equal(folders[0].channels.length, 1);
  assert.equal(folders[0].channels[0].handle, '@kanal2');
  assert.equal(folders[0].hideShorts, true);
  assert.equal(folders[0].pinned, true);
  assert.equal(folders[0].icon, '🎮');
  assert.equal(folders[0].customIcon, webpIcon);
  assert.equal(folders[0].color, '#3b82f6');
  assert.equal(folders[1].hideShorts, true);
  assert.equal(folders[1].icon, '🎬');

  // Film/Dizi klasörünün ikon ve rengini sonradan güncelle -> hideShorts ve kanallar korunmalı
  folders = storage.updateFolderById(folders, 'fld_film', {
    icon: '🍿',
    color: '#22c55e',
    customIcon: webpIcon,
  });
  assert.equal(folders[1].icon, '🍿');
  assert.equal(folders[1].color, '#22c55e');
  assert.equal(folders[1].customIcon, webpIcon);
  assert.equal(folders[1].hideShorts, true);
  assert.equal(folders[1].channels.length, 1);
  assert.equal(folders[0].hideShorts, true);
});

test('Güncelleme migration (migrateStorageIfNeeded + onInstalled): klasörler, hideShorts, özel ikonlar ve ayarlar %100 korunur', async () => {
  const customWebp = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=';
  const legacyStore = {
    // Eski sürümden kalma kullanıcı ayarları (storage_schema_version yok, bazı yeni ayarlar eksik)
    global_enable: true,
    hide_all_shorts: true,
    speed_through_ads: true,
    blocked_keywords: ['spoiler', 'shorts'],
    blocked_channels: ['@spamkanal'],
    lock_mode: 'password',
    lock_password_hash: 'pbkdf2$0011$2233',
    folders: [
      {
        id: 'fld_oyun',
        name: 'Oyun',
        icon: '🎮',
        customIcon: customWebp,
        color: '#3b82f6',
        order: 0,
        pinned: true,
        hideShorts: true,
        channels: [{ handle: '@oyunkanal', name: 'Oyun Kanal' }],
      },
      {
        // Daha eski şemadan kalma: hideShorts, customIcon ve collapsed alanları eksik
        id: 'fld_eski',
        name: 'Eski Klasör',
        icon: '📚',
        color: '#22c55e',
        order: 1,
        channels: [{ handle: '@eskikanal', name: 'Eski Kanal' }],
      },
    ],
  };

  let onInstalledHandler = null;
  let alarmCreated = false;
  let clearCalls = 0;

  const mockExtApi = {
    storage: {
      local: {
        async get(keys) {
          if (keys === null || keys === undefined) {
            return JSON.parse(JSON.stringify(legacyStore));
          }
          if (typeof keys === 'string') {
            return keys in legacyStore ? { [keys]: JSON.parse(JSON.stringify(legacyStore[keys])) } : {};
          }
          if (Array.isArray(keys)) {
            const out = {};
            for (const k of keys) {
              if (k in legacyStore) out[k] = JSON.parse(JSON.stringify(legacyStore[k]));
            }
            return out;
          }
          return {};
        },
        async set(patch) {
          for (const [k, v] of Object.entries(patch)) {
            legacyStore[k] = JSON.parse(JSON.stringify(v));
          }
        },
        async clear() {
          clearCalls += 1;
        },
      },
      onChanged: { addListener() {} },
    },
    runtime: {
      onInstalled: {
        addListener(fn) {
          onInstalledHandler = fn;
        },
      },
      onStartup: { addListener() {} },
      onMessage: { addListener() {} },
    },
    alarms: {
      create() {
        alarmCreated = true;
      },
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

  assert.equal(typeof onInstalledHandler, 'function');
  await onInstalledHandler({ reason: 'update', previousVersion: '0.0.9' });

  assert.equal(clearCalls, 0);
  assert.equal(alarmCreated, true);
  assert.equal(legacyStore.storage_schema_version, sandbox.DeepYt.storage.STORAGE_SCHEMA_VERSION);

  // Mevcut ayarlar %100 korunmuş olmalı
  assert.equal(legacyStore.hide_all_shorts, true);
  assert.equal(legacyStore.speed_through_ads, true);
  assert.deepEqual(legacyStore.blocked_keywords, ['spoiler', 'shorts']);
  assert.deepEqual(legacyStore.blocked_channels, ['@spamkanal']);
  assert.equal(legacyStore.lock_mode, 'password');
  assert.equal(legacyStore.lock_password_hash, 'pbkdf2$0011$2233');

  // Eksik yeni varsayılan anahtarlar eklenmiş olmalı
  assert.equal(legacyStore.folders_enabled, true);
  assert.equal(legacyStore.folders_card_icon_position, 'meta');

  // Klasörler, hideShorts tikleri ve özel ikonlar %100 korunmuş, eksikler tamamlanmış olmalı
  assert.equal(legacyStore.folders.length, 2);
  assert.equal(legacyStore.folders[0].id, 'fld_oyun');
  assert.equal(legacyStore.folders[0].hideShorts, true);
  assert.equal(legacyStore.folders[0].pinned, true);
  assert.equal(legacyStore.folders[0].customIcon, customWebp);
  assert.equal(legacyStore.folders[0].channels[0].handle, '@oyunkanal');

  assert.equal(legacyStore.folders[1].id, 'fld_eski');
  assert.equal(legacyStore.folders[1].icon, '📚');
  assert.equal(legacyStore.folders[1].hideShorts, false);
  assert.equal(legacyStore.folders[1].collapsed, false);
  assert.equal(legacyStore.folders[1].customIcon, '');
  assert.equal(legacyStore.folders[1].channels[0].handle, '@eskikanal');
});
