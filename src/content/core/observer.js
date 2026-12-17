'use strict';

/**
 * DeepYt — Agresif Performans Optimize Tek MutationObserver & SPA Yönlendiricisi
 * - Mutasyonları 250ms debounce + requestIdleCallback ile toplu işler.
 * - Oynatıcı zaman çubuğu / tooltip gibi yüksek frekanslı küçük DOM değişimlerini yoksayar.
 * - SPA geçişleri ve ayar/klasör değişiklikleri force=true ile anında çalışır.
 */
(function initObserver(global) {
  const DeepYt = (global.DeepYt = global.DeepYt || {});

  const handlers = [];
  const syncHandlers = [];
  let mutationObserver = null;
  let debounceTimer = null;
  let idleHandle = null;
  const DEBOUNCE_MS = 250;
  const NON_DOM_STORAGE_KEYS = new Set([
    'watch_time_today_seconds',
    'watch_time_date',
    '_ui_last_tab',
    '_ui_last_filter',
    '_ui_last_scroll',
    '_draft_folder',
    '_draft_edit_folder',
  ]);

  function hasDytToken(val) {
    return typeof val === 'string' && val.indexOf('dyt-') !== -1;
  }

  function isOwnDytNode(node) {
    if (!node) return false;
    if (node.nodeType !== 1) {
      return Boolean(node.parentElement && isOwnDytNode(node.parentElement));
    }
    if (hasDytToken(node.id)) return true;
    const cls = typeof node.className === 'string' ? node.className : node.getAttribute('class') || '';
    if (hasDytToken(cls)) return true;
    if (typeof node.closest === 'function' && node.closest('[class*="dyt-"], [id*="dyt-"]')) {
      return true;
    }
    return false;
  }

  function isSignificantNode(node) {
    if (!node || node.nodeType !== 1) return false;
    if (isOwnDytNode(node)) return false;
    const tag = node.tagName;
    if (!tag) return false;
    // Oynatıcı içi sık değişen metin/tooltip/progress düğümlerini atla
    if (
      tag === 'SPAN' ||
      tag === 'SVG' ||
      tag === 'PATH' ||
      tag === 'TP-YT-PAPER-TOOLTIP' ||
      tag === 'TP-YT-PAPER-SPINNER' ||
      tag === 'YT-INTERACTION'
    ) {
      return false;
    }
    return true;
  }

  function runSyncHooks(node) {
    if (syncHandlers.length === 0) return;
    for (let i = 0; i < syncHandlers.length; i++) {
      try {
        syncHandlers[i].fn(node);
      } catch (err) {
        if (DeepYt.state && DeepYt.state.debug_logging) {
          console.error('[DeepYt:observer] sync handler error (' + syncHandlers[i].name + '):', err);
        }
      }
    }
  }

  function runAll(reason, changedKeys = null, force = false) {
    if (DeepYt.pageContext) {
      DeepYt.pageContext.syncToHtml();
    }
    const payload = {
      reason,
      changedKeys,
      force,
      state: DeepYt.state || {},
      context: DeepYt.currentContext || (DeepYt.pageContext ? DeepYt.pageContext.detect() : {}),
    };

    for (const entry of handlers) {
      try {
        entry.fn(payload);
      } catch (err) {
        if (DeepYt.state && DeepYt.state.debug_logging) {
          console.error('[DeepYt:observer] handler error (' + entry.name + '):', err);
        }
      }
    }
  }

  function scheduleIdleRun(reason = 'mutation') {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      if (typeof global.requestIdleCallback === 'function') {
        if (idleHandle && typeof global.cancelIdleCallback === 'function') {
          global.cancelIdleCallback(idleHandle);
        }
        idleHandle = global.requestIdleCallback(
          () => {
            idleHandle = null;
            runAll(reason, null, false);
          },
          { timeout: 500 }
        );
      } else {
        runAll(reason, null, false);
      }
    }, DEBOUNCE_MS);
  }

  function register(name, fn) {
    if (typeof fn !== 'function') return;
    handlers.push({ name, fn });
  }

  function registerSync(name, fn) {
    if (typeof fn !== 'function') return;
    syncHandlers.push({ name, fn });
  }

  function start() {
    if (mutationObserver) return;

    const target = document.body || document.documentElement;
    mutationObserver = new MutationObserver((mutations) => {
      let hasRelevantAdd = false;
      for (let i = 0; i < mutations.length; i++) {
        const mut = mutations[i];
        if (isOwnDytNode(mut.target)) continue;
        const added = mut.addedNodes;
        if (!added || added.length === 0) continue;
        for (let j = 0; j < added.length; j++) {
          const node = added[j];
          if (node.nodeType !== 1) continue;
          if (isOwnDytNode(node)) continue;
          runSyncHooks(node);
          if (!hasRelevantAdd && isSignificantNode(node)) {
            hasRelevantAdd = true;
          }
        }
      }
      if (hasRelevantAdd) {
        scheduleIdleRun('mutation');
      }
    });

    mutationObserver.observe(target, {
      childList: true,
      subtree: true,
    });

    const onSpaEvent = (ev) => {
      clearTimeout(debounceTimer);
      runAll(ev ? ev.type : 'spa', null, true);
    };

    global.addEventListener('yt-navigate-finish', onSpaEvent, true);
    global.addEventListener('yt-page-data-updated', onSpaEvent, true);
    global.addEventListener('popstate', onSpaEvent, true);

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => runAll('dom-ready', null, true), {
        once: true,
      });
    } else {
      runAll('init', null, true);
    }

    if (DeepYt.bootstrap && typeof DeepYt.bootstrap.onChange === 'function') {
      DeepYt.bootstrap.onChange((_state, changedKeys) => {
        if (
          Array.isArray(changedKeys) &&
          changedKeys.length > 0 &&
          changedKeys.every((k) => NON_DOM_STORAGE_KEYS.has(k))
        ) {
          return;
        }
        if (
          Array.isArray(changedKeys) &&
          changedKeys.length === 1 &&
          changedKeys[0] === 'folders' &&
          typeof DeepYt.consumeLocalFolderWrite === 'function' &&
          DeepYt.consumeLocalFolderWrite()
        ) {
          return;
        }
        runAll('storage-change', changedKeys, true);
      });
    }
  }

  DeepYt.observer = {
    register,
    registerSync,
    start,
    trigger: (reason = 'manual', changedKeys = null) => runAll(reason, changedKeys, true),
    schedule: scheduleIdleRun,
  };
})(globalThis);
