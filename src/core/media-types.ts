/**
 * Déduction du type MIME à partir de l'extension (F-03).
 * Certains systèmes ne renseignent pas `File.type` (ex. .mkv sous Windows) :
 * on se rabat sur l'extension, puis `canPlayType` tranche.
 */
const BY_EXTENSION: Readonly<Record<string, string>> = {
  mp4: "video/mp4",
  m4v: "video/mp4",
  webm: "video/webm",
  ogv: "video/ogg",
  ogg: "video/ogg",
  mov: "video/quicktime",
  mkv: "video/x-matroska",
  avi: "video/x-msvideo",
  wmv: "video/x-ms-wmv",
  flv: "video/x-flv",
  "3gp": "video/3gpp",
  ts: "video/mp2t",
};

export const VIDEO_EXTENSIONS: readonly string[] = Object.keys(BY_EXTENSION);

export function extensionOf(name: string): string {
  const m = /\.([a-z0-9]{1,5})$/i.exec(name);
  return m?.[1]?.toLowerCase() ?? "";
}

export function guessMimeType(name: string, declared: string): string {
  if (declared.startsWith("video/") || declared.startsWith("audio/")) return declared;
  return BY_EXTENSION[extensionOf(name)] ?? declared;
}

/** Vrai si le fichier ressemble à une vidéo (pour filtrer le contenu d'un dossier, F-04). */
export function looksLikeVideo(name: string, declared: string): boolean {
  return declared.startsWith("video/") || extensionOf(name) in BY_EXTENSION;
}

export type Playability = "yes" | "no";

/** Interprète le résultat de `HTMLMediaElement.canPlayType`. */
export function interpretCanPlay(answer: string): Playability {
  return answer === "probably" || answer === "maybe" ? "yes" : "no";
}
