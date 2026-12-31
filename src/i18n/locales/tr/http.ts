import type { Tree } from "../../core.js";

/** Server messages for http: API errors and info the panel shows (src/http/*, plus validation helpers the routes call). */
export default {
  serverError: "Sunucu hatası (ayrıntı sunucu günlüğünde).",
  tokenInvalid: "Oturum anahtarı geçersiz (sunucu yeniden başlamış olabilir). Sayfayı yenileyip tekrar deneyin.",
  folderNotFound: "Klasör bulunamadı: {dir}",
  notAFolder: "Bu bir klasör değil.",
  notFoundPage: {
    title: "Sayfa bulunamadı · Ajan Komuta Merkezi",
    heading: "Sayfa bulunamadı",
    body: "Bu adres panelde yok.",
    back: "Panoya dön"
  },
  uiNotBuilt: "Arayüz derlenmemiş: npm run build",
  unknownTeam: "Bilinmeyen takım: {names}",
  unknownModel: "Bilinmeyen model: {model}",
  unknownSkill: "Bilinmeyen beceri: {names}",
  unknownProject: "Bilinmeyen proje: {name}",
  projectArchived: "{name} arşivde. Önce arşivden çıkarın.",
  unknownEngine: "Bilinmeyen motor",
  tasks: {
    /** Task log note: persisted, rendered once in the language active when written. */
    approvedNote: "Onaylandı: otomatik çalıştırılabilir.",
    tooManySkills: "Bir göreve en fazla {max} beceri atanır.",
    unknownTasks: "Bilinmeyen görev: #{ids}",
    selfDependency: "Bir görev kendine bağlı olamaz.",
    dependencyCycle: "Bu bağımlılık döngü oluşturur (#{id})."
  },
  skills: {
    nameRule: "Beceri adı: harf, rakam, boşluk, . _ -",
    contentEmpty: "İçerik boş."
  },
  projects: {
    fileNotYet: "{file} henüz yok",
    nameRule: "Proje adı: harf, rakam, boşluk, . _ - (yalnızca noktadan oluşamaz)",
    interviewRunning: "Konuşma zaten sürüyor.",
    archiveBusy: "{name} projesinde çalışan iş var. Bitmesini bekleyin ya da durdurun, sonra arşivleyin.",
    ideaFirst: "Önce fikrinizi yazın.",
    interviewStartFailed: "Konuşma başlatılamadı.",
    noAnswerExpected: "Şu an cevap beklenmiyor.",
    interviewTurnFailed: "Konuşma turu başlatılamadı.",
    nothingToRetry: "Tekrar denenecek bir hata yok.",
    retryFailed: "Tekrar deneme başlatılamadı.",
    noDraft: "Uygulanacak bir taslak yok.",
    draftMissing: "Taslak eksik.",
    folderNotFound: "Proje klasörü bulunamadı: {path}",
    alreadyExist: "Şu dosyalar/takımlar zaten var: {names}",
    uploadTypes: "Desteklenen dosyalar: .md .txt .pdf .json .yaml .csv (ad: harf, rakam, boşluk, . _ - ( ))",
    fileEmpty: "Dosya boş.",
    fileTooBig: "Dosya 25 MB'dan büyük.",
    planStartFailed: "Plan başlatılamadı.",
    gateInvalid: "Kontrol komutları geçersiz: en fazla {max} komut, her biri tek satır ve en fazla {len} karakter.",
    gateEmpty: "Kontrolü açmak için en az bir komut yazın."
  },
  engines: {
    toolMissing: "Araç kurulu değil",
    loginOpen: "Giriş penceresi zaten açık",
    noManagerSetup: "Bu motor ayrı bağlantı istemez",
    managerSetupFailed: "Üst ajan bağlantısı kurulamadı",
    /** Status lines shown in the Models panel (codex login status). */
    codexChatGpt: "ChatGPT hesabıyla giriş yapılmış",
    codexApiKey: "API anahtarıyla giriş yapılmış",
    codexLoggedIn: "Giriş yapılmış",
    /** Title of the login terminal window opened on Windows. */
    loginTitle: "AgentCommander giriş",
    agyMcpAddFailed: "agy mcp add başarısız",
    opencodeManagerNote: "OpenCode komut kuralları komutun başına bakar; yönlendirme (>) gibi ekleri engellemez."
  },
  live: {
    previewDown: "Önizleme sunucusu çalışmıyor (port {port} kullanımda olabilir).",
    previewGone: "Bu çalışmanın klasörü artık yok; önizleme yapılamaz.",
    devGone: "Bu çalışmanın klasörü artık yok; dev sunucusu başlatılamaz.",
    previewNoSource: "Henüz bir önizleme kaynağı seçilmedi. Panelde Canlı sekmesinden seçin."
  },
  cards: {
    questionsClosed: "Bu sorular artık kapandı.",
    questionNotFound: "Soru bulunamadı.",
    proposalNotFound: "Proje önerisi bulunamadı.",
    proposalSettled: "Bu öneri zaten sonuçlandı.",
    projectExists: "Bu adda bir proje zaten var: {name}",
    folderCreateFailed: "Klasör oluşturulamadı: {error}"
  },
  memory: {
    empty: "Kayıt boş olamaz.",
    kind: "Geçersiz kayıt türü.",
    full: "Genel kurallara yer kalmadı (en çok {count} kural ve {chars} karakter). Önce birini kısaltın, birleştirin ya da eskitin.",
    target: "Geçersiz hedef: yalnızca kuralların hedefi olur (üst ajan, işçiler ya da 1–6 arası seviyeler).",
    overrides: "Yalnızca bir proje kuralı, geçerli bir genel kuralın yerine geçebilir.",
    move: {
      notRule: "Yalnızca geçerli bir genel kural ya da sizin sözünüze dayanan bir proje kuralı taşınabilir.",
      long: "Genel kural en çok {max} karakter olabilir. Önce kısaltın.",
      namesProject: "Metinde bir projenin adı, klasörü ya da bir görev numarası geçiyor. Genel yapmadan önce metni düzeltin.",
    },
    engineCannot: "{engine} hafıza ajanı olamıyor.",
    unknownModel: "Hafıza ajanı için bilinmeyen model: {model}",
    range: "Geçersiz değer: mesaj sayısı 1–200, boşta kalma 1–1440 dk, en az aralık 0–1440 dk olmalı.",
  },
  profiles: {
    nameRule: "Profil adı: en fazla 40 karakter (harf, rakam, boşluk, . _ -).",
    unknown: "Bilinmeyen profil: {name}",
    unknownModel: "Bu motorda böyle bir model yok: {model}",
    max: "En fazla {max} profil oluşturulabilir.",
    maxSkills: "Bir profile en fazla {max} beceri eklenebilir."
  },
  teams: {
    missing: "Takımlar veya mesaj eksik.",
    /** Author of a message the user writes into a team channel (CHANNEL.md): persisted. */
    userAuthor: "{name} (kullanıcı)",
    nameRule: "Takım adı: en fazla 40 karakter (harf, rakam, boşluk, . _ -).",
    startCycle: "Başlama sırası döngü oluşturuyor (A, B'yi; B de A'yı bekliyor)."
  },
  system: {
    recordingTooLong: "kayıt çok uzun",
    commandSlash: "Komut / ile başlamalı.",
    maxRules: "En fazla 60 kural.",
    badRule: "Geçersiz kural: {rule} — biçim: read_url(adres), read_file(yol), write_file(yol), command(komut)",
    levelUnknownModel: "Seviye {level}: bilinmeyen model \"{model}\"",
    fallbackUnknownEngine: "Seviye {level} yedeği: bilinmeyen motor",
    fallbackUnknownModel: "Seviye {level} yedeği: bilinmeyen model \"{model}\"",
    managerModelRequired: "Üst ajan motoru değişirken model de seçilmeli.",
    managerCannot: "{engine} üst ajan olamaz.",
    managerUnknownModel: "Üst ajan: bilinmeyen model \"{model}\"",
    parallelRange: "Paralel işçi sayısı 0–6 olmalı (0 = duraklat).",
    budgetInvalid: "Bütçe 0–{usd} $ ve 0–{tokens} token arasında bir sayı olmalı (boş = sınır yok).",
    cleanupDays: "Yaş sınırı 0–{max} gün olmalı (0 = kapalı).",
    workerCommands: {
      form: "Geçersiz komut: \"{command}\". Yalnızca program ve alt komut yazın (örn. npm test); tırnak, *, && gibi işaretler kullanılamaz.",
      shell: "\"{command}\" listeye eklenemez: içinde her komut çalıştırılabilir, bu da Tam izin demektir.",
      denied: "\"{command}\" listeye eklenemez: işi yayımlar veya ortak ayarları değiştirir.",
      count: "En fazla {max} komut eklenebilir.",
    },
    commandsRule: "Komutlar: en fazla 20 adet, yalnızca harf/rakam/. _ - (örn. dotnet, npm).",
    permissionMode: "İzin modu: edits, sandbox veya full.",
    limitsInvalid: "Günlük sınırlar geçersiz.",
    limitRange: "Günlük sınır 0–10000 arası tam sayı olmalı (0 = sınır yok).",
    context7Warning: "Context7 Claude ajanlarında etkin; Antigravity tarafı: {error}",
    pickFolderBusy: "Klasör seçici zaten açık."
  },
  folderPicker: {
    dialogTitle: "Proje klasörünü seçin",
    windowsOnly: "Klasör seçici yalnızca Windows'ta çalışır.",
    timeout: "Klasör seçici zaman aşımına uğradı.",
    failed: "Klasör seçici açılamadı."
  },
  stt: {
    modelLoadFailed: "model yüklenemedi",
    startFailed: "başlatılamadı",
    closed: "ses tanıma süreci kapandı",
    notReady: "ses tanıma hazır değil",
    timeout: "ses tanıma zaman aşımı"
  },
  context7: {
    agyListFailed: "agy bulunamadı veya MCP listesi alınamadı: {out}",
    agyDisableFailed: "agy'de Context7 kapatılamadı: {out}",
    agyAddFailed: "agy'ye Context7 eklenemedi: {out}"
  },
  usage: {
    quotaHit: "Son çalışma kota / hız sınırı hatasıyla bitti. Bu motorun kredisi bitmiş olabilir.",
    limitReached: "Bugünkü sınır doldu ({runs}/{limit} çalışma).",
    limitNear: "Bugünkü sınıra yaklaşıldı ({runs}/{limit} çalışma)."
  }
} satisfies Tree;
