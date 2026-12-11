/**
 * Panneau « Diagnostic » (cahier technique § 9) : observabilité 100 % locale.
 *
 * - Journal d'erreurs en mémoire (jamais envoyé nulle part).
 * - Compteur de requêtes réseau sortantes (autre origine) via PerformanceObserver.
 * - Compteur de violations CSP via l'événement `securitypolicyviolation`.
 * - Lecture des en-têtes réellement servis (CSP, Trusted Types) par une requête HEAD same-origin.
 */

export type LogLevel = "info" | "warn" | "error";

export interface LogEntry {
  readonly at: number;
  readonly level: LogLevel;
  readonly message: string;
}

const LOG_LIMIT = 100;
const log: LogEntry[] = [];
const listeners = new Set<() => void>();
let outbound = 0;
let cspViolations = 0;

function notify(): void {
  for (const l of listeners) l();
}

export function logDiagnostic(level: LogLevel, message: string): void {
  log.push({ at: Date.now(), level, message: message.slice(0, 500) });
  if (log.length > LOG_LIMIT) log.splice(0, log.length - LOG_LIMIT);
  if (level === "error") console.error(`[shuffle] ${message}`);
  else if (level === "warn") console.warn(`[shuffle] ${message}`);
  notify();
}

export function diagnosticLog(): readonly LogEntry[] {
  return log;
}

export function onDiagnosticsChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function outboundRequestCount(): number {
  return outbound;
}

export function cspViolationCount(): number {
  return cspViolations;
}

/** Une ressource est « sortante » si elle ne vient ni de notre origine ni d'un blob:/data: local. */
export function isOutbound(resourceUrl: string, origin: string): boolean {
  try {
    const u = new URL(resourceUrl, origin);
    if (u.protocol === "blob:" || u.protocol === "data:") return false;
    return u.origin !== origin;
  } catch {
    return true;
  }
}

export function startMonitoring(): void {
  if (typeof PerformanceObserver !== "undefined") {
    const countEntries = (entries: PerformanceEntryList): void => {
      let changed = false;
      for (const e of entries) {
        if (isOutbound(e.name, location.origin)) {
          outbound++;
          changed = true;
        }
      }
      if (changed) notify();
    };
    try {
      countEntries(performance.getEntriesByType("resource"));
      new PerformanceObserver((list) => {
        countEntries(list.getEntries());
      }).observe({ type: "resource", buffered: false });
    } catch {
      logDiagnostic("info", "PerformanceObserver indisponible : compteur réseau désactivé.");
    }
  }
  document.addEventListener("securitypolicyviolation", (e) => {
    cspViolations++;
    const where = e.sourceFile ? ` @ ${e.sourceFile}:${String(e.lineNumber)}` : "";
    const sample = e.sample ? ` « ${e.sample} »` : "";
    logDiagnostic(
      "error",
      `Violation CSP : ${e.effectiveDirective} (${e.blockedURI || "inline"})${where}${sample}`,
    );
  });
}

export interface HeaderReport {
  readonly csp: string | null;
  readonly trustedTypes: boolean;
  readonly frameAncestorsNone: boolean;
}

/** Interroge le serveur d'origine pour afficher la politique réellement appliquée. */
export async function fetchHeaderReport(): Promise<HeaderReport | null> {
  try {
    const res = await fetch(location.pathname, { method: "HEAD", cache: "no-store" });
    const csp = res.headers.get("content-security-policy");
    return {
      csp,
      trustedTypes: csp?.includes("require-trusted-types-for 'script'") ?? false,
      frameAncestorsNone: csp?.includes("frame-ancestors 'none'") ?? false,
    };
  } catch {
    return null;
  }
}
