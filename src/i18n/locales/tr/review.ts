import type { Tree } from "../../core.js";

/** Server messages for the user's review of a task: merge results and the send-back note. The latter is persisted in the task log. */
export default {
  notInReview: "Görev artık incelemede değil; panodaki güncel durumuna bakın.",
  changed: "İş, siz baktıktan sonra değişti. Yeni hâli yüklendi; bakıp yeniden onaylayın.",
  busy: "Bu projede başka bir birleştirme sürüyor. Birazdan yeniden deneyin.",
  commitFailed: "Görev klasöründeki kaydedilmemiş değişiklikler dala eklenemedi: {error}",
  gitBusy: "Proje klasöründe yarım kalmış bir birleştirme var ({path}). Önce onu bitirin ya da iptal edin.",
  detached: "Proje klasörü bir dalda değil ({path}). Önce birleştirmenin yapılacağı dala geçin.",
  conflict: "Birleştirilmedi: şu dosyalar projenin güncel hâliyle çakışıyor: {files}. Proje klasörüne dokunulmadı.",
  dirty: "Birleştirilmedi: proje klasöründe kaydedilmemiş değişiklikleriniz var: {files}. Önce commit edin ya da kenara alın (git stash).",
  mergeFailed: "Birleştirilemedi: {error}",
  merged: "Onaylandı, dal projeye birleştirildi.",
  approved: "Onaylandı.",
  requested: "Değişiklik istendi:",
  removedLine: "silinen satır",
  emptyRequest: "Ne değişmesi gerektiğini yazın ya da en az bir satıra yorum ekleyin.",
  invalidRequest: "İstek geçersiz ya da çok uzun: en fazla {comments} yorum, yorum başına {each}, toplam {total} karakter."
} satisfies Tree;
