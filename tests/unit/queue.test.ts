// File de lecture, historique et modes (F-21 → F-27)
import { describe, expect, it } from "vitest";
import {
  HISTORY_LIMIT,
  addItems,
  clearAll,
  currentId,
  cycleRepeat,
  drawPosition,
  emptyQueue,
  jumpTo,
  moveItem,
  next,
  previous,
  recentHistory,
  reconcile,
  removeItem,
  reshuffleUpcoming,
  setRepeat,
  setShuffle,
  upcoming,
  type QueueState,
} from "../../src/core/queue";

const ids = (n: number): string[] => Array.from({ length: n }, (_, i) => `v${String(i)}`);

function withItems(n: number, patch: Partial<QueueState> = {}): QueueState {
  return { ...addItems(emptyQueue(), ids(n)), ...patch };
}

/** Joue toute la file en appelant `next` et renvoie la séquence des ids joués. */
function playThrough(s: QueueState, steps: number): { played: string[]; state: QueueState } {
  const played: string[] = [];
  let state = s.cursor === -1 ? { ...s, cursor: 0 } : s;
  played.push(currentId(state) ?? "");
  for (let i = 1; i < steps; i++) {
    const r = next(state);
    if (r.ended) break;
    state = r.state;
    played.push(currentId(state) ?? "");
  }
  return { played, state };
}

describe("ajout / suppression", () => {
  it("ajoute sans doublon et sans curseur", () => {
    const s = addItems(addItems(emptyQueue(), ["a", "b"]), ["b", "c", "c"]);
    expect(s.order).toEqual(["a", "b", "c"]);
    expect(s.queue).toEqual(["a", "b", "c"]);
    expect(s.cursor).toBe(-1);
    expect(currentId(s)).toBeUndefined();
  });

  it("renvoie le même état si rien de nouveau", () => {
    const s = withItems(2);
    expect(addItems(s, ["v0"])).toBe(s);
  });

  it("en shuffle, insère les nouvelles vidéos dans la partie non jouée", () => {
    let s = setShuffle({ ...withItems(5), cursor: 0 }, true);
    s = next(next(s).state).state; // 3e vidéo en cours
    const played = s.queue.slice(0, s.cursor + 1);
    s = addItems(s, ["n1", "n2"]);
    expect(s.queue.slice(0, s.cursor + 1)).toEqual(played);
    expect(s.queue.slice(s.cursor + 1)).toEqual(expect.arrayContaining(["n1", "n2"]));
    expect(s.order.slice(-2)).toEqual(["n1", "n2"]);
  });

  it("retire un élément avant le curseur en conservant la vidéo courante", () => {
    const s = removeItem(withItems(4, { cursor: 2 }), "v0");
    expect(currentId(s)).toBe("v2");
    expect(s.order).toEqual(["v1", "v2", "v3"]);
  });

  it("retirer la vidéo courante passe à la suivante", () => {
    const s = removeItem(withItems(3, { cursor: 1, history: ["v0", "v1"] }), "v1");
    expect(currentId(s)).toBe("v2");
    expect(s.history).toEqual(["v0"]);
  });

  it("retirer la dernière vidéo courante recule le curseur", () => {
    const s = removeItem(withItems(3, { cursor: 2 }), "v2");
    expect(currentId(s)).toBe("v1");
  });

  it("retirer la seule vidéo vide la file", () => {
    const s = removeItem(withItems(1, { cursor: 0 }), "v0");
    expect(s.cursor).toBe(-1);
    expect(s.queue).toEqual([]);
  });

  it("ignore un id inconnu", () => {
    const s = withItems(2);
    expect(removeItem(s, "x")).toBe(s);
  });

  it("vider conserve les modes", () => {
    const s = clearAll(withItems(3, { shuffle: true, repeat: "all", cursor: 1 }));
    expect(s).toEqual({ ...emptyQueue(), shuffle: true, repeat: "all" });
  });
});

describe("réordonnancement (F-26)", () => {
  it("déplace un élément et suit la vidéo courante", () => {
    const s = moveItem(withItems(4, { cursor: 1 }), 0, 3);
    expect(s.order).toEqual(["v1", "v2", "v3", "v0"]);
    expect(s.queue).toEqual(s.order);
    expect(currentId(s)).toBe("v1");
  });

  it("ignore les indices invalides", () => {
    const s = withItems(3);
    expect(moveItem(s, 0, 0)).toBe(s);
    expect(moveItem(s, -1, 1)).toBe(s);
    expect(moveItem(s, 0, 9)).toBe(s);
  });

  it("en shuffle, ne modifie pas la file tirée", () => {
    const s = setShuffle(withItems(4, { cursor: 0 }), true);
    const moved = moveItem(s, 0, 2);
    expect(moved.queue).toEqual(s.queue);
    expect(moved.order).not.toEqual(s.order);
  });

  it("sans vidéo courante, le curseur reste à -1", () => {
    expect(moveItem(withItems(3), 0, 2).cursor).toBe(-1);
  });
});

describe("shuffle (F-22, F-24)", () => {
  it("la vidéo en cours reste en tête de la file mélangée", () => {
    const s = setShuffle(withItems(10, { cursor: 4 }), true);
    expect(s.queue[0]).toBe("v4");
    expect(s.cursor).toBe(0);
    expect([...s.queue].sort()).toEqual([...s.order].sort());
  });

  it("sans vidéo courante, mélange toute la playlist", () => {
    const s = setShuffle(withItems(5), true);
    expect(s.cursor).toBe(-1);
    expect([...s.queue].sort()).toEqual(ids(5));
  });

  it("désactiver revient à l'ordre manuel sur la vidéo courante", () => {
    let s = setShuffle(withItems(6, { cursor: 0 }), true);
    s = next(s).state;
    const cur = currentId(s);
    s = setShuffle(s, false);
    expect(s.queue).toEqual(s.order);
    expect(currentId(s)).toBe(cur);
  });

  it("désactiver sans vidéo courante", () => {
    const s = setShuffle(setShuffle(withItems(3), true), false);
    expect(s.cursor).toBe(-1);
  });

  it("est idempotent", () => {
    const s = withItems(3);
    expect(setShuffle(s, false)).toBe(s);
  });

  it("aucune répétition avant d'avoir tout joué", () => {
    const s = setShuffle(withItems(25), true);
    const { played } = playThrough(s, 25);
    expect(played).toHaveLength(25);
    expect(new Set(played).size).toBe(25);
  });

  it("en répétition de playlist, chaque tour est complet et sans répétition", () => {
    const s = setShuffle(withItems(8, { repeat: "all" }), true);
    const { played } = playThrough(s, 8 * 4);
    for (let round = 0; round < 4; round++) {
      const slice = played.slice(round * 8, round * 8 + 8);
      expect(new Set(slice).size).toBe(8);
    }
    // Pas de doublon à la jonction des tours.
    for (let i = 1; i < played.length; i++) expect(played[i]).not.toBe(played[i - 1]);
  });

  it("relancer le tirage ne touche que les vidéos à venir", () => {
    let s = setShuffle(withItems(10, { cursor: 0 }), true);
    s = next(next(s).state).state;
    const played = s.queue.slice(0, s.cursor + 1);
    const r = reshuffleUpcoming(s);
    expect(r.queue.slice(0, r.cursor + 1)).toEqual(played);
    expect([...r.queue].sort()).toEqual([...s.queue].sort());
  });

  it("relancer le tirage hors shuffle active le shuffle", () => {
    expect(reshuffleUpcoming(withItems(3)).shuffle).toBe(true);
  });
});

describe("suivant (F-11, F-21, F-25)", () => {
  it("avance et alimente l'historique", () => {
    const r = next(withItems(3, { cursor: 0 }));
    expect(r.ended).toBe(false);
    expect(currentId(r.state)).toBe("v1");
    expect(r.state.history).toEqual(["v0"]);
  });

  it("démarre à la première vidéo si rien n'est sélectionné", () => {
    const r = next(withItems(3));
    expect(currentId(r.state)).toBe("v0");
    expect(r.state.history).toEqual([]);
  });

  it("s'arrête en fin de file sans répétition", () => {
    const s = withItems(2, { cursor: 1 });
    const r = next(s);
    expect(r.ended).toBe(true);
    expect(r.state).toBe(s);
  });

  it("boucle en répétition de playlist", () => {
    const r = next(withItems(3, { cursor: 2, repeat: "all" }));
    expect(r.ended).toBe(false);
    expect(currentId(r.state)).toBe("v0");
  });

  it("file vide : fin immédiate", () => {
    expect(next(emptyQueue()).ended).toBe(true);
  });

  it("borne la taille de l'historique", () => {
    let s = withItems(3, { cursor: 0, repeat: "all" });
    for (let i = 0; i < HISTORY_LIMIT + 50; i++) s = next(s).state;
    expect(s.history.length).toBe(HISTORY_LIMIT);
  });

  it("cycle des modes de répétition", () => {
    let s = emptyQueue();
    s = cycleRepeat(s);
    expect(s.repeat).toBe("all");
    s = cycleRepeat(s);
    expect(s.repeat).toBe("one");
    s = cycleRepeat(s);
    expect(s.repeat).toBe("off");
    expect(setRepeat(s, "off")).toBe(s);
  });
});

describe("précédent (F-23)", () => {
  it("revient au début si la lecture a dépassé 3 s", () => {
    const s = withItems(3, { cursor: 1, history: ["v0"] });
    const r = previous(s, 12);
    expect(r.restart).toBe(true);
    expect(r.state).toBe(s);
  });

  it("revient à la vidéo réellement jouée avant, en shuffle", () => {
    let s = setShuffle(withItems(10, { cursor: 0 }), true);
    const first = currentId(s);
    s = next(s).state;
    s = next(s).state;
    const second = s.history[1];
    let r = previous(s, 0);
    expect(currentId(r.state)).toBe(second);
    r = previous(r.state, 0);
    expect(currentId(r.state)).toBe(first);
  });

  it("après un saut dans la playlist, précédent revient à la vidéo d'avant le saut", () => {
    let s = withItems(10, { cursor: 0 });
    s = jumpTo(s, "v7");
    const r = previous(s, 1);
    expect(currentId(r.state)).toBe("v0");
  });

  it("sans historique, recule dans l'ordre manuel", () => {
    const r = previous(withItems(3, { cursor: 2 }), 0);
    expect(currentId(r.state)).toBe("v1");
    expect(r.restart).toBe(false);
  });

  it("au début de la file sans historique : redémarre", () => {
    expect(previous(withItems(3, { cursor: 0 }), 0).restart).toBe(true);
    expect(previous(emptyQueue(), 0).restart).toBe(true);
  });

  it("ignore les entrées d'historique disparues", () => {
    const s = { ...withItems(3, { cursor: 2 }), history: ["zz", "v2"] };
    const r = previous(s, 0);
    // v2 est la vidéo courante et zz n'existe plus : repli sur l'ordre manuel.
    expect(currentId(r.state)).toBe("v1");
  });
});

describe("lecture d'une vidéo choisie", () => {
  it("hors shuffle, positionne le curseur", () => {
    const s = jumpTo(withItems(5, { cursor: 0 }), "v3");
    expect(currentId(s)).toBe("v3");
    expect(s.history).toEqual(["v0"]);
  });

  it("en shuffle, conserve les vidéos non jouées (pas de saut)", () => {
    let s = setShuffle(withItems(10, { cursor: 0 }), true);
    const target = s.queue[7] ?? "";
    const before = new Set(s.queue.slice(1));
    s = jumpTo(s, target);
    expect(currentId(s)).toBe(target);
    before.delete(target);
    expect(new Set(s.queue.slice(s.cursor + 1))).toEqual(before);
  });

  it("en shuffle, rejouer une vidéo déjà jouée la replace après le curseur", () => {
    let s = setShuffle(withItems(5, { cursor: 0 }), true);
    const first = currentId(s) ?? "";
    s = next(next(s).state).state;
    s = jumpTo(s, first);
    expect(currentId(s)).toBe(first);
    expect(s.queue.filter((x) => x === first)).toHaveLength(1);
  });

  it("première sélection en shuffle", () => {
    const s = jumpTo(setShuffle(withItems(4), true), "v2");
    expect(currentId(s)).toBe("v2");
    expect(s.cursor).toBe(0);
  });

  it("ignore un id inconnu ou déjà courant", () => {
    const s = withItems(3, { cursor: 1 });
    expect(jumpTo(s, "v1")).toBe(s);
    expect(jumpTo(s, "x")).toBe(s);
  });
});

describe("vues dérivées", () => {
  it("prochains tirages, historique récent et position", () => {
    let s = withItems(6, { cursor: 0 });
    s = next(next(s).state).state;
    expect(upcoming(s, 2)).toEqual(["v3", "v4"]);
    expect(recentHistory(s, 5)).toEqual(["v1", "v0"]);
    expect(drawPosition(s)).toEqual({ index: 3, total: 6 });
  });
});

describe("reconcile (état persisté non fiable)", () => {
  it("retire les ids inconnus, les doublons, et ajoute les manquants", () => {
    const s: QueueState = {
      order: ["a", "x", "a", "b"],
      queue: ["a", "x", "a", "b"],
      history: ["x", "a"],
      cursor: 3,
      shuffle: false,
      repeat: "all",
    };
    const r = reconcile(s, ["a", "b", "c"]);
    expect(r.order).toEqual(["a", "b", "c"]);
    expect(r.queue).toEqual(r.order);
    expect(r.history).toEqual(["a"]);
    expect(currentId(r)).toBe("b");
  });

  it("en shuffle, conserve l'ordre tiré et complète la file", () => {
    const s: QueueState = {
      order: ["a", "b", "c"],
      queue: ["c", "a", "b"],
      history: [],
      cursor: 0,
      shuffle: true,
      repeat: "off",
    };
    const r = reconcile(s, ["a", "b", "c", "d"]);
    expect(r.queue).toEqual(["c", "a", "b", "d"]);
    expect(currentId(r)).toBe("c");
  });

  it("curseur invalide → aucune vidéo courante", () => {
    const s = { ...emptyQueue(), order: ["a"], queue: ["a"], cursor: 9 };
    expect(reconcile(s, ["a"]).cursor).toBe(-1);
  });
});
