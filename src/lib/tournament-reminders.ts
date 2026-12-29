import "server-only";
import { db } from "@/lib/prisma";
import { logServerError } from "@/lib/log-error";
import { sendPushToUsers } from "@/lib/push";
import { tournamentStartingSoonPush } from "@/lib/push-messages";

const REMINDER_WINDOW_MINUTES = 30;

/**
 * Cherche les tournois dont `scheduledAt` tombe dans les 30 prochaines
 * minutes et envoie le rappel push "le tournoi commence bientôt" aux
 * joueurs ayant indiqué être intéressés (sondage de participation) — pas
 * à tout le monde, pour ne pas spammer sur chaque tournoi. `startingSoonNotifiedAt`
 * empêche un double envoi si la vérification tourne plusieurs fois avant
 * le début du tournoi (appelée toutes les 5 min, voir instrumentation.ts).
 */
export async function runTournamentReminderCheck() {
  try {
    const now = new Date();
    const windowEnd = new Date(now.getTime() + REMINDER_WINDOW_MINUTES * 60_000);

    const tournaments = await db.scoreTournament.findMany({
      where: {
        scheduledAt: { gte: now, lte: windowEnd },
        startingSoonNotifiedAt: null,
      },
      select: {
        id: true,
        name: true,
        scheduledAt: true,
        interests: { select: { userId: true } },
      },
    });

    let notified = 0;

    for (const tournament of tournaments) {
      const userIds = tournament.interests.map((i) => i.userId);

      if (userIds.length > 0 && tournament.scheduledAt) {
        const minutesUntilStart = Math.round(
          (tournament.scheduledAt.getTime() - now.getTime()) / 60_000,
        );

        await sendPushToUsers(userIds, {
          ...tournamentStartingSoonPush(tournament.name, minutesUntilStart),
          url: `/points/${tournament.id}`,
        });

        notified += userIds.length;
      }

      await db.scoreTournament.update({
        where: { id: tournament.id },
        data: { startingSoonNotifiedAt: now },
      });
    }

    notified += await runCompetitionReminders(now, windowEnd);

    return { tournaments: tournaments.length, notified };
  } catch (error) {
    await logServerError("TOURNAMENT_REMINDER_CHECK_ERROR", error);
    return { tournaments: 0, notified: 0 };
  }
}

/**
 * Module « Matchs & tournois » : rappel aux inscrits quand le match
 * commence dans moins de 30 min (une seule fois, startingSoonNotifiedAt).
 */
async function runCompetitionReminders(now: Date, windowEnd: Date) {
  const competitions = await db.competition.findMany({
    where: { status: "PUBLISHED", startsAt: { gte: now, lte: windowEnd }, startingSoonNotifiedAt: null },
    select: { id: true, name: true, startsAt: true, registrations: { select: { userId: true } } },
  });

  let notified = 0;
  for (const c of competitions) {
    // On marque d'abord : un plantage pendant l'envoi ne doit pas provoquer de double rappel.
    const { count } = await db.competition.updateMany({
      where: { id: c.id, startingSoonNotifiedAt: null },
      data: { startingSoonNotifiedAt: now },
    });
    if (count === 0 || !c.startsAt) continue;

    const userIds = c.registrations.map((r) => r.userId);
    if (userIds.length === 0) continue;
    const minutes = Math.max(1, Math.round((c.startsAt.getTime() - now.getTime()) / 60_000));
    const title = `⏰ ${c.name} commence dans ${minutes} min`;
    const message = "Rejoins le vocal et prépare-toi. Consulte ton équipe et le barème sur la fiche.";
    const url = `/tournois/${c.id}`;

    await db.notification.createMany({
      data: userIds.map((userId) => ({
        userId,
        type: "TOURNAMENT_STARTING_SOON" as const,
        channel: "IN_APP" as const,
        status: "PENDING" as const,
        title,
        message,
        url,
      })),
    });
    await sendPushToUsers(userIds, { title, body: message, url, tag: `competition-${c.id}` });
    notified += userIds.length;
  }
  return notified;
}
