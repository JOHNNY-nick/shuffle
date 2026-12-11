// Tests statistiques du Fisher-Yates (cahier technique § 4.1, F-22, S-07)
import { describe, it, expect, vi } from "vitest";
import { fisherYates, randomInt, reshuffleAvoiding } from "../../src/core/shuffle";

/** χ² pour une distribution uniforme attendue. */
function chi2(counts: Iterable<number>, expected: number): number {
  let s = 0;
  for (const o of counts) s += (o - expected) ** 2 / expected;
  return s;
}

describe("randomInt", () => {
  it("reste dans [0, max)", () => {
    for (let i = 0; i < 2000; i++) {
      const x = randomInt(7);
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(7);
      expect(Number.isInteger(x)).toBe(true);
    }
  });

  it("rejette les bornes invalides", () => {
    expect(() => randomInt(0)).toThrow(RangeError);
    expect(() => randomInt(-1)).toThrow(RangeError);
    expect(() => randomInt(1.5)).toThrow(RangeError);
    expect(() => randomInt(2 ** 33)).toThrow(RangeError);
  });

  it("utilise crypto.getRandomValues", () => {
    const spy = vi.spyOn(crypto, "getRandomValues");
    randomInt(10);
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  it("rejette les valeurs hautes pour éviter le biais de modulo", () => {
    // max = 3 : limit = floor(2^32 / 3) * 3 = 4294967295 → la valeur 2^32-1 doit être rejetée.
    const values = [0xffffffff, 4];
    const spy = vi
      .spyOn(crypto, "getRandomValues")
      .mockImplementation(<T extends ArrayBufferView | null>(arr: T): T => {
        (arr as unknown as Uint32Array)[0] = values.shift() ?? 0;
        return arr;
      });
    expect(randomInt(3)).toBe(1); // 4 % 3
    expect(spy).toHaveBeenCalledTimes(2);
    spy.mockRestore();
  });

  it("est uniforme (χ², 10 classes)", () => {
    const N = 50_000;
    const counts = new Array<number>(10).fill(0);
    for (let i = 0; i < N; i++) counts[randomInt(10)]! += 1;
    // 9 degrés de liberté, p = 0.001 → seuil 27.88
    expect(chi2(counts, N / 10)).toBeLessThan(27.88);
  });
});

describe("fisherYates", () => {
  it("conserve tous les éléments", () => {
    const input = [1, 2, 3, 4, 5];
    expect(fisherYates(input).sort()).toEqual(input);
  });

  it("ne modifie pas le tableau d'origine", () => {
    const input = Object.freeze([1, 2, 3]);
    expect(() => fisherYates(input)).not.toThrow();
    expect(input).toEqual([1, 2, 3]);
  });

  it("gère les tableaux vides et à un élément", () => {
    expect(fisherYates([])).toEqual([]);
    expect(fisherYates(["a"])).toEqual(["a"]);
  });

  it("produit des permutations uniformes (test du χ²)", () => {
    const N = 60_000;
    const counts = new Map<string, number>();
    for (let i = 0; i < N; i++) {
      const key = fisherYates(["a", "b", "c"]).join("");
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    expect(counts.size).toBe(6);
    // 5 degrés de liberté, p = 0.001 → seuil 20.52
    expect(chi2(counts.values(), N / 6)).toBeLessThan(20.52);
  });

  it("contre-exemple pédagogique : sort(() => aléa - 0.5) est biaisé", () => {
    // Générateur pseudo-aléatoire déterministe (pas Math.random, interdit par ESLint).
    let seed = 42;
    const lcg = (): number => {
      seed = (seed * 1664525 + 1013904223) % 2 ** 32;
      return seed / 2 ** 32;
    };
    const N = 60_000;
    const counts = new Map<string, number>();
    for (let i = 0; i < N; i++) {
      const key = ["a", "b", "c"].sort(() => lcg() - 0.5).join("");
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    expect(chi2(counts.values(), N / 6)).toBeGreaterThan(20.52);
  });
});

describe("reshuffleAvoiding", () => {
  it("ne commence jamais par la dernière vidéo jouée", () => {
    for (let i = 0; i < 2000; i++) {
      const perm = reshuffleAvoiding(["a", "b", "c", "d"], "a");
      expect(perm[0]).not.toBe("a");
      expect([...perm].sort()).toEqual(["a", "b", "c", "d"]);
    }
  });

  it("reste uniforme sur les permutations autorisées (χ²)", () => {
    const N = 40_000;
    const counts = new Map<string, number>();
    for (let i = 0; i < N; i++) {
      const key = reshuffleAvoiding(["a", "b", "c"], "a").join("");
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    expect(counts.size).toBe(4); // 3! - 2! permutations ne commencent pas par "a"
    // 3 degrés de liberté, p = 0.001 → seuil 16.27
    expect(chi2(counts.values(), N / 4)).toBeLessThan(16.27);
  });

  it("accepte une playlist d'un seul élément", () => {
    expect(reshuffleAvoiding(["a"], "a")).toEqual(["a"]);
    expect(reshuffleAvoiding(["a", "b"], undefined)).toHaveLength(2);
  });
});
