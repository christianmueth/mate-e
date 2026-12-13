"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { clearLocalProjectState } from "@/lib/workspaceContext";

type ProjectSummary = {
  id: string;
  title: string;
  openTaskCount: number;
  active: boolean;
};

/** Project name with a menu to switch, create and rename projects. */
export default function ProjectSwitcher({ projectName }: { projectName: string }) {
  const router = useRouter();
  const menuRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [renaming, setRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState(projectName);

  useEffect(() => setRenameValue(projectName), [projectName]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void fetch("/api/projects", { cache: "no-store" })
      .then((response) => response.json())
      .then((data: { ok?: boolean; projects?: ProjectSummary[] }) => {
        if (!cancelled && data.ok) setProjects(data.projects || []);
      })
      .catch(() => !cancelled && toast.error("Couldn't load your projects."));

    function onPointerDown(event: PointerEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      cancelled = true;
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  async function send(url: string, method: string, body: unknown, failure: string) {
    setBusy(true);
    try {
      const response = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!response.ok || !data?.ok) throw new Error(data?.error || failure);
      return true;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : failure);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function switchTo(project: ProjectSummary) {
    if (project.active) return setOpen(false);
    if (await send(`/api/projects/${project.id}`, "PATCH", { active: true }, "Couldn't switch projects.")) {
      setOpen(false);
      reloadIntoActiveProject();
    }
  }

  async function createNew(event: React.FormEvent) {
    event.preventDefault();
    const title = newTitle.trim();
    if (!title) return;
    if (await send("/api/projects", "POST", { title, activate: true }, "Couldn't create the project.")) {
      setNewTitle("");
      setOpen(false);
      setProjects(null);
      reloadIntoActiveProject();
    }
  }

  /**
   * Full reload after a switch: panels that loaded data on mount (assistant, tasks,
   * calendar, board, captures) would otherwise keep showing the previous project.
   */
  function reloadIntoActiveProject() {
    clearLocalProjectState();
    window.location.assign(window.location.pathname);
  }

  async function rename(event: React.FormEvent) {
    event.preventDefault();
    const active = projects?.find((project) => project.active);
    const title = renameValue.trim();
    if (!active || !title || title === active.title) return setRenaming(false);
    if (await send(`/api/projects/${active.id}`, "PATCH", { title }, "Couldn't rename the project.")) {
      setRenaming(false);
      setProjects(null);
      router.refresh();
    }
  }

  return (
    <div ref={menuRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-haspopup="menu"
        aria-expanded={open}
        className="group flex items-center gap-2 rounded-xl text-left text-2xl font-semibold tracking-tight text-slate-950 hover:text-slate-700"
      >
        <span>{projectName}</span>
        <span aria-hidden className="text-base text-slate-400 transition group-hover:text-slate-600">{open ? "▴" : "▾"}</span>
        <span className="sr-only">Switch project</span>
      </button>

      {open ? (
        <div role="menu" className="absolute left-0 z-40 mt-2 w-[min(22rem,calc(100vw-3rem))] rounded-2xl border border-slate-200 bg-white p-2 shadow-xl">
          <p className="px-3 pb-1 pt-2 text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">Your projects</p>
          {projects === null ? (
            <p className="px-3 py-2 text-sm text-slate-500">Loading…</p>
          ) : (
            <ul className="max-h-72 overflow-y-auto">
              {projects.map((project) => (
                <li key={project.id}>
                  <button
                    type="button"
                    role="menuitemradio"
                    aria-checked={project.active}
                    disabled={busy}
                    onClick={() => void switchTo(project)}
                    className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm ${project.active ? "bg-cyan-50 font-semibold text-cyan-950" : "text-slate-800 hover:bg-slate-50"}`}
                  >
                    <span className="truncate">{project.title}</span>
                    <span className="shrink-0 text-xs font-normal text-slate-500">
                      {project.active ? "Current" : `${project.openTaskCount} open`}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          {projects?.some((project) => project.active) ? (
            renaming ? (
              <form onSubmit={(event) => void rename(event)} className="mt-1 flex gap-2 border-t border-slate-100 px-2 pt-2">
                <input
                  autoFocus
                  value={renameValue}
                  onChange={(event) => setRenameValue(event.target.value)}
                  maxLength={160}
                  aria-label="Project name"
                  className="min-w-0 flex-1 rounded-lg border border-slate-300 px-2 py-1.5 text-sm outline-none focus:border-slate-900"
                />
                <button type="submit" disabled={busy} className="rounded-lg bg-slate-950 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-60">Save</button>
              </form>
            ) : (
              <button type="button" onClick={() => setRenaming(true)} className="mt-1 w-full rounded-xl border-t border-slate-100 px-3 py-2 text-left text-sm text-slate-600 hover:bg-slate-50">
                Rename current project
              </button>
            )
          ) : null}

          <form onSubmit={(event) => void createNew(event)} className="mt-1 flex gap-2 border-t border-slate-100 px-2 pb-1 pt-2">
            <input
              value={newTitle}
              onChange={(event) => setNewTitle(event.target.value)}
              placeholder="New project name"
              maxLength={160}
              aria-label="New project name"
              className="min-w-0 flex-1 rounded-lg border border-slate-300 px-2 py-1.5 text-sm outline-none focus:border-slate-900"
            />
            <button type="submit" disabled={busy || !newTitle.trim()} className="rounded-lg bg-slate-950 px-3 py-1.5 text-sm font-medium text-white disabled:bg-slate-300">Create</button>
          </form>
        </div>
      ) : null}
    </div>
  );
}
