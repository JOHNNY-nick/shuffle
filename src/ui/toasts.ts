/** Notifications non bloquantes + annonces pour lecteurs d'écran (F-41, NF-10). */
import { h } from "./dom";
import { icon } from "./icons";

export type ToastKind = "info" | "error";

export class Toasts {
  constructor(
    private readonly container: HTMLElement,
    private readonly announcer: HTMLElement,
  ) {}

  show(
    message: string,
    kind: ToastKind = "info",
    action?: { label: string; run: () => void },
  ): void {
    const close = h(
      "button",
      { type: "button", class: "icon-btn", "aria-label": "Fermer la notification" },
      icon("close", 16),
    );
    const toast = h(
      "div",
      { class: kind === "error" ? "toast is-error" : "toast" },
      h("span", { class: "toast-text" }, message),
    );
    if (action) {
      const btn = h("button", { type: "button", class: "btn btn-small btn-ghost" }, action.label);
      btn.addEventListener("click", () => {
        action.run();
        toast.remove();
      });
      toast.append(btn);
    }
    toast.append(close);
    close.addEventListener("click", () => {
      toast.remove();
    });
    this.container.append(toast);
    while (this.container.children.length > 4) this.container.firstElementChild?.remove();
    if (kind === "error") this.announce(message);
    setTimeout(
      () => {
        toast.remove();
      },
      kind === "error" ? 9000 : 5000,
    );
  }

  /** Message vocalisé immédiatement (region aria-live assertive). */
  announce(message: string): void {
    this.announcer.textContent = "";
    // Laisser un tour de boucle pour que le changement soit détecté par les lecteurs d'écran.
    requestAnimationFrame(() => {
      this.announcer.textContent = message;
    });
  }
}
