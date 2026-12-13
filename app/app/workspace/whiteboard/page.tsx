import Link from "next/link";
import CaptureLibrary from "@/components/CaptureLibrary";
import CreateForm from "@/components/CreateForm";
import WorkspaceSectionNav from "@/components/WorkspaceSectionNav";
import WorkspaceWhiteboard from "@/components/WorkspaceWhiteboard";
import { getCurrentProjectFrame } from "@/lib/currentProject";

export const dynamic = "force-dynamic";

export default async function WorkspaceWhiteboardPage() {
  const { projectId, isFirstProject, projectName } = await getCurrentProjectFrame();

  return (
    <div className="mx-auto flex max-w-[1400px] flex-col gap-5 p-4 md:p-6">
      <WorkspaceSectionNav currentPath="/app/workspace/whiteboard" projectName={projectName} />

      <div className="flex items-end justify-between gap-4 px-1">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-emerald-700">Capture</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight text-slate-950">Drop anything here.</h1>
        </div>
        <Link
          href="/app/workspace"
          className="rounded-full border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-950"
        >
          Back to Do
        </Link>
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <section className="rounded-[1.5rem] border border-slate-200 bg-white p-5 shadow-sm md:p-6">
          <h2 className="text-sm font-semibold text-slate-950">New capture</h2>
          <p className="mt-1 text-sm text-slate-600">Paste notes, write, or upload a file. Mate-E turns it into a briefing you can come back to.</p>
          <div className="mt-4">
            <CreateForm defaultGenerationMode="notes" lockedGenerationMode="notes" currentProjectName={projectName} />
          </div>
        </section>
        <aside className="rounded-[1.5rem] border border-slate-200 bg-white p-5 shadow-sm">
          <CaptureLibrary />
        </aside>
      </div>

      <div className="px-1">
        <h2 className="text-sm font-semibold text-slate-950">Board</h2>
        <p className="text-sm text-slate-600">Sketch, arrange notes and images, or ask the assistant to organize it.</p>
      </div>
      <WorkspaceWhiteboard key={projectId ?? "none"} projectId={projectId} ownsLegacyBoard={isFirstProject} />
    </div>
  );
}
