'use strict';

/**
 * DeepYt — Yerel Depolama, SHA-256 Kilit Özeti ve 3 Modlu JSON Yedekleme
 * 1. Sadece Eklenti Ayarları (Export / Import)
 * 2. Sadece Kanal Klasörleri (Export / Import — replace | merge)
 * 3. Tam Yedek (Ayarlar + Klasörler birlikte Export / Import)
 */
(function initStorage(global) {
  const DeepYt = (global.DeepYt = global.DeepYt || {});
  const BACKUP_VERSION = 1;
  const STORAGE_SCHEMA_VERSION = 1;
  const MAX_IMPORT_JSON_BYTES = 5 * 1024 * 1024;
  const MAX_CUSTOM_CSS_LEN = 32768;
  const MAX_CUSTOM_ICON_LEN = 32768;
  const CUSTOM_ICON_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/i;
  const ALLOWED_AVATAR_RE =
    /^https:\/\/(?:yt\d+|lh\d+)\.ggpht\.com\/|^https:\/\/yt\d+\.googleusercontent\.com\//i;
  const DANGEROUS_CSS_RE = /(@import\b|url\s*\(|expression\s*\(|-moz-binding\s*:|behavior\s*:)/i;
  const EXPORT_EXCLUDED_KEYS = new Set([
    'lock_password_hash',
    'watch_time_date',
    'watch_time_today_seconds',
    'watch_stats_v1',
    'storage_schema_version',
    '_ui_last_tab',
    '_ui_last_filter',
    '_ui_last_scroll',
    '_draft_folder',
    '_draft_edit_folder',
  ]);
  const DANGEROUS_PROTO_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

  const SCHEMAS = {
    SETTINGS: 'deepyt-settings',
    FOLDERS: 'deepyt-folders',
    STATS: 'deepyt-stats',
    FULL: 'deepyt-full-backup',
  };

  const ACCEPTED_SCHEMAS = {
    SETTINGS: new Set(['deepyt-settings', 'derinyt-settings']),
    FOLDERS: new Set(['deepyt-folders', 'derinyt-folders']),
    STATS: new Set(['deepyt-stats', 'derinyt-stats']),
    FULL: new Set(['deepyt-full-backup', 'derinyt-full-backup']),
  };

  function getExtApi() {
    return DeepYt.extApi || global.browser || global.chrome;
  }

  function getDefaults() {
    return DeepYt.DEFAULT_SETTINGS || {};
  }

  function cloneValue(val) {
    if (val === null || typeof val !== 'object') return val;
    if (typeof global.structuredClone === 'function') {
      try {
        return global.structuredClone(val);
      } catch {
        // fallback below
      }
    }
    try {
      return JSON.parse(JSON.stringify(val));
    } catch {
      return val;
    }
  }

  function isCustomCssSafe(rawCss) {
    if (typeof rawCss !== 'string') return false;
    if (rawCss.length > MAX_CUSTOM_CSS_LEN) return false;
    const stripped = rawCss.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\\/g, '');
    return !DANGEROUS_CSS_RE.test(stripped);
  }

  function sanitizeCustomCss(rawCss) {
    if (typeof rawCss !== 'string') return '';
    let css = rawCss.slice(0, MAX_CUSTOM_CSS_LEN);
    // Yorum gizlemeli enjeksiyonları önlemek için yorumları temizle
    css = css.replace(/\/\*[\s\S]*?\*\//g, '');
    css = css
      .replace(/@import[^;]*(;|$)/gi, '')
      .replace(/url\s*\([^)]*\)/gi, 'none')
      .replace(/expression\s*\([^)]*\)/gi, '')
      .replace(/-moz-binding\s*:[^;]*(;|$)/gi, '')
      .replace(/behavior\s*:[^;]*(;|$)/gi, '');
    if (!isCustomCssSafe(css)) return '';
    return css.trim();
  }

  function sanitizeCustomIcon(rawIcon) {
    if (typeof rawIcon !== 'string') return '';
    const trimmed = rawIcon.trim();
    if (!trimmed || trimmed.length > MAX_CUSTOM_ICON_LEN) return '';
    return CUSTOM_ICON_RE.test(trimmed) ? trimmed : '';
  }

  function sanitizeAvatarUrl(rawUrl) {
    if (typeof rawUrl !== 'string') return '';
    const trimmed = rawUrl.trim();
    return trimmed && ALLOWED_AVATAR_RE.test(trimmed) ? trimmed : '';
  }

  function stripDangerousKeys(val) {
    if (val === null || typeof val !== 'object') return val;
    if (Array.isArray(val)) return val.map(stripDangerousKeys);
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      if (DANGEROUS_PROTO_KEYS.has(k)) continue;
      out[k] = stripDangerousKeys(v);
    }
    return out;
  }

  function safeJsonReviver(key, value) {
    if (DANGEROUS_PROTO_KEYS.has(key)) return undefined;
    return value;
  }

  function normalizeChannel(ch) {
    if (!ch || typeof ch !== 'object') return null;
    const handle = typeof ch.handle === 'string' ? ch.handle.trim() : '';
    const channelId = typeof ch.channelId === 'string' ? ch.channelId.trim() : '';
    const name = typeof ch.name === 'string' ? ch.name.trim() : '';
    const avatar = sanitizeAvatarUrl(ch.avatar);
    if (!handle && !channelId && !name) return null;
    return {
      handle,
      channelId,
      name: name || handle || channelId,
      avatar,
    };
  }

  function channelKey(ch) {
    if (ch.handle) return 'h:' + ch.handle.toLowerCase();
    if (ch.channelId) return 'id:' + ch.channelId;
    return 'n:' + (ch.name || '').toLowerCase();
  }

  function dedupeChannels(list) {
    const map = new Map();
    for (const raw of Array.isArray(list) ? list : []) {
      const ch = normalizeChannel(raw);
      if (!ch) continue;
      const key = channelKey(ch);
      const prev = map.get(key);
      if (!prev) {
        map.set(key, ch);
      } else {
        map.set(key, {
          handle: prev.handle || ch.handle,
          channelId: prev.channelId || ch.channelId,
          name: prev.name || ch.name,
          avatar: prev.avatar || ch.avatar,
        });
      }
    }
    return Array.from(map.values());
  }

  function normalizeFolder(raw, index = 0) {
    if (!raw || typeof raw !== 'object') return null;
    const name = typeof raw.name === 'string' ? raw.name.trim() : '';
    if (!name) return null;

    const template =
      typeof DeepYt.createFolderTemplate === 'function'
        ? DeepYt.createFolderTemplate()
        : {
            id: 'fld_' + Date.now().toString(36) + '_' + index,
            name: '',
            icon: '📁',
            color: '#e11d48',
            order: index,
            pinned: false,
            collapsed: false,
            hideShorts: false,
            channels: [],
          };

    const customIcon = sanitizeCustomIcon(raw.customIcon);

    return {
      id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : template.id,
      name,
      icon: typeof raw.icon === 'string' && raw.icon.trim() ? raw.icon.trim() : '📁',
      customIcon,
      color:
        typeof raw.color === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(raw.color.trim())
          ? raw.color.trim()
          : '#e11d48',
      order: Number.isFinite(Number(raw.order)) ? Number(raw.order) : index,
      pinned: Boolean(raw.pinned),
      collapsed: Boolean(raw.collapsed),
      hideShorts: Boolean(raw.hideShorts),
      channels: dedupeChannels(raw.channels),
    };
  }

  function validateFoldersArray(folders) {
    if (!Array.isArray(folders)) {
      throw new Error('Geçersiz klasör listesi: "folders" bir dizi olmalıdır.');
    }
    const result = [];
    const seenIds = new Set();
    folders.forEach((raw, idx) => {
      const normalized = normalizeFolder(raw, idx);
      if (!normalized) return;
      if (seenIds.has(normalized.id)) {
        normalized.id = normalized.id + '_' + idx;
      }
      seenIds.add(normalized.id);
      result.push(normalized);
    });
    return result;
  }

  function mergeFolders(existingFolders, incomingFolders) {
    const merged = validateFoldersArray(existingFolders).map((f) => cloneValue(f));
    const byId = new Map(merged.map((f) => [f.id, f]));
    const byName = new Map(merged.map((f) => [f.name.toLocaleLowerCase('tr-TR'), f]));

    for (const inc of validateFoldersArray(incomingFolders)) {
      const target = byId.get(inc.id) || byName.get(inc.name.toLocaleLowerCase('tr-TR'));
      if (target) {
        target.channels = dedupeChannels(target.channels.concat(inc.channels));
        if (!target.icon && inc.icon) target.icon = inc.icon;
        if (!target.customIcon && inc.customIcon) target.customIcon = inc.customIcon;
        if (!target.color && inc.color) target.color = inc.color;
        target.pinned = target.pinned || inc.pinned;
        target.hideShorts = target.hideShorts || inc.hideShorts;
      } else {
        inc.order = merged.length;
        merged.push(inc);
        byId.set(inc.id, inc);
        byName.set(inc.name.toLocaleLowerCase('tr-TR'), inc);
      }
    }
    return merged;
  }

  function sanitizeSettingsPatch(rawSettings, { includeFolders = false } = {}) {
    if (!rawSettings || typeof rawSettings !== 'object' || Array.isArray(rawSettings)) {
      throw new Error('Geçersiz ayar nesnesi.');
    }
    const defaults = getDefaults();
    const patch = {};

    for (const [key, defaultVal] of Object.entries(defaults)) {
      if (key === 'folders') {
        if (includeFolders && Array.isArray(rawSettings.folders)) {
          patch.folders = validateFoldersArray(rawSettings.folders);
        }
        continue;
      }
      if (!(key in rawSettings)) continue;

      const val = rawSettings[key];
      if (typeof defaultVal === 'boolean') {
        patch[key] = Boolean(val);
      } else if (typeof defaultVal === 'number') {
        const num = Number(val);
        if (Number.isFinite(num)) patch[key] = num;
      } else if (typeof defaultVal === 'string') {
        if (typeof val === 'string') {
          patch[key] = key === 'custom_css' ? sanitizeCustomCss(val) : val;
        }
      } else if (Array.isArray(defaultVal)) {
        if (Array.isArray(val)) {
          if (key === 'blocked_keywords') {
            patch[key] = val
              .filter((x) => typeof x === 'string')
              .map((x) => x.trim().slice(0, 200))
              .filter(Boolean)
              .slice(0, 500);
          } else if (key === 'blocked_channels') {
            patch[key] = val
              .filter((x) => typeof x === 'string')
              .map((x) => x.trim().slice(0, 200))
              .filter(Boolean)
              .slice(0, 2000);
          } else if (key === 'schedule_days') {
            patch[key] = val
              .map(Number)
              .filter((n) => Number.isInteger(n) && n >= 0 && n <= 6)
              .slice(0, 7);
          } else {
            patch[key] = stripDangerousKeys(cloneValue(val));
          }
        }
      } else if (defaultVal === null) {
        patch[key] = val === null || typeof val === 'object' ? stripDangerousKeys(cloneValue(val)) : null;
      }
    }
    return patch;
  }

  function parseJsonInput(input) {
    if (typeof input === 'string') {
      if (input.length > MAX_IMPORT_JSON_BYTES) {
        throw new Error('JSON dosyası çok büyük (maksimum 5 MB).');
      }
      try {
        return JSON.parse(input, safeJsonReviver);
      } catch {
        throw new Error('Geçersiz JSON biçimi.');
      }
    }
    if (input && typeof input === 'object') return stripDangerousKeys(input);
    throw new Error('JSON verisi okunamadı.');
  }

  function bytesToHex(bytes) {
    return Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }

  function hexToBytes(hex) {
    const clean = String(hex || '').trim();
    if (!clean || clean.length % 2 !== 0) return new Uint8Array(0);
    const out = new Uint8Array(clean.length / 2);
    for (let i = 0; i < out.length; i++) {
      out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
    }
    return out;
  }

  async function sha256(text) {
    const data = new TextEncoder().encode(String(text || ''));
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    return bytesToHex(new Uint8Array(hashBuffer));
  }

  async function hashPassword(password) {
    const pw = String(password || '');
    if (!crypto || !crypto.subtle || typeof crypto.subtle.importKey !== 'function') {
      return sha256(pw);
    }
    const salt = new Uint8Array(16);
    crypto.getRandomValues(salt);
    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(pw),
      'PBKDF2',
      false,
      ['deriveBits']
    );
    const derived = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' },
      keyMaterial,
      256
    );
    return `pbkdf2$${bytesToHex(salt)}$${bytesToHex(new Uint8Array(derived))}`;
  }

  async function verifyPassword(password, storedHash) {
    const stored = String(storedHash || '');
    if (!stored) return false;
    if (stored.startsWith('pbkdf2$')) {
      const parts = stored.split('$');
      if (parts.length !== 3) return false;
      const salt = hexToBytes(parts[1]);
      if (salt.length === 0) return false;
      const keyMaterial = await crypto.subtle.importKey(
        'raw',
        new TextEncoder().encode(String(password || '')),
        'PBKDF2',
        false,
        ['deriveBits']
      );
      const derived = await crypto.subtle.deriveBits(
        { name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' },
        keyMaterial,
        256
      );
      return bytesToHex(new Uint8Array(derived)) === parts[2];
    }
    // Geriye dönük uyumluluk: eski salt'sız SHA-256 özetleri
    const legacy = await sha256(password);
    return legacy === stored;
  }

  async function getAll() {
    const extApi = getExtApi();
    const data = await extApi.storage.local.get(null);
    return Object.assign({}, cloneValue(getDefaults()), data || {});
  }

  async function get(keys) {
    const extApi = getExtApi();
    return extApi.storage.local.get(keys);
  }

  async function set(patch) {
    if (!patch || typeof patch !== 'object') return;
    const extApi = getExtApi();
    return extApi.storage.local.set(patch);
  }

  function backfillFolderFields(folders) {
    if (!Array.isArray(folders)) {
      return { folders: [], changed: true };
    }
    let changed = false;
    const nextFolders = folders.map((raw, idx) => {
      if (!raw || typeof raw !== 'object') {
        changed = true;
        return null;
      }
      const folder = cloneValue(raw);
      if (typeof folder.id !== 'string' || !folder.id.trim()) {
        folder.id = 'fld_' + Date.now().toString(36) + '_' + idx;
        changed = true;
      }
      if (typeof folder.icon !== 'string' || !folder.icon.trim()) {
        folder.icon = '📁';
        changed = true;
      }
      if (typeof folder.customIcon !== 'string') {
        folder.customIcon = '';
        changed = true;
      }
      if (typeof folder.color !== 'string' || !folder.color.trim()) {
        folder.color = '#e11d48';
        changed = true;
      }
      if (typeof folder.order !== 'number' || !Number.isFinite(folder.order)) {
        folder.order = idx;
        changed = true;
      }
      if (typeof folder.pinned !== 'boolean') {
        folder.pinned = Boolean(folder.pinned);
        changed = true;
      }
      if (typeof folder.collapsed !== 'boolean') {
        folder.collapsed = Boolean(folder.collapsed);
        changed = true;
      }
      if (typeof folder.hideShorts !== 'boolean') {
        folder.hideShorts = Boolean(folder.hideShorts);
        changed = true;
      }
      if (!Array.isArray(folder.channels)) {
        folder.channels = [];
        changed = true;
      }
      return folder;
    }).filter(Boolean);
    return { folders: nextFolders, changed };
  }

  function getLocalDateKey(d = new Date()) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function syncLegacyWatchTimeToStats(current, nowDate = new Date()) {
    if (!current || typeof current !== 'object') {
      return { stats: { version: 1, days: {} }, migrated: false };
    }
    const today = getLocalDateKey(nowDate);
    const legacySec = Math.round(Number(current.watch_time_today_seconds) || 0);
    const stats = safeReadWatchStats(current.watch_stats_v1);
    if (current.watch_time_date !== today || legacySec <= 0) {
      return { stats, migrated: false };
    }

    const existingDay = stats.days[today];
    const existingSec = existingDay ? Number(existingDay.totalSec) || 0 : 0;
    if (legacySec <= existingSec) {
      return { stats, migrated: false };
    }

    const diff = legacySec - existingSec;
    if (!stats.days[today]) {
      stats.days[today] = createEmptyWatchDay();
    }
    const day = stats.days[today];
    const currentHour = Math.max(0, Math.min(23, nowDate.getHours()));
    day.totalSec += diff;
    day.uncategorizedSec += diff;
    day.hours[currentHour] = (day.hours[currentHour] || 0) + diff;
    return { stats, migrated: true };
  }

  /**
   * Eklenti kurulum/güncelleme veya açılışta mevcut kullanıcı verilerini
   * (folders, tüm ayarlar, filtreler, kilit ayarları) KESİNLİKLE ezmeden
   * yalnızca eksik yeni varsayılan anahtarları ve klasör alanlarını tamamlar.
   */
  async function migrateStorageIfNeeded() {
    const extApi = getExtApi();
    const current = (await extApi.storage.local.get(null)) || {};
    const defaults = getDefaults();
    const patch = {};

    for (const [k, v] of Object.entries(defaults)) {
      if (!(k in current) || current[k] === undefined) {
        patch[k] = cloneValue(v);
      }
    }

    if (Array.isArray(current.folders)) {
      const { folders: migratedFolders, changed } = backfillFolderFields(current.folders);
      if (changed) {
        patch.folders = migratedFolders;
      }
    }

    const mergedView = Object.assign({}, current, patch);
    const { stats: syncedStats, migrated: statsMigrated } = syncLegacyWatchTimeToStats(mergedView);
    if (statsMigrated) {
      patch.watch_stats_v1 = syncedStats;
    }

    if (current.storage_schema_version !== STORAGE_SCHEMA_VERSION) {
      patch.storage_schema_version = STORAGE_SCHEMA_VERSION;
    }

    if (Object.keys(patch).length > 0) {
      await extApi.storage.local.set(patch);
    }

    return Object.assign({}, cloneValue(defaults), current, patch);
  }

  async function ensureDefaults() {
    return migrateStorageIfNeeded();
  }

  async function resetAll({ preserveFolders = false } = {}) {
    const extApi = getExtApi();
    const defaults = cloneValue(getDefaults());
    if (preserveFolders) {
      const current = await extApi.storage.local.get('folders');
      if (Array.isArray(current.folders)) defaults.folders = current.folders;
    }
    await extApi.storage.local.clear();
    await extApi.storage.local.set(defaults);
    return defaults;
  }

  // --- 1. Tüm Eklenti Ayarları (Export / Import) ---
  async function exportSettings({ includeFolders = false } = {}) {
    const all = await getAll();
    const settings = {};
    for (const key of Object.keys(getDefaults())) {
      if (key === 'folders' && !includeFolders) continue;
      if (EXPORT_EXCLUDED_KEYS.has(key)) continue;
      settings[key] = cloneValue(all[key]);
    }
    return {
      schema: SCHEMAS.SETTINGS,
      version: BACKUP_VERSION,
      exportedAt: new Date().toISOString(),
      includeFolders: Boolean(includeFolders),
      settings,
    };
  }

  async function importSettings(jsonOrObj) {
    const parsed = parseJsonInput(jsonOrObj);
    if (!ACCEPTED_SCHEMAS.SETTINGS.has(parsed.schema)) {
      throw new Error('Bu dosya geçerli bir DeepYt ayar yedeği değil.');
    }
    if (typeof parsed.version !== 'number' || parsed.version > BACKUP_VERSION) {
      throw new Error('Desteklenmeyen ayar yedeği sürümü.');
    }
    const patch = sanitizeSettingsPatch(parsed.settings, {
      includeFolders: Boolean(parsed.includeFolders),
    });
    if ('custom_css' in patch && patch.custom_css) {
      patch.custom_css_enabled = false;
    }
    await set(patch);
    return { importedKeys: Object.keys(patch).length };
  }

  // --- 2. Sadece Kanal Klasörleri (Export / Import: replace | merge) ---
  async function exportFolders() {
    const data = await get('folders');
    const folders = validateFoldersArray(data.folders || []);
    return {
      schema: SCHEMAS.FOLDERS,
      version: BACKUP_VERSION,
      exportedAt: new Date().toISOString(),
      folderCount: folders.length,
      folders,
    };
  }

  async function importFolders(jsonOrObj, mode = 'merge') {
    const parsed = parseJsonInput(jsonOrObj);
    if (!ACCEPTED_SCHEMAS.FOLDERS.has(parsed.schema)) {
      throw new Error('Bu dosya geçerli bir DeepYt klasör yedeği değil.');
    }
    if (typeof parsed.version !== 'number' || parsed.version > BACKUP_VERSION) {
      throw new Error('Desteklenmeyen klasör yedeği sürümü.');
    }
    const incoming = validateFoldersArray(parsed.folders);

    let nextFolders;
    if (mode === 'replace') {
      nextFolders = incoming;
    } else {
      const current = await get('folders');
      nextFolders = mergeFolders(current.folders || [], incoming);
    }

    await set({ folders: nextFolders });
    return {
      mode: mode === 'replace' ? 'replace' : 'merge',
      folderCount: nextFolders.length,
    };
  }

  // --- 3. Sadece İzleme İstatistikleri (Export / Import: merge | replace) ---
  const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

  function createEmptyWatchDay() {
    return {
      totalSec: 0,
      shortsSec: 0,
      videoCount: 0,
      hours: new Array(24).fill(0),
      folders: {},
      uncategorizedSec: 0,
    };
  }

  function sanitizeWatchDay(rawDay, dateKey) {
    if (!rawDay || typeof rawDay !== 'object' || Array.isArray(rawDay)) {
      throw new Error(`Geçersiz istatistik günü (${dateKey}).`);
    }
    if (!Array.isArray(rawDay.hours) || rawDay.hours.length !== 24) {
      throw new Error(`Geçersiz saat dizisi (${dateKey}): tam 24 eleman olmalıdır.`);
    }
    const hours = rawDay.hours.map((v) => {
      const n = Number(v);
      if (!Number.isFinite(n) || n < 0) {
        throw new Error(`Geçersiz saat değeri (${dateKey}).`);
      }
      return Math.round(n);
    });

    const totalSec = Math.max(0, Math.round(Number(rawDay.totalSec) || 0));
    const shortsSec = Math.max(0, Math.round(Number(rawDay.shortsSec) || 0));
    const videoCount = Math.max(0, Math.round(Number(rawDay.videoCount) || 0));
    const uncategorizedSec = Math.max(0, Math.round(Number(rawDay.uncategorizedSec) || 0));

    const folders = {};
    if (rawDay.folders && typeof rawDay.folders === 'object' && !Array.isArray(rawDay.folders)) {
      for (const [fid, val] of Object.entries(rawDay.folders)) {
        if (DANGEROUS_PROTO_KEYS.has(fid)) continue;
        const cleanId = String(fid).trim().slice(0, 100);
        if (!cleanId) continue;
        const sec = Math.max(0, Math.round(Number(val) || 0));
        if (sec > 0) folders[cleanId] = sec;
      }
    }

    return {
      totalSec,
      shortsSec,
      videoCount,
      hours,
      folders,
      uncategorizedSec,
    };
  }

  function validateWatchStats(rawStats) {
    if (!rawStats || typeof rawStats !== 'object' || Array.isArray(rawStats)) {
      throw new Error('Geçersiz istatistik nesnesi.');
    }
    if (!rawStats.days || typeof rawStats.days !== 'object' || Array.isArray(rawStats.days)) {
      throw new Error('Geçersiz istatistik yapısı: "days" nesnesi eksik.');
    }
    const days = {};
    for (const [dateKey, rawDay] of Object.entries(rawStats.days)) {
      if (DANGEROUS_PROTO_KEYS.has(dateKey)) continue;
      if (!DATE_KEY_RE.test(dateKey)) {
        throw new Error(`Geçersiz tarih anahtarı: ${dateKey}`);
      }
      days[dateKey] = sanitizeWatchDay(rawDay, dateKey);
    }
    return {
      version: 1,
      days,
    };
  }

  function safeReadWatchStats(rawStats) {
    try {
      return validateWatchStats(rawStats || { version: 1, days: {} });
    } catch {
      return { version: 1, days: {} };
    }
  }

  function mergeWatchStats(existingStats, incomingStats) {
    const base = safeReadWatchStats(existingStats);
    const inc = validateWatchStats(incomingStats);
    const mergedDays = cloneValue(base.days);

    for (const [dateKey, incDay] of Object.entries(inc.days)) {
      const cur = mergedDays[dateKey];
      if (!cur) {
        mergedDays[dateKey] = cloneValue(incDay);
        continue;
      }
      cur.totalSec += incDay.totalSec;
      cur.shortsSec += incDay.shortsSec;
      cur.videoCount += incDay.videoCount;
      cur.uncategorizedSec += incDay.uncategorizedSec;
      for (let h = 0; h < 24; h++) {
        cur.hours[h] = (cur.hours[h] || 0) + (incDay.hours[h] || 0);
      }
      for (const [fid, sec] of Object.entries(incDay.folders)) {
        cur.folders[fid] = (cur.folders[fid] || 0) + sec;
      }
    }

    return {
      version: 1,
      days: mergedDays,
    };
  }

  function applyWatchDelta(statsObj, delta, isNewVideo = false) {
    const stats = safeReadWatchStats(statsObj);
    if (!delta || typeof delta !== 'object') return stats;

    const dateKey = String(delta.dateKey || '');
    if (!DATE_KEY_RE.test(dateKey)) return stats;

    const sec = Math.round(Number(delta.seconds) || 0);
    if (sec <= 0) return stats;

    const hourNum = Math.floor(Number(delta.hour));
    const hour = hourNum >= 0 && hourNum <= 23 ? hourNum : 0;

    if (!stats.days[dateKey]) {
      stats.days[dateKey] = createEmptyWatchDay();
    }
    const day = stats.days[dateKey];
    day.totalSec += sec;
    day.hours[hour] = (day.hours[hour] || 0) + sec;
    if (delta.isShorts) {
      day.shortsSec += sec;
    }

    const folderIds = Array.isArray(delta.folderIds)
      ? delta.folderIds.filter((id) => typeof id === 'string' && id.trim() && !DANGEROUS_PROTO_KEYS.has(id))
      : [];

    if (folderIds.length > 0) {
      for (let i = 0; i < folderIds.length; i++) {
        const fid = folderIds[i].trim();
        day.folders[fid] = (day.folders[fid] || 0) + sec;
      }
    } else {
      day.uncategorizedSec += sec;
    }

    if (isNewVideo) {
      day.videoCount += 1;
    }

    return stats;
  }

  function parseTimeMinutes(hhmm, fallbackMins) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || '').trim());
    if (!m) return fallbackMins;
    const h = Number(m[1]);
    const min = Number(m[2]);
    if (!Number.isInteger(h) || !Number.isInteger(min) || h < 0 || h > 23 || min < 0 || min > 59) {
      return fallbackMins;
    }
    return h * 60 + min;
  }

  function getHourSleepOverlapFraction(hour, startMins, endMins) {
    const bStart = hour * 60;
    const bEnd = (hour + 1) * 60;
    const overlap = (a1, a2, b1, b2) => Math.max(0, Math.min(a2, b2) - Math.max(a1, b1));

    let mins = 0;
    if (startMins === endMins) {
      return 0;
    }
    if (startMins < endMins) {
      mins = overlap(bStart, bEnd, startMins, endMins);
    } else {
      // Gece yarısını aşan uyku aralığı (ör. 00:30 - 07:00 veya 23:00 - 07:00)
      mins = overlap(bStart, bEnd, startMins, 1440) + overlap(bStart, bEnd, 0, endMins);
    }
    return mins / 60;
  }

  function computeSleepSeconds(hours, sleepStart = '00:30', sleepEnd = '07:00') {
    if (!Array.isArray(hours) || hours.length !== 24) return 0;
    const startMins = parseTimeMinutes(sleepStart, 30);
    const endMins = parseTimeMinutes(sleepEnd, 420);
    let total = 0;
    for (let h = 0; h < 24; h++) {
      const sec = Math.max(0, Number(hours[h]) || 0);
      if (sec <= 0) continue;
      total += sec * getHourSleepOverlapFraction(h, startMins, endMins);
    }
    return Math.round(total);
  }

  async function exportStats() {
    const data = await get('watch_stats_v1');
    const stats = safeReadWatchStats(data.watch_stats_v1);
    return {
      schema: SCHEMAS.STATS,
      version: BACKUP_VERSION,
      exportedAt: new Date().toISOString(),
      dayCount: Object.keys(stats.days).length,
      stats,
    };
  }

  async function importStats(jsonOrObj, mode = 'merge') {
    const parsed = parseJsonInput(jsonOrObj);
    if (!ACCEPTED_SCHEMAS.STATS.has(parsed.schema)) {
      throw new Error('Bu dosya geçerli bir DeepYt istatistik yedeği değil.');
    }
    if (typeof parsed.version !== 'number' || parsed.version > BACKUP_VERSION) {
      throw new Error('Desteklenmeyen istatistik yedeği sürümü.');
    }
    const incoming = validateWatchStats(parsed.stats);

    let nextStats;
    if (mode === 'replace') {
      nextStats = incoming;
    } else {
      const current = await get('watch_stats_v1');
      nextStats = mergeWatchStats(current.watch_stats_v1, incoming);
    }

    await set({ watch_stats_v1: nextStats });
    return {
      mode: mode === 'replace' ? 'replace' : 'merge',
      dayCount: Object.keys(nextStats.days).length,
    };
  }

  async function resetWatchStats() {
    const empty = { version: 1, days: {} };
    await set({
      watch_stats_v1: empty,
      watch_time_today_seconds: 0,
    });
    return empty;
  }

  // --- 4. Tam Yedek (Ayarlar + Kanal Klasörleri + İstatistikler Birlikte) ---
  async function exportFullBackup() {
    const all = await getAll();
    const settings = {};
    for (const key of Object.keys(getDefaults())) {
      if (key === 'folders' || key === 'watch_stats_v1') continue;
      if (EXPORT_EXCLUDED_KEYS.has(key)) continue;
      settings[key] = cloneValue(all[key]);
    }
    const folders = validateFoldersArray(all.folders || []);
    const stats = safeReadWatchStats(all.watch_stats_v1);
    return {
      schema: SCHEMAS.FULL,
      version: BACKUP_VERSION,
      exportedAt: new Date().toISOString(),
      settings,
      folders,
      stats,
    };
  }

  async function importFullBackup(jsonOrObj, folderMode = 'replace', statsMode = folderMode) {
    const parsed = parseJsonInput(jsonOrObj);
    if (!ACCEPTED_SCHEMAS.FULL.has(parsed.schema)) {
      throw new Error('Bu dosya geçerli bir DeepYt tam yedeği değil.');
    }
    if (typeof parsed.version !== 'number' || parsed.version > BACKUP_VERSION) {
      throw new Error('Desteklenmeyen tam yedek sürümü.');
    }

    const settingsPatch = sanitizeSettingsPatch(parsed.settings, { includeFolders: false });
    if ('custom_css' in settingsPatch && settingsPatch.custom_css) {
      settingsPatch.custom_css_enabled = false;
    }
    const incomingFolders = validateFoldersArray(parsed.folders || []);

    let nextFolders = incomingFolders;
    if (folderMode === 'merge') {
      const current = await get('folders');
      nextFolders = mergeFolders(current.folders || [], incomingFolders);
    }

    const writePatch = Object.assign({}, settingsPatch, { folders: nextFolders });
    let dayCount = 0;

    if (parsed.stats !== undefined) {
      const incomingStats = validateWatchStats(parsed.stats);
      if (statsMode === 'merge') {
        const curStats = await get('watch_stats_v1');
        writePatch.watch_stats_v1 = mergeWatchStats(curStats.watch_stats_v1, incomingStats);
      } else {
        writePatch.watch_stats_v1 = incomingStats;
      }
      dayCount = Object.keys(writePatch.watch_stats_v1.days).length;
    }

    await set(writePatch);
    return {
      importedKeys: Object.keys(settingsPatch).length,
      folderCount: nextFolders.length,
      folderMode: folderMode === 'merge' ? 'merge' : 'replace',
      dayCount,
    };
  }

  function updateFolderById(folders, folderId, patch = {}) {
    const list = Array.isArray(folders) ? cloneValue(folders) : [];
    const target = list.find((f) => f && f.id === folderId);
    if (!target || !patch || typeof patch !== 'object') return list;

    if (typeof patch.name === 'string' && patch.name.trim()) {
      target.name = patch.name.trim();
    }
    if (typeof patch.icon === 'string' && patch.icon.trim()) {
      target.icon = patch.icon.trim();
    }
    if ('customIcon' in patch) {
      target.customIcon = patch.customIcon ? sanitizeCustomIcon(patch.customIcon) : '';
    }
    if (typeof patch.color === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(patch.color.trim())) {
      target.color = patch.color.trim();
    }
    if ('pinned' in patch) {
      target.pinned = Boolean(patch.pinned);
    }
    if ('collapsed' in patch) {
      target.collapsed = Boolean(patch.collapsed);
    }
    if ('hideShorts' in patch) {
      target.hideShorts = Boolean(patch.hideShorts);
    }
    if ('order' in patch && Number.isFinite(Number(patch.order))) {
      target.order = Number(patch.order);
    }
    return list;
  }

  function removeChannelFromFolder(folders, folderId, channelIndex) {
    const list = Array.isArray(folders) ? cloneValue(folders) : [];
    const target = list.find((f) => f && f.id === folderId);
    if (!target || !Array.isArray(target.channels)) return list;
    if (channelIndex >= 0 && channelIndex < target.channels.length) {
      target.channels.splice(channelIndex, 1);
    }
    return list;
  }

  DeepYt.storage = {
    BACKUP_VERSION,
    STORAGE_SCHEMA_VERSION,
    MAX_IMPORT_JSON_BYTES,
    MAX_CUSTOM_CSS_LEN,
    MAX_CUSTOM_ICON_LEN,
    SCHEMAS,
    ACCEPTED_SCHEMAS,
    getAll,
    get,
    set,
    ensureDefaults,
    migrateStorageIfNeeded,
    resetAll,
    sha256,
    hashPassword,
    verifyPassword,
    isCustomCssSafe,
    sanitizeCustomCss,
    sanitizeCustomIcon,
    normalizeFolder,
    normalizeChannel,
    validateFoldersArray,
    updateFolderById,
    removeChannelFromFolder,
    exportSettings,
    importSettings,
    exportFolders,
    importFolders,
    exportStats,
    importStats,
    resetWatchStats,
    validateWatchStats,
    mergeWatchStats,
    applyWatchDelta,
    syncLegacyWatchTimeToStats,
    computeSleepSeconds,
    createEmptyWatchDay,
    exportFullBackup,
    importFullBackup,
  };
})(globalThis);
