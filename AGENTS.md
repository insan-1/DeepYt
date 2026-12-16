# AGENTS.md

## Uyulması Zorunlu Kısıtlar
- **MV3 CSP & Sıfır Harici İstek:** `innerHTML`, `eval`, `new Function`, inline event handler ve uzak kaynak/telemetri/analitik isteği kesinlikle yasaktır. Tüm DOM oluşturma `createElement` + `textContent` ile yapılmalıdır.
- **Chromium/Firefox API İzolasyonu:** Tüm WebExtension API çağrıları `src/shared/browser-api.js` (`DeepYt.extApi`) üzerinden geçmelidir; doğrudan `browser.*` veya `chrome.*` kullanma. Firefox'a özel `browser_specific_settings` ve `data_collection_permissions` alanlarını yalnızca kök `manifest.json` içinde tut.
- **Sabit Eklenti Kimliği (`gecko.id`):** `manifest.json` içindeki `browser_specific_settings.gecko.id` (`deepyt@local`) **ASLA değiştirilmemelidir**. Bu kimlik değişirse Firefox/Zen eklentiyi yeni bir eklenti olarak görür ve kullanıcının tüm `storage.local` verilerini (klasörler, ayarlar, filtreler) sıfırlar.
- **`PRIVATE_STORAGE_KEYS` Kuralı:** `lock_password_hash`, `blocked_keywords`, `blocked_channels`, `folders`, `schedule_*`, `watch_time_*`, `custom_profile_snapshot`, `custom_css` anahtarları asla `<html>` üzerine `data-dyt-*` özniteliği olarak yansıtılmamalıdır.
- **Yedek Şeması Geriye Uyumluluğu:** `src/shared/storage.js` içindeki 3 modlu JSON Import (`settings`, `folders`, `full`), hem `deepyt-*` hem de eski `derinyt-*` şema adlarını kabul etmeye devam etmeli ve `folders` şema alanlarını (`id`, `name`, `icon`, `customIcon`, `color`, `order`, `pinned`, `collapsed`, `hideShorts`, `channels`) kırmamalıdır.
- **İzolasyon Yasağı:** `_reference/**`, `node_modules/**`, `tests/**`, `scripts/**`, `dist/**`, `web-ext-artifacts/**`, kök görseller (`*.jpeg`, `*.jpg`, `*.png`) ve kök rapor dosyaları üretim paketine ve `web-ext lint` kapsamına asla dahil edilmemelidir.

## Bitirmeden Önce Doğrulama
Her değişiklikten sonra şu sırayla çalıştır ve tamamını `0 errors, 0 warnings` ile geçir:
1. `npm test` (`node --test tests/*.test.js`)
2. `npm run lint` (`web-ext lint`)
3. `npm run build` (`web-ext build --overwrite-dest` -> `web-ext-artifacts/deepyt-*.zip`)

## Repoya Özel Kurallar
- **Sıfır-FOUC Akışı (`document_start`):** Tüm görsel gizleme ve düzen kuralları `%100 saf CSS` ile `src/styles/hide-rules.css` içinde `html[data-dyt-global_enable="true"][data-dyt-<ayar>="<deger>"]` seçicisiyle yazılmalıdır. Yeni `scroll` dinleyicisi veya gereksiz `setInterval` ekleme.
- **Hibrit CSS + `inert` Kaldırma (`.remove()` Yasağı):** Statik YouTube/Polymer düğümlerini DOM'dan `.remove()` ile silme (ayar kapatıldığında F5 olmadan geri dönmelidir). Dinamik kartları gizlerken `data-dyt-blocked="true"` / `data-dyt-folder-hidden="true"` ile birlikte `el.inert = true` (açıldığında `false`) uygula ve içindeki `<video>` öğelerini `pause()` + `preload = 'none'` ile durdur.
- **0ms Senkron Filtre vs. Idle Batching:** Yeni eklenen düğümleri anında gizlemek gereken filtreler `DeepYt.observer.registerSync` ile 0ms senkron çalışır; diğer tüm DOM taramaları 250ms debounce + `requestIdleCallback` hattında `DeepYt.observer.register` üzerinden çalışmalıdır.
- **Self-Mutation Koruması:** Eklentinin enjekte ettiği her DOM düğümünde `dyt-` öneki (`id` veya `class`) bulunmalıdır; `observer.js` içindeki `isOwnDytNode` bunu kullanarak kendi mutasyonlarını yoksayar.
- **Double-Render Koruması:** Yerel klasör yazımlarında (`folders.js`) `storage.set` öncesi `markLocalFolderWrite()` çağrılır; `observer.js` bunu `DeepYt.consumeLocalFolderWrite()` ile tüketip gereksiz tam yeniden çizimi engeller.

## Kritik Konumlar
- `src/shared/browser-api.js` — `DeepYt.extApi` ortak API katmanı (manifest ve `popup.html` içinde her zaman ilk yüklenen betik olmalı).
- `src/shared/defaults.js` — `DEFAULT_SETTINGS`, `PRIVATE_STORAGE_KEYS`, `PROFILES` ve `createFolderTemplate`.
- `src/shared/storage.js` — 3 modlu JSON Export/Import, `ACCEPTED_SCHEMAS` (legacy `derinyt-*` desteği) ve `sha256`.
- `src/content/core/bootstrap.js` & `src/styles/hide-rules.css` — `document_start` sıfır-FOUC attribute senkronizasyonu ve saf CSS gizleme motoru.
- `src/content/core/observer.js` — Tek `MutationObserver` + SPA olay yönlendiricisi (`register` / `registerSync`).
- `src/content/modules/filters.js` — 0ms senkron `filterNode`, kelime/Regex ve kanal engelleme, `inert` + `<video>` durdurma.
- `src/content/modules/folders.js` — Yerel abonelik klasörleme, mikro DOM güncellemesi, sağ tık popover/menü ve collab ayrıştırma.

## Değişiklik Güvenliği Kuralları
- Yeni bir ayar eklerken 3 yeri eşzamanlı güncelle: `src/shared/defaults.js` (`DEFAULT_SETTINGS`), `src/styles/hide-rules.css` (veya ilgili JS modülü) ve `src/popup/popup.js` (`SETTINGS_SCHEMA`, TR+EN).
- CSS gizleme seçicilerinde kırılgan `:nth-of-type` yerine `href`, `id`, özel YouTube etiketi veya TR+EN `title`/`aria-label` hedefle.
- `#dismissible` hedefleyen promo/banner kurallarını daima ilgili promo renderer (`ytd-banner-promo-renderer` vb.) ile sınırla; genel `#dismissible` gizlemesi normal video kartlarını bozar.
- `data-dyt-*` ve `dyt-*` öneklerini koru; marka değişikliğinde bu önekleri değiştirme.

## Bilinen Tuzaklar
- **Popover / Bağlam Menüsü `AbortController` Singleton:** `folders.js` içinde yeni popover veya sağ tık menüsü açmadan önce daima `closePopover()` / `closeContextMenu()` çağrılmalı ve global `pointerdown`/`keydown`/`scroll` dinleyicileri tek bir `AbortController.signal` ile bağlanmalıdır; aksi halde dinleyici sızıntısı ve takılı kalan menüler oluşur.
- **Sol Menü `#expander-item` Sonsuz Döngüsü:** `checkSidebarExpander` içinde otomatik genişletme tıklaması `subsSection.dataset.dytAutoExpanded !== '1'` bayrağı ile tek seferlik kilitlenmiştir; bu kilidi kaldırmak sonsuz tıklama/mutasyon döngüsüne yol açar.
- **Kapak İkon / SponsorBlock Çakışması:** Klasör kart ikonu varsayılanı `'meta'` (kart altı / kanal yanı) konumudur; kapak köşesi konumları YouTube süre/izleme rozetleri ve SponsorBlock katmanlarıyla çakışabilir.
- **TR + EN DOM Seçicileri & Türkçe Büyük/Küçük Harf:** YouTube metin eşleştirmeleri `toLocaleLowerCase('tr-TR')` kullanır (`I` -> `ı`, `İ` -> `i`); İngilizce büyük harfli kelimelerde (`SPOILER` -> `spoıler`) Türkçe locale farkını göz önünde bulundur ve TR+EN etiketleri `src/shared/i18n.js` içinde birlikte tut.
- **`dyt-` Sınıf İzolasyonu:** YouTube'un kendi sınıflarını değiştirmek yerine eklenti stillerini `.dyt-*` altında izole et; aksi halde `isOwnDytNode` çalışmaz ve observer kendini tetikler.
