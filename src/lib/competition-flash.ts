/** Messages affichés après une action du module « Matchs & tournois » (?ok=… / ?error=…). */

const OK: Record<string, string> = {
  created: "Brouillon créé. Vérifie les inscrits et publie-le quand tu es prêt.",
  saved: "Modifications enregistrées.",
  published: "Événement publié : la fiche est visible des joueurs.",
  published_notified: "Événement publié et annoncé à tous les joueurs.",
  status_draft: "Repassé en brouillon : la fiche n’est plus visible des joueurs.",
  status_published: "Événement de nouveau publié.",
  status_finished: "Événement terminé : le classement final est affiché.",
  status_cancelled: "Événement annulé.",
  deleted: "Événement supprimé.",
  template: "Modèle enregistré.",
  template_deleted: "Modèle supprimé.",
  player_added: "Joueur ajouté aux inscrits.",
  player_removed: "Joueur retiré des inscrits.",
  teams_generated: "Équipes générées.",
  teams_generated_notified: "Équipes générées, chaque joueur a été prévenu.",
  team_created: "Équipe créée.",
  team_renamed: "Équipe renommée.",
  team_deleted: "Équipe supprimée.",
  member_moved: "Joueur déplacé.",
  registered: "C’est noté, tu es inscrit ! 🎉",
  my_team_created: "Ton équipe est créée ! Donne son nom à tes coéquipiers pour qu’ils la rejoignent depuis cette page.",
  team_joined: "Tu as rejoint l’équipe. Bonne chance ! 🎉",
  left: "Tu es désinscrit.",
  left_team: "Tu as quitté ton équipe (tu restes inscrit).",
};

const ERROR: Record<string, string> = {
  forbidden: "Tu n’as pas la permission pour cette action.",
  validation: "Formulaire invalide. Vérifie les champs.",
  not_found: "Introuvable : l’élément a peut-être été supprimé.",
  server: "Erreur serveur. Réessaie dans un instant.",
  template_name: "Donne un nom au modèle (2 caractères minimum).",
  player_not_found: "Ce joueur n’existe pas ou n’est pas actif.",
  already_registered: "Ce joueur est déjà inscrit.",
  no_players: "Personne n’est inscrit : rien à répartir.",
  results_exist: "Des résultats sont déjà saisis : refaire toutes les équipes les ferait disparaître. Utilise « Compléter » ou modifie les équipes à la main.",
  team_name: "Le nom d’équipe doit faire entre 2 et 40 caractères.",
  team_name_taken: "Ce nom d’équipe est déjà pris.",
  not_allowed: "Ton compte ne peut pas encore s’inscrire.",
  rate_limited: "Doucement 😅 Réessaie dans quelques minutes.",
  closed: "Les inscriptions ne sont pas ouvertes.",
  full: "C’est complet !",
  teams_full: "Le nombre maximum d’équipes est atteint : rejoins une équipe existante ou inscris-toi seul.",
  team_full: "Cette équipe est déjà complète.",
  already_in_team: "Tu es déjà dans une équipe : quitte-la d’abord.",
  busy: "Beaucoup d’inscriptions en même temps, réessaie.",
  deadline: "La date butoir est passée : contacte un admin pour te désinscrire.",
};

export function competitionFlash(sp: { ok?: string; error?: string }): { tone: "success" | "error"; text: string } | null {
  if (sp.error && ERROR[sp.error]) return { tone: "error", text: ERROR[sp.error] };
  if (sp.ok && OK[sp.ok]) return { tone: "success", text: OK[sp.ok] };
  return null;
}
