import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { markAiRunAccepted } from "@/lib/aiRuns";
import { runAfterResponse, track } from "@/lib/analytics";
import { getTool, ToolInputError, type ToolContext } from "@/lib/assistant/tools";
import type { ActionCard } from "@/lib/assistant/run";

/** Approve, reject and undo assistant actions (the action log in the build guide). */

export class ActionError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

async function loadAction(userId: string, actionId: string) {
  const action = await prisma.assistantAction.findFirst({ where: { id: actionId, userId } });
  if (!action) throw new ActionError("Action not found.", 404);
  const tool = getTool(action.tool);
  if (!tool) throw new ActionError("This action can no longer be changed.");
  const project = action.projectId
    ? await prisma.workspaceProject.findFirst({ where: { id: action.projectId, userId }, select: { id: true, title: true } })
    : null;
  const ctx: ToolContext = {
    userId,
    projectId: project?.id ?? "",
    projectTitle: project?.title ?? "this project",
    timeZone: "UTC",
    email: null,
  };
  return { action, tool, ctx };
}

function card(action: { id: string; tool: string; status: string; summary: string | null }): ActionCard {
  return { id: action.id, tool: action.tool, status: action.status as ActionCard["status"], summary: action.summary ?? action.tool };
}

/** Claim a status transition so a double click cannot apply or undo twice. */
async function claim(actionId: string, from: string, to: string) {
  const result = await prisma.assistantAction.updateMany({ where: { id: actionId, status: from }, data: { status: to } });
  if (!result.count) throw new ActionError("This action was already handled.", 409);
}

export async function approveAction(userId: string, actionId: string) {
  const { action, tool, ctx } = await loadAction(userId, actionId);
  if (action.status !== "PROPOSED" || !tool.apply) throw new ActionError("Only proposals can be approved.", 409);
  await claim(action.id, "PROPOSED", "APPLYING");
  try {
    const applied = await tool.apply(ctx, (action.args ?? {}) as Record<string, unknown>);
    const updated = await prisma.assistantAction.update({
      where: { id: action.id },
      data: {
        status: "APPLIED",
        summary: applied.summary,
        before: applied.before === null ? Prisma.JsonNull : (applied.before as Prisma.InputJsonValue),
        after: applied.after === null ? Prisma.JsonNull : (applied.after as Prisma.InputJsonValue),
      },
    });
    if (action.runId) void markAiRunAccepted(action.runId, true);
    runAfterResponse(() => track(userId, "ai_output_accepted", { projectId: action.projectId, properties: { tool: action.tool, via: "approve" } }));
    return card(updated);
  } catch (error) {
    await prisma.assistantAction.update({ where: { id: action.id }, data: { status: "PROPOSED" } });
    if (error instanceof ToolInputError) throw new ActionError(error.message);
    throw error;
  }
}

export async function rejectAction(userId: string, actionId: string) {
  const { action } = await loadAction(userId, actionId);
  if (action.status !== "PROPOSED") throw new ActionError("Only proposals can be rejected.", 409);
  await claim(action.id, "PROPOSED", "REJECTED");
  return card({ ...action, status: "REJECTED" });
}

export async function undoAction(userId: string, actionId: string) {
  const { action, tool, ctx } = await loadAction(userId, actionId);
  if (action.status !== "APPLIED" || !tool.undo) throw new ActionError("Only applied changes can be undone.", 409);
  await claim(action.id, "APPLIED", "UNDOING");
  try {
    await tool.undo(ctx, action.before, action.after);
    const updated = await prisma.assistantAction.update({ where: { id: action.id }, data: { status: "UNDONE" } });
    if (action.runId) {
      const stillApplied = await prisma.assistantAction.count({ where: { runId: action.runId, status: "APPLIED" } });
      if (!stillApplied) void markAiRunAccepted(action.runId, false);
    }
    runAfterResponse(() => track(userId, "assistant_action_undone", { projectId: action.projectId, properties: { tool: action.tool } }));
    return card(updated);
  } catch (error) {
    await prisma.assistantAction.update({ where: { id: action.id }, data: { status: "APPLIED" } });
    throw error;
  }
}

export async function loadActionCards(userId: string, actionIds: string[]) {
  if (!actionIds.length) return new Map<string, ActionCard>();
  const actions = await prisma.assistantAction.findMany({
    where: { userId, id: { in: actionIds } },
    select: { id: true, tool: true, status: true, summary: true },
  });
  return new Map(actions.map((action) => [action.id, card(action)]));
}
