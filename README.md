# Ajan Komuta Merkezi (collab-workspace-mcp-server)

Bir projeyi verirsiniz; **üst ajan (Claude)** gereksinimleri okur, yol haritası yazar ve işi 1–6 zorlukla görevlere böler;
**işçiler** (Antigravity `agy` modelleri veya Claude Haiku/Sonnet/Opus) görevleri zorluğuna göre seçilen modelle yapar;
üst ajan bitenleri inceler, onaylar ya da daha güçlü modelle yeniden dener. Hepsi tek bir masaüstü uygulamasından izlenir.

```
Siz ──► Projeler: klasör + brief + PDF/MD ──► [Planla]
                                              │
                    üst ajan (claude -p, MCP bağlı): okur → .collab/ROADMAP.md → görevler (seviye 1–6, bağımlılık)
                                              │
              dağıtıcı: seviye → motor+model (Takım tablosu) ──► agy -p …  /  claude -p …   (ayrı git worktree)
                                              │
              üst ajan incelemesi: onay → done (+merge)  |  ret → todo + seviye+1 (en fazla 3 deneme)
```

## Kurulum (bir kez)
Önkoşullar: Node.js 22.13+, Antigravity CLI (`agy`, giriş yapılmış), Claude Code (`claude`, giriş yapılmış), git.
```bash
npm install
powershell -ExecutionPolicy Bypass -File launcher\install-desktop.ps1
```
Masaüstünüze ve Başlat menüsüne **Ajan Komuta Merkezi** kısayolu gelir (kendi simgesiyle). Tıklayınca sunucu arka planda
(terminalsiz) başlar ve adres çubuğu olmayan bir uygulama penceresi açılır. Kaynak kod değiştiyse kısayol kendisi yeniden derler
ve eski sunucuyu yenisiyle değiştirir. `-Autostart` ile Windows açılışında sunucuyu da başlatabilirsiniz; `-Remove` hepsini kaldırır.
Sunucuyu durdurmak için sol alttaki dişli simgesi. Günlükler: `%USERPROFILE%\.collab-workspace\logs`.

## Kullanım
1. **Takım** sekmesi: her zorluk seviyesi (1 çok basit … 6 en zor) için motor (Antigravity/Claude) ve model seçin; üst ajan modelini, paralel işçi sayısını, izin modunu ayarlayın.
2. **Projeler** sekmesi: klasörü ekleyin, ne istediğinizi yazın, PDF/MD gereksinimleri yükleyin (klasördeki `.md`/`.pdf` dosyaları da otomatik okunur) → **Planla**.
   Yol haritası `<proje>\.collab\ROADMAP.md` olarak yazılır ve panelde açılır; görevler Pano'ya düşer.
3. **Pano**: görevler seviyeye göre otomatik çalışır; kartlara tıklayınca geçmiş ve ajan çıktısı görünür.
4. **⏸ Duraklat** (üst çubuk): yeni iş, inceleme ve plan başlamaz. Çalışan iş varsa sorar: *bitsinler* (önerilen) ya da *şimdi durdur* (yarım işler yapılacaklara döner, başarısız deneme sayılmaz). **▶ Devam et** her şeyi kaldığı yerden sürdürür. Durum kaydedilir; pencereyi kapatmak veya sunucuyu yeniden başlatmak duraklamayı bozmaz.

Varsayılan eşleme: 1→Flash Low, 2→Flash Medium, 3→Flash High, 4→Argon High, 5→Hydrogen High, 6→Hydrogen XHigh (hepsi `agy`). Değiştirmek sizin elinizde.

## İzin modları (Takım → İzin modu)
| Mod | Ne yapar |
|---|---|
| Yalnız düzenleme | Ajan dosya düzenler; komut çalıştıramaz (`npm`, test vb. reddedilir, görev "Engelli" olur) |
| **Korumalı alan (varsayılan)** | `agy --sandbox`: komutlar işletim sistemi kısıtlamalı bir alanda çalışır. Claude işçileri bu modda yalnızca dosya düzenler |
| Tam izin | Her şey sormadan onaylanır — tehlikeli, yalnızca güvendiğiniz projelerde |

## Güvenceler
- Her görev **en fazla 3 kez** denenir; sonra "Engelli" olur (maliyet döngüsü olmaz). Otomatik inceleme bir görevde en fazla 2 kez sonuçsuz kalabilir.
- Git projelerinde her görev kendi worktree/dalında (`collab/…`) çalışır; ana klasöre dokunmaz. Üst ajan onaylayınca birleştirir.
- Üst ajan her seferinde tek çalışır; işçi sayısı sınırlıdır; her çalıştırmada 15 dk zaman aşımı vardır.
- Panel yalnızca `127.0.0.1`'e bağlanır; host/origin denetimi vardır. Proje yolları uzun biçime çevrilir (Windows 8.3 kısa adları Claude'un izin denetimini tetikler).
- **Maliyet:** üst ajan ve Claude işçileri Claude kullanım hakkınızdan, `agy` işçileri Antigravity kotanızdan harcar.

## MCP araçları (Claude Code'a elle bağlamak isterseniz)
```bash
claude mcp add collab --scope user -e AGENT_NAME=claude-code -e ROLE=manager -e COLLAB_DIR=C:/Users/<sen>/.collab-workspace -- node C:/Users/<sen>/collab-workspace-mcp-server/dist/index.js
```
`collab_list_models` (takım tablosu + modeller) · `collab_create_task` (`level` 1–6, `dependsOn`, `model`, `priority`, `project`) · `collab_update_task` (`level` dahil)
· `collab_list_tasks` · `collab_send_message` / `collab_read_messages` · `collab_wait_for_work` · notlar ve dosya kilitleri · `collab_get_instructions` (elle IDE ajanları için).
Uygulamanın kendi üst ajanı bu sunucuyu otomatik bağlar; elle bağlamak yalnızca Claude Code'dan görev açmak/izlemek içindir.

## Elle (Antigravity IDE) ajanlar
Takım sekmesinin altındaki "Elle çalışan ajanlar" bölümü: profil ekleyip "IDE kurulumu" butonundaki MCP bloğunu IDE'ye ekleyin. Otomatik işçiler için gerekmez.

## Durum deposu
Ortak durum `<COLLAB_DIR>/state.db` (SQLite, Node.js yerleşik `node:sqlite`) dosyasında tutulur (varsayılan `COLLAB_DIR`: `%USERPROFILE%\.collab-workspace`).
Eski `state.json` dosyası panel ilk açıldığında otomatik olarak `state.db`'ye taşınır ve özgün dosya `state.backup-<zaman>-pre-sqlite.json` adıyla yedeklenir.
Geri dönmek gerekirse `npm run export-state -- <dosya>` veritabanını tekrar `state.json` biçiminde dışa aktarır.

## Geliştirme
`npm run build` · `npm run smoke` (çok süreçli duman testi + panel betiği sözdizimi denetimi) · `npm run dashboard` (terminalden başlatma).
Ortam değişkenleri: `PORT`, `COLLAB_DIR`, `DISPLAY_NAME`, `HUMAN_NAME`, `AGY_PATH`, `CLAUDE_PATH`.

## Bilinen sınırlar
- Aynı makinede çalışır; sunucu kapalıyken hiçbir şey çalışmaz.
- `agy` ve `claude` istemleri komut satırından alır (≈28K karakter); çok uzun görev açıklamaları kırpılır.
- Git olmayan projelerde paralel görevler aynı klasöre yazar; bağımlılıkları doğru kurun ya da `git init` yapın.
- Modellerin maliyet/kota farkını uygulama bilmez; varsayılan eşleme model adlarına göre bir tahmindir.
