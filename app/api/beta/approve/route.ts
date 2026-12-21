import { approveTester, escapeHtml } from "@/lib/betaEmails";
import { prisma } from "@/lib/db";
import { verifyLink } from "@/lib/scheduledRuns";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The "Approve this tester" button in the owner's email. The signed link is what allows it, so it works
// whichever account is signed in. GET only asks: mail scanners open links, and must not approve anyone.
async function testerFrom(request: Request) {
  const url = new URL(request.url);
  const id = url.searchParams.get("id") || "";
  if (!id || !verifyLink("beta-approve", id, url.searchParams.get("t"))) return null;
  return prisma.betaTester.findUnique({ where: { id }, select: { email: true, approvedAt: true } });
}

function page(title: string, body: string, status = 200) {
  return new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title} | Mate-E</title></head><body style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;max-width:480px;margin:60px auto;padding:0 16px;color:#0f172a;line-height:1.6;overflow-wrap:anywhere"><h1 style="font-size:22px">${title}</h1>${body}<p><a href="/admin/beta" style="color:#0f766e">See all beta testers</a></p></body></html>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } }
  );
}

const invalid = () => page("Link not valid", "<p>This link isn't valid, or the request was removed.</p>", 400);
const already = (email: string) => page("Already approved", `<p>${escapeHtml(email)} is already a beta tester.</p>`);

export async function GET(request: Request) {
  const tester = await testerFrom(request);
  if (!tester) return invalid();
  if (tester.approvedAt) return already(tester.email);
  return page("Approve this beta tester?", `<p><strong>${escapeHtml(tester.email)}</strong> will be able to start 30 days of Premium without a card.</p><form method="post"><button type="submit" style="background:#0d9488;color:#fff;border:0;border-radius:999px;padding:12px 24px;font-size:16px;cursor:pointer">Approve</button></form>`);
}

export async function POST(request: Request) {
  const tester = await testerFrom(request);
  if (!tester) return invalid();
  if (tester.approvedAt) return already(tester.email);
  const { emailed } = await approveTester(tester.email);
  return page("Approved", `<p>${escapeHtml(tester.email)} can now start their 30 days. ${emailed ? "They've been emailed a link." : "The email to them didn't send, so please let them know: they can start from the Billing page."}</p>`);
}
