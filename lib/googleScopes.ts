/** Google OAuth scopes Mate-E asks for (safe to import in the browser). */
export const CALENDAR_READONLY_SCOPE = "https://www.googleapis.com/auth/calendar.readonly";
/** Create, change and delete events (two-way sync). */
export const CALENDAR_EVENTS_SCOPE = "https://www.googleapis.com/auth/calendar.events";
/** What Mate-E asks Google for: read calendars, and read and write events. */
export const CALENDAR_SCOPES = [CALENDAR_READONLY_SCOPE, CALENDAR_EVENTS_SCOPE];
/** Read mail, to notice replies to follow-ups and summarize their threads (Google "restricted" scope). */
export const GMAIL_READONLY_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";
/** Create drafts for the user to send themselves (Google "restricted" scope). Mate-E never sends. */
export const GMAIL_COMPOSE_SCOPE = "https://www.googleapis.com/auth/gmail.compose";
export const GMAIL_SCOPES = [GMAIL_READONLY_SCOPE, GMAIL_COMPOSE_SCOPE];
