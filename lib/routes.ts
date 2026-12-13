// Single source of truth for the app's page URLs.
export const ROUTES = {
  do: "/do",
  plan: "/plan",
  presentations: "/plan/presentations",
  capture: "/capture",
  latestCapture: "/capture/latest",
  billing: "/billing",
  account: "/account",
  reasoning: "/reasoning",
} as const;

export function captureHref(id: string) {
  return `/capture/${encodeURIComponent(id)}`;
}

export function deckHref(id: string) {
  return `/deck/${encodeURIComponent(id)}`;
}

// Signed-in app sections (everything that sits behind the workspace chrome).
const APP_PREFIXES = ["/do", "/plan", "/capture", "/billing", "/deck", "/reasoning"];

export function isAppPath(pathname: string | null | undefined) {
  const path = String(pathname || "");
  return APP_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
}

export function isCapturePath(pathname: string | null | undefined) {
  const path = String(pathname || "");
  return path === "/capture" || path.startsWith("/capture/");
}
