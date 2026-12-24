import type { Tree } from "../../core.js";

/**
 * Server messages for chat: dashboard feed messages and slash-command replies. Chat messages are persisted: they are rendered
 * once, in the language active when written. The command words themselves ("/planla", "/durum"…) are parsed in code, not here.
 */
export default {
  paused: "Duraklatıldı: yeni iş başlamayacak; çalışanlar bitince duracak.",
  pausedNow: "Duraklatıldı: çalışan işler durduruldu, yapılacaklara döndü.",
  resumed: "Devam edildi: kaldığı yerden sürüyor.",
  noReply: "Mesajınıza yanıt üretemedim.",
  noReplyRetry: "Mesajınıza yanıt üretemedim; bir kez daha deneyeceğim.",
  teamChannel: "Takım yazışması ({team} ↔ {peer}):\n{text}",
  autoReviewFailed: "Otomatik inceleme #{ids} için sonuç üretemedi; lütfen elle bakın.",
  budget: {
    usd: "{spent} $ / {limit} $",
    tokens: "{spent} / {limit} token",
    all: "Günlük bütçe doldu ({amount}). Yeni görev ve otomatik inceleme başlatılmıyor, süren işler tamamlanıyor. Gece yarısı kendiliğinden devam eder; sınırı Kullanım ekranından değiştirebilirsiniz.",
    project: "\"{name}\" projesinin günlük bütçesi doldu ({amount}). Bu projede yeni görev ve otomatik inceleme başlatılmıyor, süren işler tamamlanıyor. Gece yarısı kendiliğinden devam eder; sınırı Kullanım ekranından değiştirebilirsiniz.",
  },
  commands: {
    help: [
      "Komutlar (üst ajana gitmez, panel anında işler):",
      "/durum — panonun özeti",
      "/duraklat [simdi] — yeni iş başlatmayı durdurur; 'simdi' çalışanları da durdurur",
      "/devam — devam ettirir",
      "/planla <proje> — projeyi üst ajana planlatır",
      "/triyaj — engelli görevleri üst ajana yeniden inceletir",
      "/yeniden <görev no> — görevi yeniden açar (deneme sayacı sıfırlanır)",
      "/not <görev no> <metin> — göreve not ekler",
      "/model [<motor>:]<model> — üst ajanın motoru, modeli ve eforu (ör. opus-high, claude:opus); motor yazılmazsa aynı kalır",
      "/dil <tr|en> — çıktı dili",
      "/temizle — üst ajanın konuşma bağlamını sıfırlar (hafıza notu korunur)",
      "/compact — üst ajan durumu özetleyip hafıza notuna yazar, sonra bağlam temizlenir",
      "/senkronla [liste] — Claude Code'daki becerileri (Figma gibi eklentiler dahil) kütüphaneye ekler; 'liste' yalnızca eklenecekleri gösterir",
      "/<beceri adı> <istek> — kütüphanedeki bir beceriyi üst ajana uygulatır (örn. /awwwards portfolyo sitesi yap). / yazınca beceriler listelenir."
    ].join("\n"),
    status: {
      line: "Durum: {state} · üst ajan {engine} {model} · paralel {parallel}",
      paused: "DURAKLATILMIŞ",
      running: "çalışıyor",
      tasks: "Görevler: yapılacak {todo}, devam {inProgress}, inceleme {review}, engelli {blocked}, bitti {done}",
      workers: "Çalışan işçi: {count}{ids}",
      blocked: "Engelli: {list}"
    },
    pausedNow: { other: "Duraklatıldı; {count} çalışma durduruldu, görevler yapılacaklara döndü." },
    planUsage: "Kullanım: /planla <proje>. Projeler: {projects}",
    none: "yok",
    planStarted: "\"{name}\" için plan başlatıldı.",
    planFailed: "Plan başlatılamadı: {error}",
    triaged: { other: "{count} engelli görev üst ajana yeniden inceletilecek (duraklatılmış değilse birkaç saniye içinde)." },
    noBlocked: "Engelli görev yok.",
    reopenUsage: "Kullanım: /yeniden <görev no>",
    /** Task log note: persisted. */
    reopenedNote: "Komutla yeniden açıldı.",
    reopened: "#{id} yeniden açıldı.",
    noteUsage: "Kullanım: /not <görev no> <metin>",
    noteAdded: "#{id} görevine not eklendi.",
    modelUsage: "Kullanım: /model [<motor>:]<model> (ör. opus-high, claude:opus). Şu an: {current}",
    modelSet: "Üst ajan: {engine} {model}",
    langUsage: "Kullanım: /dil <tr|en>. Şu an: {current}",
    langTr: "Çıktı dili: Türkçe",
    syncAdded: { other: "Eklendi: {count} beceri{refs}. Kütüphanede zaten olan: {present}.\n{names}" },
    syncWouldAdd: { other: "Eklenecek: {count} beceri. Kütüphanede zaten olan: {present}.\n{names}" },
    syncRefs: { other: " ve {count} referans dosyası" },
    syncNone: { other: "Yeni beceri yok: Claude Code'daki {count} becerinin hepsi kütüphanede." },
    cleared: "Üst ajanın konuşma bağlamı sıfırlandı: eski mesajlar ona bir daha gösterilmez. Hafıza notu (varsa) korunur.",
    compacting: "Üst ajan durumu ve kararları özetleyip hafıza notuna yazacak; bitince konuşma bağlamı temizlenir.",
    unknown: "Bilinmeyen komut: /{cmd}. Komutlar için /yardim yazın; beceriler için / yazınca listelenir."
  }
} satisfies Tree;
