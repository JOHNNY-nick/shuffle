/**
 * Construction du DOM sans HTML sérialisé (S-03, menace T1).
 *
 * - Le texte passe exclusivement par `textContent` : un nom de fichier comme
 *   `<img src=x onerror=alert(1)>.mp4` est affiché littéralement.
 * - Les attributs d'événements (`on*`) et `style` sont refusés : pas de JS ni de CSS inline
 *   (compatibles CSP `script-src 'self'` / `style-src 'self'`).
 * - `innerHTML` & co sont interdits par ESLint (no-unsanitized) et bloqués par Trusted Types.
 */

type Child = Node | string | null | undefined | false;
type AttrValue = string | number | boolean | null | undefined;

const FORBIDDEN_ATTR = /^(on|style$|srcdoc$)/i;

export function setAttrs(el: Element, attrs: Record<string, AttrValue>): void {
  for (const [name, value] of Object.entries(attrs)) {
    if (FORBIDDEN_ATTR.test(name)) throw new Error(`Attribut interdit : ${name}`);
    if (value === false || value === null || value === undefined) el.removeAttribute(name);
    else el.setAttribute(name, value === true ? "" : String(value));
  }
}

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, AttrValue> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  setAttrs(el, attrs);
  append(el, ...children);
  return el;
}

export function append(parent: Node, ...children: Child[]): void {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    parent.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
  }
}

/** Remplace le texte d'un élément seulement s'il a changé (évite des reflows inutiles). */
export function setText(el: Element, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}

export function clear(el: Element): void {
  el.replaceChildren();
}

/** Sélectionne un élément obligatoire et vérifie son type à l'exécution. */
export function byId(root: ParentNode, selector: string): HTMLElement;
export function byId<T extends Element>(
  root: ParentNode,
  selector: string,
  type: abstract new () => T,
): T;
export function byId(
  root: ParentNode,
  selector: string,
  type: abstract new () => Element = HTMLElement,
): Element {
  const el = root.querySelector(selector);
  if (!(el instanceof type))
    throw new Error(`Élément introuvable ou de mauvais type : ${selector}`);
  return el;
}

/** Vrai si le focus est dans un champ de saisie (les raccourcis clavier ne s'appliquent pas). */
export function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  if (target instanceof HTMLInputElement) {
    return !["button", "checkbox", "radio", "range", "submit", "reset", "file"].includes(
      target.type,
    );
  }
  return false;
}
