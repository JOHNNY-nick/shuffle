/// <reference types="vitest/config" />
import { readFileSync } from "node:fs";
import { defineConfig, type Plugin } from "vite";

/**
 * Source unique de vérité pour les en-têtes de sécurité : deploy/security-headers.conf
 * (inclus par Nginx). On le relit ici pour que `vite preview` — utilisé par les tests E2E
 * et Lighthouse CI — serve exactement la même CSP que la production.
 */
function securityHeaders(): Record<string, string> {
  const conf = readFileSync("./deploy/security-headers.conf", "utf8");
  const headers: Record<string, string> = {};
  for (const match of conf.matchAll(/^add_header\s+([\w-]+)\s+"([^"]*)"\s+always;$/gm)) {
    const [, name, value] = match;
    if (name && value !== undefined) headers[name] = value;
  }
  return headers;
}

/**
 * `vite preview` sert en HTTP sur localhost : `upgrade-insecure-requests` y est retiré, car
 * WebKit réécrit sinon les URLs locales en https:// et l'application ne charge plus.
 * C'est le SEUL écart avec la politique de production, servie en HTTPS.
 */
function previewHeaders(): Record<string, string> {
  const headers = securityHeaders();
  const csp = headers["Content-Security-Policy"];
  if (csp) {
    headers["Content-Security-Policy"] = csp
      .split(";")
      .map((d) => d.trim())
      .filter((d) => d !== "upgrade-insecure-requests")
      .join("; ");
  }
  return headers;
}

/** Génère `dist/_headers` (Cloudflare Pages) à partir de la même source que Nginx. */
function cloudflareHeaders(): Plugin {
  return {
    name: "shuffle:cloudflare-headers",
    apply: "build",
    generateBundle() {
      const lines = Object.entries(securityHeaders()).map(([k, v]) => `  ${k}: ${v}`);
      this.emitFile({
        type: "asset",
        fileName: "_headers",
        source: [
          "# Généré depuis deploy/security-headers.conf — ne pas modifier à la main.",
          "/*",
          ...lines,
          "/assets/*",
          "  Cache-Control: public, max-age=31536000, immutable",
          "",
        ].join("\n"),
      });
    },
  };
}

export default defineConfig({
  plugins: [cloudflareHeaders()],
  build: {
    target: "es2022",
    sourcemap: false,
    assetsInlineLimit: 0, // aucun asset en data: — tout est servi par 'self'
    reportCompressedSize: true,
  },
  preview: {
    headers: previewHeaders(),
  },
  test: {
    environment: "happy-dom",
    include: ["tests/unit/**/*.test.ts"],
    setupFiles: ["tests/unit/setup.ts"],
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      exclude: ["src/main.ts", "src/types/**", "src/ui/**"],
      reporter: ["text", "html", "lcov"],
      thresholds: {
        lines: 80,
        functions: 80,
        branches: 75,
        statements: 80,
        "src/core/**": { lines: 90, functions: 90, branches: 85, statements: 90 },
      },
    },
  },
});
