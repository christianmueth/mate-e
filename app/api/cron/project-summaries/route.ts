import { NextResponse } from "next/server";
import { projectsNeedingSummary, refreshProjectSummary } from "@/lib/projectMemory";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const BATCH = 4;
const TIME_BUDGET_MS = 50_000;

// Nightly (build guide, Feature 2): rewrite the rolling summary of every project that
// changed since its summary was last written.
export async function GET(request: Request) {
  const expectedSecret = process.env.CRON_SECRET;
  if (!expectedSecret || request.headers.get("authorization") !== `Bearer ${expectedSecret}`) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const started = Date.now();
  try {
    const due = await projectsNeedingSummary(40);
    let updated = 0;
    let skipped = 0;
    for (let index = 0; index < due.length; index += BATCH) {
      if (Date.now() - started > TIME_BUDGET_MS) break;
      const results = await Promise.all(
        due.slice(index, index + BATCH).map((project) => refreshProjectSummary(project.userId, project.id, "schedule").catch(() => null))
      );
      updated += results.filter(Boolean).length;
      skipped += results.filter((result) => !result).length;
    }
    return NextResponse.json({ ok: true, due: due.length, updated, skipped });
  } catch (error) {
    console.error("[ProjectSummaries] failed:", error);
    return NextResponse.json({ ok: false, error: "Summary refresh failed." }, { status: 500 });
  }
}
