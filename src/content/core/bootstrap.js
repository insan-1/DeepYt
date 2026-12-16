'use strict';

/**
 * DeepYt — document_start Ayar Yükleyici & Sıfır-FOUC Attribute Senkronizasyonu
 * Sayfa henüz çizilmeden storage.local'dan ayarları okur ve <html> üzerine data-dyt-* basar.
 */
(function initBootstrap(global) {
  const DeepYt = (global.DeepYt = global.DeepYt || {});
  const HTML = document.documentElement;
  const listeners = new Set();

  let initialized = false;
  let readyPromise = null;

  DeepYt.state = Object.assign({}, DeepYt.DEFAULT_SETTINGS || {});

  function isReflectable(key, value) {
    if (!key || key.startsWith('_')) return false;
    if (DeepYt.PRIVATE_STORAGE_KEYS && DeepYt.PRIVATE_STORAGE_KEYS.has(key)) return false;
    const type = typeof value;
    return type === 'boolean' || type === 'string' || type === 'number';
  }

  function setHtmlAttr(key, value) {
    if (!HTML || !isReflectable(key, value)) return;
    HTML.setAttribute('data-dyt-' + key, String(value));
  }

  function applyState(settingsObj) {
    const defaults = DeepYt.DEFAULT_SETTINGS || {};
    const merged = Object.assign({}, defaults, settingsObj || {});
    DeepYt.state = merged;

    for (const [key, value] of Object.entries(merged)) {
      setHtmlAttr(key, value);
    }

    if (DeepYt.pageContext) {
      DeepYt.pageContext.syncToHtml();
    }
  }

  function notifyListeners(changedKeys) {
    for (const fn of listeners) {
      try {
        fn(DeepYt.state, changedKeys);
      } catch (err) {
        if (DeepYt.state && DeepYt.state.debug_logging) {
          console.error('[DeepYt:bootstrap] listener error:', err);
        }
      }
    }
  }

  function handleStorageChange(changes, area) {
    if (area !== 'local' || !changes) return;
    const changedKeys = [];

    for (const [key, { oldValue, newValue }] of Object.entries(changes)) {
      if (oldValue === newValue) continue;
      const defaults = DeepYt.DEFAULT_SETTINGS || {};
      const resolved = newValue === undefined ? defaults[key] : newValue;
      DeepYt.state[key] = resolved;
      setHtmlAttr(key, resolved);
      changedKeys.push(key);
    }

    if (changedKeys.length > 0) {
      notifyListeners(changedKeys);
    }
  }

  function init() {
    if (readyPromise) return readyPromise;
    const extApi = DeepYt.extApi || global.browser || global.chrome;

    extApi.storage.onChanged.addListener(handleStorageChange);

    readyPromise = (async () => {
      try {
        const raw = await extApi.storage.local.get(null);
        const defaults = DeepYt.DEFAULT_SETTINGS || {};
        const missing = {};
        for (const [k, v] of Object.entries(defaults)) {
          if (!(k in raw)) missing[k] = v;
        }
        if (Object.keys(missing).length > 0) {
          extApi.storage.local.set(missing).catch(() => {});
        }
        applyState(Object.assign({}, raw, missing));
      } catch (err) {
        applyState({});
        if (DeepYt.state && DeepYt.state.debug_logging) {
          console.error('[DeepYt:bootstrap] init error:', err);
        }
      }
      initialized = true;
      notifyListeners(Object.keys(DeepYt.state));
      return DeepYt.state;
    })();

    return readyPromise;
  }

  function onReady(fn) {
    if (typeof fn !== 'function') return;
    if (initialized) {
      fn(DeepYt.state, Object.keys(DeepYt.state));
    } else {
      init().then(() => fn(DeepYt.state, Object.keys(DeepYt.state)));
    }
  }

  function onChange(fn) {
    if (typeof fn === 'function') listeners.add(fn);
    return () => listeners.delete(fn);
  }

  function setTransientAttr(key, value) {
    if (!HTML) return;
    HTML.setAttribute('data-dyt-' + key, String(value));
  }

  // document_start anında hemen başlat
  init();

  DeepYt.bootstrap = {
    init,
    onReady,
    onChange,
    setHtmlAttr,
    setTransientAttr,
    isInitialized: () => initialized,
  };
})(globalThis);
