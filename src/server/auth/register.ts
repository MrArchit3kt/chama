"use server";

import { hash } from "bcryptjs";
import { z } from "zod";
import { db } from "@/lib/prisma";
import { rateLimit, getClientIp } from "@/lib/rate-limit";
import { logServerError } from "@/lib/log-error";
import { logActivity } from "@/lib/activity-log";
import { sendPushToUsers } from "@/lib/push";

const registerSchema = z
  .object({
    displayName: z.string().trim().min(2).max(40),
    email: z.string().trim().email(),
    activisionId: z.string().trim().max(64).optional().or(z.literal("")),
    invitedByName: z.string().trim().max(60).optional().or(z.literal("")),
    password: z.string().min(8),
    confirmPassword: z.string().min(8),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Les mots de passe ne correspondent pas",
    path: ["confirmPassword"],
  });

/**
 * Résultat renvoyé au formulaire d'inscription de l'accueil (useActionState).
 * "created" : le client connecte aussitôt le joueur puis l'envoie sur
 * /bienvenue (acceptation du règlement) — ou sur /approval-pending si les
 * inscriptions doivent être validées par un admin (réglage du site).
 */
export type RegisterState =
  | { status: "idle" }
  | { status: "error"; message: string }
  | { status: "created"; needsApproval: boolean };

function normalizeBaseUsername(displayName: string) {
  // -> "Pénélope CHAMA" => "penelope_chama"
  const base = displayName
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "") // accents
    .replace(/[^a-z0-9]+/g, "_") // non alphanum => _
    .replace(/^_+|_+$/g, "") // trim _
    .slice(0, 20);

  return base.length >= 3 ? base : `player_${base || "chama"}`;
}

async function makeUniqueUsername(base: string) {
  // On tente base, puis base_1234, base_5678...
  let candidate = base;
  for (let i = 0; i < 12; i += 1) {
    const exists = await db.user.findUnique({
      where: { username: candidate },
      select: { id: true },
    });
    if (!exists) return candidate;

    const suffix = Math.floor(1000 + Math.random() * 9000);
    candidate = `${base}_${suffix}`.slice(0, 24);
  }
  // dernier recours
  return `${base}_${Date.now().toString().slice(-4)}`.slice(0, 24);
}

export async function registerUser(
  _previous: RegisterState,
  formData: FormData,
): Promise<RegisterState> {
  const ip = await getClientIp();
  if (!rateLimit(`register:${ip}`, 5, 60 * 60 * 1000)) {
    return { status: "error", message: "Trop de tentatives d’inscription. Réessaie dans un moment." };
  }

  const config = await db.siteConfig.findUnique({
    where: { id: "main" },
    select: { registrationsEnabled: true, requireRegistrationApproval: true },
  });
  if (config && !config.registrationsEnabled) {
    return { status: "error", message: "Les inscriptions sont fermées pour le moment." };
  }
  const needsApproval = config?.requireRegistrationApproval ?? false;

  const parsed = registerSchema.safeParse({
    displayName: String(formData.get("displayName") ?? ""),
    email: String(formData.get("email") ?? ""),
    activisionId: String(formData.get("activisionId") ?? ""),
    invitedByName: String(formData.get("invitedByName") ?? ""),
    password: String(formData.get("password") ?? ""),
    confirmPassword: String(formData.get("confirmPassword") ?? ""),
  });

  if (!parsed.success) {
    const mismatch = parsed.error.issues.some((issue) => issue.path[0] === "confirmPassword");
    return {
      status: "error",
      message: mismatch
        ? "Les deux mots de passe ne correspondent pas."
        : "Formulaire incomplet : pseudo (2 caractères min.), email valide et mot de passe de 8 caractères min.",
    };
  }

  const data = parsed.data;
  const normalizedEmail = data.email.toLowerCase().trim();

  try {
    const existingEmail = await db.user.findUnique({
      where: { email: normalizedEmail },
      select: { id: true },
    });
    if (existingEmail) {
      return { status: "error", message: "Un compte existe déjà avec cet email. Connecte-toi plutôt." };
    }

    const baseUsername = normalizeBaseUsername(data.displayName);
    const username = await makeUniqueUsername(baseUsername);

    // ✅ DB exige warzoneUsername => on fallback proprement
    const activisionId = data.activisionId?.trim() || null;
    const warzoneUsername = activisionId ? activisionId : data.displayName.trim();
    const invitedByName = data.invitedByName?.trim() || null;

    const passwordHash = await hash(data.password, 12);
    const now = new Date();

    const newUser = await db.user.create({
      data: {
        email: normalizedEmail,
        passwordHash,
        displayName: data.displayName.trim(),
        username, // ✅ généré
        warzoneUsername, // ✅ fallback
        activisionId, // ✅ optionnel
        invitedByName, // ✅ optionnel
        role: "PLAYER",
        // Sans validation admin : compte actif tout de suite (le règlement
        // reste à accepter sur /bienvenue avant d'accéder au site).
        status: needsApproval ? "INACTIVE" : "ACTIVE",
        registrationStatus: needsApproval ? "PENDING" : "APPROVED",
        approvedAt: needsApproval ? null : now,
        // Pas de pop-up "compte validé" quand il n'y a rien eu à valider.
        approvalWelcomeSeenAt: needsApproval ? null : now,
        acceptedRulesAt: null,
      },
    });

    const admins = await db.user.findMany({
      where: { role: { in: ["ADMIN", "SUPER_ADMIN"] }, status: "ACTIVE" },
      select: { id: true },
    });

    if (admins.length > 0) {
      const who = `${newUser.displayName} (@${newUser.username})`;
      const invited = invitedByName ? ` Invité par : ${invitedByName}.` : "";
      const title = needsApproval ? "Nouvelle inscription à valider" : "Nouveau joueur inscrit";
      const message = needsApproval
        ? `${who} attend une validation d’inscription.${invited}`
        : `${who} vient de rejoindre le site.${invited}`;

      await db.notification.createMany({
        data: admins.map((admin) => ({
          userId: admin.id,
          type: "INFO",
          channel: "IN_APP",
          status: "PENDING",
          title,
          message,
          url: needsApproval ? "/admin/registrations" : "/admin/players",
        })),
      });

      // Push seulement quand une action admin est attendue.
      if (needsApproval) {
        await sendPushToUsers(
          admins.map((admin) => admin.id),
          { title, body: message, url: "/admin/registrations" },
        );
      }
    }

    await logActivity({
      action: "REGISTRATION_CREATED",
      actorId: newUser.id,
      actorLabel: `${newUser.displayName} (@${newUser.username})`,
      metadata: invitedByName ? { invitedByName } : undefined,
    });
  } catch (error) {
    await logServerError("REGISTER_ERROR", error);
    return { status: "error", message: "Erreur serveur pendant la création du compte. Réessaie." };
  }

  return { status: "created", needsApproval };
}
