/** Google OAuth scopes Mate-E asks for (safe to import in the browser). */
export const CALENDAR_READONLY_SCOPE = "https://www.googleapis.com/auth/calendar.readonly";
/** Create, change and delete events (two-way sync). */
export const CALENDAR_EVENTS_SCOPE = "https://www.googleapis.com/auth/calendar.events";
/** What Mate-E asks Google for: read calendars, and read and write events. */
export const CALENDAR_SCOPES = [CALENDAR_READONLY_SCOPE, CALENDAR_EVENTS_SCOPE];
