'use strict';

/**
 * DeepYt — Çok Dilli Sözlük (TR + EN) ve YouTube DOM Metin Eşleştiricileri
 */
(function initI18n(global) {
  const DeepYt = (global.DeepYt = global.DeepYt || {});

  /**
   * YouTube arayüzünde metin bazlı tespit gereken alanlar için TR + EN anahtar kelimeler.
   * Tüm eşleştirmeler küçük harfe (toLocaleLowerCase) çevrilerek yapılır.
   */
  const YT_DOM_KEYWORDS = {
    shorts: ['shorts'],
    playables: ['playables', 'oynanabilir', 'oyunlar'],
    membersOnly: [
      'members only',
      'members first',
      'üyelere özel',
      'önce üyeler',
      'kanal üyelerine özel',
    ],
    live: ['live', 'canlı', 'watching now', 'izliyor'],
    upcoming: ['upcoming', 'yaklaşan', 'scheduled for', 'planlandı', 'bildir'],
    premiere: ['premiere', 'premieres', 'ilk gösterim'],
    vod: ['streamed', 'yayınlandı', 'canlı yayınlandı'],
    mostRelevant: ['most relevant', 'en alakalı'],
    channelForYou: ['for you', 'sizin için'],
    searchExtraShelves: [
      'for you',
      'sizin için',
      'trending',
      'trendler',
      'people also watched',
      'kullanıcılar bunları da izledi',
      'başkaları bunları da izledi',
      'previously watched',
      'daha önce izlenenler',
      'daha önce izledikleriniz',
      'from related searches',
      'ilgili aramalardan',
      'explore more',
      'daha fazlasını keşfet',
      'latest from',
      'en son',
      'channels new to you',
      'sizin için yeni kanallar',
      'shorts',
    ],
    stillWatching: [
      'video paused. continue watching?',
      'continue watching?',
      'video duraklatıldı. izlemeye devam etmek istiyor musunuz?',
      'izlemeye devam ediyor musunuz?',
      'izlemeye devam etmek istiyor musunuz?',
    ],
    originalAudio: [
      'original',
      'orijinal',
    ],
    newestComments: [
      'newest first',
      'en yeni yorumlar',
      'en yeni',
    ],
    gearStableVolume: ['sabit ses', 'stable volume'],
    gearVolumeBoost: ['ses artırma', 'ses yükseltme', 'volume boost', 'voice boost'],
    gearAmbient: ['sinematik ışıklandırma', 'ambient mode'],
    gearAnnotations: ['ek açıklamalar', 'annotations'],
    gearAudioTrack: ['ses parçası', 'audio track'],
    gearSubtitles: ['altyazılar', 'subtitles', 'captions'],
    gearSleepTimer: ['uyku modu', 'uyku zamanlayıcı', 'sleep timer'],
    gearSpeed: ['çalma hızı', 'oynatma hızı', 'playback speed'],
    gearQuality: ['kalite', 'quality'],
  };

  const UI_STRINGS = {
    tr: {
      appName: 'DeepYt',
      searchPlaceholder: 'Ayar ara...',
      reloadTab: 'Sekmeyi Yenile',
      powerOn: 'Açık',
      powerOff: 'Kapalı',
      profileFocus: 'Odak',
      profileNormal: 'Normal',
      profileCustom: 'Özel',
      filterAll: 'Tümü',
      filterActive: 'Aktif',

      // Sekmeler
      tabBasic: 'Temel',
      tabGeneral: 'Genel',
      tabHomepage: 'Ana Sayfa',
      tabSidebar: 'Sol Menü',
      tabPlayer: 'Oynatıcı',
      tabSearch: 'Arama',
      tabChannel: 'Kanal',
      tabSubscriptions: 'Abonelikler',
      tabFolders: 'Klasörler',
      tabRedirects: 'Yönlendirmeler',
      tabFilters: 'Filtreler',
      tabFocusOther: 'Odak & Diğer',

      // Dişli Menüsü
      menuPassword: 'Kilit & Şifre',
      menuSchedule: 'Zamanlama',
      menuExport: 'JSON Dışa Aktar',
      menuImport: 'JSON İçe Aktar',
      menuReset: 'Ayarları Sıfırla',
      menuDebug: 'Debug Günlüğü',

      // Klasörler & Sayfa İçi Arayüz
      foldersTitle: 'Klasörlerim',
      folderAll: 'Tümü',
      folderUncategorized: 'Klasörsüzler',
      folderAdd: 'Yeni Klasör',
      folderAddTo: 'Klasöre Ekle',
      folderBulkAssign: 'Toplu Klasörle',
      folderEmpty: 'Henüz klasör oluşturulmadı.',
      folderSave: 'Kaydet',
      folderDelete: 'Sil',
      folderCancel: 'İptal',
      folderLoadMore: 'Daha fazla video yükle',
      blockChannel: 'Kanalı Engelle',

      // Reveal kutuları
      revealHomepage: 'Ana sayfa önerilerini göster',
      revealSidebar: 'Yan menü önerilerini göster',
      revealEndOfVideo: 'Video sonu önerilerini göster',
      revealHideAgain: 'Gizle',

      // Oynatıcı araçları
      screenshotTaken: 'PNG ekran görüntüsü kaydedildi',
      abLoopSetA: 'A noktası ayarlandı',
      abLoopSetB: 'A-B döngüsü aktif',
      abLoopCleared: 'A-B döngüsü temizlendi',
      watchTimeLabel: 'Bugün',
      watchLimitReached: 'Günlük YouTube izleme limitine ulaştınız.',
      startPageLabel: 'YouTube Açılış Sayfası',
      startPageHome: 'Ana Sayfa (Varsayılan)',
      startPageSubscriptions: 'Abonelikler',
      startPageShorts: 'Shorts',
      startPageLibrary: 'Kitaplık / Siz',
      startPagePlaylists: 'Oynatma Listeleri',
      startPageHistory: 'Geçmiş',
      startPageWatchLater: 'Daha Sonra İzle',
      startPageLikedVideos: 'Beğendiğim Videolar',
      startPageDownloads: 'İndirilenler',
    },
    en: {
      appName: 'DeepYt',
      searchPlaceholder: 'Search settings...',
      reloadTab: 'Reload Tab',
      powerOn: 'On',
      powerOff: 'Off',
      profileFocus: 'Focus',
      profileNormal: 'Normal',
      profileCustom: 'Custom',
      filterAll: 'All',
      filterActive: 'Active',

      // Tabs
      tabBasic: 'Basic',
      tabGeneral: 'General',
      tabHomepage: 'Homepage',
      tabSidebar: 'Left Navbar',
      tabPlayer: 'Video Player',
      tabSearch: 'Search',
      tabChannel: 'Channel',
      tabSubscriptions: 'Subscriptions',
      tabFolders: 'Folders',
      tabRedirects: 'Redirects',
      tabFilters: 'Filters',
      tabFocusOther: 'Focus & Other',

      // Gear Menu
      menuPassword: 'Lock & Password',
      menuSchedule: 'Schedule',
      menuExport: 'Export JSON',
      menuImport: 'Import JSON',
      menuReset: 'Reset Settings',
      menuDebug: 'Debug Log',

      // Folders & In-Page UI
      foldersTitle: 'My Folders',
      folderAll: 'All',
      folderUncategorized: 'Uncategorized',
      folderAdd: 'New Folder',
      folderAddTo: 'Add to Folder',
      folderBulkAssign: 'Bulk Assign',
      folderEmpty: 'No folders created yet.',
      folderSave: 'Save',
      folderDelete: 'Delete',
      folderCancel: 'Cancel',
      folderLoadMore: 'Load more videos',
      blockChannel: 'Block Channel',

      // Reveal boxes
      revealHomepage: 'Show homepage suggestions',
      revealSidebar: 'Show sidebar suggestions',
      revealEndOfVideo: 'Show end-of-video suggestions',
      revealHideAgain: 'Dismiss',

      // Player tools
      screenshotTaken: 'PNG screenshot saved',
      abLoopSetA: 'Point A set',
      abLoopSetB: 'A-B loop active',
      abLoopCleared: 'A-B loop cleared',
      watchTimeLabel: 'Today',
      watchLimitReached: 'You have reached your daily YouTube watch limit.',
      startPageLabel: 'YouTube Start Page',
      startPageHome: 'Home (Default)',
      startPageSubscriptions: 'Subscriptions',
      startPageShorts: 'Shorts',
      startPageLibrary: 'Library / You',
      startPagePlaylists: 'Playlists',
      startPageHistory: 'History',
      startPageWatchLater: 'Watch Later',
      startPageLikedVideos: 'Liked Videos',
      startPageDownloads: 'Downloads',
    },
  };

  function t(key, lang = 'tr') {
    const dict = UI_STRINGS[lang] || UI_STRINGS.tr;
    return dict[key] || UI_STRINGS.tr[key] || key;
  }

  function matchesKeywordList(text, listKey) {
    if (!text) return false;
    const normalized = String(text).toLocaleLowerCase('tr-TR').trim();
    const list = YT_DOM_KEYWORDS[listKey];
    if (!list) return false;
    return list.some((kw) => normalized.includes(kw));
  }

  DeepYt.YT_DOM_KEYWORDS = YT_DOM_KEYWORDS;
  DeepYt.UI_STRINGS = UI_STRINGS;
  DeepYt.t = t;
  DeepYt.matchesKeywordList = matchesKeywordList;
})(globalThis);
