import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize, sep } from "node:path";
import { gzipSync } from "node:zlib";

/** Shows the built page on this Mac: `pnpm serve`, http://localhost:5700. Packs texts as a web host does. */

const root = join(import.meta.dirname, "dist");
const port = Number(process.argv[2] ?? 5700);
const types: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

createServer(async (request, response) => {
  const { pathname } = new URL(request.url ?? "/", "http://localhost");
  const path = normalize(join(root, decodeURIComponent(pathname.endsWith("/") ? `${pathname}index.html` : pathname)));
  const file = path.startsWith(root + sep) ? await readFile(path).catch(() => undefined) : undefined;
  if (!file) return response.writeHead(404).end();
  const type = types[extname(path)] ?? "application/octet-stream";
  const isText = /^text|svg/.test(type);
  response.writeHead(200, { "content-type": type, ...(isText ? { "content-encoding": "gzip" } : {}) });
  response.end(isText ? gzipSync(file) : file);
}).listen(port, "127.0.0.1", () => console.log(`http://localhost:${port}`));
