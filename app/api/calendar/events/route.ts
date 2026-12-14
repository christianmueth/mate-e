import { auth, currentUser } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { prisma, safeUpsertUser } from "@/lib/db";
import { parseCalendarEvent } from "@/lib/calendarEventInput";
import { getActiveWorkspaceProject } from "@/lib/activeWorkspaceProject";
import { syncGoogleSoon } from "@/lib/googleCalendarSync";
import { conflictResponse } from "@/lib/eventConflicts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const eventSelect = {
  id: true,
  title: true,
  description: true,
  startsAt: true,
  endsAt: true,
  timezone: true,
  recurrence: true,
  recurrenceUntil: true,
  reminderMinutes: true,
  taskId: true,
  outcomes: true,
  projectId: true,
  allDay: true,
  externalSource: true,
  externalUrl: true,
  task: { select: { id: true, title: true, status: true, dueAt: true } },
} as const;

export async function GET() {
  try {
    const user = await getUser();
    if (!user) return unauthorized();

    // One calendar for all projects: your time is shared, so every event is returned with
    // its project, and the client filters to "This project" when asked.
    const project = await getActiveWorkspaceProject(user.id);
    const [events, tasks, projects] = await Promise.all([
      prisma.calendarEvent.findMany({
        where: { userId: user.id, deletedAt: null },
        orderBy: { startsAt: "asc" },
        select: eventSelect,
        take: 2000,
      }),
      prisma.planTask.findMany({
        where: { userId: user.id, projectId: project.id, deletedAt: null, parentId: null },
        orderBy: [{ status: "asc" }, { dueAt: { sort: "asc", nulls: "last" } }, { position: "asc" }],
        select: { id: true, title: true, description: true, status: true, dueAt: true, estimateMinutes: true, parentId: true },
      }),
      prisma.workspaceProject.findMany({
        where: { userId: user.id, deletedAt: null },
        orderBy: { createdAt: "asc" },
        select: { id: true, title: true },
      }),
    ]);

    return NextResponse.json({ ok: true, project, projects, events, tasks });
  } catch (error) {
    console.error("[CalendarEvents] GET failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to load your calendar." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await getUser();
    if (!user) return unauthorized();
    const body = await request.json() as Record<string, unknown>;
    const input = parseCalendarEvent(body);
    if (!input.ok) return NextResponse.json({ ok: false, error: input.error }, { status: 400 });

    const project = await getActiveWorkspaceProject(user.id);
    if (input.data.taskId) {
      const task = await prisma.planTask.findFirst({ where: { id: input.data.taskId, userId: user.id, projectId: project.id, deletedAt: null }, select: { id: true } });
      if (!task) return NextResponse.json({ ok: false, error: "Choose a goal from this project." }, { status: 400 });
    }

    if (body.allowConflict !== true) {
      const conflict = await conflictResponse(user.id, input.data.timezone, input.data.startsAt, input.data.endsAt);
      if (conflict) return conflict;
    }

    const event = await prisma.calendarEvent.create({
      data: { ...input.data, userId: user.id, projectId: project.id, reminderEmail: input.data.reminderMinutes === null ? null : user.email },
      select: eventSelect,
    });
    syncGoogleSoon(user.id);
    return NextResponse.json({ ok: true, event }, { status: 201 });
  } catch (error) {
    console.error("[CalendarEvents] POST failed:", error);
    return NextResponse.json({ ok: false, error: "Unable to create the event." }, { status: 500 });
  }
}

async function getUser() {
  const { userId: clerkUserId } = await auth();
  if (!clerkUserId) return null;
  const [user, clerkUser] = await Promise.all([
    safeUpsertUser(clerkUserId, { id: true }),
    currentUser(),
  ]);
  if (!user) return null;
  const email = clerkUser?.emailAddresses.find((address) => address.id === clerkUser.primaryEmailAddressId)?.emailAddress
    || clerkUser?.emailAddresses[0]?.emailAddress
    || null;
  return { ...user, email };
}

function unauthorized() {
  return NextResponse.json({ ok: false, error: "Sign in to manage your calendar." }, { status: 401 });
}
