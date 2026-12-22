import { initials } from "@/components/feed/feed-utils";

/** Pastille avec les initiales (pas de photo de profil sur le site). */
export function Avatar({ name, size = 40 }: { name: string; size?: number }) {
  return (
    <span
      className="avatar shrink-0"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.38) }}
      aria-hidden="true"
    >
      {initials(name)}
    </span>
  );
}
