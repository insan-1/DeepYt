'use strict';

/**
 * DeepYt — Sayfa Bağlamı Algılayıcı
 * URL'ye göre mevcut YouTube sayfasını belirler ve <html> üzerine data-dyt-page basar.
 */
(function initPageContext(global) {
  const DeepYt = (global.DeepYt = global.DeepYt || {});
  const HTML = document.documentElement;

  function detect(rawUrl = global.location.href) {
    let url;
    try {
      url = new URL(rawUrl);
    } catch {
      return { page: 'other', isMobile: false, url: rawUrl };
    }

    const host = url.hostname.toLowerCase();
    const path = url.pathname;
    const isMobile = host.startsWith('m.');

    let page = 'other';
    if (path === '/' || path === '') {
      page = 'home';
    } else if (path === '/watch' || path.startsWith('/live/')) {
      page = 'watch';
    } else if (path === '/results') {
      page = 'search';
    } else if (path.startsWith('/shorts')) {
      page = 'shorts';
    } else if (path === '/feed/subscriptions') {
      page = 'subs';
    } else if (path === '/feed/channels') {
      page = 'channels';
    } else if (path === '/playlist') {
      page = 'playlist';
    } else if (
      path.startsWith('/@') ||
      path.startsWith('/channel/') ||
      path.startsWith('/c/') ||
      path.startsWith('/user/')
    ) {
      page = 'channel';
    }

    return {
      page,
      isMobile,
      pathname: path,
      searchParams: url.searchParams,
      href: url.href,
    };
  }

  function syncToHtml(rawUrl = global.location.href) {
    const ctx = detect(rawUrl);
    if (HTML) {
      HTML.setAttribute('data-dyt-page', ctx.page);
      HTML.setAttribute('data-dyt-mobile', String(ctx.isMobile));
    }
    DeepYt.currentContext = ctx;
    return ctx;
  }

  // document_start anında hemen çalıştır
  syncToHtml();

  DeepYt.pageContext = {
    detect,
    syncToHtml,
  };
})(globalThis);
