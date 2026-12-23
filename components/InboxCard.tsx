"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { browserTimeZone, SCHEDULES_CHANGED_EVENT } from "@/components/BriefingCard";
import { TASKS_CHANGED_EVENT } from "@/components/goalEvents";
import { FOLLOW_UPS_CHANGED_EVENT } from "@/components/WaitOnForm";

/** Fired when something in the inbox was decided, so other cards refresh. */
export const INBOX_CHANGED_EVENT = "mate-e:inbox-changed";

type Step = {
  id: string;
  kind: string;
  goalId: string;
  goalTitle: string;
  problem: string;
  title: string;
  detail: string | null;
  status: string;
  auto: boolean;
  draft: { subject: string; message: string } | null;
  canSend: boolean;
  contactName: string | null;
  contactEmail: string | null;
  followUpId: string | null;
  steps: string[];
  sendError: string | null;
  createdAt: string;
};

type Recovery = { key: string; goalId: string; goalTitle: string; contactName: string; risk: string; riskLevel: string; steps: Step[]; working: Step[]; done: Step[] };

type View = {
  recoveries: Recovery[];
  decisions: Step[];
  actions: Array<{ id: string; tool: string; summary: string; createdAt: string }>;
  suggestions: Array<{ id: string; contactName: string | null; contactEmail: string; subject: string | null; reason: string | null; sentAt: string; waitDays: number }>;
  replies: Array<{ id: string; contactName: string; goalTitle: string; replyKind: string | null; replyNote: string | null }>;
  queue: Array<{ id: string; type: "draft" | "research" | "email"; title: string; detail: string | null; at: string }>;
  watching: Array<{ id: string; contactName: string; goalTitle: string; waitUntil: string; recovering: boolean }>;
};

const RISK: Record<string, { label: string; box: string; chip: string }> = {
  late: { label: "Deadline at risk", box: "border-rose-200 bg-rose-50/60", chip: "bg-rose-100 text-rose-800" },
  tight: { label: "Deadline is tight", box: "border-amber-200 bg-amber-50/60", chip: "bg-amber-100 text-amber-900" },
  ok: { label: "Waiting on a reply", box: "border-sky-200 bg-sky-50/50", chip: "bg-sky-100 text-sky-900" },
  open: { label: "Waiting on a reply", box: "border-sky-200 bg-sky-50/50", chip: "bg-sky-100 text-sky-900" },
};

const QUEUE_ICON: Record<View["queue"][number]["type"], string> = { draft: "✎", research: "⌕", email: "✉" };

const day = (iso: string) => new Date(iso).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric" });
const time = (iso: string) => new Date(iso).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" });

function changed() {
  for (const name of [TASKS_CHANGED_EVENT, FOLLOW_UPS_CHANGED_EVENT, INBOX_CHANGED_EVENT]) window.dispatchEvent(new Event(name));
}

async function post(url: string, body: unknown, method = "POST") {
  const response = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = (await response.json().catch(() => null)) as { ok?: boolean; message?: string; error?: string } | null;
  if (!response.ok || !data?.ok) throw new Error(data?.error || "That didn't work.");
  return data;
}

const primary = "shrink-0 whitespace-nowrap rounded-full bg-gradient-to-r from-teal-900 to-teal-600 px-3 py-1 text-xs font-medium text-white shadow-sm disabled:opacity-60";
const secondary = "shrink-0 whitespace-nowrap rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60";

/** Kinds of email Autopilot writes for the user to send: a follow-up, a reply, a new email to someone who can help. */
const EMAIL_KINDS = new Set(["nudge", "reply", "outreach"]);

/** An email Autopilot wrote: read it, change it, send it (or copy it, or say it went another way). */
function FollowUpDraft({ step, contactName, busy, run }: { step: Step; contactName: string; busy: string | null; run: (key: string, task: () => Promise<{ message?: string }>) => void }) {
  const [editing, setEditing] = useState(false);
  const [subject, setSubject] = useState(step.draft?.subject ?? "");
  const [message, setMessage] = useState(step.draft?.message ?? "");
  const [to, setTo] = useState(step.contactEmail ?? "");
  const working = busy !== null;
  const outreach = step.kind === "outreach";
  // A new email to someone whose address Mate-E doesn't know yet: the user adds it.
  const needsAddress = outreach && step.canSend && !step.contactEmail;

  if (!step.draft) {
    return (
      <div className="mt-2.5 flex flex-nowrap gap-2 overflow-x-auto [scrollbar-width:none]">
        <a href="#follow-ups-heading" className={primary}>Draft it in Follow-ups</a>
        <button type="button" disabled={working} onClick={() => run(`skip:${step.id}`, () => post(`/api/autopilot/steps/${step.id}`, { action: "skip", tz: browserTimeZone() }))} className={secondary}>Skip</button>
      </div>
    );
  }

  return (
    <div className="mt-2.5 rounded-xl border border-slate-200 bg-white p-3">
      {needsAddress ? (
        <label className="flex items-center gap-2 text-[11px] text-slate-500">
          To {contactName}
          <input value={to} onChange={(event) => setTo(event.target.value)} type="email" placeholder="their email address" aria-label={`${contactName}'s email address`} className="min-w-0 flex-1 rounded-lg border border-slate-200 px-2 py-1 text-xs text-slate-800" />
        </label>
      ) : (
        <p className="text-[11px] text-slate-500">To {contactName}{step.contactEmail ? ` <${step.contactEmail}>` : ""}</p>
      )}
      {editing ? (
        <div className="mt-1.5 space-y-2">
          {step.canSend ? (
            <input value={subject} onChange={(event) => setSubject(event.target.value)} aria-label="Subject" className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm" />
          ) : null}
          <textarea value={message} onChange={(event) => setMessage(event.target.value)} aria-label="Message" rows={6} className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm leading-6" />
        </div>
      ) : (
        <>
          {subject ? <p className="mt-1 text-sm font-semibold text-slate-900">{subject}</p> : null}
          <p className="mt-1 whitespace-pre-line text-sm leading-6 text-slate-700">{message}</p>
        </>
      )}
      {step.sendError ? <p className="mt-2 text-xs text-amber-800">Autopilot couldn&rsquo;t send it on its own: {step.sendError}</p> : null}
      <div className="mt-2.5 flex flex-nowrap gap-2 overflow-x-auto [scrollbar-width:none]">
        {step.canSend ? (
          <button
            type="button"
            disabled={working || !message.trim() || (needsAddress && !to.trim())}
            onClick={() => run(`send:${step.id}`, () => post("/api/inbox", { op: "send", stepId: step.id, subject, body: message, ...(outreach ? { to } : {}) }))}
            className={primary}
          >
            {busy === `send:${step.id}` ? "Sending…" : "Send"}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void navigator.clipboard.writeText(message).then(() => toast.success("Copied. Paste it into your message."), () => toast.error("Couldn't copy."))}
            className={primary}
          >
            Copy
          </button>
        )}
        <button type="button" disabled={working} onClick={() => setEditing((value) => !value)} className={secondary}>{editing ? "Done editing" : "Edit"}</button>
        {outreach ? null : (
          <button type="button" disabled={working} onClick={() => run(`elsewhere:${step.id}`, () => post("/api/inbox", { op: "elsewhere", stepId: step.id }))} className={secondary}>{step.kind === "reply" ? "I replied myself" : "I followed up myself"}</button>
        )}
        <button type="button" disabled={working} onClick={() => run(`skip:${step.id}`, () => post(`/api/autopilot/steps/${step.id}`, { action: "skip", tz: browserTimeZone() }))} className={secondary}>Skip</button>
      </div>
    </div>
  );
}

/** One Autopilot fix: what it is, why, and Do it / Skip. */
function StepRow({ step, contactName, busy, run, showGoal }: { step: Step; contactName: string; busy: string | null; run: (key: string, task: () => Promise<{ message?: string }>) => void; showGoal: boolean }) {
  const act = (action: "apply" | "skip") => run(`${action}:${step.id}`, () => post(`/api/autopilot/steps/${step.id}`, { action, tz: browserTimeZone() }));
  return (
    <li className="rounded-2xl border border-slate-200 bg-white/90 p-3.5">
      {showGoal ? <p className="text-xs text-amber-800"><span className="font-semibold">{step.goalTitle}</span> · {step.problem}</p> : null}
      <p className={`${showGoal ? "mt-1 " : ""}text-sm font-semibold text-slate-950`}>{step.title}</p>
      {step.kind === "next_steps" && step.steps.length ? (
        <ol className="mt-1 list-decimal space-y-0.5 pl-5 text-xs leading-5 text-slate-700">
          {step.steps.map((item) => <li key={item}>{item}</li>)}
        </ol>
      ) : step.detail ? (
        <p className="mt-0.5 text-xs leading-5 text-slate-600">{step.detail}</p>
      ) : null}
      {EMAIL_KINDS.has(step.kind) ? (
        <FollowUpDraft step={step} contactName={step.contactName ?? contactName} busy={busy} run={run} />
      ) : (
        <div className="mt-2.5 flex flex-nowrap gap-2">
          <button type="button" disabled={busy !== null} onClick={() => act("apply")} className={primary}>{busy === `apply:${step.id}` ? "Working…" : step.kind === "next_steps" ? "Add them" : "Do it"}</button>
          <button type="button" disabled={busy !== null} onClick={() => act("skip")} className={secondary}>Skip</button>
        </div>
      )}
    </li>
  );
}

/**
 * The approval inbox on the Do page: every decision waiting for the user (project recovery plans,
 * Autopilot fixes, assistant proposals, replies, emails that may need a follow-up), and the work
 * queue (what Mate-E is drafting, researching, sending and watching for in the background).
 */
export default function InboxCard() {
  const [view, setView] = useState<View | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const data = (await fetch("/api/inbox", { cache: "no-store" }).then((response) => response.json()).catch(() => null)) as ({ ok?: boolean } & View) | null;
    if (data?.ok) setView(data);
  }, []);

  useEffect(() => {
    void load();
    const events = [TASKS_CHANGED_EVENT, FOLLOW_UPS_CHANGED_EVENT, SCHEDULES_CHANGED_EVENT, INBOX_CHANGED_EVENT];
    for (const name of events) window.addEventListener(name, load);
    return () => {
      for (const name of events) window.removeEventListener(name, load);
    };
  }, [load]);

  // While something is being written, check back for it.
  const drafting = Boolean(view?.queue.some((item) => item.type === "draft" || item.type === "research"));
  useEffect(() => {
    if (!drafting) return;
    const timer = window.setInterval(() => void load(), 20_000);
    return () => window.clearInterval(timer);
  }, [drafting, load]);

  const run = useCallback((key: string, task: () => Promise<{ message?: string }>) => {
    setBusy(key);
    void task()
      .then((data) => {
        toast.success(data.message || "Done.");
        changed();
      })
      .catch((error: unknown) => toast.error(error instanceof Error ? error.message : "That didn't work."))
      .finally(() => {
        setBusy(null);
        void load();
      });
  }, [load]);

  if (!view) return null;
  const count = view.recoveries.reduce((sum, plan) => sum + plan.steps.length, 0) + view.decisions.length + view.actions.length + view.replies.length + view.suggestions.length;
  const hasQueue = view.queue.length > 0 || view.watching.length > 0;
  const quiet = !count && !view.recoveries.length && !hasQueue;

  return (
    <section id="inbox" aria-labelledby="inbox-heading" className="ai-card rounded-[1.75rem] border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
            Inbox
            {count ? <span className="rounded-full bg-teal-700 px-2 py-0.5 text-[10px] font-semibold tracking-normal text-white">{count}</span> : null}
          </p>
          <h2 id="inbox-heading" className="mt-1 text-lg font-semibold text-slate-950">{count ? "Waiting for your OK" : "Nothing needs you right now"}</h2>
          <p className="mt-0.5 text-xs text-slate-600">
            {quiet ? "When Autopilot or the assistant needs a decision, it lands here." : "Every decision Mate-E needs from you, in one place. Nothing here happens until you say so."}
          </p>
        </div>
      </div>

      {view.recoveries.map((plan) => {
        const style = RISK[plan.riskLevel] ?? RISK.open;
        return (
          <article key={plan.key} className={`mt-4 rounded-2xl border p-4 ${style.box}`} aria-label={`Recovery plan for ${plan.goalTitle}`}>
            <div className="flex flex-wrap items-center gap-2">
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${style.chip}`}>{style.label}</span>
              <span className="text-[11px] font-medium text-slate-600">Autopilot is rescuing this</span>
            </div>
            <h3 className="mt-1.5 text-base font-semibold text-slate-950">{plan.goalTitle}</h3>
            <p className="mt-0.5 text-sm leading-6 text-slate-700">{plan.risk}</p>
            {plan.done.length ? (
              <ul className="mt-2 space-y-1">
                {plan.done.map((step) => (
                  <li key={step.id} className="flex gap-2 text-xs text-slate-700"><span aria-hidden="true" className="text-emerald-600">✓</span>{step.title}{step.auto ? <span className="text-slate-500">· by Autopilot</span> : null}</li>
                ))}
              </ul>
            ) : null}
            {plan.working.length ? (
              <ul className="mt-2 space-y-1">
                {plan.working.map((step) => (
                  <li key={step.id} className="flex items-center gap-2 text-xs text-slate-600">
                    <span aria-hidden="true" className="h-1.5 w-1.5 animate-pulse rounded-full bg-teal-500" />
                    {step.kind === "nudge" ? `Writing the follow-up to ${plan.contactName}…` : `Finding work that doesn't need ${plan.contactName}…`}
                  </li>
                ))}
              </ul>
            ) : null}
            {plan.steps.length ? (
              <ul className="mt-3 space-y-2">
                {plan.steps.map((step) => <StepRow key={step.id} step={step} contactName={plan.contactName} busy={busy} run={run} showGoal={false} />)}
              </ul>
            ) : null}
            <p className="mt-2.5 text-[11px] text-slate-500">When {plan.contactName} replies, Autopilot picks this back up on its own.</p>
          </article>
        );
      })}

      {view.decisions.length ? (
        <div className="mt-5">
          <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">From Autopilot</h3>
          <ul className="mt-2 space-y-2">
            {view.decisions.map((step) => <StepRow key={step.id} step={step} contactName="them" busy={busy} run={run} showGoal />)}
          </ul>
        </div>
      ) : null}

      {view.actions.length ? (
        <div className="mt-5">
          <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">From the assistant</h3>
          <ul className="mt-2 space-y-2">
            {view.actions.map((action) => (
              <li key={action.id} className="rounded-2xl border border-slate-200 bg-white/90 p-3.5">
                <p className="text-sm text-slate-900">{action.summary}</p>
                <div className="mt-2 flex flex-nowrap gap-2">
                  <button type="button" disabled={busy !== null} onClick={() => run(`approve:${action.id}`, () => post(`/api/assistant/actions/${action.id}`, { op: "approve" }).then(() => ({ message: "Done." })))} className={primary}>{busy === `approve:${action.id}` ? "Working…" : "Approve"}</button>
                  <button type="button" disabled={busy !== null} onClick={() => run(`reject:${action.id}`, () => post(`/api/assistant/actions/${action.id}`, { op: "reject" }).then(() => ({ message: "Declined." })))} className={secondary}>Decline</button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {view.replies.length || view.suggestions.length ? (
        <div className="mt-5">
          <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">Email</h3>
          <ul className="mt-2 space-y-2">
            {view.replies.map((reply) => (
              <li key={reply.id} className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-3.5">
                <p className="text-sm font-semibold text-slate-950">{reply.contactName} replied</p>
                <p className="mt-0.5 text-xs leading-5 text-slate-600">{reply.goalTitle}{reply.replyNote ? ` · ${reply.replyNote}` : ""}</p>
                <a href="#follow-ups-heading" className={`${primary} mt-2 inline-block`}>Read and decide</a>
              </li>
            ))}
            {view.suggestions.map((item) => (
              <li key={item.id} className="rounded-2xl border border-slate-200 bg-white/90 p-3.5">
                <p className="text-sm font-semibold text-slate-950">No reply from {item.contactName || item.contactEmail} yet</p>
                <p className="mt-0.5 text-xs leading-5 text-slate-600">You emailed {day(item.sentAt)}{item.subject ? `: \u201c${item.subject}\u201d` : ""}{item.reason ? `. ${item.reason}` : ""}</p>
                <div className="mt-2 flex flex-nowrap gap-2">
                  <button type="button" disabled={busy !== null} onClick={() => run(`track:${item.id}`, () => post(`/api/follow-up-suggestions/${item.id}`, { action: "track" }, "PATCH").then(() => ({ message: "Mate-E will remind you if they don't reply." })))} className={primary}>Remind me</button>
                  <button type="button" disabled={busy !== null} onClick={() => run(`dismiss:${item.id}`, () => post(`/api/follow-up-suggestions/${item.id}`, { action: "dismiss" }, "PATCH").then(() => ({ message: "Dismissed." })))} className={secondary}>Not needed</button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {hasQueue ? (
        <div className="mt-5 rounded-2xl bg-slate-50 px-4 py-3">
          <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">Mate-E is working on</h3>
          <ul className="mt-2 space-y-1.5">
            {view.queue.map((item) => (
              <li key={`${item.type}:${item.id}`} className="flex items-start gap-2.5 text-sm text-slate-800">
                <span aria-hidden="true" className="mt-0.5 w-4 shrink-0 text-center text-teal-700">{QUEUE_ICON[item.type]}</span>
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-1">{item.title}</span>
                  <span className="block text-xs text-slate-500">{item.type === "email" ? `Sends ${time(item.at)}${item.detail ? ` · ${item.detail}` : ""}` : item.detail}</span>
                </span>
              </li>
            ))}
            {view.watching.slice(0, 5).map((item) => (
              <li key={`watch:${item.id}`} className="flex items-start gap-2.5 text-sm text-slate-800">
                <span aria-hidden="true" className="mt-0.5 w-4 shrink-0 text-center text-teal-700">◷</span>
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-1">Watching for {item.contactName}&rsquo;s reply</span>
                  <span className="block text-xs text-slate-500">{item.goalTitle} · {item.recovering ? "picks back up on its own when they reply" : `check back ${day(item.waitUntil)}`}</span>
                </span>
              </li>
            ))}
            {view.watching.length > 5 ? <li className="pl-6 text-xs text-slate-500">And {view.watching.length - 5} more replies</li> : null}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
