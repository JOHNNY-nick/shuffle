// Serveur local minimal pour utiliser Shuffle hors ligne, sans dépendance.
// - écoute uniquement sur 127.0.0.1 (inaccessible depuis le réseau) ;
// - applique les en-têtes de sécurité de production (fichier _headers généré au build) ;
// - GET/HEAD uniquement, aucune sortie du dossier servi (anti path traversal).
// Usage : node serve.mjs [dossier] [port]
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { execFile } from "node:child_process";

const here = fileURLToPath(new URL(".", import.meta.url));
const root = resolve(process.argv[2] ?? join(here, "app"));
const port = Number(process.argv[3] ?? 4180);

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".json": "application/json",
  ".txt": "text/plain; charset=utf-8",
};

/** Lit les en-têtes « /* » du fichier _headers (même source que Nginx). */
async function loadHeaders() {
  const headers = {};
  try {
    const text = await readFile(join(root, "_headers"), "utf8");
    let inGlobal = false;
    for (const line of text.split(/\r?\n/)) {
      if (line.startsWith("/")) inGlobal = line.trim() === "/*";
      else if (inGlobal && line.startsWith("  ")) {
        const i = line.indexOf(":");
        headers[line.slice(2, i).trim()] = line.slice(i + 1).trim();
      }
    }
  } catch {
    console.warn("_headers introuvable : en-têtes de sécurité non appliqués.");
  }
  // Servi en HTTP local : HSTS et upgrade-insecure-requests sont sans objet.
  delete headers["Strict-Transport-Security"];
  if (headers["Content-Security-Policy"]) {
    headers["Content-Security-Policy"] = headers["Content-Security-Policy"]
      .split(";")
      .map((d) => d.trim())
      .filter((d) => d && d !== "upgrade-insecure-requests")
      .join("; ");
  }
  return headers;
}

const security = await loadHeaders();

const server = createServer(async (req, res) => {
  for (const [k, v] of Object.entries(security)) res.setHeader(k, v);
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { Allow: "GET, HEAD" }).end();
    return;
  }
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url ?? "/", "http://localhost").pathname);
  } catch {
    res.writeHead(400).end();
    return;
  }
  const file = normalize(join(root, pathname));
  if (file !== root && !file.startsWith(root + sep)) {
    res.writeHead(403).end();
    return;
  }
  let target = file;
  try {
    if ((await stat(target)).isDirectory()) target = join(target, "index.html");
  } catch {
    target = join(root, "index.html"); // SPA
  }
  try {
    const body = await readFile(target);
    res.writeHead(200, {
      "Content-Type": TYPES[extname(target)] ?? "application/octet-stream",
      "Cache-Control": target.includes(`${sep}assets${sep}`)
        ? "public, max-age=31536000, immutable"
        : "no-cache",
    });
    res.end(req.method === "HEAD" ? undefined : body);
  } catch {
    res.writeHead(404).end();
  }
});

server.listen(port, "127.0.0.1", () => {
  const url = `http://127.0.0.1:${String(port)}/`;
  console.log(`Shuffle est prêt : ${url}`);
  console.log("Laissez cette fenêtre ouverte pendant l'utilisation. Ctrl+C pour arrêter.");
  if (process.env.SHUFFLE_NO_OPEN !== "1") {
    // execFile : arguments passés sans interprétation par un shell.
    const [bin, args] =
      process.platform === "win32"
        ? ["cmd.exe", ["/c", "start", "", url]]
        : [process.platform === "darwin" ? "open" : "xdg-open", [url]];
    execFile(bin, args, () => undefined);
  }
});
