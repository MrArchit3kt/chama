import { describe, expect, it } from "vitest";
import {
  buildMixedTeams,
  buildPairHistory,
  countRepeatedPairs,
  getTeamSizesFourThree,
  groupRecentGames,
  mixCleanupCutoff,
  mixCost,
  pairKey,
  pickHostIndex,
  shuffle,
} from "./mix-logic";

const players = (n: number) => Array.from({ length: n }, (_, i) => `P${i + 1}`);

function chunk(items: string[], sizes: number[]) {
  const out: string[][] = [];
  let c = 0;
  for (const size of sizes) {
    out.push(items.slice(c, c + size));
    c += size;
  }
  return out;
}

function expectValidSplit(teams: string[][], pool: string[], sizes: number[]) {
  expect(teams.map((t) => t.length)).toEqual(sizes);
  expect([...teams.flat()].sort()).toEqual([...pool].sort());
}

describe("buildPairHistory", () => {
  it("additionne les poids : la partie précédente compte le plus", () => {
    const history = buildPairHistory(
      [
        [["A", "B"], ["C", "D"]],
        [["A", "B", "C"]],
      ],
      [100, 35],
    );
    expect(history.get(pairKey("A", "B"))).toBe(135);
    expect(history.get(pairKey("B", "A"))).toBe(135);
    expect(history.get(pairKey("C", "D"))).toBe(100);
    expect(history.get(pairKey("A", "C"))).toBe(35);
    expect(history.has(pairKey("A", "D"))).toBe(false);
  });
});

describe("buildMixedTeams", () => {
  it("sans historique : simple tirage, tailles respectées", () => {
    const pool = players(14);
    const sizes = getTeamSizesFourThree(14)!;
    expectValidSplit(buildMixedTeams(pool, sizes, new Map()), pool, sizes);
  });

  it("16 joueurs : aucun coéquipier de la partie précédente (à chaque fois)", () => {
    const pool = players(16);
    const sizes = [4, 4, 4, 4];
    for (let run = 0; run < 40; run += 1) {
      const previous = chunk(shuffle(pool), sizes);
      const teams = buildMixedTeams(pool, sizes, buildPairHistory([previous]));
      expectValidSplit(teams, pool, sizes);
      expect(countRepeatedPairs(teams, previous)).toBe(0);
    }
  });

  it("taille mixte 4/3 : aucun coéquipier répété quand c'est possible", () => {
    for (const n of [13, 14, 15, 18, 22, 30]) {
      const pool = players(n);
      const sizes = getTeamSizesFourThree(n)!;
      for (let run = 0; run < 10; run += 1) {
        const previous = chunk(shuffle(pool), sizes);
        const teams = buildMixedTeams(pool, sizes, buildPairHistory([previous]));
        expectValidSplit(teams, pool, sizes);
        expect(countRepeatedPairs(teams, previous)).toBe(0);
      }
    }
  });

  it("10 et 11 joueurs (3 anciennes équipes) : seulement le minimum inévitable", () => {
    // Une équipe de 4 tirée de 3 anciennes équipes reprend forcément 2
    // anciens coéquipiers : minimum 1 paire (10 = 4/3/3), 2 paires (11 = 4/4/3).
    for (const [n, minimum] of [[10, 1], [11, 2]] as const) {
      const pool = players(n);
      const sizes = getTeamSizesFourThree(n)!;
      for (let run = 0; run < 10; run += 1) {
        const previous = chunk(shuffle(pool), sizes);
        const teams = buildMixedTeams(pool, sizes, buildPairHistory([previous]));
        expect(countRepeatedPairs(teams, previous)).toBe(minimum);
      }
    }
  });

  it("petit groupe (12 = 3 équipes de 4) : le minimum inévitable de répétitions", () => {
    // 4 joueurs pris parmi 3 anciennes équipes → au moins 2 viennent de la
    // même : 1 paire répétée par équipe au minimum, soit 3 en tout.
    const pool = players(12);
    const sizes = [4, 4, 4];
    for (let run = 0; run < 20; run += 1) {
      const previous = chunk(shuffle(pool), sizes);
      const teams = buildMixedTeams(pool, sizes, buildPairHistory([previous]));
      expect(countRepeatedPairs(teams, previous)).toBe(3);
    }
  });

  it("tient compte des deux dernières parties", () => {
    const pool = players(16);
    const sizes = [4, 4, 4, 4];
    for (let run = 0; run < 20; run += 1) {
      const game1 = chunk(shuffle(pool), sizes);
      const game2 = buildMixedTeams(pool, sizes, buildPairHistory([game1]));
      const game3 = buildMixedTeams(pool, sizes, buildPairHistory([game2, game1]));
      expect(countRepeatedPairs(game3, game2)).toBe(0);
      expect(countRepeatedPairs(game3, game1)).toBeLessThanOrEqual(1);
    }
  });

  it("garde du hasard : deux générations de suite ne donnent pas les mêmes équipes", () => {
    const pool = players(16);
    const sizes = [4, 4, 4, 4];
    const previous = chunk(pool, sizes);
    const history = buildPairHistory([previous]);
    const signatures = new Set<string>();
    for (let run = 0; run < 15; run += 1) {
      const teams = buildMixedTeams(pool, sizes, history);
      signatures.add(
        teams
          .map((t) => [...t].sort().join(","))
          .sort()
          .join(" | "),
      );
    }
    expect(signatures.size).toBeGreaterThan(5);
  });

  it("soirée simulée : bien moins de coéquipiers répétés qu'un tirage pur", () => {
    const pool = players(14);
    const sizes = getTeamSizesFourThree(14)!;
    let mixedRepeats = 0;
    let randomRepeats = 0;
    for (let evening = 0; evening < 10; evening += 1) {
      const games: string[][][] = [chunk(shuffle(pool), sizes)];
      let previousRandom = games[0];
      for (let g = 0; g < 6; g += 1) {
        const next = buildMixedTeams(pool, sizes, buildPairHistory(games));
        mixedRepeats += countRepeatedPairs(next, games[0]);
        games.unshift(next);
        const random = chunk(shuffle(pool), sizes);
        randomRepeats += countRepeatedPairs(random, previousRandom);
        previousRandom = random;
      }
    }
    expect(mixedRepeats).toBe(0);
    expect(randomRepeats).toBeGreaterThan(50);
  });

  it("le coût final n'est jamais pire qu'un découpage naïf", () => {
    const pool = players(15);
    const sizes = getTeamSizesFourThree(15)!;
    const history = buildPairHistory([chunk(pool, sizes), chunk([...pool].reverse(), sizes)]);
    const teams = buildMixedTeams(pool, sizes, history);
    expect(mixCost(teams, history)).toBeLessThanOrEqual(mixCost(chunk(pool, sizes), history));
  });
});

describe("groupRecentGames", () => {
  const at = (hm: string) => new Date(`2026-12-29T${hm}:00Z`);

  it("fusionne une regénération rapprochée avec la partie qu'elle remplace", () => {
    const sessions = [
      { id: "s4", createdAt: at("21:40") },
      { id: "s3", createdAt: at("21:05") },
      { id: "s2", createdAt: at("21:00") },
      { id: "s1", createdAt: at("20:20") },
    ];
    expect(groupRecentGames(sessions).map((g) => g.map((s) => s.id))).toEqual([["s4"], ["s3", "s2"], ["s1"]]);
  });

  it("liste vide", () => {
    expect(groupRecentGames([])).toEqual([]);
  });
});

describe("pickHostIndex", () => {
  it("évite les hôtes de la partie précédente quand c'est possible", () => {
    for (let run = 0; run < 30; run += 1) {
      expect(pickHostIndex(["A", "B", "C"], new Set(["A", "C"]))).toBe(1);
    }
  });

  it("retombe sur n'importe qui si toute l'équipe était hôte", () => {
    const idx = pickHostIndex(["A", "B"], new Set(["A", "B"]));
    expect([0, 1]).toContain(idx);
  });
});

describe("mixCleanupCutoff", () => {
  it("en journée : purge tout ce qui précède minuit", () => {
    const now = new Date(2026, 11, 29, 21, 0);
    expect(mixCleanupCutoff(now)).toEqual(new Date(2026, 11, 29, 0, 0));
  });

  it("juste après minuit : garde les parties de la soirée (moins de 6 h)", () => {
    const now = new Date(2026, 11, 30, 1, 30);
    expect(mixCleanupCutoff(now)).toEqual(new Date(2026, 11, 29, 19, 30));
  });

  it("à partir de 6 h : retour à minuit", () => {
    const now = new Date(2026, 11, 30, 7, 0);
    expect(mixCleanupCutoff(now)).toEqual(new Date(2026, 11, 30, 0, 0));
  });
});
