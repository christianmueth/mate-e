import { redirect } from "next/navigation";
import { captureHref } from "@/lib/routes";

/** Old capture address: briefings now live at /briefings/<slug>, which resolves ids too. */
export default async function LegacyCapturePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(captureHref(decodeURIComponent(id)));
}
