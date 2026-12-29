import { describe, expect, it } from "vitest";
import {
  computeMatchPoints,
  computeStandings,
  defaultScoring,
  describeScoring,
  emptyStats,
  formatPoints,
  parseExtras,
  parseScoring,
  competitionScoringSchema,
  type CompetitionScoring,
  type MatchStats,
} from "./competition-scoring";
import {
  buildSchedule,
  nextDateForWeekday,
  parisParts,
  parisToUtc,
  registrationPhase,
  utcToParisLocalInput,
} from "./competition-dates";
import { buildRandomTeams, nextTeamNames, planTeamCompletion, splitBalanced } from "./competition-teams";
import { defaultFormValues, formValuesFromTemplate, parseCompetitionForm, templateConfigFromData } from "./competition-config";

function stats(partial: Partial<MatchStats>): MatchStats {
  return { ...emptyStats(), ...partial };
}

/** Générateur pseudo-aléatoire déterministe pour les tirages. */
function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648;
  };
}

describe("computeMatchPoints", () => {
  it("additionne éliminations et TOP du barème par défaut", () => {
    const scoring = defaultScoring();
    const r = computeMatchPoints(scoring, stats({ kills: 7, placement: 1 }));
    expect(r.total).toBe(7 + 15);
    expect(r.lines.map((l) => l.label)).toEqual(["Éliminations (7)", "TOP 1"]);
  });

  it("ignore les critères désactivés et compte par tranche d'unités", () => {
    const scoring = defaultScoring();
    scoring.criteria.kills.enabled = false;
    scoring.criteria.damage.enabled = true; // 1 pt / 500 dégâts
    expect(computeMatchPoints(scoring, stats({ kills: 10, damage: 1499 })).total).toBe(2);
  });

  it("applique un barème par tranches et les morts négatives", () => {
    const scoring = defaultScoring();
    scoring.criteria.kills.enabled = false;
    scoring.criteria.placement.enabled = false;
    scoring.criteria.score.enabled = true;
    scoring.criteria.deaths.enabled = true; // -1 / mort
    expect(computeMatchPoints(scoring, stats({ score: 6500, deaths: 4 })).total).toBe(6 - 4);
    expect(computeMatchPoints(scoring, stats({ score: 25000 })).total).toBe(10);
  });

  it("gère bonus TOP, survivant et bonus personnalisés", () => {
    const scoring = defaultScoring();
    scoring.criteria.placement.enabled = false;
    scoring.bonuses.placement = { enabled: true, maxPlacement: 3, points: 5 };
    scoring.bonuses.survivor = { enabled: true, points: 8, maxPlacement: 10 };
    scoring.bonuses.custom = [{ id: "mvp", label: "MVP", points: 3 }];
    const r = computeMatchPoints(scoring, stats({ kills: 0, placement: 2, extras: { bonus: { mvp: 2 }, penalty: {} } }));
    expect(r.total).toBe(5 + 8 + 6);
    // Survivant non accordé si TOP trop loin, ou en cas d'abandon.
    expect(computeMatchPoints(scoring, stats({ kills: 0, placement: 12 })).total).toBe(0);
    expect(computeMatchPoints(scoring, stats({ kills: 0, placement: 2, quit: true })).lines.some((l) => l.label.includes("survivant"))).toBe(false);
  });

  it("retire les pénalités", () => {
    const scoring = defaultScoring();
    scoring.criteria.kills.enabled = false;
    scoring.criteria.placement.enabled = false;
    scoring.penalties.deaths = { enabled: true, threshold: 5, points: 2 };
    scoring.penalties.custom = [{ id: "afk", label: "AFK", points: 4 }];
    const r = computeMatchPoints(
      scoring,
      stats({ deaths: 8, quit: true, latePhoto: true, ruleBreaks: 2, extras: { bonus: {}, penalty: { afk: 1 } } }),
    );
    // 3 morts au-delà × 2 + abandon 10 + retard 5 + 2 infractions × 10 + AFK 4
    expect(r.total).toBe(-(6 + 10 + 5 + 20 + 4));
  });

  it("ne donne pas de points de TOP sans placement", () => {
    expect(computeMatchPoints(defaultScoring(), stats({ kills: 2 })).total).toBe(2);
  });
});

describe("computeStandings", () => {
  const teams = [
    { id: "a", name: "Alpha" },
    { id: "b", name: "Bravo" },
    { id: "c", name: "Charlie" },
  ];

  it("cumule les matchs, ajoute la régularité et départage", () => {
    const scoring: CompetitionScoring = defaultScoring();
    scoring.bonuses.consistency = { enabled: true, maxPlacement: 1, matches: 2, points: 20 };
    const rows = computeStandings(
      scoring,
      teams,
      [
        { teamId: "a", matchNumber: 1, ...stats({ kills: 5, placement: 1 }) }, // 20
        { teamId: "a", matchNumber: 2, ...stats({ kills: 3, placement: 1 }) }, // 18 + régularité 20
        { teamId: "b", matchNumber: 1, ...stats({ kills: 20, placement: 2 }) }, // 32
        { teamId: "b", matchNumber: 2, ...stats({ kills: 10, placement: 3 }) }, // 20
        { teamId: "c", matchNumber: 1, ...stats({ kills: 1, placement: 8 }) }, // 5
        { teamId: "c", matchNumber: 9, ...stats({ kills: 50 }) }, // match hors limites ignoré
      ],
      2,
    );
    expect(rows.map((r) => [r.name, r.total, r.rank])).toEqual([
      ["Alpha", 58, 1],
      ["Bravo", 52, 2],
      ["Charlie", 5, 3],
    ]);
    expect(rows[0].consistencyBonus).toBe(20);
    expect(rows[2].matches).toEqual([5, null]);
  });

  it("partage le rang en cas d'égalité parfaite", () => {
    const rows = computeStandings(
      defaultScoring(),
      teams,
      [
        { teamId: "a", matchNumber: 1, ...stats({ kills: 2, placement: 4 }) },
        { teamId: "b", matchNumber: 1, ...stats({ kills: 2, placement: 4 }) },
      ],
      1,
    );
    expect(rows.map((r) => r.rank)).toEqual([1, 1, 3]);
  });
});

describe("scoring : lecture et texte", () => {
  it("retombe sur le barème par défaut si illisible", () => {
    expect(parseScoring({ foo: 1 })).toEqual(defaultScoring());
  });

  it("refuse une tranche incohérente et des identifiants en double", () => {
    const bad = defaultScoring();
    bad.criteria.placement.tiers.push({ min: 5, max: 2, points: 1 });
    expect(competitionScoringSchema.safeParse(bad).success).toBe(false);
    const dup = defaultScoring();
    dup.bonuses.custom = [{ id: "x", label: "A", points: 1 }];
    dup.penalties.custom = [{ id: "x", label: "B", points: 1 }];
    expect(competitionScoringSchema.safeParse(dup).success).toBe(false);
  });

  it("ne garde que les compteurs valides dans extras", () => {
    expect(parseExtras({ bonus: { mvp: 2, "../x": 1, neg: -1 }, penalty: { afk: 1.5 } })).toEqual({ bonus: { mvp: 2 }, penalty: {} });
  });

  it("décrit seulement ce qui est activé", () => {
    const d = describeScoring(defaultScoring());
    expect(d.criteria.map((c) => c.label)).toEqual(["Éliminations", "Classement (TOP)"]);
    expect(d.criteria[0].detail).toBe("+1 pt par élimination");
    expect(d.criteria[1].detail).toContain("TOP 4 à 5 : +7 pts");
    expect(d.penalties.map((p) => p.label)).toEqual(["Abandon de partie", "Photos envoyées en retard", "Non-respect des règles"]);
    expect(formatPoints(-3)).toBe("−3 pts");
  });
});

describe("dates (heure de Paris)", () => {
  it("convertit l'heure de Paris en UTC, été comme hiver", () => {
    expect(parisToUtc("2027-01-08", "21:00")!.toISOString()).toBe("2027-01-08T20:00:00.000Z");
    expect(parisToUtc("2027-07-09", "21:00")!.toISOString()).toBe("2027-07-09T19:00:00.000Z");
    expect(parisToUtc("2027-02-30", "21:00")).toBeNull();
    expect(utcToParisLocalInput(new Date("2027-07-09T19:00:00Z"))).toBe("2027-07-09T21:00");
  });

  it("calcule la prochaine date du jour choisi", () => {
    const now = new Date("2026-12-29T15:00:00Z"); // mardi 16:00 à Paris
    expect(parisParts(now).weekday).toBe(2);
    expect(nextDateForWeekday(5, now)).toBe("2027-01-01"); // vendredi
    expect(nextDateForWeekday(2, now, "21:00")).toBe("2026-12-29"); // ce soir
    expect(nextDateForWeekday(2, now, "10:00")).toBe("2027-01-05"); // déjà passé => semaine suivante
  });

  it("place la fin le lendemain si elle est avant le début", () => {
    const s = buildSchedule("2027-01-08", "22:00", "01:00")!;
    expect(s.endsAt!.toISOString()).toBe("2027-01-09T00:00:00.000Z");
  });

  it("donne la phase des inscriptions", () => {
    const base = {
      status: "PUBLISHED" as const,
      registrationOpensAt: new Date("2027-01-01T10:00:00Z"),
      registrationClosesAt: null,
      startsAt: new Date("2027-01-08T20:00:00Z"),
    };
    expect(registrationPhase(base, new Date("2026-12-31T10:00:00Z"))).toBe("upcoming");
    expect(registrationPhase(base, new Date("2027-01-05T10:00:00Z"))).toBe("open");
    expect(registrationPhase(base, new Date("2027-01-08T20:00:00Z"))).toBe("closed");
    expect(registrationPhase({ ...base, status: "DRAFT" }, new Date())).toBe("draft");
  });
});

describe("équipes", () => {
  it("répartit en équipes équilibrées", () => {
    expect(splitBalanced([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 4).map((t) => t.length)).toEqual([4, 3, 3]);
    expect(splitBalanced([1, 2, 3], 1).length).toBe(3);
    const teams = buildRandomTeams(["a", "b", "c", "d", "e", "f"], 2, seeded(7));
    expect(teams.flat().sort()).toEqual(["a", "b", "c", "d", "e", "f"]);
    expect(teams.every((t) => t.length === 2)).toBe(true);
  });

  it("complète les équipes libres puis crée les nouvelles", () => {
    const plan = planTeamCompletion(
      [
        { id: "full", size: 3 },
        { id: "half", size: 1 },
      ],
      ["p1", "p2", "p3", "p4", "p5"],
      3,
      seeded(3),
    );
    expect(plan.additions).toEqual([{ teamId: "half", players: expect.any(Array) }]);
    expect(plan.additions[0].players).toHaveLength(2);
    expect(plan.newTeams.map((t) => t.length)).toEqual([3]);
  });

  it("propose des noms libres", () => {
    expect(nextTeamNames(["Équipe 1", "équipe 3"], 3)).toEqual(["Équipe 2", "Équipe 4", "Équipe 5"]);
  });
});

describe("formulaire et modèles", () => {
  const now = new Date("2026-12-29T15:00:00Z");

  it("valide le formulaire par défaut une fois nommé", () => {
    const values = { ...defaultFormValues(now), name: "Tournoi du vendredi" };
    const parsed = parseCompetitionForm(values);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.data.startsAt.toISOString()).toBe("2027-01-01T20:00:00.000Z");
    expect(parsed.data.registrationClosesAt!.toISOString()).toBe("2027-01-01T19:30:00.000Z");
  });

  it("refuse une clôture après le début et un bonus de régularité impossible", () => {
    const values = { ...defaultFormValues(now), name: "Test", registrationClosesAt: "2027-01-01T22:00" };
    expect(parseCompetitionForm(values)).toEqual({ ok: false, error: "Les inscriptions doivent fermer avant le début du match." });
    const v2 = { ...defaultFormValues(now), name: "Test", matchCount: 1 };
    v2.scoring.bonuses.consistency.enabled = true;
    expect(parseCompetitionForm(v2).ok).toBe(false);
  });

  it("passe en équipes tirées au sort en solo", () => {
    const parsed = parseCompetitionForm({ ...defaultFormValues(now), name: "Solo", teamSize: 1, teamFormation: "FREE" });
    expect(parsed.ok && parsed.data.teamFormation).toBe("RANDOM");
  });

  it("un modèle retombe sur la prochaine date avec les mêmes écarts", () => {
    const parsed = parseCompetitionForm({ ...defaultFormValues(now), name: "Ligue", registrationOpensAt: "2026-12-31T12:00" });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const config = templateConfigFromData(parsed.data);
    expect(config.weekday).toBe(5);
    expect(config.registrationClosesMinutesBefore).toBe(30);
    const later = new Date("2027-01-02T09:00:00Z"); // samedi
    const values = formValuesFromTemplate(config, later);
    expect(values.date).toBe("2027-01-08");
    expect(values.registrationClosesAt).toBe("2027-01-08T20:30");
    expect(values.name).toBe("Ligue");
  });
});
