import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "CHAMA Squad Manager",
    short_name: "CHAMA",
    description:
      "Communauté CHAMA : mix automatique, équipes du jour et fil d’actualité.",
    start_url: "/",
    display: "standalone",
    background_color: "#070604",
    theme_color: "#070604",
    lang: "fr",
    icons: [
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
