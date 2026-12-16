'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadDefaults() {
  const sandbox = {
    console,
    Set,
    Map,
    Array,
    Object,
    String,
    Number,
    Boolean,
    RegExp,
    Date,
    Math,
  };
  sandbox.globalThis = sandbox;
  const root = path.resolve(__dirname, '..');
  const code = fs.readFileSync(path.join(root, 'src/shared/defaults.js'), 'utf8');
  vm.runInNewContext(code, sandbox, { filename: 'src/shared/defaults.js' });
  return sandbox.DeepYt;
}

test('suggestFolderIcon Türkçe ve İngilizce klasör isimlerine uygun ikon önerir', () => {
  const { suggestFolderIcon, FOLDER_ICONS } = loadDefaults();

  assert.equal(suggestFolderIcon('Oyunlar'), '🎮');
  assert.equal(suggestFolderIcon('Valorant FPS'), '🎮');
  assert.equal(suggestFolderIcon('FM 2026'), '🎮');
  assert.equal(suggestFolderIcon('Trabzonspor Maç'), '⚽');
  assert.equal(suggestFolderIcon('NBA Basketbol'), '🏀');
  assert.equal(suggestFolderIcon('Formula 1 F1'), '🏎️');
  assert.equal(suggestFolderIcon('Motovlog Motor'), '🏍️');
  assert.equal(suggestFolderIcon('Araba İnceleme'), '🚗');
  assert.equal(suggestFolderIcon('Yazılım & Kodlama'), '💻');
  assert.equal(suggestFolderIcon('Yapay Zeka AI LLM'), '🤖');
  assert.equal(suggestFolderIcon('Film ve Dizi'), '🎬');
  assert.equal(suggestFolderIcon('Lo-Fi Müzik'), '🎵');
  assert.equal(suggestFolderIcon('Fit Salata Tarifleri'), '🥗');
  assert.equal(suggestFolderIcon('Yemek Tarifleri'), '🍔');
  assert.equal(suggestFolderIcon('Gym Fitness'), '💪');
  assert.equal(suggestFolderIcon('Uzay ve NASA'), '🚀');
  assert.equal(suggestFolderIcon('Bilim Fizik'), '🧪');
  assert.equal(suggestFolderIcon('Tarih Belgesel'), '🏛️');
  assert.equal(suggestFolderIcon('Kitap Özetleri'), '📚');
  assert.equal(suggestFolderIcon('Borsa Kripto Finans'), '📈');
  assert.equal(suggestFolderIcon('Gündem Haber'), '📰');
  assert.equal(suggestFolderIcon('Komedi Vlog'), '😂');
  assert.equal(suggestFolderIcon('YBS Ders Eğitim'), '🎓');

  // Eşleşme yoksa veya boşsa varsayılan klasör ikonu
  assert.equal(suggestFolderIcon(''), '📁');
  assert.equal(suggestFolderIcon('Karışık Şeyler 123'), '📁');

  // Önerilen ikonların hepsi FOLDER_ICONS havuzunda yer almalı
  for (const sample of ['Oyun', 'Futbol', 'AI', 'Fit', 'Gym', 'Komedi', 'Eğitim']) {
    const icon = suggestFolderIcon(sample);
    assert.equal(FOLDER_ICONS.includes(icon), true, `${icon} FOLDER_ICONS içinde olmalı`);
  }
});

test('PRIVATE_STORAGE_KEYS popup UI hafıza anahtarlarını içerir', () => {
  const { PRIVATE_STORAGE_KEYS } = loadDefaults();
  assert.equal(PRIVATE_STORAGE_KEYS.has('_ui_last_tab'), true);
  assert.equal(PRIVATE_STORAGE_KEYS.has('_ui_last_filter'), true);
  assert.equal(PRIVATE_STORAGE_KEYS.has('_ui_last_scroll'), true);
});
