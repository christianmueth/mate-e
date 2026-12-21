"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { trackClientEvent } from "@/lib/clientAnalytics";

type BillingActionsProps = {
  checkoutConfigured: boolean;
  portalConfigured: boolean;
  isPremium: boolean;
  hasCustomer: boolean;
  /** Yearly billing is offered (STRIPE_PREMIUM_ANNUAL_PRICE_ID is set). */
  annualConfigured?: boolean;
  /** Formatted prices for the interval toggle, e.g. { month: "$7.99/month", year: "$79/year" }. */
  priceLabels?: { month?: string; year?: string };
  /** e.g. "Save 18%" */
  annualSavings?: string | null;
  /** Show the Upgrade button (default true). */
  showUpgrade?: boolean;
  /** Stretch the buttons to the card width. */
  fullWidth?: boolean;
  /** Monthly upgrade only, no billing-period toggle. */
  compactUpgrade?: boolean;
  /** Text for the Stripe portal button. */
  portalLabel?: string;
};

export default function BillingActions({
  checkoutConfigured,
  portalConfigured,
  isPremium,
  hasCustomer,
  annualConfigured = false,
  priceLabels = {},
  annualSavings = null,
  showUpgrade = true,
  fullWidth = false,
  compactUpgrade = false,
  portalLabel = "Manage subscription",
}: BillingActionsProps) {
  const [pendingAction, setPendingAction] = useState<"checkout" | "portal" | null>(null);
  const [interval, setBillingInterval] = useState<"month" | "year">(annualConfigured && !compactUpgrade ? "year" : "month");
  const [isPending, startTransition] = useTransition();

  function launch(endpoint: string, action: "checkout" | "portal", fallbackMessage: string, body?: Record<string, unknown>) {
    if (!checkoutConfigured && action === "checkout") {
      toast.error("Stripe checkout is not configured yet.");
      return;
    }

    if (!portalConfigured && action === "portal") {
      toast.error("The billing portal is not configured yet.");
      return;
    }

    startTransition(async () => {
      setPendingAction(action);

      try {
        const response = await fetch(endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify(body ?? {}),
        });
        const payload = (await response.json().catch(() => null)) as
          | { ok?: boolean; error?: string; url?: string }
          | null;

        if (!response.ok || !payload?.url) {
          throw new Error(payload?.error || fallbackMessage);
        }

        window.location.assign(payload.url);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : fallbackMessage);
      } finally {
        setPendingAction(null);
      }
    });
  }

  return (
    <div className={`flex flex-col gap-3 ${fullWidth ? "items-stretch" : ""}`}>
      {showUpgrade && !isPremium && annualConfigured && !compactUpgrade ? (
        <div role="radiogroup" aria-label="Billing period" className={`inline-flex w-fit rounded-full border border-teal-100 bg-teal-50/60 p-1 text-sm ${fullWidth ? "self-center" : ""}`}>
          {(["month", "year"] as const).map((value) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={interval === value}
              onClick={() => setBillingInterval(value)}
              className={interval === value ? "rounded-full bg-white px-4 py-1.5 font-medium text-slate-950 shadow-sm" : "rounded-full px-4 py-1.5 text-slate-600 hover:text-slate-900"}
            >
              {value === "month" ? "Monthly" : "Yearly"}
              {value === "year" && annualSavings ? <span className="ml-1.5 text-xs font-medium text-teal-700">{annualSavings}</span> : null}
            </button>
          ))}
        </div>
      ) : null}
      <div className={fullWidth ? "flex flex-col gap-3" : "flex flex-wrap gap-3"}>
      {showUpgrade && !isPremium ? (
        <button
          type="button"
          onClick={() => {
            trackClientEvent("upgrade_clicked", { source: "billing_page", interval });
            launch("/api/billing/checkout", "checkout", "Unable to start checkout.", { interval });
          }}
          disabled={isPending || !checkoutConfigured}
          className="rounded-full bg-teal-600 px-6 py-3 text-sm font-medium text-white shadow-sm transition hover:bg-teal-700 disabled:cursor-not-allowed disabled:bg-slate-300"
        >
          {pendingAction === "checkout" ? "Opening checkout…" : compactUpgrade ? "Upgrade to Premium" : `Upgrade to Premium${priceLabels[interval] ? ` · ${priceLabels[interval]}` : ""}`}
        </button>
      ) : null}

      {(isPremium || hasCustomer) ? (
        <button
          type="button"
          onClick={() => launch("/api/billing/portal", "portal", "Unable to open the billing portal.")}
          disabled={isPending || !portalConfigured}
          className="rounded-full border border-teal-200 bg-white px-6 py-3 text-sm font-medium text-teal-900 transition hover:bg-teal-50 disabled:cursor-not-allowed disabled:bg-slate-100"
        >
          {pendingAction === "portal" ? "Opening billing portal…" : portalLabel}
        </button>
      ) : null}
      </div>
    </div>
  );
}
