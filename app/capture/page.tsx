import AiSurface from "@/components/AiSurface";
import CaptureLibrary from "@/components/CaptureLibrary";
import CreateForm from "@/components/CreateForm";
import WorkspaceSectionNav from "@/components/WorkspaceSectionNav";
import WorkspaceWhiteboard from "@/components/WorkspaceWhiteboard";
import { getCurrentProjectFrame } from "@/lib/currentProject";

export const dynamic = "force-dynamic";

export default async function WorkspaceWhiteboardPage() {
  const { projectId, isFirstProject, projectName } = await getCurrentProjectFrame();

  return (
    <AiSurface className="ai-stagger mx-auto flex max-w-[1400px] flex-col gap-5 p-4 md:p-6">
      <WorkspaceSectionNav currentPath="/capture" projectName={projectName} />

      <div className="px-1">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-emerald-700">Capture</p>
        <h1 className="ai-title mt-1 w-fit text-3xl font-semibold tracking-tight">Drop anything here.</h1>
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <section className="ai-card rounded-[1.5rem] border border-slate-200 bg-white p-5 shadow-sm md:p-6">
          <CreateForm defaultGenerationMode="notes" lockedGenerationMode="notes" currentProjectName={projectName} />
        </section>
        <aside className="ai-card rounded-[1.5rem] border border-slate-200 bg-white p-5 shadow-sm">
          <CaptureLibrary />
        </aside>
      </div>

      <div className="px-1">
        <h2 className="ai-title w-fit text-xl font-semibold tracking-tight">Board</h2>
        <p className="mt-0.5 text-sm text-slate-600">Sketch, arrange notes and images, or ask Mate-E to organize it.</p>
      </div>
      <WorkspaceWhiteboard key={projectId ?? "none"} projectId={projectId} ownsLegacyBoard={isFirstProject} />
    </AiSurface>
  );
}
