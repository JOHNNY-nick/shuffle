/**
 * Persistance locale (F-30 → F-34) — IndexedDB via `idb`.
 *
 * - Seules des MÉTADONNÉES sont stockées, jamais le contenu des vidéos (ADR-002).
 * - Chaque lecture est validée par Zod (S-04, menace T2) : une entrée invalide est ignorée
 *   et signalée au journal de diagnostic, jamais rendue ni exécutée.
 */
import { deleteDB, openDB, type DBSchema, type IDBPDatabase } from "idb";
import {
  PlayerStateSchema,
  PrefsSchema,
  VideoEntrySchema,
  type PlayerState,
  type Prefs,
  type VideoEntry,
} from "../schemas";
import { logDiagnostic } from "./diagnostics";

export const DB_NAME = "shuffle";
export const DB_VERSION = 1;
/** Indique qu'une base a été créée (aucune donnée personnelle, seulement "1"). */
const MARKER_KEY = "shuffle:db";

interface ShuffleDB extends DBSchema {
  videos: { key: string; value: unknown };
  state: { key: "player" | "prefs"; value: unknown };
  handles: { key: string; value: unknown };
}

export interface LoadedData {
  entries: VideoEntry[];
  player: PlayerState | undefined;
  prefs: Prefs | undefined;
  handles: Map<string, FileSystemFileHandle>;
  /** Nombre d'enregistrements rejetés par la validation. */
  rejected: number;
}

/**
 * Les miniatures sont stockées en ArrayBuffer, pas en Blob : WebKit refuse les Blob dans
 * IndexedDB en navigation privée, ce qui faisait échouer toute la transaction.
 * La conversion se fait AVANT d'ouvrir la transaction (une attente hors IDB la fermerait).
 */
async function toRecord(entry: VideoEntry): Promise<Record<string, unknown>> {
  const valid = VideoEntrySchema.parse(entry);
  if (!valid.thumbnail) return valid;
  return { ...valid, thumbnail: await valid.thumbnail.arrayBuffer() };
}

/** Reconstruit le Blob de miniature ; la validation Zod (type, taille) s'applique ensuite. */
function fromRecord(raw: unknown): unknown {
  if (typeof raw === "object" && raw !== null && "thumbnail" in raw) {
    const t = raw.thumbnail;
    if (t instanceof ArrayBuffer)
      return { ...raw, thumbnail: new Blob([t], { type: "image/jpeg" }) };
  }
  return raw;
}

function isFileHandle(value: unknown): value is FileSystemFileHandle {
  if (typeof FileSystemFileHandle !== "undefined") return value instanceof FileSystemFileHandle;
  return false;
}

export class Persistence {
  private dbPromise: Promise<IDBPDatabase<ShuffleDB>> | undefined;

  /** Faux en navigation privée sur certains navigateurs : l'app fonctionne alors sans mémoire. */
  static get available(): boolean {
    return typeof indexedDB !== "undefined";
  }

  private db(): Promise<IDBPDatabase<ShuffleDB>> {
    if (!this.dbPromise) {
      const promise = openDB<ShuffleDB>(DB_NAME, DB_VERSION, {
        upgrade(db) {
          Persistence.writeMarker(true);
          db.createObjectStore("videos");
          db.createObjectStore("state");
          db.createObjectStore("handles");
        },
        blocked() {
          logDiagnostic("warn", "Base IndexedDB bloquée par un autre onglet.");
        },
        // Un autre onglet efface les données (F-34) ou met à jour le schéma : on libère la base.
        blocking: () => {
          void promise.then((db) => {
            db.close();
          });
          if (this.dbPromise === promise) this.dbPromise = undefined;
        },
      });
      this.dbPromise = promise;
    }
    return this.dbPromise;
  }

  /** Ferme la connexion (elle sera rouverte à la prochaine opération). */
  async close(): Promise<void> {
    const p = this.dbPromise;
    this.dbPromise = undefined;
    if (p) (await p).close();
  }

  /**
   * Vrai si la base existe déjà. Évite de créer une base vide à la simple visite :
   * sans ajout de vidéo, Shuffle ne laisse aucune trace dans le navigateur.
   */
  private static async exists(): Promise<boolean> {
    // Marqueur posé à la création : `indexedDB.databases()` ne liste pas toujours la base
    // (constaté sous WebKit Linux), ce qui ferait sauter la restauration.
    if (Persistence.readMarker()) return true;
    if (typeof indexedDB.databases !== "function") return true;
    try {
      return (await indexedDB.databases()).some((d) => d.name === DB_NAME);
    } catch {
      return true;
    }
  }

  private static readMarker(): boolean {
    try {
      return window.localStorage.getItem(MARKER_KEY) === "1";
    } catch {
      return false;
    }
  }

  private static writeMarker(present: boolean): void {
    try {
      if (present) window.localStorage.setItem(MARKER_KEY, "1");
      else window.localStorage.removeItem(MARKER_KEY);
    } catch {
      // Stockage indisponible (navigation privée stricte) : repli sur indexedDB.databases().
    }
  }

  async load(): Promise<LoadedData> {
    if (!this.dbPromise && !(await Persistence.exists())) {
      return { entries: [], player: undefined, prefs: undefined, handles: new Map(), rejected: 0 };
    }
    const db = await this.db();
    const tx = db.transaction(["videos", "state", "handles"], "readonly");
    const [rawVideos, rawPlayer, rawPrefs, handleKeys, handleValues] = await Promise.all([
      tx.objectStore("videos").getAll(),
      tx.objectStore("state").get("player"),
      tx.objectStore("state").get("prefs"),
      tx.objectStore("handles").getAllKeys(),
      tx.objectStore("handles").getAll(),
      tx.done,
    ]);

    let rejected = 0;
    const entries: VideoEntry[] = [];
    for (const raw of rawVideos) {
      const parsed = VideoEntrySchema.safeParse(fromRecord(raw));
      if (parsed.success) entries.push(parsed.data);
      else rejected++;
    }

    let player: PlayerState | undefined;
    if (rawPlayer !== undefined) {
      const parsed = PlayerStateSchema.safeParse(rawPlayer);
      if (parsed.success) player = parsed.data;
      else rejected++;
    }

    let prefs: Prefs | undefined;
    if (rawPrefs !== undefined) {
      const parsed = PrefsSchema.safeParse(rawPrefs);
      if (parsed.success) prefs = parsed.data;
      else rejected++;
    }

    const handles = new Map<string, FileSystemFileHandle>();
    const ids = new Set(entries.map((e) => e.id));
    handleKeys.forEach((key, i) => {
      const value = handleValues[i];
      if (ids.has(key) && isFileHandle(value)) handles.set(key, value);
    });

    if (rejected > 0) {
      logDiagnostic(
        "warn",
        `${String(rejected)} enregistrement(s) local(aux) invalide(s) ignoré(s).`,
      );
    }
    return { entries, player, prefs, handles, rejected };
  }

  async putEntries(entries: readonly VideoEntry[]): Promise<void> {
    const records = await Promise.all(entries.map(toRecord));
    const db = await this.db();
    const tx = db.transaction("videos", "readwrite");
    await Promise.all([...records.map((r, i) => tx.store.put(r, entries[i]?.id ?? "")), tx.done]);
  }

  async deleteEntry(id: string): Promise<void> {
    const db = await this.db();
    const tx = db.transaction(["videos", "handles"], "readwrite");
    await Promise.all([
      tx.objectStore("videos").delete(id),
      tx.objectStore("handles").delete(id),
      tx.done,
    ]);
  }

  async savePlayer(state: PlayerState): Promise<void> {
    const db = await this.db();
    await db.put("state", PlayerStateSchema.parse(state), "player");
  }

  async savePrefs(prefs: Prefs): Promise<void> {
    const db = await this.db();
    await db.put("state", PrefsSchema.parse(prefs), "prefs");
  }

  async putHandle(id: string, handle: FileSystemFileHandle): Promise<void> {
    const db = await this.db();
    await db.put("handles", handle, id);
  }

  /** Remplace tout le contenu (import JSON, « vider la playlist »). */
  async replaceAll(entries: readonly VideoEntry[], player: PlayerState): Promise<void> {
    const records = await Promise.all(entries.map(toRecord));
    const db = await this.db();
    const tx = db.transaction(["videos", "state", "handles"], "readwrite");
    const videos = tx.objectStore("videos");
    await videos.clear();
    await tx.objectStore("handles").clear();
    await Promise.all(records.map((r, i) => videos.put(r, entries[i]?.id ?? "")));
    await tx.objectStore("state").put(PlayerStateSchema.parse(player), "player");
    await tx.done;
  }

  /** F-34 : supprime toute la base. Aucune donnée ne subsiste dans le navigateur. */
  async eraseEverything(): Promise<void> {
    await this.close();
    await deleteDB(DB_NAME);
    Persistence.writeMarker(false);
  }
}
