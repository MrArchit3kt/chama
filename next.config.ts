import { NextConfig } from "next";

// En développement seulement, React a besoin d'eval() pour ses outils de
// débogage (sinon erreur "eval() is not supported" dans la console). La
// production garde une CSP sans 'unsafe-eval'.
const isDev = process.env.NODE_ENV === "development";

// 'wasm-unsafe-eval' : autorise seulement WebAssembly (pas eval() en JS),
// pour la lecture gratuite de la photo du groupe (Tesseract, /ocr/...).
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  // blob: = aperçus locaux des photos/vidéos choisies avant de publier sur le fil.
  "img-src 'self' data: blob: https:",
  "media-src 'self' blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  reactCompiler: true,
  poweredByHeader: false,
  experimental: {
    serverActions: {
      bodySizeLimit: "25mb",
    },
    // Vidéos du fil (POST /api/feed/posts, 80 Mo max) : si un proxy
    // (middleware) est actif, Next coupe sinon le corps à 10 Mo.
    proxyClientMaxBodySize: "100mb",
  },
  // La page Événements a été retirée (les annonces passent par le fil) :
  // anciens liens, favoris et notifications renvoient vers l'accueil.
  async redirects() {
    return [
      { source: "/events", destination: "/", permanent: false },
      { source: "/admin/events", destination: "/admin", permanent: false },
    ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders,
      },
    ];
  },
};

export default nextConfig;
