import type { Tree } from "../../core";

/** Friendly messages for transport / server failures. */
export default {
  http: {
    badRequest: "İstek geçersiz.",
    forbidden: "Bu işlem için yetkiniz yok.",
    notFound: "İstenen kayıt bulunamadı.",
    timeout: "Sunucu zamanında yanıt vermedi.",
    conflict: "İşlem şu anki durumla çakışıyor; sayfayı yenileyip tekrar deneyin.",
    tooLarge: "Gönderilen veri çok büyük.",
    tooMany: "Çok fazla istek gönderildi; biraz bekleyip tekrar deneyin.",
    server: "Sunucuda bir hata oluştu; biraz sonra tekrar deneyin.",
    failed: "İstek başarısız oldu.",
  },
  requestTimeout: "İstek zaman aşımına uğradı.",
  offline: "Sunucuya bağlanılamıyor.",
  unknown: "Bilinmeyen bir hata oluştu.",
} satisfies Tree;
