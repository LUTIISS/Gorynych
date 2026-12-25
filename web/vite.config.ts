import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { brotliCompressSync } from "node:zlib";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";

/** A phone far away gets the script a quarter as large. The service gives this one to whoever can read it (apps/server/src/page.rs). */
const pressed = (): Plugin => ({
  name: "pressed",
  apply: "build",
  async writeBundle({ dir }, files) {
    const large = Object.values(files).filter(({ fileName }) => /\.(js|css)$/.test(fileName));
    await Promise.all(
      large.map((file) => writeFile(join(dir!, `${file.fileName}.br`), brotliCompressSync(file.type === "chunk" ? file.code : file.source))),
    );
  },
});

/** Behind the words for whoever waits: Safari paints nothing at all while a style sheet in the head is on its way. */
const wordsFirst = (): Plugin => ({
  name: "words-first",
  apply: "build",
  transformIndexHtml: {
    order: "post",
    handler(html) {
      const files = html.match(/ *<(script type="module"|link rel="stylesheet")[^\n]*\n/g) ?? [];
      return files.reduce((rest, file) => rest.replace(file, ""), html).replace("  </body>", `${files.toSorted().join("")}  </body>`);
    },
  },
});

/** The running service, or `pnpm mock`. */
const CORE = process.env.GORYNYCH_CORE ?? "http://127.0.0.1:8800";

export default defineConfig({
  plugins: [react(), tailwindcss(), pressed(), wordsFirst()],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  server: {
    port: 5290,
    strictPort: true,
    proxy: {
      "/api": {
        target: CORE,
        changeOrigin: true,
        // The service changes nothing for a page that comes from elsewhere, and this one only seems to.
        configure: (proxy) => void proxy.on("proxyReq", (request) => void request.setHeader("origin", CORE)),
      },
    },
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
    // Not one of them measures time. On a Mac out of memory a test that loads the page anew only waits long for its files.
    testTimeout: 60_000,
  },
});
