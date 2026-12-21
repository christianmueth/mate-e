import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Mate-E",
    short_name: "Mate-E",
    description: "AI that does your work: write emails, create documents, research topics, build presentations, and plan your projects.",
    id: "/app",
    start_url: "/do",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#f8fafc",
    theme_color: "#0f766e",
    icons: [
      {
        src: "/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
    categories: ["productivity", "education", "utilities"],
    shortcuts: [
      {
        name: "Workspace",
        short_name: "Workspace",
        url: "/do",
      },
      {
        name: "Whiteboard",
        short_name: "Whiteboard",
        url: "/do?mode=whiteboard",
      },
    ],
  };
}