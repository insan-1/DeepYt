'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadFolders() {
  const sandbox = {
    console,
    Set,
    Map,
    WeakSet,
    WeakMap,
    Array,
    Object,
    String,
    Number,
    Boolean,
    JSON,
    RegExp,
    document: {
      querySelectorAll: () => [],
      querySelector: () => null,
      getElementById: () => null,
    },
    location: { href: 'https://www.youtube.com/', pathname: '/', origin: 'https://www.youtube.com' },
  };
  sandbox.globalThis = sandbox;

  const root = path.resolve(__dirname, '..');
  const code = fs.readFileSync(path.join(root, 'src/content/modules/folders.js'), 'utf8');
  vm.runInNewContext(code, sandbox, { filename: 'src/content/modules/folders.js' });
  return sandbox.DeepYt.modules.folders;
}

test('Ortak (collab) video kanal ayrıştırma: ve, and, virgül ve &', () => {
  const folders = loadFolders();

  assert.deepEqual(Array.from(folders.splitCollabNames('Kanal A ve Kanal B')), [
    'Kanal A ve Kanal B',
    'Kanal A',
    'Kanal B',
  ]);
  assert.deepEqual(Array.from(folders.splitCollabNames('Alpha and Beta')), [
    'Alpha and Beta',
    'Alpha',
    'Beta',
  ]);
  assert.deepEqual(Array.from(folders.splitCollabNames('Bir, İki, Üç')), [
    'Bir, İki, Üç',
    'Bir',
    'İki',
    'Üç',
  ]);
  assert.deepEqual(Array.from(folders.splitCollabNames('Barış & Özcan')), [
    'Barış & Özcan',
    'Barış',
    'Özcan',
  ]);
  assert.deepEqual(Array.from(folders.splitCollabNames('Tek Kanal')), ['Tek Kanal']);
});

test('Çoklu klasörde tekrarsız (unique) toplam kanal sayacı', () => {
  const folders = loadFolders();

  const list = [
    {
      id: 'fld_1',
      name: 'Oyun',
      channels: [
        { handle: '@OrtakKanal', name: 'Ortak Kanal' },
        { handle: '@SadeceOyun', name: 'Sadece Oyun' },
      ],
    },
    {
      id: 'fld_2',
      name: 'Teknoloji',
      channels: [
        { handle: '@ortakkanal', name: 'Ortak Kanal' }, // Büyük/küçük harf farklı ama aynı kanal
        { channelId: 'UC123456', name: 'ID Kanalı' },
      ],
    },
    {
      id: 'fld_3',
      name: 'Favoriler',
      channels: [
        { channelId: 'UC123456', name: 'ID Kanalı' }, // Tekrar
        { name: 'İsim Kanalı' },
      ],
    },
  ];

  // Benzersiz kanallar: @ortakkanal, @sadeceoyun, UC123456, İsim Kanalı => 4
  assert.equal(folders.countUniqueFolderedChannels(list), 4);
});

test('getFolderIndex O(1) klasör ve kanal arama indeksi oluşturur', () => {
  const folders = loadFolders();
  const list = [
    {
      id: 'fld_oyun',
      name: 'Oyun',
      channels: [{ handle: '@OyunKanali', channelId: 'UC999', name: 'Oyun Kanalı' }],
    },
  ];
  const idx = folders.getFolderIndex(list);
  assert.equal(idx.allKeys.has('h:@oyunkanali'), true);
  assert.equal(idx.allKeys.has('id:UC999'), true);
  assert.equal(idx.byFolderId.get('fld_oyun').has('h:@oyunkanali'), true);
  assert.equal(idx.byFolderId.get('fld_oyun').has('h:@baska'), false);
});
