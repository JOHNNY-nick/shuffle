/** Formatage pur, sans DOM — testable unitairement. */

/** 75 → "01:15", 3725 → "1:02:05". Valeur non finie ou négative → "--:--". */
export function formatTime(seconds: number | undefined): string {
  if (seconds === undefined || !Number.isFinite(seconds) || seconds < 0) return "--:--";
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${String(h)}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** 1536 → "1,5 Ko". Format français. */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  const units = ["octets", "Ko", "Mo", "Go", "To"];
  let v = bytes;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  const n = i === 0 ? String(v) : v.toLocaleString("fr-FR", { maximumFractionDigits: 1 });
  return `${n} ${units[i] ?? ""}`;
}

/** "concert-paris_2019.mp4" → "concert paris 2019" (titre du mode cinéma). */
export function prettyTitle(fileName: string): string {
  const base = fileName.replace(/\.[^./\\]{1,8}$/, "");
  const spaced = base
    .replace(/[-_.]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return spaced.length > 0 ? spaced : fileName;
}

/** Normalisation pour la recherche : insensible à la casse et aux accents (F-28). */
export function normalizeForSearch(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

export function matchesQuery(name: string, query: string): boolean {
  const q = normalizeForSearch(query.trim());
  return q.length === 0 || normalizeForSearch(name).includes(q);
}

/** Pourcentage borné 0..100 pour l'affichage d'un volume. */
export function percent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(Math.min(1, Math.max(0, value)) * 100);
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
