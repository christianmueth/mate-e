/** Fired on window when goals, their sessions or check-offs change, so cards reload. */
export const TASKS_CHANGED_EVENT = "mate-e:tasks-changed";

/** Opens Memory and schedules at the bottom of the Do page and scrolls to Scheduled. */
export const OPEN_SCHEDULES_EVENT = "mate-e:open-schedules";

/** Opens the assistant on the Do page in a conversation about one goal: detail { goalId, title }. */
export const DISCUSS_GOAL_EVENT = "mate-e:discuss-goal";
