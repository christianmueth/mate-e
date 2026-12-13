import { getCurrentProjectFrame } from "@/lib/currentProject";
import WorkspaceSectionNav from "@/components/WorkspaceSectionNav";
import PlanBuilder from "@/components/PlanBuilder";

export const dynamic = "force-dynamic";

export default async function WorkspaceOperationsPage({
  searchParams,
}: {
  searchParams: Promise<{ objective?: string; sourceMaterial?: string; deadline?: string; task?: string; draft?: string; goal?: string }>;
}) {
  const resolvedSearchParams = await searchParams;
  const { projectName } = await getCurrentProjectFrame();

  return (
    <div className="mx-auto flex max-w-[92rem] flex-col gap-6 p-6 pb-20 xl:px-8">
      <WorkspaceSectionNav currentPath="/plan" projectName={projectName} />
      <PlanBuilder
        initialObjective={normalizeSearchValue(resolvedSearchParams.objective, 600)}
        initialNotes={normalizeSearchValue(resolvedSearchParams.sourceMaterial, 3000)}
        initialDeadline={normalizeSearchValue(resolvedSearchParams.deadline, 10)}
        autoStart={Boolean(resolvedSearchParams.objective?.trim())}
        focusTaskId={normalizeSearchValue(resolvedSearchParams.task, 64)}
        handoffDraftId={normalizeSearchValue(resolvedSearchParams.draft, 32)}
        goalId={normalizeSearchValue(resolvedSearchParams.goal, 64)}
      />
    </div>
  );
}

function normalizeSearchValue(value: string | undefined, maxLength: number) {
  if (!value) return "";
  return value.trim().slice(0, maxLength);
}
