import "server-only";
import { db } from "@/lib/prisma";
import type { MixGameKey } from "@/lib/mix-games";

/**
 * L'admin qui prépare le mix (photo du groupe, bouton Générer de la page
 * Équipes) devient le générateur du jeu si personne ne l'est : sinon la
 * génération reste bloquée tant qu'un admin est en ligne ("no_mix_admin").
 * On ne prend jamais la main d'un autre admin déjà désigné ; le verrou est
 * libéré quand l'admin se déconnecte (api/presence/leave).
 *
 * Renvoie le nom de l'autre admin désigné, ou null si `adminId` peut générer.
 */
export async function claimMixGeneratorIfFree(game: MixGameKey, adminId: string): Promise<string | null> {
  const lock = await db.mixGenerationLock.findUnique({
    where: { game },
    select: { selectedUserId: true, selectedUser: { select: { displayName: true } } },
  });

  if (lock?.selectedUserId) {
    return lock.selectedUserId === adminId ? null : (lock.selectedUser?.displayName ?? "Un autre admin");
  }

  if (lock) {
    // Ne prend le verrou que s'il est toujours libre (deux admins en même temps).
    await db.mixGenerationLock.updateMany({ where: { game, selectedUserId: null }, data: { selectedUserId: adminId } });
  } else {
    await db.mixGenerationLock.create({ data: { game, selectedUserId: adminId } }).catch(() => null);
  }

  const after = await db.mixGenerationLock.findUnique({
    where: { game },
    select: { selectedUserId: true, selectedUser: { select: { displayName: true } } },
  });
  if (!after?.selectedUserId || after.selectedUserId === adminId) return null;
  return after.selectedUser?.displayName ?? "Un autre admin";
}
