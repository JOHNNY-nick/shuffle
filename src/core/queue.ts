/**
 * File de lecture, historique et modes (F-21 → F-27) — logique pure, sans DOM.
 *
 * Toutes les fonctions sont immuables : elles reçoivent un état et en renvoient un nouveau.
 * Cela les rend triviales à tester et évite les effets de bord dans l'UI.
 */
import { fisherYates, randomInt, reshuffleAvoiding, type RandomInt } from "./shuffle";

export type RepeatMode = "off" | "one" | "all";

export interface QueueState {
  /** Ordre manuel de la playlist (ids). */
  readonly order: readonly string[];
  /** Ordre de lecture courant (égal à `order`, ou permuté si shuffle). */
  readonly queue: readonly string[];
  /** Pile des ids réellement joués (le plus récent à la fin). */
  readonly history: readonly string[];
  /** Index de la vidéo courante dans `queue`, -1 si aucune. */
  readonly cursor: number;
  readonly shuffle: boolean;
  readonly repeat: RepeatMode;
}

/** Taille maximale de l'historique conservé (borne mémoire / stockage). */
export const HISTORY_LIMIT = 500;

/** Au-delà de ce nombre de secondes, « précédent » revient au début de la vidéo. */
export const RESTART_THRESHOLD_S = 3;

export function emptyQueue(): QueueState {
  return { order: [], queue: [], history: [], cursor: -1, shuffle: false, repeat: "off" };
}

export function currentId(s: QueueState): string | undefined {
  return s.cursor >= 0 ? s.queue[s.cursor] : undefined;
}

/** Garde les ids présents dans `allowed`, sans doublon, dans l'ordre d'origine. */
function uniqueWithin(ids: readonly string[], allowed: ReadonlySet<string>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of ids) {
    if (allowed.has(id) && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

function pushHistory(history: readonly string[], id: string | undefined): string[] {
  if (id === undefined) return [...history];
  const next = [...history, id];
  return next.length > HISTORY_LIMIT ? next.slice(next.length - HISTORY_LIMIT) : next;
}

/** Ajoute des vidéos à la playlist. En shuffle, elles sont dispersées dans la partie non jouée. */
export function addItems(
  s: QueueState,
  ids: readonly string[],
  rand: RandomInt = randomInt,
): QueueState {
  const known = new Set(s.order);
  const fresh = uniqueWithin(ids, new Set(ids.filter((id) => !known.has(id))));
  if (fresh.length === 0) return s;
  const order = [...s.order, ...fresh];
  if (!s.shuffle) return { ...s, order, queue: order };

  const played = s.queue.slice(0, s.cursor + 1);
  const upcoming = fisherYates([...s.queue.slice(s.cursor + 1), ...fresh], rand);
  return { ...s, order, queue: [...played, ...upcoming] };
}

/** Retire une vidéo. Si c'était la vidéo courante, la suivante dans la file devient courante. */
export function removeItem(s: QueueState, id: string): QueueState {
  const idx = s.queue.indexOf(id);
  if (idx === -1) return s;
  const order = s.order.filter((x) => x !== id);
  const queue = s.queue.filter((x) => x !== id);
  const history = s.history.filter((x) => x !== id);
  let cursor = s.cursor;
  if (idx < cursor) cursor -= 1;
  else if (idx === cursor && cursor >= queue.length) cursor = queue.length - 1;
  if (queue.length === 0) cursor = -1;
  return { ...s, order, queue, history, cursor };
}

export function clearAll(s: QueueState): QueueState {
  return { ...emptyQueue(), shuffle: s.shuffle, repeat: s.repeat };
}

/** Déplace un élément dans l'ordre manuel (F-26). En shuffle, la file tirée n'est pas modifiée. */
export function moveItem(s: QueueState, from: number, to: number): QueueState {
  if (from === to || from < 0 || to < 0 || from >= s.order.length || to >= s.order.length) {
    return s;
  }
  const order = [...s.order];
  const [item] = order.splice(from, 1);
  if (item === undefined) return s;
  order.splice(to, 0, item);
  if (s.shuffle) return { ...s, order };
  const cur = currentId(s);
  return { ...s, order, queue: order, cursor: cur === undefined ? -1 : order.indexOf(cur) };
}

/** Active / désactive le shuffle (F-22). La vidéo en cours ne saute pas. */
export function setShuffle(s: QueueState, on: boolean, rand: RandomInt = randomInt): QueueState {
  if (on === s.shuffle) return s;
  const cur = currentId(s);
  if (on) {
    if (cur === undefined)
      return { ...s, shuffle: true, queue: fisherYates(s.order, rand), cursor: -1 };
    const rest = s.order.filter((x) => x !== cur);
    return { ...s, shuffle: true, queue: [cur, ...fisherYates(rest, rand)], cursor: 0 };
  }
  return {
    ...s,
    shuffle: false,
    queue: s.order,
    cursor: cur === undefined ? -1 : s.order.indexOf(cur),
  };
}

export function setRepeat(s: QueueState, repeat: RepeatMode): QueueState {
  return repeat === s.repeat ? s : { ...s, repeat };
}

export function cycleRepeat(s: QueueState): QueueState {
  const next: Record<RepeatMode, RepeatMode> = { off: "all", all: "one", one: "off" };
  return setRepeat(s, next[s.repeat]);
}

export interface StepResult {
  readonly state: QueueState;
  /** Vrai si la lecture doit s'arrêter (fin de file sans répétition). */
  readonly ended: boolean;
}

/**
 * Passe à la vidéo suivante (F-11, F-21, F-24, F-25).
 * `repeat === "one"` est géré par l'élément <video> (`loop`) : l'événement `ended` ne se
 * déclenche alors pas, et un « suivant » manuel avance normalement.
 */
export function next(s: QueueState, rand: RandomInt = randomInt): StepResult {
  if (s.queue.length === 0) return { state: s, ended: true };
  const cur = currentId(s);
  if (s.cursor + 1 < s.queue.length) {
    return {
      state: { ...s, cursor: s.cursor + 1, history: pushHistory(s.history, cur) },
      ended: false,
    };
  }
  if (s.repeat === "off") return { state: s, ended: true };
  // Nouveau tour : toute la playlist a été jouée, on peut retirer.
  const queue = s.shuffle ? reshuffleAvoiding(s.order, cur, rand) : s.order;
  return { state: { ...s, queue, cursor: 0, history: pushHistory(s.history, cur) }, ended: false };
}

export interface PreviousResult {
  readonly state: QueueState;
  /** Vrai si l'UI doit simplement revenir au début de la vidéo courante. */
  readonly restart: boolean;
}

/**
 * « Précédent » (F-23) : revient à la vidéo réellement jouée avant, même en shuffle.
 * Si la lecture a dépassé quelques secondes, revient au début de la vidéo courante.
 */
export function previous(s: QueueState, currentTime: number): PreviousResult {
  if (currentTime > RESTART_THRESHOLD_S || s.queue.length === 0) return { state: s, restart: true };
  const history = [...s.history];
  while (history.length > 0) {
    const id = history.pop();
    if (id === undefined) break;
    const idx = s.queue.indexOf(id);
    if (idx !== -1 && idx !== s.cursor) {
      return { state: { ...s, history, cursor: idx }, restart: false };
    }
  }
  if (!s.shuffle && s.cursor > 0) {
    return { state: { ...s, history, cursor: s.cursor - 1 }, restart: false };
  }
  return { state: { ...s, history }, restart: true };
}

/**
 * Lecture d'une vidéo choisie dans la playlist.
 * En shuffle, la vidéo est déplacée juste après la position courante : les vidéos
 * pas encore jouées restent dans la file (pas de saut, pas de répétition).
 */
export function jumpTo(s: QueueState, id: string): QueueState {
  const idx = s.queue.indexOf(id);
  if (idx === -1 || idx === s.cursor) return s;
  const cur = currentId(s);
  const history = pushHistory(s.history, cur);
  if (!s.shuffle) return { ...s, cursor: idx, history };

  const queue = s.queue.filter((x) => x !== id);
  const base = idx < s.cursor ? s.cursor - 1 : s.cursor;
  queue.splice(base + 1, 0, id);
  return { ...s, queue, cursor: base + 1, history };
}

/**
 * « Relancer le tirage » : nouvelle permutation des vidéos pas encore jouées dans ce tour.
 * Hors shuffle, équivaut à activer le shuffle.
 */
export function reshuffleUpcoming(s: QueueState, rand: RandomInt = randomInt): QueueState {
  if (!s.shuffle) return setShuffle(s, true, rand);
  const played = s.queue.slice(0, s.cursor + 1);
  return { ...s, queue: [...played, ...fisherYates(s.queue.slice(s.cursor + 1), rand)] };
}

/** Prochaines vidéos de la file (pour le panneau « Prochains tirages »). */
export function upcoming(s: QueueState, count: number): string[] {
  return s.queue.slice(s.cursor + 1, s.cursor + 1 + count);
}

/** Historique le plus récent en premier. */
export function recentHistory(s: QueueState, count: number): string[] {
  return s.history.slice(-count).reverse();
}

/** Position « tirage n sur N » (1-indexée) dans le tour courant. */
export function drawPosition(s: QueueState): { index: number; total: number } {
  return { index: s.cursor + 1, total: s.queue.length };
}

/**
 * Restaure un état persisté en le rendant cohérent avec les ids réellement disponibles
 * (défense en profondeur : l'état lu depuis IndexedDB n'est pas digne de confiance).
 */
export function reconcile(s: QueueState, knownIds: readonly string[]): QueueState {
  const known = new Set(knownIds);
  const order = uniqueWithin([...s.order, ...knownIds], known);
  const cur = currentId(s);
  const queue = s.shuffle ? uniqueWithin([...s.queue, ...order], known) : order;
  const cursor = cur !== undefined && known.has(cur) ? queue.indexOf(cur) : -1;
  const history = s.history.filter((id) => known.has(id)).slice(-HISTORY_LIMIT);
  return { ...s, order, queue, history, cursor };
}
