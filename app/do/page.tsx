import Link from "next/link";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { auth } from "@clerk/nextjs/server";
import AssistantPanel from "@/components/AssistantPanel";
import BriefingCard from "@/components/BriefingCard";
import FollowUpsCard from "@/components/FollowUpsCard";
import GoalsCard from "@/components/GoalsCard";
import ScheduledInstructionsCard from "@/components/ScheduledInstructionsCard";
import ProjectMemoryCard from "@/components/ProjectMemoryCard";
import WelcomeBackCard from "@/components/WelcomeBackCard";
import TaskListCard from "@/components/TaskListCard";
import WorkspaceSectionNav from "@/components/WorkspaceSectionNav";
import { getActiveWorkspaceProject } from "@/lib/activeWorkspaceProject";
import { deriveProjectName } from "@/lib/currentProject";
import { prisma, safeUpsertUser } from "@/lib/db";
import { lastProjectActivity, WELCOME_BACK_AFTER_DAYS } from "@/lib/projectMemory";
import { summarizeReasoningRuns } from "@/lib/reasoningEngine/analytics";
import { getLatestPersistedWorkspaceContext } from "@/lib/workspaceContextPersistence";
import type { WorkspaceContext } from "@/lib/workspaceContext";

export const dynamic = "force-dynamic";

type RecentRunSummary = {
  id: string;
  mode: string;
  title: string | null;
  confidence: number | null;
  trajectoryScore: number | null;
  searchDepth: number;
  beamWidth: number | null;
  candidatesGenerated: number | null;
  candidatesSelected: number | null;
  prunedCount: number | null;
  verificationApplied: boolean;
  metadata?: unknown;
  createdAt: Date;
  origin: string | null;
  deckId: string | null;
  candidates?: Array<{
    id: string;
    rank: number;
    question: string;
    answer: string;
    score: number;
    verificationConfidence: number | null;
    selected: boolean;
    pruned: boolean;
    trajectoryDepth: number;
    sourceAttempt: number | null;
    difficulty: string | null;
    createdAt: Date;
  }>;
};

type OperationsFeedItem = {
  title: string;
  body: string;
  tone: "sky" | "amber" | "emerald" | "violet";
  href: string;
  cta: string;
  score: number;
};

type FocusQueueItem = {
  title: string;
  detail: string;
  href: string;
  cta: string;
};

type WorkspaceMemoryCard = {
  workspaceName: string;
  lastActive: string;
  progressLabel: string;
  nextSuggestedStep: string;
};

type DoAssistantAction = {
  label: string;
  prompt: string;
};

export default async function WorkspacePage() {
  const authResult = await auth().catch(() => null);
  const clerkUserId = authResult?.userId ?? null;
  if (!clerkUserId) {
    redirect(`/?next=${encodeURIComponent("/do")}`);
  }

  const { persistedWorkspace, recentRuns, projectTitle, projectId, welcomeBack } = await loadWorkspaceState(clerkUserId);

  const workspaceContext = persistedWorkspace.context;
  const analytics = summarizeReasoningRuns(recentRuns);
  const operationsFeed = buildOperationsFeed(workspaceContext, persistedWorkspace.savedAt, recentRuns, analytics.lowConfidenceRuns);
  const focusQueue = buildFocusQueue(workspaceContext, analytics.lowConfidenceRuns);
  const continuityLabel = persistedWorkspace.savedAt ? formatRelativeTime(persistedWorkspace.savedAt) : "No recent context";
  const nextActions = buildNextActions(operationsFeed, focusQueue);
  const fallbackAction = buildFallbackPrimaryAction(workspaceContext, recentRuns);
  const memoryCard = buildWorkspaceMemoryCard(workspaceContext, continuityLabel, nextActions[0]?.title ?? fallbackAction.title, projectTitle);
  const primaryAction = nextActions[0] ?? fallbackAction;
  const doAssistantActions = buildDoAssistantActions(workspaceContext, primaryAction, memoryCard.workspaceName);
  // "Define next step" links duplicate the assistant's "Define the next move" quick action,
  // and two feed items can compact to the same label; show each label once.
  const secondaryActions = dedupeSecondaryActions(nextActions.slice(1));

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-8 p-6">
      <WorkspaceSectionNav currentPath="/do" projectName={memoryCard.workspaceName} />

      {welcomeBack ? <WelcomeBackCard projectId={welcomeBack.projectId} since={welcomeBack.since} /> : null}

      <BriefingCard />

      <div className="grid gap-6 lg:grid-cols-[1.45fr_1fr]">
        <AssistantPanel quickActions={doAssistantActions} />
        <TaskListCard />
      </div>

      <FollowUpsCard />

      <GoalsCard currentProjectId={projectId} />

      <div className="grid gap-6 lg:grid-cols-2">
        <ProjectMemoryCard />
        <ScheduledInstructionsCard />
      </div>

      {secondaryActions.length ? (
        <section>
          <div className="rounded-[1.5rem] border border-slate-200 bg-white p-5 shadow-sm">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">More actions</p>
            <div className="mt-4 flex flex-wrap gap-3">
              {secondaryActions.map((item) => (
                <Link
                  key={item.title}
                  href={item.href}
                  className="rounded-full border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-900 hover:bg-slate-50"
                >
                  {compactActionLabel(item.title, item.cta)}
                </Link>
              ))}
            </div>
          </div>
        </section>
      ) : null}
    </div>
  );
}

type WelcomeBack = { projectId: string; since: string } | null;

/**
 * A recap is due when the project was last opened or changed a week or more ago. Opening
 * the page counts as a visit, so the recap shows once per return.
 */
async function checkWelcomeBack(userId: string, projectId: string): Promise<WelcomeBack> {
  try {
    const [project, activity] = await Promise.all([
      prisma.workspaceProject.findUnique({ where: { id: projectId }, select: { lastOpenedAt: true } }),
      lastProjectActivity(userId, projectId),
    ]);
    after(() => prisma.workspaceProject.update({ where: { id: projectId }, data: { lastOpenedAt: new Date() } }).catch(() => undefined));
    const times = [project?.lastOpenedAt, activity].filter((value): value is Date => value instanceof Date).map((value) => value.getTime());
    if (!times.length) return null;
    const lastSeen = Math.max(...times);
    if (Date.now() - lastSeen < WELCOME_BACK_AFTER_DAYS * 86_400_000) return null;
    return { projectId, since: new Date(lastSeen).toISOString() };
  } catch {
    return null;
  }
}

async function loadWorkspaceState(clerkUserId: string) {
  try {
    const userRecord = await safeUpsertUser(clerkUserId, {
      id: true,
      xp: true,
      studyStreak: true,
      xpToday: true,
      xpTodayDate: true,
      dailyGoal: true,
    }).catch(() => null);

    if (!userRecord) {
      return {
        persistedWorkspace: { context: null, savedAt: null, runId: null },
        recentRuns: [] as RecentRunSummary[],
        projectTitle: null as string | null,
        projectId: null as string | null,
        welcomeBack: null as WelcomeBack,
      };
    }

    const project = await getActiveWorkspaceProject(userRecord.id).catch(() => null);
    const [persistedWorkspace, recentRuns] = await Promise.all([
      project
        ? getLatestPersistedWorkspaceContext(userRecord.id, project.id).catch(() => ({ context: null, savedAt: null, runId: null }))
        : Promise.resolve({ context: null, savedAt: null, runId: null }),
      prisma.reasoningRun.findMany({
        where: {
          userId: userRecord.id,
          ...(project ? { projectId: project.id } : {}),
          mode: {
            notIn: ["workspace_context_state", "whiteboard_state"],
          },
        },
        orderBy: { createdAt: "desc" },
        take: 10,
        select: {
          id: true,
          mode: true,
          title: true,
          origin: true,
          confidence: true,
          trajectoryScore: true,
          searchDepth: true,
          beamWidth: true,
          candidatesGenerated: true,
          candidatesSelected: true,
          prunedCount: true,
          verificationApplied: true,
          metadata: true,
          createdAt: true,
          deckId: true,
          candidates: {
            orderBy: [{ rank: "asc" }, { createdAt: "asc" }],
            take: 6,
            select: {
              id: true,
              rank: true,
              question: true,
              answer: true,
              score: true,
              verificationConfidence: true,
              selected: true,
              pruned: true,
              trajectoryDepth: true,
              sourceAttempt: true,
              difficulty: true,
              createdAt: true,
            },
          },
        },
      }).catch(() => [] as RecentRunSummary[]),
    ]);

    const welcomeBack = project ? await checkWelcomeBack(userRecord.id, project.id) : null;
    return { persistedWorkspace, recentRuns, projectTitle: project?.title ?? null, projectId: project?.id ?? null, welcomeBack };
  } catch (error) {
    console.error("[WorkspacePage] Failed to load workspace state:", error);
    return {
      persistedWorkspace: { context: null, savedAt: null, runId: null },
      recentRuns: [] as RecentRunSummary[],
      projectTitle: null as string | null,
      projectId: null as string | null,
      welcomeBack: null as WelcomeBack,
    };
  }
}

function buildNextActions(
  operationsFeed: OperationsFeedItem[],
  focusQueue: FocusQueueItem[]
): Array<OperationsFeedItem | FocusQueueItem> {
  if (operationsFeed.length) {
    return operationsFeed.slice(0, 3);
  }

  return focusQueue.slice(0, 3);
}

function buildWorkspaceMemoryCard(
  context: WorkspaceContext | null,
  continuityLabel: string,
  nextSuggestedStep: string,
  projectTitle: string | null
): WorkspaceMemoryCard {
  const workspaceName = projectTitle || deriveProjectName(context);

  return {
    workspaceName,
    lastActive: trimUpdatedLabel(continuityLabel),
    progressLabel: deriveWorkspaceProgress(context),
    nextSuggestedStep,
  };
}

function buildOperationsFeed(
  context: WorkspaceContext | null,
  savedAt: string | null,
  runs: RecentRunSummary[],
  lowConfidenceRuns: number
): OperationsFeedItem[] {
  const items: OperationsFeedItem[] = [];

  if (!savedAt) {
    items.push({
      title: "Capture your first note",
      body: "Nothing is here yet.",
      tone: "amber",
      href: "/capture",
      cta: "Start Capture",
      score: 95,
    });
  }

  if (context?.whiteboardReference?.boardName) {
    const boardAgeDays = getAgeInDays(context.whiteboardReference.updatedAt);
    const boardComplexity = context.whiteboardReference.noteCount + context.whiteboardReference.shapeCount + context.whiteboardReference.annotationCount;
    const staleBoard = boardAgeDays >= 5;
    const boardScore = Math.min(96, 28 + Math.round(boardAgeDays * 8) + Math.min(18, boardComplexity));
    items.push({
      title: context.whiteboardReference.noteCount > 0
        ? context.whiteboardReference.workspaceGoal
          ? `Continue ${truncateText(context.whiteboardReference.workspaceGoal, 36)}`
          : "Name the project"
        : "Capture your first note",
      body: staleBoard
        ? `This project has been idle since ${formatRelativeTime(context.whiteboardReference.updatedAt)}. Reopen it and decide what should move first.`
        : context.whiteboardReference.noteCount > 0
          ? context.whiteboardReference.workspaceGoal
            ? `The current project still needs a clearer structure so the next move is obvious.`
            : `This project needs a clear objective before the next step will make sense.`
          : `No notes have been captured yet for this project.`,
      tone: staleBoard ? "amber" : "emerald",
      href: "/capture",
      cta: context.whiteboardReference.noteCount > 0
        ? context.whiteboardReference.workspaceGoal ? "Continue working" : "Name project"
        : "Start Capture",
      score: boardScore,
    });
  }

  if (context?.presentationReference?.title) {
    const thinOutline = context.presentationReference.outlineCount < 4;
    const presentationAgeDays = getAgeInDays(context.presentationReference.updatedAt);
    const presentationScore = Math.min(92, 24 + Math.round(presentationAgeDays * 7) + (thinOutline ? 24 : 8));
    items.push({
      title: `Continue ${truncateText(context.presentationReference.title, 36)}`,
      body: thinOutline
        ? "The active presentation still needs clearer objectives and stronger structure before it is ready to use."
        : "The active presentation is already in motion. Tighten the next section while the thread is still fresh.",
      tone: thinOutline ? "amber" : "sky",
      href: "/plan/presentations",
      cta: thinOutline ? "Continue working" : "Continue working",
      score: presentationScore,
    });
  }

  if (lowConfidenceRuns > 0) {
    const lowConfidenceScore = Math.min(94, 36 + lowConfidenceRuns * 14);
    items.push({
      title: context?.presentationReference?.title
        ? `Clarify ${truncateText(context.presentationReference.title, 36)}`
        : context?.weakConcepts?.[0]
          ? `Clarify ${truncateText(context.weakConcepts[0], 36)}`
          : "Define the next project step",
      body: context?.presentationReference?.title
        ? "Confidence dropped around the active presentation, so the fastest win is to clarify what the deck is trying to accomplish."
        : "The last session ended without a clear next move, so resolve the unclear part before you widen scope again.",
      tone: "violet",
      href: context?.presentationReference?.title ? "/plan/presentations" : buildWorkspaceChatHref("Help me review the recent low-confidence work and turn it into one clear next step.", "Low-confidence runs should become one bounded action."),
      cta: context?.presentationReference?.title ? "Continue working" : "Define next step",
      score: lowConfidenceScore,
    });
  }

  if (context?.recentTutorInteractions?.length) {
    const latest = context.recentTutorInteractions[context.recentTutorInteractions.length - 1];
    const tutorAgeDays = getAgeInDays(latest.createdAt);
    items.push({
      title: context?.presentationReference?.title
        ? `Continue ${truncateText(context.presentationReference.title, 36)}`
        : deriveProjectName(context) === "New project"
          ? "Capture your first note"
          : `Continue ${truncateText(deriveProjectName(context), 36)}`,
      body: latest.role === "assistant"
        ? truncateText(latest.content, 140)
        : `Last session ended with ${truncateText(latest.content, 120)}`,
      tone: "sky",
      href: "/do?workspaceMode=instructional-chat",
      cta: "Continue working",
      score: Math.max(22, 58 - Math.round(tutorAgeDays * 9)),
    });
  }

  if (!items.length && runs.length) {
    items.push({
      title: "Review project structure",
      body: "Recent work exists, but the next step is still not clear. Tighten this project until one action stands out.",
      tone: "amber",
      href: "/plan",
      cta: "Create plan",
      score: 74,
    });
  }

  return items
    .sort((left, right) => right.score - left.score || left.title.localeCompare(right.title))
    .slice(0, 4);
}

function buildFocusQueue(context: WorkspaceContext | null, lowConfidenceRuns: number): FocusQueueItem[] {
  const items: FocusQueueItem[] = [];

  if (context?.whiteboardReference?.workspaceGoal) {
    items.push({
      title: `Clarify: ${truncateText(context.whiteboardReference.workspaceGoal, 52)}`,
      detail: "This project already has an active focus. Convert that into a cleaner execution model, dependency map, or decision-ready structure.",
      href: "/capture",
      cta: "Continue working",
    });
  }

  if (context?.presentationReference?.title) {
    items.push({
      title: `Advance ${truncateText(context.presentationReference.title, 44)}`,
      detail: "Presentations are often the forcing function for clearer narrative, sequencing, and decision communication. Tighten the active draft next.",
      href: "/plan/presentations",
      cta: "Continue working",
    });
  }

  if (context?.weakConcepts?.[0]) {
    items.push({
      title: `Clarify ${truncateText(context.weakConcepts[0], 40)}`,
      detail: "Turn the unclear part into a concrete plan or explanation before it keeps resurfacing.",
      href: buildWorkspaceChatHref(`Help me clarify the project issue around ${context.weakConcepts[0]} and turn it into an execution-ready plan.`, "Unclear project issues should become actionable, not just remembered."),
      cta: "Clarify now",
    });
  }

  if (lowConfidenceRuns > 0) {
    items.push({
      title: context?.presentationReference?.title
        ? `Clarify ${truncateText(context.presentationReference.title, 40)}`
        : "Review the unclear step",
      detail: context?.presentationReference?.title
        ? "The active presentation still needs a clearer objective before the next section is worth refining."
        : "The last pass ended without a clear next move, so define the next bounded step before doing anything broader.",
      href: context?.presentationReference?.title
        ? "/plan/presentations"
        : buildWorkspaceChatHref("Help me review the unclear part of the current work and turn it into one concrete next step.", "The next move should be explicit and bounded."),
      cta: context?.presentationReference?.title ? "Review now" : "Define next step",
    });
  }

  if (!items.length) {
    items.push({
      title: "Start a project",
      detail: "The fastest way to make Mate-E useful is to seed one active project you can reopen tomorrow.",
      href: "/plan",
      cta: "New project",
    });
  }

  return items.slice(0, 3);
}

function formatRelativeTime(value: string | Date) {
  const date = value instanceof Date ? value : new Date(value);
  const diffMs = Date.now() - date.getTime();
  if (!Number.isFinite(diffMs)) return "Unknown";
  const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
  if (diffHours < 1) return "Updated less than an hour ago";
  if (diffHours < 24) return `Updated ${diffHours} hour${diffHours === 1 ? "" : "s"} ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) return `Updated ${diffDays} day${diffDays === 1 ? "" : "s"} ago`;
  const diffWeeks = Math.floor(diffDays / 7);
  return `Updated ${diffWeeks} week${diffWeeks === 1 ? "" : "s"} ago`;
}

function buildPriorityReason(
  context: WorkspaceContext | null,
  runs: RecentRunSummary[],
  lowConfidenceRuns: number,
  nextStepLabel: string
) {
  if (context?.presentationReference?.title && lowConfidenceRuns > 0) {
    return `Confidence dropped after the last review, so ${context.presentationReference.title} should be clarified before anything else competes for attention.`;
  }
  if (context?.weakConcepts?.[0]) {
    return `${truncateText(context.weakConcepts[0], 120)} is still unresolved, so clearing that project issue will reduce repeated drift.`;
  }
  if (context?.whiteboardReference?.workspaceGoal) {
    return `${context.whiteboardReference.workspaceGoal} is already the active project focus. Tightening it now is the fastest path to a better next move.`;
  }
  if (runs[0]?.title) {
    return `${runs[0].title} was the latest active work. The next step should stay close to that project instead of starting something new.`;
  }
  return `${nextStepLabel} is the clearest move because this still needs one active project before Mate-E can prioritize more aggressively.`;
}

function deriveWorkspaceProgress(context: WorkspaceContext | null) {
  const board = context?.whiteboardReference;
  const presentation = context?.presentationReference;

  if (presentation?.title) {
    return presentation.outlineCount < 4 ? "Getting started" : "In progress";
  }

  if (!board) return "Getting started";

  const totalMarks = board.noteCount + board.shapeCount + board.annotationCount;
  if (totalMarks === 0) return "Getting started";
  if (!board.workspaceGoal) return "Defining scope";
  return "In progress";
}

function buildFallbackPrimaryAction(
  context: WorkspaceContext | null,
  runs: RecentRunSummary[]
): FocusQueueItem {
  const board = context?.whiteboardReference;
  const presentation = context?.presentationReference;

  if (presentation?.title) {
    return {
      title: presentation.outlineCount < 4
        ? `Clarify learning objectives for ${truncateText(presentation.title, 40)}`
        : `Continue ${truncateText(presentation.title, 40)}`,
      detail: presentation.outlineCount < 4
        ? "The presentation still needs a clear objective before the next section is worth refining."
        : "Keep refining the active presentation while the structure is still fresh.",
      href: "/plan/presentations",
      cta: "Continue working",
    };
  }

  if (!board) {
    return {
      title: "Capture your first note",
      detail: "This project is empty.",
      href: "/capture",
      cta: "Start Capture",
    };
  }

  const totalMarks = board.noteCount + board.shapeCount + board.annotationCount;
  if (totalMarks === 0) {
    return {
      title: "Capture your first note",
      detail: "This project is empty.",
      href: "/capture",
      cta: "Start Capture",
    };
  }

  if (!board.workspaceGoal) {
    return {
      title: "Name the project",
      detail: "This project needs a clear objective before the next step will make sense.",
      href: "/capture",
      cta: "Name project",
    };
  }

  if (runs[0]?.title) {
    return {
      title: truncateText(runs[0].title, 52),
      detail: "Stay with the current project instead of switching contexts now.",
      href: "/capture",
      cta: "Continue working",
    };
  }

  return {
    title: `Continue ${truncateText(board.workspaceGoal, 40)}`,
    detail: "Keep moving the active project while the current decisions are still fresh.",
    href: "/capture",
    cta: "Continue working",
  };
}

function compactActionLabel(title: string, cta: string) {
  if (/capture/i.test(title) || /capture/i.test(cta)) return "Capture";
  if (/new project/i.test(title) || /new project/i.test(cta)) return "New project";
  if (/plan/i.test(title) || /plan/i.test(cta) || /operations/i.test(cta)) return "Create plan";
  if (/clarify/i.test(title)) return title;
  return cta;
}

function dedupeSecondaryActions(items: Array<OperationsFeedItem | FocusQueueItem>) {
  const seen = new Set<string>();
  const result: Array<OperationsFeedItem | FocusQueueItem> = [];
  for (const item of items) {
    const label = compactActionLabel(item.title, item.cta);
    const key = label.trim().toLowerCase();
    if (/define (the )?next (step|move)/i.test(label) || seen.has(key)) continue;
    seen.add(key);
    result.push(item);
    if (result.length === 2) break;
  }
  return result;
}

function trimUpdatedLabel(value: string) {
  return value.replace(/^Updated\s+/i, "");
}

function buildDoAssistantActions(
  context: WorkspaceContext | null,
  primaryAction: OperationsFeedItem | FocusQueueItem,
  workspaceName: string
): DoAssistantAction[] {
  const activeFocus = context?.whiteboardReference?.workspaceGoal
    || context?.presentationReference?.title
    || context?.weakConcepts?.[0]
    || primaryAction.title
    || workspaceName;

  // Preset prompts to the central assistant, so they share its tools, memory and limits.
  return [
    {
      label: "Brainstorm ideas",
      prompt: `Brainstorm ways to move ${activeFocus} forward. Give me 3 to 5 specific ideas, each with its first step, tell me which to start with, and suggest tasks I can add.`,
    },
    {
      label: "What should I do next?",
      prompt: `Look at my open tasks for ${workspaceName} and tell me the one thing to do next and why. If that step is missing from my tasks, suggest it as a task.`,
    },
    {
      label: "Find the blocker",
      prompt: `What is most likely blocking progress on ${activeFocus}? Suggest a few ways to clear it, suggest a task for the first step, and remember the blocker.`,
    },
    {
      label: "Plan this week",
      prompt: "Plan my week: pick the most important open tasks, find free time on my calendar, and add time blocks for them.",
    },
  ];
}

function isOlderThanDays(value: string, days: number) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return false;
  return Date.now() - date.getTime() > days * 24 * 60 * 60 * 1000;
}

function truncateText(value: string, maxLength: number) {
  if (value.length <= maxLength) return value;
  return `${value.slice(0, Math.max(0, maxLength - 1)).trimEnd()}...`;
}

function getAgeInDays(value: string | Date) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return 0;
  return Math.max(0, (Date.now() - date.getTime()) / (1000 * 60 * 60 * 24));
}

function buildWorkspaceChatHref(prompt: string, reason: string) {
  return `/do?workspaceMode=instructional-chat&starterPrompt=${encodeURIComponent(prompt)}&reason=${encodeURIComponent(reason)}`;
}

