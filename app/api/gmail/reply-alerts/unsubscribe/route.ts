import { prisma } from "@/lib/db";
import { verifyLink } from "@/lib/scheduledRuns";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function turnOff(request: Request) {
  const url = new URL(request.url);
  const userId = url.searchParams.get("u") || "";
  if (!userId || !verifyLink("reply-alerts-off", userId, url.searchParams.get("t"))) return false;
  await prisma.gmailConnection.updateMany({ where: { userId }, data: { notifyReplies: false } });
  return true;
}

function page(title: string, message: string, status = 200) {
  return new Response(
    `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title></head><body style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;max-width:480px;margin:60px auto;padding:0 16px;color:#0f172a"><h1 style="font-size:20px">${title}</h1><p style="line-height:1.6">${message}</p><p><a href="/do" style="color:#0e7490">Open Mate-E</a></p></body></html>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8" } }
  );
}

// GET (link in an old alert email) and POST (one-click List-Unsubscribe). Reply alert emails are no longer sent;
// old links keep working.
// Replies still show in Mate-E, and alerts can be turned back on from the Waiting on list.
export async function GET(request: Request) {
  if (!(await turnOff(request))) return page("Link not valid", "This link is invalid. Mate-E no longer emails about replies; they show on your Do page.", 400);
  return page("No more reply emails", "Mate-E no longer emails you when someone replies. Replies show on your Do page and in the top bar.");
}

export async function POST(request: Request) {
  return new Response(null, { status: (await turnOff(request)) ? 200 : 400 });
}
