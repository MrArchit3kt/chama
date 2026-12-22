import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { logServerError } from "@/lib/log-error";

/**
 * Lecture des pseudos sur une photo / capture du groupe via l'API Claude
 * (vision). Optionnel : sans ANTHROPIC_API_KEY, la fonction photo est
 * simplement indisponible et l'admin peut toujours coller la liste des
 * pseudos à la main (même rapprochement derrière, voir group-photo-sync.ts).
 *
 * La photo n'est jamais stockée par le site : elle est envoyée telle quelle
 * à l'API puis oubliée.
 */

const MODEL = "claude-opus-5-5";

export const GROUP_PHOTO_ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"] as const;
type AcceptedImageType = (typeof GROUP_PHOTO_ACCEPTED_TYPES)[number];

/** Limite de l'API pour une image (le client compresse bien en dessous). */
export const GROUP_PHOTO_MAX_BYTES = 5 * 1024 * 1024;

const PlayerListSchema = z.object({
  /** false si l'image ne montre aucune liste de joueurs lisible. */
  is_player_list: z.boolean(),
  players: z.array(z.string()),
});

const SYSTEM_PROMPT = `You read photos and screenshots of a gaming group and list the players in it.

The image usually shows a party or lobby screen from Call of Duty (Warzone, Black Ops) or Rocket League, or a Discord voice channel, an Xbox/PlayStation party, or a messaging group. It is often a phone photo of a TV, so expect glare, angle and blur.

Return every player name you can see, one entry per player:
- Copy each name exactly as displayed: same capitalisation, digits, underscores and symbols. Keep an Activision suffix such as "#1234567" if it is visible.
- Leave out clan tags in brackets, levels, ranks, prestige icons, platform icons, statuses and interface labels (for example "Groupe", "Party", "Inviter", "Prêt", "Ready", "Leader", "En ligne", "Muet").
- If part of a name is hard to read, give your best reading rather than skipping the player. Never invent a player who is not shown.
- List each player once, top to bottom.

If the image does not show a list of players, set is_player_list to false and return an empty list.`;

export function isGroupPhotoReadingConfigured(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY?.trim());
}

export function isAcceptedGroupPhotoType(type: string): type is AcceptedImageType {
  return (GROUP_PHOTO_ACCEPTED_TYPES as readonly string[]).includes(type);
}

export type GroupPhotoReadResult =
  | { ok: true; names: string[] }
  | { ok: false; reason: "not_configured" | "not_a_list" | "unreadable" | "api_error" };

let cachedClient: Anthropic | null = null;

function getClient(): Anthropic {
  // L'admin attend la réponse à l'écran : on préfère échouer vite (et lui
  // laisser la saisie manuelle) plutôt que de le faire patienter 10 min.
  cachedClient ??= new Anthropic({ timeout: 60_000, maxRetries: 1 });
  return cachedClient;
}

export async function readPlayerNamesFromPhoto(
  image: { data: Buffer; mediaType: AcceptedImageType },
): Promise<GroupPhotoReadResult> {
  if (!isGroupPhotoReadingConfigured()) return { ok: false, reason: "not_configured" };

  try {
    const response = await getClient().beta.messages.parse({
      model: MODEL,
      max_tokens: 8000,
      // Extraction simple : effort bas pour répondre vite et à moindre coût.
      output_config: { effort: "low", format: betaZodOutputFormat(PlayerListSchema) },
      // Si le modèle décline (faux positif de sécurité), l'API relance la
      // même requête sur le modèle de secours prévu par défaut.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: SYSTEM_PROMPT,
      messages: [
        {
          role: "user",
          content: [
            {
              type: "image",
              source: { type: "base64", media_type: image.mediaType, data: image.data.toString("base64") },
            },
            { type: "text", text: "List the players shown in this group." },
          ],
        },
      ],
    });

    if (response.stop_reason === "refusal" || !response.parsed_output) {
      return { ok: false, reason: "unreadable" };
    }

    const { is_player_list: isPlayerList, players } = response.parsed_output;
    const names = players.map((name) => name.trim()).filter((name) => name.length > 0);

    if (!isPlayerList || names.length === 0) return { ok: false, reason: "not_a_list" };

    return { ok: true, names };
  } catch (error) {
    // Visible dans /admin/errors : clé invalide, quota, panne de l'API...
    const context =
      error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError
        ? "GROUP_PHOTO_VISION_AUTH_ERROR"
        : error instanceof Anthropic.RateLimitError
          ? "GROUP_PHOTO_VISION_RATE_LIMITED"
          : error instanceof Anthropic.APIError
            ? "GROUP_PHOTO_VISION_API_ERROR"
            : "GROUP_PHOTO_VISION_ERROR";
    await logServerError(context, error);
    return { ok: false, reason: "api_error" };
  }
}
