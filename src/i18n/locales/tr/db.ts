import type { Tree } from "../../core.js";

/** Start-up errors about the state database (shown in the server log / launcher error). */
export default {
  cannotUpgrade: "Veritabanı sürümü {version} yükseltilemiyor: {file}",
  newerVersion: "Bu veritabanı daha yeni bir sürümle oluşturulmuş: {file}",
  openPanelOnce: "Paneli bir kez açın; durum yeni biçime taşınacak."
} satisfies Tree;
