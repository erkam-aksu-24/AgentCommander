import type { Tree } from "../../core.js";

/** Removing the branches and worktree folders that finished tasks left behind. Notes and messages are persisted. */
export default {
  changed: "\"{branch}\" bu arada değişti ya da yeniden kullanılıyor; dokunulmadı. Listeyi yenileyin.",
  busy: "Şu an başka bir temizlik sürüyor. Birazdan yeniden deneyin.",
  invalid: "Geçersiz temizlik isteği.",
  snapshotFailed: "\"{branch}\" için kaydedilmemiş değişiklikler commit edilemedi; klasöre dokunulmadı.",
  folderFailed: "Klasör silinemedi, içindeki bir dosya açık olabilir: {folder}",
  branchFailed: "\"{branch}\" dalı silinemedi.",
  folderNote: "Çalışma klasörü silindi; iş \"{branch}\" dalında duruyor ({sha}).",
  branchNote: "Görev dalı silindi: {branch}. Geri almak için proje klasöründe: git branch {branch} {sha} (git silinen işi bir süre sonra tamamen kaldırır).",
  expired: { other: "{count} eski görev klasörü silindi ({days} günden uzun süredir dokunulmamış). Dalları duruyor." }
} satisfies Tree;
