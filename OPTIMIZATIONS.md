### 1) Optimizasyon Özeti

**Genel Sağlık Özeti:** DeepYt, görsel gizlemenin büyük kısmını `document_start` aşamasında saf CSS (`hide-rules.css`) ile çözerek ve tek bir debounced `MutationObserver` (`observer.js`) kullanarak sağlam bir temel performans mimarisine sahiptir. Ancak dinamik JS modüllerinde (özellikle `/watch` sayfasında `player-ux.js`, abonelik akışında `folders.js` ve tüm sekmelerde çalışan `productivity.js`) her mutasyon veya saniye tikinde tekrarlanan DOM yıkım/yeniden oluşturma, önbelleksiz tam sayfa taramaları, zorunlu eşzamanlı düzen hesaplamaları (forced synchronous reflow) ve çoklu sekme `storage.local` yazma yarışları tespit edilmiştir.

**En Yüksek Etkili İlk 3 İyileştirme:**
1. `src/content/modules/player-ux.js` içindeki `renderControlBar` fonksiyonuna imza/durum önbelleği (dirty check) eklemek; her observer döngüsünde butonların silinip yeniden yaratılmasını durdurmak.
2. `src/content/modules/folders.js` içindeki `applyFolderFilter` ve `src/content/modules/dom-markers.js` içindeki `markSections` taramalarını `WeakSet` + indeksli `Set`/`Map` lookup yapısına geçirerek uzun kaydırma (100+ abonelik / 500+ kart) senaryosunda O(N×M) CPU maliyetini O(N)'e düşürmek.
3. `src/content/modules/productivity.js` içindeki sürekli çalışan 1 saniyelik `setInterval` + 5 saniyede bir `storage.local` okuma/yazma döngüsünü yalnızca video oynatılırken ve sekme görünürken tetiklenen olay güdümlü (event-driven) modele geçirmek.

**Değişiklik Yapılmazsa En Büyük Risk:** Uzun süre açık kalan `/watch` ve `/feed/subscriptions` sekmelerinde (özellikle 100+ abonelik ve sonsuz kaydırma ile) main-thread duraksamaları (60 FPS altına düşüş), çoklu sekmede `watch_time_today_seconds` veri kaybı ve karmaşık kullanıcı Regex ifadelerinde sekme donması (ReDoS).

---

### 2) Bulgular (Önceliklendirilmiş)

#### Bulgu 1: Her Observer Döngüsünde Oynatıcı Kontrol Çubuğunun Yıkılıp Yeniden Oluşturulması
- **Başlık:** `renderControlBar` Her Mutasyonda DOM Düğümlerini Silip Yeniden Yaratıyor
- **Kategori:** Frontend-DOM / CPU
- **Önem Derecesi:** High
- **Etki Alanı:** `/watch` sayfasında oynatıcı akıcılığı, GC baskısı ve yorum/sohbet akarken kare hızı (FPS)
- **Kanıt:** `src/content/modules/player-ux.js` (`renderControlBar`, satır 547–580; `run`, satır 716–720)
- **Neden Verimsiz:** `run()` her observer tetiklenmesinde `renderControlBar(player, video, cfg)` çağırır. `renderControlBar` ise durum değişmemiş olsa bile `rightControls.querySelectorAll('.dyt-player-bar-btn-in').forEach(el => el.remove())` veya `underBar.textContent = ''` çalıştırıp tüm butonları ve `click` dinleyicilerini sıfırdan oluşturur.
- **Önerilen Düzeltme:** Gösterilen butonların durumundan oluşan bir imza (signature: konum + aktif bayraklar + `loopA`/`loopB`/`video.loop`/`videoFlipped`/`volume_boost_level`/`playbackRate`) tut; imza değişmedikçe DOM'a dokunma.
- **Ödünleşimler / Riskler:** Oynatıcı DOM'u YouTube SPA tarafından yeniden yaratıldığında `underBar.isConnected` kontrolü eklenmezse çubuk kaybolabilir; `isConnected` kontrolü ile risk sıfırlanır.
- **Tahmini Etki:** `/watch` sayfasında canlı sohbet veya yorum yüklenirken gereksiz DOM tahsisinin ve stil yeniden hesaplamasının %70–85 azalması (olasılıkla / likely; DevTools Performance panelinde DOM node allocation ile doğrulanmalı).
- **Kaldırma Güvenliği:** Safe
- **Yeniden Kullanım Kapsamı:** local file (`player-ux.js`)

#### Bulgu 2: Abonelik Filtreleme ve `dom-markers` Tarama Döngülerinde O(N×M) Tekrarlı DOM Sorguları
- **Başlık:** `applyFolderFilter` ve `markSections` Her Mutasyonda Tüm Kartları ve Rafları Sıfırdan Tarıyor
- **Kategori:** Algorithm / Frontend-DOM
- **Önem Derecesi:** High
- **Etki Alanı:** 100+ abonelik ve uzun kaydırma sonrası `/feed/subscriptions`, ana sayfa ve arama sayfaları
- **Kanıt:** `src/content/modules/folders.js` (`applyFolderFilter`, satır 1025–1076; `extractChannelsFromEl`, satır 155–221; `findFoldersForChannels`, satır 140–143) ve `src/content/modules/dom-markers.js` (`markSections`, satır 110–175)
- **Neden Verimsiz:** `applyFolderFilter`, aktif klasör değişmemiş olsa bile her observer döngüsünde sayfadaki tüm video kartlarını (`querySelectorAll`) tekrar dolaşır, her kart için `extractChannelsFromEl` (içinde 3 ayrı `querySelectorAll` ve `splitCollabNames`) çalıştırır ve tüm klasör/kanal listesinde doğrusal (`some`/`filter`) arama yapar. Benzer şekilde `dom-markers.js` içindeki `markSections` `WeakSet` kullanmadan tüm `ytd-rich-section-renderer` ve `ytd-comment-thread-renderer` öğelerini her seferinde yeniden tarar.
- **Önerilen Düzeltme:** (1) `folders` değiştiğinde her klasör için `Set<channelKey>` ve tüm klasörlenmiş kanallar için tek bir `Set<channelKey>` önbelleği kur (O(1) lookup). (2) `applyFolderFilter` için `WeakMap<Element, string[]>` (çıkarılan kanal anahtarları) ve `lastAppliedFolderId` bazlı `WeakSet` kullan. (3) `markSections` için işlenmiş bölüm/yorum `WeakSet`'i ekle.
- **Ödünleşimler / Riskler:** YouTube Polymer kartları DOM düğümünü geri dönüştürüp farklı video yüklerse `WeakMap` bayatlayabilir; bu nedenle kartın ilk `a[href]` değeri ile hafif bir doğrulama veya `yt-navigate-finish` / `force` anında önbellek temizliği gerekir.
- **Tahmini Etki:** 300+ kartlık abonelik akışında mutasyon başı JS süresinin ~15–40ms bandından <2ms bandına inmesi (olasılıkla / likely; DevTools Flamechart ile ölçülmeli).
- **Kaldırma Güvenliği:** Safe
- **Yeniden Kullanım Kapsamı:** module (`folders.js`, `dom-markers.js`)

#### Bulgu 3: 0ms Senkron Filtre Hattında Sınırsız Kullanıcı Regex'i (ReDoS Riski)
- **Başlık:** `compileKeywords` ve `evaluateCard` Kötü Amaçlı / Geri İzlemeli Regex'lere Karşı Korumasız
- **Kategori:** Reliability / CPU
- **Önem Derecesi:** High
- **Etki Alanı:** `MutationObserver` senkron geri çağrısı (`registerSync`) — main thread tamamen kilitlenebilir
- **Kanıt:** `src/content/modules/filters.js` (`compileKeywords`, satır 66–92; `evaluateCard`, satır 255–257; `filterNode`, satır 282–326)
- **Neden Verimsiz:** `filterNode`, `MutationObserver` callback'i içinde her eklenen düğüm için senkron (0ms) çalışır. Kullanıcının veya içe aktarılan bir JSON yedeğinin içerdiği iç içe nicelendirmeli bir regex (ör. `/(a+)+$/i`) uzun video başlıklarında üstel zaman (catastrophic backtracking) tüketerek sekmeyi dondurabilir.
- **Önerilen Düzeltme:** Regex desenlerine uzunluk sınırı (ör. max 200 karakter), tehlikeli iç içe nicelendirici (nested quantifier) ön reddi ve `blocked_keywords` liste boyutu üst sınırı uygula.
- **Ödünleşimler / Riskler:** Çok karmaşık meşru regex desenleri reddedilebilir; kullanıcıya popup kaydı sırasında anlaşılır uyarı gösterilmelidir.
- **Tahmini Etki:** Kötü/hatalı regex ile main-thread donma riskinin ortadan kalkması.
- **Kaldırma Güvenliği:** Safe
- **Yeniden Kullanım Kapsamı:** module (`filters.js`, `storage.js`)

#### Bulgu 4: Sürekli Çalışan 1 Saniyelik `setInterval` ve Çoklu Sekme `storage.local` Yarışı
- **Başlık:** `productivity.js` İzleme Süresi Sayacı Özelliği Kapalıyken Bile Tikliyor ve Çoklu Sekmede Yarış Üretiyor
- **Kategori:** I/O / Concurrency / Cost
- **Önem Derecesi:** Medium
- **Etki Alanı:** Arka plan CPU uyanmaları, disk/IndexedDB I/O ve günlük izleme süresi doğruluğu
- **Kanıt:** `src/content/modules/productivity.js` (`startWatchTimer`, satır 119–135; `flushWatchTime`, satır 100–117)
- **Neden Verimsiz:** `startWatchTimer()` `watch_time_enabled === false` olsa bile her YouTube sekmesinde 1000ms'lik `setInterval` başlatır ve asla durdurmaz. Ayrıca her 5 saniyede bir `storage.get` -> `storage.set` döngüsü tüm açık sekmelerde `storage.onChanged` tetikler (`observer.js` -> `runAll('storage-change')` tüm modülleri çalıştırır!). İki sekme eşzamanlı flush yaparsa son yazan diğerinin saniyesini ezer.
- **Önerilen Düzeltme:** `watch_time_enabled === false` iken timer'ı `clearInterval` ile kapat; flush aralığını 15–30 saniyeye çıkar; `observer.js` içinde yalnızca `watch_time_today_seconds` değiştiğinde ağır DOM modüllerini (`domMarkers`, `filters`, `folders`, `clickbait`) tetikleme (erken çıkış).
- **Ödünleşimler / Riskler:** Sekme ani çökerse son 15–30 saniyelik sayaç kaybolabilir (`visibilitychange` hidden anında flush bunu minimize eder).
- **Tahmini Etki:** Her 5 saniyede bir tüm YouTube sekmelerinde tetiklenen gereksiz tam `runAll` döngülerinin tamamen kesilmesi.
- **Kaldırma Güvenliği:** Safe
- **Yeniden Kullanım Kapsamı:** extension-wide (`productivity.js`, `observer.js`)

#### Bulgu 5: Kart Döngüleri İçinde Zorunlu Eşzamanlı Düzen Hesaplaması (Forced Synchronous Reflow)
- **Başlık:** `getComputedStyle(card).position` ve `offsetParent` Döngü İçinde Layout Thrashing Oluşturuyor
- **Kategori:** Frontend-DOM / CPU
- **Önem Derecesi:** Medium
- **Etki Alanı:** İlk yükleme ve sonsuz kaydırmada yeni video kartları eklendiğinde 60 FPS akıcılık
- **Kanıt:** `src/content/modules/filters.js` (`ensureBlockButton`, satır 361–363), `src/content/modules/folders.js` (`injectAssignButtons`, satır 834–836), `src/content/modules/ads.js` (satır 26)
- **Neden Verimsiz:** Kart döngüsü içinde `getComputedStyle(card).position` (okuma) hemen ardından `card.style.position = 'relative'` ve `appendChild` (yazma) yapılması, tarayıcıyı her kart için zorunlu eşzamanlı düzen (forced reflow) hesaplamasına zorlar.
- **Önerilen Düzeltme:** `getComputedStyle` çağırmak yerine kartlara bir CSS sınıfı (`.dyt-pos-rel { position: relative; }`) ekle veya `ui-overlays.css` içinde ilgili YouTube kart etiketlerine doğrudan `position: relative;` tanımla.
- **Ödünleşimler / Riskler:** YouTube'un `position: absolute/fixed` kullanan özel bir kartında üstüne yazma riskini önlemek için `:where(...)` ile düşük özgüllük kullanılmalı.
- **Tahmini Etki:** 30–60 yeni kart eklenirken reflow sayısının N'den 1'e düşmesi.
- **Kaldırma Güvenliği:** Safe
- **Yeniden Kullanım Kapsamı:** extension-wide (`filters.js`, `folders.js`, `ui-overlays.css`)

#### Bulgu 6: Temizlenmeyen Olay Dinleyicileri ve `AudioContext` / `BroadcastChannel` Yaşam Döngüsü
- **Başlık:** Geri Dönüştürülen Polymer Kartlarında Biriken Dinleyiciler ve Kapanmayan `AudioContext`
- **Kategori:** Memory / Reliability
- **Önem Derecesi:** Medium
- **Etki Alanı:** Uzun süreli YouTube oturumlarında bellek tüketimi ve ses kaynağı sızıntısı
- **Kanıt:** `src/content/modules/player-ux.js` (`applyVolumeBoost`, satır 92–118; `bindWheelControls`, satır 227–236; `broadcastCh`, satır 18–25), `src/content/modules/filters.js` (satır 391–402), `src/content/modules/folders.js` (satır 841–856)
- **Neden Verimsiz:** (1) `bindWheelControls` her yeni `player` düğümünde `global.addEventListener('mouseup', ...)` ekler ve eski dinleyiciyi kaldırmaz. (2) `volume_boost_level` tekrar 100%'e indirilse bile `AudioContext` açık kalır. (3) Hover butonları (`dyt-hover-block-btn`, `dyt-folder-card-btn`) için her karta JS `mouseenter`/`mouseleave` dinleyicisi bağlanır; oysa saf CSS `:hover` ile sıfır JS bellek maliyetiyle aynı davranış sağlanabilir.
- **Önerilen Düzeltme:** Hover görünürlüğünü saf CSS (`:hover > .dyt-hover-block-btn { display: flex; }`) ile çöz; `global` `mouseup` dinleyicisini modül düzeyinde tek sefer bağla; `pagehide` anında `broadcastCh.close()` ve `miniObserver.disconnect()` çağır.
- **Ödünleşimler / Riskler:** CSS `:hover` davranışı dokunmatik cihazlarda hafif farklılık gösterebilir (masaüstü Zen/Firefox birincil hedef).
- **Tahmini Etki:** Uzun oturumlarda yüzlerce gereksiz closure/listener tahsisinin önlenmesi.
- **Kaldırma Güvenliği:** Safe
- **Yeniden Kullanım Kapsamı:** module (`player-ux.js`, `filters.js`, `folders.js`)

#### Bulgu 7: Sık `JSON.parse(JSON.stringify(...))` Kopyaları ve `customIcon` Depolama Şişmesi
- **Başlık:** Derin Kopyalama Maliyeti ve `storage.local.get(null)` + `customIcon` Veri Yükü
- **Kategori:** Memory / DB-Storage / I/O
- **Önem Derecesi:** Medium
- **Etki Alanı:** Klasör düzenleme tepki süresi, popup açılış süresi ve `storage.local` kotası
- **Kanıt:** `src/shared/storage.js` (`cloneValue`, satır 23–30; `getAll`, satır 211–214), `src/content/modules/folders.js` (satır 455, 486, 510, 523, 1224, 1531), `src/content/core/bootstrap.js` (satır 80), `src/background/service-worker.js` (satır 39)
- **Neden Verimsiz:** Her klasör açma/kapama veya kanal eklemede tüm `folders` dizisi (içindeki base64 `customIcon` string'leri dahil) `JSON.parse(JSON.stringify(...))` ile kopyalanır ve tamamı `storage.local.set` ile diske yazılır. Ayrıca `service-worker.js` her 1 dakikada bir `alarms` ile `storage.local.get(null)` çağırarak tüm `folders` ve `customIcon` verilerini belleğe çeker — oysa yalnızca 5 zamanlama/süre anahtarına ihtiyacı vardır!
- **Önerilen Düzeltme:** `service-worker.js` içinde `get(null)` yerine yalnızca gerekli 6 anahtarı (`['global_enable', 'schedule_enabled', 'schedule_days', 'schedule_start', 'schedule_end', 'watch_time_date', 'watch_time_today_seconds']`) oku; `cloneValue` için yerleşik `structuredClone` kullan; `customIcon` boyutunu (ör. max 32 KB) doğrula.
- **Ödünleşimler / Riskler:** `structuredClone` Firefox 94+ / Node 17+ destekler (hedef Gecko `>= 121.0` ile %100 uyumlu).
- **Tahmini Etki:** Arka plan servis çalışanının dakikalık I/O ve bellek kullanımında %80+ azalma.
- **Kaldırma Güvenliği:** Safe
- **Yeniden Kullanım Kapsamı:** extension-wide (`service-worker.js`, `storage.js`, `folders.js`)

#### Bulgu 8: `hide-rules.css` İçindeki Yoğun `:has()` Seçicileri
- **Başlık:** Sol Menü ve Üst Bar İçin 40+ `:has()` Seçicisinin Stil Eşleştirme Maliyeti
- **Kategori:** Frontend-DOM / CPU
- **Önem Derecesi:** Low
- **Etki Alanı:** DOM mutasyonlarında stil yeniden hesaplama (Recalculate Style) süresi
- **Kanıt:** `src/styles/hide-rules.css` (satır 19–157)
- **Neden Verimsiz:** `html[data-dyt-global_enable="true"][data-dyt-...="true"] ytd-guide-entry-renderer:has(...)` kuralları, ilgili `data-dyt-*` özniteliği `false` olduğunda kısa devre yapsa da çok sayıda tekil sol menü ayarı aynı anda açıldığında tarayıcı `:has()` bağımlılıklarını canlı DOM'da izler.
- **Önerilen Düzeltme:** `:has()` kapsamını mümkün olan yerlerde `tp-yt-app-drawer#guide` veya `ytd-mini-guide-renderer` alt ağacı ile daralt (ör. `#guide ytd-guide-entry-renderer:has(...)`).
- **Ödünleşimler / Riskler:** YouTube sol menü kapsayıcı ID'si değişirse seçici güncellemesi gerekir; ancak `#guide` yıllardır stabildir.
- **Tahmini Etki:** Çoklu sol menü filtresi aktifken stil yeniden hesaplama süresinde küçük-orta iyileşme (olasılıkla / likely; Gecko Profiler Style thread ile doğrulanmalı).
- **Kaldırma Güvenliği:** Likely Safe
- **Yeniden Kullanım Kapsamı:** local file (`hide-rules.css`)

#### Bulgu 9: Yinelenen Yardımcı Mantıklar (Kod Tekrarı)
- **Başlık:** Zamanlama, Tarih, Kanal Normalizasyonu ve Video Durdurma Yardımcıları Birden Fazla Dosyada Tekrarlanıyor
- **Kategori:** Maintainability / Build
- **Önem Derecesi:** Low
- **Etki Alanı:** Kod boyutu, bakım maliyeti ve davranış tutarsızlığı riski
- **Kanıt:**
  - Zamanlama penceresi: `src/background/service-worker.js` (`checkScheduleWindow`, satır 17–35) ile `src/content/modules/productivity.js` (`isWithinSchedule`, satır 21–39) birebir aynı.
  - Tarih string'i: `src/background/service-worker.js` (`getTodayDateString`, satır 9–15) ile `src/content/modules/productivity.js` (`todayKey`, satır 13–19) birebir aynı.
  - Video önizleme durdurma + `inert`: `src/content/modules/filters.js` (`neutralizeBlockedCard`, satır 173–186) ile `src/content/modules/folders.js` (`applyFolderFilter`, satır 1061–1071) aynı döngüyü tekrarlıyor.
  - Kanal anahtarı/normalizasyon: `src/shared/storage.js` (`channelKey`, satır 47–51) ile `src/content/modules/folders.js` (`getUniqueChannelKey`, satır 53–61).
- **Neden Verimsiz:** Aynı mantığın iki yerde tutulması hata düzeltmelerinde sapmaya (drift) yol açar.
- **Önerilen Düzeltme:** Ortak saf fonksiyonları `src/shared/` altında tek bir paylaşılan yardımcıda (`defaults.js` veya `utils.js`) birleştir.
- **Ödünleşimler / Riskler:** `manifest.json` yükleme sırasına dikkat edilmelidir.
- **Tahmini Etki:** Daha düşük bakım riski ve küçük paket küçülmesi.
- **Kaldırma Güvenliği:** Safe
- **Yeniden Kullanım Kapsamı:** extension-wide
- **Sınıflandırma:** Reuse Opportunity

#### Bulgu 10: Kullanılmayan Ayarlar, Ölü CSS/i18n Anahtarları ve İşlevsiz Bayraklar
- **Başlık:** İşlevi Olmayan Ayar Bayrakları ve Kullanılmayan i18n Dize Anahtarları
- **Kategori:** Maintainability / Cost / Build
- **Önem Derecesi:** Low
- **Etki Alanı:** Kullanıcı deneyimi (çalışmayan toggle), depolama ve kod tabanı temizliği
- **Kanıt:**
  - `disable_annotations` (`src/shared/defaults.js:143`, `src/popup/popup.js:106`): Ne `hide-rules.css` ne de `player-ux.js` içinde herhangi bir karşılığı yok.
  - `hide_playlist_suggestions` (`src/shared/defaults.js:254`, `src/styles/hide-rules.css:198`): CSS `[data-dyt-playlist-suggestions="true"]` özniteliğini bekliyor ancak hiçbir JS modülü bu özniteliği basmıyor.
  - `custom_profile_snapshot` (`src/shared/defaults.js:24, 278`): Tanımlı ve `PRIVATE_STORAGE_KEYS` içinde, ancak hiçbir dosyada okunup yazılmıyor.
  - `clickbait_decap_titles` (`src/shared/defaults.js:103`, `src/content/modules/clickbait.js:157`): Eski geriye dönük bayrak, popup'ta yok.
  - `src/shared/i18n.js` (`powerOn`, `powerOff`, `tabBasic`..`tabFocusOther`, `abLoopSetA/B/Cleared`, satır 73–93, 125–127): `popup.js` kendi `TABS` dizisini kullandığı için bu `UI_STRINGS` anahtarları hiç çağrılmıyor.
- **Neden Verimsiz:** İşlevsiz ayarlar popup'ta yer kaplar ve kullanıcıyı yanıltır; kullanılmayan dizeler bakım yükü oluşturur.
- **Önerilen Düzeltme:** `disable_annotations` ve `hide_playlist_suggestions` için eksik CSS/JS kurallarını tamamla veya kaldır; `custom_profile_snapshot` ve kullanılmayan `i18n.js` anahtarlarını temizle (`clickbait_decap_titles` eski yedek uyumluluğu için doğrulama sonrası kaldırılabilir).
- **Ödünleşimler / Riskler:** Eski yedeklerdeki `clickbait_decap_titles` kullanan kullanıcılar için kısa geçiş dönemi korunabilir.
- **Tahmini Etki:** Daha tutarlı kullanıcı arayüzü ve temiz kod tabanı.
- **Kaldırma Güvenliği:** Needs Verification
- **Yeniden Kullanım Kapsamı:** extension-wide
- **Sınıflandırma:** Dead Code

---

### 3) Hızlı Kazanımlar (Önce Yap)
1. **`player-ux.js` `renderControlBar` imza kontrolü:** ~15 satır değişiklikle `/watch` sayfasındaki sürekli DOM yıkım/yeniden oluşturmayı durdurur.
2. **`service-worker.js` `get(null)` yerine hedefli anahtar okuma:** ~3 satır değişiklikle dakikalık arka plan I/O'sunu %80+ azaltır.
3. **`observer.js` içinde `watch_time_today_seconds` filtresi:** `storage-change` olayı yalnızca süre sayacı için geldiğinde ağır modülleri atla.
4. **`filters.js` & `folders.js` `getComputedStyle` kaldırma:** `.dyt-pos-rel` CSS kuralı ile döngü içi forced reflow'u tek adımda gider.
5. **`filters.js` Regex uzunluk/karmaşıklık koruması:** ReDoS donma riskini birkaç satırla engelle.

---

### 4) Daha Derin Optimizasyonlar (Sonra Yap)
1. **`folders.js` İndeksli `Set`/`Map` Kanal Haritası + `WeakMap` Kart Önbelleği:** 100+ abonelik ve 500+ kartta O(N×M) -> O(N) geçişi.
2. **`productivity.js` Olay Güdümlü İzleme Süresi Takibi:** Sürekli `setInterval` yerine `<video>` `play`/`pause` + `visibilitychange` zaman damgası farkı (delta timestamp) ile sıfır boşta CPU.
3. **Ortak Yardımcı Modül (`src/shared/utils.js`) Birleştirme:** Yinelenen zamanlama, tarih, kanal anahtarı ve kart etkisizleştirme fonksiyonlarını tek merkezde toplama.
4. **Hover Butonlarını Saf CSS'e Taşıma:** Kart başı `mouseenter`/`mouseleave` dinleyicilerini tamamen kaldırarak bellek ayak izini düşürme.

---

### 5) Doğrulama Planı
- **Firefox / Zen DevTools Profiling Stratejisi:**
  - `about:profiling` (Gecko Profiler) veya DevTools -> Performance sekmesi ile 3 senaryo kaydet: (1) Ana Sayfa 10 ekran aşağı kaydırma, (2) `/feed/subscriptions` 100+ abonelik + aktif klasör filtresi, (3) `/watch` canlı sohbet açıkken 60 sn oynatma.
  - İzlenecek metrikler: Scripting ms/s, Layout/Reflow sayısı, Recalculate Style ms, JS Heap (GC öncesi/sonrası), Dropped Frames (hedef: 60 FPS / <16.6ms kare bütçesi).
- **Öncesi / Sonrası Benchmark Metrikleri:**
  - `renderControlBar` çağrı sayısı vs. gerçek DOM yazma sayısı (hedef: >%95 azalma).
  - 300 kartlık abonelik sayfasında `applyFolderFilter` süresi (hedef: <2ms).
  - 5 dakikalık `/watch` oturumunda `storage.local` yazma sayısı (hedef: 60 yazmadan <=10 yazmaya düşüş).
- **Doğruluk Test Vakaları:**
  - `npm test` (tüm birim testleri), `npm run lint` (`0 errors, 0 warnings`), `npm run build`.
  - Çoklu sekmede izleme süresi tutarlılığı, SPA geçişlerinde (`home` -> `watch` -> `subs` -> `watch`) kontrol çubuğu ve mini oynatıcı kararlılığı, klasör oluşturma/silme/filtreleme akışı.

---

### 6) Optimize Edilmiş Kod / Yama Örnekleri

#### Örnek 1: `service-worker.js` — Hedefli `storage.local.get` Okuması
**Değişen:** `get(null)` yerine yalnızca zamanlama ve izleme süresi için gereken 7 anahtar okunur; büyük `folders` / `customIcon` verileri her dakika belleğe yüklenmez.
```js
const PERIODIC_KEYS = [
  'global_enable',
  'schedule_enabled',
  'schedule_days',
  'schedule_start',
  'schedule_end',
  'watch_time_date',
  'watch_time_today_seconds',
];

async function runPeriodicChecks() {
  const data = await extApi.storage.local.get(PERIODIC_KEYS);
  // ... mevcut zamanlama ve tarih sıfırlama mantığı
}
```

#### Örnek 2: `player-ux.js` — `renderControlBar` İmza Önbelleği
**Değişen:** Kontrol çubuğu durumu değişmediyse ve DOM bağlantısı kopmadıysa butonlar silinip yeniden yaratılmaz.
```js
let lastControlBarSig = '';

function buildControlBarSig(video, state) {
  return JSON.stringify([
    state.player_bar_position || 'under',
    Boolean(state.player_bar_show_speed),
    Boolean(state.player_bar_show_boost),
    Boolean(state.enable_ab_loop_button),
    Boolean(state.player_bar_show_loop),
    Boolean(state.enable_screenshot_button),
    Boolean(state.player_bar_show_lights),
    Boolean(state.player_bar_show_viewport),
    Boolean(state.player_bar_show_flip),
    state.volume_boost_level || 100,
    Boolean(state.player_lights_off),
    Boolean(state.player_viewport_fill),
    loopA !== null,
    loopB !== null,
    Boolean(video && video.loop),
    videoFlipped,
    video ? video.playbackRate : 1,
  ]);
}
```

#### Örnek 3: `filters.js` — ReDoS Ön Korumalı `compileKeywords`
**Değişen:** Uzunluk sınırı (max 200) ve iç içe nicelendirici kontrolü ile main-thread donduran desenler düz metne düşürülür.
```js
const MAX_REGEX_LEN = 200;
const NESTED_QUANTIFIER_RE = /(\([^)]*[+*][^)]*\))[+*?]|\{\d+,\d*\}[+*]/;

if (
  pattern.length > 0 &&
  pattern.length <= MAX_REGEX_LEN &&
  !NESTED_QUANTIFIER_RE.test(pattern)
) {
  try {
    compiledMatchers.push({ type: 'regex', re: new RegExp(pattern, flags) });
    continue;
  } catch {
    // düz metne düşer
  }
}
```
