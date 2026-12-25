/** Google OAuth scopes Mate-E asks for (safe to import in the browser). */
export const CALENDAR_READONLY_SCOPE = "https://www.googleapis.com/auth/calendar.readonly";
/** Create, change and delete events (two-way sync). */
export const CALENDAR_EVENTS_SCOPE = "https://www.googleapis.com/auth/calendar.events";
/** What Mate-E asks Google for: read calendars, and read and write events. */
export const CALENDAR_SCOPES = [CALENDAR_READONLY_SCOPE, CALENDAR_EVENTS_SCOPE];
/** Read mail, to notice replies to follow-ups and summarize their threads (Google "restricted" scope). */
export const GMAIL_READONLY_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";
/**
 * Send email the user reviewed when they press Send or schedule it, and the kinds of email
 * Autopilot writes that the user allowed it to send in its settings (all off by default) (Google
 * "sensitive" scope). It can't read, create or change drafts.
 */
export const GMAIL_SEND_SCOPE = "https://www.googleapis.com/auth/gmail.send";
/** What Mate-E asked for before gmail.send. No longer requested; connections that still hold it can send with it. */
export const LEGACY_GMAIL_COMPOSE_SCOPE = "https://www.googleapis.com/auth/gmail.compose";
export const GMAIL_SCOPES = [GMAIL_READONLY_SCOPE, GMAIL_SEND_SCOPE];
