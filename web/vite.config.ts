import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { brotliCompressSync } from "node:zlib";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";
import { wordsApart } from "./words-apart.ts";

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

type Files = Record<string, { type: string; fileName: string; isEntry?: boolean; facadeModuleId?: string | null; imports?: string[]; code?: string }>;

/** The first script with everything that has to be there before it can run. `also`: and this one, `/src/later/chat.ts`. */
function firstOf(files: Files, also?: string): string[] {
  const all = Object.values(files).filter(({ isEntry, facadeModuleId }) => isEntry || (also && facadeModuleId?.endsWith(also))).map(({ fileName }) => fileName);
  for (const name of all) all.push(...(files[name]?.imports ?? []).filter((next) => !all.includes(next)));
  return all;
}

/** In bytes, before it is pressed. A phone far away sees no list of chats and no chat until it has all of that and has read it. */
const MOST = { screen: 730_000, chat: 1_400_000 };

/** The page was one piece of 1.4 MB once. Nobody noticed how it grew, so now the build does. */
const lightAtFirst = (): Plugin => ({
  name: "light-at-first",
  apply: "build",
  generateBundle(_, bundle) {
    const files = bundle as Files;
    for (const [what, scripts] of [["screen", firstOf(files)], ["chat", firstOf(files, "/src/later/chat.ts")]] as const) {
      const size = scripts.reduce((sum, name) => sum + Buffer.byteLength(files[name]?.code ?? ""), 0);
      if (size <= MOST[what]) continue;
      const [now, most] = [size, MOST[what]].map((bytes) => Math.round(bytes / 1000));
      this.error(`The first ${what} needs ${now} KB of script, and ${most} KB is the limit. What not everybody needs at once comes later: src/lib/later.tsx.`);
    }
  },
});

/**
 * The files that come later stand in the page by name, so that the worker of a phone keeps them together with it (public/sw.js). "later" means nothing
 * to a browser, and that is wanted: with "prefetch" Chrome loads all of them beside the first script, and over a slow line that one is late.
 */
const laterByName = (): Plugin => ({
  name: "later-by-name",
  apply: "build",
  transformIndexHtml: {
    order: "post",
    handler(_, { bundle }) {
      const first = firstOf((bundle ?? {}) as Files);
      const later = Object.values(bundle ?? {}).filter(({ type, fileName }) => type === "chunk" && !first.includes(fileName));
      return later.map(({ fileName }) => ({ tag: "link", attrs: { rel: "later", href: `/${fileName}` }, injectTo: "head" as const }));
    },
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
  plugins: [wordsApart(), react(), tailwindcss(), pressed(), lightAtFirst(), laterByName(), wordsFirst()],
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
    // Only the first screen has a limit, and that one ends the build (`lightAtFirst`).
    chunkSizeWarningLimit: 1000,
  },
  // The slate of the companion on the desktop is a page of its own (src/slate). Built together the two would share their script,
  // and then every phone would have to fetch two.
  environments: { slate: { consumer: "client", build: { rollupOptions: { input: "slate.html" }, emptyOutDir: false } } },
  builder: {
    async buildApp({ build, environments }) {
      await build(environments.client!);
      await build(environments.slate!);
    },
  },
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
    // Not one of them measures time. On a Mac out of memory a test that loads the page anew only waits long for its files.
    testTimeout: 60_000,
  },
});
