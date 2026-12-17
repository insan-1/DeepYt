'use strict';

/**
 * DeepYt — Varsayılan Ayarlar, Profiller, Klasör Şeması ve Gizli Anahtarlar
 * Tüm veriler yalnızca yerel browser.storage.local içinde saklanır.
 */
(function initDefaults(global) {
  const DeepYt = (global.DeepYt = global.DeepYt || {});

  /**
   * <html> elementine data-dyt-* attribute olarak ASLA yansıtılmayacak anahtarlar
   * (büyük nesneler, kullanıcı listeleri, şifre özeti).
   */
  const PRIVATE_STORAGE_KEYS = new Set([
    'lock_password_hash',
    'blocked_keywords',
    'blocked_channels',
    'folders',
    'schedule_days',
    'schedule_start',
    'schedule_end',
    'watch_time_today_seconds',
    'watch_time_date',
    'watch_stats_v1',
    'custom_profile_snapshot',
    'custom_css',
    'storage_schema_version',
    '_ui_last_tab',
    '_ui_last_filter',
    '_ui_last_scroll',
    '_draft_folder',
    '_draft_edit_folder',
  ]);

  const FOLDER_COLORS = [
    '#e11d48',
    '#f97316',
    '#eab308',
    '#22c55e',
    '#06b6d4',
    '#3b82f6',
    '#8b5cf6',
    '#ec4899',
  ];

  const FOLDER_ICONS = [
    // Genel & Sabit
    '📁', '⭐', '🔥', '❤️', '📌', '🏷️',
    // Oyun & Eğlence
    '🎮', '🕹️', '👾', '🎲', '🧩', '🏆', '😂',
    // Spor & Futbol & Motor
    '⚽', '🏀', '🏈', '🎾', '🏎️', '🏍️', '🚗', '🏁',
    // Teknoloji & Yazılım & Yapay Zeka
    '💻', '🖥️', '⌨️', '📱', '🤖', '🧠', '⚡', '🛠️',
    // Bilim & Uzay & Eğitim
    '🔬', '🧪', '🧬', '🔭', '🚀', '📚', '🎓', '📐',
    // Film, Dizi & Müzik & Sanat
    '🎬', '🍿', '📺', '🎭', '🎵', '🎧', '🎸', '🎨', '📷',
    // Yemek, Sağlık & Yaşam
    '🍳', '🍔', '🥗', '☕', '💪', '🏋️', '🧘', '🌿', '✈️', '🏕️',
    // Finans, Tarih, Felsefe & Haber
    '💰', '📈', '🏦', '🏛️', '📜', '⚖️', '🌍', '📰', '🎙️',
  ];

  const FOLDER_ICON_RULES = [
    {
      icon: '🤖',
      keywords: [
        'yapay zeka', 'yapayzeka', 'ai', 'llm', 'gpt', 'chatgpt', 'gemini', 'claude',
        'openai', 'anthropic', 'deepseek', 'copilot', 'midjourney', 'prompt',
        'machine learning', 'deep learning', 'ml', 'neural', 'otomasyon', 'agent',
        'robot', 'robotik', 'bot',
      ],
    },
    {
      icon: '🧠',
      keywords: [
        'psikoloji', 'psychology', 'beyin', 'brain', 'zihin', 'mindset', 'hafıza',
        'hafiza', 'odak', 'focus', 'kişisel gelişim', 'kisisel gelisim', 'neuro',
        'mental', 'düşünce', 'dusunce',
      ],
    },
    {
      icon: '🎮',
      keywords: [
        'oyun', 'oyuncu', 'game', 'games', 'gaming', 'gamer', 'cs', 'cs2', 'csgo',
        'fps', 'valorant', 'fm', 'football manager', 'fifa', 'ea fc', 'pes', 'gta',
        'minecraft', 'lol', 'league of legends', 'dota', 'pubg', 'fortnite', 'cod',
        'call of duty', 'rpg', 'mmorpg', 'mmo', 'steam', 'playstation', 'ps5', 'ps4',
        'xbox', 'nintendo', 'switch', 'espor', 'esports', 'twitch', 'gameplay',
        'walkthrough', 'speedrun', 'elden ring', 'witcher', 'cyberpunk', 'skyrim',
        'rdr', 'rust', 'apex', 'overwatch', 'indie', 'retro', 'atari', 'konsol',
      ],
    },
    {
      icon: '🏀',
      keywords: ['basket', 'basketbol', 'basketball', 'nba', 'euroleague', 'eurolig', 'dunk'],
    },
    {
      icon: '🎾',
      keywords: ['tenis', 'tennis', 'wimbledon', 'roland garros'],
    },
    {
      icon: '🏈',
      keywords: ['nfl', 'amerikan futbolu', 'rugby', 'super bowl'],
    },
    {
      icon: '⚽',
      keywords: [
        'futbol', 'football', 'soccer', 'maç', 'mac', 'spor', 'sport', 'sports',
        'trabzon', 'trabzonspor', 'galatasaray', 'fenerbahçe', 'fenerbahce',
        'beşiktaş', 'besiktas', 'süper lig', 'super lig', 'şampiyonlar ligi',
        'champions league', 'premier', 'laliga', 'bundesliga', 'serie a', 'gol',
        'stadyum', 'taraftar', 'derbi', 'transfer', 'messi', 'ronaldo',
      ],
    },
    {
      icon: '🏎️',
      keywords: ['f1', 'formula', 'ralli', 'rally', 'drift', 'yarış', 'yaris', 'racing', 'motorsport', 'nascar', 'karting'],
    },
    {
      icon: '🏍️',
      keywords: ['motor', 'motosiklet', 'moto', 'motogp', 'motovlog', 'bisiklet', 'chopper', 'enduro', 'scooter'],
    },
    {
      icon: '🚗',
      keywords: [
        'araba', 'arabalar', 'oto', 'otomobil', 'araç', 'arac', 'car', 'cars', 'auto',
        'automotive', 'sürüş', 'surus', 'modifiye', 'bmw', 'mercedes', 'audi',
        'porsche', 'tesla', 'togg', 'volkswagen', 'toyota', 'honda', 'ford', 'offroad',
      ],
    },
    {
      icon: '📱',
      keywords: [
        'telefon', 'mobil', 'mobile', 'iphone', 'android', 'samsung', 'xiaomi',
        'apple', 'ios', 'tablet', 'ipad', 'akıllı saat', 'gadget',
      ],
    },
    {
      icon: '💻',
      keywords: [
        'teknoloji', 'tech', 'yazılım', 'yazilim', 'software', 'kod', 'kodlama',
        'coding', 'code', 'programlama', 'programming', 'developer', 'dev', 'web',
        'frontend', 'backend', 'fullstack', 'python', 'javascript', 'typescript',
        'java', 'csharp', 'linux', 'windows', 'macos', 'pc', 'bilgisayar', 'donanım',
        'donanim', 'hardware', 'gpu', 'cpu', 'ekran kartı', 'işlemci', 'laptop',
        'siber', 'cyber', 'security', 'devops', 'docker', 'git', 'sql', 'database',
      ],
    },
    {
      icon: '🎬',
      keywords: [
        'film', 'dizi', 'sinema', 'cinema', 'movie', 'movies', 'series', 'netflix',
        'fragman', 'trailer', 'anime', 'manga', 'animasyon', 'marvel', 'star wars',
        'yönetmen', 'senaryo', 'hollywood',
      ],
    },
    {
      icon: '🎙️',
      keywords: ['podcast', 'radyo', 'radio', 'röportaj', 'roportaj', 'interview', 'talk show'],
    },
    {
      icon: '🎵',
      keywords: [
        'müzik', 'muzik', 'music', 'rap', 'hiphop', 'hip-hop', 'şarkı', 'sarki',
        'song', 'songs', 'lo-fi', 'lofi', 'beat', 'beats', 'rock', 'metal', 'pop',
        'jazz', 'caz', 'türkü', 'turku', 'arabesk', 'playlist', 'albüm', 'album',
        'konser', 'gitar', 'piyano', 'piano', 'dj', 'remix', 'soundtrack', 'ost',
        'akustik', 'cover', 'kpop', 'synthwave',
      ],
    },
    {
      icon: '☕',
      keywords: ['kahve', 'coffee', 'barista', 'espresso', 'çay', 'tea', 'kafe', 'cafe'],
    },
    {
      icon: '🥗',
      keywords: [
        'fit', 'diyet', 'diet', 'sağlıklı', 'saglikli', 'salata', 'vegan',
        'vejetaryen', 'kalori', 'beslenme', 'nutrition', 'protein',
      ],
    },
    {
      icon: '🍔',
      keywords: [
        'yemek', 'mutfak', 'tarif', 'recipe', 'cooking', 'food', 'chef', 'şef',
        'gurme', 'lezzet', 'tatlı', 'tatli', 'pasta', 'kahvaltı', 'mangal', 'kebap',
        'burger', 'pizza', 'restoran', 'mukbang', 'tadım', 'tadim',
      ],
    },
    {
      icon: '💪',
      keywords: [
        'fitness', 'gym', 'vücut', 'vucut', 'bodybuilding', 'antrenman', 'workout',
        'ağırlık', 'agirlik', 'kas', 'calisthenics', 'koşu', 'kosu', 'running',
        'crossfit', 'pilates', 'yoga', 'sağlık', 'saglik', 'health',
      ],
    },
    {
      icon: '🚀',
      keywords: [
        'uzay', 'space', 'astronomi', 'astronomy', 'nasa', 'spacex', 'roket',
        'rocket', 'evren', 'universe', 'gezegen', 'planet', 'galaksi', 'kozmos',
        'cosmos', 'havacılık', 'havacilik', 'uçak', 'ucak', 'aviation',
      ],
    },
    {
      icon: '🧪',
      keywords: [
        'bilim', 'science', 'fizik', 'physics', 'kimya', 'chemistry', 'biyoloji',
        'biology', 'deney', 'experiment', 'laboratuvar', 'lab', 'tıp', 'medicine',
        'mühendislik', 'muhendislik', 'engineering', 'matematik', 'math',
      ],
    },
    {
      icon: '🏛️',
      keywords: [
        'tarih', 'history', 'osmanlı', 'osmanli', 'atatürk', 'ataturk', 'mitoloji',
        'mythology', 'arkeoloji', 'antik', 'felsefe', 'philosophy', 'belgesel',
        'documentary', 'medeniyet', 'coğrafya', 'cografya', 'geography',
      ],
    },
    {
      icon: '📚',
      keywords: [
        'kitap', 'book', 'books', 'edebiyat', 'literature', 'roman', 'şiir', 'siir',
        'okuma', 'reading', 'kütüphane', 'kutuphane', 'library', 'sesli kitap', 'audiobook',
      ],
    },
    {
      icon: '🎓',
      keywords: [
        'eğitim', 'egitim', 'education', 'ders', 'okul', 'school', 'üniversite',
        'universite', 'university', 'ybs', 'sınav', 'sinav', 'yks', 'kpss', 'ales',
        'yds', 'ingilizce', 'english', 'almanca', 'dil', 'language', 'kurs', 'course',
        'tutorial', 'rehber', 'akademi', 'academy', 'muhasebe', 'istatistik', 'study',
      ],
    },
    {
      icon: '📈',
      keywords: [
        'finans', 'finance', 'borsa', 'stock', 'stocks', 'kripto', 'crypto',
        'bitcoin', 'btc', 'eth', 'altcoin', 'ekonomi', 'economy', 'yatırım',
        'yatirim', 'invest', 'investing', 'trading', 'trade', 'forex', 'altın',
        'dolar', 'para', 'money', 'girişim', 'girisim', 'startup', 'business',
        'pazarlama', 'marketing', 'e-ticaret', 'ecommerce', 'emlak',
      ],
    },
    {
      icon: '📰',
      keywords: [
        'haber', 'haberler', 'news', 'gündem', 'gundem', 'siyaset', 'politics',
        'politika', 'gazete', 'gazeteci', 'medya', 'media', 'son dakika',
      ],
    },
    {
      icon: '😂',
      keywords: [
        'komedi', 'comedy', 'eğlence', 'eglence', 'entertainment', 'vlog', 'mizah',
        'humor', 'funny', 'komik', 'standup', 'stand-up', 'şaka', 'saka', 'prank',
        'skeç', 'skec', 'parodi', 'meme', 'memes', 'tepki', 'reaction', 'challenge',
      ],
    },
    {
      icon: '🎨',
      keywords: [
        'tasarım', 'tasarim', 'design', 'sanat', 'art', 'çizim', 'cizim', 'drawing',
        'photoshop', 'blender', '3d', 'ui', 'ux', 'mimari', 'architecture', 'grafik',
      ],
    },
    {
      icon: '📷',
      keywords: [
        'fotoğraf', 'fotograf', 'photo', 'photography', 'kamera', 'camera', 'kurgu',
        'premiere', 'davinci', 'after effects', 'video edit',
      ],
    },
    {
      icon: '✈️',
      keywords: ['seyahat', 'travel', 'gezi', 'tatil', 'turizm', 'uçuş', 'ucus', 'vize'],
    },
    {
      icon: '🏕️',
      keywords: ['kamp', 'camp', 'camping', 'doğa', 'doga', 'nature', 'bushcraft', 'hiking', 'bahçe', 'bahce'],
    },
    {
      icon: '🛠️',
      keywords: [
        'tamir', 'repair', 'diy', 'atölye', 'atolye', 'marangoz', 'elektronik',
        'arduino', 'raspberry', 'restorasyon', 'restoration', 'craft',
      ],
    },
  ];

  function escapeRegex(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function normalizeForIconMatch(raw) {
    return String(raw || '')
      .trim()
      .toLocaleLowerCase('tr-TR')
      .replace(/ı/g, 'i')
      .replace(/ğ/g, 'g')
      .replace(/ü/g, 'u')
      .replace(/ş/g, 's')
      .replace(/ö/g, 'o')
      .replace(/ç/g, 'c');
  }

  function matchesIconKeyword(normText, rawLower, kw) {
    const normKw = normalizeForIconMatch(kw);
    if (!normKw) return false;
    if (normKw.length <= 3) {
      const re = new RegExp(`(?:^|[^a-z0-9])${escapeRegex(normKw)}(?:$|[^a-z0-9])`);
      return re.test(normText);
    }
    return normText.includes(normKw) || rawLower.includes(kw);
  }

  /**
   * Klasör ismine göre (TR + EN) en uygun emoji ikonu önerir; eşleşme yoksa '📁'.
   */
  function suggestFolderIcon(name) {
    const rawLower = String(name || '').trim().toLocaleLowerCase('tr-TR');
    if (!rawLower) return '📁';
    const normText = normalizeForIconMatch(rawLower);

    for (let i = 0; i < FOLDER_ICON_RULES.length; i++) {
      const rule = FOLDER_ICON_RULES[i];
      for (let j = 0; j < rule.keywords.length; j++) {
        if (matchesIconKeyword(normText, rawLower, rule.keywords[j])) {
          return rule.icon;
        }
      }
    }
    return '📁';
  }

  /**
   * Yeni klasör oluşturma yardımcısı (şema garantisi).
   */
  function createFolderTemplate(overrides = {}) {
    return Object.assign(
      {
        id: 'fld_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
        name: '',
        icon: '📁',
        customIcon: '',
        color: '#e11d48',
        order: 0,
        pinned: false,
        collapsed: false,
        hideShorts: false,
        channels: [],
      },
      overrides
    );
  }

  const DEFAULT_SETTINGS = {
    // --- Meta & Arayüz ---
    global_enable: true,
    active_profile: 'normal', // 'focus' | 'normal' | 'custom'
    theme: 'dark',            // 'dark' | 'light'
    language: 'tr',           // 'tr' | 'en'
    debug_logging: false,

    // --- A. General (Genel) ---
    hide_all_shorts: false,
    hide_thumbnails: false,
    blur_thumbnails: false,
    shrink_thumbnails: false,
    general_shrink_columns: '5', // '5' | '6' | '7' | '8'
    disable_play_on_hover: false,
    search_engine_mode: false,
    hide_promo_banners: false,

    enable_keyword_filter: false,
    blocked_keywords: [],

    enable_channel_blocker: false,
    blocked_channels: [],
    show_channel_block_button: false,

    clickbait_fix_caps: 'off', // 'off' | 'smart' | 'all'
    clickbait_decap_titles: false,
    clickbait_replace_thumbnails: false,

    hide_members_only: false,
    watched_filter_mode: 'off', // 'off' | 'dim' | 'hide'
    watched_threshold: 80,      // %80+

    // --- B. Homepage (Ana Sayfa) ---
    hide_homepage: false,
    reveal_homepage: false,
    hide_homepage_header: false,
    hide_all_but_first_row: false,
    hide_extra_rows: false,
    disable_homepage_infinite_scroll: false,
    hide_playables: false,
    custom_grid_columns: 'default', // 'default' | '3' | '4' | '5' | '6'

    // --- C. Left Navbar & Masthead (Üst Bar & Sol Menü) ---
    hide_voice_search: false,
    hide_create_button: false,

    hide_left_sidebar: false,
    only_show_playlists: false,
    hide_youtube_logo: false,
    disable_logo_link: false,

    hide_nav_home: false,
    hide_nav_explore: false,
    hide_nav_shorts: false,
    hide_nav_subscriptions: false,

    // Siz / Kitaplık alt öğeleri
    hide_nav_history: false,
    hide_nav_playlists: false,
    hide_nav_watch_later: false,
    hide_nav_liked_videos: false,
    hide_nav_your_videos: false,
    hide_nav_downloads: false,

    // Keşfet alt öğeleri
    hide_explore_music: false,
    hide_explore_live: false,
    hide_explore_gaming: false,
    hide_explore_sports: false,
    hide_explore_news: false,
    hide_explore_podcasts: false,
    hide_explore_movies: false,

    // YouTube'dan Daha Fazla alt öğeleri
    hide_more_premium: false,
    hide_more_music: false,
    hide_more_kids: false,
    hide_more_labs: false,

    // Alt sistem öğeleri
    hide_sys_settings: false,
    hide_sys_report_history: false,
    hide_sys_help: false,
    hide_sys_feedback: false,

    // Footer alt parçaları
    hide_footer_primary: false,
    hide_footer_secondary: false,
    hide_footer_copyright: false,

    // Daraltılmış Mini Sol Menü öğeleri
    hide_mini_home: false,
    hide_mini_shorts: false,
    hide_mini_subscriptions: false,
    hide_mini_you: false,

    hide_section_subscriptions: false,
    hide_section_you: false,
    hide_section_explore: false,
    hide_section_more: false,
    hide_section_settings: false,
    hide_section_footer: false,

    // --- D. Video Player (Oynatıcı) ---
    // UX
    speed_through_ads: false,
    disable_autoplay: false,
    disable_ambient_mode: false,
    disable_annotations: false,
    auto_expand_description: false,
    disable_fullscreen_scroll: false,
    enable_theater_mode: false,

    // Güç Araçları
    default_quality: 'auto',          // 'auto' | '2160p' | '1440p' | '1080p' | '720p'
    player_fullscreen_quality: 'auto',// 'auto' | '2160p' | '1440p' | '1080p' | '720p'
    player_restore_quality: false,
    default_playback_speed: 1,        // 0.5 .. 3.0
    volume_boost_level: 100,          // 100 .. 300
    auto_dismiss_still_watching: false,
    prefer_original_audio: false,
    enable_screenshot_button: false,
    enable_ab_loop_button: false,

    // Fare Tekerleği & OSD
    player_wheel_volume: false,
    player_wheel_volume_step: 5,      // 2 | 5 | 10
    player_wheel_speed: false,
    player_wheel_speed_step: 0.1,     // 0.05 | 0.1 | 0.25
    player_wheel_require_rmb: false,
    player_wheel_invert: false,

    // Yorum Okurken Mini Oynatıcı (IntersectionObserver)
    player_scroll_mini: false,
    player_scroll_mini_size: '320x180', // '320x180' | '400x225' | '480x270'
    player_scroll_mini_pos: 'bottom-right', // 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'

    // Akıllı Sekme & Oynatma
    player_prevent_bg_autoplay: false,
    player_allow_playlist_autoplay: true,
    player_single_tab_playback: false,

    // Tam Pencere, Işıkları Kapat, Gerçek Kalan Süre
    player_viewport_fill: false,
    player_lights_off: false,
    player_lights_off_opacity: 80,    // 50 .. 95
    player_real_remaining_time: false,

    // Özelleştirilebilir Kontrol Çubuğu
    player_bar_position: 'under',     // 'under' | 'inside'
    player_bar_show_speed: false,
    player_bar_show_boost: false,
    player_bar_show_loop: false,
    player_bar_show_lights: false,
    player_bar_show_viewport: false,
    player_bar_show_flip: false,

    // Player UI
    hide_end_of_video: false,
    reveal_end_of_video: false,
    hide_info_cards: false,
    hide_overlay_suggestions: false,
    hide_play_next_button: false,
    hide_menu_buttons: false,
    hide_download_button: false,
    hide_likes_count: false,
    hide_subscriber_count: false,
    hide_description: false,
    hide_embedded_more_videos: false,

    // Oynatıcı Dişli (Ayarlar) Menüsü Öğeleri
    hide_player_menu_stable_volume: false,
    hide_player_menu_volume_boost: false,
    hide_player_menu_ambient: false,
    hide_player_menu_annotations: false,
    hide_player_menu_audio_track: false,
    hide_player_menu_subtitles: false,
    hide_player_menu_sleep_timer: false,
    hide_player_menu_speed: false,
    hide_player_menu_quality: false,

    // Video Altı Aksiyon & Üç Nokta (...) Menüsü Öğeleri
    hide_action_thanks: false,
    hide_action_save: false,
    hide_action_report: false,
    hide_action_clip: false,
    hide_action_ask: false,

    // Watch Sidebar
    hide_sidebar_suggestions: false,
    reveal_sidebar_suggestions: false,
    center_watch_contents: false,
    disable_sidebar_infinite_scroll: false,
    hide_extra_sidebar_tags: false,
    hide_live_chat: false,

    // Comments
    hide_all_comments: false,
    hide_non_timestamp_comments: false,
    hide_comment_usernames: false,
    hide_comment_avatars: false,
    hide_comment_replies: false,
    hide_comment_upvotes: false,
    comments_sort_newest: false,

    // --- E. Search & Channel ---
    hide_search_suggestions: false,
    hide_search_promoted: false,
    hide_search_shorts: false,
    hide_search_description: false,
    hide_search_extra_shelves: false,
    disable_search_hover_slideshow: false,
    disable_search_infinite_scroll: false,

    disable_channel_autoplay: false,
    hide_channel_for_you: false,
    reverse_channel_videos: false,
    channel_grid_columns: 'default', // 'default' | '3' | '4' | '5' | '6' | '7' | '8'

    // --- F. Subscriptions & Folders ---
    hide_sub_shorts: false,
    hide_sub_most_relevant: false,
    hide_sub_live: false,
    hide_sub_upcoming: false,
    hide_sub_premiere: false,
    hide_sub_vods: false,

    folders_enabled: true,
    folders_sidebar_position: 'above', // 'above' | 'replace' | 'hidden'
    sidebar_folders_position: 'above_subscriptions', // 'top' | 'above_subscriptions' | 'bottom'
    folders_hide_assigned_in_main_sidebar: false,
    folders_default_sub_folder: '__all__',
    folders_card_icon_position: 'meta', // 'meta' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'
    folders: [],

    // --- G. Redirects, Other & Productivity ---
    redirect_shorts_to_watch: false,
    redirect_homepage: 'off', // 'off' | 'subscriptions' | 'shorts' | 'library' | 'playlists' | 'history' | 'watch_later' | 'liked_videos' | 'downloads'

    hide_playlist_suggestions: false,
    hide_notification_bell: false,
    autofocus_search: false,
    hide_context_boxes: false,
    grayscale_mode: false,
    theme_oled_black: false,
    custom_css_enabled: false,
    custom_css: '',

    // Kilit & Zamanlama & Süre Takibi
    lock_mode: 'off', // 'off' | 'countdown' | 'code' | 'password'
    lock_password_hash: '',

    schedule_enabled: false,
    schedule_days: [1, 2, 3, 4, 5], // 0=Pazar .. 6=Cumartesi
    schedule_start: '09:00',
    schedule_end: '18:00',
    schedule_lock_power: false,

    watch_time_enabled: true,
    watch_time_limit_minutes: 0, // 0 = sınırsız
    watch_time_today_seconds: 0,
    watch_time_date: '',
    watch_tracking_enabled: true,
    watch_track_background: false,
    watch_sleep_enabled: false,
    watch_sleep_start: '00:30',
    watch_sleep_end: '07:00',
    watch_stats_v1: { version: 1, days: {} },

    custom_profile_snapshot: null,
    storage_schema_version: 1,
  };

  /**
   * Hızlı Profiller (Odak / Normal).
   * "custom" profili kullanıcının kendi anlık ayarlarını korur.
   */
  const PROFILES = {
    normal: {
      hide_all_shorts: false,
      hide_homepage: false,
      hide_sidebar_suggestions: false,
      hide_end_of_video: false,
      hide_all_comments: false,
      disable_autoplay: false,
      search_engine_mode: false,
      grayscale_mode: false,
      hide_notification_bell: false,
    },
    focus: {
      hide_all_shorts: true,
      hide_homepage: true,
      reveal_homepage: true,
      hide_sidebar_suggestions: true,
      reveal_sidebar_suggestions: true,
      hide_end_of_video: true,
      hide_all_comments: true,
      disable_autoplay: true,
      hide_notification_bell: true,
      hide_search_shorts: true,
      hide_search_extra_shelves: true,
      hide_playables: true,
      disable_play_on_hover: true,
      redirect_shorts_to_watch: true,
    },
  };

  DeepYt.DEFAULT_SETTINGS = DEFAULT_SETTINGS;
  DeepYt.PRIVATE_STORAGE_KEYS = PRIVATE_STORAGE_KEYS;
  DeepYt.PROFILES = PROFILES;
  DeepYt.FOLDER_COLORS = FOLDER_COLORS;
  DeepYt.FOLDER_ICONS = FOLDER_ICONS;
  DeepYt.createFolderTemplate = createFolderTemplate;
  DeepYt.suggestFolderIcon = suggestFolderIcon;
})(globalThis);
