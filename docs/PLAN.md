# Yapılacaklar Planı

Bu liste, ürün değerlendirmesi (UI/UX, rakip analizi ve mühendislik denetimi) ve sonraki tartışmalar sonucunda kararlaştırıldı.
Her madde uygulamaya geçmeden önce ayrıca ayrıntılı olarak planlanacak; plan onaylanmadan kodlamaya başlanmaz.

## Yapıldı (inceleniyor)

- **Ayarlar sayfası:** üst çubuğa çark simgesi eklendi. Modeller sekmesinde yalnızca üst ajan seçimi ve seviye tablosu kaldı;
  motorlar, çalışma ayarları, izin modu, dil, tema ve çalışan işler Ayarlar sayfasına taşındı.
  - Açık soru: "Çalışan işler" listesi Ayarlar'da mı kalsın, Canlı sekmesine mi taşınsın?

- **A2 Pano düzeltmesi:** kolonlar en az 208 px; dar panoda (mesaj paneli açıkken de) boş kolonlar ince şeride daralır ve
  üzerine kart sürüklenince açılır; kart alt satırı kolondan taşmaz.

- **A3 Test/lint/build kapısı:** proje başına komutlar, varsayılan kapalı; geçmezse önceki denemenin dalından devam ederek yeniden
  deneme. Motor kurulu değilse yedeğe geçiş.

- **A4 İnceleme penceresi:** diff, satır yorumu, "Değişiklik iste" (işçi önceki işinin üzerinden devam eder), "Onayla ve birleştir"
  (dal gerçekten birleştirilir). Proje başına "Son onay bende" ayarı, varsayılan kapalı.
  - Kapsam dışı bırakıldı: yan yana diff, kod renklendirme, pencerede kod düzenleme.

- **A5 Kartta canlı ilerleme:** aşama, geçen süre, son çıktı satırı, değişen dosyalar, 3 dakika sessizlikte uyarı. Claude işçileri
  adımlarını canlı yazar (`stream-json`). Yüzde yok: motorlar bildirmiyor.

- **A9 Güvenli komut listesi:** "Korumalı alan" modunda Claude ve OpenCode işçileri yalnızca Ayarlar'daki listeden komut çalıştırır.
  Liste boş gelir (test komutları işçinin kodunu korumasız çalıştırdığı için, A3 kapısıyla aynı karar); hazır setler tek tıkla eklenir.
- **A10 Temizlik:** Ayarlar'daki kutuda klasör ve dal ayrı ayrı silinir. Yaş sınırı kapalı gelir ve yalnızca klasörü siler; dalı
  yalnızca kullanıcı silebilir. Açık ya da incelemedeki görevlerin işi listelenmez.
- **A7 Token ve maliyet:** her çalışmanın bildirilen kullanımı kaydedilir (Claude ve OpenCode token + tahmini tutar, Codex yalnızca
  token, Antigravity yok). Kullanım sekmesinde motor ve proje toplamları; genel ve proje başına günlük bütçe, varsayılan yok.
  Bütçe dolunca kendiliğinden başlayan işler durur, süren işler tamamlanır.
- **B1 Ajan profilleri:** Takımlar sekmesinde oluşturulur, bir seviyeye ya da takıma atanır (takımınki önce gelir). Profili yalnızca
  kullanıcı değiştirir, ajanların bunun için aracı yoktur. Alt ajan izni B7 ile gelecek; göreve tek tek profil atama yok.
- **B2 Hafıza sistemi:** proje başına kaynaklı kayıtlar, Türkçe ek uyumlu metin araması, Hafıza sekmesi. Varsayılan açık ama hafıza ajanı
  seçilmemiş gelir: mesajlar ve görev sonuçları sabit kurallarla kaydedilir, motor çağrılmaz. Ajanın önerdiği her değişikliği kod denetler
  (kaynak zorunlu, "kullanıcı söyledi" etiketi birebir alıntı ister, sabitlenen ve düzeltilen kayıtlar kilitli).
  - Kapsam dışı bırakıldı: anlamsal arama, diff ve test sonucundan kayıt (B5 ile), hedef rol ve genel/proje terfisi (B3).
- **Proje arşivi ve yeni yerleşim:** biten proje arşivlenir ve hiçbir şey silinmeden geri alınır; arşivdeki ya da listeden kaldırılmış
  projede iş başlamaz. Solda proje listesi (seçince kapanır), üstte üst ajan düğmesi, her projede üç nokta menüsü; yeni proje tek bir
  pencereden eklenir.

## Uygulama sırası

A2 → A3 (+ A1'den "motor kurulu değilse yedeğe geç, anlaşılır hata göster") → A4 → A5 → A9 → A10 → A7 → B maddeleri → A6 → A8 → A1.
A1'deki sihirbaz bilerek en sonda: tam yayımlamadan önce, eklenen bütün özellikleri kapsayacak şekilde yapılacak.

## A. Değerlendirmeden çıkan 10 iş

1. **İlk çalıştırma sihirbazı** (en son, yayımlama öncesi): kurulu motorlara göre seviye tablosunu otomatik düzelt; atanmış motor yoksa yedeğe geç;
   hata mesajlarına çözüm eylemi ekle (ör. `spawn agy ENOENT` yerine "Antigravity kurulu değil → Modeller'de değiştir").
2. **Pano düzeltmesi** (yapıldı): mesaj paneli açıkken kolonların sıkışıp taşması (`web/src/theme/board.css`, `.col` / `.board`).
3. **Test/lint/build kapısı** (yapıldı): her görev sonunda projeye tanımlı komutlar çalışsın; geçmezse otomatik yeniden deneme.
4. **Diff ve inceleme arayüzü** (yapıldı): onaylamadan önce diff görünsün; satır yorumu, "değişiklik iste" akışı.
5. **Kartta canlı log ve gerçek ilerleme** (yapıldı): sahte ilerleme animasyonu kalksın; geçen süre, son çıktı satırı, değişen dosya sayısı.
6. **GitHub entegrasyonu:** PR açma ve CI durumunu geri bildirme.
7. **Token/maliyet takibi** (yapıldı): motor çıktılarından okunabilen kadarı; proje ve gün bazında bütçe ve durdurma.
8. **Linux/macOS desteği:** başlatıcı, klasör seçici, yol kuralları.
9. **Güvenli komut izin listesi** (yapıldı): varsayılan modda `npm test`, `git` gibi komutlara izin; "Tam izin" son çare olsun.
10. **Worktree/dal temizliği** (yapıldı): bloke ve terk edilmiş görevlerin worktree ve `collab/*` dalları için temizleme düğmesi ve yaş sınırı.

Küçük düzeltmeler:
- "Engelli" yerine "Takıldı" / "Engellendi".
- Seviye 1–6'nın kartta ve Pano'da açıklanması.
- Sekme yapısının sadeleştirilmesi (çift "Yeni proje ekle" girişi birleştirildi).
- **Sağ paneldeki "Kilitler ve Notlar" bölümünü kaldır.** Her zaman görünüyor, projeye göre süzülmüyor ve çoğunlukla boş;
  sohbet alanına yer açılsın.
- **Kilitler yalnızca varken görünsün:** aktif kilit varsa ilgili görev kartında rozet ya da Canlı sekmesinde bir satır.
  Üst çubuktaki "Kilitler" metriği de yalnızca sıfırdan büyükken görünsün.
- Notlar için ayrı bir arayüz yapılmayacak: notlar (üst ajanın `/compact` özeti, planlar, kararlar) doğrudan B2 hafıza
  sistemine taşınacak.

## B. Farklılaştırıcı özellikler

### 1. Ajan profilleri (yapıldı, alt ajan izni B7'de)
Takımlar'ın gelişmiş hâli. Bir profil şunları taşır: motor, model, izin modu, skill'ler, talimat, alt ajan izni.
Seviye tablosu "seviye → model" yerine "seviye → profil" de diyebilir; mevcut model eşlemesi, yalnızca model alanı dolu
bir profil olarak çalışmaya devam eder (geriye dönük uyum).

### 2. Hafıza sistemi (yapıldı)
TencentDB Agent Memory'den **esinlenilecek**, bağımlılık olarak kullanılmayacak. Kendi SQLite depomuz üzerinde yazılacak;
önce metin araması (FTS), anlamsal arama gerekirse sonra.

- **Katmanlar:** L0 ham kayıt (mesaj, görev logu, diff, test sonucu) · L1 atomik bilgi (karar, kısıt, istek) ·
  L2 senaryo (modül/özellik blokları) · L3 profil (kullanıcı ve proje profili).
- **Kanıt bağı zorunlu:** her kayıt kaynağını (görev, mesaj, diff) gösterir; özet, ham kaydı silmez.
- **Hafıza ajanı:** motoru ve modeli kullanıcı seçer (Modeller sekmesinde, üst ajanın yanında). Kayıtları **otomatik** üretir:
  çıkarma, sıkıştırma, birleştirme, bayatlık işareti. Tetikleyiciler ayarlanabilir (her N konuşma, boşta kalma, en az aralık).
- **Hafıza bir döküm değildir:** ne istendi, ne bitti bilgisi pano ve sohbette zaten var. Ajan kullanıcının nasıl çalıştığını ve nasıl
  çıktı istediğini (**tercih**; bütün projelerde geçerli, yalnızca kullanıcının birebir sözünden) ve projenin kalıcı bilgilerini tutar.
- **Panelde görünür:** kullanıcı kaydı görür, sabitler, düzeltir, siler.
- **Yedek:** hafıza ajanı seçilmemişse kural tabanlı kayıt (kullanıcı istekleri ve görev sonuçları olduğu gibi).
- **Güvenlik:** işçi çıktısı hafızaya talimat olarak değil veri olarak girer; kullanıcının söyledikleri ile ajanın ürettikleri ayrı etiketlenir.
- **Sınır:** CLI motorlarının kendi context penceresini yönetemeyiz; kazanç, her göreve küçük ve ilgili bir hafıza parçası vermektir.

### 3. Genel ve proje hafızası
- **Genel hafıza:** kullanıcının çalışma kuralları ve tercihleri ("kodlamadan önce plan yaz, onaylat", "yorum satırı ekle",
  "şu kurallara uy") ve kullanıcı profili.
  - Her kural bir hedef rol taşır: üst ajan, işçi ya da belirli seviyeler.
  - Her isteme girdiği için kısa tutulur; sayı ve uzunluk sınırı vardır.
  - Proje bilgisi genel hafızaya girmez.
- **Proje hafızası:** proje açıkken söylenenler proje **kimliğiyle** (ad değil) etiketlenir.
  - Kalıcı (karar, kısıt, istek, modül blokları) ve geçici (aktif görev notları) olarak ayrılır.
  - Geçici kayıtlar görev bitince sıkıştırılır; tekrar eden ya da sabitlenen kayıtlar kalıcıya terfi eder.
- **Kapsam kuralı:** proje açıksa varsayılan proje hafızasıdır. "Her projede", "bundan sonra hep" gibi ifadeler ya da aynı
  kuralın iki projede tekrar etmesi kaydı genele taşır. Kayıt bildiriminde "Genel yap" tek tık seçeneği olur.
- **Çakışma:** proje kuralı genel kuralı geçersiz kılar; panel çakışmayı gösterir.
- **Uygulama garantisi:** kurallar incelemede kabul kriteri olarak denetlenir; biçim kuralları linter/formatlayıcı ayarı olarak önerilir.

### 4. Doğrulanan plan adımı
Plan şeması kodla zorlanır: zorunlu alanlar, kabul kriteri, bağımlılık döngüsü kontrolü.

### 5. Kanıt kaydı
Görev sonunda: satır satır açıklama, diff, test sonucu ve kabul kriteri yan yana. Açıklama ajanın iddiası, diff ve test
sonucu makinenin kanıtıdır; ikisi birlikte gösterilir.

### 6. İstek → görev → kanıt zinciri
Kullanıcının sohbette söylediği her istek bir kayıt olur, göreve bağlanır, hangi görevin onu karşıladığı panelde görünür.

### 7. Motorun yerleşik alt ajanları
Açıp kapatma ayarı; varsayılan kapalı. Açıksa kartta alt ajan sayısı görünür. Token takibi gelmeden açılmaz.

### 8. Ölçüm
Aynı projeyi üç yolla çalıştırıp süre, maliyet ve başarıyı karşılaştırma: hafızalı, hafızasız ve "Claude Code + elle agy".
