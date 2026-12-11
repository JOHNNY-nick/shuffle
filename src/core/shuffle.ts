/**
 * Mélange non biaisé (F-22, S-07).
 *
 * - Fisher-Yates : chaque permutation est équiprobable (n! issues).
 * - L'aléa vient de `crypto.getRandomValues` ; le rejet des valeurs hautes
 *   supprime le biais de modulo.
 *
 * `Math.random` est interdit dans tout le dépôt par une règle ESLint.
 */

export type RandomInt = (max: number) => number;

const UINT32_RANGE = 0x1_0000_0000;

/** Entier uniforme dans [0, max) sans biais de modulo. */
export function randomInt(max: number): number {
  if (!Number.isInteger(max) || max <= 0 || max > UINT32_RANGE) {
    throw new RangeError(`randomInt: max invalide (${String(max)})`);
  }
  const limit = Math.floor(UINT32_RANGE / max) * max;
  const buf = new Uint32Array(1);
  let x: number;
  do {
    crypto.getRandomValues(buf);
    x = buf[0] ?? 0;
  } while (x >= limit);
  return x % max;
}

/** Retourne une nouvelle permutation aléatoire ; l'entrée n'est jamais modifiée. */
export function fisherYates<T>(input: readonly T[], rand: RandomInt = randomInt): T[] {
  const a = [...input];
  for (let i = a.length - 1; i > 0; i--) {
    const j = rand(i + 1);
    const tmp = a[i] as T;
    a[i] = a[j] as T;
    a[j] = tmp;
  }
  return a;
}

/**
 * Nouvelle permutation pour un « tour » suivant en répétition de playlist :
 * évite que la première vidéo du nouveau tour soit la dernière jouée (F-24).
 */
export function reshuffleAvoiding<T>(
  input: readonly T[],
  last: T | undefined,
  rand: RandomInt = randomInt,
): T[] {
  const perm = fisherYates(input, rand);
  if (perm.length > 1 && last !== undefined && perm[0] === last) {
    // Échange avec une position tirée uniformément parmi les autres : reste uniforme
    // sur l'ensemble des permutations qui ne commencent pas par `last`.
    const j = 1 + rand(perm.length - 1);
    const tmp = perm[0];
    perm[0] = perm[j] as T;
    perm[j] = tmp;
  }
  return perm;
}
