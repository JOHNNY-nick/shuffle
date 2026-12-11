/**
 * Glisser-déposer de fichiers et dossiers sur la fenêtre (F-02, F-04).
 * Les fichiers sont lus localement ; rien n'est envoyé.
 */
import { looksLikeVideo } from "../core/media-types";

const MAX_FILES = 5000;

function readEntries(reader: FileSystemDirectoryReader): Promise<FileSystemEntry[]> {
  return new Promise((resolve, reject) => {
    reader.readEntries(resolve, reject);
  });
}

function entryFile(entry: FileSystemFileEntry): Promise<File> {
  return new Promise((resolve, reject) => {
    entry.file(resolve, reject);
  });
}

async function collect(entry: FileSystemEntry, out: File[], depth: number): Promise<void> {
  if (out.length >= MAX_FILES || depth > 8) return;
  if (entry.isFile) {
    const file = await entryFile(entry as FileSystemFileEntry);
    // Dans un dossier, seuls les fichiers vidéo sont retenus (les autres sont attendus).
    if (depth === 0 || looksLikeVideo(file.name, file.type)) out.push(file);
  } else if (entry.isDirectory) {
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    // readEntries renvoie les entrées par lots : on boucle jusqu'au lot vide.
    for (
      let batch = await readEntries(reader);
      batch.length > 0;
      batch = await readEntries(reader)
    ) {
      for (const child of batch) await collect(child, out, depth + 1);
    }
  }
}

/** Extrait les fichiers d'un DataTransfer, dossiers compris (parcours récursif). */
export async function filesFromDataTransfer(dt: DataTransfer): Promise<File[]> {
  // Les entrées doivent être lues de façon synchrone pendant l'événement drop.
  const entries = [...dt.items]
    .filter((i) => i.kind === "file")
    .map((i) => i.webkitGetAsEntry())
    .filter((e): e is FileSystemEntry => e !== null);
  const fallback = [...dt.files];
  // Parcours récursif seulement si un dossier a été déposé ; sinon la liste directe suffit
  // (et reste fiable sur tous les navigateurs).
  if (!entries.some((e) => e.isDirectory)) return fallback;
  const out: File[] = [];
  for (const entry of entries) await collect(entry, out, 0);
  return out;
}

export function bindDropzone(overlay: HTMLElement, onFiles: (files: File[]) => void): void {
  let depth = 0;
  const hasFiles = (e: DragEvent): boolean => e.dataTransfer?.types.includes("Files") ?? false;

  window.addEventListener("dragenter", (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth++;
    overlay.hidden = false;
  });
  window.addEventListener("dragover", (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
  });
  window.addEventListener("dragleave", (e) => {
    if (!hasFiles(e)) return;
    depth = Math.max(0, depth - 1);
    if (depth === 0) overlay.hidden = true;
  });
  window.addEventListener("drop", (e) => {
    if (!hasFiles(e) || !e.dataTransfer) return;
    e.preventDefault();
    depth = 0;
    overlay.hidden = true;
    const dt = e.dataTransfer;
    void filesFromDataTransfer(dt).then(onFiles);
  });
}
