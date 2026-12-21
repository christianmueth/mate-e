/** Sending Mate-E's own email (briefings, reminders, job results) through Resend. */
export type EmailMessage = { to: string; subject: string; html: string; headers?: Record<string, string> };
export type EmailResult = { ok: true; id: string | null } | { ok: false; reason: string };

/** A value pasted into the hosting settings with quotes or spaces around it still works. */
function setting(name: string) {
  return (process.env[name] ?? "").trim().replace(/^(["'])(.*)\1$/, "$2").trim();
}

/** The settings email needs that are not set. CRON_SECRET is what lets the scheduled jobs run. */
export function missingEmailSettings() {
  return ["RESEND_API_KEY", "RESEND_FROM_EMAIL", "CRON_SECRET"].filter((name) => !setting(name));
}

export function emailSender() {
  return setting("RESEND_FROM_EMAIL");
}

export function canSendEmail() {
  return Boolean(setting("RESEND_API_KEY") && emailSender());
}

/** Never throws. When it fails, `reason` says why, in Resend's words where it gave any. */
export async function sendEmail(message: EmailMessage): Promise<EmailResult> {
  if (!canSendEmail()) return { ok: false, reason: `Email is not set up: ${missingEmailSettings().filter((name) => name !== "CRON_SECRET").join(" and ")} missing.` };
  try {
    const { Resend } = await import("resend");
    const response = await new Resend(setting("RESEND_API_KEY")).emails.send({ from: emailSender(), ...message });
    if (response.error) return { ok: false, reason: response.error.message || response.error.name || "Resend refused the email." };
    return { ok: true, id: response.data?.id ?? null };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : "Resend could not be reached." };
  }
}

/** The account's primary address, or null when it has none or Clerk can't be reached. */
export async function emailAddressFor(clerkUserId: string) {
  try {
    const { clerkClient } = await import("@clerk/nextjs/server");
    const user = await (await clerkClient()).users.getUser(clerkUserId);
    return user.emailAddresses.find((address) => address.id === user.primaryEmailAddressId)?.emailAddress ?? user.emailAddresses[0]?.emailAddress ?? null;
  } catch {
    return null;
  }
}
