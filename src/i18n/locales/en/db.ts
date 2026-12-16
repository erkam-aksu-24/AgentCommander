import type { Shape } from "../../core.js";
import type tr from "../tr/db.js";

/** English server messages for db. */
export default {
  cannotUpgrade: "Database version {version} cannot be upgraded: {file}",
  newerVersion: "This database was created by a newer version: {file}",
  openPanelOnce: "Open the panel once; the state will be migrated to the new format."
} satisfies Shape<typeof tr>;
