import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  server: {
    port: 5290,
    strictPort: true,
    proxy: { "/api": process.env.GORYNYCH_CORE ?? "http://127.0.0.1:8800" },
  },
  build: {
    outDir: "dist",
    target: ["safari17", "chrome120"],
    // Fonts stay files: inlined into the stylesheet they would all load at once, whatever the text needs.
    assetsInlineLimit: 0,
    // One script on purpose: it comes from the Mac nearby, and the browser keeps it until the next version.
    chunkSizeWarningLimit: 1000,
  },
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
  },
});
