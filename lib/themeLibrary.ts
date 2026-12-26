/**
 * The theme gallery: the ready-made looks (THEMES) plus a library of named palettes, each in a
 * light and a dark version, arranged the way its family suits (fonts, frame, pattern, corners).
 * Safe on client and server. Picking one stores it on the deck as its own style, so the library
 * can grow without changing saved decks.
 */
import { normalizeStyle, THEMES, mixColor, type Canvas, type DeckStyle, type FontId, type Frame, type Motif } from "@/lib/presentationContent";

export const THEME_FAMILIES = ["Business", "Tech", "Bold", "Elegant", "Nature", "Playful", "Warm", "Minimal", "Retro"] as const;
export type ThemeFamily = (typeof THEME_FAMILIES)[number];

/** How each family is arranged: font pairs, frames and patterns it rotates through. */
const RECIPES: Record<ThemeFamily, { fonts: Array<[FontId, FontId]>; frames: Frame[]; motifs: Motif[]; corners: "round" | "square"; upper: boolean | "dark" }> = {
  Business: { fonts: [["arial", "arial"], ["arial", "georgia"], ["verdana", "verdana"]], frames: ["band", "sidebar", "classic"], motifs: ["stripes", "band", "none", "brackets"], corners: "square", upper: false },
  Tech: { fonts: [["verdana", "consolas"], ["arial", "arial"], ["consolas", "consolas"]], frames: ["sidebar", "band", "classic"], motifs: ["grid", "brackets", "dots", "halftone"], corners: "square", upper: "dark" },
  Bold: { fonts: [["arial", "impact"], ["verdana", "impact"], ["trebuchet", "impact"]], frames: ["split", "band", "classic"], motifs: ["blocks", "halftone", "stripes", "equalizer"], corners: "square", upper: true },
  Elegant: { fonts: [["georgia", "palatino"], ["palatino", "palatino"], ["georgia", "georgia"]], frames: ["magazine", "centered", "classic"], motifs: ["none", "stripes", "rings", "arcs"], corners: "square", upper: "dark" },
  Nature: { fonts: [["trebuchet", "palatino"], ["trebuchet", "trebuchet"], ["verdana", "georgia"]], frames: ["centered", "split", "magazine"], motifs: ["waves", "rings", "dots", "arcs"], corners: "round", upper: false },
  Playful: { fonts: [["trebuchet", "trebuchet"], ["verdana", "trebuchet"], ["trebuchet", "impact"]], frames: ["split", "band", "centered"], motifs: ["dots", "blocks", "circles", "waves"], corners: "round", upper: false },
  Warm: { fonts: [["trebuchet", "georgia"], ["georgia", "georgia"], ["trebuchet", "palatino"]], frames: ["split", "magazine", "centered"], motifs: ["arcs", "waves", "circles", "rings"], corners: "round", upper: false },
  Minimal: { fonts: [["arial", "arial"], ["verdana", "arial"], ["arial", "georgia"]], frames: ["classic", "magazine", "centered"], motifs: ["none", "brackets", "band", "dots"], corners: "square", upper: false },
  Retro: { fonts: [["georgia", "courier"], ["courier", "courier"], ["trebuchet", "impact"]], frames: ["classic", "magazine", "split"], motifs: ["stripes", "halftone", "rings", "arcs"], corners: "square", upper: true },
};

/** [name, family, accent, second accent, dark, light background] */
const PALETTES: Array<[string, ThemeFamily, string, string, string, string]> = [
  ["Boardroom", "Business", "1F4E79", "C9A227", "0B1F33", "F7F9FC"],
  ["Consultant", "Business", "00507A", "7FB800", "0A2233", "F5F8FA"],
  ["Ledger", "Business", "14532D", "B08D57", "0C2A18", "F8F7F2"],
  ["Harbor", "Business", "1D4ED8", "F59E0B", "0B1B3F", "F8FAFF"],
  ["Capital", "Business", "7F1D1D", "1F2937", "1F1010", "FAF7F5"],
  ["Summit", "Business", "0F766E", "F97316", "0B2A2A", "F6FAF9"],
  ["Keynote", "Business", "2563EB", "111827", "0B1220", "FFFFFF"],
  ["Quantum", "Tech", "7C3AED", "22D3EE", "0C0A1F", "F7F5FF"],
  ["Circuit", "Tech", "10B981", "3B82F6", "06140F", "F3FBF7"],
  ["Terminal", "Tech", "16A34A", "A3E635", "050A05", "F4FAF4"],
  ["Nebula", "Tech", "8B5CF6", "EC4899", "120A24", "FAF7FF"],
  ["Silicon", "Tech", "0EA5E9", "6366F1", "07131F", "F3F9FD"],
  ["Hologram", "Tech", "06B6D4", "D946EF", "05080F", "F2FCFE"],
  ["Datacenter", "Tech", "3B82F6", "F43F5E", "0A0F1C", "F5F8FF"],
  ["Synthwave", "Tech", "FF2E97", "00E5FF", "140028", "FFF4FA"],
  ["Poster", "Bold", "E11D48", "FACC15", "111111", "FFFFFF"],
  ["Volt", "Bold", "84CC16", "111111", "0A0A0A", "FCFFF0"],
  ["Megaphone", "Bold", "F97316", "1E3A8A", "0F172A", "FFFBF5"],
  ["Pop Art", "Bold", "EF4444", "2563EB", "111111", "FFFDF2"],
  ["Riot", "Bold", "DB2777", "7C3AED", "1A0B1E", "FFF7FB"],
  ["Stadium", "Bold", "16A34A", "FACC15", "052E16", "F6FFF8"],
  ["Headline", "Bold", "DC2626", "0A0A0A", "0A0A0A", "F7F7F5"],
  ["Gallery", "Elegant", "111111", "B89B5E", "111111", "FBFAF7"],
  ["Champagne", "Elegant", "A67C52", "2F2A26", "2A2420", "FBF8F3"],
  ["Marble", "Elegant", "4B5563", "A38B5A", "1F2329", "FAFAF9"],
  ["Bordeaux", "Elegant", "7A1F35", "C9A96E", "2A0E16", "FBF7F6"],
  ["Sapphire", "Elegant", "1E3A8A", "D4AF37", "0B1533", "F8F9FC"],
  ["Atelier", "Elegant", "9F1239", "1C1917", "1C1917", "FAF8F6"],
  ["Ivory", "Elegant", "57534E", "B45309", "292524", "FFFDF8"],
  ["Fern", "Nature", "3F7D3A", "D4A373", "1E3A1C", "F6F9F3"],
  ["Glacier", "Nature", "2B7A9B", "8FBFD9", "0E2F3D", "F3F9FB"],
  ["Desert", "Nature", "C2410C", "A16207", "3B1D0E", "FDF8F1"],
  ["Meadow", "Nature", "65A30D", "EAB308", "1A2E05", "F9FCF3"],
  ["Canyon", "Nature", "B45309", "7C2D12", "2C1408", "FCF6EF"],
  ["Moss", "Nature", "4D7C0F", "78716C", "1F2A12", "F7F8F2"],
  ["Tide", "Nature", "0E7490", "F59E0B", "082F3A", "F2FAFB"],
  ["Blossom", "Nature", "DB2777", "65A30D", "3B0B22", "FFF7FA"],
  ["Bubblegum", "Playful", "EC4899", "8B5CF6", "3B0A2A", "FFF5FB"],
  ["Lemonade", "Playful", "CA8A04", "EC4899", "3A2A00", "FFFDF0"],
  ["Crayon", "Playful", "2563EB", "F97316", "1E1B4B", "FFFFFF"],
  ["Sprinkles", "Playful", "F43F5E", "14B8A6", "2D1320", "FFF8F9"],
  ["Arcade", "Playful", "7C3AED", "FACC15", "1B0B3A", "FBF8FF"],
  ["Playground", "Playful", "16A34A", "F97316", "0F2E1A", "F7FFF9"],
  ["Saffron", "Warm", "D97706", "B91C1C", "3A1F05", "FFFAF0"],
  ["Cinnamon", "Warm", "9A3412", "D97706", "2B140A", "FCF6F0"],
  ["Harvest", "Warm", "B45309", "65A30D", "2E1B07", "FDF9F0"],
  ["Paprika", "Warm", "C2410C", "0F766E", "2A120A", "FFF8F3"],
  ["Honey", "Warm", "CA8A04", "78350F", "2D1F04", "FFFCF0"],
  ["Clay", "Warm", "A8553A", "5B7553", "2E1A14", "FAF4EF"],
  ["Paper", "Minimal", "111111", "9CA3AF", "111111", "FFFFFF"],
  ["Swiss", "Minimal", "E11D48", "111111", "111111", "FFFFFF"],
  ["Nordic", "Minimal", "334155", "94A3B8", "1E293B", "F8FAFC"],
  ["Linen", "Minimal", "6B7280", "A8A29E", "292524", "FAF9F6"],
  ["Ink", "Minimal", "1E3A8A", "64748B", "0F172A", "FFFFFF"],
  ["Studio", "Minimal", "0F172A", "F97316", "0F172A", "F9FAFB"],
  ["Diner", "Retro", "DC2626", "0891B2", "1F1A17", "FFF8EE"],
  ["Seventies", "Retro", "C2410C", "CA8A04", "3B2412", "FBF1E1"],
  ["Typewriter", "Retro", "1F2937", "B91C1C", "1F2937", "F5F0E6"],
  ["Polaroid", "Retro", "E76F51", "2A9D8F", "264653", "FAF3E8"],
  ["Jukebox", "Retro", "B91C1C", "F59E0B", "1C0A0A", "FFF7ED"],
  ["Atomic", "Retro", "0D9488", "F97316", "134E4A", "FDF6EC"],
];

export type GalleryLook = { id: string; family: ThemeFamily | "Classic"; dark: boolean; style: DeckStyle };

function libraryLook([name, family, accent, accent2, dark, paper]: (typeof PALETTES)[number], at: number, night: boolean): GalleryLook {
  const recipe = RECIPES[family];
  const [font, headingFont] = recipe.fonts[at % recipe.fonts.length];
  const frame = recipe.frames[(at + (night ? 1 : 0)) % recipe.frames.length];
  const motif = recipe.motifs[(at * 3 + (night ? 2 : 0)) % recipe.motifs.length];
  const canvas: Canvas = night ? "dark" : family === "Nature" || family === "Playful" ? "alternate" : "light";
  const style = normalizeStyle({
    label: night ? `${name} Night` : name,
    bg: night ? mixColor(dark, "000000", 0.25) : paper,
    ink: night ? "F5F5F5" : mixColor(dark, "000000", 0.35),
    accent, accent2, dark: night ? mixColor(dark, "000000", 0.45) : dark,
    font, headingFont, frame, motif, canvas, corners: recipe.corners,
    upper: headingFont === "impact" || recipe.upper === true || (recipe.upper === "dark" && night),
  })!;
  return { id: `${name.toLowerCase().replace(/\W+/g, "-")}${night ? "-night" : ""}`, family, dark: night, style };
}

/** Every look in the gallery: the classics first, then the library, light and dark of each palette. */
export const GALLERY: GalleryLook[] = [
  ...Object.entries(THEMES).map(([id, style]) => ({ id, family: "Classic" as const, dark: (style.canvas === "dark") || parseInt(style.bg.slice(0, 2), 16) < 60, style })),
  ...PALETTES.flatMap((palette, at) => [libraryLook(palette, at, false), libraryLook(palette, at, true)]),
];

/** Looks matching a search ("green", "tech", "dark", a name) within a family ("All" for every one). */
export function searchGallery(query: string, family: ThemeFamily | "Classic" | "Dark" | "All" = "All") {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const hues: Record<string, [number, number]> = { red: [345, 15], orange: [15, 40], yellow: [40, 65], gold: [35, 55], green: [70, 165], teal: [165, 195], blue: [195, 250], navy: [210, 240], purple: [250, 290], violet: [250, 290], pink: [290, 345] };
  const hue = (color: string) => {
    const [r, g, b] = [0, 2, 4].map((at) => parseInt(color.slice(at, at + 2), 16) / 255);
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    if (max === min) return -1;
    const d = max - min;
    const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return (h * 60 + 360) % 360;
  };
  const inHue = (color: string, [from, to]: [number, number]) => { const h = hue(color); return h >= 0 && (from > to ? h >= from || h < to : h >= from && h < to); };
  return GALLERY.filter((look) => {
    if (family === "Dark" ? !look.dark : family !== "All" && look.family !== family) return false;
    return words.every((word) => {
      if (`${look.style.label} ${look.family} ${look.dark ? "dark night" : "light"} ${look.style.motif} ${look.style.frame}`.toLowerCase().includes(word)) return true;
      const range = hues[word];
      return range ? inHue(look.style.accent, range) || inHue(look.style.accent2, range) : false;
    });
  });
}
