/** Turns raw transport / server failures into short Turkish messages; the raw text stays in `detail`. */
export type FriendlyError = { message: string; detail?: string };

export function httpStatusMessage(status: number): string {
  if (status === 400 || status === 422) return "İstek geçersiz.";
  if (status === 401 || status === 403) return "Bu işlem için yetkiniz yok.";
  if (status === 404) return "İstenen kayıt bulunamadı.";
  if (status === 408 || status === 504) return "Sunucu zamanında yanıt vermedi.";
  if (status === 409) return "İşlem şu anki durumla çakışıyor; sayfayı yenileyip tekrar deneyin.";
  if (status === 413) return "Gönderilen veri çok büyük.";
  if (status === 429) return "Çok fazla istek gönderildi; biraz bekleyip tekrar deneyin.";
  if (status >= 500) return "Sunucuda bir hata oluştu; biraz sonra tekrar deneyin.";
  return "İstek başarısız oldu.";
}

const STATUS_ONLY = /^(?:HTTP\s*)?(\d{3})$/i;
const NETWORK = /failed to fetch|networkerror|load failed|network request failed|fetch failed/i;

/** `raw` may be an Error, a message string, or a bare status like "500" / "HTTP 500". */
export function friendlyError(raw: unknown, status?: number): FriendlyError {
  if (raw instanceof Error) {
    if (raw.name === "TimeoutError" || raw.name === "AbortError") return { message: "İstek zaman aşımına uğradı.", detail: raw.message };
    if (NETWORK.test(raw.message)) return { message: "Sunucuya bağlanılamıyor.", detail: raw.message };
    return friendlyError(raw.message, status);
  }
  const text = typeof raw === "string" ? raw.trim() : raw == null ? "" : String(raw);
  const m = STATUS_ONLY.exec(text);
  if (m) return { message: httpStatusMessage(Number(m[1])), detail: "HTTP " + m[1] };
  if (!text) return status ? { message: httpStatusMessage(status), detail: "HTTP " + status } : { message: "Bilinmeyen bir hata oluştu." };
  if (NETWORK.test(text)) return { message: "Sunucuya bağlanılamıyor.", detail: text };
  // A message the server wrote itself is already meant for people.
  return { message: text };
}
