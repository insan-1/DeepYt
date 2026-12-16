'use strict';

/**
 * DeepYt — Tarayıcılar Arası Ortak WebExtension API Sarmalayıcısı
 * Firefox / Zen Browser (`browser`) ve Chromium tabanlı tarayıcılar (`chrome`) için ortak erişim sağlar.
 */
(function initBrowserApi(global) {
  const DeepYt = (global.DeepYt = global.DeepYt || {});

  function getExtApi() {
    return global.browser || global.chrome || null;
  }

  const extApi = getExtApi();

  DeepYt.extApi = extApi;
  DeepYt.getExtApi = getExtApi;
})(globalThis);
