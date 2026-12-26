import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";

// Public routes should include auth pages to avoid redirect loops
// You can extend this list with other public paths as needed
const isPublicRoute = createRouteMatcher([
  "/",
  "/how-adaptive-guidance-works(.*)",
  // Public product page for visitors and Google OAuth verification.
  "/about(.*)",
  "/privacy(.*)",
  "/privacy-policy(.*)",
  "/terms(.*)",
  // Plans are public; the page shows account billing only when signed in.
  "/billing",
  "/pricing",
  "/support",
  "/sign-in(.*)",
  "/sign-up(.*)",
  "/api/webhooks/stripe(.*)",
  // Homepage task list generator for visitors; rate limited per visitor and per day.
  "/api/public/task-plan",
  // Public MCP server for AI apps: free tools only, no account data, rate limited.
  "/api/mcp",
  // Slide pictures kept by the app: public like Blob addresses (unguessable ids), so slides,
  // PowerPoint files and the AI looking at a deck can load them.
  "/api/slide-pictures/(.*)",
  // Vercel Cron sends no session; each cron route checks CRON_SECRET itself.
  "/api/cron(.*)",
  // Links in briefing emails; each checks a signed token.
  "/api/briefings/unsubscribe(.*)",
  "/api/gmail/reply-alerts/unsubscribe(.*)",
  "/api/beta/approve",
  "/api/briefings/:id/open(.*)",
  "/api/briefings/:id/go(.*)",
  "/api/workspace/presentation-plan(.*)",
  "/api/workspace/whiteboard-assist(.*)",
  "/api/transcribe(.*)",
  "/api/youtube/transcript(.*)",
  "/api/youtube-transcript(.*)",
]);

// Production sign-in (Clerk) only works on the custom domain. The default Vercel
// domain serves the same app but sign-in silently fails there, so send people over.
const CANONICAL_ORIGIN = "https://mate-e.com";
const NON_CANONICAL_HOSTS = new Set(["mate-e.vercel.app", "www.mate-e.com"]);

export default clerkMiddleware(async (auth, request) => {
  const host = (request.headers.get("host") || "").toLowerCase();
  if (NON_CANONICAL_HOSTS.has(host) && !request.nextUrl.pathname.startsWith("/api/")) {
    return NextResponse.redirect(new URL(`${request.nextUrl.pathname}${request.nextUrl.search}`, CANONICAL_ORIGIN), 308);
  }

  const traceId = request.headers.get("x-quickstud-trace") || globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`;

  // Propagate trace id to downstream handlers and back to the client.
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-quickstud-trace", traceId);
  const response = NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });
  response.headers.set("x-quickstud-trace", traceId);

  // Optional test bypass for CLI smoke-tests without a Clerk session.
  // Requires setting FLASHCARDS_TEST_KEY in the environment and passing header:
  //   x-flashcards-test-key: <FLASHCARDS_TEST_KEY>
  const testKey = process.env.FLASHCARDS_TEST_KEY;
  const path = request.nextUrl.pathname;
  if (
    testKey &&
    (path.startsWith("/api/flashcards") ||
      path.startsWith("/api/blob-upload-url") ||
      path.startsWith("/api/workspace/presentation-plan") ||
      path.startsWith("/api/workspace/whiteboard-assist") ||
      path.startsWith("/api/youtube-transcript") ||
      path.startsWith("/api/youtube/runpod-transcribe")) &&
    request.headers.get("x-flashcards-test-key") === testKey
  ) {
    return response;
  }

  if (!isPublicRoute(request)) {
    const { userId } = await auth();
    if (!userId) {
      const url = new URL("/", request.url);
      url.searchParams.set("next", `${request.nextUrl.pathname}${request.nextUrl.search}`);
      return NextResponse.redirect(url);
    }
  }

  return response;
});

export const config = {
  matcher: ["/((?!.+\\.[\\w]+$|_next).*)", "/", "/(api)(.*)"]
};
