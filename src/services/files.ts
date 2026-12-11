/**
 * Sélection et réassociation des fichiers (F-01, F-04, F-33).
 *
 * - Chromium : File System Access API → on obtient des `FileSystemFileHandle`, stockables
 *   dans IndexedDB pour retrouver les fichiers après rechargement (avec permission).
 * - Firefox / Safari : <input type="file"> (géré par l'UI) ; au rechargement, l'utilisateur
 *   re-sélectionne ses fichiers et on les associe par (nom, taille, date de modification).
 */
import { VIDEO_EXTENSIONS, looksLikeVideo } from "../core/media-types";

export interface PickedFile {
  file: File;
  handle?: FileSystemFileHandle;
}

const MAX_DIRECTORY_FILES = 5000;
const MAX_DIRECTORY_DEPTH = 8;

export function supportsFileSystemAccess(): boolean {
  return typeof window.showOpenFilePicker === "function";
}

export function supportsDirectoryPicker(): boolean {
  return typeof window.showDirectoryPicker === "function";
}

function isAbort(err: unknown): boolean {
  return err instanceof DOMException && err.name === "AbortError";
}

export async function pickFilesWithHandles(): Promise<PickedFile[]> {
  if (!window.showOpenFilePicker) return [];
  try {
    const handles = await window.showOpenFilePicker({
      id: "shuffle-videos",
      multiple: true,
      types: [
        { description: "Vidéos", accept: { "video/*": VIDEO_EXTENSIONS.map((e) => `.${e}`) } },
      ],
    });
    return await Promise.all(
      handles.map(async (handle) => ({ file: await handle.getFile(), handle })),
    );
  } catch (err) {
    if (isAbort(err)) return [];
    throw err;
  }
}

async function walk(
  dir: FileSystemDirectoryHandle,
  depth: number,
  out: PickedFile[],
): Promise<void> {
  if (depth > MAX_DIRECTORY_DEPTH) return;
  for await (const entry of dir.values()) {
    if (out.length >= MAX_DIRECTORY_FILES) return;
    if (entry.kind === "file") {
      const handle = entry as FileSystemFileHandle;
      if (looksLikeVideo(handle.name, "")) out.push({ file: await handle.getFile(), handle });
    } else {
      await walk(entry as FileSystemDirectoryHandle, depth + 1, out);
    }
  }
}

export async function pickDirectoryWithHandles(): Promise<PickedFile[]> {
  if (!window.showDirectoryPicker) return [];
  try {
    const dir = await window.showDirectoryPicker({ id: "shuffle-folder", mode: "read" });
    const out: PickedFile[] = [];
    await walk(dir, 0, out);
    return out.sort((a, b) => a.file.name.localeCompare(b.file.name, "fr", { numeric: true }));
  } catch (err) {
    if (isAbort(err)) return [];
    throw err;
  }
}

/** Filtre les fichiers issus d'un <input webkitdirectory> ou d'un glisser-déposer. */
export function videoFilesOnly(files: Iterable<File>): File[] {
  return [...files].filter((f) => looksLikeVideo(f.name, f.type));
}

export interface FileIdentity {
  name: string;
  size: number;
  lastModified: number;
}

export function identityKey(f: FileIdentity): string {
  return `${f.name}\u0000${String(f.size)}\u0000${String(f.lastModified)}`;
}

/**
 * Associe des fichiers re-sélectionnés aux entrées persistées (F-33) par le triplet
 * (nom, taille, date de modification). Chaque fichier ne sert qu'une fois.
 */
export function matchFiles(
  entries: readonly (FileIdentity & { id: string })[],
  files: readonly File[],
): Map<string, File> {
  const pool = new Map<string, File[]>();
  for (const f of files) {
    const key = identityKey(f);
    const list = pool.get(key) ?? [];
    list.push(f);
    pool.set(key, list);
  }
  const matched = new Map<string, File>();
  for (const e of entries) {
    const file = pool.get(identityKey(e))?.shift();
    if (file) matched.set(e.id, file);
  }
  return matched;
}

/** Vérifie / demande la permission de lecture sur un handle (doit suivre un geste utilisateur). */
export async function ensureReadPermission(
  handle: FileSystemFileHandle,
  request: boolean,
): Promise<boolean> {
  if (!handle.queryPermission) return true;
  if ((await handle.queryPermission({ mode: "read" })) === "granted") return true;
  if (!request || !handle.requestPermission) return false;
  return (await handle.requestPermission({ mode: "read" })) === "granted";
}
