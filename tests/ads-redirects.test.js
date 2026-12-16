'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function makeButton({
  isConnected = true,
  disabled = false,
  ariaDisabled = null,
  width = 80,
  height = 32,
  display = 'block',
  visibility = 'visible',
  opacity = '1',
  textContent = '',
  onClick = null,
  onWrappedClick = null,
} = {}) {
  const btn = {
    isConnected,
    disabled,
    textContent,
    _style: { display, visibility, opacity },
    getAttribute(name) {
      return name === 'aria-disabled' ? ariaDisabled : null;
    },
    getBoundingClientRect() {
      return { width, height };
    },
    click() {
      if (onClick) onClick();
    },
  };
  if (onWrappedClick) {
    btn.wrappedJSObject = {
      click() {
        onWrappedClick();
      },
    };
  }
  return btn;
}

function loadAdsEnv({ allow16x = true } = {}) {
  const root = path.resolve(__dirname, '..');
  const code = fs.readFileSync(path.join(root, 'src/content/modules/ads.js'), 'utf8');

  let rafCalls = 0;
  let activeIntervals = 0;
  let clearedIntervals = 0;
  let intervalCallback = null;
  let observerObservedTarget = null;
  let observerOptions = null;
  let observerCallback = null;
  let observerDisconnects = 0;
  let currentRate = 1;
  let currentTimeSets = 0;
  let hasOverlayLayout = false;

  const video = {
    muted: false,
    duration: 30,
    get currentTime() {
      return 2;
    },
    set currentTime(_v) {
      currentTimeSets += 1;
    },
    get playbackRate() {
      return currentRate;
    },
    set playbackRate(val) {
      if (!allow16x && val > 8) {
        throw new Error('16x unsupported');
      }
      currentRate = val;
    },
  };

  let directSkipButtons = [];
  let fallbackButtons = [];
  const adContainer = {
    querySelectorAll: (sel) => (sel.includes('ytp-ad-module button') ? fallbackButtons : directSkipButtons),
  };

  const classSet = new Set();
  const player = {
    classList: {
      contains: (c) => classSet.has(c),
      add: (c) => classSet.add(c),
      remove: (c) => classSet.delete(c),
    },
    querySelector: (sel) => {
      if (sel === 'video.html5-main-video') return video;
      if (sel === '.video-ads.ytp-ad-module') return adContainer;
      if (sel.includes('ytp-ad-player-overlay-layout')) return hasOverlayLayout ? {} : null;
      return null;
    },
    querySelectorAll: (sel) => (sel.includes('ytp-ad-module button') ? fallbackButtons : directSkipButtons),
  };

  class MockMutationObserver {
    constructor(cb) {
      this._cb = cb;
    }
    observe(target, opts) {
      observerObservedTarget = target;
      observerOptions = opts;
      observerCallback = this._cb;
    }
    disconnect() {
      observerDisconnects += 1;
      observerCallback = null;
      observerObservedTarget = null;
    }
  }

  const sandbox = {
    console,
    Date,
    Number,
    Boolean,
    String,
    RegExp,
    WeakMap,
    parseFloat,
    MutationObserver: MockMutationObserver,
    setInterval: (fn) => {
      activeIntervals += 1;
      intervalCallback = fn;
      return activeIntervals;
    },
    clearInterval: () => {
      clearedIntervals += 1;
      intervalCallback = null;
    },
    requestAnimationFrame: () => {
      rafCalls += 1;
      return 1;
    },
    getComputedStyle: (el) => (el && el._style ? el._style : { display: 'block', visibility: 'visible', opacity: '1' }),
    document: {
      getElementById: (id) => (id === 'movie_player' ? player : null),
      querySelectorAll: (sel) => (sel.includes('ytp-ad-module button') ? fallbackButtons : directSkipButtons),
    },
  };
  sandbox.globalThis = sandbox;

  vm.runInNewContext(code, sandbox, { filename: 'src/content/modules/ads.js' });

  return {
    ads: sandbox.DeepYt.modules.ads,
    DeepYt: sandbox.DeepYt,
    player,
    adContainer,
    video,
    setSkipButtons: (btns) => {
      directSkipButtons = btns;
    },
    setFallbackButtons: (btns) => {
      fallbackButtons = btns;
    },
    setHasOverlayLayout: (val) => {
      hasOverlayLayout = Boolean(val);
    },
    getStats: () => ({
      rafCalls,
      activeIntervals,
      clearedIntervals,
      currentTimeSets,
      hasInterval: Boolean(intervalCallback),
      hasObserver: Boolean(observerCallback),
      observerObservedTarget,
      observerOptions,
      observerDisconnects,
      triggerAdMutation: () => observerCallback && observerCallback([]),
      tick: () => intervalCallback && intervalCallback(),
    }),
  };
}

test('ads.js rAF kullanmaz, dar observer + aria-disabled izler, end-card skip tıklar ve bitince disconnect eder', () => {
  const env = loadAdsEnv({ allow16x: false });
  const cfg = { global_enable: true, speed_through_ads: true, default_playback_speed: 1.5 };
  env.DeepYt.state = cfg;
  env.video.muted = false;
  env.video.playbackRate = 1.5;

  // Reklam başlar -> dar kapsamlı adContainer observer + 250ms timer başlar
  env.player.classList.add('ad-showing');
  env.ads.run({ state: cfg });

  assert.equal(env.ads.isAdActive(), true);
  assert.equal(env.video.muted, true);
  assert.equal(env.video.playbackRate, 8);
  assert.equal(env.getStats().rafCalls, 0);
  assert.equal(env.getStats().currentTimeSets, 0);
  assert.equal(env.getStats().hasInterval, true);
  assert.equal(env.getStats().hasObserver, true);
  assert.equal(env.getStats().observerObservedTarget, env.adContainer);
  assert.equal(env.getStats().observerOptions.attributeFilter.includes('aria-disabled'), true);

  // Reklam videosu biter ama ekranda sabit reklam bitiş kartı (end-card) ve "Atla" butonu kalır
  env.player.classList.remove('ad-showing');
  env.setHasOverlayLayout(true);
  let endCardClicks = 0;
  let wrappedClicks = 0;
  env.setSkipButtons([
    makeButton({
      onClick: () => { endCardClicks += 1; },
      onWrappedClick: () => { wrappedClicks += 1; },
    }),
  ]);

  env.getStats().tick();
  assert.equal(env.ads.isAdActive(), true);
  assert.equal(endCardClicks, 1);
  assert.equal(wrappedClicks, 1);
  // Asıl video hızı ve sesi geri yüklenmiş olmalı
  assert.equal(env.video.muted, false);
  assert.equal(env.video.playbackRate, 1.5);

  // End-card ve skip butonu da kalkınca observer + timer tamamen durur (%0 CPU)
  env.setHasOverlayLayout(false);
  env.setSkipButtons([]);
  env.getStats().tick();

  assert.equal(env.ads.isAdActive(), false);
  assert.equal(env.getStats().hasInterval, false);
  assert.equal(env.getStats().hasObserver, false);
  assert.equal(env.getStats().observerDisconnects >= 1, true);
  assert.equal(env.getStats().clearedIntervals >= 1, true);
});

test('ads.js isSkipButtonClickable 4 koşulu doğrular, metin fallback ile "Atla" yakalar ve 350ms cooldown uygular', () => {
  const env = loadAdsEnv({ allow16x: true });
  let badClicks = 0;
  let textClicks = 0;

  // Görünmez / disabled / aria-disabled / 0 boyut / opacity:0 butonlar asla tıklanmamalı
  env.setSkipButtons([
    makeButton({ isConnected: false, onClick: () => { badClicks += 1; } }),
    makeButton({ disabled: true, onClick: () => { badClicks += 1; } }),
    makeButton({ ariaDisabled: 'true', onClick: () => { badClicks += 1; } }),
    makeButton({ width: 0, height: 0, onClick: () => { badClicks += 1; } }),
    makeButton({ opacity: '0', onClick: () => { badClicks += 1; } }),
    makeButton({ display: 'none', onClick: () => { badClicks += 1; } }),
  ]);

  // Yedek metin eşleştirmesi ile "Atla" butonu yakalanmalı
  const textSkipBtn = makeButton({
    textContent: '  Atla  ',
    onClick: () => { textClicks += 1; },
  });
  env.setFallbackButtons([
    makeButton({ textContent: 'Reklamı Bildir', onClick: () => { badClicks += 1; } }),
    textSkipBtn,
  ]);

  assert.equal(env.ads.clickSkipButtons(1000), true);
  assert.equal(badClicks, 0);
  assert.equal(textClicks, 1);

  // 200ms sonra aynı buton için 250ms cooldown devrede olmalı
  assert.equal(env.ads.clickSkipButtons(1200), false);
  assert.equal(textClicks, 1);

  // 250ms+ sonra buton hâlâ ekrandaysa güvenle tekrar deneyebilmeli
  assert.equal(env.ads.clickSkipButtons(1360), true);
  assert.equal(textClicks, 2);
});

test('ads.js 0ms class observer, video event kilidi, tek seferlik seek ve pointer->click sekansını uygular', () => {
  const root = path.resolve(__dirname, '..');
  const code = fs.readFileSync(path.join(root, 'src/content/modules/ads.js'), 'utf8');

  const observers = [];
  const videoListeners = new Map();
  let currentRate = 1;
  let currentTimeValues = [];
  let skipButtons = [];

  const video = {
    src: 'https://www.youtube.com/ad-video-1',
    readyState: 4,
    duration: 20,
    muted: false,
    get currentTime() {
      return 0;
    },
    set currentTime(val) {
      currentTimeValues.push(val);
    },
    get playbackRate() {
      return currentRate;
    },
    set playbackRate(val) {
      currentRate = val;
    },
    addEventListener(type, fn) {
      if (!videoListeners.has(type)) videoListeners.set(type, new Set());
      videoListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      if (videoListeners.has(type)) videoListeners.get(type).delete(fn);
    },
    emit(type) {
      for (const fn of videoListeners.get(type) || []) fn();
    },
  };

  const adContainer = {
    querySelectorAll: () => skipButtons,
  };
  const classSet = new Set();
  const player = {
    classList: {
      contains: (c) => classSet.has(c),
      add: (c) => classSet.add(c),
      remove: (c) => classSet.delete(c),
    },
    querySelector: (sel) => {
      if (sel === 'video.html5-main-video') return video;
      if (sel === '.video-ads.ytp-ad-module') return adContainer;
      return null;
    },
    querySelectorAll: () => skipButtons,
  };

  class MultiMockObserver {
    constructor(cb) {
      this._cb = cb;
      this.target = null;
      this.options = null;
      this.disconnected = false;
      observers.push(this);
    }
    observe(target, opts) {
      this.target = target;
      this.options = opts;
      this.disconnected = false;
    }
    disconnect() {
      this.disconnected = true;
    }
    trigger() {
      if (!this.disconnected) this._cb([]);
    }
  }

  class MockEvent {
    constructor(type, opts) {
      this.type = type;
      this.opts = opts;
    }
  }

  const sandbox = {
    console,
    Date,
    Number,
    Boolean,
    String,
    RegExp,
    Set,
    WeakMap,
    parseFloat,
    MutationObserver: MultiMockObserver,
    PointerEvent: MockEvent,
    MouseEvent: MockEvent,
    setInterval: () => 1,
    clearInterval: () => {},
    getComputedStyle: () => ({ display: 'block', visibility: 'visible', opacity: '1' }),
    document: {
      getElementById: (id) => (id === 'movie_player' ? player : null),
      querySelectorAll: () => skipButtons,
    },
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(code, sandbox, { filename: 'src/content/modules/ads.js' });

  const { ads } = sandbox.DeepYt.modules;
  const cfg = { global_enable: true, speed_through_ads: true, default_playback_speed: 1.25 };
  sandbox.DeepYt.state = cfg;
  video.playbackRate = 1.25;

  // Normal videoda yalnızca #movie_player class observer kurulur
  ads.run({ state: cfg });
  assert.equal(ads.isAdActive(), false);
  const classObs = observers.find((o) => o.target === player);
  assert.ok(classObs);
  assert.equal(classObs.options.subtree, false);
  assert.deepEqual(Array.from(classObs.options.attributeFilter), ['class']);

  // .ad-showing eklendiği milisaniyede class observer reklamı yakalar
  player.classList.add('ad-showing');
  classObs.trigger();
  assert.equal(ads.isAdActive(), true);
  assert.equal(video.muted, true);
  assert.equal(video.playbackRate, 16);
  // Tek seferlik seek uygulanmış olmalı
  assert.deepEqual(currentTimeValues, [19.9]);

  // YouTube hızı 1x'e çekerse ratechange anında 16x'e geri basar, tekrar seek yapmaz
  video.playbackRate = 1;
  video.emit('ratechange');
  video.emit('playing');
  assert.equal(video.playbackRate, 16);
  assert.deepEqual(currentTimeValues, [19.9]);

  // Skip observer characterData:true izlemeli ve pointerdown->mousedown->pointerup->mouseup->click atmalı
  const skipObs = observers.find((o) => o.target === adContainer);
  assert.ok(skipObs);
  assert.equal(skipObs.options.characterData, true);

  const eventSeq = [];
  const skipBtn = makeButton({
    onClick: () => eventSeq.push('click'),
    onWrappedClick: () => eventSeq.push('wrappedClick'),
  });
  skipBtn.dispatchEvent = (ev) => eventSeq.push(ev.type);
  skipButtons = [skipBtn];
  skipObs.trigger();
  assert.deepEqual(eventSeq, [
    'pointerdown',
    'mousedown',
    'pointerup',
    'mouseup',
    'click',
    'wrappedClick',
  ]);

  // Reklam bitince video dinleyicileri kaldırılır ve kullanıcı ayarları geri yüklenir
  player.classList.remove('ad-showing');
  skipButtons = [];
  classObs.trigger();
  assert.equal(ads.isAdActive(), false);
  assert.equal(video.muted, false);
  assert.equal(video.playbackRate, 1.25);
  assert.equal(videoListeners.get('ratechange').size, 0);
  assert.equal(skipObs.disconnected, true);
});

function loadRedirectsEnv({ pathname = '/', search = '' } = {}) {
  const root = path.resolve(__dirname, '..');
  const code = fs.readFileSync(path.join(root, 'src/content/modules/redirects.js'), 'utf8');
  const store = new Map();
  const replaced = [];

  const location = {
    origin: 'https://www.youtube.com',
    pathname,
    search,
    get href() {
      return this.origin + this.pathname + this.search;
    },
    replace(url) {
      replaced.push(url);
    },
  };

  const sandbox = {
    console,
    Date,
    String,
    Boolean,
    JSON,
    encodeURIComponent,
    location,
    sessionStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
    },
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(code, sandbox, { filename: 'src/content/modules/redirects.js' });

  return {
    redirects: sandbox.DeepYt.modules.redirects,
    location,
    replaced,
  };
}

test('redirects.js tüm YouTube açılış sayfası hedeflerine döngüsüz yönlendirir', () => {
  const expectedTargets = {
    subscriptions: '/feed/subscriptions',
    shorts: '/shorts',
    library: '/feed/you',
    playlists: '/feed/playlists',
    history: '/feed/history',
    watch_later: '/playlist?list=WL',
    liked_videos: '/playlist?list=LL',
    downloads: '/feed/downloads',
  };

  for (const [key, expectedPath] of Object.entries(expectedTargets)) {
    const env = loadRedirectsEnv({ pathname: '/', search: '' });
    const did = env.redirects.run({
      state: { global_enable: true, redirect_homepage: key },
      reason: 'init',
    });
    assert.equal(did, true, `${key} yönlendirmesi çalışmalı`);
    assert.deepEqual(env.replaced, [`https://www.youtube.com${expectedPath}`]);

    // Aynı oturumda kısa süre içinde ikinci kez çağrılırsa döngü koruması engellemeli
    const second = env.redirects.run({
      state: { global_enable: true, redirect_homepage: key },
      reason: 'init',
    });
    assert.equal(second, false);
  }
});

test('redirects.js popstate (geri tuşu), off ayarı veya hedef sayfadayken yönlendirme yapmaz', () => {
  const backEnv = loadRedirectsEnv({ pathname: '/', search: '' });
  assert.equal(
    backEnv.redirects.run({
      state: { global_enable: true, redirect_homepage: 'subscriptions' },
      reason: 'popstate',
    }),
    false
  );
  assert.equal(backEnv.replaced.length, 0);

  const offEnv = loadRedirectsEnv({ pathname: '/', search: '' });
  assert.equal(
    offEnv.redirects.run({
      state: { global_enable: true, redirect_homepage: 'off' },
      reason: 'init',
    }),
    false
  );

  const alreadyThereEnv = loadRedirectsEnv({ pathname: '/feed/subscriptions', search: '' });
  assert.equal(
    alreadyThereEnv.redirects.run({
      state: { global_enable: true, redirect_homepage: 'subscriptions' },
      reason: 'init',
    }),
    false
  );
});
