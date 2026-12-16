'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadFilters() {
  const sandbox = {
    console,
    Set,
    Map,
    WeakSet,
    Array,
    Object,
    String,
    Number,
    Boolean,
    RegExp,
    document: {
      querySelectorAll: () => [],
    },
  };
  sandbox.globalThis = sandbox;

  const root = path.resolve(__dirname, '..');
  const code = fs.readFileSync(path.join(root, 'src/content/modules/filters.js'), 'utf8');
  vm.runInNewContext(code, sandbox, { filename: 'src/content/modules/filters.js' });
  return sandbox.DeepYt.modules.filters;
}

function createMockCard({ title = '', handle = '', channelName = '', hasVideo = false }) {
  const attrs = new Map();
  let videoPaused = false;
  const mockVideo = {
    get paused() {
      return videoPaused;
    },
    preload: 'auto',
    pause() {
      videoPaused = true;
    },
  };

  return {
    nodeType: 1,
    inert: false,
    _video: mockVideo,
    setAttribute(k, v) {
      attrs.set(k, String(v));
    },
    getAttribute(k) {
      return attrs.get(k) ?? null;
    },
    hasAttribute(k) {
      return attrs.has(k);
    },
    removeAttribute(k) {
      attrs.delete(k);
    },
    querySelector(sel) {
      if (sel.includes('#video-title')) {
        return title ? { textContent: title } : null;
      }
      return null;
    },
    querySelectorAll(sel) {
      if (sel === 'video') {
        return hasVideo ? [mockVideo] : [];
      }
      if (sel.includes('a[href*="/@"]')) {
        if (!handle) return [];
        const href = handle.startsWith('/') ? handle : '/' + (handle.startsWith('@') ? handle : '@' + handle);
        return [{ getAttribute: () => href, textContent: channelName || handle }];
      }
      if (sel.includes('#channel-name')) {
        return channelName ? [{ textContent: channelName }] : [];
      }
      return [];
    },
  };
}

test('@handle, handle, URL ve kanal adı normalizasyonu', () => {
  const filters = loadFilters();

  assert.equal(filters.normToken('@OrnekKanal'), 'ornekkanal');
  assert.equal(filters.normToken('OrnekKanal'), 'ornekkanal');
  assert.equal(filters.normToken('https://www.youtube.com/@OrnekKanal/videos'), 'ornekkanal');
  assert.equal(filters.normToken('/@İSTANBUL'), 'istanbul');

  const { set } = filters.getBlockedChannelData(['@TestKanal', 'Başka Kanal']);
  assert.equal(set.has('testkanal'), true);
  assert.equal(set.has('@testkanal'), true);
  assert.equal(set.has('başka kanal'), true);

  assert.equal(filters.isChannelBlocked({ tokens: new Set(['testkanal']) }, set), true);
  assert.equal(filters.isChannelBlocked({ tokens: new Set(['digerkanal']) }, set), false);
});

test('Geçersiz / bozuk Regex çökmeden düz metne düşer', () => {
  const filters = loadFilters();

  const matchers = filters.compileKeywords(['/[bozuk(regex/i', '/^şok\\s+haber/i', 'spoiler']);
  assert.equal(matchers.length, 3);
  assert.equal(matchers[0].type, 'text');
  assert.equal(matchers[0].needle, '/[bozuk(regex/i');
  assert.equal(matchers[1].type, 'regex');
  assert.equal(matchers[2].type, 'text');
});

test('Başlık kelime ve kanal engelleme kartı inert yapar ve videoyu durdurur', () => {
  const filters = loadFilters();
  const matchers = filters.compileKeywords(['spoiler', '/clickbait\\d+/i']);
  const { set: blockedSet } = filters.getBlockedChannelData(['@engellikanal']);

  // 1. Kelime ile engelleme (Türkçe İ -> i dahil)
  const cardKw = createMockCard({
    title: 'Büyük SPOİLER İçeren Video',
    handle: '@normal',
    channelName: 'Normal',
    hasVideo: true,
  });
  filters.evaluateCard(cardKw, { kwEnabled: true, chEnabled: true, matchers, blockedSet });
  assert.equal(cardKw.getAttribute('data-dyt-keyword-blocked'), 'true');
  assert.equal(cardKw.getAttribute('data-dyt-blocked'), 'true');
  assert.equal(cardKw.inert, true);
  assert.equal(cardKw._video.paused, true);
  assert.equal(cardKw._video.preload, 'none');

  // Filtre kapatılınca inert geri açılır
  filters.evaluateCard(cardKw, { kwEnabled: false, chEnabled: false, matchers: [], blockedSet: new Set() });
  assert.equal(cardKw.hasAttribute('data-dyt-blocked'), false);
  assert.equal(cardKw.inert, false);

  // 2. Kanal ile engelleme
  const cardCh = createMockCard({
    title: 'Normal Başlık',
    handle: '@EngelliKanal',
    channelName: 'Engelli Kanal',
  });
  filters.evaluateCard(cardCh, { kwEnabled: true, chEnabled: true, matchers, blockedSet });
  assert.equal(cardCh.getAttribute('data-dyt-channel-blocked'), 'true');
  assert.equal(cardCh.getAttribute('data-dyt-blocked'), 'true');
  assert.equal(cardCh.inert, true);
});

test('ReDoS koruması: iç içe nicelikleyiciler ve aşırı uzun regex düz metne düşer', () => {
  const filters = loadFilters();

  assert.equal(filters.isSafeRegexPattern('(a+)+$'), false);
  assert.equal(filters.isSafeRegexPattern('((a)+)+'), false);
  assert.equal(filters.isSafeRegexPattern('(.*a){5}'), false);
  assert.equal(filters.isSafeRegexPattern('a'.repeat(201)), false);
  assert.equal(filters.isSafeRegexPattern('^şok\\s+haber[+*]?$'), true);

  const matchers = filters.compileKeywords([
    '/(a+)+$/i',
    '/((?:x+)*)/i',
    '/(.*a){3}/i',
    '/' + 'a'.repeat(205) + '/i',
    '/^clickbait\\s+\\d+$/i',
  ]);
  assert.equal(matchers[0].type, 'text');
  assert.equal(matchers[1].type, 'text');
  assert.equal(matchers[2].type, 'text');
  assert.equal(matchers[3].type, 'text');
  assert.equal(matchers[4].type, 'regex');
});
