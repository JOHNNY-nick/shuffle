/** Dialogue Préférences : thème (F-42), données locales (F-34, F-35), diagnostic. */
import { formatBytes } from "../core/format";
import type { Library } from "../app/library";
import type { ObjectUrlRegistry } from "../services/object-urls";
import {
  cspViolationCount,
  diagnosticLog,
  fetchHeaderReport,
  outboundRequestCount,
  type HeaderReport,
} from "../services/diagnostics";
import { byId, h, setText } from "./dom";

export class SettingsView {
  readonly dialog: HTMLDialogElement;
  private headers: HeaderReport | null | undefined;

  constructor(
    root: Document,
    private readonly library: Library,
    private readonly urls: ObjectUrlRegistry,
  ) {
    this.dialog = byId(root, "#dlg-settings", HTMLDialogElement);
    for (const radio of this.dialog.querySelectorAll<HTMLInputElement>('input[name="theme"]')) {
      radio.addEventListener("change", () => {
        if (
          radio.checked &&
          (radio.value === "dark" || radio.value === "light" || radio.value === "system")
        ) {
          this.library.setPrefs({ theme: radio.value });
        }
      });
    }
  }

  /** CSP réellement servie (undefined tant que la vérification n'est pas faite). */
  get cspActive(): boolean | undefined {
    if (this.headers === undefined) return undefined;
    return this.headers?.csp?.includes("default-src 'self'") ?? false;
  }

  async loadHeaders(): Promise<void> {
    this.headers = await fetchHeaderReport();
  }

  async refresh(): Promise<void> {
    for (const radio of this.dialog.querySelectorAll<HTMLInputElement>('input[name="theme"]')) {
      radio.checked = radio.value === this.library.prefs.theme;
    }
    setText(byId(this.dialog, "#stat-count"), String(this.library.size));
    const storage = byId(this.dialog, "#stat-storage");
    if ("storage" in navigator) {
      const est = await navigator.storage.estimate().catch(() => undefined);
      setText(storage, est?.usage !== undefined ? formatBytes(est.usage) : "—");
    }
    if (this.headers === undefined) await this.loadHeaders();
    this.renderDiagnostics();
  }

  renderDiagnostics(): void {
    const csp = this.headers?.csp ?? null;
    const rows: [string, string, boolean | null][] = [
      ["Content Security Policy", csp ? "active" : "absente (mode développement ?)", csp !== null],
      [
        "Trusted Types imposés",
        this.headers?.trustedTypes ? "oui" : "non",
        this.headers?.trustedTypes ?? false,
      ],
      [
        "Anti-clickjacking (frame-ancestors)",
        this.headers?.frameAncestorsNone ? "oui" : "non",
        this.headers?.frameAncestorsNone ?? false,
      ],
      ["Requêtes réseau sortantes", String(outboundRequestCount()), outboundRequestCount() === 0],
      ["Violations CSP", String(cspViolationCount()), cspViolationCount() === 0],
      ["Source d'aléa du shuffle", "crypto.getRandomValues", true],
      ["Object URLs actives", String(this.urls.size), null],
      ["Contexte sécurisé (HTTPS)", window.isSecureContext ? "oui" : "non", window.isSecureContext],
    ];
    byId(this.dialog, "#diag-list").replaceChildren(
      ...rows.map(([label, value, ok]) =>
        h(
          "li",
          {},
          h("span", {}, label),
          h("span", { class: `diag-value${ok === null ? "" : ok ? " is-ok" : " is-bad"}` }, value),
        ),
      ),
    );
    const log = diagnosticLog();
    byId(this.dialog, "#diag-log").replaceChildren(
      ...(log.length === 0
        ? [h("li", {}, "Aucun événement.")]
        : log
            .slice(-30)
            .reverse()
            .map((e) =>
              h(
                "li",
                {},
                `${new Date(e.at).toLocaleTimeString("fr-FR")} [${e.level}] ${e.message}`,
              ),
            )),
    );
  }
}

/** Applique le thème (F-42) ; « système » suit prefers-color-scheme. */
export function applyTheme(theme: "dark" | "light" | "system"): void {
  const resolved =
    theme === "system"
      ? matchMedia("(prefers-color-scheme: light)").matches
        ? "light"
        : "dark"
      : theme;
  document.documentElement.dataset["theme"] = resolved;
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", resolved === "light" ? "#f6f5f1" : "#0d0d0f");
}
