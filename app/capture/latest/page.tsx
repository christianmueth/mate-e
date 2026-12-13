import CaptureViewClient from "@/components/CaptureViewClient";

export const dynamic = "force-dynamic";

// Shows the capture just generated in this tab (read from sessionStorage).
export default function LatestCapturePage() {
  return <CaptureViewClient initialBriefing={null} />;
}
