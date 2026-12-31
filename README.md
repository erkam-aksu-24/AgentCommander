# Ajan Komuta Merkezi (AgentCommander)

[![CI](https://github.com/erkam-aksu-24/AgentCommander/actions/workflows/ci.yml/badge.svg)](https://github.com/erkam-aksu-24/AgentCommander/actions/workflows/ci.yml)

Bir projeyi verirsiniz; seçtiğiniz **üst ajan** gereksinimleri okur, yol haritası yazar ve işi 1–6 zorlukla görevlere böler;
**işçiler** görevleri zorluğuna göre seçilen motor ve modelle yapar; üst ajan bitenleri inceler, onaylar ya da daha güçlü
modelle yeniden dener. Hepsi tek bir masaüstü uygulamasından izlenir. İş farklı sağlayıcılara dağıldığı için krediler tek tarafta bitmez.

## Motorlar
Dört kodlama ajanı desteklenir. Her biri hem işçi hem **üst ajan** olabilir; **Modeller** sekmesindeki motorlar kutusu hangisinin
kurulu ve giriş yapılmış olduğunu gösterir, **Bağlan** aracın kendi giriş penceresini açar (bilgilerinizi panel görmez).

| Motor | Kimlik | Komut | Nerede aranır | İzin modları |
|---|---|---|---|---|
| Claude Code | `claude` | `claude -p` | `CLAUDE_PATH`, `~/.local/bin/claude`, PATH | Yalnız düzenleme, Tam izin |
| Antigravity | `agy` | `agy -p` | `AGY_PATH`, `%LOCALAPPDATA%` varsayılan kurulumu, PATH | Yalnız düzenleme, Korumalı alan, Tam izin |
| OpenAI Codex | `codex` | `codex exec` | `CODEX_PATH`, `%APPDATA%\npm\codex.cmd`, PATH | Yalnız düzenleme, Korumalı alan, Tam izin |
| OpenCode | `opencode` | `opencode run --format json` | `OPENCODE_PATH`, `%APPDATA%\npm` altındaki `@opencode/cli`, PATH | Yalnız düzenleme, Tam izin |

Model kimlikleri motora göre yazılır: Claude `sonnet-high`, `opus-xhigh`; Antigravity `gemini-4-hydrogen-medium`;
Codex `<model>@<çaba>` (ör. `gpt-5.5@high`); OpenCode `<sağlayıcı>/<model>#<çaba>` (ör. `opencode/big-pickle#high`).
Antigravity, Codex ve OpenCode model listesi aracın kendisinden çekilir; seçici aranabilir bir açılır listedir.

```
Siz ──► Proje: klasör + brief + PDF/MD ─────► [Planla]
                                              │
                    üst ajan (seçilen motor, MCP bağlı): okur → .agentcommander/ROADMAP.md → görevler (seviye 1–6, bağımlılık)
                                              │
              dağıtıcı: seviye → motor+model (seviye tablosu) ──► claude / agy / codex / opencode   (ayrı git worktree)
                                              │
              üst ajan incelemesi: onay → done (+merge)  |  ret → todo + seviye+1 (en fazla 3 deneme)
```

## Kurulum (bir kez)
Önkoşullar: Windows, Node.js 24+, git ve kullanmak istediğiniz motorlardan **en az biri** (giriş yapılmış): Claude Code (`claude`),
Antigravity CLI (`agy`), OpenAI Codex CLI (`codex`), OpenCode (`opencode`). Hepsini kurmak zorunlu değildir; kurulu olmayan motor
seviye tablosunda seçilemez. Sesli komut için isteğe bağlı: Python ve `stt/requirements.txt` (bkz. Sesli komut).
```bash
npm install
powershell -ExecutionPolicy Bypass -File launcher\install-desktop.ps1
```
Masaüstünüze ve Başlat menüsüne **Ajan Komuta Merkezi** kısayolu gelir (kendi simgesiyle). Tıklayınca sunucu arka planda
(terminalsiz) başlar ve adres çubuğu olmayan bir uygulama penceresi açılır. Kaynak kod değiştiyse kısayol kendisi yeniden derler
ve eski sunucuyu yenisiyle değiştirir. `-Autostart` ile Windows açılışında sunucuyu da başlatabilirsiniz; `-Remove` hepsini kaldırır.
Pencereyi kapatınca, çalışan iş yoksa sunucu kendiliğinden durur. Günlükler: `%USERPROFILE%\.collab-workspace\logs`.

## Kullanım
1. **Modeller** sekmesi: motorları bağlayın; her zorluk seviyesi (1 çok basit … 6 en zor) için motor (Claude, Antigravity, Codex, OpenCode) ve model seçin; üst ajanın motorunu ve modelini, paralel işçi sayısını, izin modunu ayarlayın.
2. **Projeler** (soldaki liste): **Yeni proje ekle** ile klasörü seçin ya da **Konuşarak tanımla** ile fikrinizi üst ajana anlatın. Bir projeyi seçince liste kapanır, adı sol üstte kalır; ada basınca liste yeniden açılır.
   **Proje** sekmesinde ne istediğinizi yazın, PDF/MD gereksinimleri yükleyin (klasördeki `.md`/`.pdf` dosyaları da otomatik okunur) → **Planla**.
   Yol haritası `<proje>\.agentcommander\ROADMAP.md` olarak yazılır (eski projelerdeki `.collab\` klasörü yedek olarak okunmaya devam eder) ve panelde açılır; görevler Pano'ya düşer.
3. **Pano**: görevler seviyeye göre otomatik çalışır; kartlara tıklayınca geçmiş ve ajan çıktısı görünür. Çalışan görevin kartında aşama, geçen süre, son çıktı satırı ve değişen dosyalar canlı görünür; 3 dakika çıktı gelmezse kart bunu yazar (iş durdurulmaz).
4. **⏸ Duraklat** (üst çubuk): yeni iş, inceleme ve plan başlamaz. Çalışan iş varsa sorar: *bitsinler* (önerilen) ya da *şimdi durdur* (yarım işler yapılacaklara döner, başarısız deneme sayılmaz). **▶ Devam et** her şeyi kaldığı yerden sürdürür. Durum kaydedilir; pencereyi kapatmak veya sunucuyu yeniden başlatmak duraklamayı bozmaz.

5. **Takımlar** ve **Beceriler** (skill'ler): görevleri adlandırılmış takımlara verebilir, her takıma skill, talimat, başlama sırası ve diğer takımlarla köprü tanımlayabilirsiniz.
   **Ajan profilleri** aynı sekmededir: motor, model, izin modu, beceri ve talimatı tek bir adda toplar. Profili Modeller sekmesinde bir seviyeye ya da bir takıma atarsınız; takımın profili seviyeninkinden önce gelir. Göreve elle model yazılırsa ya da kota yüzünden yedeğe geçilirse yalnızca motor ve model değişir, profilin talimatı, becerileri ve izin modu geçerli kalır. Profil seçmezseniz seviyeler bugünkü gibi yalnızca modelle çalışır.
6. **Üst ajan** düğmesi (sol üstte) üst ajanın durumunu ve çalışan işçileri gösterir. **Canlı** sekmesi ve sohbet: çalışan görevlerin çıktısı ve değişiklikleri canlı görünür; statik çıktı önizlenebilir; üst ajanla proje sohbeti yapılır.
7. **Hafıza** sekmesi: nasıl çalıştığınız ve nasıl çıktı istediğiniz **tercih** olarak öğrenilir ve bütün projelerde geçerli olur (ör. "önce rapor sun, onaydan sonra görev aç"); kararlar, kurallar ve modül bilgileri ise proje proje tutulur. Her kayıt kaynağını (mesaj ya da görev) gösterir; arayabilir, sabitleyebilir, düzeltebilir, eskitebilir, silebilir ya da elle ekleyebilirsiniz.
   Her kuralın bir hedefi olur: herkes, üst ajan, işçiler ya da belirli seviyelerdeki işçiler. Bir projede **"Bu projede farklı"** ile genel bir kuralın yerine geçecek bir proje kuralı yazabilir, **"Genel yap"** ve **"Yalnızca bu proje"** ile bir kuralı taşıyabilirsiniz. Genel kurallar her isteme girdiği için en çok 20 kural ve 1.800 karakter olabilir.
   Üst ajan ve işçiler her çalışmada yalnızca o işle ilgili küçük bir parçayı görür; üst ajan fazlasını `collab_search_memory` aracıyla arayabilir.
   Kayıtları kimin tutacağını Modeller sekmesindeki **Hafıza** kutusundan seçersiniz. Ajan seçmezseniz (varsayılan) mesajlarınız ve görev sonuçları sabit kurallarla olduğu gibi kaydedilir, hiçbir motor çağrılmaz. Bir motor ve model seçerseniz o ajan konuşmanın dökümünü tutmaz; konuşmalardan tercihlerinizi ve projenin kalıcı bilgilerini çıkarır, aynı şeyi söyleyenleri birleştirir ve eskiyenleri işaretler. Bu, seçtiğiniz motorun kotasından harcar.

Varsayılan eşleme (krediler tek tarafta bitmesin diye karışık): 1→`agy` Hydrogen Low, 2→`agy` Hydrogen Medium, 3→`agy` Hydrogen High,
4→`claude` Sonnet High, 5→`agy` Neon XHigh, 6→`claude` Opus XHigh; üst ajan `claude` Sonnet. Codex ve OpenCode'u istediğiniz seviyeye atayabilirsiniz.

## İzin modları (Ayarlar → İzin modu)
| Mod | Ne yapar |
|---|---|
| Yalnız düzenleme | Ajan dosya düzenler; komut çalıştıramaz (`npm`, test vb. reddedilir, görev "Engelli" olur) |
| **Korumalı alan (varsayılan)** | Komutlar kısıtlı bir alanda çalışır: `agy --sandbox`, Codex `sandbox_mode="workspace-write"`. Korumalı alanı olmayan motorlar (Claude, OpenCode) bu modda dosya düzenler ve yalnızca **Ayarlar → İşçilerin çalıştırabileceği komutlar** listesindeki komutları çalıştırır |
| Tam izin | Her şey sormadan onaylanır — tehlikeli, yalnızca güvendiğiniz projelerde |

**İşçi komutları (varsayılan boş):** `npm test`, `git status` gibi komutları her satıra bir tane yazın ya da hazır setlerden ekleyin. Bir satır, o komutla başlayan bütün komutlara izin verir. `git push`, `git config` ve paket yayımlama her zaman kapalıdır; `bash`, `cmd`, `sudo` gibi her şeyi çalıştırabilen programlar eklenemez. Bu bir güvenlik sınırı değildir: test ve derleme komutları işçinin yazdığı kodu sizin kullanıcı yetkinizle çalıştırır.

## Güvenceler
- Her görev **en fazla 3 kez** denenir; sonra "Engelli" olur (maliyet döngüsü olmaz). İşçi hataları otomatik olarak yeniden denenir ve görev kartında "Deneme n/3" olarak görünür; zaman aşımının kendi mesajı vardır. Otomatik inceleme bir görevde en fazla 2 kez sonuçsuz kalabilir.
- **Otomatik kontrol (varsayılan kapalı):** Proje sekmesinde bir projeye `npm run lint`, `npm test`, `dotnet test` gibi komutlar tanımlayabilirsiniz. İşçi bitince bu komutlar görevin kendi klasöründe, incelemeden önce çalışır (komut başına en fazla 15 dk; `node_modules` yoksa önce bağımlılıklar kurulur). Geçerse görev incelemeye gider; geçmezse hata çıktısıyla ve önceki denemenin dalından devam ederek yeniden denenir. Bağımlılık kurulumu başarısız olursa görev "doğrulanmadı" uyarısıyla incelemeye gider. Komutlar, ajanın yazdığı kodu korumalı alanın **dışında** ve sizin kullanıcı yetkinizle çalıştırır: yalnızca güvendiğiniz projelerde açın. "Komut öner" düğmesi yalnızca kutuyu doldurur: `package.json` içindeki `lint`, `typecheck`, `build` ve `test` betiklerini, kök klasörde tek bir .NET çözüm ya da proje dosyası varsa `dotnet build` ve `dotnet test` komutlarını yazar.
- **Motor kurulu değilse** görev, deneme sayılmadan seviyenin yedek motoruna geçer; yedek yoksa ne yapılacağını söyleyen bir mesajla durur.
- **Onay kapısı:** "Tam izin" modunda, işçi ajanların veya otomatik inceleme/triyaj çalıştırmalarının oluşturduğu görevler bir insan onaylayana kadar bekler. Görev kartındaki **"Çalıştırmayı onayla"** düğmesi (veya `POST /api/task/:id/approve`) görevi başlatır; en fazla 20 görev beklemede tutulur. Kendi başlattığınız plan ve sohbet çalıştırmalarının görevleri beklemeden çalışır.
- **API anahtarı:** Durumu değiştiren her `/api` isteği (POST/PUT/PATCH/DELETE; görev onayı, izin modu, ayarlar dahil) sunucunun her açılışta ürettiği gizli bir anahtarı (`X-AC-Token` başlığı) taşımalıdır. Anahtar yalnızca sunucunun belleğindedir: diske, günlüğe, MCP yapılandırma dosyalarına ve işçilere aktarılan ortam değişkenlerine yazılmaz. Tarayıcı onu panel sayfasının içinde (`<meta name="ac-token">`) ve yalnızca üst düzey sayfa açılışında (`Sec-Fetch-Mode: navigate`, `Sec-Fetch-Dest: document`) alır. Çerez kullanılmaz, çünkü çerezler porta göre ayrılmaz: `127.0.0.1` çerezi önizleme sunucusuna ve bir işçinin başka bir portta açtığı geliştirme sunucusuna da gönderilirdi. Böylece `curl` ile Host/Origin taklit eden bir işçi, onay bekleyen görevini onaylayamaz ve izin modunu değiştiremez; işçilerin MCP sunucusunda (`collab_*`) da onay veya ayar değiştiren bir araç yoktur. Sunucu yeniden başlarsa açık sayfanın anahtarı geçersiz olur: sayfayı yenileyin. Tek istisna, başlık taşıyamayan pencere-kapandı sinyalidir (`/api/viewer/bye`).
  **Kalan risk (dürüstçe):** Bu bir güvenlik sınırı değil, çıtayı yükselten bir önlemdir. "Tam izin" modunda sizinle aynı işletim sistemi kullanıcısıyla çalışan bir işçi, tarayıcı başlıklarını taklit ederek sayfayı isteyip anahtarı okuyabilir, `state.db`'yi doğrudan düzenleyebilir, sunucunun belleğini okuyabilir ya da `ROLE=manager` ile kendi MCP sunucusunu başlatabilir. Güvenilmeyen işler için **"sandbox"** izin modunu kullanın.
- Git projelerinde her görev kendi worktree/dalında (`collab/…`) çalışır; ana klasöre dokunmaz. Üst ajan ya da siz onaylayınca birleştirilir.
- **İnceleme penceresi:** Pano'da incelemedeki bir kartın **"İncele"** bağlantısı görevin değişikliklerini açar. Satır numarasına tıklayıp yorum yazabilir, **"Değişiklik iste"** ile hepsini birden işçiye gönderebilirsiniz; işçi önceki işinin üzerinden devam eder. **"Onayla ve birleştir"** dalı projenin şu anki dalına gerçekten birleştirir; görev ancak bundan sonra "Bitti" olur. Çakışma varsa ya da kaydedilmemiş değişikliklerinizin üzerine yazılacaksa birleştirme yapılmaz, klasörünüze dokunulmaz ve nedeni gösterilir. Siz baktıktan sonra iş değiştiyse yeniden bakmanız istenir.
- **Hafızada sizin sözünüz ile ajanın yazdığı ayrı durur:** bir kayıt yalnızca sizin mesajınızdan birebir alıntıyla desteklenirse "sizden" sayılır; gerisi ajanlara talimat değil bilgi olarak verilir. Tercihler yalnızca sizin sözünüzden çıkarılabilir. Kaynağı gösterilemeyen kayıt kabul edilmez. Sabitlediğiniz ya da düzelttiğiniz kayıtlara hafıza ajanı dokunamaz; birleştirdiği kayıtlar silinmez, "eski" olarak kalır. Kayıtlar `state.db` içinde düz metindir: mesajlarınıza parola ya da anahtar yazmayın. Projeyi listeden çıkarmak kayıtlarını silmez; aynı klasörü yeniden eklerseniz geri gelirler.
- **Son onay bende (varsayılan kapalı):** Proje sekmesinde proje başına açılır. Üst ajan işi inceler ve görüşünü yazar, ama görevi "Bitti" yapamaz; görev sizin onayınızı bekler. Üst ajanın kendi terminalinden `git merge` çalıştırması ise yalnızca talimatla yasaktır, teknik olarak engellenmez.
- **Arşiv:** biten bir projeyi listedeki üç nokta menüsünden **Arşivle** ile gözünüzün önünden kaldırın. Proje listeden, Pano'dan, sayılardan ve seçim kutularından çıkar; bekleyen görevleri, incelemeleri ve sohbeti başlamaz. Hiçbir şey silinmez: **Geri al** onu görevleri, ayarları, sohbeti ve hafızasıyla geri getirir. Süren işi olan proje arşivlenemez.
  **Kaldır** ise proje tanımını, kuralları, kontrol komutlarını ve bütçeyi siler; klasör, görevler, sohbet ve hafıza kalır, bekleyen görevler artık başlamaz.
- Biten worktree'ler ve birleştirilmiş `collab/*` dalları otomatik temizlenir. Dalı henüz birleştirilmemiş "done" görevlere uyarı notu eklenir.
- **Temizlik:** engellenen, silinen ya da birleştirilmeden biten görevlerin dalları ve klasörleri Ayarlar'daki **Temizlik** kutusunda listelenir. "Klasörleri sil" işi korur: kaydedilmemiş değişiklikler önce dala commit edilir, dal kalır (`node_modules`, `.env` gibi git'in yok saydığı dosyalar gider). "Dallarıyla birlikte sil" işi atar; geri alma komutu görevin geçmişine yazılır. İsterseniz belirli bir süre dokunulmayan klasörler otomatik silinir (varsayılan kapalı, dallara dokunmaz).
- Üst ajan her seferinde tek çalışır; işçi sayısı sınırlıdır; her çalıştırmada 15 dk zaman aşımı vardır.
- Panel yalnızca `127.0.0.1`'e bağlanır; host/origin denetimi vardır; panel bir `iframe` içine alınamaz ve `/api`'ye yapılan siteler arası (cross-site) istekler reddedilir. Proje yolları uzun biçime çevrilir (Windows 8.3 kısa adları Claude'un izin denetimini tetikler).
- **Maliyet:** her çalıştırma kendi motorunun hesabından harcar: `claude` Claude kullanım hakkınızdan, `agy` Antigravity kotanızdan,
  `codex` OpenAI/ChatGPT hesabınızdan, `opencode` OpenCode'da bağlı sağlayıcıdan. Üst ajan da seçtiğiniz motorun hesabını kullanır.
  **Kullanım** sekmesi token ve tahmini tutarı motor ve proje bazında gösterir; motor ne bildiriyorsa odur: Claude ve OpenCode ikisini de, Codex yalnızca token sayısını bildirir, Antigravity hiçbirini. Tutar API fiyatıyla tahmindir, fatura değildir.
- **Günlük bütçe (varsayılan yok):** Kullanım sekmesinde tüm projeler için ve proje başına $ ve/veya token sınırı koyabilirsiniz. Bütçe dolunca yeni görev, otomatik inceleme ve triyaj başlatılmaz; süren işler tamamlandığı için sınır biraz aşılabilir. Sohbet ve plan gibi sizin başlattığınız işler çalışır. Token bilgisi olmayan çalışmalar bütçeye sayılamaz.

## MCP araçları (Claude Code'a elle bağlamak isterseniz)
```bash
claude mcp add collab --scope user -e AGENT_NAME=claude-code -e ROLE=manager -e COLLAB_DIR=C:/Users/<sen>/.collab-workspace -- node C:/Users/<sen>/collab-workspace-mcp-server/dist/index.js
```
`collab_list_models` (takım tablosu + modeller) · `collab_create_task` (`level` 1–6, `dependsOn`, `model`, `priority`, `project`) · `collab_update_task` (`level` dahil)
· `collab_list_tasks` · `collab_send_message` / `collab_read_messages` · `collab_wait_for_work` · notlar ve dosya kilitleri · `collab_get_instructions` (elle IDE ajanları için).
Uygulamanın kendi üst ajanı bu sunucuyu otomatik bağlar; elle bağlamak yalnızca Claude Code'dan görev açmak/izlemek içindir.

## Elle (Antigravity IDE) ajanlar
Modeller sekmesinin altındaki "Elle çalışan ajanlar" bölümü: profil ekleyip "IDE kurulumu" butonundaki MCP bloğunu IDE'ye ekleyin. Otomatik işçiler için gerekmez.

## Sesli komut (isteğe bağlı)
Mikrofon düğmesi sesi yerel **faster-whisper** ile yazıya çevirir; ses bilgisayardan çıkmaz.
```bash
python -m venv stt\.venv
stt\.venv\Scripts\pip install -r stt\requirements.txt
```
Kurulu değilse panel tarayıcının kendi konuşma tanımasına düşer. Başka bir Python için `STT_PYTHON`.

## Durum deposu
Ortak durum `<COLLAB_DIR>/state.db` (SQLite, Node.js yerleşik `node:sqlite`) dosyasında tutulur (varsayılan `COLLAB_DIR`: `%USERPROFILE%\.collab-workspace`).
Eski `state.json` dosyası panel ilk açıldığında otomatik olarak `state.db`'ye taşınır ve özgün dosya `state.backup-<zaman>-pre-sqlite.json` adıyla yedeklenir.
Geri dönmek gerekirse `npm run export-state -- <dosya>` veritabanını tekrar `state.json` biçiminde dışa aktarır.

## Geliştirme
```bash
npm run build         # panel (Vite) + sunucu (tsc)
npm run dev:web       # yalnızca panel için Vite geliştirme sunucusu
npm run lint          # ESLint (src, web/src, scripts, test)
npm test              # birim testleri (vitest: panel + sunucu)
npm run test:unit:web    # yalnızca panel birim testleri
npm run test:unit:server # yalnızca sunucu birim testleri (test/server)
npm run coverage      # vitest kapsama özeti (v8, metin)
npm run test:dispatcher # dağıtıcı testleri (üst ajan yuvası, yeniden deneme, worktree temizliği, süreç ağacı)
npm run test:db       # durum deposu sözleşmesi, yarış ve taşıma testleri
npm run test:api      # HTTP API uçtan uca testleri (önce build)
npm run test:failover # otomatik motor yedeğine geçiş testleri
npm run test:devserver # statik çıktı önizleme sunucusu testleri
npm run smoke         # çok süreçli duman testi (önce build, yalnızca Windows)
npm run dashboard     # terminalden başlatma
npm run export-state -- <dosya>  # state.db'yi state.json olarak dışa aktarır
```
**CI:** `.github/workflows/ci.yml` her push (main) ve pull request'te Node 24 ile Windows ve Ubuntu üzerinde build, lint, `npm audit`,
vitest, `test:db`, `test:api`, `test:devserver`, `test:failover` ve `test:dispatcher` çalıştırır; kapsama özeti yalnızca Ubuntu'da üretilir; duman testi Windows yol kurallarını sınadığı için yalnızca Windows'ta çalışır.
Bağımlılıklar Dependabot ile haftalık güncellenir.

### Ortam değişkenleri
Hepsi isteğe bağlıdır; örnek için `.env.example` dosyasına bakın (uygulama `.env` okumaz, değerleri kabukta/ortamda tanımlayın).

| Değişken | Anlamı |
|---|---|
| `PORT` | Panel portu (varsayılan 4777; yalnızca 127.0.0.1) |
| `PREVIEW_PORT` | Statik çıktı önizleme portu (varsayılan `PORT+1`) |
| `COLLAB_DIR` | Durum klasörü (`state.db`); varsayılan `~/.collab-workspace` |
| `DISPLAY_NAME`, `HUMAN_NAME` | Panelde görünen ad ve insan kullanıcının ajanlara görünen kimliği |
| `CLAUDE_PATH`, `AGY_PATH`, `CODEX_PATH`, `OPENCODE_PATH` | Motor çalıştırılabilir dosyası PATH'te değilse yolu |
| `STT_PYTHON` | Sesli komut için kullanılacak Python (varsayılan `stt/.venv`) |
| `CONTEXT7_API_KEY` | Context7 belge araması için isteğe bağlı API anahtarı |
| `AGENT_NAME`, `ROLE`, `COLLAB_PROJECT`, `COLLAB_CHAT` | MCP sunucusu (`dist/index.js`): ajan adı, rol (`manager`/`worker`/`peer`), varsayılan proje, sohbet modu (`1`). Uygulamanın başlattığı ajanlar için otomatik ayarlanır |
| `COLLAB_FAKE_ENGINES` | **Yalnızca test:** `1` ise gerçek motorlar yerine sahte motorlar kullanılır |

## Bilinen sınırlar
- Aynı makinede çalışır; sunucu kapalıyken hiçbir şey çalışmaz.
- Windows için tasarlanmıştır (başlatıcı PowerShell/VBS); diğer sistemlerde yalnızca geliştirme ve testler denenmiştir.
- Motorlar istemleri komut satırından alır (≈28K karakter); çok uzun görev açıklamaları kırpılır.
- Kota/giriş hatasında (429, kullanım limiti, giriş yok) otomatik yedek motora geçiş yalnızca seviyeye bir **yedek** (Modeller sekmesi) atanmışsa ve yedek farklı bir hesap/kota kullanıyorsa çalışır; motor 30 dk "tükenmiş" sayılır (bellekte tutulur, yeniden başlatınca sıfırlanır). Yedek yoksa ya da o da tükenmişse görev "Engelli" olur.
- Git olmayan projelerde paralel görevler aynı klasöre yazar; bağımlılıkları doğru kurun ya da `git init` yapın.
- Modellerin maliyet/kota farkını uygulama bilmez; varsayılan eşleme model adlarına göre bir tahmindir.
