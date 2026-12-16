import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import type { ProxyOptions } from "vite";
import react from "@vitejs/plugin-react";

const target = "http://127.0.0.1:4777";
// The dashboard rejects cross-origin POSTs, so the dev proxy presents the server's own origin.
const proxy: ProxyOptions = {
  target,
  changeOrigin: true,
  configure: (p) => p.on("proxyReq", (r) => r.setHeader("origin", target)),
};

export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  base: "/",
  plugins: [react()],
  build: { outDir: "../dist/web", emptyOutDir: true, assetsDir: "app" },
  server: { proxy: { "/api": proxy, "/assets": proxy } },
  test: { name: "web", include: ["src/**/*.test.{ts,tsx}"], setupFiles: ["src/test-setup.ts"] },
});
