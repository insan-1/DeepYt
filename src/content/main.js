'use strict';

/**
 * DeepYt — Content Script Ana Orkestratörü
 * Tüm modülleri tek bir optimize observer döngüsüne bağlar.
 */
(function initMain(global) {
  const DeepYt = (global.DeepYt = global.DeepYt || {});

  function registerModule(name, mod) {
    if (mod && typeof mod.run === 'function' && DeepYt.observer) {
      DeepYt.observer.register(name, (payload) => mod.run(payload));
    }
  }

  if (DeepYt.bootstrap && typeof DeepYt.bootstrap.onReady === 'function') {
    DeepYt.bootstrap.onReady(() => {
      const m = DeepYt.modules || {};

      // Yönlendirmeyi ilk sırada çalıştır
      if (m.redirects) {
        m.redirects.run({ state: DeepYt.state, context: DeepYt.currentContext });
      }

      registerModule('redirects', m.redirects);
      registerModule('productivity', m.productivity);
      registerModule('watchTracker', m.watchTracker);
      registerModule('domMarkers', m.domMarkers);
      registerModule('filters', m.filters);
      registerModule('clickbait', m.clickbait);
      registerModule('ads', m.ads);
      registerModule('playerUx', m.playerUx);
      registerModule('revealBoxes', m.revealBoxes);
      registerModule('folders', m.folders);

      // 0ms anlık filtreleme kancası (yeni eklenen düğümler için senkron)
      if (
        DeepYt.observer &&
        typeof DeepYt.observer.registerSync === 'function' &&
        m.filters &&
        typeof m.filters.filterNode === 'function'
      ) {
        DeepYt.observer.registerSync('filters-sync', (node) => {
          m.filters.filterNode(node, DeepYt.state);
        });
      }

      if (
        DeepYt.observer &&
        typeof DeepYt.observer.registerSync === 'function' &&
        m.domMarkers &&
        typeof m.domMarkers.filterMenuNode === 'function'
      ) {
        DeepYt.observer.registerSync('dom-markers-menus', (node) => {
          m.domMarkers.filterMenuNode(node);
        });
      }

      if (
        DeepYt.observer &&
        typeof DeepYt.observer.registerSync === 'function' &&
        m.folders &&
        typeof m.folders.syncNode === 'function'
      ) {
        DeepYt.observer.registerSync('folders-sync', (node) => {
          m.folders.syncNode(node);
        });
      }

      if (DeepYt.observer) {
        DeepYt.observer.start();
      }
    });
  }
})(globalThis);
