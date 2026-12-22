import { describe, expect, it } from "vitest";
import {
  cleanDetectedName,
  dedupeDetectedNames,
  matchDetectedNames,
  nameSimilarity,
  normalizeName,
  splitPastedNames,
  type MatchablePlayer,
} from "./group-photo-matching";

const players: MatchablePlayer[] = [
  {
    id: "u-dylan",
    displayName: "Dylan",
    username: "dylan",
    warzoneUsername: "Dylan93",
    activisionId: "Dylan93#4821956",
  },
  {
    id: "u-penelope",
    displayName: "Pénélope",
    username: "penelope_chama",
    warzoneUsername: "PeneloPRO",
  },
  {
    id: "u-sniper",
    displayName: "Kevin",
    username: "kevin",
    warzoneUsername: "SniperOlive",
    discordUsername: "kev.olive",
  },
  {
    id: "u-max",
    displayName: "Max",
    username: "max",
    warzoneUsername: "Max",
  },
];

function byRaw(results: ReturnType<typeof matchDetectedNames>, raw: string) {
  const found = results.find((r) => r.raw === raw);
  if (!found) throw new Error(`pseudo absent du résultat : ${raw}`);
  return found;
}

describe("cleanDetectedName / normalizeName", () => {
  it("retire tag de clan et suffixe Activision", () => {
    expect(cleanDetectedName("[CHMA] Dylan93#4821956")).toBe("Dylan93");
    expect(cleanDetectedName("{AURA}Kevin ")).toBe("Kevin");
  });

  it("ignore casse, accents et ponctuation", () => {
    expect(normalizeName("Pénélope")).toBe("penelope");
    expect(normalizeName("Kev.Olive")).toBe("kevolive");
    expect(normalizeName("  xX_Dylan_Xx  ")).toBe("xxdylanxx");
  });
});

describe("nameSimilarity", () => {
  it("vaut 1 pour deux écritures du même pseudo", () => {
    expect(nameSimilarity("PENELOPE", "Pénélope")).toBe(1);
  });

  it("tolère les confusions de lecture 0/O et 1/l", () => {
    expect(nameSimilarity("Sniper0live", "SniperOlive")).toBeGreaterThanOrEqual(0.95);
    expect(nameSimilarity("Dy1an93", "Dylan93")).toBeGreaterThanOrEqual(0.95);
  });

  it("exige l'égalité stricte pour les pseudos très courts", () => {
    expect(nameSimilarity("Max", "Maxime")).toBe(0);
    expect(nameSimilarity("Jo", "Joe")).toBe(0);
  });

  it("reste bas pour deux pseudos différents", () => {
    expect(nameSimilarity("Dylan93", "SniperOlive")).toBeLessThan(0.5);
  });
});

describe("matchDetectedNames", () => {
  it("reconnaît un joueur par n'importe lequel de ses pseudos", () => {
    const results = matchDetectedNames(
      ["Dylan93#4821956", "PeneloPRO", "kev.olive", "Max"],
      players,
    );

    expect(byRaw(results, "Dylan93#4821956")).toMatchObject({ kind: "PLAYER", playerId: "u-dylan", confidence: "SURE" });
    expect(byRaw(results, "PeneloPRO")).toMatchObject({ kind: "PLAYER", playerId: "u-penelope", confidence: "SURE" });
    expect(byRaw(results, "kev.olive")).toMatchObject({ kind: "PLAYER", playerId: "u-sniper" });
    expect(byRaw(results, "Max")).toMatchObject({ kind: "PLAYER", playerId: "u-max" });
  });

  it("propose un joueur proche en PROBABLE (faute de lecture)", () => {
    const results = matchDetectedNames(["SnipperOlive"], players);
    expect(results[0]).toMatchObject({ kind: "PLAYER", playerId: "u-sniper", confidence: "PROBABLE" });
  });

  it("transforme un pseudo inconnu en invité, nettoyé", () => {
    const results = matchDetectedNames(["[XYZ] Ghost_Rider#1234567"], players);
    expect(results[0]).toEqual({
      raw: "[XYZ] Ghost_Rider#1234567",
      kind: "GUEST",
      nickname: "Ghost_Rider",
      guestId: null,
    });
  });

  it("réutilise un invité déjà connu pour ce jeu", () => {
    const results = matchDetectedNames(["ghost_rider"], players, [{ id: "t-ghost", nickname: "Ghost_Rider" }]);
    expect(results[0]).toEqual({ raw: "ghost_rider", kind: "GUEST", nickname: "Ghost_Rider", guestId: "t-ghost" });
  });

  it("n'attribue jamais le même joueur à deux pseudos : le plus proche gagne", () => {
    const results = matchDetectedNames(["Dylan9", "Dylan93"], players);
    expect(byRaw(results, "Dylan93")).toMatchObject({ kind: "PLAYER", playerId: "u-dylan" });
    expect(byRaw(results, "Dylan9")).toMatchObject({ kind: "GUEST" });
  });

  it("ne reconnaît pas un pseudo court par simple inclusion", () => {
    const results = matchDetectedNames(["Maxime"], players);
    expect(results[0]).toMatchObject({ kind: "GUEST", nickname: "Maxime" });
  });

  it("ignore les doublons et les lignes vides", () => {
    const results = matchDetectedNames(["Dylan93", "dylan93", "  ", "x"], players);
    expect(results).toHaveLength(1);
  });
});

describe("dedupeDetectedNames / splitPastedNames", () => {
  it("garde l'ordre d'apparition", () => {
    expect(dedupeDetectedNames(["Bob", "alice", "BOB", "Alice", "carl"])).toEqual(["Bob", "alice", "carl"]);
  });

  it("découpe une liste collée (lignes, virgules, puces, numéros)", () => {
    expect(splitPastedNames("1. Dylan93\n- PeneloPRO\n• Kevin, Max ; Ghost\n\n")).toEqual([
      "Dylan93",
      "PeneloPRO",
      "Kevin",
      "Max",
      "Ghost",
    ]);
  });
});
