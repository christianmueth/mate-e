import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { auth } from "@clerk/nextjs/server";
import { prisma } from "@/lib/db";
import { computeMetrics, type Gate } from "@/lib/metrics";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Metrics", robots: { index: false, follow: false } };

const USAGE_LABELS: Record<string, string> = {
  project_created: "Projects created",
  task_created: "Tasks created",
  task_completed: "Tasks completed",
  goal_created: "Goals created",
  follow_up_created: "Follow-ups started",
  follow_up_auto_replied: "Replies found in Gmail",
  scheduled_instruction_created: "Scheduled instructions created",
  document_drafted: "Documents drafted",
  web_research: "Web searches",
  agent_job_started: "Background jobs started",
  gmail_connected: "Gmail connected",
  gmail_draft_saved: "Drafts saved to Gmail",
  briefing_action: "Actions taken from briefings",
  memory_edited: "Memory edited",
  assistant_action_undone: "Assistant actions undone",
};

const FUNNEL_LABELS: Record<string, string> = {
  upgrade_clicked: "Clicked upgrade",
  checkout_started: "Started checkout",
  subscription_started: "Subscribed",
  subscription_cancelled: "Cancelled",
};

const usd = (value: number | null) => (value === null ? "-" : `$${value < 1 ? value.toFixed(3) : value.toFixed(2)}`);
const pct = (value: number | null) => (value === null ? "-" : `${Math.round(value * 100)}%`);

/** Team-only metrics (build guide: instrumentation, "Done when" gates, weekly AI-cost check). */
export default async function MetricsPage() {
  const { userId: clerkUserId } = await auth();
  if (!clerkUserId) redirect("/sign-in");
  const viewer = await prisma.user.findUnique({ where: { clerkUserId }, select: { isInternal: true } });
  if (!viewer?.isInternal) notFound();
  const metrics = await computeMetrics();
  const { users, ai } = metrics;

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-6 py-10">
      <header>
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">Team only</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-950">Metrics</h1>
        <p className="mt-2 text-sm text-slate-600">
          Internal accounts are excluded. Generated {new Date(metrics.generatedAt).toLocaleString("en-US", { timeZone: "UTC", dateStyle: "medium", timeStyle: "short" })} UTC.
        </p>
      </header>

      <section aria-labelledby="users-heading">
        <h2 id="users-heading" className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">Users</h2>
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Active today" value={users.dau} />
          <Stat label="Active, 7 days" value={users.wau} />
          <Stat label="Active, 28 days" value={users.mau} />
          <Stat label="Paying" value={users.paying} />
          <Stat label="All users" value={users.total} />
          <Stat label="Sign-ups, 7 days" value={users.signups7} />
          <Stat label="Sign-ups, 28 days" value={users.signups28} />
          <Stat label="Made a task on day one" value={pct(users.activationRate)} note={`${users.activated} of ${users.signups28}`} />
        </div>
      </section>

      <section aria-labelledby="ai-heading" className="rounded-[1.75rem] border border-slate-200 bg-white p-6 shadow-sm">
        <h2 id="ai-heading" className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">AI cost, last 7 days</h2>
        <p className={`mt-3 rounded-2xl px-4 py-3 text-sm ${ai.costAlert ? "bg-rose-50 text-rose-900" : "bg-slate-50 text-slate-700"}`} role={ai.costAlert ? "alert" : undefined}>
          {ai.costPerPayingUser === null
            ? "No paying users yet, so there is no cost per paying user to check."
            : ai.weeklyPrice === null
              ? `Cost per paying user: ${usd(ai.costPerPayingUser)} this week. Set Premium's price to compare it with revenue.`
              : `Cost per paying user: ${usd(ai.costPerPayingUser)} this week, ${pct(ai.costShare)} of the ${usd(ai.weeklyPrice)} weekly price.${ai.costAlert ? " That's at or above 30%: tighten limits or move heavy features to a cheaper model." : " The guide's limit is 30%."}`}
        </p>
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Total cost" value={usd(ai.totalCost)} />
          <Stat label="Free users' cost" value={usd(ai.freeCost)} note={`${ai.freeUsersWithRuns} users`} />
          <Stat label="AI requests (counted)" value={ai.requests} />
          <Stat label="Model calls" value={ai.runs} note={`${ai.background} background, ${ai.failed} failed`} />
        </div>
        {ai.byFeature.length ? (
          <table className="mt-4 w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th scope="col" className="py-2 font-medium">Feature</th>
                <th scope="col" className="py-2 font-medium">Calls</th>
                <th scope="col" className="py-2 font-medium">Failed</th>
                <th scope="col" className="py-2 font-medium">Cost</th>
              </tr>
            </thead>
            <tbody>
              {ai.byFeature.map((row) => (
                <tr key={row.feature} className="border-b border-slate-100">
                  <td className="py-1.5 font-mono text-xs">{row.feature}</td>
                  <td>{row.runs}</td>
                  <td>{row.failed}</td>
                  <td>{usd(row.cost)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
      </section>

      <section aria-labelledby="gates-heading" className="rounded-[1.75rem] border border-slate-200 bg-white p-6 shadow-sm">
        <h2 id="gates-heading" className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">&ldquo;Done when&rdquo; targets, last 28 days</h2>
        <table className="mt-3 w-full text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-slate-500">
              <th scope="col" className="py-2 font-medium">Feature</th>
              <th scope="col" className="py-2 font-medium">Target</th>
              <th scope="col" className="py-2 font-medium">Now</th>
              <th scope="col" className="py-2 font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {metrics.gates.map((gate, index) => (
              <GateRow key={index} gate={gate} />
            ))}
          </tbody>
        </table>
      </section>

      <div className="grid gap-6 sm:grid-cols-2">
        <section aria-labelledby="funnel-heading" className="rounded-[1.75rem] border border-slate-200 bg-white p-6 shadow-sm">
          <h2 id="funnel-heading" className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">Upgrade funnel, 28 days</h2>
          <Counts rows={Object.entries(metrics.funnel).map(([name, item]) => ({ label: FUNNEL_LABELS[name] ?? name, ...item }))} />
        </section>
        <section aria-labelledby="usage-heading" className="rounded-[1.75rem] border border-slate-200 bg-white p-6 shadow-sm">
          <h2 id="usage-heading" className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">Feature use, 28 days</h2>
          <Counts rows={metrics.usage.map((item) => ({ label: USAGE_LABELS[item.name] ?? item.name, events: item.events, users: item.users }))} />
        </section>
      </div>
    </main>
  );
}

function Stat({ label, value, note }: { label: string; value: string | number; note?: string }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4">
      <p className="text-xs text-slate-500">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-slate-950">{value}</p>
      {note ? <p className="text-xs text-slate-500">{note}</p> : null}
    </div>
  );
}

function GateRow({ gate }: { gate: Gate }) {
  const [label, color] = gate.met === null ? ["No data yet", "text-slate-500"] : gate.met ? ["Met", "text-emerald-700"] : ["Not yet", "text-amber-800"];
  return (
    <tr className="border-b border-slate-100 align-top">
      <td className="py-2 pr-3 font-medium text-slate-900">{gate.feature}</td>
      <td className="py-2 pr-3 text-slate-700">
        {gate.target}
        <span className="block text-xs text-slate-500">{gate.sample}</span>
      </td>
      <td className="py-2 pr-3 text-slate-900">{gate.display}</td>
      <td className={`py-2 font-medium ${color}`}>{label}</td>
    </tr>
  );
}

function Counts({ rows }: { rows: Array<{ label: string; events: number; users: number }> }) {
  return (
    <table className="mt-3 w-full text-left text-sm">
      <thead>
        <tr className="border-b border-slate-200 text-slate-500">
          <th scope="col" className="py-2 font-medium">Action</th>
          <th scope="col" className="py-2 font-medium">Times</th>
          <th scope="col" className="py-2 font-medium">Users</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.label} className="border-b border-slate-100">
            <td className="py-1.5">{row.label}</td>
            <td>{row.events}</td>
            <td>{row.users}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
