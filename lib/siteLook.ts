import "server-only";
import { contrastRatio, mixColor, normalizeStyle, type DeckStyle, type FontId, type Frame, type Motif } from "@/lib/presentationContent";
import { fetchPublic } from "@/lib/slideImages";

/** Lightness and saturation (0 to 1) and hue (degrees) of a hex color. */
function hsl(color: string) {
  const [r, g, b] = [0, 2, 4].map((at) => parseInt(color.slice(at, at + 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  const h = d === 0 ? 0 : ((max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60 + 360) % 360;
  return { h, s, l };
}

/** Every color written in some CSS, as 6-digit hex. */
function colorsIn(css: string) {
  const found: string[] = [];
  for (const match of css.matchAll(/#([0-9a-f]{3}|[0-9a-f]{6})(?:[0-9a-f]{2})?\b/gi)) {
    const value = match[1].length === 3 ? match[1].split("").map((c) => c + c).join("") : match[1];
    found.push(value.toUpperCase());
  }
  for (const match of css.matchAll(/rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})(?:[\s,/]+([\d.]+%?))?\s*\)/gi)) {
    const alpha = match[4] ? parseFloat(match[4]) / (match[4].endsWith("%") ? 100 : 1) : 1;
    if (alpha < 0.6) continue;
    found.push([match[1], match[2], match[3]].map((n) => Math.min(255, Number(n)).toString(16).padStart(2, "0")).join("").toUpperCase());
  }
  return found;
}

/** The nearest font a deck can use (ones PowerPoint has everywhere) for a website's font name. */
export function nearestFont(family: string): FontId {
  const name = family.toLowerCase();
  if (/mono|code|consolas|courier|menlo|jetbrains|fira code|source code|ibm plex mono/.test(name)) return /courier/.test(name) ? "courier" : "consolas";
  if (/impact|oswald|bebas|anton|league gothic|condensed|archivo black|barlow condensed|druk|knockout/.test(name)) return "impact";
  if (/garamond|baskerville|palatino|caslon|minion|cormorant|didot|bodoni/.test(name)) return "palatino";
  if (/(?<!sans[- ])serif|georgia|times|playfair|merriweather|lora|libre baskerville|crimson|tiempos|newsreader|fraunces|dm serif|noto serif|pt serif/.test(name)) return "georgia";
  if (/verdana|tahoma|geneva/.test(name)) return "verdana";
  if (/trebuchet|nunito|quicksand|poppins|montserrat|raleway|rubik|comfortaa|varela|josefin|outfit|lexend|manrope|plus jakarta|sora|space grotesk|urbanist/.test(name)) return "trebuchet";
  return "arial";
}

/** The first font named in each font-family rule, the heading ones (h1, h2) apart. */
function fontsIn(css: string) {
  const first = (value: string) => value.split(",")[0].replace(/["']/g, "").trim();
  const heading = [...css.matchAll(/(?:^|[},\s])h[12][^{]*\{[^}]*font-family\s*:\s*([^;}]+)/gi)].map((match) => first(match[1]));
  const all = [...css.matchAll(/font-family\s*:\s*([^;}]+)/gi)].map((match) => first(match[1])).filter((name) => !/^(inherit|initial|var\(|system-ui|-apple-system|ui-sans-serif)/i.test(name));
  return { heading: heading.find((name) => !/^var\(/.test(name)), body: all[0] };
}

/**
 * A deck look taken from a website: its brand colors (theme color, the CSS variables named as
 * such, its most used vivid colors), whether it is light or dark, and the nearest fonts. Null when
 * the site can't be read or shows no colors.
 */
export async function websiteLook(address: string, timeoutMs = 15_000): Promise<DeckStyle | null> {
  const deadline = Date.now() + timeoutMs;
  const page = await fetchPublic(/^https?:\/\//i.test(address) ? address : `https://${address}`, "text/html", Math.min(10_000, timeoutMs));
  if (!page || !/text\/html/i.test(page.response.headers.get("content-type") ?? "")) return null;
  const html = (await page.response.text()).slice(0, 1_500_000);
  const inline = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map((match) => match[1]).join("\n") + [...html.matchAll(/style="([^"]*)"/gi)].map((match) => match[1]).join(";");
  const sheets = [...html.matchAll(/<link[^>]+rel=["']?stylesheet["']?[^>]*>/gi)].map((match) => match[0].match(/href=["']([^"']+)["']/i)?.[1]).filter((href): href is string => Boolean(href)).slice(0, 4);
  const css = (await Promise.all(sheets.map(async (href) => {
    const sheet = await fetchPublic(new URL(href, page.url), "text/css,*/*", Math.max(1_000, Math.min(6_000, deadline - Date.now()))).catch(() => null);
    return sheet ? (await sheet.response.text()).slice(0, 800_000) : "";
  }))).join("\n");
  const allCss = `${inline}\n${css}`;

  // Colors weighed by how they are used: brand variables and the theme color count most.
  const score = new Map<string, number>();
  const add = (color: string, weight: number) => score.set(color, (score.get(color) ?? 0) + weight);
  for (const color of colorsIn(allCss)) add(color, 1);
  for (const match of allCss.matchAll(/--[\w-]*(primary|brand|accent|main|highlight|secondary)[\w-]*\s*:\s*([^;}]+)/gi)) for (const color of colorsIn(match[2])) add(color, match[1].toLowerCase() === "secondary" ? 12 : 25);
  for (const match of allCss.matchAll(/(?:button|\.btn|\bcta\b|a)\b[^{]{0,60}\{[^}]*background(?:-color)?\s*:\s*([^;}]+)/gi)) for (const color of colorsIn(match[1])) add(color, 6);
  const theme = html.match(/<meta[^>]+name=["']theme-color["'][^>]*content=["']([^"']+)["']/i)?.[1] ?? html.match(/<meta[^>]+content=["']([^"']+)["'][^>]*name=["']theme-color["']/i)?.[1];
  for (const color of colorsIn(theme ?? "")) add(color, 30);
  if (!score.size) return null;

  const ranked = [...score.entries()].sort((a, b) => b[1] - a[1]).map(([color]) => color);
  const vivid = ranked.filter((color) => { const { s, l } = hsl(color); return s > 0.35 && l > 0.2 && l < 0.75; });
  const accent = vivid[0] ?? ranked.find((color) => { const { l } = hsl(color); return l > 0.15 && l < 0.6; });
  if (!accent) return null;
  const accent2 = vivid.find((color) => Math.min(Math.abs(hsl(color).h - hsl(accent).h), 360 - Math.abs(hsl(color).h - hsl(accent).h)) > 35) ?? mixColor(accent, "FFFFFF", 0.35);

  // The page's own background: on body or html, else the most used very light or very dark color.
  const bodyBg = [...allCss.matchAll(/(?:^|[},\s])(?:html|body|:root)[^{]*\{[^}]*background(?:-color)?\s*:\s*([^;}]+)/gi)].flatMap((match) => colorsIn(match[1]))[0];
  const darkSite = bodyBg ? hsl(bodyBg).l < 0.3 : false;
  const paper = (bodyBg && !darkSite ? bodyBg : ranked.find((color) => hsl(color).l > 0.94)) ?? "FFFFFF";
  const deep = ranked.find((color) => { const { l } = hsl(color); return l < 0.2 && color !== "000000"; }) ?? mixColor(accent, "000000", 0.78);
  const dark = darkSite && bodyBg ? bodyBg : deep;

  const fonts = fontsIn(allCss);
  const font = nearestFont(fonts.body ?? "");
  const headingFont = nearestFont(fonts.heading ?? fonts.body ?? "");
  const frame: Frame = headingFont === "impact" ? "band" : ["georgia", "palatino"].includes(headingFont) ? "magazine" : font === "consolas" || headingFont === "consolas" ? "sidebar" : "classic";
  const motif: Motif = headingFont === "impact" ? "blocks" : ["georgia", "palatino"].includes(headingFont) ? "none" : headingFont === "consolas" ? "grid" : darkSite ? "dots" : "circles";
  const host = page.url.hostname.replace(/^www\./, "");
  const name = host.split(".")[0];
  return normalizeStyle({
    label: `${name.charAt(0).toUpperCase()}${name.slice(1)} look`.slice(0, 40),
    bg: darkSite ? dark : paper,
    ink: darkSite ? "F5F5F5" : contrastRatio(deep, paper) >= 7 ? deep : "141414",
    accent, accent2, dark,
    font, headingFont, frame, motif,
    canvas: darkSite ? "dark" : "light",
    corners: /border-radius\s*:\s*(0|0px)\b/i.test(allCss) && !/border-radius\s*:\s*[1-9]/i.test(allCss) ? "square" : "round",
    upper: headingFont === "impact" || /h[12][^{]*\{[^}]*text-transform\s*:\s*uppercase/i.test(allCss),
  });
}
