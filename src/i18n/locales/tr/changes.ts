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
  fileMissing: "Dosya yok.",
  /** Shown inside the preview iframe by the preview server. */
  previewFileMissing: "Dosya yok: {path}",
  previewNoIndex: "Bu klasörde statik bir index.html yok. Uygulamayı çalıştırıp adresini (örn. http://127.0.0.1:5080) panelin üstündeki adres kutusuna yazın."
} satisfies Tree;
