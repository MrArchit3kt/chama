/**
 * Lecture gratuite de la photo du groupe (OCR Tesseract dans le navigateur) :
 * le texte lu contient les pseudos, mais aussi l'interface du jeu (niveaux,
 * « Prêt », « Groupe », icônes lues comme des symboles...). Ces fonctions
 * pures transforment chaque ligne lue en pseudos candidats, que la synchro
 * rapproche ensuite des joueurs inscrits (group-photo-matching.ts).
 *
 * Module pur : testé dans ocr-names.test.ts, utilisé côté serveur.
 */

import { cleanDetectedName, nameSimilarity, normalizeName } from "./group-photo-matching";

/** Libellés d'interface courants (Call of Duty, Rocket League, Discord, consoles), normalisés. */
const UI_WORDS = new Set(
  [
    "groupe", "group", "party", "escouade", "squad", "lobby", "salon", "vocal", "voice", "channel",
    "inviter", "invite", "invites", "rejoindre", "join", "quitter", "leave", "kick", "exclure",
    "pret", "prete", "ready", "notready", "attente", "waiting", "leader", "chef", "hote", "host",
    "online", "enligne", "hors", "ligne", "offline", "absent", "away", "occupe", "busy",
    "muet", "mute", "muted", "micro", "mic", "parle", "speaking", "casque",
    "niveau", "level", "lvl", "niv", "rang", "rank", "ranked", "classe", "prestige", "saison", "season",
    "joueurs", "joueur", "players", "player", "amis", "friends", "membres", "members", "equipe", "team",
    "parametres", "settings", "options", "menu", "retour", "back", "selectionner", "select",
    "profil", "profile", "carte", "card", "voir", "view", "plus", "more",
    "warzone", "blackops", "callofduty", "cod", "rocketleague", "discord", "xbox", "playstation", "psn",
    "battlenet", "steam", "activision", "crossplay", "plateforme", "platform",
    "classement", "ranking", "boutique", "store", "battlepass", "pass", "missions", "carriere", "career",
    "armes", "weapons", "operateurs", "operators", "jouer", "play", "partie", "match", "lancer", "start",
    "admin", "administrateur", "moderateur", "modo", "participants", "participant", "membre", "groupes",
    "message", "messages", "appel", "call", "video", "audio", "recherche", "search", "ajouter", "add",
    "et", "de", "la", "le", "les", "des", "du", "en", "the", "and", "you", "vous", "toi", "moi", "me",
  ].map((word) => normalizeName(word)),
);

const MAX_CANDIDATES_PER_LINE = 12;

/** Nettoie une ligne lue par l'OCR : symboles d'icônes en bord, espaces. */
function cleanLine(line: string): string {
  return cleanDetectedName(
    line
      // Icônes et bordures lues comme des symboles : | © ® » « > ~ * • …
      .replace(/[|©®»«<>~*•·¦§¤°†‡¶™]+/g, " ")
      .replace(/\s+/g, " "),
  );
}

function trimToken(token: string): string {
  return token.replace(/^[^\p{L}\p{N}_]+|[^\p{L}\p{N}_]+$/gu, "");
}

function isNoiseToken(token: string): boolean {
  const key = normalizeName(token);
  if (key.length === 0) return true;
  if (/^\d+$/.test(key)) return true; // niveau, score, rang chiffré
  return UI_WORDS.has(key);
}

/** Mots utiles d'une ligne (sans niveaux, libellés d'interface ni symboles). */
function usefulTokens(line: string): string[] {
  return cleanLine(line)
    .split(" ")
    .map(trimToken)
    .filter((token) => token.length > 0 && !isNoiseToken(token));
}

/**
 * Pseudos candidats d'une ligne lue : la ligne entière sans le bruit, puis
 * chaque mot et chaque paire / triplet de mots voisins (un pseudo peut
 * contenir des espaces, et l'OCR peut coller deux colonnes sur une ligne).
 */
export function ocrLineCandidates(line: string): string[] {
  const tokens = usefulTokens(line);
  if (tokens.length === 0) return [];

  const candidates: string[] = [tokens.join(" ")];
  for (let size = 1; size <= 3; size += 1) {
    for (let start = 0; start + size <= tokens.length; start += 1) {
      const candidate = tokens.slice(start, start + size).join(" ");
      if (normalizeName(candidate).length >= 3) candidates.push(candidate);
    }
  }

  const seen = new Set<string>();
  return candidates
    .filter((candidate) => {
      const key = normalizeName(candidate);
      if (key.length < 2 || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, MAX_CANDIDATES_PER_LINE);
}

/**
 * Vrai si le texte ressemble à un pseudo plutôt qu'à du bruit d'OCR :
 * assez de lettres, peu de mots, peu de symboles.
 */
export function looksLikePlayerName(value: string): boolean {
  const text = value.trim();
  const key = normalizeName(text);
  if (key.length < 3 || key.length > 24) return false;
  if ((key.match(/[a-z]/g) ?? []).length < 2) return false;
  if (text.split(/\s+/).length > 3) return false;

  const visible = text.replace(/\s+/g, "");
  const wordChars = (visible.match(/[\p{L}\p{N}_]/gu) ?? []).length;
  return wordChars / visible.length >= 0.75;
}

const LONG_UI_WORDS = [...UI_WORDS].filter((word) => word.length >= 5);

/** Libellé d'interface mal lu ("ROUPE" pour "GROUPE", "PARAMETRE5"...). */
function isMisreadUiWord(token: string): boolean {
  const key = normalizeName(token);
  return key.length >= 4 && LONG_UI_WORDS.some((word) => nameSimilarity(key, word) >= 0.83);
}

/**
 * Proposition d'invité pour une ligne qui ne correspond à aucun joueur connu.
 * Plus strict que le rapprochement : les libellés d'interface mal lus sont
 * écartés ici seulement (jamais pour reconnaître un joueur inscrit).
 */
export function ocrNicknameFromLine(line: string): string | null {
  // Plus de 3 mots (hors nombres) : une phrase (statut, message), pas un pseudo.
  const words = cleanLine(line)
    .split(" ")
    .map(trimToken)
    .filter((token) => token.length > 0 && !/^\d+$/.test(token));
  if (words.length > 3) return null;

  const nickname = usefulTokens(line)
    .filter((token) => !isMisreadUiWord(token))
    .join(" ")
    .slice(0, 40)
    .trim();
  return looksLikePlayerName(nickname) ? nickname : null;
}
