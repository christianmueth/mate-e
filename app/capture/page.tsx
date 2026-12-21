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
          <h2 className="text-sm font-semibold text-slate-950">New capture briefing</h2>
          <p className="mt-1 text-sm text-slate-600">Paste notes, write, or upload a file. Mate-E turns it into a capture briefing you can come back to.</p>
          <div className="mt-4">
            <CreateForm defaultGenerationMode="notes" lockedGenerationMode="notes" currentProjectName={projectName} />
          </div>
        </section>
        <aside className="ai-card rounded-[1.5rem] border border-slate-200 bg-white p-5 shadow-sm">
          <CaptureLibrary />
        </aside>
      </div>

      <div className="px-1">
        <h2 className="text-sm font-semibold text-slate-950">Board</h2>
        <p className="text-sm text-slate-600">Sketch, arrange notes and images, or ask the assistant to organize it.</p>
      </div>
      {/* The board has its own drag and drawing controls, so the button effects stay out of it. */}
      <div className="ai-quiet">
        <WorkspaceWhiteboard key={projectId ?? "none"} projectId={projectId} ownsLegacyBoard={isFirstProject} />
      </div>
    </AiSurface>
  );
}
