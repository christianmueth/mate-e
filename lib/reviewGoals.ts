/** Ordering shared by the weekly review card and its email. No server imports: the card uses it too. */

const ORDER: Record<string, number> = { past_target: 0, behind: 1, on_track: 2, done: 3 };

/** Goals worth reading about first (late, then slipping, on track, achieved), apart from those with nothing planned. */
export function splitReviewGoals<T extends { status: string }>(goals: T[]) {
  return {
    active: goals.filter((goal) => goal.status !== "no_events").sort((a, b) => (ORDER[a.status] ?? 9) - (ORDER[b.status] ?? 9)),
    unscheduled: goals.filter((goal) => goal.status === "no_events"),
  };
}

/** Repeated events that slipped several times become one line with a count. */
export function groupSlipped<T extends { title: string; projectTitle: string }>(slipped: T[]) {
  const groups = new Map<string, { title: string; projectTitle: string; count: number }>();
  for (const item of slipped) {
    const key = `${item.title}\n${item.projectTitle}`;
    const group = groups.get(key);
    if (group) group.count += 1;
    else groups.set(key, { title: item.title, projectTitle: item.projectTitle, count: 1 });
  }
  return [...groups.values()];
}
