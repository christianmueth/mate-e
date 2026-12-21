import AiSurface from "@/components/AiSurface";
import CaptureStudio from "@/components/CaptureStudio";
import WorkspaceSectionNav from "@/components/WorkspaceSectionNav";
import WorkspaceWhiteboard from "@/components/WorkspaceWhiteboard";
import { getCurrentProjectFrame } from "@/lib/currentProject";

export const dynamic = "force-dynamic";

export default async function WorkspaceWhiteboardPage({ searchParams }: { searchParams: Promise<{ make?: string | string[] }> }) {
  const { make } = await searchParams;
  const { projectId, isFirstProject, projectName } = await getCurrentProjectFrame();

  return (
    <AiSurface className="ai-stagger mx-auto flex max-w-[1400px] flex-col gap-5 p-4 md:p-6">
      <WorkspaceSectionNav currentPath="/capture" projectName={projectName} />

      <div className="px-1">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-emerald-700">Capture</p>
        <h1 className="ai-title mt-1 w-fit text-3xl font-semibold tracking-tight">Drop anything here.</h1>
      </div>

      <CaptureStudio initialKind={make === "presentation" ? "presentation" : "briefing"} projectName={projectName} />

      <div className="px-1">
        <h2 className="ai-title w-fit text-xl font-semibold tracking-tight">Board</h2>
        <p className="mt-0.5 text-sm text-slate-600">Sketch, arrange notes and images, or ask Mate-E to organize it.</p>
      </div>
      <WorkspaceWhiteboard key={projectId ?? "none"} projectId={projectId} ownsLegacyBoard={isFirstProject} />
    </AiSurface>
  );
}
