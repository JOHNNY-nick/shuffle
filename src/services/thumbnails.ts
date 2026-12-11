/**
 * Métadonnées et miniatures (F-40) — tout est calculé localement.
 *
 * Un <video> hors écran charge le fichier, se positionne à min(10 % de la durée, 5 s),
 * puis l'image est copiée dans un <canvas> 320×180 et encodée en JPEG (~10 Ko).
 * Les tâches sont traitées une par une avec un délai maximal (menace T10 : un fichier
 * corrompu ou une playlist de 1 000 éléments ne doivent pas geler l'onglet).
 */
import { logDiagnostic } from "./diagnostics";

export interface MediaInfo {
  duration?: number;
  width?: number;
  height?: number;
  thumbnail?: Blob;
}

export const THUMB_WIDTH = 320;
export const THUMB_HEIGHT = 180;
const TIMEOUT_MS = 10_000;

/** Instant de capture : 10 % de la durée, plafonné à 5 s ; 0,1 s si la durée est inconnue. */
export function captureTime(duration: number): number {
  if (!Number.isFinite(duration) || duration <= 0) return 0.1;
  return Math.min(duration * 0.1, 5);
}

/** Rectangle « contain » : l'image entière tient dans le cadre, centrée. */
export function containRect(
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
): { x: number; y: number; w: number; h: number } {
  if (srcW <= 0 || srcH <= 0) return { x: 0, y: 0, w: dstW, h: dstH };
  const scale = Math.min(dstW / srcW, dstH / srcH);
  const w = Math.round(srcW * scale);
  const h = Math.round(srcH * scale);
  return { x: Math.round((dstW - w) / 2), y: Math.round((dstH - h) / 2), w, h };
}

function once(target: EventTarget, type: string): Promise<Event> {
  return new Promise((resolve) => {
    target.addEventListener(type, resolve, { once: true });
  });
}

function toJpeg(canvas: HTMLCanvasElement): Promise<Blob | undefined> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob(
        (b) => {
          resolve(b ?? undefined);
        },
        "image/jpeg",
        0.7,
      );
    } catch {
      // Canvas « tainted » (vidéo distante sans CORS) : pas de miniature.
      resolve(undefined);
    }
  });
}

async function probe(src: string, withThumbnail: boolean): Promise<MediaInfo> {
  const video = document.createElement("video");
  video.muted = true;
  video.preload = "metadata";
  video.playsInline = true;
  const info: MediaInfo = {};
  try {
    const loaded = Promise.race([once(video, "loadedmetadata"), once(video, "error")]);
    video.src = src;
    const ev = await loaded;
    if (ev.type === "error") throw new Error("Lecture des métadonnées impossible");
    if (Number.isFinite(video.duration)) info.duration = video.duration;
    info.width = video.videoWidth;
    info.height = video.videoHeight;
    if (!withThumbnail || video.videoWidth === 0) return info;

    const seeked = Promise.race([once(video, "seeked"), once(video, "error")]);
    video.currentTime = captureTime(video.duration);
    if ((await seeked).type === "error") return info;

    const canvas = document.createElement("canvas");
    canvas.width = THUMB_WIDTH;
    canvas.height = THUMB_HEIGHT;
    const ctx = canvas.getContext("2d");
    if (!ctx) return info;
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, THUMB_WIDTH, THUMB_HEIGHT);
    const r = containRect(video.videoWidth, video.videoHeight, THUMB_WIDTH, THUMB_HEIGHT);
    ctx.drawImage(video, r.x, r.y, r.w, r.h);
    const blob = await toJpeg(canvas);
    if (blob) info.thumbnail = blob;
    return info;
  } finally {
    video.removeAttribute("src");
    video.load();
  }
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error("Délai dépassé"));
    }, ms);
  });
  return Promise.race([p, timeout]).finally(() => {
    clearTimeout(timer);
  });
}

interface Job {
  run: () => Promise<void>;
  cancel: () => void;
}

/** File d'attente séquentielle : une seule analyse à la fois. */
export class ThumbnailQueue {
  private readonly jobs: Job[] = [];
  private running = false;

  /** Analyse un fichier local. L'Object URL temporaire est toujours révoquée (S-06). */
  analyzeFile(file: Blob): Promise<MediaInfo> {
    return this.enqueue(async () => {
      const url = URL.createObjectURL(file);
      try {
        return await withTimeout(probe(url, true), TIMEOUT_MS);
      } finally {
        URL.revokeObjectURL(url);
      }
    });
  }

  /** Analyse une URL distante : métadonnées seulement (pas de canvas cross-origin). */
  analyzeUrl(url: string): Promise<MediaInfo> {
    return this.enqueue(() => withTimeout(probe(url, false), TIMEOUT_MS));
  }

  private enqueue(task: () => Promise<MediaInfo>): Promise<MediaInfo> {
    return new Promise((resolve) => {
      this.jobs.push({
        run: async () => {
          try {
            resolve(await task());
          } catch (err) {
            logDiagnostic(
              "warn",
              `Analyse vidéo : ${err instanceof Error ? err.message : "échec"}`,
            );
            resolve({});
          }
        },
        cancel: () => {
          resolve({});
        },
      });
      void this.pump();
    });
  }

  private async pump(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      for (let job = this.jobs.shift(); job; job = this.jobs.shift()) await job.run();
    } finally {
      this.running = false;
    }
  }

  /** Abandonne les analyses en attente (ex. « vider la playlist »). */
  clear(): void {
    for (const job of this.jobs.splice(0)) job.cancel();
  }

  get pending(): number {
    return this.jobs.length;
  }
}
