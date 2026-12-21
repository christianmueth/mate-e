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

/** A saved briefing's page: /briefings/<slug>, or its id when the slug isn't known (that redirects). */
export function captureHref(id: string, slug?: string | null) {
  return `/briefings/${encodeURIComponent(slug || id)}`;
}

/** A capture presentation's page: /presentations/<slug>, or its id. */
export function presentationHref(id: string, slug?: string | null) {
  return `/presentations/${encodeURIComponent(slug || id)}`;
}

export function deckHref(id: string) {
  return `/deck/${encodeURIComponent(id)}`;
}

// Signed-in app sections (everything that sits behind the workspace chrome).
const APP_PREFIXES = ["/do", "/plan", "/capture", "/briefings", "/presentations", "/billing", "/deck", "/reasoning"];

export function isAppPath(pathname: string | null | undefined) {
  const path = String(pathname || "");
  return APP_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
}

export function isCapturePath(pathname: string | null | undefined) {
  const path = String(pathname || "");
  return ["/capture", "/briefings", "/presentations"].some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
}
