// Défense XSS (S-03, menace T1) : un nom de fichier forgé est affiché littéralement.
import { describe, expect, it, vi } from "vitest";
import { h, isEditable, setAttrs, setText } from "../../src/ui/dom";
import { icon, setIcon } from "../../src/ui/icons";

const EVIL = `<img src=x onerror=alert(1)>.mp4`;

describe("h() — construction sûre du DOM", () => {
  it("rend un nom de fichier malveillant comme du texte", () => {
    const alertSpy = vi.fn();
    vi.stubGlobal("alert", alertSpy);
    const el = h("span", {}, EVIL);
    document.body.append(el);
    expect(el.textContent).toBe(EVIL);
    expect(el.querySelector("img")).toBeNull();
    expect(el.childNodes[0]?.nodeType).toBe(Node.TEXT_NODE);
    expect(alertSpy).not.toHaveBeenCalled();
    el.remove();
    vi.unstubAllGlobals();
  });

  it("refuse les attributs d'événement et style", () => {
    expect(() => h("div", { onclick: "alert(1)" })).toThrow(/interdit/);
    expect(() => h("div", { OnMouseOver: "x" })).toThrow(/interdit/);
    expect(() => h("div", { style: "color:red" })).toThrow(/interdit/);
    expect(() => h("iframe", { srcdoc: "<script>" })).toThrow(/interdit/);
  });

  it("gère les attributs booléens et nuls", () => {
    const b = h("button", { disabled: true, title: null, "data-x": 3 });
    expect(b.hasAttribute("disabled")).toBe(true);
    expect(b.hasAttribute("title")).toBe(false);
    expect(b.dataset["x"]).toBe("3");
    setAttrs(b, { disabled: false });
    expect(b.hasAttribute("disabled")).toBe(false);
  });

  it("ignore les enfants vides", () => {
    const el = h("p", {}, "a", null, undefined, false, h("b", {}, "c"));
    expect(el.textContent).toBe("ac");
  });

  it("setText ne modifie que si nécessaire", () => {
    const el = h("span", {}, "x");
    const node = el.firstChild;
    setText(el, "x");
    expect(el.firstChild).toBe(node);
    setText(el, EVIL);
    expect(el.textContent).toBe(EVIL);
    expect(el.children).toHaveLength(0);
  });
});

describe("isEditable", () => {
  it("détecte les champs de saisie", () => {
    expect(isEditable(h("input", { type: "text" }))).toBe(true);
    expect(isEditable(h("input", { type: "search" }))).toBe(true);
    expect(isEditable(h("input", { type: "range" }))).toBe(false);
    expect(isEditable(h("textarea"))).toBe(true);
    expect(isEditable(h("button"))).toBe(false);
    expect(isEditable(null)).toBe(false);
  });
});

describe("icônes", () => {
  it("construit un SVG décoratif sans innerHTML", () => {
    const svg = icon("play");
    expect(svg.getAttribute("aria-hidden")).toBe("true");
    expect(svg.querySelectorAll("path").length).toBeGreaterThan(0);
  });

  it("remplace l'icône d'un bouton", () => {
    const b = h("button");
    setIcon(b, "play");
    setIcon(b, "pause");
    setIcon(b, "pause");
    expect(b.querySelectorAll("svg")).toHaveLength(1);
    expect(b.dataset["icon"]).toBe("pause");
  });
});
