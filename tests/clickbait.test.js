'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadClickbait(mockTitles = []) {
  const sandbox = {
    console,
    WeakSet,
    Array,
    Object,
    String,
    Boolean,
    RegExp,
    document: {
      querySelectorAll(sel) {
        if (sel.includes('#video-title')) return mockTitles;
        return [];
      },
    },
  };
  sandbox.globalThis = sandbox;

  const root = path.resolve(__dirname, '..');
  const code = fs.readFileSync(path.join(root, 'src/content/modules/clickbait.js'), 'utf8');
  vm.runInNewContext(code, sandbox, { filename: 'src/content/modules/clickbait.js' });
  return sandbox.DeepYt.modules.clickbait;
}

test('Türkçe büyük-küçük harf dönüşümü (İ/I/ı/i, Ş/Ğ/Ü/Ö/Ç)', () => {
  const clickbait = loadClickbait();

  assert.equal(clickbait.toSentenceCase('İSTANBUL VE IĞDIR ŞEHİRLERİ! ÇOK GÜZEL'), 'İstanbul ve ığdır şehirleri! Çok güzel');
  assert.equal(clickbait.toSentenceCase('ÖĞRENCİLER ÜNİVERSİTEYE GİTTİ'), 'Öğrenciler üniversiteye gitti');
  assert.equal(clickbait.isAllCapsWord('İSTANBUL'), true);
  assert.equal(clickbait.isAllCapsWord('İstanbul'), false);
  assert.equal(clickbait.isSmartCapsTarget('BU VİDEO İNANILMAZ ŞOK OLACAKSINIZ'), true);
  assert.equal(clickbait.isSmartCapsTarget('Normal bir YouTube video başlığı'), false);
});

test('3 mod (off, smart, all) başlık düzeltme ve geri yükleme', () => {
  const titleCaps = { textContent: 'İSTANBUL GEZİSİ ÇOK İYİYDİ', dataset: {} };
  const titleNormal = { textContent: 'Iğdır Gezi Rehberi ve Öneriler', dataset: {} };
  const clickbait = loadClickbait([titleCaps, titleNormal]);

  // Smart mod: sadece BÜYÜK HARF olanı düzeltir
  clickbait.run({ state: { global_enable: true, clickbait_fix_caps: 'smart' }, force: true });
  assert.equal(titleCaps.textContent, 'İstanbul gezisi çok iyiydi');
  assert.equal(titleNormal.textContent, 'Iğdır Gezi Rehberi ve Öneriler');

  // All mod: tüm başlıkları cümle düzenine çevirir
  clickbait.run({ state: { global_enable: true, clickbait_fix_caps: 'all' }, force: true });
  assert.equal(titleCaps.textContent, 'İstanbul gezisi çok iyiydi');
  assert.equal(titleNormal.textContent, 'Iğdır gezi rehberi ve öneriler');

  // Off mod: orijinal başlıkları geri yükler
  clickbait.run({ state: { global_enable: true, clickbait_fix_caps: 'off' }, force: true });
  assert.equal(titleCaps.textContent, 'İSTANBUL GEZİSİ ÇOK İYİYDİ');
  assert.equal(titleNormal.textContent, 'Iğdır Gezi Rehberi ve Öneriler');
});
