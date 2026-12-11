/** Raccourcis clavier globaux (F-13). Inactifs pendant la saisie et dans les dialogues. */
import { isEditable } from "./dom";

export interface ShortcutActions {
  togglePlay(): void;
  seek(direction: 1 | -1): void;
  volume(direction: 1 | -1): void;
  mute(): void;
  fullscreen(): void;
  next(): void;
  previous(): void;
  shuffle(): void;
  repeat(): void;
  add(): void;
  help(): void;
}

export function bindShortcuts(actions: ShortcutActions): void {
  document.addEventListener("keydown", (e) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    if (isEditable(e.target)) return;
    if (document.querySelector("dialog[open]")) return;
    const target = e.target instanceof HTMLElement ? e.target : null;
    const onButton = target instanceof HTMLButtonElement || target?.tagName === "SUMMARY";
    const onRange = target instanceof HTMLInputElement && target.type === "range";

    let handled = true;
    switch (e.key) {
      case " ":
        if (onButton) return; // Espace active déjà le bouton focalisé
        actions.togglePlay();
        break;
      case "k":
      case "K":
        actions.togglePlay();
        break;
      case "ArrowLeft":
        if (onRange) return;
        actions.seek(-1);
        break;
      case "ArrowRight":
        if (onRange) return;
        actions.seek(1);
        break;
      case "ArrowUp":
        if (onRange || target?.dataset["action"] === "handle") return;
        actions.volume(1);
        break;
      case "ArrowDown":
        if (onRange || target?.dataset["action"] === "handle") return;
        actions.volume(-1);
        break;
      case "m":
      case "M":
        actions.mute();
        break;
      case "f":
      case "F":
        actions.fullscreen();
        break;
      case "n":
      case "N":
        actions.next();
        break;
      case "p":
      case "P":
        actions.previous();
        break;
      case "s":
      case "S":
        actions.shuffle();
        break;
      case "r":
      case "R":
        actions.repeat();
        break;
      case "o":
      case "O":
        actions.add();
        break;
      case "?":
        actions.help();
        break;
      default:
        handled = false;
    }
    if (handled) e.preventDefault();
  });
}
