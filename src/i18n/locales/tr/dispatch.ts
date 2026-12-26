import type { Tree } from "../../core.js";

/**
 * Server messages for dispatch: task log notes, run outputs and feed messages the dispatcher writes. These are persisted
 * (task log, run output, chat), so they are rendered once in the language active when written.
 */
export default {
  timeout: "Zaman aşımı: çalıştırma {minutes} dakika içinde bitmedi ve durduruldu.",
  /** chat-runner also recognises this prefix in a failed manager run's output (see chatReplyText). */
  prepError: "Hazırlık hatası: {error}",
  startFailed: "{engine} başlatılamadı: {error}",
  exitCode: "Çıkış kodu {code}.",
  stoppedByUser: "Durduruldu (kullanıcı).",
  managerNotConnected: "{engine} üst ajan olarak bağlı değil: Modeller › Motorlar › Üst ajan için bağla.",
  managerEngineUnavailable: "Üst ajan motoru kullanılamıyor: {engine}",
  unknownEngine: "Bilinmeyen motor: {engine}",
  mergeAborted: "Üst ajanın yarım kalan birleştirmesi geri alındı (git merge --abort): {branch}. Çakışma çözülmeden görev bitti sayılmamalı.",
  route: {
    taskModel: "görevde belirtilen model",
    level: "seviye {level}",
    profile: "seviye {level}, \"{name}\" profili",
    levelViaDefault: "seviye {level} (yedek: seviye 3)",
    builtIn: "yerleşik varsayılan",
    fallback: "seviye {level} yedeği ({key}: {kind})"
  },
  failKind: {
    quota: "kota/limit doldu",
    auth: "giriş yapılmamış",
    missing: "kurulu değil"
  },
  recovery: {
    runOutput: "\n[panel yeniden başlatıldı]",
    taskNote: "Panel yeniden başlatıldığı için görev geri alındı.",
    planNote: "Panel yeniden başlatıldı; planı tekrar başlatın.",
    interview: "Panel yeniden başlatıldı; Tekrar dene."
  },
  worker: {
    taskDeleted: "Görev silindi; çalıştırma başlatılmadı.",
    gaveUp: "{max} deneme sonuçsuz kaldı; otomatik çalıştırma durdu. Görevi/açıklamayı elle gözden geçirin.",
    attempt: "Deneme {n}/{max}; görev yeniden denenecek.",
    branch: "(git dalı: {branch})",
    failover: "{engine} ({model}): {kind}. Seviye {level} yedeğine geçiliyor → {nextEngine}: {nextModel}. Bu çalışma deneme sayılmaz.\n{summary}",
    engineMissing: "{engine} kurulu değil. Aracı kurun ya da Modeller sekmesinde seviye {level} için kurulu bir motor veya yedek seçin.",
    stopped: "Durduruldu (kullanıcı); kaldığı yerden yeniden denenecek.",
    noOutput: "(çıktı yok)",
    permissionPrompt: "Bu görev komut çalıştırma izni istedi ama izin modu buna izin vermiyor ({permission}). Ayarlar > İzin modu'nu \"Korumalı alan\" yapın, gereken komutu Ayarlar > \"İşçilerin çalıştırabileceği komutlar\" listesine ekleyin ya da görevi dosya düzenlemeye indirgeyin.\n{summary}",
    emptyOutput: "Uyarı: ajan çıktı vermedi; izin reddedilmiş olabilir. Sonucu inceleyin.",
    committed: "Değişiklikler dala commit edildi ({sha}).",
    commitFailed: "Uyarı: değişiklikler otomatik commit edilemedi: {error}",
    done: "Tamamlandı ({engine}: {model}, {why}) — inceleme bekliyor.",
    loginHint: "İpucu: {engine} girişi veya kotası sorunlu olabilir; Modeller > Zorluk → ajan'da bu seviyeye başka sağlayıcıdan bir yedek seçin.",
    exitCode: "Çıkış kodu {code} ({engine}: {model}).",
    started: "Başladı (seviye {level} → {engine}: {model} — {why})"
  },
  gate: {
    passed: "Otomatik kontrol geçti: {commands}.",
    failed: "Otomatik kontrol geçmedi: `{command}` hata verdi.",
    timedOut: "Otomatik kontrol geçmedi: `{command}` süresinde bitmedi ve durduruldu.",
    error: "Uyarı: otomatik kontrol çalıştırılamadı, sonuç doğrulanmadı. Bağımlılık kurulumu başarısız: `{command}`\n{output}"
  },
  memory: {
    busy: "Hafıza ajanı zaten çalışıyor; bitince yeniden deneyin.",
    noAgent: "Önce Modeller sekmesinden bir hafıza ajanı seçin.",
    nothingNew: "Kaydedilecek yeni bir şey yok.",
    done: "Hafıza güncellendi: {added} yeni, {updated} düzeltildi, {merged} birleştirildi, {stale} eskidi, {refused} reddedildi.",
  },
  plan: {
    managerBusy: "Üst ajan şu an başka bir işte; bitmesini bekleyin.",
    paused: "Duraklatıldı. Önce üstteki \"Devam et\"e basın.",
    projectNotFound: "Proje bulunamadı.",
    created: { other: "{count} görev oluşturuldu." },
    noRoadmap: "Yol haritası dosyası oluşmadı. {out}",
    ready: { other: "\"{name}\" için plan hazır: {count} görev oluşturuldu. Yol haritası: {path}" },
    failed: "\"{name}\" planı tamamlanamadı: {note}"
  }
} satisfies Tree;
