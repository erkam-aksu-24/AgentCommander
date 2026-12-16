import type { Tree } from "../../core.js";

/** Server messages for the dev server (Live tab): detection reasons, errors and log lines shown in the panel. */
export default {
  noPackageJson: "Bu klasörde package.json yok; dev sunucusu yalnızca Node projelerinde başlatılabilir.",
  noScript: "package.json içinde dev/start/serve betiği yok.",
  noFreePort: "Boş port bulunamadı.",
  scriptMissing: "\"{script}\" betiği package.json içinde yok.",
  needsInstall: "Uyarı: node_modules yok. Komut başarısız olursa önce \"{pm} install\" çalıştırın.\n",
  noAddress: "\n{seconds} sn içinde bir adres bulunamadı. Çıktıyı kontrol edin.\n"
} satisfies Tree;
