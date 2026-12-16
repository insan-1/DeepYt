# DeepYt — Mimari Doküman (ARCHITECTURE.md)

**DeepYt**, Zen Browser / Firefox (Gecko, `>= 121.0`) için geliştirilen %100 ücretsiz, açık kaynak, sıfır telemetrili YouTube modifikasyon ve abonelik klasörleme eklentisidir.

## 1. Temel Tasarım İlkeleri
- **Manifest V3 (Firefox/Gecko Native):** `browser_specific_settings.gecko.id = "deepyt@local"`, `strict_min_version = "121.0"`.
- **Sıfır FOUC (`document_start`):** `src/styles/hide-rules.css` ve `src/content/core/bootstrap.js` sayfa henüz çizilmeden (`run_at: "document_start"`) yüklenir. `browser.storage.local` üzerinden okunan görsel/gizleme ayarları anında `<html>` kök elemanına `data-dyt-<ayar>="<deger>"` olarak basılır.
- **Saf CSS Önceliği:** Mümkün olan tüm gizleme, bulanıklaştırma, küçültme, grid sütun sayısı ve düzen kuralları saf CSS ile `html[data-dyt-global_enable="true"][data-dyt-...]` seçicileri üzerinden uygulanır.
- **Tek Optimize Gözlemci (Single Observer + SPA Router):** Dinamik DOM işaretlemeleri, filtreler ve klasör arayüzü tek bir `requestAnimationFrame`/debounce destekli `MutationObserver` ve YouTube SPA olayları (`yt-navigate-finish`, `yt-page-data-updated`, `popstate`) üzerinden koordine edilir.
- **Çok Dilli Eşleşme (TR + EN):** Metin tabanlı tespitler (Shorts, Canlı/Live, Yaklaşan/Upcoming, İlk Gösterim/Premiere, En Alakalı/Most relevant, Sizin İçin/For You, İzlemeye devam ediyor musunuz? vb.) merkezi `src/shared/i18n.js` sözlükleriyle hem Türkçe hem İngilizce YouTube arayüzünü destekler.
- **Sıfır Telemetri & Yerel Gizlilik:** Harici sunucu, lisans kontrolü, analitik veya API anahtarı yoktur. Hassas/büyük veriler (`lock_password_hash`, `folders`, `blocked_keywords`, `blocked_channels`, `watch_time_log`) asla `<html>` attribute olarak yansıtılmaz.

## 2. Klasör Yapısı

```text
DeepYt/
├── .gitignore                         # node_modules, _reference, web-ext-artifacts dışlanır
├── ARCHITECTURE.md                    # Bu mimari belge
├── manifest.json                      # MV3 Gecko eklenti bildirimi
├── package.json                       # web-ext scriptleri (test:zen, lint, build)
├── test-zen.bat                       # Zen Browser hot-reload başlatıcı
├── assets/
│   └── icons/                         # 16/32/48/128 PNG ikonlar ve logo.svg
└── src/
    ├── background/
    │   └── service-worker.js          # MV3 event page: zamanlama (alarms), günlük süre sıfırlama, rozet
    ├── shared/
    │   ├── browser-api.js             # Tarayıcılar arası ortak WebExtension API sarmalayıcısı (browser || chrome)
    │   ├── defaults.js                # Tüm varsayılan ayarlar, hızlı profiller, klasör şeması, gizli anahtarlar
    │   ├── i18n.js                    # TR + EN arayüz metinleri ve YouTube DOM eşleşme listeleri
    │   └── storage.js                 # browser.storage.local yardımcısı, JSON import/export, SHA-256
    ├── styles/
    │   ├── hide-rules.css             # document_start saf CSS gizleme ve düzen kuralları
    │   └── ui-overlays.css            # Reveal kutuları, klasör çip barı, sol menü klasörleri, hover/modal stilleri
    ├── content/
    │   ├── core/
    │   │   ├── page-context.js        # URL/sayfa türü algılayıcı (home, watch, search, channel, subs, channels, shorts)
    │   │   ├── bootstrap.js           # document_start storage okuyucu -> html[data-dyt-*] senkronizasyonu
    │   │   └── observer.js            # Tek optimize MutationObserver + YouTube SPA olay yönlendiricisi
    │   ├── modules/
    │   │   ├── redirects.js           # Shorts -> /watch?v=, Ana Sayfa -> Abonelikler / Daha Sonra İzle / Kitaplık
    │   │   ├── dom-markers.js         # Dinamik öğe işaretleyici (Shorts, Playables, TR+EN raflar, rozetler, yorum zaman damgası)
    │   │   ├── filters.js             # Engelli kelimeler/Regex, Kanal Engelleme (+ hover butonu), Üyelere Özel, İzlenenler (%80+)
    │   │   ├── clickbait.js           # BÜYÜK HARF başlık düzeltme, gerçek video karesi (hq1/hq2) kapak değişimi
    │   │   ├── ads.js                 # Reklam hızlandırma (sessize al + 16x + Skip tıkla + eski durum geri yükle)
    │   │   ├── player-ux.js           # Oynatıcı güç araçları (kalite, hız, Web Audio %300 ses, dublaj/orijinal ses, PNG ekran görüntüsü, A-B döngü, autoplay/ambient/theater/desc)
    │   │   ├── reveal-boxes.js        # Ana sayfa, yan menü ve video sonu "Önerileri Göster" kutuları
    │   │   ├── productivity.js        # Zamanlama (schedule) kontrolü, günlük izleme süresi takibi/limiti, arama odaklama
    │   │   └── folders.js             # Yerel Abonelik Klasörleme (çip barı, sol menü, hover popover, /feed/channels toplu atama)
    │   └── main.js                    # Content script orkestratörü
    └── popup/
        ├── popup.html                 # 620x500px popup arayüz iskeleti
        ├── popup.css                  # Dark/Light tema değişkenleri ve düzen
        └── popup.js                   # Sekmeler, anlık arama, profiller, klasör yönetimi, kilit/zamanlama, import/export
```

## 3. Veri Akışı ve Depolama Şeması (`browser.storage.local`)
- **Düz Ayar Anahtarları:** Her özellik kendi anahtarıyla (`hide_all_shorts`, `hide_homepage`, `custom_grid_columns`, `default_quality`, `volume_boost_level` vb.) saklanır; varsayılanlar `src/shared/defaults.js` içindeki `DEFAULT_SETTINGS` nesnesinde tanımlıdır.
- **HTML Attribute Yansıtma (`data-dyt-*`):**
  - `PRIVATE_STORAGE_KEYS` dışındaki ilkel (boolean, string, number) ayarlar `html.setAttribute('data-dyt-' + key, String(value))` şeklinde yazılır.
  - `browser.storage.onChanged` dinleyicisi sayesinde popup'tan yapılan her değişiklik sayfa yenilemeden anında uygulanır.
- **Abonelik Klasörleme Şeması (`folders`):**
  ```json
  {
    "id": "fld_oyun_1",
    "name": "Oyun",
    "icon": "🔥",
    "color": "#ff6b6b",
    "order": 0,
    "pinned": true,
    "collapsed": false,
    "hideShorts": false,
    "channels": [
      { "handle": "@ornek", "channelId": "UC...", "name": "Örnek Kanal", "avatar": "https://..." }
    ]
  }
  ```
  - Bir kanal birden fazla klasörde bulunabilir; eşleştirme öncelikle `handle` (küçük harf normalize), yoksa `channelId`, son çare `name` üzerinden yapılır.
  - URL desteği: `/feed/subscriptions?dyt_folder=<id>` (`__all__` veya `__uncategorized__` dahil).
- **Hızlı Profiller:** `focus` (Odak), `normal` (Normal) ve `custom` (Özel). Profil değiştiğinde ilgili ayar kümesi tek işlemde güncellenir.
- **Kilit ve Zamanlama:**
  - `lock_mode`: `'off' | 'countdown' | 'code' | 'password'` (şifre yerel `SHA-256` özetiyle `lock_password_hash` içinde tutulur).
  - `schedule`: aktif günler (`0–6`), başlangıç/bitiş saatleri ve zamanlama aktifken güç butonunu kilitleme seçeneği.
  - `watch_time`: günlük izlenen saniye, tarih (`YYYY-MM-DD`) ve opsiyonel günlük limit (dakika).

## 4. YouTube DOM/CSS Seçici Referansı
`_reference/rein-source` incelemesinden doğrulanan temel YouTube masaüstü seçici desenleri (yalnızca DOM/CSS referansı, lisans/giriş kodları hariç):
- **Ana Sayfa & Grid:** `ytd-browse[page-subtype="home"]`, `ytd-rich-grid-renderer`, `ytd-rich-item-renderer`, `ytd-rich-section-renderer`, `ytd-continuation-item-renderer`.
- **Shorts & Playables:** `ytd-reel-shelf-renderer`, `grid-shelf-view-model.ytGridShelfViewModelHost`, `ytm-shorts-lockup-view-model`, `a[title="Shorts"]`, `ytd-mini-guide-entry-renderer`.
- **Sol Menü:** `tp-yt-app-drawer#guide`, `ytd-mini-guide-renderer`, `ytd-guide-section-renderer:has(...)`, `#guide-renderer > div#footer`.
- **Oynatıcı & Yan Menü:** `ytd-watch-flexy`, `#movie_player`, `#secondary`, `#related`, `.html5-endscreen`, `.ytp-ce-element`, `.ytp-pause-overlay`, `ytd-watch-metadata`, `#comments`, `ytd-comment-thread-renderer`.
- **Video Kartı & Arama:** `ytd-rich-item-renderer`, `yt-lockup-view-model`, `ytd-video-renderer`, `ytd-grid-video-renderer`, `ytd-search-pyv-renderer`, `ytd-shelf-renderer`, `ytd-thumbnail`, `yt-thumbnail-view-model`.
- **Abonelikler & Kanallar:** `/feed/subscriptions` (`ytd-browse[page-subtype="subscriptions"]`), `/feed/channels` (`ytd-channel-renderer`).

## 5. Faz Planı
- **Faz 1 (Tamamlandı):** Referans seçici incelemesi, `ARCHITECTURE.md`, `manifest.json`, `defaults.js`, `i18n.js`, temel klasör ve iskelet dosyaları.
- **Faz 2:** `bootstrap.js` + `hide-rules.css` (sıfır FOUC saf CSS kuralları).
- **Faz 3:** Dinamik JS modülleri (`observer.js`, `redirects.js`, `ads.js`, `filters.js`, `clickbait.js`, `player-ux.js`, `reveal-boxes.js`, `dom-markers.js`, `productivity.js`).
- **Faz 4:** Abonelik Klasörleme sistemi (`folders.js` + `ui-overlays.css`).
- **Faz 5:** 620x500px Popup arayüzü (`popup.html/css/js`) + `web-ext lint` ve paket doğrulaması.

## 6. Chromium (Chrome / Brave / Edge) Sürüm Planı
- Tüm WebExtension API çağrıları `src/shared/browser-api.js` (`DeepYt.extApi = globalThis.browser || globalThis.chrome`) üzerinden geçer.
- Firefox/Gecko'ya özgü alanlar (`browser_specific_settings`, `data_collection_permissions`) yalnızca kök `manifest.json` dosyasında izole tutulur.
- İleride Chromium paketlemesi için `background.scripts` yerine `background.service_worker` kullanan ve Gecko bloklarını içermeyen `manifest.chrome.json` + `npm run build:chrome` (hedef `dist/chrome/` ve `web-ext-artifacts/deepyt-chrome-*.zip`) betiği eklenecektir.
