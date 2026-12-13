import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { track } from "@/lib/analytics";
import { cleanMemoryContent, isMemoryKind } from "@/lib/projectMemory";
import { getRouteUserId, unauthorizedResponse } from "@/lib/routeUser";
import { memorySelect, toMemoryItem } from "@/lib/memoryApi";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// PATCH /api/memory/:id — edit { content?, kind? }, or { restore: true } to undo a delete.
export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const userId = await getRouteUserId();
    if (!userId) return unauthorizedResponse();
    const { id } = await context.params;
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const existing = await prisma.projectMemory.findFirst({ where: { id, userId }, select: { id: true, deletedAt: true, projectId: true } });
    if (!existing) return NextResponse.json({ ok: false, error: "Not found." }, { status: 404 });

    const data: { content?: string; kind?: string; deletedAt?: null } = {};
    if (body.restore === true) data.deletedAt = null;
    else if (existing.deletedAt) return NextResponse.json({ ok: false, error: "Not found." }, { status: 404 });
    if (body.content !== undefined) {
      const content = cleanMemoryContent(body.content);
      if (!content) return NextResponse.json({ ok: false, error: "Memory can't be empty. Delete it instead." }, { status: 400 });
      data.content = content;
    }
    if (body.kind !== undefined) {
      if (!isMemoryKind(body.kind)) return NextResponse.json({ ok: false, error: "Unknown kind." }, { status: 400 });
      data.kind = body.kind;
    }
    const item = await prisma.projectMemory.update({ where: { id }, data, select: memorySelect });
    void track(userId, "memory_edited", { projectId: existing.projectId, properties: { action: body.restore === true ? "restored" : "edited" } }).catch(() => undefined);
    return NextResponse.json({ ok: true, item: toMemoryItem(item) });
  } catch (error) {
    console.error("[Memory] PATCH failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to update that." }, { status: 500 });
  }
}

// DELETE /api/memory/:id — forget an item (soft delete, so it can be restored).
export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const userId = await getRouteUserId();
    if (!userId) return unauthorizedResponse();
    const { id } = await context.params;
    const result = await prisma.projectMemory.updateMany({ where: { id, userId, deletedAt: null }, data: { deletedAt: new Date() } });
    if (!result.count) return NextResponse.json({ ok: false, error: "Not found." }, { status: 404 });
    void track(userId, "memory_edited", { properties: { action: "deleted" } }).catch(() => undefined);
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[Memory] DELETE failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to delete that." }, { status: 500 });
  }
}
