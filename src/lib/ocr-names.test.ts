import { describe, expect, it } from "vitest";
import { looksLikePlayerName, ocrLineCandidates, ocrNicknameFromLine } from "./ocr-names";

describe("ocrLineCandidates", () => {
  it("retire niveaux, tags de clan et libellés d'interface", () => {
    const candidates = ocrLineCandidates("[CHMA] Ragnar 155 Prêt");
    expect(candidates[0]).toBe("Ragnar");
    expect(candidates).not.toContain("155");
    expect(candidates.some((c) => /pr[eê]t/i.test(c))).toBe(false);
  });

  it("garde les pseudos avec espaces et propose chaque mot", () => {
    const candidates = ocrLineCandidates("| Un nain firme  42");
    expect(candidates).toContain("Un nain firme");
    expect(candidates).toContain("nain");
    expect(candidates).toContain("firme");
  });

  it("sépare deux colonnes collées sur une même ligne", () => {
    const candidates = ocrLineCandidates("Sgtpapy    Lillule83");
    expect(candidates).toContain("Sgtpapy");
    expect(candidates).toContain("Lillule83");
  });

  it("ne renvoie rien pour une ligne de pure interface", () => {
    expect(ocrLineCandidates("Inviter des amis")).toEqual([]);
    expect(ocrLineCandidates("Niveau 55")).toEqual([]);
    expect(ocrLineCandidates("© » ~")).toEqual([]);
  });
});

describe("looksLikePlayerName / ocrNicknameFromLine", () => {
  it("accepte des pseudos courants", () => {
    expect(looksLikePlayerName("Samlalèche")).toBe(true);
    expect(looksLikePlayerName("T13x")).toBe(true);
    expect(looksLikePlayerName("Dylan_93")).toBe(true);
  });

  it("refuse le bruit d'OCR", () => {
    expect(looksLikePlayerName("a")).toBe(false);
    expect(looksLikePlayerName("1234")).toBe(false);
    expect(looksLikePlayerName("&%$#@!x")).toBe(false);
    expect(looksLikePlayerName("une phrase beaucoup trop longue ici")).toBe(false);
  });

  it("propose un invité propre à partir d'une ligne", () => {
    expect(ocrNicknameFromLine("[ABC] Cousin Momo 12 Prêt")).toBe("Cousin Momo");
    expect(ocrNicknameFromLine("Inviter des amis")).toBeNull();
  });

  it("écarte les libellés d'interface mal lus", () => {
    expect(ocrNicknameFromLine("ROUPE 6/8")).toBeNull();
    expect(ocrNicknameFromLine("PARAMETRE5")).toBeNull();
    expect(ocrNicknameFromLine("Tonton42")).toBe("Tonton42");
    expect(ocrNicknameFromLine("Participants : 7")).toBeNull();
  });

  it("écarte les phrases (statuts, messages)", () => {
    expect(ocrNicknameFromLine("Salut tout le monde !")).toBeNull();
    expect(ocrNicknameFromLine("[CHMA] Cousin Momo 12 Prêt")).toBe("Cousin Momo");
  });

  it("ne prend pas un statut « Admin du groupe » pour un pseudo", () => {
    expect(ocrLineCandidates("Admin du groupe")).toEqual([]);
  });
});
