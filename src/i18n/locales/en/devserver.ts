import type { Shape } from "../../core.js";
import type tr from "../tr/devserver.js";

/** English server messages for devserver. */
export default {
  noPackageJson: "There is no package.json in this folder; the dev server can only be started in Node projects.",
  noScript: "There is no dev/start/serve script in package.json.",
  noFreePort: "No free port found.",
  scriptMissing: "The \"{script}\" script is not in package.json.",
  needsInstall: "Warning: node_modules is missing. If the command fails, run \"{pm} install\" first.\n",
  noAddress: "\nNo address was found within {seconds} s. Check the output.\n"
} satisfies Shape<typeof tr>;
