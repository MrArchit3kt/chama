/**
 * Messages affichés après une action de mix (paramètres ?error= / ?success=
 * / ?queue= renvoyés par generateMix et toggleGameQueue), partagés par
 * l'accueil et la page Équipes.
 */
export function getMixFlash(sp: {
  error?: string;
  wait?: string;
  success?: string;
  queue?: string;
  added?: string;
  removed?: string;
}): { tone: "success" | "error" | "info"; text: string } | null {
  if (sp.success === "1") return { tone: "success", text: "Équipes générées ! Chacun a été prévenu." };
  if (sp.queue === "joined") return { tone: "success", text: "C’est noté, tu es dans la file." };
  if (sp.queue === "left") return { tone: "info", text: "Tu as quitté la file." };
  if (sp.added === "1") return { tone: "success", text: "Ajouté à la file." };
  if (sp.removed === "1") return { tone: "info", text: "Retiré de la file." };

  switch (sp.error) {
    case "cooldown":
      return {
        tone: "error",
        text: `Un mix vient d’être généré : réessaie dans ${sp.wait ?? "quelques"} min (anti-reroll).`,
      };
    case "forbidden":
      return { tone: "error", text: "Rejoins d’abord la file pour pouvoir générer." };
    case "invalid_count":
      return { tone: "error", text: "Nombre de joueurs impossible à répartir en équipes. Ajoute ou retire quelqu’un." };
    case "locked":
      return { tone: "error", text: "Un autre admin est désigné pour générer les équipes." };
    case "no_mix_admin":
      return { tone: "error", text: "Un admin est en ligne : c’est lui qui lance la génération." };
    case "no_team_size":
      return { tone: "error", text: "Choisis d’abord le format des équipes (gestion avancée du mix)." };
    case "rank_missing":
      return { tone: "error", text: "Un joueur ou invité n’a pas de rang Rocket League renseigné." };
    case "rank_gap":
      return { tone: "error", text: "Écart de rang trop grand pour former des équipes équilibrées." };
    case "banned":
      return { tone: "error", text: "Compte banni ou en attente : action impossible." };
    case "validation":
      return { tone: "error", text: "Pseudo invalide : 2 à 40 caractères." };
    case "nickname_taken":
      return { tone: "error", text: "Ce pseudo est déjà pris (joueur inscrit, ou invité déjà dans la file)." };
    case "server":
      return { tone: "error", text: "Erreur serveur, réessaie." };
    default:
      return null;
  }
}
