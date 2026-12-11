/** Dialogues natifs <dialog> : focus piégé, Échap pour fermer, accessibles par défaut. */
import { byId, setText } from "./dom";
import { icon } from "./icons";

export function wireCloseButtons(dialog: HTMLDialogElement): void {
  for (const btn of dialog.querySelectorAll<HTMLButtonElement>("[data-close]")) {
    if (btn.classList.contains("icon-btn") && !btn.querySelector("svg")) btn.append(icon("close"));
    btn.addEventListener("click", () => {
      dialog.close();
    });
  }
  // Clic sur le fond (hors du contenu) : fermeture.
  dialog.addEventListener("click", (e) => {
    if (e.target === dialog) {
      const r = dialog.getBoundingClientRect();
      const inside =
        e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
      if (!inside) dialog.close();
    }
  });
}

/** Ouvre un dialogue modal ; le focus revient à l'élément d'origine à la fermeture. */
export function openModal(dialog: HTMLDialogElement): void {
  if (dialog.open) return;
  const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  dialog.addEventListener(
    "close",
    () => {
      opener?.focus();
    },
    { once: true },
  );
  dialog.showModal();
}

export function confirmDialog(
  root: ParentNode,
  opts: { title: string; text: string; confirm: string },
): Promise<boolean> {
  const dialog = byId(root, "#dlg-confirm", HTMLDialogElement);
  const ok = byId(dialog, "#dlg-confirm-ok", HTMLButtonElement);
  const cancel = byId(dialog, "#dlg-confirm-cancel", HTMLButtonElement);
  setText(byId(dialog, "#dlg-confirm-title"), opts.title);
  setText(byId(dialog, "#dlg-confirm-text"), opts.text);
  setText(ok, opts.confirm);
  return new Promise((resolve) => {
    let result = false;
    const onOk = (): void => {
      result = true;
      dialog.close();
    };
    const onCancel = (): void => {
      dialog.close();
    };
    ok.addEventListener("click", onOk);
    cancel.addEventListener("click", onCancel);
    dialog.addEventListener(
      "close",
      () => {
        ok.removeEventListener("click", onOk);
        cancel.removeEventListener("click", onCancel);
        resolve(result);
      },
      { once: true },
    );
    openModal(dialog);
    cancel.focus();
  });
}
