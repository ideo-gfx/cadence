import type { MetadataRoute } from "next";

// Makes Cadence installable as a real app: it opens full screen with no browser bar.
// Android builds its own splash from this name, background colour and the icon.
const isBeta = process.env.VERCEL_ENV === "preview";
const name = isBeta ? "Cadence Beta" : "Cadence";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name,
    short_name: name,
    description: "The rhythm of work. Daily updates, timesheets, leave and approvals in one calm workspace.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    // The icons are charcoal, so the splash and status bar match them.
    background_color: "#17151b",
    theme_color: "#121214",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
