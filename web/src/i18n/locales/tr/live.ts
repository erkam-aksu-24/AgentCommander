import type { Tree } from "../../core";

/** Messages for the live area. */
export default {
  sources: {
    none: "Kaynak yok: önce bir proje ekleyin",
    running: "● Çalışıyor: #{taskId} {title} ({agent})",
    project: "Proje: {name} (çalışma dizini)",
    last: "Son: #{taskId} {title} · çalışma {run}",
  },
  changes: {
    heading: "Değişiklikler",
    empty: "Henüz değişiklik yok. Ajan dosya yazdıkça burada görünür.",
    truncated: "… diff kısaltıldı",
    summary: { other: "{count} dosya · +{add} −{del}" },
    summaryLive: { other: "{count} dosya · +{add} −{del} · canlı" },
  },
  preview: {
    heading: "Önizleme",
    ownOrigin: "Panelin kendi adresi önizlenemez; çalışan uygulamanın adresini yazın",
    urlScheme: "Adres http:// veya https:// ile başlamalı",
    suggested: "önerilen: {url} (uygulama çalışırken)",
    orType: "veya bir adres: http://localhost:5173",
    noStatic: "Statik sayfa yok. Uygulamayı çalıştırıp şu adresi yazın: {url}",
    cannotOpen: "Önizleme açılamadı",
    unreachable: "Önizleme sunucusuna ulaşılamadı",
  },
  locks: {
    heading: "Aktif dosya kilitleri",
    count: { other: "{count} kilit" },
  },
  dev: {
    starting: "Başlatılıyor…",
    running: "Çalışıyor",
    exited: "Durdu",
    error: "Hata",
    heading: "Dev sunucusu",
    port: " · Port {port}",
    exitCode: " (çıkış kodu {code})",
    script: "Betik",
    start: "Başlat",
    stop: "Durdur",
    needsInstall: "node_modules yok; önce bağımlılıkları kurmanız gerekebilir.",
    noOutput: "(henüz çıktı yok)",
    unreachable: "Sunucuya ulaşılamadı",
  },
  view: {
    modeChanges: "Değişiklikler",
    modePreview: "Önizleme",
    modeBoth: "İkisi",
    sourceRun: "Kaynak çalışma",
    viewGroup: "Görünüm",
    autoRefresh: "Değişince yenile",
    urlLabel: "Önizleme adresi",
    open: "Aç",
    refresh: "Yenile",
  },
} satisfies Tree;
