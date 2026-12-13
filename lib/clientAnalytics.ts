"use client";

/** Fire-and-forget product event from the browser. See CLIENT_ANALYTICS_EVENTS in lib/analytics. */
export function trackClientEvent(name: "upgrade_clicked" | "scheduling_proposal_rejected", properties?: Record<string, string | number | boolean>) {
  try {
    const body = JSON.stringify({ name, properties });
    if (typeof navigator !== "undefined" && navigator.sendBeacon) {
      navigator.sendBeacon("/api/analytics", new Blob([body], { type: "application/json" }));
      return;
    }
    void fetch("/api/analytics", { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true });
  } catch {
    // Analytics must never interrupt the user.
  }
}
