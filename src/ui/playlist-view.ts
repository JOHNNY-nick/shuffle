/**
 * Playlist (F-20, F-26, F-27, F-28).
 *
 * Rendu par réconciliation à clé : chaque vidéo garde sa ligne DOM, mise à jour seulement
 * quand une donnée change. Avec `content-visibility: auto`, une playlist de 1 000 éléments
 * reste fluide (NF-03). Les noms de fichiers ne sont jamais interprétés comme du HTML.
 */
import { formatTime, matchesQuery } from "../core/format";
import { currentId } from "../core/queue";
import type { Library, LibraryItem } from "../app/library";
import type { ObjectUrlRegistry } from "../services/object-urls";
import { h, setText } from "./dom";
import { icon } from "./icons";

const DRAG_TYPE = "application/x-shuffle-id";

interface Row {
  li: HTMLLIElement;
  handle: HTMLButtonElement;
  thumb: HTMLSpanElement;
  img: HTMLImageElement | null;
  thumbBlob: Blob | undefined;
  name: HTMLSpanElement;
  meta: HTMLSpanElement;
  dur: HTMLSpanElement;
  remove: HTMLButtonElement;
}

export interface PlaylistCallbacks {
  play(id: string): void;
  remove(id: string): void;
  announce(message: string): void;
}

export class PlaylistView {
  private readonly rows = new Map<string, Row>();
  private query = "";
  private dragId: string | null = null;

  constructor(
    private readonly list: HTMLOListElement,
    private readonly library: Library,
    private readonly urls: ObjectUrlRegistry,
    private readonly cb: PlaylistCallbacks,
  ) {
    this.bindEvents();
  }

  setQuery(query: string): void {
    this.query = query;
    this.render();
  }

  get filtering(): boolean {
    return this.query.trim().length > 0;
  }

  /** Nombre de lignes visibles après filtrage. */
  get visibleCount(): number {
    return this.list.children.length;
  }

  render(): void {
    const q = this.library.queue;
    const cur = currentId(q);
    const nextId = q.cursor >= 0 ? q.queue[q.cursor + 1] : q.queue[0];
    const played = new Set(q.history);
    const items = this.library.ordered();
    const visible = items.filter((i) => matchesQuery(i.entry.name, this.query));
    const visibleIds = new Set(visible.map((i) => i.entry.id));

    // Lignes supprimées : retrait du DOM et révocation des URLs de miniature (S-06).
    for (const [id, row] of this.rows) {
      if (!this.library.items.has(id)) {
        row.li.remove();
        this.rows.delete(id);
        this.urls.revoke(`thumb:${id}`);
      } else if (!visibleIds.has(id)) {
        row.li.remove();
      }
    }

    visible.forEach((item, index) => {
      const id = item.entry.id;
      let row = this.rows.get(id);
      if (!row) {
        row = this.createRow(id);
        this.rows.set(id, row);
      }
      this.updateRow(row, item, {
        current: id === cur,
        next: id === nextId && id !== cur,
        played: played.has(id),
      });
      const at = this.list.children[index];
      if (at !== row.li) this.list.insertBefore(row.li, at ?? null);
    });
  }

  private createRow(id: string): Row {
    const handle = h(
      "button",
      {
        type: "button",
        class: "row-handle",
        "aria-describedby": "reorder-hint",
        "data-action": "handle",
      },
      icon("grip", 16),
    );
    const thumb = h("span", { class: "row-thumb", "aria-hidden": "true" });
    const name = h("span", { class: "row-name" });
    const meta = h("span", { class: "row-meta" });
    const dur = h("span", { class: "row-dur" });
    const main = h(
      "button",
      { type: "button", class: "row-main", "data-action": "play" },
      thumb,
      h("span", { class: "row-text" }, name, meta),
      dur,
    );
    const remove = h(
      "button",
      { type: "button", class: "row-remove", "data-action": "remove" },
      icon("close", 16),
    );
    const li = h("li", { class: "row", "data-id": id }, handle, main, remove);
    return { li, handle, thumb, img: null, thumbBlob: undefined, name, meta, dur, remove };
  }

  private updateRow(
    row: Row,
    item: LibraryItem,
    flags: { current: boolean; next: boolean; played: boolean },
  ): void {
    const { entry } = item;
    setText(row.name, entry.name);
    row.name.title = entry.name;
    setText(row.dur, formatTime(entry.duration));

    let meta = "";
    let warning = false;
    if (item.status === "missing") {
      meta = "À réassocier";
      warning = true;
    } else if (item.status === "error") {
      meta = "Illisible (format ou fichier corrompu)";
      warning = true;
    } else if (flags.current) meta = "En cours";
    else if (flags.next) meta = "Suivant";
    else if (entry.resumeAt !== undefined) meta = `Reprise à ${formatTime(entry.resumeAt)}`;
    else if (flags.played) meta = "Déjà joué";
    else if (item.analyzing) meta = "Analyse…";
    else if (entry.source === "url" && entry.url)
      meta = `Distante · ${new URL(entry.url).hostname}`;
    setText(row.meta, meta);
    row.meta.classList.toggle("is-warning", warning);

    if (flags.current) row.li.setAttribute("aria-current", "true");
    else row.li.removeAttribute("aria-current");

    const reorderable = !this.filtering;
    row.handle.disabled = !reorderable;
    row.li.draggable = reorderable;
    row.handle.setAttribute("aria-label", `Déplacer « ${entry.name} »`);
    row.remove.setAttribute("aria-label", `Retirer « ${entry.name} » de la playlist`);

    if (entry.thumbnail !== row.thumbBlob) {
      row.thumbBlob = entry.thumbnail;
      if (entry.thumbnail) {
        const src = this.urls.set(`thumb:${entry.id}`, entry.thumbnail);
        row.img ??= h("img", {
          alt: "",
          width: 64,
          height: 36,
          decoding: "async",
          loading: "lazy",
        });
        row.img.src = src;
        if (!row.img.isConnected) row.thumb.append(row.img);
      } else {
        this.urls.revoke(`thumb:${entry.id}`);
        row.img?.remove();
        row.img = null;
      }
    }
    row.thumb.classList.toggle("is-loading", item.analyzing && !entry.thumbnail);
  }

  private idOf(target: EventTarget | null): string | undefined {
    const li = target instanceof Element ? target.closest<HTMLLIElement>("li.row") : null;
    return li?.dataset["id"];
  }

  private bindEvents(): void {
    this.list.addEventListener("click", (e) => {
      const btn =
        e.target instanceof Element
          ? e.target.closest<HTMLButtonElement>("button[data-action]")
          : null;
      const id = this.idOf(btn);
      if (!btn || id === undefined) return;
      if (btn.dataset["action"] === "play") this.cb.play(id);
      else if (btn.dataset["action"] === "remove") this.cb.remove(id);
    });

    // Réordonnancement au clavier (F-26) : flèches sur la poignée.
    this.list.addEventListener("keydown", (e) => {
      const btn = e.target instanceof HTMLButtonElement ? e.target : null;
      if (btn?.dataset["action"] !== "handle" || this.filtering) return;
      const id = this.idOf(btn);
      if (id === undefined) return;
      const order = this.library.queue.order;
      const from = order.indexOf(id);
      let to = from;
      if (e.key === "ArrowUp") to = from - 1;
      else if (e.key === "ArrowDown") to = from + 1;
      else if (e.key === "Home") to = 0;
      else if (e.key === "End") to = order.length - 1;
      else return;
      e.preventDefault();
      e.stopPropagation();
      if (to < 0 || to >= order.length || to === from) return;
      this.library.move(from, to);
      this.render();
      this.rows.get(id)?.handle.focus();
      const name = this.library.items.get(id)?.entry.name ?? "";
      this.cb.announce(
        `« ${name} » déplacée en position ${String(to + 1)} sur ${String(order.length)}.`,
      );
    });

    // Réordonnancement à la souris (glisser-déposer natif).
    this.list.addEventListener("dragstart", (e) => {
      const id = this.idOf(e.target);
      if (id === undefined || !e.dataTransfer || this.filtering) return;
      this.dragId = id;
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData(DRAG_TYPE, id);
      this.rows.get(id)?.li.classList.add("is-dragging");
    });
    this.list.addEventListener("dragover", (e) => {
      if (this.dragId === null || !e.dataTransfer?.types.includes(DRAG_TYPE)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      const li = e.target instanceof Element ? e.target.closest<HTMLLIElement>("li.row") : null;
      this.clearDropMarks();
      if (!li || li.dataset["id"] === this.dragId) return;
      const r = li.getBoundingClientRect();
      li.classList.add(e.clientY < r.top + r.height / 2 ? "drop-before" : "drop-after");
    });
    this.list.addEventListener("drop", (e) => {
      if (this.dragId === null) return;
      e.preventDefault();
      e.stopPropagation();
      const li = e.target instanceof Element ? e.target.closest<HTMLLIElement>("li.row") : null;
      const targetId = li?.dataset["id"];
      const after = li?.classList.contains("drop-after") ?? false;
      const order = this.library.queue.order;
      const from = order.indexOf(this.dragId);
      if (targetId !== undefined && targetId !== this.dragId && from !== -1) {
        let to = order.indexOf(targetId) + (after ? 1 : 0);
        if (from < to) to -= 1;
        this.library.move(from, to);
      }
      this.endDrag();
    });
    this.list.addEventListener("dragend", () => {
      this.endDrag();
    });
  }

  private clearDropMarks(): void {
    for (const el of this.list.querySelectorAll(".drop-before, .drop-after")) {
      el.classList.remove("drop-before", "drop-after");
    }
  }

  private endDrag(): void {
    if (this.dragId !== null) this.rows.get(this.dragId)?.li.classList.remove("is-dragging");
    this.dragId = null;
    this.clearDropMarks();
  }
}
