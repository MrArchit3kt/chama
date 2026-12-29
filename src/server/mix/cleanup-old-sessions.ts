import "server-only";
import { db } from "@/lib/prisma";
import { mixCleanupCutoff } from "@/server/mix/mix-logic";

/**
 * Supprime les sessions de mix des jours précédents — donc uniquement les
 * sessions du jour restent visibles dans l'historique. Une session de la
 * veille est gardée tant qu'elle a moins de 6 h : une soirée qui passe
 * minuit garde la mémoire de ses parties (affichage + anti-répétition des
 * coéquipiers, voir planMixTeams). Les équipes et membres associés partent
 * en cascade (onDelete: Cascade sur Team/TeamMember/MixSessionPlayer).
 *
 * Appelé de façon paresseuse à chaque chargement d'une page mix : pas
 * besoin de cron sur le VPS, la purge se fait toute seule dès la première
 * visite de la journée.
 */
export async function cleanupOldMixSessions(): Promise<void> {
  await db.mixSession.deleteMany({
    where: { createdAt: { lt: mixCleanupCutoff(new Date()) } },
  });
}
