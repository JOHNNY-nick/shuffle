/** Icônes SVG construites via l'API DOM (pas de police d'icônes externe, pas d'innerHTML). */
const SVG_NS = "http://www.w3.org/2000/svg";

interface IconDef {
  paths: readonly string[];
  stroke?: boolean;
}

const ICONS = {
  play: { paths: ["M8 5v14l11-7z"] },
  pause: { paths: ["M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"] },
  prev: { paths: ["M6 5h2v14H6zM20 5v14L9 12z"] },
  next: { paths: ["M16 5h2v14h-2zM4 5v14l11-7z"] },
  shuffle: { paths: ["M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5"], stroke: true },
  repeat: {
    paths: ["M17 2l4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 0 1-3 3H3"],
    stroke: true,
  },
  repeatOne: {
    paths: [
      "M17 2l4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 0 1-3 3H3",
      "M11 10h1.5v5",
    ],
    stroke: true,
  },
  volume: {
    paths: ["M4 9h4l5-4v14l-5-4H4z", "M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12"],
    stroke: true,
  },
  muted: { paths: ["M4 9h4l5-4v14l-5-4H4z", "M17 9l5 6M22 9l-5 6"], stroke: true },
  fullscreen: { paths: ["M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"], stroke: true },
  exitFullscreen: { paths: ["M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"], stroke: true },
  pip: { paths: ["M3 5h18v14H3z", "M12 12h7v5h-7z"], stroke: true },
  plus: { paths: ["M12 5v14M5 12h14"], stroke: true },
  folder: {
    paths: ["M3 6a1 1 0 0 1 1-1h5l2 2h9a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z"],
    stroke: true,
  },
  link: {
    paths: [
      "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1",
      "M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
    ],
    stroke: true,
  },
  settings: {
    paths: [
      "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
      "M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z",
    ],
    stroke: true,
  },
  close: { paths: ["M6 6l12 12M18 6 6 18"], stroke: true },
  grip: { paths: ["M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01"], stroke: true },
  keyboard: { paths: ["M3 6h18v12H3z", "M7 10h.01M11 10h.01M15 10h.01M7 14h10"], stroke: true },
  search: { paths: ["M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM21 21l-4.3-4.3"], stroke: true },
  dice: {
    paths: ["M4 4h16v16H4z", "M8.5 8.5h.01M15.5 8.5h.01M12 12h.01M8.5 15.5h.01M15.5 15.5h.01"],
    stroke: true,
  },
  film: { paths: ["M3 4h18v16H3z", "M7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4"], stroke: true },
} satisfies Record<string, IconDef>;

export type IconName = keyof typeof ICONS;

export function icon(name: IconName, size = 18): SVGSVGElement {
  const def: IconDef = ICONS[name];
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  svg.classList.add("icon");
  if (def.stroke) {
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "1.8");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
  } else {
    svg.setAttribute("fill", "currentColor");
  }
  for (const d of def.paths) {
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", d);
    svg.appendChild(path);
  }
  return svg;
}

/** Remplace l'icône contenue dans un bouton. */
export function setIcon(button: HTMLElement, name: IconName, size = 18): void {
  if (button.dataset["icon"] === name) return;
  button.dataset["icon"] = name;
  const old = button.querySelector("svg.icon");
  const svg = icon(name, size);
  if (old) old.replaceWith(svg);
  else button.prepend(svg);
}
