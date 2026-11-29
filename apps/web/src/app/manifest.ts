import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "KryptWarden",
    short_name: "KryptWarden",
    description: "Policy-enforced Soroban smart wallets and owner approvals for AI agents on Stellar.",
    start_url: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#1c1c1c",
    icons: [
      { src: "/brand/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/brand/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/brand/kryptwarden-icon.svg", sizes: "any", type: "image/svg+xml" },
    ],
  };
}
