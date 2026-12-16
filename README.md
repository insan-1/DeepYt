# DeepYt

**Firefox / Zen Browser** (Gecko `>= 121.0`) ve **Chromium** (Chrome, Brave, Edge, Opera) için geliştirilmiş %100 ücretsiz, açık kaynak, sıfır telemetrili YouTube arayüz modifikasyon, yerel abonelik klasörleme ve gizlilik odaklı izleme analizi eklentisi.

## Özellikler
- **Sıfır FOUC (`document_start`):** Tüm gizleme ve düzen kuralları sayfa çizilmeden saf CSS (`data-dyt-*`) ile uygulanır.
- **Genel & Arayüz Temizliği:** Shorts gizleme, kapak gizle/bulanıklaştır/küçült, 3–6 sütun grid, arama motoru modu, clickbait başlık/kapak düzeltici, kelime/Regex ve kanal engelleme.
- **Oynatıcı Güç Araçları:** Anında (0ms) reklam hızlandırma + skip, Web Audio %300 ses yükseltici, orijinal ses parçası tercihi, PNG ekran görüntüsü, A-B döngü, fare tekerleği kontrolü, ışıkları kapatma ve mini oynatıcı.
- **Yerel Abonelik Klasörleme (API'siz):** `/feed/subscriptions` yatay çip barı (`?dyt_folder=`), sol menüde `Klasörlerim` bölümü, sağ tık/kart üzerinden tek tıkla atama ve `/feed/channels` toplu klasörleme.
- **İzleme Zamanı & Analiz Paneli:** Sıfır yük olay tabanlı (`play`/`pause`/`visibilitychange`) süre takibi, GitHub tarzı aktivite ısı haritası, 24 saatlik izleme ritmi, klasör + Shorts dağılımı ve **Gece Hırsızı** uyku saati takibi.
- **4 Modlu JSON Yedekleme & Kilit:** Ayarlar, Klasörler (`Merge`/`Replace`), İstatistikler (`Merge`/`Replace`) ve Tam Yedek; PBKDF2 yerel şifre kilidi ve zamanlama.

## Kurulum — Firefox & Zen Browser
- **Canlı Geliştirme (`test-zen.bat`):**
  ```bat
  test-zen.bat
  ```
- **Dağıtım Paketi (AMO / `.zip`):**
  ```bash
  npm run lint
  npm run build
  ```
  Çıktı `web-ext-artifacts/deepyt-0.1.0.zip` olarak oluşturulur. Kalıcı `.xpi` imzalama için [addons.mozilla.org/developers](https://addons.mozilla.org/developers/) üzerinden **Self-Distribution** yüklemesi yapabilirsiniz.

## Kurulum — Chrome, Brave, Edge, Opera (30 Saniye)
1. Chromium paketini üretin:
   ```bash
   npm run build:chrome
   ```
   Bu komut `dist/chrome/` klasörünü ve `web-ext-artifacts/deepyt-chrome-0.1.0.zip` dosyasını oluşturur.
2. Tarayıcıda uzantılar sayfasını açın (`chrome://extensions`, `brave://extensions`, `edge://extensions` veya `opera://extensions`).
3. Sağ üstten **Geliştirici Modu (Developer mode)** anahtarını açın.
4. **Paketsiz öğe yükle (Load unpacked)** butonuna tıklayıp `dist/chrome/` klasörünü seçin.

## Gizlilik & Lisans
- DeepYt hiçbir sunucuya veri, telemetri veya izleme geçmişi göndermez; tüm veriler yalnızca tarayıcınızdaki `storage.local` içinde tutulur. Ayrıntılar için [PRIVACY.md](PRIVACY.md) dosyasına bakın.
- Lisans: [MIT](LICENSE)
