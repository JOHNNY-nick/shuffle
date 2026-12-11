/**
 * Schémas Zod — frontière de confiance (S-04, S-05).
 *
 * Tout ce qui vient d'IndexedDB, d'un fichier JSON importé ou d'une URL saisie est
 * considéré comme hostile tant qu'il n'a pas été validé ici. Les objets sont stricts :
 * une clé inconnue invalide l'entrée.
 */
import { z } from "zod";

// Zod v4 compile ses validateurs avec `new Function` lorsque c'est permis. Notre CSP
// (sans 'unsafe-eval') et Trusted Types l'interdisent : le mode « jitless » évite toute
// tentative d'eval — et donc toute violation CSP en production (ADR-004).
z.config({ jitless: true });

export const MAX_NAME_LENGTH = 1024;
export const MAX_URL_LENGTH = 2048;
export const MAX_ENTRIES = 5000;
export const MAX_IMPORT_BYTES = 1024 * 1024; // 1 Mo
export const MAX_THUMBNAIL_BYTES = 200 * 1024;
export const MAX_HISTORY = 500;

const Id = z.uuid();
const Seconds = z.number().nonnegative().max(1e7);

/** URL distante : HTTPS uniquement ; `javascript:`, `data:`, `http:`, `blob:`… refusés (S-05). */
export const RemoteUrlSchema = z
  .string()
  .trim()
  .max(MAX_URL_LENGTH)
  .refine((u) => {
    try {
      const url = new URL(u);
      return (
        url.protocol === "https:" &&
        url.hostname.length > 0 &&
        url.username === "" &&
        url.password === ""
      );
    } catch {
      return false;
    }
  }, "Seules les adresses https:// sont acceptées");

const ThumbnailSchema = z
  .instanceof(Blob)
  .refine((b) => b.type === "image/jpeg" && b.size > 0 && b.size <= MAX_THUMBNAIL_BYTES, {
    error: "Miniature invalide",
  });

const VideoEntryBase = z.strictObject({
  id: Id,
  name: z.string().min(1).max(MAX_NAME_LENGTH),
  size: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  lastModified: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  type: z.string().max(255),
  duration: Seconds.optional(),
  thumbnail: ThumbnailSchema.optional(),
  resumeAt: Seconds.optional(),
  source: z.enum(["file", "url"]),
  url: RemoteUrlSchema.optional(),
  addedAt: z.number().int().nonnegative().optional(),
});

function urlMatchesSource(e: { source: "file" | "url"; url?: string | undefined }): boolean {
  return e.source === "url" ? e.url !== undefined : e.url === undefined;
}

/** Métadonnées persistées — jamais le contenu binaire de la vidéo (ADR-002). */
export const VideoEntrySchema = VideoEntryBase.refine(urlMatchesSource, {
  error: "Champ url incohérent avec la source",
  path: ["url"],
});
export type VideoEntry = z.infer<typeof VideoEntrySchema>;

const IdList = (max: number) => z.array(Id).max(max);

export const PlayerStateSchema = z.strictObject({
  order: IdList(MAX_ENTRIES),
  queue: IdList(MAX_ENTRIES),
  history: IdList(MAX_HISTORY),
  cursor: z.number().int().min(-1).max(MAX_ENTRIES),
  shuffle: z.boolean(),
  repeat: z.enum(["off", "one", "all"]),
  volume: z.number().min(0).max(1),
  muted: z.boolean(),
});
export type PlayerState = z.infer<typeof PlayerStateSchema>;

export const PLAYBACK_RATES = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;

export const PrefsSchema = z.strictObject({
  theme: z.enum(["dark", "light", "system"]),
  playbackRate: z.union(PLAYBACK_RATES.map((r) => z.literal(r))),
});
export type Prefs = z.infer<typeof PrefsSchema>;

export const DEFAULT_PREFS: Prefs = { theme: "dark", playbackRate: 1 };

/** Entrée exportée (F-35) : sans miniature (binaire) ni position de reprise. */
export const ExportEntrySchema = VideoEntryBase.omit({ thumbnail: true, resumeAt: true }).refine(
  urlMatchesSource,
  { error: "Champ url incohérent avec la source", path: ["url"] },
);
export type ExportEntry = z.infer<typeof ExportEntrySchema>;

export const PlaylistExportSchema = z
  .strictObject({
    format: z.literal("shuffle-playlist"),
    version: z.literal(1),
    exportedAt: z.iso.datetime(),
    entries: z.array(ExportEntrySchema).max(MAX_ENTRIES),
  })
  .refine((p) => new Set(p.entries.map((e) => e.id)).size === p.entries.length, {
    error: "Identifiants en double",
    path: ["entries"],
  });
export type PlaylistExport = z.infer<typeof PlaylistExportSchema>;

export type ImportResult = { ok: true; playlist: PlaylistExport } | { ok: false; error: string };

/** Valide un fichier JSON importé : limite de taille AVANT le parsing, puis schéma. */
export function parsePlaylistImport(text: string): ImportResult {
  if (new Blob([text]).size > MAX_IMPORT_BYTES) {
    return { ok: false, error: "Fichier trop volumineux (1 Mo maximum)." };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: "Ce fichier n'est pas un JSON valide." };
  }
  const result = PlaylistExportSchema.safeParse(raw);
  if (!result.success) {
    return { ok: false, error: "Ce fichier n'est pas une playlist Shuffle valide." };
  }
  return { ok: true, playlist: result.data };
}
