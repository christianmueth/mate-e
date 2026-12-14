"use client";
import { useState } from "react";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import { promptDialog } from "@/components/AppDialog";

export default function RegenerateDeckButton({ deckId }: { deckId: string }) {
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  async function onClick() {
    if (busy) return;
    const answer = await promptDialog({
      title: "Refresh workspace",
      label: "How many new items should Mate-E add? (5 to 50)",
      defaultValue: "12",
      inputType: "number",
      min: 5,
      max: 50,
      confirmLabel: "Add items",
      validate: (value) => {
        const number = Number(value);
        return Number.isInteger(number) && number >= 5 && number <= 50 ? null : "Enter a whole number from 5 to 50.";
      },
    });
    if (answer === null) return;
    const count = Number(answer);

    setBusy(true);
    const t = toast.loading("Refreshing workspace guidance...");
    try {
      const res = await fetch(`/api/deck/${deckId}/regenerate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ count, temperature: 0.2, append: false }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "Failed");
      toast.success(`Added ${json.added} new workspace items`);
      router.refresh();
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : "Could not refresh workspace guidance");
    } finally {
      toast.dismiss(t); setBusy(false);
    }
  }

  return (
    <button className="text-sm px-3 py-1.5 rounded border" onClick={onClick} disabled={busy}>
      {busy ? "Refreshing..." : "Refresh workspace"}
    </button>
  );
}
