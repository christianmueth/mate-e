import { isOwnerEmail, betaOpen } from "@/lib/beta";
import { prisma } from "@/lib/db";
import { sendEmail, type EmailResult } from "@/lib/email";
import { signLink } from "@/lib/scheduledRuns";
import { SITE_URL } from "@/lib/site";

const APPROVE = "beta-approve";
const PAGE = 500;
const MAX_PAGES = 10;
let owner: string | null = null;

export function escapeHtml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/** The owner's address, read from their own Mate-E account because this repository is public. */
export async function ownerEmail(): Promise<string | null> {
  if (owner) return owner;
  const { clerkClient } = await import("@clerk/nextjs/server");
  const { users } = await clerkClient();
  for (let page = 0; page < MAX_PAGES; page++) {
    const { data } = await users.getUserList({ limit: PAGE, offset: page * PAGE, orderBy: "+created_at" });
    for (const user of data) {
      const match = user.emailAddresses.find((address) => address.verification?.status === "verified" && isOwnerEmail(address.emailAddress));
      if (match) return (owner = match.emailAddress);
    }
    if (data.length < PAGE) break;
  }
  return null;
}

/** Tells the owner someone asked to join. The button opens a page that asks before approving. */
export async function emailOwnerAboutRequest(tester: { id: string; email: string }): Promise<EmailResult> {
  try {
    const to = await ownerEmail();
    if (!to) return { ok: false, reason: "The owner's account wasn't found." };
    const token = signLink(APPROVE, tester.id);
    const link = token ? `${SITE_URL}/api/beta/approve?id=${encodeURIComponent(tester.id)}&t=${token}` : `${SITE_URL}/admin/beta`;
    const email = escapeHtml(tester.email);
    return await sendEmail({
      to,
      subject: "Someone asked to be a Mate-E beta tester",
      html: `<p><strong>${email}</strong> asked to join the Mate-E beta program.</p><p><a href="${escapeHtml(link)}" style="display:inline-block;background:#0d9488;color:#ffffff;padding:12px 22px;border-radius:999px;text-decoration:none">Approve this tester</a></p><p>They'll be emailed a link to start their 30 days. If you don't want to approve them, you don't need to do anything.</p><p><a href="${SITE_URL}/admin/beta">See all beta testers</a></p>`,
    });
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : "The email couldn't be sent." };
  }
}

/** Approves an address once and emails them their link while the program is open. */
export async function approveTester(email: string): Promise<{ emailed: boolean; emailError?: string }> {
  const existing = await prisma.betaTester.findUnique({ where: { email }, select: { approvedAt: true } });
  if (existing?.approvedAt) return { emailed: false };
  await prisma.betaTester.upsert({ where: { email }, create: { email, approvedAt: new Date() }, update: { approvedAt: new Date() } });
  if (!betaOpen()) return { emailed: false };
  const result = await sendEmail({
    to: email,
    subject: "Your Mate-E beta access is ready",
    html: `<p>Hi,</p><p>You're in. Your 30 days of Mate-E Premium are ready, free and with no credit card.</p><p><a href="${SITE_URL}/billing#beta">Start your 30 days</a></p><p>Sign in with this email address (${escapeHtml(email)}). When the 30 days are over you go back to the free plan, and you won't be charged.</p><p>All I ask is for your honest feedback.</p><p>Christian, Mate-E</p>`,
  });
  if (result.ok) return { emailed: true };
  console.error("[Beta] approval email failed:", result.reason);
  return { emailed: false, emailError: result.reason };
}
