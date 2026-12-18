import { prisma } from "@/lib/db";

/**
 * Reply alerts, inside Mate-E only: when someone the user is waiting on writes back, the reply
 * shows in the Do page's Email card, as a count in the top bar, and once as a notice
 * (components/RepliesBadge). Gmail is checked every 15 minutes (cron) and whenever the Do page
 * opens or the user presses Check now. No email is sent about an email.
 */

/** How many replies are waiting to be looked at in Mate-E (the badge in the top bar). */
export async function unseenReplyCount(userId: string) {
  return prisma.followUp.count({ where: unseenReplyWhere(userId) });
}

function unseenReplyWhere(userId: string) {
  return {
    userId, deletedAt: null, status: "REPLIED", replySource: "gmail", replySeenAt: null,
    repliedAt: { gte: new Date(Date.now() - 14 * 86_400_000) },
    task: { deletedAt: null },
  };
}

/** The newest unseen replies, for the in-app notice ("Dana replied about …"). */
export async function latestUnseenReplies(userId: string, take = 5) {
  const items = await prisma.followUp.findMany({
    where: unseenReplyWhere(userId),
    orderBy: { repliedAt: "desc" },
    take,
    select: { id: true, contactName: true, replyKind: true, task: { select: { title: true } } },
  });
  return items.map((item) => ({ id: item.id, contactName: item.contactName, kind: item.replyKind, taskTitle: item.task.title }));
}
