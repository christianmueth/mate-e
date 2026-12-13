"use client";

import { useEffect, useRef, useState } from "react";
import {
  WORKSPACE_CONTEXT_EVENT,
  createEmptyWorkspaceContext,
  readStoredWorkspaceProjectId,
  readWorkspaceContext,
  sanitizeWorkspaceContext,
  writeStoredWorkspaceProjectId,
  writeWorkspaceContext,
  type WorkspaceContext,
} from "@/lib/workspaceContext";

const SYNC_DELAY_MS = 1200;

export default function WorkspaceContextSync() {
  const [context, setContext] = useState<WorkspaceContext>(createEmptyWorkspaceContext());
  const isHydratingRef = useRef(true);
  const lastSyncedRef = useRef<string | null>(null);
  const projectIdRef = useRef<string | null>(null);

  useEffect(() => {
    setContext(readWorkspaceContext());

    function onWorkspaceContext(event: Event) {
      const detail = "detail" in event ? (event as CustomEvent).detail : null;
      const nextContext = sanitizeWorkspaceContext(detail);
      if (nextContext) {
        setContext(nextContext);
      }
    }

    window.addEventListener(WORKSPACE_CONTEXT_EVENT, onWorkspaceContext);
    return () => window.removeEventListener(WORKSPACE_CONTEXT_EVENT, onWorkspaceContext);
  }, []);

  // Load the active project's context from the server. The local copy only wins when it
  // belongs to the same project and is newer.
  async function hydrateFromServer(isCancelled: () => boolean = () => false) {
    try {
      const response = await fetch("/api/workspace/context", { cache: "no-store" });
      if (!response.ok) return;
      const data = await safeJson(response);
      const remoteContext = sanitizeWorkspaceContext(data?.context);
      const serverProjectId = typeof data?.projectId === "string" ? data.projectId : null;
      const localContext = readWorkspaceContext();
      const sameProject = !serverProjectId || readStoredWorkspaceProjectId() === serverProjectId;

      let nextContext: WorkspaceContext;
      if (!sameProject) {
        nextContext = remoteContext ?? createEmptyWorkspaceContext();
      } else if (!remoteContext) {
        nextContext = localContext;
      } else {
        const localTime = new Date(localContext.updatedAt).getTime();
        const remoteTime = new Date(remoteContext.updatedAt).getTime();
        nextContext = remoteTime > localTime ? remoteContext : localContext;
      }

      if (isCancelled()) return;
      if (serverProjectId) {
        projectIdRef.current = serverProjectId;
        writeStoredWorkspaceProjectId(serverProjectId);
      }
      lastSyncedRef.current = serializeComparableContext(nextContext);
      if (!sameProject || serializeComparableContext(nextContext) !== serializeComparableContext(localContext)) {
        writeWorkspaceContext(nextContext);
      }
    } finally {
      isHydratingRef.current = false;
    }
  }

  useEffect(() => {
    let cancelled = false;
    void hydrateFromServer(() => cancelled);
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- hydrate once on mount
  }, []);

  useEffect(() => {
    if (isHydratingRef.current) return;

    const comparable = serializeComparableContext(context);
    if (comparable === lastSyncedRef.current) return;

    const timeout = window.setTimeout(async () => {
      try {
        const response = await fetch("/api/workspace/context", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            context,
            deckId: context.activeStudySet?.deckId || null,
            projectId: projectIdRef.current,
          }),
        });
        if (response.status === 409) {
          // Another tab switched projects: load the new project's context instead of saving.
          isHydratingRef.current = true;
          await hydrateFromServer();
          return;
        }
        if (!response.ok) return;
        lastSyncedRef.current = comparable;
      } catch {
        // Silent failure: local workspace context should continue working offline.
      }
    }, SYNC_DELAY_MS);

    return () => window.clearTimeout(timeout);
  }, [context]);

  return null;
}

async function safeJson(response: Response): Promise<{ context?: unknown; projectId?: unknown } | null> {
  try {
    const text = await response.text();
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
}

function serializeComparableContext(context: WorkspaceContext) {
  return JSON.stringify({
    ...context,
    updatedAt: null,
    whiteboardReference: context.whiteboardReference
      ? { ...context.whiteboardReference, updatedAt: null }
      : null,
    presentationReference: context.presentationReference
      ? { ...context.presentationReference, updatedAt: null }
      : null,
    uploadedAssets: context.uploadedAssets.map((asset) => ({ ...asset, updatedAt: null })),
    recentTutorInteractions: context.recentTutorInteractions.map((item) => ({
      ...item,
      createdAt: null,
    })),
  });
}