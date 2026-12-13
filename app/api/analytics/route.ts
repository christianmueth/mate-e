import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { prisma } from "@/lib/db";
import { CLIENT_ANALYTICS_EVENTS, isAnalyticsEventName, track } from "@/lib/analytics";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Browser-reported events. Only names in CLIENT_ANALYTICS_EVENTS are accepted, and
// properties are limited to a few short primitive values.
export async function POST(request: Request) {
  const { userId: clerkUserId } = await auth();
  if (!clerkUserId) return NextResponse.json({ ok: false }, { status: 401 });

  const body = (await request.json().catch(() => null)) as { name?: unknown; properties?: unknown } | null;
  const name = body?.name;
  if (!isAnalyticsEventName(name) || !CLIENT_ANALYTICS_EVENTS.has(name)) {
    return NextResponse.json({ ok: false, error: "Unknown event." }, { status: 400 });
  }

  const user = await prisma.user.findUnique({ where: { clerkUserId }, select: { id: true } }).catch(() => null);
  await track(user?.id ?? null, name, { properties: sanitizeProperties(body?.properties) });
  return NextResponse.json({ ok: true });
}

function sanitizeProperties(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const result: Record<string, string | number | boolean> = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>).slice(0, 8)) {
    if (!/^[a-zA-Z0-9_]{1,40}$/.test(key)) continue;
    if (typeof raw === "string") result[key] = raw.slice(0, 120);
    else if (typeof raw === "number" && Number.isFinite(raw)) result[key] = raw;
    else if (typeof raw === "boolean") result[key] = raw;
  }
  return result;
}
