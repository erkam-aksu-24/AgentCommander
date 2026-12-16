import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { defineConfig } from "vitest/config";

// Backend unit tests (node environment) live in test/server; the panel's tests run from web/vite.config.ts.
// COLLAB_DIR points at a throwaway folder so modules that resolve it at import time never touch the real state.
const collabDir = mkdtempSync(path.join(os.tmpdir(), "agentcommander-vitest-"));

export default defineConfig({
  test: {
    projects: [
      "web/vite.config.ts",
      {
        test: {
          name: "server",
          environment: "node",
          include: ["test/server/**/*.test.ts"],
          env: { COLLAB_DIR: collabDir }
        }
      }
    ],
    coverage: {
      provider: "v8",
      reporter: ["text-summary"],
      include: ["src/**/*.ts", "web/src/**/*.{ts,tsx}"],
      exclude: ["**/*.test.{ts,tsx}"]
    }
  }
});
