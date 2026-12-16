import type { Tree } from "../../core.js";

/** Server messages for changes/preview: source resolution and diff errors shown in the Live/Changes views. */
export default {
  invalidSource: "Geçersiz kaynak.",
  projectNotFound: "Proje bulunamadı.",
  projectFolderNotFound: "Proje klasörü bulunamadı: {path}",
  runNotFound: "Çalışma bulunamadı.",
  runLabel: "#{task} · çalışma {run}",
  branchGone: "Dal ve çalışma klasörü artık yok: {branch}",
  runFolderGone: "Bu çalışmanın klasörü artık yok.",
  notGit: "Bu klasör bir git deposu değil; değişiklik izleme için git gerekir (önizleme yine çalışır).",
  diffFailed: "Karşılaştırma yapılamadı (henüz commit yok olabilir): {error}",
  fileNotChanged: "Bu dosya değişiklik listesinde yok.",
  fileMissing: "Dosya yok."
} satisfies Tree;
