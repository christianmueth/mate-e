import Link from "next/link";
import ProjectSwitcher from "@/components/ProjectSwitcher";

const items = [
  {
    href: "/do",
    icon: "M13 3 5 13h6l-1 8 8-10h-6l1-8Z",
    label: "Do",
    matches: ["/do"],
  },
  {
    href: "/plan",
    icon: "M7 3v3m10-3v3M4 9h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z",
    label: "Plan",
    matches: ["/plan", "/plan/presentations"],
  },
  {
    href: "/capture",
    icon: "M12 4v11m0 0-4-4m4 4 4-4M5 19h14",
    label: "Capture",
    matches: ["/capture"],
  },
];

export default function WorkspaceSectionNav({
  currentPath,
  projectName,
}: {
  currentPath: string;
  projectName: string;
}) {
  return (
    <section className="ai-card rounded-[1.75rem] border border-slate-200 bg-white p-5 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">Current project</p>
      <div className="mt-3 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <h1><ProjectSwitcher projectName={projectName} /></h1>
        <nav aria-label="Workspace" className="flex w-fit gap-1 rounded-full border border-slate-200 bg-slate-50 p-1">
          {items.map((item) => {
            const active = item.matches.includes(currentPath);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={active
                  ? "ai-tab-on flex items-center gap-1.5 rounded-full bg-slate-950 px-4 py-2 text-sm font-medium text-white"
                  : "flex items-center gap-1.5 rounded-full bg-transparent px-4 py-2 text-sm font-medium text-slate-700 hover:bg-white hover:text-slate-950"
                }
              >
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4"><path d={item.icon} /></svg>
                {item.label}
              </Link>
            );
          })}
        </nav>
      </div>
    </section>
  );
}