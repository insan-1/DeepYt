'use strict';

/**
 * DeepYt — Popup Kontrolcüsü (620x500px, CSP & XSS Güvenli)
 */
document.addEventListener('DOMContentLoaded', async () => {
  const DeepYt = globalThis.DeepYt || {};
  const extApi = DeepYt.extApi || globalThis.browser || globalThis.chrome;
  const storage = DeepYt.storage;

  const urlParams = new URLSearchParams(globalThis.location.search || '');
  const isStandalone = urlParams.get('standalone') === '1';
  const initialTabParam = urlParams.get('tab');

  const TABS = [
    { id: 'basic', tr: 'Temel', en: 'Basic' },
    { id: 'general', tr: 'Genel', en: 'General' },
    { id: 'homepage', tr: 'Ana Sayfa', en: 'Homepage' },
    { id: 'sidebar', tr: 'Sol Menü', en: 'Left Navbar' },
    { id: 'player', tr: 'Oynatıcı', en: 'Video Player' },
    { id: 'search', tr: 'Arama', en: 'Search' },
    { id: 'channel', tr: 'Kanal', en: 'Channel' },
    { id: 'subscriptions', tr: 'Abonelikler', en: 'Subscriptions' },
    { id: 'folders', tr: 'Klasörler', en: 'Folders' },
    { id: 'redirects', tr: 'Yönlendirmeler', en: 'Redirects' },
    { id: 'filters', tr: 'Filtreler', en: 'Filters' },
    { id: 'focusOther', tr: 'Odak & Diğer', en: 'Focus & Other' },
  ];

  let state = await storage.getAll();
  let activeTab = 'basic';
  let filterMode = 'all'; // 'all' | 'active'
  let searchQuery = '';
  let unlocked = false;
  let pendingImportHandler = null;
  let folderDraft = null;
  let editFolderDraft = null;
  let editingFolderId = null;
  let initialScrollTop = 0;
  let uiSaveTimer = null;

  try {
    const uiRes = await extApi.storage.local.get([
      '_draft_folder',
      '_draft_edit_folder',
      '_ui_last_tab',
      '_ui_last_filter',
      '_ui_last_scroll',
    ]);
    if (uiRes && uiRes._draft_folder && typeof uiRes._draft_folder === 'object') {
      folderDraft = uiRes._draft_folder;
    }
    if (uiRes && uiRes._draft_edit_folder && typeof uiRes._draft_edit_folder === 'object') {
      editFolderDraft = uiRes._draft_edit_folder;
      if (typeof editFolderDraft.folderId === 'string' && editFolderDraft.folderId) {
        editingFolderId = editFolderDraft.folderId;
      }
    }
    if (uiRes && typeof uiRes._ui_last_tab === 'string' && TABS.some((t) => t.id === uiRes._ui_last_tab)) {
      activeTab = uiRes._ui_last_tab;
    }
    if (uiRes && (uiRes._ui_last_filter === 'all' || uiRes._ui_last_filter === 'active')) {
      filterMode = uiRes._ui_last_filter;
    }
    if (uiRes && Number.isFinite(Number(uiRes._ui_last_scroll)) && Number(uiRes._ui_last_scroll) >= 0) {
      initialScrollTop = Number(uiRes._ui_last_scroll);
    }
  } catch {
    folderDraft = null;
  }

  function scheduleSaveUiState(patch = null) {
    clearTimeout(uiSaveTimer);
    uiSaveTimer = setTimeout(() => {
      uiSaveTimer = null;
      const payload = patch || {
        _ui_last_tab: activeTab,
        _ui_last_filter: filterMode,
        _ui_last_scroll: elContent ? Math.max(0, Math.round(elContent.scrollTop)) : 0,
      };
      try {
        extApi.storage.local.set(payload);
      } catch {
        // yoksay
      }
    }, 150);
  }

  const $ = (id) => document.getElementById(id);
  const elTabs = $('dyt-tabs');
  const elContent = $('dyt-content');
  const elSearch = $('dyt-search');
  const elProfile = $('dyt-profile-select');
  const elLangBtn = $('dyt-lang-btn');
  const elThemeBtn = $('dyt-theme-btn');
  const elPowerBtn = $('dyt-power-btn');
  const elPopoutBtn = $('dyt-popout-btn');
  const elGearBtn = $('dyt-gear-btn');
  const elFilterAll = $('dyt-filter-all');
  const elFilterActive = $('dyt-filter-active');
  const elFooterProfile = $('dyt-footer-profile');
  const elFooterWatch = $('dyt-footer-watchtime');
  const elStatusMsg = $('dyt-status-msg');
  const elReloadBtn = $('dyt-reload-btn');
  const elModalBackdrop = $('dyt-modal-backdrop');
  const elModalTitle = $('dyt-modal-title');
  const elModalBody = $('dyt-modal-body');
  const elModalClose = $('dyt-modal-close');
  const elFileInput = $('dyt-file-input');

  if (initialTabParam && TABS.some((t) => t.id === initialTabParam)) {
    activeTab = initialTabParam;
    initialScrollTop = 0;
  }
  if (isStandalone) {
    document.body.style.width = '100%';
    document.body.style.height = '100vh';
    const appEl = $('dyt-app');
    if (appEl) {
      appEl.style.width = '100%';
      appEl.style.maxWidth = '820px';
      appEl.style.height = '100vh';
      appEl.style.margin = '0 auto';
    }
    if (elPopoutBtn) elPopoutBtn.hidden = true;
  }

  function openStandaloneTab(tabId = activeTab) {
    if (!extApi || !extApi.tabs || !extApi.runtime) return;
    const url = extApi.runtime.getURL(
      `src/popup/popup.html?tab=${encodeURIComponent(tabId)}&standalone=1`
    );
    extApi.tabs.create({ url });
  }

  function openStatsPage() {
    if (!extApi || !extApi.tabs || !extApi.runtime) return;
    const url = extApi.runtime.getURL('src/stats/stats.html');
    extApi.tabs.create({ url });
  }

  if (elPopoutBtn) {
    elPopoutBtn.addEventListener('click', () => openStandaloneTab(activeTab));
  }
  if (elFooterWatch) {
    elFooterWatch.style.cursor = 'pointer';
    elFooterWatch.title = 'DeepYt Analytics';
    elFooterWatch.addEventListener('click', openStatsPage);
  }

  // Ayar tanımları (sekme bazlı)
  const SETTINGS_SCHEMA = [
    // General
    { tab: 'general', key: 'hide_all_shorts', type: 'bool', tr: 'Tüm Shorts videolarını gizle', en: 'Hide all Shorts', basic: true },
    { tab: 'general', key: 'hide_thumbnails', type: 'bool', tr: 'Video kapaklarını gizle', en: 'Hide video thumbnails' },
    { tab: 'general', key: 'blur_thumbnails', type: 'bool', tr: 'Video kapaklarını bulanıklaştır', en: 'Blur video thumbnails' },
    { tab: 'general', key: 'shrink_thumbnails', type: 'bool', tr: 'Video kapaklarını küçült', en: 'Shrink video thumbnails' },
    {
      tab: 'general',
      key: 'general_shrink_columns',
      type: 'select',
      tr: 'Küçültülmüş kapak sütun sayısı',
      en: 'Shrunk thumbnail columns per row',
      options: [
        { value: '5', tr: '5 Sütun (Varsayılan)', en: '5 Columns (Default)' },
        { value: '6', tr: '6 Sütun', en: '6 Columns' },
        { value: '7', tr: '7 Sütun', en: '7 Columns' },
        { value: '8', tr: '8 Sütun', en: '8 Columns' },
      ],
    },
    { tab: 'general', key: 'disable_play_on_hover', type: 'bool', tr: 'Üzerine gelince oynatmayı kapat', en: 'Disable play on hover' },
    { tab: 'general', key: 'hide_promo_banners', type: 'bool', tr: 'YouTube Promo / Anket / Uyarı bannerlarını gizle', en: 'Hide YouTube promo / survey banners' },
    { tab: 'general', key: 'search_engine_mode', type: 'bool', tr: 'Arama Motoru Modu (yalnızca arama)', en: 'Search engine mode' },

    // Homepage
    { tab: 'homepage', key: 'hide_homepage', type: 'bool', tr: 'Ana sayfa önerilerini gizle', en: 'Hide homepage suggestions', basic: true },
    { tab: 'homepage', key: 'reveal_homepage', type: 'bool', tr: 'Ana sayfa "Önerileri Göster" kutusu', en: 'Show homepage reveal box' },
    { tab: 'homepage', key: 'hide_homepage_header', type: 'bool', tr: 'Ana sayfa kategori çubuğunu gizle', en: 'Hide homepage header' },
    { tab: 'homepage', key: 'hide_all_but_first_row', type: 'bool', tr: 'İlk satır dışındaki tümünü gizle', en: 'Hide all but first row' },
    { tab: 'homepage', key: 'hide_extra_rows', type: 'bool', tr: 'Ekstra rafları gizle (Shorts/Trend/Mix)', en: 'Hide extra rows' },
    { tab: 'homepage', key: 'disable_homepage_infinite_scroll', type: 'bool', tr: 'Sonsuz kaydırmayı kapat', en: 'Disable infinite scroll' },
    { tab: 'homepage', key: 'hide_playables', type: 'bool', tr: 'Playables (Oynanabilir) gizle', en: 'Hide Playables' },
    {
      tab: 'homepage',
      key: 'custom_grid_columns',
      type: 'select',
      tr: 'Satır başına video sayısı',
      en: 'Grid columns per row',
      options: [
        { value: 'default', tr: 'Varsayılan', en: 'Default' },
        { value: '3', tr: '3 Sütun', en: '3 Columns' },
        { value: '4', tr: '4 Sütun', en: '4 Columns' },
        { value: '5', tr: '5 Sütun', en: '5 Columns' },
        { value: '6', tr: '6 Sütun', en: '6 Columns' },
      ],
    },

    // Sidebar & Masthead (Üst Bar & Sol Menü)
    { tab: 'sidebar', key: 'hide_voice_search', type: 'bool', tr: 'Üst Bar: Mikrofon (Sesle Arama) butonunu gizle', en: 'Topbar: Hide Voice Search button' },
    { tab: 'sidebar', key: 'hide_create_button', type: 'bool', tr: 'Üst Bar: "+ Oluştur" (Create) butonunu gizle', en: 'Topbar: Hide "+ Create" button' },
    { tab: 'sidebar', key: 'hide_left_sidebar', type: 'bool', tr: 'Tüm sol menüyü gizle', en: 'Hide entire left sidebar' },
    { tab: 'sidebar', key: 'only_show_playlists', type: 'bool', tr: 'Yalnızca oynatma listelerini göster', en: 'Only show playlists' },
    { tab: 'sidebar', key: 'hide_youtube_logo', type: 'bool', tr: 'YouTube logosunu gizle', en: 'Hide YouTube logo' },
    { tab: 'sidebar', key: 'disable_logo_link', type: 'bool', tr: 'Logo ana sayfa bağlantısını kapat', en: 'Disable YouTube logo link' },
    { tab: 'sidebar', key: 'hide_nav_home', type: 'bool', tr: 'Ana Sayfa butonunu gizle', en: 'Hide Home button' },
    { tab: 'sidebar', key: 'hide_nav_explore', type: 'bool', tr: 'Keşfet / Trendler butonunu gizle', en: 'Hide Explore / Trending button' },
    { tab: 'sidebar', key: 'hide_nav_shorts', type: 'bool', tr: 'Shorts butonunu gizle', en: 'Hide Shorts button' },
    { tab: 'sidebar', key: 'hide_nav_subscriptions', type: 'bool', tr: 'Abonelikler butonunu gizle', en: 'Hide Subscriptions button' },

    // Siz / Kitaplık alt öğeleri
    { tab: 'sidebar', key: 'hide_nav_history', type: 'bool', tr: 'Siz: Geçmiş öğesini gizle', en: 'You: Hide History' },
    { tab: 'sidebar', key: 'hide_nav_playlists', type: 'bool', tr: 'Siz: Oynatma listeleri öğesini gizle', en: 'You: Hide Playlists' },
    { tab: 'sidebar', key: 'hide_nav_watch_later', type: 'bool', tr: 'Siz: Daha sonra izle öğesini gizle', en: 'You: Hide Watch Later' },
    { tab: 'sidebar', key: 'hide_nav_liked_videos', type: 'bool', tr: 'Siz: Beğendiğim videolar öğesini gizle', en: 'You: Hide Liked Videos' },
    { tab: 'sidebar', key: 'hide_nav_your_videos', type: 'bool', tr: 'Siz: Videolarınız öğesini gizle', en: 'You: Hide Your Videos' },
    { tab: 'sidebar', key: 'hide_nav_downloads', type: 'bool', tr: 'Siz: İndirilenler öğesini gizle', en: 'You: Hide Downloads' },

    // Keşfet alt öğeleri
    { tab: 'sidebar', key: 'hide_section_explore', type: 'bool', tr: 'Keşfet bölümünün tamamını gizle', en: 'Hide entire Explore section' },
    { tab: 'sidebar', key: 'hide_explore_music', type: 'bool', tr: 'Keşfet: Müzik öğesini gizle', en: 'Explore: Hide Music' },
    { tab: 'sidebar', key: 'hide_explore_live', type: 'bool', tr: 'Keşfet: Canlı öğesini gizle', en: 'Explore: Hide Live' },
    { tab: 'sidebar', key: 'hide_explore_gaming', type: 'bool', tr: 'Keşfet: Oyun öğesini gizle', en: 'Explore: Hide Gaming' },
    { tab: 'sidebar', key: 'hide_explore_sports', type: 'bool', tr: 'Keşfet: Spor öğesini gizle', en: 'Explore: Hide Sports' },
    { tab: 'sidebar', key: 'hide_explore_news', type: 'bool', tr: 'Keşfet: Haberler öğesini gizle', en: 'Explore: Hide News' },
    { tab: 'sidebar', key: 'hide_explore_podcasts', type: 'bool', tr: "Keşfet: Podcast'ler öğesini gizle", en: 'Explore: Hide Podcasts' },
    { tab: 'sidebar', key: 'hide_explore_movies', type: 'bool', tr: 'Keşfet: Filmler öğesini gizle', en: 'Explore: Hide Movies' },

    // YouTube'dan Daha Fazla alt öğeleri
    { tab: 'sidebar', key: 'hide_section_more', type: 'bool', tr: "YouTube'dan Daha Fazlası bölümünün tamamını gizle", en: 'Hide entire More from YouTube section' },
    { tab: 'sidebar', key: 'hide_more_premium', type: 'bool', tr: 'Daha Fazla: YouTube Premium gizle', en: 'More: Hide YouTube Premium' },
    { tab: 'sidebar', key: 'hide_more_music', type: 'bool', tr: 'Daha Fazla: YouTube Music gizle', en: 'More: Hide YouTube Music' },
    { tab: 'sidebar', key: 'hide_more_kids', type: 'bool', tr: 'Daha Fazla: YouTube Kids gizle', en: 'More: Hide YouTube Kids' },
    { tab: 'sidebar', key: 'hide_more_labs', type: 'bool', tr: 'Daha Fazla: YouTube Labs gizle', en: 'More: Hide YouTube Labs' },

    // Alt sistem öğeleri
    { tab: 'sidebar', key: 'hide_section_settings', type: 'bool', tr: 'Ayarlar bölümünün tamamını gizle', en: 'Hide entire Settings section' },
    { tab: 'sidebar', key: 'hide_sys_settings', type: 'bool', tr: 'Sistem: Ayarlar öğesini gizle', en: 'System: Hide Settings' },
    { tab: 'sidebar', key: 'hide_sys_report_history', type: 'bool', tr: 'Sistem: İçerik bildirme geçmişini gizle', en: 'System: Hide Report History' },
    { tab: 'sidebar', key: 'hide_sys_help', type: 'bool', tr: 'Sistem: Yardım öğesini gizle', en: 'System: Hide Help' },
    { tab: 'sidebar', key: 'hide_sys_feedback', type: 'bool', tr: 'Sistem: Geri bildirim gönder öğesini gizle', en: 'System: Hide Send Feedback' },

    // Bölümler & Footer
    { tab: 'sidebar', key: 'hide_section_subscriptions', type: 'bool', tr: 'Abonelikler bölümünü gizle', en: 'Hide Subscriptions section' },
    { tab: 'sidebar', key: 'hide_section_you', type: 'bool', tr: 'Siz / Kitaplık bölümünü gizle', en: 'Hide You / Library section' },
    { tab: 'sidebar', key: 'hide_section_footer', type: 'bool', tr: 'Alt bilgiyi (Footer) tamamen gizle', en: 'Hide entire Footer section' },
    { tab: 'sidebar', key: 'hide_footer_primary', type: 'bool', tr: 'Footer: Birincil linkleri gizle', en: 'Footer: Hide Primary links' },
    { tab: 'sidebar', key: 'hide_footer_secondary', type: 'bool', tr: 'Footer: İkincil linkleri gizle', en: 'Footer: Hide Secondary links' },
    { tab: 'sidebar', key: 'hide_footer_copyright', type: 'bool', tr: 'Footer: Telif hakkını gizle', en: 'Footer: Hide Copyright' },

    // Daraltılmış Mini Sol Menü
    { tab: 'sidebar', key: 'hide_mini_home', type: 'bool', tr: 'Mini Menü: Ana Sayfa ikonunu gizle', en: 'Mini Sidebar: Hide Home icon' },
    { tab: 'sidebar', key: 'hide_mini_shorts', type: 'bool', tr: 'Mini Menü: Shorts ikonunu gizle', en: 'Mini Sidebar: Hide Shorts icon' },
    { tab: 'sidebar', key: 'hide_mini_subscriptions', type: 'bool', tr: 'Mini Menü: Abonelikler ikonunu gizle', en: 'Mini Sidebar: Hide Subscriptions icon' },
    { tab: 'sidebar', key: 'hide_mini_you', type: 'bool', tr: 'Mini Menü: Siz ikonunu gizle', en: 'Mini Sidebar: Hide You icon' },

    // Player
    { tab: 'player', key: 'speed_through_ads', type: 'bool', tr: 'Reklamları hızlandır (sessiz + 16x + Skip)', en: 'Speed through ads', basic: true },
    { tab: 'player', key: 'disable_autoplay', type: 'bool', tr: 'Otomatik oynatmayı kapat', en: 'Disable autoplay' },
    { tab: 'player', key: 'disable_ambient_mode', type: 'bool', tr: 'Ambiyans modunu kapat', en: 'Disable ambient mode' },
    { tab: 'player', key: 'disable_annotations', type: 'bool', tr: 'Ek açıklamaları kapat', en: 'Disable annotations' },
    { tab: 'player', key: 'auto_expand_description', type: 'bool', tr: 'Açıklamayı otomatik genişlet', en: 'Auto-expand description' },
    { tab: 'player', key: 'disable_fullscreen_scroll', type: 'bool', tr: 'Tam ekranda kaydırmayı kapat', en: 'Disable scroll in fullscreen' },
    { tab: 'player', key: 'enable_theater_mode', type: 'bool', tr: 'Sinema modunu otomatik aç', en: 'Enable theater mode' },
    {
      tab: 'player',
      key: 'default_quality',
      type: 'select',
      tr: 'Varsayılan video kalitesi',
      en: 'Default video quality',
      options: [
        { value: 'auto', tr: 'Otomatik', en: 'Auto' },
        { value: '2160p', tr: '4K (2160p)', en: '4K (2160p)' },
        { value: '1440p', tr: '1440p', en: '1440p' },
        { value: '1080p', tr: '1080p', en: '1080p' },
        { value: '720p', tr: '720p', en: '720p' },
      ],
    },
    {
      tab: 'player',
      key: 'default_playback_speed',
      type: 'select',
      tr: 'Varsayılan oynatma hızı',
      en: 'Default playback speed',
      isNumber: true,
      options: [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3].map((v) => ({
        value: String(v),
        tr: v + 'x',
        en: v + 'x',
      })),
    },
    {
      tab: 'player',
      key: 'volume_boost_level',
      type: 'range',
      min: 100,
      max: 300,
      step: 10,
      unit: '%',
      tr: 'Ses yükseltici (Web Audio)',
      en: 'Volume booster (Web Audio)',
    },
    { tab: 'player', key: 'auto_dismiss_still_watching', type: 'bool', tr: '"İzlemeye devam ediyor musunuz?" kapat', en: 'Auto-dismiss "Continue watching?"' },
    { tab: 'player', key: 'prefer_original_audio', type: 'bool', tr: 'Orijinal ses parçasını tercih et', en: 'Prefer original audio track' },
    { tab: 'player', key: 'enable_screenshot_button', type: 'bool', tr: 'PNG Ekran Görüntüsü butonu', en: 'Clean PNG Screenshot button' },
    { tab: 'player', key: 'enable_ab_loop_button', type: 'bool', tr: 'A-B Döngü butonu', en: 'A-B Loop button' },
    {
      tab: 'player',
      key: 'player_fullscreen_quality',
      type: 'select',
      tr: 'Tam ekran video kalitesi',
      en: 'Fullscreen video quality',
      options: [
        { value: 'auto', tr: 'Değiştirme (Otomatik)', en: 'Auto (Keep)' },
        { value: '2160p', tr: '4K (2160p)', en: '4K (2160p)' },
        { value: '1440p', tr: '1440p', en: '1440p' },
        { value: '1080p', tr: '1080p', en: '1080p' },
        { value: '720p', tr: '720p', en: '720p' },
      ],
    },
    { tab: 'player', key: 'player_restore_quality', type: 'bool', tr: 'Tam ekrandan çıkınca eski kaliteye dön', en: 'Restore previous quality on exit fullscreen' },
    { tab: 'player', key: 'player_wheel_volume', type: 'bool', tr: 'Fare tekerleği ile ses kontrolü', en: 'Mouse wheel volume control' },
    {
      tab: 'player',
      key: 'player_wheel_volume_step',
      type: 'select',
      isNumber: true,
      tr: 'Tekerlek ses adımı',
      en: 'Wheel volume step',
      options: [
        { value: '2', tr: '%2', en: '2%' },
        { value: '5', tr: '%5', en: '5%' },
        { value: '10', tr: '%10', en: '10%' },
      ],
    },
    { tab: 'player', key: 'player_wheel_speed', type: 'bool', tr: 'Ctrl + Fare tekerleği ile hız kontrolü', en: 'Ctrl + Mouse wheel speed control' },
    {
      tab: 'player',
      key: 'player_wheel_speed_step',
      type: 'select',
      isNumber: true,
      tr: 'Tekerlek hız adımı',
      en: 'Wheel speed step',
      options: [
        { value: '0.05', tr: '0.05x', en: '0.05x' },
        { value: '0.1', tr: '0.10x', en: '0.10x' },
        { value: '0.25', tr: '0.25x', en: '0.25x' },
      ],
    },
    { tab: 'player', key: 'player_wheel_require_rmb', type: 'bool', tr: 'Ses tekerleği için sağ tuş basılı tut', en: 'Require right-click held for wheel volume' },
    { tab: 'player', key: 'player_wheel_invert', type: 'bool', tr: 'Fare tekerleği yönünü ters çevir', en: 'Invert mouse wheel direction' },
    { tab: 'player', key: 'player_scroll_mini', type: 'bool', tr: 'Yorumları okurken mini oynatıcı', en: 'Mini player when scrolling comments' },
    {
      tab: 'player',
      key: 'player_scroll_mini_size',
      type: 'select',
      tr: 'Mini oynatıcı boyutu',
      en: 'Mini player size',
      options: [
        { value: '320x180', tr: '320x180', en: '320x180' },
        { value: '400x225', tr: '400x225', en: '400x225' },
        { value: '480x270', tr: '480x270', en: '480x270' },
      ],
    },
    {
      tab: 'player',
      key: 'player_scroll_mini_pos',
      type: 'select',
      tr: 'Mini oynatıcı konumu',
      en: 'Mini player position',
      options: [
        { value: 'bottom-right', tr: 'Sağ Alt', en: 'Bottom Right' },
        { value: 'bottom-left', tr: 'Sol Alt', en: 'Bottom Left' },
        { value: 'top-right', tr: 'Sağ Üst', en: 'Top Right' },
        { value: 'top-left', tr: 'Sol Üst', en: 'Top Left' },
      ],
    },
    { tab: 'player', key: 'player_prevent_bg_autoplay', type: 'bool', tr: 'Arka plan sekmesinde otomatik oynatmayı durdur', en: 'Prevent background tab autoplay' },
    { tab: 'player', key: 'player_allow_playlist_autoplay', type: 'bool', tr: 'Oynatma listelerinde arka plan oynatmaya izin ver', en: 'Allow playlist autoplay in background' },
    { tab: 'player', key: 'player_single_tab_playback', type: 'bool', tr: 'Tek sekme oynatma (diğer YouTube sekmelerini duraklat)', en: 'Single-tab playback (pause other YT tabs)' },
    { tab: 'player', key: 'player_viewport_fill', type: 'bool', tr: 'Tam Pencere Modu (Viewport Fill, ESC ile çık)', en: 'Viewport Fill mode (ESC to exit)' },
    { tab: 'player', key: 'player_lights_off', type: 'bool', tr: 'Işıkları Kapat (Sinema karartması)', en: 'Lights Off (Dimmer)' },
    {
      tab: 'player',
      key: 'player_lights_off_opacity',
      type: 'range',
      min: 50,
      max: 95,
      step: 5,
      unit: '%',
      tr: 'Işıkları Kapat karartma oranı',
      en: 'Lights Off opacity',
    },
    { tab: 'player', key: 'player_real_remaining_time', type: 'bool', tr: 'Hıza göre gerçek kalan süreyi göster', en: 'Show real remaining time by speed' },
    {
      tab: 'player',
      key: 'player_bar_position',
      type: 'select',
      tr: 'Kontrol çubuğu konumu',
      en: 'Custom control bar position',
      options: [
        { value: 'under', tr: 'Video Oynatıcının Altında (Ortalı)', en: 'Under Player (Centered)' },
        { value: 'inside', tr: 'Oynatıcı İçi Sağ Kontroller', en: 'Inside Player Right Controls' },
      ],
    },
    { tab: 'player', key: 'player_bar_show_speed', type: 'bool', tr: 'Çubukta Hız (- / 1x / +) butonları', en: 'Bar: Speed (- / 1x / +)' },
    { tab: 'player', key: 'player_bar_show_boost', type: 'bool', tr: 'Çubukta Ses Yükseltici butonu', en: 'Bar: Volume Boost button' },
    { tab: 'player', key: 'player_bar_show_loop', type: 'bool', tr: 'Çubukta Tek Tık Döngü (Loop) butonu', en: 'Bar: Loop Video button' },
    { tab: 'player', key: 'player_bar_show_lights', type: 'bool', tr: 'Çubukta Işıkları Kapat butonu', en: 'Bar: Lights Off button' },
    { tab: 'player', key: 'player_bar_show_viewport', type: 'bool', tr: 'Çubukta Tam Pencere butonu', en: 'Bar: Viewport Fill button' },
    { tab: 'player', key: 'player_bar_show_flip', type: 'bool', tr: 'Çubukta Yatay Ayna (Flip) butonu', en: 'Bar: Horizontal Flip button' },
    { tab: 'player', key: 'hide_end_of_video', type: 'bool', tr: 'Video sonu önerilerini gizle', en: 'Hide end-of-video suggestions' },
    { tab: 'player', key: 'reveal_end_of_video', type: 'bool', tr: 'Video sonu "Göster" kutusu', en: 'Reveal box for end-of-video' },
    { tab: 'player', key: 'hide_info_cards', type: 'bool', tr: 'Bilgi kartlarını gizle', en: 'Hide info cards' },
    { tab: 'player', key: 'hide_overlay_suggestions', type: 'bool', tr: 'Üst katman önerilerini gizle', en: 'Hide overlay suggestions' },
    { tab: 'player', key: 'hide_play_next_button', type: 'bool', tr: 'Sonraki video butonunu gizle', en: 'Hide play next button' },
    { tab: 'player', key: 'hide_menu_buttons', type: 'bool', tr: 'Beğen/Paylaş/İndir butonlarını gizle', en: 'Hide action menu buttons' },
    { tab: 'player', key: 'hide_download_button', type: 'bool', tr: 'İndir (Download) butonunu gizle', en: 'Hide Download button' },
    { tab: 'player', key: 'hide_action_thanks', type: 'bool', tr: 'Video Altı: Süper Teşekkür / Teşekkürler gizle', en: 'Action Bar: Hide Thanks / Super Thanks' },
    { tab: 'player', key: 'hide_action_save', type: 'bool', tr: 'Video Altı: Kaydet butonunu/menüsünü gizle', en: 'Action Bar: Hide Save button/menu' },
    { tab: 'player', key: 'hide_action_report', type: 'bool', tr: 'Video Altı: Bildir menü öğesini gizle', en: 'Action Bar: Hide Report menu item' },
    { tab: 'player', key: 'hide_action_clip', type: 'bool', tr: 'Video Altı: Klip butonunu/menüsünü gizle', en: 'Action Bar: Hide Clip button/menu' },
    { tab: 'player', key: 'hide_action_ask', type: 'bool', tr: 'Video Altı: Yapay Zeka / Sor (✨) butonunu gizle', en: 'Action Bar: Hide Ask / AI (✨) button' },
    { tab: 'player', key: 'hide_player_menu_stable_volume', type: 'bool', tr: 'Dişli Menüsü: Sabit ses gizle', en: 'Gear Menu: Hide Stable volume' },
    { tab: 'player', key: 'hide_player_menu_volume_boost', type: 'bool', tr: 'Dişli Menüsü: Ses artırma gizle', en: 'Gear Menu: Hide Volume boost' },
    { tab: 'player', key: 'hide_player_menu_ambient', type: 'bool', tr: 'Dişli Menüsü: Sinematik ışıklandırma gizle', en: 'Gear Menu: Hide Ambient mode' },
    { tab: 'player', key: 'hide_player_menu_annotations', type: 'bool', tr: 'Dişli Menüsü: Ek açıklamalar gizle', en: 'Gear Menu: Hide Annotations' },
    { tab: 'player', key: 'hide_player_menu_audio_track', type: 'bool', tr: 'Dişli Menüsü: Ses parçası gizle', en: 'Gear Menu: Hide Audio track' },
    { tab: 'player', key: 'hide_player_menu_subtitles', type: 'bool', tr: 'Dişli Menüsü: Altyazılar gizle', en: 'Gear Menu: Hide Subtitles/CC' },
    { tab: 'player', key: 'hide_player_menu_sleep_timer', type: 'bool', tr: 'Dişli Menüsü: Uyku modu zamanlayıcı gizle', en: 'Gear Menu: Hide Sleep timer' },
    { tab: 'player', key: 'hide_player_menu_speed', type: 'bool', tr: 'Dişli Menüsü: Çalma hızı gizle', en: 'Gear Menu: Hide Playback speed' },
    { tab: 'player', key: 'hide_player_menu_quality', type: 'bool', tr: 'Dişli Menüsü: Kalite gizle', en: 'Gear Menu: Hide Quality' },
    { tab: 'player', key: 'hide_likes_count', type: 'bool', tr: 'Beğeni sayısını gizle', en: 'Hide likes count' },
    { tab: 'player', key: 'hide_subscriber_count', type: 'bool', tr: 'Abone sayısını gizle', en: 'Hide subscriber count' },
    { tab: 'player', key: 'hide_description', type: 'bool', tr: 'Video açıklamasını gizle', en: 'Hide description' },
    { tab: 'player', key: 'hide_embedded_more_videos', type: 'bool', tr: 'Duraklatma "Daha Fazla Video" gizle', en: 'Hide embedded "More Videos"' },
    { tab: 'player', key: 'hide_sidebar_suggestions', type: 'bool', tr: 'Yan menü önerilerini gizle', en: 'Hide sidebar suggestions', basic: true },
    { tab: 'player', key: 'reveal_sidebar_suggestions', type: 'bool', tr: 'Yan menü "Önerileri Göster" kutusu', en: 'Reveal box for sidebar' },
    { tab: 'player', key: 'center_watch_contents', type: 'bool', tr: 'Oynatıcıyı ortala (yan menüyü kaldır)', en: 'Center contents (remove sidebar)' },
    { tab: 'player', key: 'disable_sidebar_infinite_scroll', type: 'bool', tr: 'Yan menü sonsuz kaydırmayı kapat', en: 'Disable sidebar infinite scroll' },
    { tab: 'player', key: 'hide_extra_sidebar_tags', type: 'bool', tr: 'Yan menü ekstra etiketleri gizle', en: 'Hide extra sidebar tags' },
    { tab: 'player', key: 'hide_live_chat', type: 'bool', tr: 'Canlı yayın sohbetini gizle', en: 'Hide live-stream chat' },
    { tab: 'player', key: 'hide_all_comments', type: 'bool', tr: 'Tüm yorumları gizle', en: 'Hide all comments', basic: true },
    { tab: 'player', key: 'comments_sort_newest', type: 'bool', tr: 'Yorumları otomatik "En Yeni" sırala', en: 'Auto-sort comments by Newest first' },
    { tab: 'player', key: 'hide_non_timestamp_comments', type: 'bool', tr: 'Yalnızca zaman damgalı yorumları göster', en: 'Hide all but timestamped comments' },
    { tab: 'player', key: 'hide_comment_usernames', type: 'bool', tr: 'Yorum kullanıcı adlarını gizle', en: 'Hide comment usernames' },
    { tab: 'player', key: 'hide_comment_avatars', type: 'bool', tr: 'Yorum profil resimlerini gizle', en: 'Hide comment avatars' },
    { tab: 'player', key: 'hide_comment_replies', type: 'bool', tr: 'Yorum yanıtlarını gizle', en: 'Hide comment replies' },
    { tab: 'player', key: 'hide_comment_upvotes', type: 'bool', tr: 'Yorum beğeni sayılarını gizle', en: 'Hide comment upvotes' },

    // Search & Channel
    { tab: 'search', key: 'hide_search_suggestions', type: 'bool', tr: 'Arama çubuğu önerilerini gizle', en: 'Hide search bar suggestions' },
    { tab: 'search', key: 'hide_search_promoted', type: 'bool', tr: 'Sponsorlu / reklam sonuçları gizle', en: 'Hide promoted videos' },
    { tab: 'search', key: 'hide_search_shorts', type: 'bool', tr: 'Arama sonuçlarında Shorts gizle', en: 'Hide Shorts results' },
    { tab: 'search', key: 'hide_search_description', type: 'bool', tr: 'Sonuç açıklamalarını gizle', en: 'Hide result descriptions' },
    { tab: 'search', key: 'hide_search_extra_shelves', type: 'bool', tr: '"Sizin İçin / Trendler / Bunları da izledi" gizle', en: 'Hide extra search shelves' },
    { tab: 'search', key: 'disable_search_hover_slideshow', type: 'bool', tr: 'Hover kapak önizlemesini kapat', en: 'Disable thumbnail hover slideshow' },
    { tab: 'search', key: 'disable_search_infinite_scroll', type: 'bool', tr: 'Arama sonsuz kaydırmayı kapat', en: 'Disable search infinite scroll' },

    { tab: 'channel', key: 'disable_channel_autoplay', type: 'bool', tr: 'Kanal sayfası otomatik oynatmayı kapat', en: 'Disable channel autoplay' },
    { tab: 'channel', key: 'hide_channel_for_you', type: 'bool', tr: 'Kanal "Sizin İçin / For You" gizle', en: 'Hide "For You" on channel' },
    { tab: 'channel', key: 'reverse_channel_videos', type: 'bool', tr: 'Kanal videolarını tersten sırala', en: 'Reverse sort channel videos' },
    {
      tab: 'channel',
      key: 'channel_grid_columns',
      type: 'select',
      tr: 'Kanal sayfası grid sütun sayısı',
      en: 'Channel grid columns per row',
      options: [
        { value: 'default', tr: 'Varsayılan', en: 'Default' },
        { value: '3', tr: '3 Sütun', en: '3 Columns' },
        { value: '4', tr: '4 Sütun', en: '4 Columns' },
        { value: '5', tr: '5 Sütun', en: '5 Columns' },
        { value: '6', tr: '6 Sütun', en: '6 Columns' },
        { value: '7', tr: '7 Sütun', en: '7 Columns' },
        { value: '8', tr: '8 Sütun', en: '8 Columns' },
      ],
    },

    // Subscriptions
    { tab: 'subscriptions', key: 'hide_sub_shorts', type: 'bool', tr: 'Aboneliklerde Shorts gizle', en: 'Hide Shorts in Subscriptions' },
    { tab: 'subscriptions', key: 'hide_sub_most_relevant', type: 'bool', tr: '"En alakalı / Most relevant" gizle', en: 'Hide "Most relevant"' },
    { tab: 'subscriptions', key: 'hide_sub_live', type: 'bool', tr: 'Canlı yayınları gizle', en: 'Hide live streams' },
    { tab: 'subscriptions', key: 'hide_sub_upcoming', type: 'bool', tr: 'Yaklaşan yayınları gizle', en: 'Hide upcoming videos' },
    { tab: 'subscriptions', key: 'hide_sub_premiere', type: 'bool', tr: 'İlk gösterimleri gizle', en: 'Hide premieres' },
    { tab: 'subscriptions', key: 'hide_sub_vods', type: 'bool', tr: 'Yayın tekrarlarını (VOD) gizle', en: 'Hide VODs' },

    // Redirects
    { tab: 'redirects', key: 'redirect_shorts_to_watch', type: 'bool', tr: 'Shorts -> Normal Oynatıcı (/watch?v=)', en: 'Redirect Shorts to normal player', basic: true },
    {
      tab: 'redirects',
      key: 'redirect_homepage',
      type: 'select',
      basic: true,
      tr: 'YouTube Açılış Sayfası',
      en: 'YouTube Start Page',
      options: [
        { value: 'off', tr: 'Ana Sayfa (Varsayılan)', en: 'Home (Default)' },
        { value: 'subscriptions', tr: 'Abonelikler', en: 'Subscriptions' },
        { value: 'shorts', tr: 'Shorts', en: 'Shorts' },
        { value: 'library', tr: 'Kitaplık / Siz', en: 'Library / You' },
        { value: 'playlists', tr: 'Oynatma Listeleri', en: 'Playlists' },
        { value: 'history', tr: 'Geçmiş', en: 'History' },
        { value: 'watch_later', tr: 'Daha Sonra İzle', en: 'Watch Later' },
        { value: 'liked_videos', tr: 'Beğendiğim Videolar', en: 'Liked Videos' },
        { value: 'downloads', tr: 'İndirilenler', en: 'Downloads' },
      ],
    },

    // Focus & Other
    { tab: 'focusOther', key: 'hide_playlist_suggestions', type: 'bool', tr: 'Oynatma listesi önerilerini gizle', en: 'Hide playlist suggestions' },
    { tab: 'focusOther', key: 'hide_notification_bell', type: 'bool', tr: 'Bildirim zilini gizle', en: 'Hide notification bell' },
    { tab: 'focusOther', key: 'autofocus_search', type: 'bool', tr: 'Arama çubuğuna otomatik odaklan', en: 'Autofocus search bar' },
    { tab: 'focusOther', key: 'hide_context_boxes', type: 'bool', tr: 'Bilgi/bağlam kutularını kaldır', en: 'Remove context boxes' },
    { tab: 'focusOther', key: 'grayscale_mode', type: 'bool', tr: 'Gri tonlama (Grayscale) modu', en: 'Grayscale mode' },
    { tab: 'focusOther', key: 'theme_oled_black', type: 'bool', tr: 'OLED Saf Siyah Tema (#000000)', en: 'OLED Pure Black Theme (#000000)' },
    { tab: 'focusOther', key: 'watch_time_enabled', type: 'bool', tr: 'Günlük izleme süresi takibi', en: 'Daily watch time tracker' },
    { tab: 'focusOther', key: 'watch_tracking_enabled', type: 'bool', tr: 'Detaylı izleme analizi (event-driven)', en: 'Detailed watch analytics (event-driven)' },
    { tab: 'focusOther', key: 'watch_track_background', type: 'bool', tr: 'Arka planda çalarken de say (müzik/podcast)', en: 'Track playback in background tabs' },
    { tab: 'focusOther', key: 'watch_sleep_enabled', type: 'bool', tr: 'Gece Hırsızı (uyku saatleri) takibi', en: 'Night Thief (sleep hours) tracking' },
  ];

  function lang() {
    return state.language === 'en' ? 'en' : 'tr';
  }

  function showStatus(msg, isError = false) {
    elStatusMsg.textContent = msg;
    elStatusMsg.style.color = isError ? 'var(--danger)' : 'var(--success)';
    setTimeout(() => {
      if (elStatusMsg.textContent === msg) elStatusMsg.textContent = '';
    }, 2600);
  }

  function isItemActive(item) {
    const val = state[item.key];
    if (item.type === 'bool') return val === true;
    if (item.type === 'range') return Number(val) > (item.min || 100);
    if (item.type === 'select') {
      const def = (DeepYt.DEFAULT_SETTINGS || {})[item.key];
      return String(val) !== String(def);
    }
    return false;
  }

  function countActiveSettings() {
    return SETTINGS_SCHEMA.filter(isItemActive).length;
  }

  async function updateState(patch, markCustomProfile = true) {
    if (markCustomProfile && !('active_profile' in patch)) {
      patch.active_profile = 'custom';
    }
    Object.assign(state, patch);
    await storage.set(patch);
    renderChrome();
  }

  function renderChrome() {
    const l = lang();
    document.documentElement.setAttribute('data-theme', state.theme === 'light' ? 'light' : 'dark');
    elLangBtn.textContent = l.toUpperCase();
    elThemeBtn.textContent = state.theme === 'light' ? '☀' : '🌙';
    elPowerBtn.classList.toggle('is-on', state.global_enable === true);
    elSearch.placeholder = DeepYt.t('searchPlaceholder', l);
    elReloadBtn.textContent = '↻ ' + DeepYt.t('reloadTab', l);

    elProfile.value = state.active_profile || 'normal';
    const profileLabels = {
      normal: DeepYt.t('profileNormal', l),
      focus: DeepYt.t('profileFocus', l),
      custom: DeepYt.t('profileCustom', l),
    };
    elFooterProfile.textContent = profileLabels[state.active_profile] || profileLabels.normal;

    const d = new Date();
    const todayKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const statsDay = state.watch_stats_v1 && state.watch_stats_v1.days && state.watch_stats_v1.days[todayKey];
    const secs = statsDay ? Number(statsDay.totalSec) || 0 : Number(state.watch_time_today_seconds) || 0;
    const mins = Math.floor(secs / 60);
    elFooterWatch.textContent = `${DeepYt.t('watchTimeLabel', l)}: ${mins} ${l === 'tr' ? 'dk' : 'm'} ↗`;

    elFilterAll.textContent = DeepYt.t('filterAll', l);
    elFilterActive.textContent = `${DeepYt.t('filterActive', l)} (${countActiveSettings()})`;
    elFilterAll.classList.toggle('is-active', filterMode === 'all');
    elFilterActive.classList.toggle('is-active', filterMode === 'active');

    renderTabs();
  }

  function renderTabs() {
    const l = lang();
    elTabs.textContent = '';
    for (const tab of TABS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'dyt-tab-btn' + (activeTab === tab.id && !searchQuery ? ' is-active' : '');

      const lbl = document.createElement('span');
      lbl.textContent = tab[l];
      btn.appendChild(lbl);

      const count = SETTINGS_SCHEMA.filter((s) => s.tab === tab.id && isItemActive(s)).length;
      if (count > 0) {
        const c = document.createElement('span');
        c.className = 'dyt-tab-count';
        c.textContent = String(count);
        btn.appendChild(c);
      }

      btn.addEventListener('click', () => {
        searchQuery = '';
        elSearch.value = '';
        activeTab = tab.id;
        renderTabs();
        renderContent();
        elContent.scrollTop = 0;
        scheduleSaveUiState({
          _ui_last_tab: activeTab,
          _ui_last_filter: filterMode,
          _ui_last_scroll: 0,
        });
      });
      elTabs.appendChild(btn);
    }
  }

  function createSettingRow(item) {
    const l = lang();
    const row = document.createElement('div');
    row.className = 'dyt-row';

    const left = document.createElement('div');
    left.className = 'dyt-row-label';
    const title = document.createElement('span');
    title.className = 'dyt-row-title';
    title.textContent = item[l];
    left.appendChild(title);
    row.appendChild(left);

    if (item.type === 'bool') {
      const sw = document.createElement('label');
      sw.className = 'dyt-switch';
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = state[item.key] === true;
      input.addEventListener('change', () => updateState({ [item.key]: input.checked }));
      const slider = document.createElement('span');
      slider.className = 'dyt-slider';
      sw.appendChild(input);
      sw.appendChild(slider);
      row.appendChild(sw);
    } else if (item.type === 'select') {
      const sel = document.createElement('select');
      sel.className = 'dyt-select';
      for (const opt of item.options) {
        const o = document.createElement('option');
        o.value = opt.value;
        o.textContent = opt[l];
        sel.appendChild(o);
      }
      sel.value = String(state[item.key]);
      sel.addEventListener('change', () => {
        const val = item.isNumber ? Number(sel.value) : sel.value;
        updateState({ [item.key]: val });
      });
      row.appendChild(sel);
    } else if (item.type === 'range') {
      const wrap = document.createElement('div');
      wrap.className = 'dyt-flex-row';
      const range = document.createElement('input');
      range.type = 'range';
      range.min = item.min;
      range.max = item.max;
      range.step = item.step;
      range.value = String(state[item.key] || item.min);
      const valSpan = document.createElement('span');
      valSpan.className = 'dyt-muted';
      valSpan.textContent = range.value + (item.unit || '');
      range.addEventListener('input', () => {
        valSpan.textContent = range.value + (item.unit || '');
      });
      range.addEventListener('change', () => {
        updateState({ [item.key]: Number(range.value) });
      });
      wrap.appendChild(range);
      wrap.appendChild(valSpan);
      row.appendChild(wrap);
    }

    return row;
  }

  // =========================================================================
  // Özel Sekmeler: Klasörler, Filtreler, Odak & Diğer
  // =========================================================================
  function resizeImageToDataUrl(file, size = 64) {
    return new Promise((resolve, reject) => {
      if (!file || file.type === 'image/svg+xml') {
        reject(new Error('SVG format is not allowed'));
        return;
      }
      if (file.type && !/^image\/(png|jpeg|webp)$/i.test(file.type)) {
        reject(new Error('Unsupported image format'));
        return;
      }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('File read error'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('Invalid image'));
        img.onload = () => {
          const canvas = document.createElement('canvas');
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            reject(new Error('Canvas unavailable'));
            return;
          }
          const scale = Math.max(size / img.width, size / img.height);
          const w = img.width * scale;
          const h = img.height * scale;
          const dx = (size - w) / 2;
          const dy = (size - h) / 2;
          ctx.drawImage(img, dx, dy, w, h);
          let dataUrl = canvas.toDataURL('image/webp', 0.85);
          if (!dataUrl.startsWith('data:image/webp')) {
            dataUrl = canvas.toDataURL('image/png');
          }
          const maxLen = storage.MAX_CUSTOM_ICON_LEN || 32768;
          if (dataUrl.length > maxLen && dataUrl.startsWith('data:image/webp')) {
            dataUrl = canvas.toDataURL('image/webp', 0.6);
          }
          const safe = storage.sanitizeCustomIcon ? storage.sanitizeCustomIcon(dataUrl) : dataUrl;
          if (!safe) {
            reject(new Error('Image exceeds 32 KB limit or invalid format'));
            return;
          }
          resolve(safe);
        };
        img.src = String(reader.result || '');
      };
      reader.readAsDataURL(file);
    });
  }

  function renderFoldersTab() {
    const l = lang();
    const folders = Array.isArray(state.folders) ? state.folders.slice() : [];

    // Klasör Genel Ayarları
    const cfgCard = document.createElement('div');
    cfgCard.className = 'dyt-card';
    cfgCard.appendChild(
      createSettingRow({
        key: 'folders_enabled',
        type: 'bool',
        tr: 'Abonelik Klasörleme Sistemini Etkinleştir',
        en: 'Enable Subscription Folders',
      })
    );
    cfgCard.appendChild(
      createSettingRow({
        key: 'folders_sidebar_position',
        type: 'select',
        tr: 'Sol Menüdeki Konum',
        en: 'Left Sidebar Position',
        options: [
          { value: 'above', tr: 'Aboneliklerin Üstünde', en: 'Above Subscriptions' },
          { value: 'replace', tr: 'Aboneliklerin Yerine', en: 'Replace Subscriptions' },
          { value: 'hidden', tr: 'Gizli', en: 'Hidden' },
        ],
      })
    );
    cfgCard.appendChild(
      createSettingRow({
        key: 'sidebar_folders_position',
        type: 'select',
        tr: 'Klasörlerim Sıralaması',
        en: 'Sidebar Folders Order',
        options: [
          { value: 'top', tr: 'En Üstte', en: 'Top' },
          { value: 'above_subscriptions', tr: 'Aboneliklerin Üstünde (Siz Bölümünün Altında)', en: 'Above Subscriptions (Below You)' },
          { value: 'bottom', tr: 'En Altta', en: 'Bottom' },
        ],
      })
    );
    cfgCard.appendChild(
      createSettingRow({
        key: 'folders_card_icon_position',
        type: 'select',
        tr: 'Kart İkon Konumu',
        en: 'Card Icon Position',
        options: [
          { value: 'meta', tr: 'Kart Altı / Kanal Yanı (Sıfır Çakışma)', en: 'Below Card / Next to Channel (Zero Overlap)' },
          { value: 'top-right', tr: 'Sağ Üst (Kapak)', en: 'Top Right (Overlay)' },
          { value: 'top-left', tr: 'Sol Üst (Kapak)', en: 'Top Left (Overlay)' },
          { value: 'bottom-left', tr: 'Sol Alt (Kapak)', en: 'Bottom Left (Overlay)' },
          { value: 'bottom-right', tr: 'Sağ Alt (Kapak)', en: 'Bottom Right (Overlay)' },
        ],
      })
    );
    cfgCard.appendChild(
      createSettingRow({
        key: 'folders_hide_assigned_in_main_sidebar',
        type: 'bool',
        tr: 'Klasörlenmiş kanalları ana abonelik listesinden gizle',
        en: 'Hide foldered channels from main subscriptions sidebar',
      })
    );
    cfgCard.appendChild(
      createSettingRow({
        key: 'folders_default_sub_folder',
        type: 'select',
        tr: 'Varsayılan açılış klasörü',
        en: 'Default Subscriptions folder',
        options: [
          { value: '__all__', tr: 'Tümü', en: 'All' },
          { value: '__uncategorized__', tr: 'Klasörsüzler', en: 'Uncategorized' },
          ...folders.map((f) => ({ value: f.id, tr: `${f.icon} ${f.name}`, en: `${f.icon} ${f.name}` })),
        ],
      })
    );
    elContent.appendChild(cfgCard);

    // Yeni Klasör Oluşturma (Taslak korumalı + Sekmede aç + Ctrl+V yapıştırma)
    const createCard = document.createElement('div');
    createCard.className = 'dyt-card';
    const nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.className = 'dyt-input';
    nameInput.placeholder = l === 'tr' ? 'Yeni klasör adı...' : 'New folder name...';

    let chosenIcon = (folderDraft && folderDraft.icon) || '📁';
    let chosenCustomIcon =
      folderDraft && storage.sanitizeCustomIcon
        ? storage.sanitizeCustomIcon(folderDraft.customIcon || '')
        : '';
    let iconManuallyChosen = Boolean(
      (folderDraft && folderDraft.iconManuallyChosen) || chosenCustomIcon
    );
    let chosenColor =
      (folderDraft && folderDraft.color) || (DeepYt.FOLDER_COLORS || ['#e11d48'])[0];
    if (folderDraft && typeof folderDraft.name === 'string') {
      nameInput.value = folderDraft.name;
    }

    function saveDraft() {
      const nextDraft = {
        name: nameInput.value,
        icon: chosenIcon,
        color: chosenColor,
        customIcon: chosenCustomIcon,
        iconManuallyChosen,
      };
      folderDraft = nextDraft;
      try {
        extApi.storage.local.set({ _draft_folder: nextDraft });
      } catch {
        // yoksay
      }
    }

    function clearDraft() {
      folderDraft = null;
      iconManuallyChosen = false;
      try {
        extApi.storage.local.remove('_draft_folder');
      } catch {
        // yoksay
      }
    }

    const iconButtons = new Map();
    function highlightSelectedIcon(ic) {
      for (const [key, btn] of iconButtons.entries()) {
        btn.style.borderColor = key === ic ? 'var(--accent)' : 'var(--border)';
      }
    }

    nameInput.addEventListener('input', () => {
      const val = nameInput.value;
      if (!val.trim() && !chosenCustomIcon) {
        iconManuallyChosen = false;
        chosenIcon = '📁';
        highlightSelectedIcon(chosenIcon);
      } else if (!iconManuallyChosen && !chosenCustomIcon && typeof DeepYt.suggestFolderIcon === 'function') {
        const suggested = DeepYt.suggestFolderIcon(val);
        if (suggested && suggested !== chosenIcon) {
          chosenIcon = suggested;
          highlightSelectedIcon(chosenIcon);
        }
      }
      saveDraft();
    });

    const iconRow = document.createElement('div');
    iconRow.className = 'dyt-flex-row';
    iconRow.style.cssText = 'max-height:112px;overflow-y:auto;padding:2px;';
    for (const ic of DeepYt.FOLDER_ICONS || ['📁', '🔥']) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'dyt-icon-btn';
      b.textContent = ic;
      iconButtons.set(ic, b);
      if (ic === chosenIcon) b.style.borderColor = 'var(--accent)';
      b.addEventListener('click', () => {
        chosenIcon = ic;
        iconManuallyChosen = true;
        highlightSelectedIcon(ic);
        saveDraft();
      });
      iconRow.appendChild(b);
    }

    // Özel Resim Yükleme (64x64 Data URL)
    const customRow = document.createElement('div');
    customRow.className = 'dyt-flex-row';
    const customInput = document.createElement('input');
    customInput.type = 'file';
    customInput.accept = 'image/png,image/jpeg,image/webp';
    customInput.hidden = true;

    const customPreview = document.createElement('img');
    customPreview.style.cssText = 'width:22px;height:22px;border-radius:4px;object-fit:cover;display:none;';

    const uploadBtn = document.createElement('button');
    uploadBtn.type = 'button';
    uploadBtn.className = 'dyt-btn-secondary';
    uploadBtn.textContent = isStandalone
      ? l === 'tr'
        ? '🖼 Kendi Resmini Yükle'
        : '🖼 Upload Custom Image'
      : l === 'tr'
        ? '🖼 Resim Yükle (Sekmede Aç ↗)'
        : '🖼 Upload Image (Open Tab ↗)';
    uploadBtn.addEventListener('click', () => {
      if (!isStandalone) {
        saveDraft();
        openStandaloneTab('folders');
        return;
      }
      customInput.click();
    });

    const clearImgBtn = document.createElement('button');
    clearImgBtn.type = 'button';
    clearImgBtn.className = 'dyt-icon-btn';
    clearImgBtn.textContent = '✕';
    clearImgBtn.style.display = 'none';
    clearImgBtn.addEventListener('click', () => {
      chosenCustomIcon = '';
      customPreview.style.display = 'none';
      clearImgBtn.style.display = 'none';
      saveDraft();
    });

    if (chosenCustomIcon) {
      customPreview.src = chosenCustomIcon;
      customPreview.style.display = 'inline-block';
      clearImgBtn.style.display = 'inline-flex';
    }

    customInput.addEventListener('change', async () => {
      const file = customInput.files && customInput.files[0];
      if (!file) return;
      try {
        chosenCustomIcon = await resizeImageToDataUrl(file, 64);
        iconManuallyChosen = true;
        customPreview.src = chosenCustomIcon;
        customPreview.style.display = 'inline-block';
        clearImgBtn.style.display = 'inline-flex';
        saveDraft();
      } catch {
        showStatus(l === 'tr' ? 'Resim okunamadı' : 'Failed to load image', true);
      } finally {
        customInput.value = '';
      }
    });

    const pasteHint = document.createElement('span');
    pasteHint.className = 'dyt-muted';
    pasteHint.style.fontSize = '11px';
    pasteHint.textContent = l === 'tr' ? 'veya Ctrl+V yapıştır' : 'or Ctrl+V paste';

    customRow.appendChild(uploadBtn);
    customRow.appendChild(customPreview);
    customRow.appendChild(clearImgBtn);
    customRow.appendChild(pasteHint);
    customRow.appendChild(customInput);

    createCard.addEventListener('paste', async (e) => {
      const items = e.clipboardData && e.clipboardData.items ? Array.from(e.clipboardData.items) : [];
      const imgItem = items.find(
        (it) => it.type && it.type.startsWith('image/') && it.type !== 'image/svg+xml'
      );
      if (!imgItem) return;
      const file = imgItem.getAsFile();
      if (!file) return;
      e.preventDefault();
      try {
        chosenCustomIcon = await resizeImageToDataUrl(file, 64);
        iconManuallyChosen = true;
        customPreview.src = chosenCustomIcon;
        customPreview.style.display = 'inline-block';
        clearImgBtn.style.display = 'inline-flex';
        saveDraft();
        showStatus(l === 'tr' ? 'Görsel panodan yapıştırıldı' : 'Image pasted from clipboard');
      } catch {
        showStatus(l === 'tr' ? 'Pano görseli geçersiz veya >32KB' : 'Invalid or >32KB image', true);
      }
    });

    const colorRow = document.createElement('div');
    colorRow.className = 'dyt-palette';
    for (const col of DeepYt.FOLDER_COLORS || ['#e11d48']) {
      const sw = document.createElement('button');
      sw.type = 'button';
      sw.className = 'dyt-swatch' + (col === chosenColor ? ' is-selected' : '');
      sw.style.background = col;
      sw.addEventListener('click', () => {
        chosenColor = col;
        Array.from(colorRow.children).forEach((c) => c.classList.remove('is-selected'));
        sw.classList.add('is-selected');
        saveDraft();
      });
      colorRow.appendChild(sw);
    }

    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'dyt-btn-primary';
    addBtn.textContent = '+ ' + DeepYt.t('folderAdd', l);
    addBtn.addEventListener('click', async () => {
      const name = nameInput.value.trim();
      if (!name) return;
      const currentFolders = Array.isArray(state.folders) ? state.folders : [];
      const exists = currentFolders.some(
        (f) => f.name.toLocaleLowerCase('tr-TR') === name.toLocaleLowerCase('tr-TR')
      );
      if (exists) {
        showStatus(l === 'tr' ? 'Bu isimde klasör zaten var' : 'Folder already exists', true);
        return;
      }
      const next = JSON.parse(JSON.stringify(currentFolders));
      next.push(
        DeepYt.createFolderTemplate({
          name,
          icon: chosenIcon,
          customIcon: chosenCustomIcon,
          color: chosenColor,
          order: next.length,
        })
      );
      clearDraft();
      await updateState({ folders: next }, false);
      renderContent();
    });

    createCard.appendChild(nameInput);
    createCard.appendChild(iconRow);
    createCard.appendChild(customRow);
    createCard.appendChild(colorRow);
    createCard.appendChild(addBtn);
    elContent.appendChild(createCard);

    function getFreshFolders() {
      return Array.isArray(state.folders) ? JSON.parse(JSON.stringify(state.folders)) : [];
    }

    function saveEditDraft(draft) {
      editFolderDraft = draft;
      try {
        extApi.storage.local.set({ _draft_edit_folder: draft });
      } catch {
        // yoksay
      }
    }

    function clearEditDraft() {
      editFolderDraft = null;
      try {
        extApi.storage.local.remove('_draft_edit_folder');
      } catch {
        // yoksay
      }
    }

    // Mevcut Klasörler
    folders.sort((a, b) => (a.order || 0) - (b.order || 0));
    folders.forEach((fld, idx) => {
      const card = document.createElement('div');
      card.className = 'dyt-card';
      card.style.borderLeft = `4px solid ${fld.color || '#e11d48'}`;

      const top = document.createElement('div');
      top.className = 'dyt-flex-row';
      top.style.justifyContent = 'space-between';

      const titleWrap = document.createElement('div');
      titleWrap.className = 'dyt-flex-row';

      // Tıklanabilir klasör ikonu (düzenleme panelini açar/kapatır)
      const iconTrigger = document.createElement('button');
      iconTrigger.type = 'button';
      iconTrigger.className = 'dyt-folder-icon-trigger';
      iconTrigger.title = l === 'tr' ? 'İkon, renk ve resmi düzenle' : 'Edit icon, color & image';
      if (fld.customIcon) {
        const img = document.createElement('img');
        img.src = fld.customIcon;
        img.alt = '';
        iconTrigger.appendChild(img);
      } else {
        iconTrigger.textContent = fld.icon || '📁';
      }

      const toggleEditPanel = () => {
        if (editingFolderId === fld.id) {
          editingFolderId = null;
          clearEditDraft();
        } else {
          editingFolderId = fld.id;
          if (!editFolderDraft || editFolderDraft.folderId !== fld.id) {
            clearEditDraft();
          }
        }
        renderContent();
      };
      iconTrigger.addEventListener('click', toggleEditPanel);
      titleWrap.appendChild(iconTrigger);

      const title = document.createElement('strong');
      title.textContent = `${fld.name} (${(fld.channels || []).length})`;
      titleWrap.appendChild(title);

      const actions = document.createElement('div');
      actions.className = 'dyt-flex-row';

      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'dyt-icon-btn';
      editBtn.textContent = '✏️';
      editBtn.title = l === 'tr' ? 'Klasörü düzenle (ikon / renk / resim)' : 'Edit folder (icon / color / image)';
      if (editingFolderId === fld.id) {
        editBtn.style.borderColor = 'var(--accent)';
      }
      editBtn.addEventListener('click', toggleEditPanel);

      const pinBtn = document.createElement('button');
      pinBtn.type = 'button';
      pinBtn.className = 'dyt-icon-btn';
      pinBtn.textContent = fld.pinned ? '📌' : '📍';
      pinBtn.title = 'Pin';
      pinBtn.addEventListener('click', async () => {
        const current = getFreshFolders();
        const target = current.find((f) => f.id === fld.id);
        if (!target) return;
        const next = storage.updateFolderById(current, fld.id, { pinned: !target.pinned });
        await updateState({ folders: next }, false);
        renderContent();
      });

      const upBtn = document.createElement('button');
      upBtn.type = 'button';
      upBtn.className = 'dyt-icon-btn';
      upBtn.textContent = '↑';
      upBtn.disabled = idx === 0;
      upBtn.addEventListener('click', async () => {
        const next = getFreshFolders().sort((a, b) => (a.order || 0) - (b.order || 0));
        const curIdx = next.findIndex((f) => f.id === fld.id);
        if (curIdx <= 0) return;
        const tmp = next[curIdx - 1];
        next[curIdx - 1] = next[curIdx];
        next[curIdx] = tmp;
        next.forEach((f, i) => (f.order = i));
        await updateState({ folders: next }, false);
        renderContent();
      });

      const downBtn = document.createElement('button');
      downBtn.type = 'button';
      downBtn.className = 'dyt-icon-btn';
      downBtn.textContent = '↓';
      downBtn.disabled = idx === folders.length - 1;
      downBtn.addEventListener('click', async () => {
        const next = getFreshFolders().sort((a, b) => (a.order || 0) - (b.order || 0));
        const curIdx = next.findIndex((f) => f.id === fld.id);
        if (curIdx < 0 || curIdx >= next.length - 1) return;
        const tmp = next[curIdx + 1];
        next[curIdx + 1] = next[curIdx];
        next[curIdx] = tmp;
        next.forEach((f, i) => (f.order = i));
        await updateState({ folders: next }, false);
        renderContent();
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'dyt-icon-btn';
      delBtn.textContent = '🗑';
      delBtn.addEventListener('click', async () => {
        const next = getFreshFolders().filter((f) => f.id !== fld.id);
        if (editingFolderId === fld.id) {
          editingFolderId = null;
          clearEditDraft();
        }
        await updateState({ folders: next }, false);
        renderContent();
      });

      actions.appendChild(editBtn);
      actions.appendChild(pinBtn);
      actions.appendChild(upBtn);
      actions.appendChild(downBtn);
      actions.appendChild(delBtn);

      top.appendChild(titleWrap);
      top.appendChild(actions);
      card.appendChild(top);

      // Kompakt Kart İçi Düzenleme Paneli (İsim, 62+ İkon, Renk, Özel Resim + Ctrl+V)
      if (editingFolderId === fld.id) {
        const draftMatch =
          editFolderDraft && editFolderDraft.folderId === fld.id ? editFolderDraft : null;
        let editName = draftMatch && typeof draftMatch.name === 'string' ? draftMatch.name : fld.name;
        let editIcon = (draftMatch && draftMatch.icon) || fld.icon || '📁';
        let editColor = (draftMatch && draftMatch.color) || fld.color || '#e11d48';
        let editCustomIcon =
          draftMatch && 'customIcon' in draftMatch
            ? storage.sanitizeCustomIcon
              ? storage.sanitizeCustomIcon(draftMatch.customIcon || '')
              : draftMatch.customIcon || ''
            : fld.customIcon || '';

        const editPanel = document.createElement('div');
        editPanel.className = 'dyt-folder-edit-panel';

        const editNameInput = document.createElement('input');
        editNameInput.type = 'text';
        editNameInput.className = 'dyt-input';
        editNameInput.value = editName;
        editNameInput.placeholder = l === 'tr' ? 'Klasör adı...' : 'Folder name...';
        editNameInput.addEventListener('input', () => {
          editName = editNameInput.value;
        });

        const editIconRow = document.createElement('div');
        editIconRow.className = 'dyt-flex-row';
        editIconRow.style.cssText = 'max-height:96px;overflow-y:auto;padding:2px;';
        for (const ic of DeepYt.FOLDER_ICONS || ['📁', '🔥']) {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'dyt-icon-btn';
          b.textContent = ic;
          if (!editCustomIcon && ic === editIcon) b.style.borderColor = 'var(--accent)';
          b.addEventListener('click', () => {
            editIcon = ic;
            editCustomIcon = '';
            editCustomPreview.style.display = 'none';
            editClearImgBtn.style.display = 'none';
            Array.from(editIconRow.children).forEach((c) => (c.style.borderColor = 'var(--border)'));
            b.style.borderColor = 'var(--accent)';
          });
          editIconRow.appendChild(b);
        }

        const editColorRow = document.createElement('div');
        editColorRow.className = 'dyt-palette';
        for (const col of DeepYt.FOLDER_COLORS || ['#e11d48']) {
          const sw = document.createElement('button');
          sw.type = 'button';
          sw.className = 'dyt-swatch' + (col === editColor ? ' is-selected' : '');
          sw.style.background = col;
          sw.addEventListener('click', () => {
            editColor = col;
            Array.from(editColorRow.children).forEach((c) => c.classList.remove('is-selected'));
            sw.classList.add('is-selected');
          });
          editColorRow.appendChild(sw);
        }

        const editImgRow = document.createElement('div');
        editImgRow.className = 'dyt-flex-row';
        const editImgInp = document.createElement('input');
        editImgInp.type = 'file';
        editImgInp.accept = 'image/png,image/jpeg,image/webp';
        editImgInp.hidden = true;

        const editCustomPreview = document.createElement('img');
        editCustomPreview.style.cssText =
          'width:22px;height:22px;border-radius:4px;object-fit:cover;display:none;';

        const editUploadBtn = document.createElement('button');
        editUploadBtn.type = 'button';
        editUploadBtn.className = 'dyt-btn-secondary';
        editUploadBtn.textContent = isStandalone
          ? l === 'tr'
            ? '🖼 Özel Resim Yükle'
            : '🖼 Upload Custom Image'
          : l === 'tr'
            ? '🖼 Resim Yükle (Sekmede Aç ↗)'
            : '🖼 Upload Image (Open Tab ↗)';
        editUploadBtn.addEventListener('click', () => {
          if (!isStandalone) {
            saveEditDraft({
              folderId: fld.id,
              name: editName,
              icon: editIcon,
              color: editColor,
              customIcon: editCustomIcon,
            });
            openStandaloneTab('folders');
            return;
          }
          editImgInp.click();
        });

        const editClearImgBtn = document.createElement('button');
        editClearImgBtn.type = 'button';
        editClearImgBtn.className = 'dyt-btn-secondary';
        editClearImgBtn.textContent = l === 'tr' ? '↺ Emojiye Dön' : '↺ Use Emoji';
        editClearImgBtn.style.display = 'none';
        editClearImgBtn.addEventListener('click', () => {
          editCustomIcon = '';
          editCustomPreview.style.display = 'none';
          editClearImgBtn.style.display = 'none';
        });

        if (editCustomIcon) {
          editCustomPreview.src = editCustomIcon;
          editCustomPreview.style.display = 'inline-block';
          editClearImgBtn.style.display = 'inline-flex';
        }

        editImgInp.addEventListener('change', async () => {
          const file = editImgInp.files && editImgInp.files[0];
          if (!file) return;
          try {
            editCustomIcon = await resizeImageToDataUrl(file, 64);
            editCustomPreview.src = editCustomIcon;
            editCustomPreview.style.display = 'inline-block';
            editClearImgBtn.style.display = 'inline-flex';
          } catch {
            showStatus(l === 'tr' ? 'Resim okunamadı veya >32KB' : 'Failed to load image', true);
          } finally {
            editImgInp.value = '';
          }
        });

        const editPasteHint = document.createElement('span');
        editPasteHint.className = 'dyt-muted';
        editPasteHint.style.fontSize = '11px';
        editPasteHint.textContent = l === 'tr' ? 'veya Ctrl+V yapıştır' : 'or Ctrl+V paste';

        editPanel.addEventListener('paste', async (e) => {
          const items =
            e.clipboardData && e.clipboardData.items ? Array.from(e.clipboardData.items) : [];
          const imgItem = items.find(
            (it) => it.type && it.type.startsWith('image/') && it.type !== 'image/svg+xml'
          );
          if (!imgItem) return;
          const file = imgItem.getAsFile();
          if (!file) return;
          e.preventDefault();
          try {
            editCustomIcon = await resizeImageToDataUrl(file, 64);
            editCustomPreview.src = editCustomIcon;
            editCustomPreview.style.display = 'inline-block';
            editClearImgBtn.style.display = 'inline-flex';
            showStatus(l === 'tr' ? 'Görsel panodan yapıştırıldı' : 'Image pasted from clipboard');
          } catch {
            showStatus(l === 'tr' ? 'Pano görseli geçersiz veya >32KB' : 'Invalid or >32KB image', true);
          }
        });

        editImgRow.appendChild(editUploadBtn);
        editImgRow.appendChild(editCustomPreview);
        editImgRow.appendChild(editClearImgBtn);
        editImgRow.appendChild(editPasteHint);
        editImgRow.appendChild(editImgInp);

        const editActionsRow = document.createElement('div');
        editActionsRow.className = 'dyt-flex-row';
        editActionsRow.style.justifyContent = 'flex-end';

        const editCancelBtn = document.createElement('button');
        editCancelBtn.type = 'button';
        editCancelBtn.className = 'dyt-btn-secondary';
        editCancelBtn.textContent = DeepYt.t('folderCancel', l);
        editCancelBtn.addEventListener('click', () => {
          editingFolderId = null;
          clearEditDraft();
          renderContent();
        });

        const editSaveBtn = document.createElement('button');
        editSaveBtn.type = 'button';
        editSaveBtn.className = 'dyt-btn-primary';
        editSaveBtn.textContent = DeepYt.t('folderSave', l);
        editSaveBtn.addEventListener('click', async () => {
          const cleanName = editName.trim();
          if (!cleanName) {
            showStatus(l === 'tr' ? 'Klasör adı boş olamaz' : 'Folder name cannot be empty', true);
            return;
          }
          const current = getFreshFolders();
          const duplicate = current.some(
            (f) =>
              f.id !== fld.id &&
              f.name.toLocaleLowerCase('tr-TR') === cleanName.toLocaleLowerCase('tr-TR')
          );
          if (duplicate) {
            showStatus(l === 'tr' ? 'Bu isimde klasör zaten var' : 'Folder already exists', true);
            return;
          }
          const next = storage.updateFolderById(current, fld.id, {
            name: cleanName,
            icon: editIcon,
            color: editColor,
            customIcon: editCustomIcon,
          });
          editingFolderId = null;
          clearEditDraft();
          await updateState({ folders: next }, false);
          renderContent();
          showStatus(l === 'tr' ? 'Klasör güncellendi' : 'Folder updated');
        });

        editActionsRow.appendChild(editCancelBtn);
        editActionsRow.appendChild(editSaveBtn);

        editPanel.appendChild(editNameInput);
        editPanel.appendChild(editIconRow);
        editPanel.appendChild(editColorRow);
        editPanel.appendChild(editImgRow);
        editPanel.appendChild(editActionsRow);
        card.appendChild(editPanel);
      }

      // Klasöre özel Shorts gizle
      const shortsRow = document.createElement('label');
      shortsRow.className = 'dyt-flex-row';
      const shortsCb = document.createElement('input');
      shortsCb.type = 'checkbox';
      shortsCb.checked = Boolean(fld.hideShorts);
      shortsCb.addEventListener('change', async () => {
        const next = storage.updateFolderById(getFreshFolders(), fld.id, {
          hideShorts: shortsCb.checked,
        });
        await updateState({ folders: next }, false);
      });
      const shortsLbl = document.createElement('span');
      shortsLbl.className = 'dyt-muted';
      shortsLbl.textContent = l === 'tr' ? 'Bu klasörde Shorts gizle' : 'Hide Shorts in this folder';
      shortsRow.appendChild(shortsCb);
      shortsRow.appendChild(shortsLbl);
      card.appendChild(shortsRow);

      // Kanallar
      if (Array.isArray(fld.channels) && fld.channels.length > 0) {
        const chWrap = document.createElement('div');
        chWrap.className = 'dyt-chip-list';
        fld.channels.forEach((ch, cIdx) => {
          const tag = document.createElement('span');
          tag.className = 'dyt-tag';
          const lbl = document.createElement('span');
          lbl.textContent = ch.name || ch.handle || ch.channelId;
          const rm = document.createElement('button');
          rm.type = 'button';
          rm.textContent = '✕';
          rm.addEventListener('click', async () => {
            const next = storage.removeChannelFromFolder(getFreshFolders(), fld.id, cIdx);
            await updateState({ folders: next }, false);
            renderContent();
          });
          tag.appendChild(lbl);
          tag.appendChild(rm);
          chWrap.appendChild(tag);
        });
        card.appendChild(chWrap);
      }

      elContent.appendChild(card);
    });
  }

  function renderFiltersTab() {
    const l = lang();

    // Kelime / Regex Filtresi
    const kwCard = document.createElement('div');
    kwCard.className = 'dyt-card';
    kwCard.appendChild(
      createSettingRow({
        key: 'enable_keyword_filter',
        type: 'bool',
        tr: 'Başlık Kelime / Regex Engelleyici',
        en: 'Blocked Keywords / Regex Filter',
      })
    );
    const kwArea = document.createElement('textarea');
    kwArea.className = 'dyt-textarea';
    kwArea.placeholder =
      l === 'tr'
        ? 'Her satıra bir kelime veya /regex/i yazın...'
        : 'One keyword or /regex/i per line...';
    kwArea.value = (state.blocked_keywords || []).join('\n');
    const kwSave = document.createElement('button');
    kwSave.type = 'button';
    kwSave.className = 'dyt-btn-primary';
    kwSave.textContent = DeepYt.t('folderSave', l);
    kwSave.addEventListener('click', async () => {
      const list = kwArea.value
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
      await updateState({ blocked_keywords: list });
      showStatus(l === 'tr' ? 'Kelimeler kaydedildi' : 'Keywords saved');
    });
    kwCard.appendChild(kwArea);
    kwCard.appendChild(kwSave);
    elContent.appendChild(kwCard);

    // Kanal Engelleyici
    const chCard = document.createElement('div');
    chCard.className = 'dyt-card';
    chCard.appendChild(
      createSettingRow({
        key: 'enable_channel_blocker',
        type: 'bool',
        tr: 'Kanal Engelleyiciyi Etkinleştir',
        en: 'Enable Channel Blocker',
      })
    );
    chCard.appendChild(
      createSettingRow({
        key: 'show_channel_block_button',
        type: 'bool',
        tr: 'Video kartlarında hover "Engelle" butonu',
        en: 'Show hover "Block" button on cards',
      })
    );

    const addRow = document.createElement('div');
    addRow.className = 'dyt-flex-row';
    const chInput = document.createElement('input');
    chInput.type = 'text';
    chInput.className = 'dyt-input';
    chInput.style.flex = '1';
    chInput.placeholder = '@kanaladi';
    const chBtn = document.createElement('button');
    chBtn.type = 'button';
    chBtn.className = 'dyt-btn-primary';
    chBtn.textContent = '+';
    chBtn.addEventListener('click', async () => {
      const val = chInput.value.trim();
      if (!val) return;
      const list = (state.blocked_channels || []).slice();
      if (!list.includes(val)) list.push(val);
      await updateState({ blocked_channels: list });
      renderContent();
    });
    addRow.appendChild(chInput);
    addRow.appendChild(chBtn);
    chCard.appendChild(addRow);

    const chList = document.createElement('div');
    chList.className = 'dyt-chip-list';
    (state.blocked_channels || []).forEach((ch, idx) => {
      const tag = document.createElement('span');
      tag.className = 'dyt-tag';
      const lbl = document.createElement('span');
      lbl.textContent = ch;
      const rm = document.createElement('button');
      rm.type = 'button';
      rm.textContent = '✕';
      rm.addEventListener('click', async () => {
        const list = (state.blocked_channels || []).slice();
        list.splice(idx, 1);
        await updateState({ blocked_channels: list });
        renderContent();
      });
      tag.appendChild(lbl);
      tag.appendChild(rm);
      chList.appendChild(tag);
    });
    chCard.appendChild(chList);
    elContent.appendChild(chCard);

    // Clickbait & İzlenenler
    const miscCard = document.createElement('div');
    miscCard.className = 'dyt-card';
    miscCard.appendChild(
      createSettingRow({
        key: 'clickbait_fix_caps',
        type: 'select',
        tr: 'Büyük Harf Başlık Düzeltici',
        en: 'Capitalization Cleaner',
        options: [
          { value: 'off', tr: 'Kapalı (Dokunma)', en: 'Off' },
          { value: 'smart', tr: 'Sadece Tamamen/Ağırlıklı Büyük Olanlar', en: 'Smart (All/Mostly Caps Only)' },
          { value: 'all', tr: 'Tümü (İlk Harf Hariç Küçük)', en: 'All (Sentence Case)' },
        ],
      })
    );
    miscCard.appendChild(
      createSettingRow({
        key: 'clickbait_replace_thumbnails',
        type: 'bool',
        tr: 'Kapakları gerçek video karesiyle değiştir',
        en: 'Replace thumbnails with real video frames',
      })
    );
    miscCard.appendChild(
      createSettingRow({
        key: 'hide_members_only',
        type: 'bool',
        tr: 'Üyelere özel videoları gizle',
        en: 'Hide Members-Only videos',
      })
    );
    miscCard.appendChild(
      createSettingRow({
        key: 'watched_filter_mode',
        type: 'select',
        tr: 'İzlenen videolar (%80+)',
        en: 'Watched videos (80%+)',
        options: [
          { value: 'off', tr: 'Kapalı', en: 'Off' },
          { value: 'dim', tr: 'Soluklaştır', en: 'Dim' },
          { value: 'hide', tr: 'Gizle', en: 'Hide' },
        ],
      })
    );
    elContent.appendChild(miscCard);
  }

  function renderStatsMiniCard() {
    const l = lang();
    const card = document.createElement('div');
    card.className = 'dyt-card dyt-stats-mini-card';

    const top = document.createElement('div');
    top.className = 'dyt-flex-row';
    top.style.justifyContent = 'space-between';

    const daysMap = (state.watch_stats_v1 && state.watch_stats_v1.days) || {};
    const last7 = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setHours(0, 0, 0, 0);
      d.setDate(d.getDate() - i);
      const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      last7.push(daysMap[k] ? Number(daysMap[k].totalSec) || 0 : 0);
    }
    const todaySec = last7[6] || Number(state.watch_time_today_seconds) || 0;
    const todayMins = Math.floor(todaySec / 60);

    const left = document.createElement('div');
    const title = document.createElement('div');
    title.className = 'dyt-stats-mini-title';
    title.textContent = l === 'tr' ? `Bugün: ${todayMins} dk` : `Today: ${todayMins} min`;
    const sub = document.createElement('div');
    sub.className = 'dyt-muted';
    sub.textContent = l === 'tr' ? 'Son 7 gün özeti' : 'Last 7 days';
    left.appendChild(title);
    left.appendChild(sub);

    const openBtn = document.createElement('button');
    openBtn.type = 'button';
    openBtn.className = 'dyt-btn-primary';
    openBtn.textContent = l === 'tr' ? 'İstatistik Panelini Aç ↗' : 'Open Analytics ↗';
    openBtn.addEventListener('click', openStatsPage);

    top.appendChild(left);
    top.appendChild(openBtn);
    card.appendChild(top);

    const SVG_NS = 'http://www.w3.org/2000/svg';
    const maxS = Math.max(1, ...last7);
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 140 28');
    svg.setAttribute('class', 'dyt-mini-spark-svg');
    for (let i = 0; i < 7; i++) {
      const h = last7[i] > 0 ? Math.max(3, Math.round((last7[i] / maxS) * 24)) : 2;
      const rect = document.createElementNS(SVG_NS, 'rect');
      rect.setAttribute('x', String(i * 20 + 2));
      rect.setAttribute('y', String(26 - h));
      rect.setAttribute('width', '14');
      rect.setAttribute('height', String(h));
      rect.setAttribute('rx', '2');
      rect.setAttribute('fill', last7[i] > 0 ? 'var(--accent)' : 'var(--border)');
      svg.appendChild(rect);
    }
    card.appendChild(svg);
    return card;
  }

  function renderFocusOtherExtras() {
    const l = lang();
    const limitCard = document.createElement('div');
    limitCard.className = 'dyt-card';
    const row = document.createElement('div');
    row.className = 'dyt-flex-row';
    row.style.justifyContent = 'space-between';
    const lbl = document.createElement('span');
    lbl.textContent = l === 'tr' ? 'Günlük izleme limiti (dk, 0=sınırsız)' : 'Daily watch limit (min, 0=unlimited)';
    const numInput = document.createElement('input');
    numInput.type = 'number';
    numInput.min = '0';
    numInput.max = '1440';
    numInput.className = 'dyt-input';
    numInput.style.width = '90px';
    numInput.value = String(state.watch_time_limit_minutes || 0);
    numInput.addEventListener('change', () => {
      updateState({ watch_time_limit_minutes: Math.max(0, Number(numInput.value) || 0) });
    });
    row.appendChild(lbl);
    row.appendChild(numInput);
    limitCard.appendChild(row);

    const sleepRow = document.createElement('div');
    sleepRow.className = 'dyt-flex-row';
    sleepRow.style.justifyContent = 'space-between';
    sleepRow.style.marginTop = '8px';
    const sleepLbl = document.createElement('span');
    sleepLbl.textContent = l === 'tr' ? 'Uyku saatleri (Gece Hırsızı)' : 'Sleep hours (Night Thief)';
    const sleepInputs = document.createElement('div');
    sleepInputs.className = 'dyt-flex-row';
    const sStart = document.createElement('input');
    sStart.type = 'time';
    sStart.className = 'dyt-input';
    sStart.style.width = '95px';
    sStart.value = state.watch_sleep_start || '00:30';
    sStart.addEventListener('change', () => updateState({ watch_sleep_start: sStart.value || '00:30' }));
    const sEnd = document.createElement('input');
    sEnd.type = 'time';
    sEnd.className = 'dyt-input';
    sEnd.style.width = '95px';
    sEnd.value = state.watch_sleep_end || '07:00';
    sEnd.addEventListener('change', () => updateState({ watch_sleep_end: sEnd.value || '07:00' }));
    sleepInputs.appendChild(sStart);
    sleepInputs.appendChild(sEnd);
    sleepRow.appendChild(sleepLbl);
    sleepRow.appendChild(sleepInputs);
    limitCard.appendChild(sleepRow);

    elContent.appendChild(limitCard);

    // Özel CSS Editörü
    const cssCard = document.createElement('div');
    cssCard.className = 'dyt-card';
    cssCard.appendChild(
      createSettingRow({
        key: 'custom_css_enabled',
        type: 'bool',
        tr: 'Özel CSS Enjeksiyonunu Etkinleştir',
        en: 'Enable Custom CSS Injection',
      })
    );
    const cssArea = document.createElement('textarea');
    cssArea.className = 'dyt-textarea';
    cssArea.placeholder = l === 'tr' ? '/* YouTube için özel CSS kodunuz */' : '/* Custom CSS for YouTube */';
    cssArea.value = state.custom_css || '';
    const cssSaveBtn = document.createElement('button');
    cssSaveBtn.type = 'button';
    cssSaveBtn.className = 'dyt-btn-primary';
    cssSaveBtn.textContent = DeepYt.t('folderSave', l);
    cssSaveBtn.addEventListener('click', async () => {
      const rawCss = cssArea.value || '';
      if (storage.isCustomCssSafe && !storage.isCustomCssSafe(rawCss)) {
        showStatus(
          l === 'tr'
            ? 'Güvensiz veya çok uzun CSS (@import, url(), expression(), -moz-binding yasaktır, maks 32 KB)'
            : 'Unsafe or too long CSS (@import, url(), expression(), -moz-binding disallowed, max 32 KB)',
          true
        );
        return;
      }
      const cleanCss = storage.sanitizeCustomCss ? storage.sanitizeCustomCss(rawCss) : rawCss;
      await updateState({ custom_css: cleanCss });
      cssArea.value = cleanCss;
      showStatus(l === 'tr' ? 'Özel CSS kaydedildi' : 'Custom CSS saved');
    });
    cssCard.appendChild(cssArea);
    cssCard.appendChild(cssSaveBtn);
    elContent.appendChild(cssCard);
  }

  function renderContent() {
    elContent.textContent = '';

    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLocaleLowerCase('tr-TR');
      const l = lang();
      const matches = SETTINGS_SCHEMA.filter(
        (item) =>
          item[l].toLocaleLowerCase('tr-TR').includes(q) ||
          item.key.toLocaleLowerCase('tr-TR').includes(q)
      );
      if (matches.length === 0) {
        const empty = document.createElement('p');
        empty.className = 'dyt-muted';
        empty.textContent = l === 'tr' ? 'Eşleşen ayar bulunamadı.' : 'No matching settings found.';
        elContent.appendChild(empty);
        return;
      }
      matches.forEach((item) => elContent.appendChild(createSettingRow(item)));
      return;
    }

    if (activeTab === 'folders') {
      renderFoldersTab();
      return;
    }
    if (activeTab === 'filters') {
      renderFiltersTab();
      return;
    }

    let items =
      activeTab === 'basic'
        ? SETTINGS_SCHEMA.filter((s) => s.basic)
        : SETTINGS_SCHEMA.filter((s) => s.tab === activeTab);

    if (filterMode === 'active') {
      items = items.filter(isItemActive);
    }

    if (activeTab === 'focusOther' && !searchQuery) {
      elContent.appendChild(renderStatsMiniCard());
    }

    if (items.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'dyt-muted';
      empty.textContent = lang() === 'tr' ? 'Bu görünümde aktif ayar yok.' : 'No active settings in this view.';
      elContent.appendChild(empty);
    } else {
      items.forEach((item) => elContent.appendChild(createSettingRow(item)));
    }

    if (activeTab === 'focusOther') {
      renderFocusOtherExtras();
    }
  }

  // =========================================================================
  // Dişli Menüsü: Kilit, Zamanlama, 3 Modlu JSON Yedekleme, Debug, Sıfırla
  // =========================================================================
  function downloadJson(data, filename) {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  function triggerJsonUpload(handler) {
    pendingImportHandler = handler;
    elFileInput.value = '';
    elFileInput.click();
  }

  elFileInput.addEventListener('change', async () => {
    const file = elFileInput.files && elFileInput.files[0];
    if (!file || !pendingImportHandler) return;
    try {
      const maxBytes = storage.MAX_IMPORT_JSON_BYTES || 5 * 1024 * 1024;
      if (file.size > maxBytes) {
        throw new Error(
          lang() === 'tr' ? 'JSON dosyası çok büyük (maksimum 5 MB).' : 'JSON file too large (max 5 MB).'
        );
      }
      const text = await file.text();
      await pendingImportHandler(text);
      state = await storage.getAll();
      renderChrome();
      renderContent();
      showStatus(lang() === 'tr' ? 'Yedek başarıyla yüklendi' : 'Backup imported');
    } catch (err) {
      showStatus(err.message || 'Import error', true);
    } finally {
      pendingImportHandler = null;
    }
  });

  function openGearModal() {
    const l = lang();
    elModalTitle.textContent = l === 'tr' ? 'Ayarlar, Kilit & Yedekleme' : 'Settings, Lock & Backup';
    elModalBody.textContent = '';

    // 1. Kilit Ayarı
    const lockCard = document.createElement('div');
    lockCard.className = 'dyt-card';
    const lockTitle = document.createElement('strong');
    lockTitle.textContent = DeepYt.t('menuPassword', l);
    const lockSel = document.createElement('select');
    lockSel.className = 'dyt-select';
    [
      { v: 'off', tr: 'Kapalı', en: 'Off' },
      { v: 'countdown', tr: '10 sn Sayaç', en: '10s Countdown' },
      { v: 'code', tr: 'Rastgele Kod', en: 'Random Code' },
      { v: 'password', tr: 'Yerel Şifre (SHA-256)', en: 'Local Password (SHA-256)' },
    ].forEach((o) => {
      const opt = document.createElement('option');
      opt.value = o.v;
      opt.textContent = o[l];
      lockSel.appendChild(opt);
    });
    lockSel.value = state.lock_mode || 'off';
    lockSel.addEventListener('change', async () => {
      const mode = lockSel.value;
      if (mode === 'password') {
        const pw = globalThis.prompt(l === 'tr' ? 'Yeni kilit şifresi:' : 'New lock password:');
        if (!pw) {
          lockSel.value = state.lock_mode || 'off';
          return;
        }
        const hash = storage.hashPassword
          ? await storage.hashPassword(pw)
          : await storage.sha256(pw);
        await updateState({ lock_mode: 'password', lock_password_hash: hash }, false);
      } else {
        await updateState({ lock_mode: mode }, false);
      }
    });
    lockCard.appendChild(lockTitle);
    lockCard.appendChild(lockSel);
    elModalBody.appendChild(lockCard);

    // 2. Zamanlama (Schedule)
    const schedCard = document.createElement('div');
    schedCard.className = 'dyt-card';
    const schedTitle = document.createElement('strong');
    schedTitle.textContent = DeepYt.t('menuSchedule', l);
    schedCard.appendChild(schedTitle);
    schedCard.appendChild(
      createSettingRow({
        key: 'schedule_enabled',
        type: 'bool',
        tr: 'Zamanlamayı Etkinleştir',
        en: 'Enable Schedule',
      })
    );
    const timeRow = document.createElement('div');
    timeRow.className = 'dyt-flex-row';
    const startInp = document.createElement('input');
    startInp.type = 'time';
    startInp.className = 'dyt-input';
    startInp.style.width = '110px';
    startInp.value = state.schedule_start || '09:00';
    startInp.addEventListener('change', () => updateState({ schedule_start: startInp.value }, false));
    const endInp = document.createElement('input');
    endInp.type = 'time';
    endInp.className = 'dyt-input';
    endInp.style.width = '110px';
    endInp.value = state.schedule_end || '18:00';
    endInp.addEventListener('change', () => updateState({ schedule_end: endInp.value }, false));
    timeRow.appendChild(startInp);
    timeRow.appendChild(document.createTextNode('—'));
    timeRow.appendChild(endInp);
    schedCard.appendChild(timeRow);
    schedCard.appendChild(
      createSettingRow({
        key: 'schedule_lock_power',
        type: 'bool',
        tr: 'Zamanlamada güç butonunu kilitle',
        en: 'Lock power button during schedule',
      })
    );
    elModalBody.appendChild(schedCard);

    // 3. 3 Modlu JSON Yedekleme
    const bakCard = document.createElement('div');
    bakCard.className = 'dyt-card';
    const bakTitle = document.createElement('strong');
    bakTitle.textContent = l === 'tr' ? 'Yerel JSON Yedekleme (3 Mod)' : 'Local JSON Backup (3 Modes)';
    bakCard.appendChild(bakTitle);

    const folderModeSel = document.createElement('select');
    folderModeSel.className = 'dyt-select';
    [
      { v: 'merge', tr: 'Klasör İçe Aktar: Birleştir (Merge)', en: 'Folder Import: Merge' },
      { v: 'replace', tr: 'Klasör İçe Aktar: Üzerine Yaz (Replace)', en: 'Folder Import: Replace' },
    ].forEach((o) => {
      const opt = document.createElement('option');
      opt.value = o.v;
      opt.textContent = o[l];
      folderModeSel.appendChild(opt);
    });
    bakCard.appendChild(folderModeSel);

    // Mod 1: Tüm Eklenti Ayarları
    const row1 = document.createElement('div');
    row1.className = 'dyt-flex-row';
    const expSet = document.createElement('button');
    expSet.type = 'button';
    expSet.className = 'dyt-btn-secondary';
    expSet.textContent = l === 'tr' ? 'Ayarları Dışa Aktar' : 'Export Settings';
    expSet.addEventListener('click', async () => {
      downloadJson(await storage.exportSettings({ includeFolders: false }), 'deepyt-settings.json');
    });
    const impSet = document.createElement('button');
    impSet.type = 'button';
    impSet.className = 'dyt-btn-secondary';
    impSet.textContent = l === 'tr' ? 'Ayarları İçe Aktar' : 'Import Settings';
    impSet.addEventListener('click', () => triggerJsonUpload((txt) => storage.importSettings(txt)));
    row1.appendChild(expSet);
    row1.appendChild(impSet);
    bakCard.appendChild(row1);

    // Mod 2: Sadece Kanal Klasörleri
    const row2 = document.createElement('div');
    row2.className = 'dyt-flex-row';
    const expFld = document.createElement('button');
    expFld.type = 'button';
    expFld.className = 'dyt-btn-secondary';
    expFld.textContent = l === 'tr' ? 'Klasörleri Dışa Aktar' : 'Export Folders';
    expFld.addEventListener('click', async () => {
      downloadJson(await storage.exportFolders(), 'deepyt-folders.json');
    });
    const impFld = document.createElement('button');
    impFld.type = 'button';
    impFld.className = 'dyt-btn-secondary';
    impFld.textContent = l === 'tr' ? 'Klasörleri İçe Aktar' : 'Import Folders';
    impFld.addEventListener('click', () =>
      triggerJsonUpload((txt) => storage.importFolders(txt, folderModeSel.value))
    );
    row2.appendChild(expFld);
    row2.appendChild(impFld);
    bakCard.appendChild(row2);

    // Mod 3: Sadece İstatistikler
    const rowStats = document.createElement('div');
    rowStats.className = 'dyt-flex-row';
    const expStats = document.createElement('button');
    expStats.type = 'button';
    expStats.className = 'dyt-btn-secondary';
    expStats.textContent = l === 'tr' ? 'İstatistikleri Dışa Aktar' : 'Export Stats';
    expStats.addEventListener('click', async () => {
      downloadJson(await storage.exportStats(), 'deepyt-stats.json');
    });
    const impStats = document.createElement('button');
    impStats.type = 'button';
    impStats.className = 'dyt-btn-secondary';
    impStats.textContent = l === 'tr' ? 'İstatistikleri İçe Aktar' : 'Import Stats';
    impStats.addEventListener('click', () =>
      triggerJsonUpload((txt) => storage.importStats(txt, folderModeSel.value))
    );
    rowStats.appendChild(expStats);
    rowStats.appendChild(impStats);
    bakCard.appendChild(rowStats);

    // Mod 4: Tam Yedek
    const row3 = document.createElement('div');
    row3.className = 'dyt-flex-row';
    const expFull = document.createElement('button');
    expFull.type = 'button';
    expFull.className = 'dyt-btn-primary';
    expFull.textContent = l === 'tr' ? 'Tam Yedek Dışa Aktar' : 'Export Full Backup';
    expFull.addEventListener('click', async () => {
      downloadJson(await storage.exportFullBackup(), 'deepyt-backup.json');
    });
    const impFull = document.createElement('button');
    impFull.type = 'button';
    impFull.className = 'dyt-btn-primary';
    impFull.textContent = l === 'tr' ? 'Tam Yedek İçe Aktar' : 'Import Full Backup';
    impFull.addEventListener('click', () =>
      triggerJsonUpload((txt) => storage.importFullBackup(txt, folderModeSel.value))
    );
    row3.appendChild(expFull);
    row3.appendChild(impFull);
    bakCard.appendChild(row3);
    elModalBody.appendChild(bakCard);

    // 4. Debug & Sıfırla
    const sysCard = document.createElement('div');
    sysCard.className = 'dyt-card';
    sysCard.appendChild(
      createSettingRow({
        key: 'debug_logging',
        type: 'bool',
        tr: DeepYt.t('menuDebug', 'tr'),
        en: DeepYt.t('menuDebug', 'en'),
      })
    );
    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'dyt-btn-danger';
    resetBtn.textContent = DeepYt.t('menuReset', l);
    resetBtn.addEventListener('click', async () => {
      if (!globalThis.confirm(l === 'tr' ? 'Tüm ayarlar sıfırlansın mı?' : 'Reset all settings?')) return;
      state = await storage.resetAll({ preserveFolders: true });
      elModalBackdrop.hidden = true;
      renderChrome();
      renderContent();
      showStatus(l === 'tr' ? 'Ayarlar sıfırlandı' : 'Settings reset');
    });
    sysCard.appendChild(resetBtn);
    elModalBody.appendChild(sysCard);

    elModalBackdrop.hidden = false;
  }

  // =========================================================================
  // Kilit Ekranı Kontrolü
  // =========================================================================
  function checkLockScreen() {
    const mode = state.lock_mode || 'off';
    const overlay = $('dyt-lock-overlay');
    if (mode === 'off' || unlocked) {
      overlay.hidden = true;
      return;
    }

    const l = lang();
    const desc = $('dyt-lock-desc');
    const challengeEl = $('dyt-lock-challenge');
    const inputEl = $('dyt-lock-input');
    const unlockBtn = $('dyt-lock-unlock-btn');
    const errEl = $('dyt-lock-error');

    errEl.textContent = '';
    challengeEl.textContent = '';
    inputEl.value = '';
    overlay.hidden = false;

    if (mode === 'countdown') {
      let left = 10;
      inputEl.hidden = true;
      unlockBtn.disabled = true;
      desc.textContent = l === 'tr' ? 'Kilidi açmak için bekleyin...' : 'Wait to unlock...';
      challengeEl.textContent = left + 's';
      const timer = setInterval(() => {
        left -= 1;
        challengeEl.textContent = left + 's';
        if (left <= 0) {
          clearInterval(timer);
          unlockBtn.disabled = false;
          challengeEl.textContent = '✓';
        }
      }, 1000);
      unlockBtn.onclick = () => {
        unlocked = true;
        overlay.hidden = true;
      };
    } else if (mode === 'code') {
      const code = String(Math.floor(100000 + Math.random() * 900000));
      desc.textContent = l === 'tr' ? 'Aşağıdaki kodu girin:' : 'Enter the code below:';
      challengeEl.textContent = code;
      inputEl.type = 'text';
      inputEl.hidden = false;
      unlockBtn.disabled = false;
      unlockBtn.onclick = () => {
        if (inputEl.value.trim() === code) {
          unlocked = true;
          overlay.hidden = true;
        } else {
          errEl.textContent = l === 'tr' ? 'Kod hatalı.' : 'Invalid code.';
        }
      };
    } else if (mode === 'password') {
      desc.textContent = l === 'tr' ? 'Yerel şifrenizi girin:' : 'Enter local password:';
      inputEl.type = 'password';
      inputEl.hidden = false;
      unlockBtn.disabled = false;
      unlockBtn.onclick = async () => {
        const ok = storage.verifyPassword
          ? await storage.verifyPassword(inputEl.value, state.lock_password_hash)
          : (await storage.sha256(inputEl.value)) === state.lock_password_hash;
        if (ok) {
          unlocked = true;
          overlay.hidden = true;
        } else {
          errEl.textContent = l === 'tr' ? 'Şifre hatalı.' : 'Wrong password.';
        }
      };
    }
  }

  // =========================================================================
  // Üst/Alt Bar Olayları
  // =========================================================================
  elSearch.addEventListener('input', () => {
    searchQuery = elSearch.value;
    renderTabs();
    renderContent();
  });

  elProfile.addEventListener('change', async () => {
    const val = elProfile.value;
    if (val === 'normal' || val === 'focus') {
      const preset = DeepYt.PROFILES[val] || {};
      await updateState(Object.assign({}, preset, { active_profile: val }), false);
    } else {
      await updateState({ active_profile: 'custom' }, false);
    }
    renderContent();
  });

  elLangBtn.addEventListener('click', () => {
    updateState({ language: lang() === 'tr' ? 'en' : 'tr' }, false).then(renderContent);
  });

  elThemeBtn.addEventListener('click', () => {
    updateState({ theme: state.theme === 'light' ? 'dark' : 'light' }, false);
  });

  elPowerBtn.addEventListener('click', () => {
    if (state.schedule_enabled && state.schedule_lock_power) {
      showStatus(lang() === 'tr' ? 'Zamanlama sırasında kilitli' : 'Locked by schedule', true);
      return;
    }
    updateState({ global_enable: !(state.global_enable === true) }, false);
  });

  elFilterAll.addEventListener('click', () => {
    filterMode = 'all';
    renderChrome();
    renderContent();
    scheduleSaveUiState();
  });

  elFilterActive.addEventListener('click', () => {
    filterMode = 'active';
    renderChrome();
    renderContent();
    scheduleSaveUiState();
  });

  elContent.addEventListener(
    'scroll',
    () => {
      scheduleSaveUiState();
    },
    { passive: true }
  );

  elGearBtn.addEventListener('click', openGearModal);
  elModalClose.addEventListener('click', () => (elModalBackdrop.hidden = true));

  elReloadBtn.addEventListener('click', async () => {
    try {
      const tabs = await extApi.tabs.query({ active: true, currentWindow: true });
      if (tabs && tabs[0] && tabs[0].id) {
        await extApi.tabs.reload(tabs[0].id);
      }
    } catch {
      // yoksay
    }
  });

  renderChrome();
  renderContent();
  if (initialScrollTop > 0) {
    elContent.scrollTop = initialScrollTop;
  }
  checkLockScreen();
});
