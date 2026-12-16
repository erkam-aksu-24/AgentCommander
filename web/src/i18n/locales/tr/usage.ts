import type { Tree } from "../../core";

/** Messages for the usage area. */
export default {
  dur: { hm: "{h} sa {m} dk", ms: "{m} dk {s} sn", s: "{s} sn" },
  warning: { ok: "Normal", near: "Sınıra yakın", over: "Sınır doldu", quota: "Kota hatası" },
  sparkTitle: "{date}: {runs} çalışma, {errors} hata",
  limit: {
    title: "Kendi koyduğunuz günlük çalışma sınırı. Sağlayıcının gerçek kotası değildir.",
    label: "Günlük sınır (Boş = sınır yok)",
    placeholder: "Boş = sınır yok",
    save: "Kaydet",
  },
  runsCount: { other: "{count} çalışma" },
  stat: { today: "Bugün", day: "Gün", period: "Dönem", total: "Toplam", avg: "Ort.", errors: "Hata", quotaHits: "Kota hatası" },
  todayOfLimit: "Bugün {runs}/{limit}",
  meta: {
    workers: "İşçi {worker} · Üst ajan {manager}",
    stopped: "Durdurulan {n}",
    running: "Süren {n}",
    lastRun: "Son çalışma {when}",
    noRuns: "Henüz çalışma yok",
  },
  lastError: "Son hata {when}: {text}",
  noOutput: "(çıktı yok)",
  periodLabel: "Dönem",
  days: { other: "{count} gün" },
  info: "Buradaki günlük sınır alanı sizin kendi koyduğunuz yerel bir uyarı eşiğidir; sağlayıcının gerçek fatura veya API kotası değildir. Sayılar kayıtlı çalışmalardan hesaplanır, token veya kredi bilgisi yoktur. Kota uyarısı, çıktısında 429, \"rate limit\", \"quota\" gibi ifadeler geçen başarısız çalışmalardan gelir.",
  oldest: " En eski kayıt: {when}.",
  loadFailed: "Kullanım verisi alınamadı: {error}",
  loading: "Yükleniyor…",
} satisfies Tree;
