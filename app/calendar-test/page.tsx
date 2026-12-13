import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { auth } from "@clerk/nextjs/server";
import CalendarTestClient from "@/components/CalendarTestClient";
import { CALENDAR_READONLY_SCOPE, canUseCalendarTest } from "@/lib/googleCalendar";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Google Calendar connection - Mate-E", robots: { index: false, follow: false } };

/** Google Calendar integration demo (read-only), limited to the developer account. */
export default async function CalendarTestPage() {
  const { userId } = await auth();
  if (!(await canUseCalendarTest(userId))) notFound();
  return <CalendarTestClient scope={CALENDAR_READONLY_SCOPE} />;
}
