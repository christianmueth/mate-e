"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { LogoMark } from "@/components/AnimatedLogo";
import { TASKS_CHANGED_EVENT } from "@/components/goalEvents";
import type { UsageEntitlement } from "@/lib/subscriptionAccess";
import {
  additionBounds,
  boundsOf,
  buildDiagram,
  buildDrawing,
  clusterStrokes,
  findFreeSpot,
  hasFreeSpot,
  keepInside,
  organizeBoard,
  strokeBounds,
  translateAddition,
  type BoardAddition,
  type BoardItem,
  type Bounds,
  type DiagramPlan,
  type DiagramStyle,
  type DrawingElement,
  type NodeShape,
  type OrganizePlan,
} from "@/lib/boardLayout";
import {
  WORKSPACE_CONTEXT_EVENT,
  readWorkspaceContext,
  updateWorkspaceContext,
  upsertWorkspaceAsset,
  type WorkspaceContext,
} from "@/lib/workspaceContext";

async function safeJson(res: Response) {
  try {
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
}

type ToolMode = "select" | "draw" | "erase" | "pan" | "rectangle" | "arrow" | "note";
type ExportFormat = "png" | "jpeg" | "webp" | "svg";
type ResizeHandle = "nw" | "ne" | "sw" | "se";
type BoardPresetId = "concept-map" | "timeline" | "compare-contrast";

type NoteMode = "note" | DiagramStyle;
type BoardAssistResponse = {
  ok?: boolean;
  error?: string;
  entitlement?: UsageEntitlement | null;
  summary?: string;
  title?: string;
  elements?: DrawingElement[];
  style?: DiagramStyle;
  plan?: DiagramPlan | OrganizePlan;
};

type StrokePoint = { x: number; y: number };
type Stroke = { id: string; color: string; width: number; points: StrokePoint[] };
type PdfViewport = { width: number; height: number };
type PdfPageLike = {
  getViewport: (options: { scale: number }) => PdfViewport;
  render: (options: { canvasContext: CanvasRenderingContext2D; viewport: PdfViewport }) => { promise: Promise<void> };
};
type PdfDocumentLike = {
  numPages: number;
  getPage: (pageNumber: number) => Promise<PdfPageLike>;
  destroy?: () => void;
};

type BoardRectangle = {
  id: string;
  kind: "rectangle";
  x: number;
  y: number;
  width: number;
  height: number;
  color: string;
  text: string;
};

type BoardArrow = {
  id: string;
  kind: "arrow";
  start: StrokePoint;
  end: StrokePoint;
  color: string;
};

type BoardShape = BoardRectangle | BoardArrow;

type BoardNote = {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
  color: string;
  /** Mate-E diagram parts: "node" is a shape with text, "label" is free text. Absent for sticky notes. */
  variant?: "node" | "label";
  shape?: NodeShape;
  fontSize?: number;
};

type BoardImage = {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  src: string;
  name: string;
};

type DraftShape = {
  kind: "rectangle" | "arrow";
  start: StrokePoint;
  current: StrokePoint;
};

type PanState = {
  pointerId: number;
  startClient: { x: number; y: number };
  startOffset: { x: number; y: number };
};

type PinchGestureState = {
  pointerIds: [number, number];
  startDistance: number;
  anchorBoardPoint: StrokePoint;
};

type SelectionDragState = {
  pointerId: number;
  startClient: { x: number; y: number };
  strokeOrigins: Array<{ id: string; points: StrokePoint[] }>;
  noteOrigins: Array<{ id: string; x: number; y: number }>;
  imageOrigins: Array<{ id: string; x: number; y: number }>;
  shapeOrigins: Array<{ id: string; kind: BoardShape["kind"]; x?: number; y?: number; start?: StrokePoint; end?: StrokePoint }>;
};

type ResizeState =
  | {
      pointerId: number;
      kind: "note";
      noteId: string;
      handle: ResizeHandle;
      origin: { x: number; y: number; width: number; height: number };
      startClient: { x: number; y: number };
    }
  | {
      pointerId: number;
      kind: "rectangle";
      shapeId: string;
      handle: ResizeHandle;
      origin: { x: number; y: number; width: number; height: number };
      startClient: { x: number; y: number };
    }
  | {
      pointerId: number;
      kind: "image";
      imageId: string;
      handle: ResizeHandle;
      origin: { x: number; y: number; width: number; height: number };
      startClient: { x: number; y: number };
    }
  | {
      pointerId: number;
      kind: "arrow-start" | "arrow-end";
      shapeId: string;
      startClient: { x: number; y: number };
      originStart: StrokePoint;
      originEnd: StrokePoint;
    };

type SelectionBox = {
  pointerId: number;
  start: StrokePoint;
  current: StrokePoint;
  append: boolean;
};

type PersistedWhiteboardState = {
  strokes: Stroke[];
  shapes: BoardShape[];
  notes: BoardNote[];
  images: BoardImage[];
  annotations: string[];
  workspaceGoal: string;
  toolMode: ToolMode;
  viewportScale: number;
  viewportOffset: { x: number; y: number };
};

type RemoteBoardSummary = {
  boardId: string;
  boardName: string;
  savedAt: string;
};

type WhiteboardStateResponse = {
  ok: boolean;
  boards?: RemoteBoardSummary[];
  snapshot?: PersistedWhiteboardState | null;
  savedAt?: string | null;
  boardId?: string | null;
  boardName?: string | null;
  deletedCount?: number;
  error?: string;
};

const CANVAS_WIDTH = 2400;
const CANVAS_HEIGHT = 1600;
const WHITEBOARD_STORAGE_KEY = "mate-e:workspace-whiteboard-v4";
const LEGACY_WHITEBOARD_STORAGE_KEY = "quickstud:workspace-whiteboard-v4";
const DEFAULT_NOTE_COLOR = "#FEF3C7";
const COLOR_SWATCHES = ["#0f172a", "#0284c7", "#0f766e", "#7c3aed", "#dc2626", "#d97706"];
const NOTE_COLOR_SWATCHES = ["#FEF3C7", "#DBEAFE", "#DCFCE7", "#FCE7F3", "#FDE68A", "#E9D5FF"];
const DEFAULT_NOTE_WIDTH = 180;
const DEFAULT_NOTE_HEIGHT = 120;
const MIN_NOTE_WIDTH = 140;
const MIN_NOTE_HEIGHT = 90;
const MIN_RECT_WIDTH = 8;
const MIN_RECT_HEIGHT = 8;
const DEFAULT_BOARD_IMAGE_WIDTH = 320;
const DEFAULT_BOARD_IMAGE_HEIGHT = 220;
const MIN_BOARD_IMAGE_WIDTH = 96;
// Pasted and uploaded images are re-encoded so a full screenshot fits in browser storage and in a cloud save.
const MAX_STORED_IMAGE_SIDE = 1600;
const MAX_STORED_IMAGE_BYTES = 900_000;
const KEEP_ORIGINAL_IMAGE_BYTES = 350_000;
const MIN_BOARD_IMAGE_HEIGHT = 72;
const HISTORY_LIMIT = 40;
const MIN_ZOOM = 0.3;
const DEFAULT_BOARD_NAME = "Capture board";

const BOARD_PRESETS: Array<{
  id: BoardPresetId;
  label: string;
  description: string;
  create: () => Pick<PersistedWhiteboardState, "notes" | "shapes" | "annotations" | "workspaceGoal">;
}> = [
  {
    id: "concept-map",
    label: "Concept map",
    description: "Central concept with surrounding supporting ideas.",
    create: () => ({
      workspaceGoal: "Explain the central idea and its supporting concepts.",
      annotations: ["Use the center note for the main topic and the outer notes for key ideas."],
      notes: [
        createNote("Main concept", 380, 210, "#DBEAFE", 200, 124),
        createNote("Key idea 1", 120, 90, DEFAULT_NOTE_COLOR),
        createNote("Key idea 2", 650, 90, DEFAULT_NOTE_COLOR),
        createNote("Evidence", 120, 360, "#FCE7F3"),
        createNote("Example", 650, 360, "#DCFCE7"),
      ],
      shapes: [
        createArrow({ x: 300, y: 150 }, { x: 390, y: 230 }),
        createArrow({ x: 660, y: 150 }, { x: 570, y: 230 }),
        createArrow({ x: 300, y: 410 }, { x: 390, y: 330 }),
        createArrow({ x: 660, y: 410 }, { x: 570, y: 330 }),
      ],
    }),
  },
  {
    id: "timeline",
    label: "Timeline",
    description: "Lay out events or steps across a sequence.",
    create: () => ({
      workspaceGoal: "Organize the sequence from first step to final outcome.",
      annotations: ["Move each note as needed and add arrows for branching."],
      notes: [
        createNote("Start", 40, 200, "#DBEAFE", 150, 104),
        createNote("Step 2", 250, 200, DEFAULT_NOTE_COLOR, 150, 104),
        createNote("Step 3", 460, 200, DEFAULT_NOTE_COLOR, 150, 104),
        createNote("Result", 670, 200, "#DCFCE7", 150, 104),
      ],
      shapes: [
        createArrow({ x: 190, y: 252 }, { x: 250, y: 252 }),
        createArrow({ x: 400, y: 252 }, { x: 460, y: 252 }),
        createArrow({ x: 610, y: 252 }, { x: 670, y: 252 }),
      ],
    }),
  },
  {
    id: "compare-contrast",
    label: "Compare/contrast",
    description: "Two columns with a shared bridge between them.",
    create: () => ({
      workspaceGoal: "Compare two ideas and surface the most important differences.",
      annotations: ["Put shared ground in the center and contrasting details on each side."],
      notes: [
        createNote("Idea A", 70, 80, "#FCE7F3", 220, 120),
        createNote("Idea B", 670, 80, "#DBEAFE", 220, 120),
        createNote("Shared criteria", 350, 210, DEFAULT_NOTE_COLOR, 260, 124),
        createNote("Distinct features", 70, 380, "#FDE68A", 220, 120),
        createNote("Distinct features", 670, 380, "#BFDBFE", 220, 120),
      ],
      shapes: [
        createArrow({ x: 290, y: 140 }, { x: 350, y: 260 }),
        createArrow({ x: 670, y: 140 }, { x: 610, y: 260 }),
        createArrow({ x: 290, y: 440 }, { x: 350, y: 300 }),
        createArrow({ x: 670, y: 440 }, { x: 610, y: 300 }),
      ],
    }),
  },
];

const PRESET_CONTENT = BOARD_PRESETS.map((preset) => preset.create());
const TEMPLATE_TIPS = new Set(PRESET_CONTENT.flatMap((preset) => preset.annotations));
/** Text that is only there to be replaced. */
const PLACEHOLDER_TEXTS = new Set(["", "New note", ...PRESET_CONTENT.flatMap((preset) => preset.notes.map((note) => note.text))]);

type BoardObservation = { id: string; text: string; action: string; needsAi?: boolean; run: () => void };

/**
 * projectId keys the browser's copy of the board, so each project has its own board.
 * ownsLegacyBoard: this is the user's first project, which inherits the board saved
 * before projects existed.
 */
export default function WorkspaceWhiteboard({ projectId = null, ownsLegacyBoard = false }: { projectId?: string | null; ownsLegacyBoard?: boolean } = {}) {
  const storageKey = projectId ? `${WHITEBOARD_STORAGE_KEY}:${projectId}` : WHITEBOARD_STORAGE_KEY;
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const boardViewportRef = useRef<HTMLDivElement | null>(null);
  const drawingStrokeRef = useRef<Stroke | null>(null);
  const activeCanvasPointerIdRef = useRef<number | null>(null);
  const activeTouchPointsRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchGestureRef = useRef<PinchGestureState | null>(null);
  const pdfDocumentRef = useRef<PdfDocumentLike | null>(null);
  const sourceObjectUrlRef = useRef<string | null>(null);
  const localQuotaWarnedRef = useRef(false);
  const [imageDropActive, setImageDropActive] = useState(false);
  const historyTimeoutRef = useRef<number | null>(null);
  const processedCommandRef = useRef<string | null>(null);
  const autoCollapsedForCompactRef = useRef(false);
  const undoStackRef = useRef<PersistedWhiteboardState[]>([]);
  const redoStackRef = useRef<PersistedWhiteboardState[]>([]);
  const historyBaselineRef = useRef<PersistedWhiteboardState | null>(null);
  const historySuspendRef = useRef(false);
  const pendingCheckpointRef = useRef(false);

  const [toolMode, setToolMode] = useState<ToolMode>("select");
  const [penColor, setPenColor] = useState("#0f172a");
  const [noteColor, setNoteColor] = useState(DEFAULT_NOTE_COLOR);
  const [penWidth, setPenWidth] = useState(3);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [shapes, setShapes] = useState<BoardShape[]>([]);
  const [notes, setNotes] = useState<BoardNote[]>([]);
  const [boardImages, setBoardImages] = useState<BoardImage[]>([]);
  const [annotationDraft, setAnnotationDraft] = useState("");
  const [annotations, setAnnotations] = useState<string[]>([]);
  // To-dos already sent to the goals list from this board, so they aren't offered twice.
  const [addedGoals, setAddedGoals] = useState<ReadonlySet<string>>(new Set());
  const [addingGoals, setAddingGoals] = useState(false);
  const [workspaceGoal, setWorkspaceGoal] = useState("");
  const [sourceAttachmentName, setSourceAttachmentName] = useState<string | null>(null);
  const [sourceAttachmentUrl, setSourceAttachmentUrl] = useState<string | null>(null);
  const [sourceOverlayKind, setSourceOverlayKind] = useState<"image" | "pdf" | null>(null);
  const [pdfPageCount, setPdfPageCount] = useState(0);
  const [pdfCurrentPage, setPdfCurrentPage] = useState(1);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [assistLoading, setAssistLoading] = useState<"drawing" | "from-note" | "organize" | null>(null);
  const [assistEntitlement, setAssistEntitlement] = useState<UsageEntitlement | null>(null);
  const [drawPrompt, setDrawPrompt] = useState("");
  const [noteMode, setNoteMode] = useState<NoteMode>("note");
  const [organizePrompt, setOrganizePrompt] = useState("");
  const [lastAiChange, setLastAiChange] = useState<string | null>(null);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [draftShape, setDraftShape] = useState<DraftShape | null>(null);
  const [panState, setPanState] = useState<PanState | null>(null);
  const [selectionDragState, setSelectionDragState] = useState<SelectionDragState | null>(null);
  const [resizeState, setResizeState] = useState<ResizeState | null>(null);
  const [selectionBox, setSelectionBox] = useState<SelectionBox | null>(null);
  const [viewportScale, setViewportScale] = useState(1);
  const [viewportOffset, setViewportOffset] = useState({ x: 0, y: 0 });
  const [selectedStrokeIds, setSelectedStrokeIds] = useState<string[]>([]);
  const [selectedNoteIds, setSelectedNoteIds] = useState<string[]>([]);
  const [selectedShapeIds, setSelectedShapeIds] = useState<string[]>([]);
  const [selectedImageIds, setSelectedImageIds] = useState<string[]>([]);
  const [hasHydratedLocalState, setHasHydratedLocalState] = useState(false);
  const [hasLocalSnapshot, setHasLocalSnapshot] = useState(false);
  const [remoteSyncLoading, setRemoteSyncLoading] = useState(false);
  const [hasResolvedInitialRemoteState, setHasResolvedInitialRemoteState] = useState(false);
  const [remoteSyncSaving, setRemoteSyncSaving] = useState(false);
  const [remoteSavedAt, setRemoteSavedAt] = useState<string | null>(null);
  const [remoteBoards, setRemoteBoards] = useState<RemoteBoardSummary[]>([]);
  const [activeBoardId, setActiveBoardId] = useState<string | null>(null);
  const [boardName, setBoardName] = useState(DEFAULT_BOARD_NAME);
  const [renamingBoardId, setRenamingBoardId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [showControlsPanel, setShowControlsPanel] = useState(false);
  const [showBoardsPanel, setShowBoardsPanel] = useState(false);
  const [showCopilot, setShowCopilot] = useState(false);
  const [exportingFormat, setExportingFormat] = useState<ExportFormat | null>(null);
  const [isCompactViewport, setIsCompactViewport] = useState(false);
  const [workspaceContext, setWorkspaceContext] = useState<WorkspaceContext>(() => readWorkspaceContext());

  function getBoardViewportCenter() {
    const viewport = boardViewportRef.current;
    if (!viewport) {
      return { x: CANVAS_WIDTH / 2, y: CANVAS_HEIGHT / 2 };
    }
    const rect = viewport.getBoundingClientRect();
    return {
      x: clamp((rect.width / 2 - viewportOffset.x) / viewportScale, 0, CANVAS_WIDTH),
      y: clamp((rect.height / 2 - viewportOffset.y) / viewportScale, 0, CANVAS_HEIGHT),
    };
  }

  function cancelTouchSinglePointerInteraction() {
    if (drawingStrokeRef.current) {
      const strokeId = drawingStrokeRef.current.id;
      setStrokes((current) => current.filter((stroke) => stroke.id !== strokeId));
    }
    drawingStrokeRef.current = null;
    activeCanvasPointerIdRef.current = null;
    setDraftShape(null);
    setSelectionBox(null);
    setSelectionDragState(null);
    setResizeState(null);
    setPanState(null);
  }

  function beginPinchGesture() {
    const touchEntries = [...activeTouchPointsRef.current.entries()].slice(0, 2);
    const viewport = boardViewportRef.current;
    if (touchEntries.length < 2 || !viewport) return;

    const [[firstId, firstPoint], [secondId, secondPoint]] = touchEntries;
    const rect = viewport.getBoundingClientRect();
    const midpoint = {
      x: (firstPoint.x + secondPoint.x) / 2,
      y: (firstPoint.y + secondPoint.y) / 2,
    };
    const distance = Math.hypot(secondPoint.x - firstPoint.x, secondPoint.y - firstPoint.y);
    if (distance < 12) return;

    cancelTouchSinglePointerInteraction();
    pinchGestureRef.current = {
      pointerIds: [firstId, secondId],
      startDistance: distance,
      anchorBoardPoint: {
        x: clamp((midpoint.x - rect.left - viewportOffset.x) / viewportScale, 0, CANVAS_WIDTH),
        y: clamp((midpoint.y - rect.top - viewportOffset.y) / viewportScale, 0, CANVAS_HEIGHT),
      },
    };
  }

  function updatePinchGesture() {
    const gesture = pinchGestureRef.current;
    const viewport = boardViewportRef.current;
    if (!gesture || !viewport) return false;

    const [firstId, secondId] = gesture.pointerIds;
    const firstPoint = activeTouchPointsRef.current.get(firstId);
    const secondPoint = activeTouchPointsRef.current.get(secondId);
    if (!firstPoint || !secondPoint) return false;

    const rect = viewport.getBoundingClientRect();
    const midpoint = {
      x: (firstPoint.x + secondPoint.x) / 2,
      y: (firstPoint.y + secondPoint.y) / 2,
    };
    const distance = Math.hypot(secondPoint.x - firstPoint.x, secondPoint.y - firstPoint.y);
    const nextScale = clamp(round2(viewportScale * (distance / gesture.startDistance)), MIN_ZOOM, 2.5);

    setViewportScale(nextScale);
    setViewportOffset({
      x: midpoint.x - rect.left - gesture.anchorBoardPoint.x * nextScale,
      y: midpoint.y - rect.top - gesture.anchorBoardPoint.y * nextScale,
    });

    pinchGestureRef.current = {
      ...gesture,
      startDistance: distance,
    };
    return true;
  }

  function beginTouchPan(pointerId: number, clientPoint: { x: number; y: number }) {
    setPanState({
      pointerId,
      startClient: clientPoint,
      startOffset: viewportOffset,
    });
  }

  function resumeTouchPanAfterPinch() {
    const remainingTouch = activeTouchPointsRef.current.entries().next();
    if (remainingTouch.done) return false;

    const [pointerId, point] = remainingTouch.value;
    beginTouchPan(pointerId, point);
    return true;
  }

  function currentSnapshot(): PersistedWhiteboardState {
    return {
      strokes,
      shapes,
      notes,
      images: boardImages,
      annotations,
      workspaceGoal,
      toolMode,
      viewportScale,
      viewportOffset,
    };
  }

  function syncHistoryFlags() {
    setCanUndo(undoStackRef.current.length > 0);
    setCanRedo(redoStackRef.current.length > 0);
  }

  function clearSelection() {
    setSelectedStrokeIds([]);
    setSelectedNoteIds([]);
    setSelectedShapeIds([]);
    setSelectedImageIds([]);
  }

  function applySnapshot(snapshot: PersistedWhiteboardState, options?: { preserveTool?: boolean; clearSelection?: boolean }) {
    setStrokes(Array.isArray(snapshot.strokes) ? snapshot.strokes : []);
    setShapes(Array.isArray(snapshot.shapes) ? snapshot.shapes : []);
    setNotes(Array.isArray(snapshot.notes) ? snapshot.notes : []);
    setBoardImages(Array.isArray(snapshot.images) ? snapshot.images : []);
    setAnnotations(Array.isArray(snapshot.annotations) ? snapshot.annotations.slice(0, 8) : []);
    setWorkspaceGoal(typeof snapshot.workspaceGoal === "string" ? snapshot.workspaceGoal : "");
    if (!options?.preserveTool) {
      setToolMode(isToolMode(snapshot.toolMode) ? snapshot.toolMode : "select");
    }
    setViewportScale(clamp(Number(snapshot.viewportScale) || 1, MIN_ZOOM, 2.5));
    setViewportOffset({
      x: Number(snapshot.viewportOffset?.x) || 0,
      y: Number(snapshot.viewportOffset?.y) || 0,
    });
    if (options?.clearSelection !== false) {
      clearSelection();
    }
  }

  function setHistoryBaseline(snapshot: PersistedWhiteboardState) {
    historyBaselineRef.current = cloneSnapshot(snapshot);
  }

  // Record an undo point synchronously at the start of a user edit (stroke, erase,
  // shape, note) so Undo is enabled as soon as the board changes, instead of relying
  // only on the debounced snapshot diff below.
  function pushHistoryCheckpoint() {
    if (historySuspendRef.current) return;
    if (historyTimeoutRef.current) {
      window.clearTimeout(historyTimeoutRef.current);
      historyTimeoutRef.current = null;
    }
    const before = cloneSnapshot(currentSnapshot());
    const baseline = historyBaselineRef.current;
    const pushIfNew = (snapshot: PersistedWhiteboardState) => {
      const last = undoStackRef.current[undoStackRef.current.length - 1];
      if (!last || serializeSnapshot(last) !== serializeSnapshot(snapshot)) {
        undoStackRef.current = [...undoStackRef.current, cloneSnapshot(snapshot)].slice(-HISTORY_LIMIT);
      }
    };
    // Keep any not-yet-recorded change that the cleared debounce was about to save.
    if (baseline && serializeSnapshot(baseline) !== serializeSnapshot(before)) {
      pushIfNew(baseline);
    }
    pushIfNew(before);
    setHistoryBaseline(before);
    redoStackRef.current = [];
    pendingCheckpointRef.current = true;
    syncHistoryFlags();
  }

  function restoreSnapshot(snapshot: PersistedWhiteboardState) {
    historySuspendRef.current = true;
    pendingCheckpointRef.current = false;
    if (historyTimeoutRef.current) {
      window.clearTimeout(historyTimeoutRef.current);
      historyTimeoutRef.current = null;
    }
    applySnapshot(snapshot);
    setHistoryBaseline(snapshot);
    window.setTimeout(() => {
      historySuspendRef.current = false;
    }, 0);
  }

  function createNewBoard() {
    historySuspendRef.current = true;
    setStrokes([]);
    setShapes([]);
    setNotes([]);
    setBoardImages([]);
    setAnnotations([]);
    setAnnotationDraft("");
    setWorkspaceGoal("");
    setLastAiChange(null);
    setToolMode("select");
    setViewportScale(1);
    setViewportOffset({ x: 0, y: 0 });
    clearSelection();
    setActiveBoardId(null);
    setBoardName(DEFAULT_BOARD_NAME);
    setRemoteSavedAt(null);
    undoStackRef.current = [];
    redoStackRef.current = [];
    syncHistoryFlags();
    const emptySnapshot = createEmptySnapshot();
    setHistoryBaseline(emptySnapshot);
    window.setTimeout(() => {
      historySuspendRef.current = false;
    }, 0);
  }

  useEffect(() => {
    function syncCompactViewport() {
      const compact = window.innerWidth < 1024;
      setIsCompactViewport(compact);
      if (compact && !autoCollapsedForCompactRef.current) {
        setShowControlsPanel(false);
        setShowBoardsPanel(false);
        setShowCopilot(false);
        autoCollapsedForCompactRef.current = true;
      }
    }

    syncCompactViewport();
    window.addEventListener("resize", syncCompactViewport);
    return () => {
      window.removeEventListener("resize", syncCompactViewport);
    };
  }, []);

  useEffect(() => {
    const raw =
      window.localStorage.getItem(storageKey) ??
      (ownsLegacyBoard || !projectId
        ? window.localStorage.getItem(WHITEBOARD_STORAGE_KEY) ?? window.localStorage.getItem(LEGACY_WHITEBOARD_STORAGE_KEY)
        : null);
    if (!raw) {
      setHistoryBaseline(createEmptySnapshot());
      setHasHydratedLocalState(true);
      return;
    }

    try {
      const saved = JSON.parse(raw) as Partial<PersistedWhiteboardState>;
      const snapshot = sanitizePersistedState(saved);
      applySnapshot(snapshot);
      setHistoryBaseline(snapshot);
      setHasLocalSnapshot(hasMeaningfulBoardContent(snapshot));
    } catch {
      window.localStorage.removeItem(storageKey);
      setHistoryBaseline(createEmptySnapshot());
    } finally {
      setHasHydratedLocalState(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load once per project
  }, [storageKey]);

  useEffect(() => {
    if (!hasHydratedLocalState) return;
    const snapshot = currentSnapshot();
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(snapshot));
      localQuotaWarnedRef.current = false;
    } catch {
      if (!localQuotaWarnedRef.current) {
        localQuotaWarnedRef.current = true;
        toast.warning("This board is too big to keep in this browser. Use Save to account so your images aren't lost.");
      }
    }
    if (projectId && ownsLegacyBoard) {
      // Migrated into this project's key; the shared copy would leak into new projects.
      window.localStorage.removeItem(WHITEBOARD_STORAGE_KEY);
      window.localStorage.removeItem(LEGACY_WHITEBOARD_STORAGE_KEY);
    }
    setHasLocalSnapshot(hasMeaningfulBoardContent(snapshot));
  }, [annotations, boardImages, hasHydratedLocalState, notes, shapes, strokes, toolMode, viewportOffset, viewportScale, workspaceGoal]);

  useEffect(() => {
    if (!hasHydratedLocalState) return;

    updateWorkspaceContext((currentContext) => {
      const nextAsset = sourceAttachmentName
        ? {
            id: `whiteboard:${sourceAttachmentName}`,
            kind: sourceOverlayKind || "file",
            name: sourceAttachmentName,
            source: "whiteboard" as const,
            updatedAt: new Date().toISOString(),
          }
        : null;

      return {
        ...currentContext,
        whiteboardReference: {
          boardId: activeBoardId,
          boardName: boardName.trim() || DEFAULT_BOARD_NAME,
          workspaceGoal: workspaceGoal.trim() || null,
          noteCount: notes.length,
          shapeCount: shapes.length,
          strokeCount: strokes.length,
          selectedCount: selectedStrokeIds.length + selectedNoteIds.length + selectedShapeIds.length + selectedImageIds.length,
          annotationCount: annotations.length,
          sourceAttachmentName,
          sourceOverlayKind,
          updatedAt: new Date().toISOString(),
        },
        uploadedAssets: nextAsset ? upsertWorkspaceAsset(currentContext.uploadedAssets, nextAsset) : currentContext.uploadedAssets,
      };
    });
  }, [
    activeBoardId,
    annotations.length,
    boardName,
    boardImages.length,
    hasHydratedLocalState,
    notes.length,
    selectedImageIds.length,
    selectedNoteIds.length,
    selectedShapeIds.length,
    selectedStrokeIds.length,
    shapes.length,
    sourceAttachmentName,
    sourceOverlayKind,
    strokes.length,
    workspaceGoal,
  ]);

  useEffect(() => {
    if (!hasHydratedLocalState || historySuspendRef.current) return;
    const snapshot = currentSnapshot();
    if (!historyBaselineRef.current) {
      setHistoryBaseline(snapshot);
      return;
    }
    if (serializeSnapshot(snapshot) === serializeSnapshot(historyBaselineRef.current)) return;

    if (historyTimeoutRef.current) {
      window.clearTimeout(historyTimeoutRef.current);
    }

    historyTimeoutRef.current = window.setTimeout(() => {
      const baseline = historyBaselineRef.current;
      if (!baseline) return;
      const nextSnapshot = currentSnapshot();
      if (serializeSnapshot(nextSnapshot) === serializeSnapshot(baseline)) return;
      if (pendingCheckpointRef.current) {
        // The undo point for this edit was already recorded at pointer-down.
        pendingCheckpointRef.current = false;
      } else {
        undoStackRef.current = [...undoStackRef.current, cloneSnapshot(baseline)].slice(-HISTORY_LIMIT);
        redoStackRef.current = [];
      }
      setHistoryBaseline(nextSnapshot);
      syncHistoryFlags();
    }, 220);

    return () => {
      if (historyTimeoutRef.current) {
        window.clearTimeout(historyTimeoutRef.current);
      }
    };
  }, [annotations, boardImages, hasHydratedLocalState, notes, shapes, strokes, toolMode, viewportOffset, viewportScale, workspaceGoal]);

  useEffect(() => {
    function syncWorkspaceContext(nextValue?: unknown) {
      setWorkspaceContext(nextValue ? (nextValue as WorkspaceContext) : readWorkspaceContext());
    }

    syncWorkspaceContext();

    function onWorkspaceContext(event: Event) {
      syncWorkspaceContext((event as CustomEvent).detail);
    }

    window.addEventListener(WORKSPACE_CONTEXT_EVENT, onWorkspaceContext);
    return () => {
      window.removeEventListener(WORKSPACE_CONTEXT_EVENT, onWorkspaceContext);
    };
  }, []);

  useEffect(() => {
    if (!hasHydratedLocalState) return;

    let cancelled = false;

    async function loadRemoteBoards() {
      setRemoteSyncLoading(true);
      try {
        const response = await fetch("/api/workspace/whiteboard-state", { cache: "no-store" });
        const data = (await safeJson(response)) as WhiteboardStateResponse | null;
        if (!response.ok || !data?.ok) {
          throw new Error(data?.error || "We couldn't reach your saved workspace boards.");
        }
        if (cancelled) return;
        setRemoteBoards(data.boards || []);
        setRemoteSavedAt(data.savedAt || null);
        if (data.boardId) {
          setActiveBoardId(data.boardId);
          setBoardName(data.boardName || DEFAULT_BOARD_NAME);
        }
        if (data.snapshot && !hasLocalSnapshot) {
          historySuspendRef.current = true;
          applySnapshot(sanitizePersistedState(data.snapshot));
          setHistoryBaseline(sanitizePersistedState(data.snapshot));
          window.setTimeout(() => {
            historySuspendRef.current = false;
          }, 0);
        }
      } catch (error) {
        if (!cancelled && error instanceof Error && !/Unauthorized/i.test(error.message)) {
          toast.error(error.message);
        }
      } finally {
        if (!cancelled) {
          setRemoteSyncLoading(false);
          setHasResolvedInitialRemoteState(true);
        }
      }
    }

    void loadRemoteBoards();

    return () => {
      cancelled = true;
    };
  }, [hasHydratedLocalState, hasLocalSnapshot]);

  useEffect(() => {
    if (!hasHydratedLocalState || !hasResolvedInitialRemoteState) return;

    const command = searchParams.get("whiteboardCommand");
    const prompt = searchParams.get("commandPrompt") || "";
    const commandGoal = searchParams.get("commandGoal") || "";
    const intent = searchParams.get("whiteboardIntent");
    const commandKey = `${command || ""}|${intent || ""}|${prompt}|${commandGoal}`;
    if (!command || processedCommandRef.current === commandKey) return;

    processedCommandRef.current = commandKey;
    setShowCopilot(true);
    setShowControlsPanel(false);
    setShowBoardsPanel(false);
    if (commandGoal.trim()) {
      setWorkspaceGoal(commandGoal.trim());
    }
    if (prompt.trim()) {
      setAnnotationDraft(prompt.trim());
    }

    void intent;
    let commandPromise: Promise<void> | null = null;
    // "assist" (older links) and "organize" rearrange the board; "image"/"drawing" draw.
    if (command === "assist" || command === "organize") {
      setOrganizePrompt(prompt.trim());
      setAnnotationDraft("");
      commandPromise = organizeWithMateE(prompt.trim());
    } else if (command === "image" || command === "drawing") {
      setDrawPrompt(prompt.trim());
      setAnnotationDraft("");
      commandPromise = drawWithMateE(prompt.trim());
    } else if (command === "prefill") {
      toast.success("Whiteboard prompt loaded into the assistant.");
    }

    if (commandPromise) {
      void commandPromise;
    }

    const nextParams = new URLSearchParams(searchParams.toString());
    nextParams.delete("whiteboardCommand");
    nextParams.delete("whiteboardIntent");
    nextParams.delete("commandPrompt");
    nextParams.delete("commandGoal");
    const nextHref = nextParams.toString() ? `${pathname}?${nextParams.toString()}` : pathname;
    router.replace(nextHref, { scroll: false });
  }, [hasHydratedLocalState, hasResolvedInitialRemoteState, pathname, router, searchParams]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext("2d");
    if (!context) return;

    // Transparent, so images and frames placed under the ink layer stay visible.
    context.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

    for (const stroke of strokes) {
      drawStroke(context, stroke);
    }
  }, [strokes]);

  useEffect(() => {
    function onPointerMove(event: PointerEvent) {
      if (event.pointerType === "touch" && activeTouchPointsRef.current.has(event.pointerId)) {
        activeTouchPointsRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
        if (pinchGestureRef.current && updatePinchGesture()) {
          return;
        }
      }

      if (panState && event.pointerId === panState.pointerId) {
        setViewportOffset({
          x: panState.startOffset.x + (event.clientX - panState.startClient.x),
          y: panState.startOffset.y + (event.clientY - panState.startClient.y),
        });
        return;
      }

      if (selectionDragState && event.pointerId === selectionDragState.pointerId) {
        const deltaX = (event.clientX - selectionDragState.startClient.x) / viewportScale;
        const deltaY = (event.clientY - selectionDragState.startClient.y) / viewportScale;

        setStrokes((current) => current.map((stroke) => {
          const origin = selectionDragState.strokeOrigins.find((item) => item.id === stroke.id);
          if (!origin) return stroke;
          return {
            ...stroke,
            points: origin.points.map((point) => ({
              x: clamp(point.x + deltaX, 0, CANVAS_WIDTH),
              y: clamp(point.y + deltaY, 0, CANVAS_HEIGHT),
            })),
          };
        }));

        setNotes((current) => current.map((note) => {
          const origin = selectionDragState.noteOrigins.find((item) => item.id === note.id);
          if (!origin) return note;
          return {
            ...note,
            x: clamp(origin.x + deltaX, 0, CANVAS_WIDTH - note.width),
            y: clamp(origin.y + deltaY, 0, CANVAS_HEIGHT - note.height),
          };
        }));

        setBoardImages((current) => current.map((image) => {
          const origin = selectionDragState.imageOrigins.find((item) => item.id === image.id);
          if (!origin) return image;
          return {
            ...image,
            x: clamp(origin.x + deltaX, 0, CANVAS_WIDTH - image.width),
            y: clamp(origin.y + deltaY, 0, CANVAS_HEIGHT - image.height),
          };
        }));

        setShapes((current) => current.map((shape) => {
          const origin = selectionDragState.shapeOrigins.find((item) => item.id === shape.id);
          if (!origin) return shape;
          if (shape.kind === "rectangle" && origin.kind === "rectangle") {
            return {
              ...shape,
              x: clamp((origin.x || 0) + deltaX, 0, CANVAS_WIDTH - shape.width),
              y: clamp((origin.y || 0) + deltaY, 0, CANVAS_HEIGHT - shape.height),
            };
          }
          if (shape.kind === "arrow" && origin.kind === "arrow" && origin.start && origin.end) {
            return {
              ...shape,
              start: { x: clamp(origin.start.x + deltaX, 0, CANVAS_WIDTH), y: clamp(origin.start.y + deltaY, 0, CANVAS_HEIGHT) },
              end: { x: clamp(origin.end.x + deltaX, 0, CANVAS_WIDTH), y: clamp(origin.end.y + deltaY, 0, CANVAS_HEIGHT) },
            };
          }
          return shape;
        }));
        return;
      }

      if (resizeState && event.pointerId === resizeState.pointerId) {
        const deltaX = (event.clientX - resizeState.startClient.x) / viewportScale;
        const deltaY = (event.clientY - resizeState.startClient.y) / viewportScale;

        if (resizeState.kind === "note") {
          const nextRect = resizeBox(resizeState.origin, resizeState.handle, deltaX, deltaY, MIN_NOTE_WIDTH, MIN_NOTE_HEIGHT);
          setNotes((current) => current.map((note) => note.id === resizeState.noteId ? { ...note, ...clampRectToBoard(nextRect) } : note));
          return;
        }

        if (resizeState.kind === "rectangle") {
          const nextRect = resizeBox(resizeState.origin, resizeState.handle, deltaX, deltaY, MIN_RECT_WIDTH, MIN_RECT_HEIGHT);
          setShapes((current) => current.map((shape) => shape.id === resizeState.shapeId && shape.kind === "rectangle" ? { ...shape, ...clampRectToBoard(nextRect) } : shape));
          return;
        }

        if (resizeState.kind === "image") {
          const nextRect = resizeBox(resizeState.origin, resizeState.handle, deltaX, deltaY, MIN_BOARD_IMAGE_WIDTH, MIN_BOARD_IMAGE_HEIGHT);
          setBoardImages((current) => current.map((image) => image.id === resizeState.imageId ? { ...image, ...clampRectToBoard(nextRect) } : image));
          return;
        }

        const nextPoint = {
          x: clamp(resizeState.kind === "arrow-start" ? resizeState.originStart.x + deltaX : resizeState.originEnd.x + deltaX, 0, CANVAS_WIDTH),
          y: clamp(resizeState.kind === "arrow-start" ? resizeState.originStart.y + deltaY : resizeState.originEnd.y + deltaY, 0, CANVAS_HEIGHT),
        };

        setShapes((current) => current.map((shape) => {
          if (shape.id !== resizeState.shapeId || shape.kind !== "arrow") return shape;
          return resizeState.kind === "arrow-start" ? { ...shape, start: nextPoint } : { ...shape, end: nextPoint };
        }));
        return;
      }

      if (selectionBox && event.pointerId === selectionBox.pointerId) {
        const point = getBoardPoint(event.clientX, event.clientY, boardViewportRef.current, viewportOffset, viewportScale);
        if (!point) return;
        setSelectionBox((current) => current ? { ...current, current: point } : current);
      }
    }

    function onPointerUp(event: PointerEvent) {
      if (event.pointerType === "touch") {
        activeTouchPointsRef.current.delete(event.pointerId);
        if (pinchGestureRef.current?.pointerIds.includes(event.pointerId)) {
          pinchGestureRef.current = null;
          resumeTouchPanAfterPinch();
        }
      }

      if (panState && event.pointerId === panState.pointerId) setPanState(null);
      if (selectionDragState && event.pointerId === selectionDragState.pointerId) setSelectionDragState(null);
      if (resizeState && event.pointerId === resizeState.pointerId) setResizeState(null);
      if (selectionBox && event.pointerId === selectionBox.pointerId) {
        finalizeSelectionBox(selectionBox);
        setSelectionBox(null);
      }
    }

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
    };
  }, [boardImages, panState, resizeState, selectionBox, selectionDragState, viewportOffset, viewportScale]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (target && ["INPUT", "TEXTAREA"].includes(target.tagName)) return;

      const modifier = event.metaKey || event.ctrlKey;
      if (modifier && event.key.toLowerCase() === "z") {
        event.preventDefault();
        if (event.shiftKey) {
          redoBoardState();
        } else {
          undoBoardState();
        }
        return;
      }

      if (modifier && event.key.toLowerCase() === "y") {
        event.preventDefault();
        redoBoardState();
        return;
      }

      if (event.key !== "Delete" && event.key !== "Backspace") return;
      if (!selectedStrokeIds.length && !selectedNoteIds.length && !selectedShapeIds.length && !selectedImageIds.length) return;

      event.preventDefault();
      removeSelectedItems();
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedImageIds, selectedNoteIds, selectedShapeIds, selectedStrokeIds, shapes, notes, boardImages, strokes, annotations, workspaceGoal, viewportScale, viewportOffset, toolMode]);

  useEffect(() => {
    function onPaste(event: ClipboardEvent) {
      const data = event.clipboardData;
      if (!data) return;
      const target = event.target as HTMLElement | null;
      const inTextField = Boolean(target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable));

      const files = clipboardImageFiles(data);
      const htmlImage = files.length ? null : imageSourceFromHtml(data.getData("text/html"));
      if (!files.length && !htmlImage) return;
      // Text pasted into a field stays text; an image on its own always goes to the board.
      if (inTextField && data.getData("text/plain").trim()) return;

      event.preventDefault();
      if (files.length) {
        void addBoardImages(files.map((file) => ({ file, name: pastedImageName(file) })));
      } else if (htmlImage) {
        void addBoardImageFromSource(htmlImage);
      }
    }

    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [boardImages.length, viewportOffset.x, viewportOffset.y, viewportScale]);

  useEffect(() => {
    return () => {
      if (sourceObjectUrlRef.current) URL.revokeObjectURL(sourceObjectUrlRef.current);
      pdfDocumentRef.current?.destroy?.();
      if (historyTimeoutRef.current) window.clearTimeout(historyTimeoutRef.current);
    };
  }, []);

  const boardSummary = useMemo(() => {
    const selectedCount = selectedStrokeIds.length + selectedNoteIds.length + selectedShapeIds.length + selectedImageIds.length;
    const selectionText = selectedCount ? `, ${selectedCount} selected` : "";
    return `${strokes.length} sketch stroke${strokes.length === 1 ? "" : "s"}, ${shapes.length} shape${shapes.length === 1 ? "" : "s"}, ${notes.length} note${notes.length === 1 ? "" : "s"}, ${boardImages.length} image${boardImages.length === 1 ? "" : "s"}${selectionText}`;
  }, [boardImages.length, notes.length, selectedImageIds.length, selectedNoteIds.length, selectedShapeIds.length, selectedStrokeIds.length, shapes.length, strokes.length]);

  const toolRail = [
    { mode: "select" as ToolMode, icon: "M5 3l14 8-6 1.5L10 19 5 3Z", label: "Select" },
    { mode: "draw" as ToolMode, icon: "M4 20l1-4L16 5l3 3L8 19l-4 1Z", label: "Draw" },
    { mode: "erase" as ToolMode, icon: "M8 19h12M4 14 13 5l6 6-8 8H8l-4-4v-1Z", label: "Eraser" },
    { mode: "pan" as ToolMode, icon: "M12 3v18M3 12h18M9.5 5.5 12 3l2.5 2.5M9.5 18.5 12 21l2.5-2.5M5.5 9.5 3 12l2.5 2.5M18.5 9.5 21 12l-2.5 2.5", label: "Pan" },
    { mode: "rectangle" as ToolMode, icon: "M4 6h16v12H4V6Z", label: "Rectangle" },
    { mode: "arrow" as ToolMode, icon: "M5 19 19 5m0 0h-8m8 0v8", label: "Arrow" },
    { mode: "note" as ToolMode, icon: "M5 4h14v10l-5 6H5V4Zm9 16v-6h5", label: "Sticky note" },
  ];

  const boardTransform = useMemo(
    () => `translate(${viewportOffset.x}px, ${viewportOffset.y}px) scale(${viewportScale})`,
    [viewportOffset.x, viewportOffset.y, viewportScale]
  );

  const selectionBoxRect = selectionBox ? normalizeSelectionBox(selectionBox) : null;
  const canManipulateSelection = toolMode === "select";
  const selectedCount = selectedStrokeIds.length + selectedNoteIds.length + selectedShapeIds.length + selectedImageIds.length;
  /** Notes saved beside older boards. Template tips were stored the same way and aren't shown. */
  const savedNotes = annotations.filter((text) => !TEMPLATE_TIPS.has(text));
  const recentActivity = useMemo(
    () => workspaceContext.recentTutorInteractions.slice(-2).reverse(),
    [workspaceContext.recentTutorInteractions]
  );
  function undoBoardState() {
    if (!undoStackRef.current.length) return;
    const previous = undoStackRef.current[undoStackRef.current.length - 1];
    const current = cloneSnapshot(currentSnapshot());
    undoStackRef.current = undoStackRef.current.slice(0, -1);
    redoStackRef.current = [...redoStackRef.current, current].slice(-HISTORY_LIMIT);
    syncHistoryFlags();
    restoreSnapshot(previous);
  }

  function redoBoardState() {
    if (!redoStackRef.current.length) return;
    const next = redoStackRef.current[redoStackRef.current.length - 1];
    const current = cloneSnapshot(currentSnapshot());
    redoStackRef.current = redoStackRef.current.slice(0, -1);
    undoStackRef.current = [...undoStackRef.current, current].slice(-HISTORY_LIMIT);
    syncHistoryFlags();
    restoreSnapshot(next);
  }

  function finalizeSelectionBox(box: SelectionBox) {
    const rect = normalizeSelectionBox(box);
    const selectedStrokes = strokes.filter((stroke) => rectsIntersect(rect, getStrokeBounds(stroke))).map((stroke) => stroke.id);
    const selectedNotes = notes.filter((note) => rectsIntersect(rect, { x: note.x, y: note.y, width: note.width, height: note.height })).map((note) => note.id);
    const selectedImages = boardImages.filter((image) => rectsIntersect(rect, { x: image.x, y: image.y, width: image.width, height: image.height })).map((image) => image.id);
    const selectedShapes = shapes.filter((shape) => rectsIntersect(rect, getShapeBounds(shape))).map((shape) => shape.id);
    setSelectedStrokeIds(box.append ? unionIds(selectedStrokeIds, selectedStrokes) : selectedStrokes);
    setSelectedNoteIds(box.append ? unionIds(selectedNoteIds, selectedNotes) : selectedNotes);
    setSelectedImageIds(box.append ? unionIds(selectedImageIds, selectedImages) : selectedImages);
    setSelectedShapeIds(box.append ? unionIds(selectedShapeIds, selectedShapes) : selectedShapes);
  }

  function handlePointerDown(event: React.PointerEvent<HTMLCanvasElement>) {
    if (event.pointerType === "touch") {
      activeTouchPointsRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (activeTouchPointsRef.current.size >= 2) {
        beginPinchGesture();
        return;
      }
    }

    activeCanvasPointerIdRef.current = event.pointerId;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      activeCanvasPointerIdRef.current = null;
    }

    if (toolMode === "pan") {
      setPanState({
        pointerId: event.pointerId,
        startClient: { x: event.clientX, y: event.clientY },
        startOffset: viewportOffset,
      });
      return;
    }

    const point = getBoardPoint(event.clientX, event.clientY, boardViewportRef.current, viewportOffset, viewportScale);
    if (!point) return;

    if (toolMode === "select") {
      const hitImage = findBoardImageAtPoint(boardImages, point);
      if (hitImage) {
        const nextImageIds = event.shiftKey ? toggleId(selectedImageIds, hitImage.id, true) : [hitImage.id];
        if (!event.shiftKey) {
          setSelectedStrokeIds([]);
          setSelectedNoteIds([]);
          setSelectedShapeIds([]);
        }
        setSelectedImageIds(nextImageIds);
        if (nextImageIds.includes(hitImage.id)) {
          startSelectionDrag(event.pointerId, event.clientX, event.clientY, { imageIds: nextImageIds });
        }
        return;
      }

      const hitStroke = findStrokeAtPoint(strokes, point);
      if (hitStroke) {
        const nextStrokeIds = event.shiftKey ? toggleId(selectedStrokeIds, hitStroke.id, true) : [hitStroke.id];
        if (!event.shiftKey) {
          setSelectedNoteIds([]);
          setSelectedShapeIds([]);
          setSelectedImageIds([]);
        }
        setSelectedStrokeIds(nextStrokeIds);
        if (nextStrokeIds.includes(hitStroke.id)) {
          startSelectionDrag(event.pointerId, event.clientX, event.clientY, { strokeIds: nextStrokeIds });
        }
        return;
      }

      setSelectionBox({
        pointerId: event.pointerId,
        start: point,
        current: point,
        append: event.shiftKey,
      });
      if (!event.shiftKey) clearSelection();
      return;
    }

    if (toolMode === "draw") {
      pushHistoryCheckpoint();
      const nextStroke: Stroke = { id: createStrokeId(), color: penColor, width: penWidth, points: [point] };
      drawingStrokeRef.current = nextStroke;
      setStrokes((current) => [...current, nextStroke]);
      return;
    }

    if (toolMode === "erase") {
      eraseAtPoint(point);
      return;
    }

    if (toolMode === "rectangle" || toolMode === "arrow") {
      setDraftShape({ kind: toolMode, start: point, current: point });
      return;
    }

    if (toolMode === "note") {
      const noteText = annotationDraft.trim() || "New note";
      const note = createNote(noteText, clamp(point.x, 0, CANVAS_WIDTH - DEFAULT_NOTE_WIDTH), clamp(point.y, 0, CANVAS_HEIGHT - DEFAULT_NOTE_HEIGHT), noteColor);
      pushHistoryCheckpoint();
      setNotes((current) => [...current, note]);
      setToolMode("select");
      setSelectedStrokeIds([]);
      setSelectedNoteIds([note.id]);
      setSelectedShapeIds([]);
      setSelectedImageIds([]);
      if (annotationDraft.trim()) setAnnotationDraft("");
    }
  }

  function handlePointerMove(event: React.PointerEvent<HTMLCanvasElement>) {
    if (event.pointerType === "touch" && activeTouchPointsRef.current.has(event.pointerId)) {
      activeTouchPointsRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pinchGestureRef.current && updatePinchGesture()) {
        return;
      }
    }

    if (activeCanvasPointerIdRef.current !== null && event.pointerId !== activeCanvasPointerIdRef.current) {
      return;
    }

    const point = getBoardPoint(event.clientX, event.clientY, boardViewportRef.current, viewportOffset, viewportScale);
    if (!point) return;

    if (drawingStrokeRef.current) {
      drawingStrokeRef.current = {
        ...drawingStrokeRef.current,
        points: [...drawingStrokeRef.current.points, point],
      };
      setStrokes((current) => {
        const copy = [...current];
        copy[copy.length - 1] = drawingStrokeRef.current as Stroke;
        return copy;
      });
      return;
    }

    if (toolMode === "erase") {
      eraseAtPoint(point);
      return;
    }

    if (draftShape) {
      setDraftShape({ ...draftShape, current: point });
    }
  }

  function finishPointerAction(event?: React.PointerEvent<HTMLCanvasElement>) {
    if (event?.pointerType === "touch") {
      activeTouchPointsRef.current.delete(event.pointerId);
      if (pinchGestureRef.current?.pointerIds.includes(event.pointerId)) {
        pinchGestureRef.current = null;
        activeCanvasPointerIdRef.current = null;
        drawingStrokeRef.current = null;
        resumeTouchPanAfterPinch();
        return;
      }
    }

    const pointerId = activeCanvasPointerIdRef.current;
    if (event && pointerId !== null && event.currentTarget.hasPointerCapture(pointerId)) {
      try {
        event.currentTarget.releasePointerCapture(pointerId);
      } catch {
        // Ignore release failures during rapid pointer transitions.
      }
    }
    activeCanvasPointerIdRef.current = null;
    drawingStrokeRef.current = null;

    if (draftShape) {
      const nextShape = toBoardShape(draftShape, penColor);
      if (nextShape) {
        pushHistoryCheckpoint();
        setShapes((current) => [...current, nextShape]);
        setToolMode("select");
        setSelectedStrokeIds([]);
        setSelectedShapeIds([nextShape.id]);
        setSelectedNoteIds([]);
        setSelectedImageIds([]);
      }
      setDraftShape(null);
    }
  }

  function clearBoard() {
    setStrokes([]);
    setShapes([]);
    setNotes([]);
    setBoardImages([]);
    setAnnotations([]);
    setAnnotationDraft("");
    setLastAiChange(null);
    setViewportScale(1);
    setViewportOffset({ x: 0, y: 0 });
    clearSelection();
    setRemoteSavedAt(null);
    window.localStorage.removeItem(storageKey);
  }

  function addStickyNoteFromDraft() {
    const noteText = annotationDraft.trim();
    if (!noteText) return;
    const spot = findFreeSpot({ width: DEFAULT_NOTE_WIDTH, height: DEFAULT_NOTE_HEIGHT }, occupiedRects(), getBoardViewportCenter(), 20);
    const note = createNote(noteText, spot.x, spot.y, noteColor);
    setNotes((current) => [...current, note]);
    setAnnotationDraft("");
    setToolMode("select");
    setSelectedStrokeIds([]);
    setSelectedNoteIds([note.id]);
    setSelectedShapeIds([]);
    setSelectedImageIds([]);
  }

  // ---------- Mate-E on the board ----------

  async function callBoardAssist(body: Record<string, unknown>): Promise<BoardAssistResponse | null> {
    const response = await fetch("/api/workspace/whiteboard-assist", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...body, boardGoal: workspaceGoal }),
    });
    const data = (await safeJson(response)) as BoardAssistResponse | null;
    if (data?.entitlement) setAssistEntitlement(data.entitlement);
    if (!response.ok || !data?.ok) throw new Error(data?.error || "Mate-E couldn't do that right now.");
    return data;
  }

  /** Everything currently on the board, as rectangles (for finding free space). */
  function occupiedRects(): Bounds[] {
    return ([
      ...notes,
      ...boardImages,
      ...shapes.map((shape) => shape.kind === "rectangle"
        ? shape
        : { x: Math.min(shape.start.x, shape.end.x), y: Math.min(shape.start.y, shape.end.y), width: Math.abs(shape.end.x - shape.start.x), height: Math.abs(shape.end.y - shape.start.y) }),
      ...strokes.filter((stroke) => stroke.points.length).map((stroke) => strokeBounds(stroke.points)),
    ]).map((r) => ({ x: r.x, y: r.y, width: r.width, height: r.height }));
  }

  /** Pan and zoom so the given area fills the view. */
  function fitViewTo(bounds: Bounds | null) {
    const viewport = boardViewportRef.current;
    if (!viewport || !bounds) return;
    const rect = viewport.getBoundingClientRect();
    const scale = clamp(round2(Math.min(rect.width / (bounds.width + 120), rect.height / (bounds.height + 120))), MIN_ZOOM, 1.2);
    setViewportScale(scale);
    setViewportOffset({
      x: rect.width / 2 - (bounds.x + bounds.width / 2) * scale,
      y: rect.height / 2 - (bounds.y + bounds.height / 2) * scale,
    });
  }

  /** Adds Mate-E's work in free space as one undo step, selected so it can be moved. */
  function addToBoard(addition: BoardAddition) {
    const bounds = additionBounds(addition);
    if (!bounds) return;
    const spot = findFreeSpot(bounds, occupiedRects(), getBoardViewportCenter());
    const placed = keepInside(translateAddition(addition, spot.x - bounds.x, spot.y - bounds.y));
    pushHistoryCheckpoint();
    setStrokes((current) => [...current, ...placed.strokes]);
    setShapes((current) => [...current, ...placed.arrows]);
    setNotes((current) => [...current, ...placed.notes]);
    setToolMode("select");
    setSelectedStrokeIds(placed.strokes.map((item) => item.id));
    setSelectedShapeIds(placed.arrows.map((item) => item.id));
    setSelectedNoteIds(placed.notes.map((item) => item.id));
    setSelectedImageIds([]);
    fitViewTo(additionBounds(placed));
  }

  async function drawWithMateE(promptOverride?: string) {
    const prompt = (promptOverride ?? drawPrompt).trim();
    if (!prompt || assistLoading) return;
    setAssistLoading("drawing");
    try {
      const data = await callBoardAssist({ mode: "drawing", prompt });
      // As big as fits in an empty part of the board.
      const occupied = occupiedRects();
      const size = [640, 520, 400, 300].find((candidate) => {
        const trial = additionBounds(buildDrawing(data?.elements ?? [], candidate));
        return trial ? hasFreeSpot(trial, occupied) : false;
      }) ?? 400;
      const drawing = buildDrawing(data?.elements ?? [], size);
      if (!drawing.strokes.length && !drawing.arrows.length) throw new Error("Mate-E couldn't draw that. Try describing it differently.");
      addToBoard(drawing);
      setLastAiChange(`Drew "${data?.title || prompt}". The strokes are selected: drag to move, or erase what you don't want.`);
      setDrawPrompt("");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Mate-E couldn't draw that right now.");
    } finally {
      setAssistLoading(null);
    }
  }

  async function addFromNote() {
    const text = annotationDraft.trim();
    if (!text) return;
    if (noteMode === "note") {
      addStickyNoteFromDraft();
      return;
    }
    if (assistLoading) return;
    setAssistLoading("from-note");
    try {
      const data = await callBoardAssist({ mode: "from-note", style: noteMode, prompt: text });
      const diagram = buildDiagram(data?.plan as DiagramPlan, noteMode);
      addToBoard(diagram);
      const kind = noteMode === "flowchart" ? "flow chart" : noteMode === "concept-map" ? "concept map" : "diagram";
      setLastAiChange(`Made a ${kind} from your note${data?.summary ? `: ${data.summary}` : "."} Double-click any box to edit it.`);
      setAnnotationDraft("");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Mate-E couldn't build that right now.");
    } finally {
      setAssistLoading(null);
    }
  }

  // What a previous organize added (group titles, frames, timeline marks, connectors).
  // It is redrawn, not moved, when the board is organized again.
  const isOrganizeStroke = (id: string) => /^ai-(frame|timeline|tick|dot|glink)-/.test(id);
  const isOrganizeNote = (id: string) => id.startsWith("ai-group-");
  const isOrganizeArrow = (id: string) => id.startsWith("ai-garrow-");

  /**
   * Splits the board into the units organize can move: sticky notes, frames and images
   * on their own; a diagram (boxes joined by arrows, with its labels and curved links)
   * as one block; a sketch (nearby strokes, labels and loose arrows) as one block.
   */
  function boardUnits() {
    const inside = (p: { x: number; y: number }, r: Bounds, pad: number) => p.x >= r.x - pad && p.x <= r.x + r.width + pad && p.y >= r.y - pad && p.y <= r.y + r.height + pad;
    const within = (inner: Bounds, outer: Bounds, pad: number) => inner.x >= outer.x - pad && inner.y >= outer.y - pad && inner.x + inner.width <= outer.x + outer.width + pad && inner.y + inner.height <= outer.y + outer.height + pad;
    const boxNotes = notes.filter((note) => note.variant !== "label" && !isOrganizeNote(note.id));
    const arrows = shapes.filter((shape): shape is BoardArrow => shape.kind === "arrow" && !isOrganizeArrow(shape.id));

    // Diagrams: union notes joined by an arrow.
    const parent = new Map(boxNotes.map((note) => [note.id, note.id]));
    const find = (id: string): string => (parent.get(id) === id ? id : find(parent.get(id)!));
    const attached = new Map<string, string>(); // arrow id -> a note id
    for (const arrow of arrows) {
      const a = boxNotes.find((note) => inside(arrow.start, note, 14));
      const b = boxNotes.find((note) => inside(arrow.end, note, 14));
      if (a && b) parent.set(find(a.id), find(b.id));
      const anchor = a ?? b;
      if (anchor) attached.set(arrow.id, anchor.id);
    }
    const groups = new Map<string, string[]>();
    for (const id of attached.values()) {
      const root = find(id);
      groups.set(root, [...new Set([...(groups.get(root) ?? []), ...boxNotes.filter((note) => find(note.id) === root).map((note) => note.id)])]);
    }
    const diagrams = [...groups.values()].map((noteIds) => {
      const members = boxNotes.filter((note) => noteIds.includes(note.id));
      const bounds = boundsOf(members)!;
      const arrowIds = arrows.filter((arrow) => noteIds.includes(attached.get(arrow.id) ?? "")).map((arrow) => arrow.id);
      const labelIds = notes.filter((note) => note.variant === "label" && !isOrganizeNote(note.id) && within(note, bounds, 90)).map((note) => note.id);
      // A curved link is a stroke that starts at one of the boxes and ends where one of the arrows begins.
      const arrowStarts = arrows.filter((arrow) => arrowIds.includes(arrow.id)).map((arrow) => arrow.start);
      const strokeIds = strokes
        .filter((stroke) => {
          if (isOrganizeStroke(stroke.id) || !stroke.id.startsWith("ai-link") || stroke.points.length < 2) return false;
          const first = stroke.points[0];
          const last = stroke.points[stroke.points.length - 1];
          return arrowStarts.some((start) => Math.hypot(start.x - last.x, start.y - last.y) < 3) || members.some((note) => inside(first, note, 14));
        })
        .map((stroke) => stroke.id);
      const all = boundsOf([bounds, ...notes.filter((note) => labelIds.includes(note.id)), ...strokes.filter((stroke) => strokeIds.includes(stroke.id)).map((stroke) => strokeBounds(stroke.points))])!;
      return { noteIds: [...noteIds, ...labelIds], arrowIds, strokeIds, bounds: all, text: members.map((note) => note.text).join(" / ") };
    });
    const inDiagram = new Set(diagrams.flatMap((d) => [...d.noteIds, ...d.arrowIds, ...d.strokeIds]));

    // Sketches: everything loose (strokes, labels, unattached arrows) clustered by distance.
    const loose = [
      ...strokes.filter((stroke) => !isOrganizeStroke(stroke.id) && !inDiagram.has(stroke.id) && stroke.points.length).map((stroke) => ({ id: stroke.id, points: stroke.points })),
      ...notes.filter((note) => note.variant === "label" && !isOrganizeNote(note.id) && !inDiagram.has(note.id)).map((note) => ({ id: note.id, points: [{ x: note.x, y: note.y }, { x: note.x + note.width, y: note.y + note.height }] })),
      ...arrows.filter((arrow) => !attached.has(arrow.id)).map((arrow) => ({ id: arrow.id, points: [arrow.start, arrow.end] })),
    ];
    const sketches = clusterStrokes(loose);
    const sketchText = (ids: string[]) => notes.filter((note) => ids.includes(note.id)).map((note) => note.text).join(", ");

    const items: BoardItem[] = [
      ...boxNotes.filter((note) => !inDiagram.has(note.id)).map((note) => ({ id: note.id, kind: "note" as const, x: note.x, y: note.y, width: note.width, height: note.height, text: note.text })),
      ...shapes.flatMap((shape) => shape.kind === "rectangle" ? [{ id: shape.id, kind: "frame" as const, x: shape.x, y: shape.y, width: shape.width, height: shape.height, text: shape.text }] : []),
      ...boardImages.map((image) => ({ id: image.id, kind: "image" as const, x: image.x, y: image.y, width: image.width, height: image.height, text: image.name })),
      ...diagrams.map((d, index) => ({ id: `diagram:${index}`, kind: "sketch" as const, ...d.bounds, text: `diagram: ${d.text}`.slice(0, 240) })),
      ...sketches.map((cluster, index) => ({ id: `sketch:${index}`, kind: "sketch" as const, ...cluster.bounds, width: Math.max(40, cluster.bounds.width), height: Math.max(40, cluster.bounds.height), text: sketchText(cluster.ids) ? `drawing labeled: ${sketchText(cluster.ids)}` : "" })),
    ];
    // Unit id -> the board elements it moves, and the corner they move from.
    const blocks = new Map<string, { ids: Set<string>; origin: { x: number; y: number } }>();
    diagrams.forEach((d, index) => blocks.set(`diagram:${index}`, { ids: new Set([...d.noteIds, ...d.arrowIds, ...d.strokeIds]), origin: d.bounds }));
    sketches.forEach((cluster, index) => blocks.set(`sketch:${index}`, { ids: new Set(cluster.ids), origin: cluster.bounds }));
    return { items, blocks };
  }

  /** Loose ends on the board, each with a button that deals with it. */
  function noticeOnBoard(): BoardObservation[] {
    const found: BoardObservation[] = [];
    const own = notes.filter((note) => note.variant !== "label" && !isOrganizeNote(note.id));
    const written = own.filter((note) => !PLACEHOLDER_TEXTS.has(note.text.trim()));

    const todos = [...new Map(written.flatMap((note) => note.text.split(/\r?\n/)).map(todoText).filter((text): text is string => Boolean(text)).map((text) => [text.toLowerCase(), text])).values()]
      .filter((text) => !addedGoals.has(text.toLowerCase()));
    if (todos.length) {
      found.push({
        id: "todos",
        text: `${todos.length === 1 ? "This looks like a to-do" : `${todos.length} of these look like to-dos`}: ${quoteSome(todos)}.`,
        action: addingGoals ? "Adding…" : "Add to my goals",
        run: () => void addTodosToGoals(todos),
      });
    }

    const seen = new Set<string>();
    const copies = written.filter((note) => {
      const key = note.text.trim().toLowerCase();
      if (seen.has(key)) return true;
      seen.add(key);
      return false;
    });
    if (copies.length) {
      found.push({
        id: "copies",
        text: `You have the same note more than once: ${quoteSome([...new Set(copies.map((note) => note.text.trim()))])}.`,
        action: copies.length === 1 ? "Remove the copy" : "Remove the copies",
        run: () => {
          pushHistoryCheckpoint();
          const ids = new Set(copies.map((note) => note.id));
          setNotes((current) => current.filter((note) => !ids.has(note.id)));
          clearSelection();
          setLastAiChange(copies.length === 1 ? "Removed the repeated note." : `Removed ${copies.length} repeated notes.`);
        },
      });
    }

    // Notes already grouped by Organize, or placed inside a frame, are where they belong.
    if (!notes.some((note) => isOrganizeNote(note.id))) {
      const loose = new Set(boardUnits().items.filter((item) => item.kind === "note").map((item) => item.id));
      const framed = (note: BoardNote) => shapes.some((shape) => shape.kind === "rectangle"
        && note.x + note.width / 2 > shape.x && note.x + note.width / 2 < shape.x + shape.width
        && note.y + note.height / 2 > shape.y && note.y + note.height / 2 < shape.y + shape.height);
      const unlinked = written.filter((note) => loose.has(note.id) && !framed(note));
      if (unlinked.length >= 3) {
        found.push({
          id: "unlinked",
          text: `${unlinked.length} notes aren't linked to anything: ${quoteSome(unlinked.map((note) => note.text.trim()))}.`,
          action: assistLoading === "organize" ? "Linking…" : "Link them",
          needsAi: true,
          run: () => void organizeWithMateE("Work out how these notes relate, place related ones together and connect them with arrows."),
        });
      }
    }

    const blanks = own.filter((note) => PLACEHOLDER_TEXTS.has(note.text.trim()));
    if (blanks.length) {
      found.push({
        id: "blanks",
        text: blanks.length === 1 ? "One note still needs your words." : `${blanks.length} notes still need your words.`,
        action: blanks.length === 1 ? "Show me" : "Show them",
        run: () => {
          setToolMode("select");
          clearSelection();
          setSelectedNoteIds(blanks.map((note) => note.id));
          fitViewTo(boundsOf(blanks));
        },
      });
    }
    return found;
  }

  async function addTodosToGoals(todos: string[]) {
    if (addingGoals) return;
    setAddingGoals(true);
    const added: string[] = [];
    try {
      // One at a time, so they keep the order they have on the board.
      for (const title of todos) {
        const response = await fetch("/api/tasks", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title, ...(projectId ? { projectId } : {}) }),
        });
        const data = (await safeJson(response)) as { ok?: boolean; error?: string } | null;
        if (!response.ok || !data?.ok) throw new Error(data?.error || "Couldn't add that to your goals.");
        added.push(title);
      }
      toast.success(added.length === 1 ? "Added to your goals." : `Added ${added.length} goals.`);
    } catch (error) {
      const reason = error instanceof Error ? error.message : "Couldn't add that to your goals.";
      toast.error(added.length ? `Added ${added.length} of ${todos.length}. ${reason}` : reason);
    } finally {
      if (added.length) {
        setAddedGoals((current) => new Set([...current, ...added.map((title) => title.toLowerCase())]));
        window.dispatchEvent(new Event(TASKS_CHANGED_EVENT));
      }
      setAddingGoals(false);
    }
  }

  function placeSavedNote(text: string) {
    pushHistoryCheckpoint();
    const spot = findFreeSpot({ width: DEFAULT_NOTE_WIDTH, height: DEFAULT_NOTE_HEIGHT }, occupiedRects(), getBoardViewportCenter(), 20);
    const note = createNote(text, spot.x, spot.y, noteColor);
    setNotes((current) => [...current, note]);
    setAnnotations((current) => current.filter((item) => item !== text));
    setToolMode("select");
    clearSelection();
    setSelectedNoteIds([note.id]);
  }

  async function organizeWithMateE(promptOverride?: string) {
    if (assistLoading) return;
    const instruction = (promptOverride ?? organizePrompt).trim();
    const { items, blocks } = boardUnits();
    if (!items.length) {
      toast.error("The board is empty. Add notes, sketches or images first.");
      return;
    }
    setAssistLoading("organize");
    try {
      const data = await callBoardAssist({
        mode: "organize",
        prompt: instruction,
        items: items.map((item) => ({ ...item, x: Math.round(item.x), y: Math.round(item.y), width: Math.round(item.width), height: Math.round(item.height) })),
      });
      const plan = data?.plan as OrganizePlan;
      const result = organizeBoard(items, plan, { x: 40, y: 40 });
      // How far each element of a moved block shifts.
      const shift = new Map<string, { dx: number; dy: number }>();
      for (const [unitId, block] of blocks) {
        const target = result.moves.get(unitId);
        if (!target) continue;
        for (const id of block.ids) shift.set(id, { dx: target.x - block.origin.x, dy: target.y - block.origin.y });
      }
      const movePoint = (point: { x: number; y: number }, by: { dx: number; dy: number }) => ({ x: point.x + by.dx, y: point.y + by.dy });

      pushHistoryCheckpoint();
      setStrokes((current) => [
        ...current
          .filter((stroke) => !isOrganizeStroke(stroke.id))
          .map((stroke) => {
            const by = shift.get(stroke.id);
            return by ? { ...stroke, points: stroke.points.map((point) => movePoint(point, by)) } : stroke;
          }),
        ...result.addition.strokes,
      ]);
      setNotes((current) => [
        ...current
          .filter((note) => !isOrganizeNote(note.id))
          .map((note) => {
            const by = shift.get(note.id);
            if (by) return { ...note, x: note.x + by.dx, y: note.y + by.dy };
            const move = result.moves.get(note.id);
            const fill = result.recolor.get(note.id);
            return { ...note, ...(move ?? {}), ...(fill && !note.variant ? { color: fill } : {}) };
          }),
        ...result.addition.notes,
      ]);
      setShapes((current) => [
        ...current
          // Organize's own connectors are redrawn; arrows inside diagrams and sketches move with them.
          .filter((shape) => !(shape.kind === "arrow" && isOrganizeArrow(shape.id)))
          .map((shape) => {
            const by = shift.get(shape.id);
            if (by && shape.kind === "arrow") return { ...shape, start: movePoint(shape.start, by), end: movePoint(shape.end, by) };
            const move = shape.kind === "rectangle" ? result.moves.get(shape.id) : undefined;
            return move && shape.kind === "rectangle" ? { ...shape, ...move } : shape;
          }),
        ...result.addition.arrows,
      ]);
      setBoardImages((current) => current.map((image) => {
        const move = result.moves.get(image.id);
        return move ? { ...image, ...move } : image;
      }));
      clearSelection();
      setToolMode("select");
      const movedBoxes = items.map((item) => ({ ...item, ...(result.moves.get(item.id) ?? {}) }));
      fitViewTo(boundsOf([...movedBoxes, ...(additionBounds(result.addition) ? [additionBounds(result.addition)!] : [])]));
      setLastAiChange(data?.summary || "Organized the board.");
      setOrganizePrompt("");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Mate-E couldn't organize the board right now.");
    } finally {
      setAssistLoading(null);
    }
  }

  async function handleSourceAttachment(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;

    setSourceAttachmentName(file.name);
    pdfDocumentRef.current?.destroy?.();
    pdfDocumentRef.current = null;
    setPdfPageCount(0);
    setPdfCurrentPage(1);

    if (sourceObjectUrlRef.current) {
      URL.revokeObjectURL(sourceObjectUrlRef.current);
      sourceObjectUrlRef.current = null;
    }

    const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
    if (isPdf) {
      setPdfLoading(true);
      try {
        await loadPdfDocument(file);
        setSourceOverlayKind("pdf");
      } catch (error) {
        setSourceAttachmentUrl(null);
        setSourceAttachmentName(null);
        setSourceOverlayKind(null);
        toast.error(error instanceof Error ? error.message : "We couldn't render that PDF on the board.");
      } finally {
        setPdfLoading(false);
      }
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    sourceObjectUrlRef.current = objectUrl;
    setSourceAttachmentUrl(objectUrl);
    setSourceOverlayKind("image");
  }

  async function handleBoardImageAttachment(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;

    try {
      await addBoardImageFromFile(file, file.name);
      toast.success("Image added to the board.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "We couldn't add that image to the board.");
    } finally {
      event.target.value = "";
    }
  }

  async function addBoardImageFromFile(file: Blob, name: string, at?: StrokePoint) {
    const prepared = await prepareBoardImage(file);
    placeBoardImage(prepared, name, at);
  }

  async function addBoardImages(entries: Array<{ file: Blob; name: string }>, at?: StrokePoint) {
    let added = 0;
    for (const [index, entry] of entries.entries()) {
      try {
        const point = at ? { x: at.x + index * 32, y: at.y + index * 32 } : undefined;
        await addBoardImageFromFile(entry.file, entry.name, point);
        added += 1;
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "We couldn't add that image to the board.");
      }
    }
    if (added) toast.success(added === 1 ? "Image added to the board." : `${added} images added to the board.`);
  }

  async function addBoardImageFromSource(source: string, at?: StrokePoint) {
    try {
      const response = await fetch(source);
      if (!response.ok) throw new Error("fetch failed");
      const blob = await response.blob();
      if (!blob.type.startsWith("image/")) throw new Error("not an image");
      await addBoardImages([{ file: blob, name: imageNameFromUrl(source) }], at);
    } catch {
      toast.error("That site doesn't let images be copied this way. Right-click the image, choose Copy image, then paste.");
    }
  }

  function boardPointFromClient(clientX: number, clientY: number) {
    const viewport = boardViewportRef.current;
    if (!viewport) return undefined;
    const rect = viewport.getBoundingClientRect();
    return {
      x: clamp((clientX - rect.left - viewportOffset.x) / viewportScale, 0, CANVAS_WIDTH),
      y: clamp((clientY - rect.top - viewportOffset.y) / viewportScale, 0, CANVAS_HEIGHT),
    };
  }

  function dragHasImage(event: React.DragEvent) {
    const types = Array.from(event.dataTransfer?.types || []);
    if (!types.includes("Files") && !types.includes("text/html")) return false;
    const items = Array.from(event.dataTransfer?.items || []);
    return !items.length || items.some((item) => item.type.startsWith("image/") || item.type === "text/html");
  }

  function handleBoardDragOver(event: React.DragEvent<HTMLDivElement>) {
    if (!dragHasImage(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    if (!imageDropActive) setImageDropActive(true);
  }

  function handleBoardDragLeave(event: React.DragEvent<HTMLDivElement>) {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
    setImageDropActive(false);
  }

  function handleBoardDrop(event: React.DragEvent<HTMLDivElement>) {
    setImageDropActive(false);
    const files = Array.from(event.dataTransfer?.files || []).filter((file) => file.type.startsWith("image/"));
    const htmlImage = files.length ? null : imageSourceFromHtml(event.dataTransfer?.getData("text/html") || "");
    if (!files.length && !htmlImage) return;
    event.preventDefault();
    const at = boardPointFromClient(event.clientX, event.clientY);
    if (files.length) void addBoardImages(files.map((file) => ({ file, name: file.name || "Dropped image" })), at);
    else if (htmlImage) void addBoardImageFromSource(htmlImage, at);
  }

  /** Fits the image to most of what's on screen (never past its own size), centred on the view or the drop point. */
  function placeBoardImage(prepared: PreparedBoardImage, name: string, at?: StrokePoint) {
    const viewport = boardViewportRef.current;
    const visibleWidth = viewport ? viewport.getBoundingClientRect().width / viewportScale : CANVAS_WIDTH / 2;
    const visibleHeight = viewport ? viewport.getBoundingClientRect().height / viewportScale : CANVAS_HEIGHT / 2;
    const maxWidth = clamp(visibleWidth * 0.8, DEFAULT_BOARD_IMAGE_WIDTH, CANVAS_WIDTH);
    const maxHeight = clamp(visibleHeight * 0.8, DEFAULT_BOARD_IMAGE_HEIGHT, CANVAS_HEIGHT);
    const { width, height } = getContainedSize(prepared.width, prepared.height, maxWidth, maxHeight);
    const center = at ?? getBoardViewportCenter();
    const nextImage: BoardImage = {
      id: `image-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      x: clamp(center.x - width / 2, 0, CANVAS_WIDTH - width),
      y: clamp(center.y - height / 2, 0, CANVAS_HEIGHT - height),
      width,
      height,
      src: prepared.src,
      name,
    };
    setBoardImages((current) => [...current, nextImage]);
    setSelectedStrokeIds([]);
    setSelectedNoteIds([]);
    setSelectedShapeIds([]);
    setSelectedImageIds([nextImage.id]);
    setToolMode("select");
  }

  async function downloadBoard(format: ExportFormat) {
    setExportingFormat(format);
    try {
      if (format === "svg") {
        const svgMarkup = renderBoardSvg({
          sourceAttachmentUrl,
          strokes,
          shapes,
          notes,
          images: boardImages,
        });
        const svgBlob = new Blob([svgMarkup], { type: "image/svg+xml;charset=utf-8" });
        const svgUrl = URL.createObjectURL(svgBlob);
        triggerDownload(svgUrl, "mate-e-workspace-board.svg");
        window.setTimeout(() => URL.revokeObjectURL(svgUrl), 0);
        return;
      }

      const mimeType = format === "jpeg" ? "image/jpeg" : format === "webp" ? "image/webp" : "image/png";
      const snapshotUrl = await renderBoardSnapshot({
        sourceAttachmentUrl,
        strokes,
        shapes,
        notes,
        images: boardImages,
        mimeType,
        quality: format === "jpeg" || format === "webp" ? 0.92 : undefined,
      });

      triggerDownload(snapshotUrl, `mate-e-workspace-board.${format === "jpeg" ? "jpg" : format}`);
    } catch {
      toast.error("We couldn't export the board right now.");
    } finally {
      setExportingFormat(null);
    }
  }

  async function shareBoard() {
    if (!activeBoardId) {
      toast.message("Save the board first, then share it.");
      return;
    }

    try {
      const shareUrl = `${window.location.origin}/capture?boardId=${encodeURIComponent(activeBoardId)}`;
      await navigator.clipboard.writeText(shareUrl);
      toast.success("Board link copied to clipboard.");
    } catch {
      toast.error("We couldn't copy the board link right now.");
    }
  }

  async function loadPdfDocument(file: File) {
    const pdfjsLib = await import("pdfjs-dist/legacy/build/pdf.mjs");
    if (!pdfjsLib.GlobalWorkerOptions.workerSrc) {
      pdfjsLib.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString();
    }

    const fileData = new Uint8Array(await file.arrayBuffer());
    const loadingTask = pdfjsLib.getDocument({ data: fileData });
    const pdfDocument = (await loadingTask.promise) as unknown as PdfDocumentLike;
    pdfDocumentRef.current = pdfDocument;
    setPdfPageCount(pdfDocument.numPages);
    await renderPdfPage(pdfDocument, 1);
  }

  async function renderPdfPage(document: PdfDocumentLike, pageNumber: number) {
    const page = await document.getPage(pageNumber);
    const viewport = page.getViewport({ scale: 1.35 });
    const renderCanvas = window.document.createElement("canvas");
    renderCanvas.width = viewport.width;
    renderCanvas.height = viewport.height;
    const renderContext = renderCanvas.getContext("2d");
    if (!renderContext) throw new Error("We couldn't prepare the PDF canvas.");

    await page.render({ canvasContext: renderContext, viewport }).promise;
    setSourceAttachmentUrl(renderCanvas.toDataURL("image/png"));
    setPdfCurrentPage(pageNumber);
  }

  async function goToPdfPage(nextPage: number) {
    if (!pdfDocumentRef.current) return;
    const clampedPage = Math.max(1, Math.min(pdfPageCount, nextPage));
    setPdfLoading(true);
    try {
      await renderPdfPage(pdfDocumentRef.current, clampedPage);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "We couldn't render that PDF page.");
    } finally {
      setPdfLoading(false);
    }
  }

  function nudgeZoom(delta: number) {
    setViewportScale((current) => clamp(round2(current + delta), MIN_ZOOM, 2.5));
  }

  function resetViewport() {
    setViewportScale(1);
    setViewportOffset({ x: 0, y: 0 });
  }

  function eraseAtPoint(point: StrokePoint) {
    const strokeIdsToAdjust = strokes
      .filter((stroke) => isPointNearStroke(stroke, point, Math.max(10, stroke.width + 6)))
      .map((stroke) => stroke.id);
    const noteIdsToRemove = notes
      .filter((note) => pointInRect(point, { x: note.x, y: note.y, width: note.width, height: note.height }, 4))
      .map((note) => note.id);
    const imageIdsToRemove = boardImages
      .filter((image) => pointInRect(point, { x: image.x, y: image.y, width: image.width, height: image.height }, 4))
      .map((image) => image.id);
    const shapeIdsToRemove = shapes
      .filter((shape) => isPointNearShape(shape, point, 10))
      .map((shape) => shape.id);

    if (!strokeIdsToAdjust.length && !noteIdsToRemove.length && !imageIdsToRemove.length && !shapeIdsToRemove.length) {
      return;
    }

    if (strokeIdsToAdjust.length) {
      setStrokes((current) => current.flatMap((stroke) => {
        if (!strokeIdsToAdjust.includes(stroke.id)) return [stroke];
        return splitStrokeByEraser(stroke, point, Math.max(10, stroke.width + 6));
      }));
      setSelectedStrokeIds((current) => current.filter((id) => !strokeIdsToAdjust.includes(id)));
    }
    if (noteIdsToRemove.length) {
      setNotes((current) => current.filter((note) => !noteIdsToRemove.includes(note.id)));
      setSelectedNoteIds((current) => current.filter((id) => !noteIdsToRemove.includes(id)));
    }
    if (imageIdsToRemove.length) {
      setBoardImages((current) => current.filter((image) => !imageIdsToRemove.includes(image.id)));
      setSelectedImageIds((current) => current.filter((id) => !imageIdsToRemove.includes(id)));
    }
    if (shapeIdsToRemove.length) {
      setShapes((current) => current.filter((shape) => !shapeIdsToRemove.includes(shape.id)));
      setSelectedShapeIds((current) => current.filter((id) => !shapeIdsToRemove.includes(id)));
    }
  }

  function updateNoteText(noteId: string, text: string) {
    setNotes((current) => current.map((note) => note.id === noteId ? { ...note, text } : note));
  }

  function removeSelectedItems() {
    setStrokes((current) => current.filter((stroke) => !selectedStrokeIds.includes(stroke.id)));
    setNotes((current) => current.filter((note) => !selectedNoteIds.includes(note.id)));
    setBoardImages((current) => current.filter((image) => !selectedImageIds.includes(image.id)));
    setShapes((current) => current.filter((shape) => !selectedShapeIds.includes(shape.id)));
    clearSelection();
  }

  function updateRectangleText(shapeId: string, text: string) {
    setShapes((current) => current.map((shape) => shape.id === shapeId && shape.kind === "rectangle" ? { ...shape, text } : shape));
  }

  function selectImage(imageId: string, multi: boolean) {
    setSelectedStrokeIds((current) => (multi ? current : []));
    setSelectedNoteIds((current) => (multi ? current : []));
    setSelectedShapeIds((current) => (multi ? current : []));
    setSelectedImageIds((current) => toggleId(current, imageId, multi));
  }

  function selectNote(noteId: string, multi: boolean) {
    setSelectedShapeIds((current) => (multi ? current : []));
    setSelectedNoteIds((current) => toggleId(current, noteId, multi));
  }

  function selectShape(shapeId: string, multi: boolean) {
    setSelectedNoteIds((current) => (multi ? current : []));
    setSelectedShapeIds((current) => toggleId(current, shapeId, multi));
  }

  function startSelectionDrag(
    pointerId: number,
    clientX: number,
    clientY: number,
    selection: {
      strokeIds?: string[];
      noteIds?: string[];
      shapeIds?: string[];
      imageIds?: string[];
    } = {}
  ) {
    const strokeIds = selection.strokeIds ?? selectedStrokeIds;
    const noteIds = selection.noteIds ?? selectedNoteIds;
    const shapeIds = selection.shapeIds ?? selectedShapeIds;
    const imageIds = selection.imageIds ?? selectedImageIds;
    setSelectionDragState({
      pointerId,
      startClient: { x: clientX, y: clientY },
      strokeOrigins: strokes.filter((stroke) => strokeIds.includes(stroke.id)).map((stroke) => ({
        id: stroke.id,
        points: stroke.points.map((point) => ({ ...point })),
      })),
      noteOrigins: notes.filter((note) => noteIds.includes(note.id)).map((note) => ({ id: note.id, x: note.x, y: note.y })),
      imageOrigins: boardImages.filter((image) => imageIds.includes(image.id)).map((image) => ({ id: image.id, x: image.x, y: image.y })),
      shapeOrigins: shapes.filter((shape) => shapeIds.includes(shape.id)).map((shape) =>
        shape.kind === "rectangle"
          ? { id: shape.id, kind: shape.kind, x: shape.x, y: shape.y }
          : { id: shape.id, kind: shape.kind, start: shape.start, end: shape.end }
      ),
    });
  }

  function handleNoteHeaderPointerDown(noteId: string, event: React.PointerEvent<HTMLDivElement>) {
    event.stopPropagation();
    const alreadySelected = selectedNoteIds.includes(noteId);
    const multi = event.shiftKey;
    if (!alreadySelected || !multi) {
      selectNote(noteId, multi);
    }
    if (toolMode === "select") {
      const selected = alreadySelected && !multi ? selectedNoteIds : multi ? toggleId(selectedNoteIds, noteId, true) : [noteId];
      if (!selected.includes(noteId)) return;
      startSelectionDrag(event.pointerId, event.clientX, event.clientY, { noteIds: selected });
    }
  }

  function handleNoteBodyPointerDown(noteId: string, event: React.PointerEvent<HTMLDivElement>) {
    if (toolMode !== "select") return;
    event.stopPropagation();
    selectNote(noteId, event.shiftKey);
  }

  function startNoteResize(note: BoardNote, handle: ResizeHandle, event: React.PointerEvent<HTMLButtonElement>) {
    event.stopPropagation();
    setToolMode("select");
    setSelectedNoteIds([note.id]);
    setSelectedShapeIds([]);
    setSelectedImageIds([]);
    setResizeState({
      pointerId: event.pointerId,
      kind: "note",
      noteId: note.id,
      handle,
      origin: { x: note.x, y: note.y, width: note.width, height: note.height },
      startClient: { x: event.clientX, y: event.clientY },
    });
  }

  function startRectangleResize(shape: BoardRectangle, handle: ResizeHandle, event: React.PointerEvent<SVGCircleElement>) {
    event.stopPropagation();
    setToolMode("select");
    setSelectedShapeIds([shape.id]);
    setSelectedNoteIds([]);
    setSelectedImageIds([]);
    setResizeState({
      pointerId: event.pointerId,
      kind: "rectangle",
      shapeId: shape.id,
      handle,
      origin: { x: shape.x, y: shape.y, width: shape.width, height: shape.height },
      startClient: { x: event.clientX, y: event.clientY },
    });
  }

  function startArrowHandleDrag(shape: BoardArrow, edge: "start" | "end", event: React.PointerEvent<SVGCircleElement>) {
    event.stopPropagation();
    setToolMode("select");
    setSelectedShapeIds([shape.id]);
    setSelectedNoteIds([]);
    setSelectedImageIds([]);
    setResizeState({
      pointerId: event.pointerId,
      kind: edge === "start" ? "arrow-start" : "arrow-end",
      shapeId: shape.id,
      startClient: { x: event.clientX, y: event.clientY },
      originStart: shape.start,
      originEnd: shape.end,
    });
  }

  function handleShapePointerDown(shapeId: string, event: React.PointerEvent<SVGElement>) {
    if (toolMode !== "select") return;
    event.stopPropagation();
    beginShapeSelection(shapeId, event.pointerId, event.clientX, event.clientY, event.shiftKey);
  }

  function handleRectangleFramePointerDown(shapeId: string, event: React.PointerEvent<HTMLDivElement>) {
    if (toolMode !== "select") return;
    event.stopPropagation();
    beginShapeSelection(shapeId, event.pointerId, event.clientX, event.clientY, event.shiftKey);
  }

  function beginShapeSelection(shapeId: string, pointerId: number, clientX: number, clientY: number, multi: boolean) {
    const alreadySelected = selectedShapeIds.includes(shapeId);
    if (!alreadySelected || !multi) {
      selectShape(shapeId, multi);
    }
    const selected = alreadySelected && !multi ? selectedShapeIds : multi ? toggleId(selectedShapeIds, shapeId, true) : [shapeId];
    if (!selected.includes(shapeId)) return;
    startSelectionDrag(pointerId, clientX, clientY, { shapeIds: selected });
  }

  function startImageResize(image: BoardImage, handle: ResizeHandle, event: React.PointerEvent<SVGCircleElement>) {
    event.stopPropagation();
    setToolMode("select");
    selectImage(image.id, false);
    setResizeState({
      pointerId: event.pointerId,
      kind: "image",
      imageId: image.id,
      handle,
      origin: { x: image.x, y: image.y, width: image.width, height: image.height },
      startClient: { x: event.clientX, y: event.clientY },
    });
  }

  function applyBoardPreset(presetId: BoardPresetId) {
    const preset = BOARD_PRESETS.find((item) => item.id === presetId);
    if (!preset) return;
    const snapshot = preset.create();
    // A template starts a new board, so saving never overwrites the board that was open.
    setActiveBoardId(null);
    setBoardName(preset.label);
    setRemoteSavedAt(null);
    setBoardImages([]);
    setStrokes([]);
    setShapes(snapshot.shapes);
    setNotes(snapshot.notes);
    setAnnotations(snapshot.annotations);
    setWorkspaceGoal(snapshot.workspaceGoal);
    setLastAiChange(null);
    clearSelection();
    setToolMode("select");
    resetViewport();
    toast.success(`New board from the ${preset.label} template. Save it to keep it.`);
  }

  async function refreshRemoteBoards(preferredBoardId?: string | null): Promise<WhiteboardStateResponse> {
    const query = preferredBoardId ? `?boardId=${encodeURIComponent(preferredBoardId)}` : "";
    const response = await fetch(`/api/workspace/whiteboard-state${query}`, { cache: "no-store" });
    const data = (await safeJson(response)) as WhiteboardStateResponse | null;
    if (!response.ok || !data?.ok) {
      throw new Error(data?.error || "We couldn't refresh your saved boards.");
    }
    setRemoteBoards(data.boards || []);
    return data;
  }

  async function saveBoardToCloud() {
    setRemoteSyncSaving(true);
    try {
      const response = await fetch("/api/workspace/whiteboard-state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          snapshot: currentSnapshot(),
          boardId: activeBoardId,
          boardName,
        }),
      });
      const data = (await safeJson(response)) as WhiteboardStateResponse | null;
      if (!response.ok || !data?.ok) {
        throw new Error(data?.error || "We couldn't save your board to your account.");
      }
      setActiveBoardId(data.boardId || null);
      setBoardName(data.boardName || boardName || DEFAULT_BOARD_NAME);
      setRemoteSavedAt(data.savedAt || new Date().toISOString());
      const refreshed = await refreshRemoteBoards(data.boardId || activeBoardId);
      setRemoteBoards(refreshed.boards || []);
      toast.success("Board saved to your account.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "We couldn't save your board to your account.");
    } finally {
      setRemoteSyncSaving(false);
    }
  }

  async function loadBoardFromCloud(boardId?: string) {
    setRemoteSyncLoading(true);
    try {
      const query = boardId ? `?boardId=${encodeURIComponent(boardId)}` : activeBoardId ? `?boardId=${encodeURIComponent(activeBoardId)}` : "";
      const response = await fetch(`/api/workspace/whiteboard-state${query}`, { cache: "no-store" });
      const data = (await safeJson(response)) as WhiteboardStateResponse | null;
      if (!response.ok || !data?.ok) {
        throw new Error(data?.error || "We couldn't load your board from your account.");
      }
      setRemoteBoards(data.boards || []);
      if (!data.snapshot) {
        toast.message("No saved board found for this account yet.");
        return;
      }
      restoreSnapshot(sanitizePersistedState(data.snapshot));
      setActiveBoardId(data.boardId || null);
      setBoardName(data.boardName || DEFAULT_BOARD_NAME);
      setRemoteSavedAt(data.savedAt || null);
      toast.success("Loaded your saved board from your account.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "We couldn't load your board from your account.");
    } finally {
      setRemoteSyncLoading(false);
    }
  }

  async function deleteBoardFromCloud(boardId: string) {
    setRemoteSyncLoading(true);
    try {
      const response = await fetch("/api/workspace/whiteboard-state", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ boardId }),
      });
      const data = (await safeJson(response)) as WhiteboardStateResponse | null;
      if (!response.ok || !data?.ok) {
        throw new Error(data?.error || "We couldn't delete that saved board.");
      }
      const refreshed = await refreshRemoteBoards(activeBoardId === boardId ? undefined : activeBoardId);
      setRemoteBoards(refreshed.boards || []);
      if (activeBoardId === boardId) {
        createNewBoard();
      }
      toast.success("Saved board deleted.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "We couldn't delete that saved board.");
    } finally {
      setRemoteSyncLoading(false);
    }
  }

  async function renameBoardInCloud(boardId: string, nextName: string) {
    const trimmedName = nextName.trim();
    if (!trimmedName) {
      toast.error("Board name is required.");
      return;
    }

    setRemoteSyncLoading(true);
    try {
      const response = await fetch("/api/workspace/whiteboard-state", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ boardId, boardName: trimmedName }),
      });
      const data = (await safeJson(response)) as WhiteboardStateResponse | null;
      if (!response.ok || !data?.ok) {
        throw new Error(data?.error || "We couldn't rename that saved board.");
      }
      const refreshed = await refreshRemoteBoards(boardId);
      setRemoteBoards(refreshed.boards || []);
      if (activeBoardId === boardId) {
        setBoardName(trimmedName);
      }
      setRenamingBoardId(null);
      setRenameDraft("");
      toast.success("Saved board renamed.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "We couldn't rename that saved board.");
    } finally {
      setRemoteSyncLoading(false);
    }
  }

  const panelButtonClass = (open: boolean) => open
    ? "ai-tab-on flex items-center gap-1.5 rounded-full border border-transparent bg-slate-950 px-4 py-2 text-sm font-medium text-white"
    : "flex items-center gap-1.5 rounded-full border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-900 hover:bg-slate-50";
  const boardEmpty = !strokes.length && !shapes.length && !notes.length && !boardImages.length && !draftShape && !sourceAttachmentUrl;
  const working = assistLoading === "organize" ? "Organizing your board…" : assistLoading === "drawing" ? "Drawing…" : assistLoading === "from-note" ? "Building it on your board…" : null;
  // Only worked out while the panel is open: it goes through every note and arrow.
  const observations = showCopilot ? noticeOnBoard() : [];
  const sectionTitleClass = "text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500";
  // One side panel at a time.
  function togglePanel(panel: "boards" | "settings" | "assistant") {
    setShowBoardsPanel((current) => (panel === "boards" ? !current : false));
    setShowControlsPanel((current) => (panel === "settings" ? !current : false));
    setShowCopilot((current) => (panel === "assistant" ? !current : false));
  }

  return (
    <div className="space-y-3">
      <section className="ai-card relative z-10 flex flex-col gap-3 rounded-[1.5rem] border border-slate-200 bg-white px-5 py-4 shadow-sm lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0 flex-1">
          <input
            value={boardName}
            onChange={(event) => setBoardName(event.target.value)}
            placeholder={DEFAULT_BOARD_NAME}
            aria-label="Board name"
            className="w-full max-w-xl border-0 bg-transparent p-0 text-xl font-semibold tracking-tight text-slate-950 outline-none placeholder:text-slate-400"
          />
          <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-500">
            <span aria-hidden="true" className={activeBoardId ? "h-2 w-2 rounded-full bg-teal-500 shadow-[0_0_8px_#2dd4bf]" : "h-2 w-2 rounded-full bg-amber-400"} />
            {activeBoardId ? "Saved to your account" : "Not saved yet"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={undoBoardState} disabled={!canUndo} title="Undo (Ctrl+Z)" aria-label="Undo" className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-300 bg-white text-slate-900 hover:bg-slate-50 disabled:opacity-40">
            <BoardIcon path="M8 5 4 9l4 4M4 9h10a5 5 0 0 1 0 10h-3" />
          </button>
          <button type="button" onClick={redoBoardState} disabled={!canRedo} title="Redo" aria-label="Redo" className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-300 bg-white text-slate-900 hover:bg-slate-50 disabled:opacity-40">
            <BoardIcon path="m16 5 4 4-4 4m4-4H10a5 5 0 0 0 0 10h3" />
          </button>
          <span className="mx-1 hidden h-6 w-px bg-slate-200 sm:block" />
          <button
            type="button"
            aria-expanded={showBoardsPanel}
            onClick={() => togglePanel("boards")}
            className={panelButtonClass(showBoardsPanel)}
          >
            Boards{remoteBoards.length ? ` (${remoteBoards.length})` : ""}
          </button>
          <button
            type="button"
            aria-expanded={showControlsPanel}
            onClick={() => togglePanel("settings")}
            className={panelButtonClass(showControlsPanel)}
          >
            Settings
          </button>
          <button
            type="button"
            aria-expanded={showCopilot}
            onClick={() => togglePanel("assistant")}
            className={`${panelButtonClass(showCopilot)} ${showCopilot ? "" : "!pl-2"}`}
          >
            {/* While the panel is open, the face is at the top of it instead. */}
            {showCopilot ? null : <LogoMark small busy={assistLoading !== null} />}
            Assistant
          </button>
          <details className="relative">
            <summary className="list-none ai-glow cursor-pointer rounded-full border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-900 hover:bg-slate-50">
              {exportingFormat ? `Exporting ${exportingFormat.toUpperCase()}...` : "Share"}
            </summary>
            <div className="absolute right-0 z-30 mt-2 w-[220px] rounded-3xl border border-slate-200 bg-white p-3 shadow-xl">
              <button type="button" onClick={shareBoard} className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2 text-left text-sm font-medium text-slate-900 hover:bg-white">
                Share link
              </button>
              <p className="mt-3 px-2 text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">Download</p>
              <div className="mt-3 grid gap-2">
                {[
                  ["png", "PNG image"],
                  ["jpeg", "JPG image"],
                  ["webp", "WebP image"],
                  ["svg", "SVG vector"],
                ].map(([format, label]) => (
                  <button
                    key={format}
                    type="button"
                    onClick={() => void downloadBoard(format as ExportFormat)}
                    disabled={exportingFormat !== null}
                    className="rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2 text-left text-sm font-medium text-slate-900 hover:bg-white disabled:opacity-60"
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </details>
          <button type="button" onClick={saveBoardToCloud} disabled={remoteSyncSaving} className="rounded-full bg-slate-950 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60">
            {remoteSyncSaving ? "Saving..." : "Save"}
          </button>
        </div>
      </section>

      <section className={`ai-card overflow-hidden rounded-[1.5rem] border border-slate-200 bg-white shadow-sm ${working ? "ai-ring" : ""}`}>
        <div className="flex items-center gap-2 overflow-x-auto border-b border-teal-100 bg-gradient-to-r from-teal-50/80 via-white to-indigo-50/80 px-3 py-2.5">
          <div role="toolbar" aria-label="Drawing tools" className="flex shrink-0 items-center gap-0.5 rounded-full border border-teal-100 bg-white p-1 shadow-sm">
            {toolRail.map((item) => (
              <button
                key={item.mode}
                type="button"
                aria-pressed={toolMode === item.mode}
                onClick={() => setToolMode(item.mode)}
                className={toolMode === item.mode
                  ? "ai-tab-on flex items-center gap-1.5 whitespace-nowrap rounded-full bg-slate-950 px-3 py-1.5 text-xs font-semibold text-white"
                  : "flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-teal-50 hover:text-teal-900"
                }
              >
                <BoardIcon path={item.icon} />
                {item.label}
              </button>
            ))}
          </div>
          <div className="flex shrink-0 items-center gap-1.5 px-1" aria-label="Ink color">
            {COLOR_SWATCHES.map((color) => (
              <button
                key={color}
                type="button"
                title={`Ink ${color}`}
                aria-pressed={penColor === color}
                onClick={() => setPenColor(color)}
                className={penColor === color
                  ? "h-6 w-6 rounded-full ring-2 ring-teal-500 ring-offset-2"
                  : "h-6 w-6 rounded-full ring-1 ring-slate-300 transition-transform hover:scale-110"
                }
                style={{ backgroundColor: color }}
              />
            ))}
          </div>
          {selectedCount ? (
            <button type="button" onClick={removeSelectedItems} className="shrink-0 rounded-full border border-rose-200 bg-white px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50">
              Delete selected ({selectedCount})
            </button>
          ) : null}
          <div className="ml-auto flex shrink-0 items-center gap-0.5 rounded-full border border-teal-100 bg-white p-1 shadow-sm">
            <button type="button" onClick={() => nudgeZoom(-0.1)} aria-label="Zoom out" className="rounded-full px-2.5 py-1 text-sm font-medium text-slate-700 hover:bg-slate-100">−</button>
            <button type="button" onClick={resetViewport} title="Reset zoom" className="min-w-[3.5rem] rounded-full px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100">{Math.round(viewportScale * 100)}%</button>
            <button type="button" onClick={() => nudgeZoom(0.1)} aria-label="Zoom in" className="rounded-full px-2.5 py-1 text-sm font-medium text-slate-700 hover:bg-slate-100">+</button>
          </div>
        </div>

        <div className="flex flex-col lg:flex-row">
          <div
            ref={boardViewportRef}
            onDragOver={handleBoardDragOver}
            onDragLeave={handleBoardDragLeave}
            onDrop={handleBoardDrop}
            className={`ai-quiet relative flex-1 overflow-hidden ${isCompactViewport ? "h-[62vh] min-h-[420px]" : "h-[72vh] min-h-[480px]"}`}
          >
            {/* Dots that move and zoom with the board. They aren't part of the drawing, so exports stay plain. */}
            <div
              aria-hidden="true"
              className="ai-board-grid pointer-events-none absolute inset-0"
              style={{ backgroundSize: `${28 * viewportScale}px ${28 * viewportScale}px`, backgroundPosition: `${viewportOffset.x}px ${viewportOffset.y}px` }}
            />
            {boardEmpty && !working ? (
              <div className="pointer-events-none absolute inset-0 m-auto flex h-fit w-fit flex-col items-center gap-2 rounded-3xl bg-[#fbfffe] px-6 py-4 text-center">
                <LogoMark />
                <p className="ai-title text-lg font-semibold">Start anywhere</p>
                <p className="max-w-xs text-sm text-slate-500">Draw, paste an image, or open the Assistant and describe what you want to see.</p>
              </div>
            ) : null}
            {working ? (
              <div role="status" className="ai-rise pointer-events-none absolute inset-x-0 top-4 z-20 mx-auto flex w-fit items-center gap-2.5 rounded-full border border-teal-200 bg-white/95 py-1.5 pl-2 pr-4 text-sm font-medium shadow-lg">
                <LogoMark small busy />
                <span className="ai-shimmer">{working}</span>
              </div>
            ) : null}
            {imageDropActive ? (
              <div className="pointer-events-none absolute inset-3 z-30 flex items-center justify-center rounded-2xl border-2 border-dashed border-teal-400 bg-teal-50/80 text-sm font-semibold text-teal-800">
                Drop the image to add it to the board
              </div>
            ) : null}
            <div className="absolute left-0 top-0" style={{ width: CANVAS_WIDTH, height: CANVAS_HEIGHT, transform: boardTransform, transformOrigin: "top left" }}>
              {sourceAttachmentUrl && (sourceOverlayKind === "image" || sourceOverlayKind === "pdf") ? (
                <img src={sourceAttachmentUrl} alt="workspace source overlay" className="pointer-events-none absolute inset-0 h-full w-full object-contain opacity-25" />
              ) : null}

              {boardImages.map((image) => (
                <img
                  key={image.id}
                  src={image.src}
                  alt={image.name}
                  className="pointer-events-none absolute rounded-2xl border border-slate-200 bg-white/70 object-contain shadow-sm"
                  style={{ left: image.x, top: image.y, width: image.width, height: image.height }}
                />
              ))}

              {shapes.map((shape) => {
                if (shape.kind !== "rectangle") return null;
                const selected = selectedShapeIds.includes(shape.id);
                return (
                  <div
                    key={shape.id}
                    className={selected
                      ? "absolute rounded-2xl border-2 border-teal-500 bg-white/10 shadow-sm"
                      : "absolute rounded-2xl border border-slate-300 bg-white/10 shadow-sm"
                    }
                    style={{ left: shape.x, top: shape.y, width: shape.width, minHeight: shape.height }}
                    onPointerDown={(event) => handleRectangleFramePointerDown(shape.id, event)}
                  >
                    <div className="pointer-events-none px-3 pt-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
                      Frame
                    </div>
                    <textarea
                      value={shape.text}
                      onPointerDown={(event) => {
                        event.stopPropagation();
                        selectShape(shape.id, event.shiftKey);
                      }}
                      onFocus={() => selectShape(shape.id, false)}
                      onChange={(event) => updateRectangleText(shape.id, event.target.value)}
                      placeholder="Type inside the box"
                      className="w-full resize-none bg-transparent px-3 pb-3 pt-2 text-sm leading-6 text-slate-900 outline-none"
                      style={{ minHeight: Math.max(32, shape.height - 28) }}
                    />
                  </div>
                );
              })}

              <canvas
                ref={canvasRef}
                width={CANVAS_WIDTH}
                height={CANVAS_HEIGHT}
                className="absolute inset-0 h-full w-full touch-none"
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={finishPointerAction}
                onPointerCancel={finishPointerAction}
              />

              <svg viewBox={`0 0 ${CANVAS_WIDTH} ${CANVAS_HEIGHT}`} className="absolute inset-0 h-full w-full pointer-events-none">
                {selectedStrokeIds.map((strokeId) => {
                  const stroke = strokes.find((item) => item.id === strokeId);
                  if (!stroke) return null;
                  const bounds = getStrokeBounds(stroke);
                  return (
                    <rect
                      key={`stroke-selection-${strokeId}`}
                      x={Math.max(0, bounds.x - 8)}
                      y={Math.max(0, bounds.y - 8)}
                      width={Math.max(16, bounds.width + 16)}
                      height={Math.max(16, bounds.height + 16)}
                      fill="rgba(20,184,166,0.06)"
                      stroke="#0d9488"
                      strokeDasharray="8 6"
                      strokeWidth={2}
                    />
                  );
                })}
                {selectedImageIds.map((imageId) => {
                  const image = boardImages.find((item) => item.id === imageId);
                  if (!image) return null;
                  return (
                    <rect
                      key={`image-selection-${imageId}`}
                      x={Math.max(0, image.x - 8)}
                      y={Math.max(0, image.y - 8)}
                      width={Math.max(16, image.width + 16)}
                      height={Math.max(16, image.height + 16)}
                      rx={20}
                      fill="rgba(20,184,166,0.06)"
                      stroke="#0d9488"
                      strokeDasharray="8 6"
                      strokeWidth={2}
                    />
                  );
                })}
                {shapes.filter((shape) => shape.kind === "arrow").map((shape) => renderBoardShape(shape, selectedShapeIds.includes(shape.id), canManipulateSelection, handleShapePointerDown))}
                {draftShape ? renderDraftShape(draftShape, penColor) : null}
                {selectionBoxRect ? (
                  <rect
                    x={selectionBoxRect.x}
                    y={selectionBoxRect.y}
                    width={selectionBoxRect.width}
                    height={selectionBoxRect.height}
                    fill="rgba(20,184,166,0.08)"
                    stroke="#0d9488"
                    strokeDasharray="8 6"
                    strokeWidth={2}
                  />
                ) : null}
                {canManipulateSelection && shapes.map((shape) => {
                  if (!selectedShapeIds.includes(shape.id)) return null;
                  if (shape.kind === "rectangle") {
                    return renderRectangleHandles(shape, startRectangleResize);
                  }
                  return renderArrowHandles(shape, startArrowHandleDrag);
                })}
                {canManipulateSelection && boardImages.map((image) => selectedImageIds.includes(image.id) ? renderImageHandles(image, startImageResize) : null)}
              </svg>

              {notes.map((note) => {
                const selected = selectedNoteIds.includes(note.id);
                if (note.variant) {
                  const editingThis = editingNoteId === note.id;
                  return (
                    <div
                      key={note.id}
                      className={toolMode === "select" ? "absolute cursor-grab" : "absolute"}
                      style={{ left: note.x, top: note.y, width: note.width, height: note.height }}
                      onPointerDown={(event) => handleNoteHeaderPointerDown(note.id, event)}
                      onDoubleClick={() => setEditingNoteId(note.id)}
                      title="Double-click to edit"
                    >
                      {note.variant === "node" ? renderNodeBackground(note, selected) : selected ? <div className="pointer-events-none absolute inset-0 rounded-lg ring-2 ring-teal-500" /> : null}
                      {editingThis ? (
                        <textarea
                          autoFocus
                          value={note.text}
                          onChange={(event) => updateNoteText(note.id, event.target.value)}
                          onBlur={() => setEditingNoteId(null)}
                          onKeyDown={(event) => event.key === "Escape" && setEditingNoteId(null)}
                          onPointerDown={(event) => event.stopPropagation()}
                          className="absolute inset-1 resize-none rounded-lg bg-white/90 p-1 text-center text-sm leading-5 text-slate-900 outline-none ring-2 ring-teal-400"
                        />
                      ) : (
                        <div
                          className={note.variant === "node"
                            ? "pointer-events-none absolute inset-0 flex items-center justify-center whitespace-pre-wrap break-words px-4 text-center text-[14px] font-medium leading-5 text-slate-900"
                            : "pointer-events-none absolute inset-0 flex items-center justify-center text-center leading-tight"}
                          style={note.variant === "label" ? { fontSize: note.fontSize ?? 13, color: note.color, fontWeight: (note.fontSize ?? 13) >= 17 ? 600 : 500 } : undefined}
                        >
                          {note.variant === "label" ? <span className="whitespace-pre-wrap break-words rounded-md bg-white/85 px-1">{note.text}</span> : note.text}
                        </div>
                      )}
                      {selected && canManipulateSelection && !editingThis ? renderNoteHandles(note, startNoteResize) : null}
                    </div>
                  );
                }
                return (
                  <div
                    key={note.id}
                    className={selected ? "absolute rounded-2xl border-2 border-teal-500 shadow-sm" : "absolute rounded-2xl border border-amber-200 shadow-sm"}
                    style={{ left: note.x, top: note.y, width: note.width, minHeight: note.height, backgroundColor: note.color }}
                    onPointerDown={(event) => handleNoteBodyPointerDown(note.id, event)}
                  >
                    <div
                      className="flex cursor-grab items-center justify-between rounded-t-2xl border-b border-amber-200 px-3 py-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-amber-900"
                      onPointerDown={(event) => handleNoteHeaderPointerDown(note.id, event)}
                    >
                      <span>Note</span>
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          setNotes((current) => current.filter((item) => item.id !== note.id));
                          setSelectedNoteIds((current) => current.filter((item) => item !== note.id));
                        }}
                        className="pointer-events-auto rounded-full border border-amber-300 bg-white px-2 py-0.5 text-[10px] font-medium text-slate-700"
                      >
                        Remove
                      </button>
                    </div>
                    <textarea
                      value={note.text}
                      onChange={(event) => updateNoteText(note.id, event.target.value)}
                      className="w-full resize-none rounded-b-2xl bg-transparent px-3 py-3 text-sm leading-6 text-slate-900 outline-none"
                      style={{ minHeight: note.height - 40 }}
                    />
                    {selected && canManipulateSelection ? renderNoteHandles(note, startNoteResize) : null}
                  </div>
                );
              })}
            </div>

          </div>

          {showBoardsPanel ? (
            <aside className="ai-rise border-t border-teal-100 bg-gradient-to-b from-teal-50/60 to-indigo-50/50 lg:w-[340px] lg:shrink-0 lg:border-l lg:border-t-0">
              <div className="space-y-4 p-4 lg:h-[72vh] lg:overflow-y-auto">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-sm font-semibold text-slate-950">Boards</p>
                  <button type="button" onClick={() => setShowBoardsPanel(false)} className="rounded-full border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50">
                    Close
                  </button>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={createNewBoard} className="rounded-full bg-slate-950 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800">
                    New board
                  </button>
                  <button type="button" onClick={clearBoard} className="rounded-full border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-900 hover:bg-slate-50">
                    Clear this board
                  </button>
                  <button type="button" onClick={() => loadBoardFromCloud()} disabled={remoteSyncLoading} className="rounded-full border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-900 hover:bg-slate-50 disabled:opacity-60">
                    {remoteSyncLoading ? "Loading..." : "Refresh list"}
                  </button>
                </div>

                <div className="ai-card rounded-2xl border border-slate-200 bg-white p-3.5">
                  <p className={sectionTitleClass}>Saved boards in this project</p>
                  <div className="mt-3 space-y-2">
                    {remoteBoards.length ? remoteBoards.map((board) => (
                      <div key={board.boardId} className={board.boardId === activeBoardId ? "rounded-2xl border border-teal-300 bg-teal-50 px-3 py-3" : "rounded-2xl border border-slate-200 bg-white px-3 py-3"}>
                        <div className="flex flex-col gap-2">
                          <div className="min-w-0">
                            {renamingBoardId === board.boardId ? (
                              <div className="space-y-2">
                                <input
                                  value={renameDraft}
                                  onChange={(event) => setRenameDraft(event.target.value)}
                                  className="w-full rounded-xl border border-slate-300 px-3 py-1.5 text-sm text-slate-900 outline-none focus:border-slate-900"
                                />
                                <div className="flex flex-wrap gap-2">
                                  <button type="button" onClick={() => void renameBoardInCloud(board.boardId, renameDraft)} className="rounded-full border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-900 hover:bg-slate-50">
                                    Save
                                  </button>
                                  <button type="button" onClick={() => { setRenamingBoardId(null); setRenameDraft(""); }} className="rounded-full border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-900 hover:bg-slate-50">
                                    Cancel
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <>
                                <p className="truncate text-sm font-medium text-slate-900">{board.boardName}</p>
                                <p className="mt-1 text-xs text-slate-500">Saved {formatSavedAt(board.savedAt)}</p>
                              </>
                            )}
                          </div>
                          <div className="flex gap-2">
                            <button type="button" onClick={() => loadBoardFromCloud(board.boardId)} className="rounded-full border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-900 hover:bg-slate-50">
                              Open
                            </button>
                            <button type="button" onClick={() => { setRenamingBoardId(board.boardId); setRenameDraft(board.boardName); }} className="rounded-full border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-900 hover:bg-slate-50">
                              Rename
                            </button>
                            <button type="button" onClick={() => deleteBoardFromCloud(board.boardId)} className="rounded-full border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-900 hover:bg-slate-50">
                              Delete
                            </button>
                          </div>
                        </div>
                      </div>
                    )) : <p className="text-sm text-slate-500">No saved boards yet.</p>}
                  </div>
                </div>

                <details className="ai-card rounded-2xl border border-slate-200 bg-white p-3.5">
                  <summary className="cursor-pointer text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">New board from a template</summary>
                  <div className="mt-3">
                  <div>
                    <div className="mt-2 grid gap-2">
                      {BOARD_PRESETS.map((preset) => (
                        <button key={preset.id} type="button" onClick={() => applyBoardPreset(preset.id)} className="rounded-2xl border border-slate-200 bg-white px-3 py-2 text-left text-sm font-medium text-slate-900 hover:bg-slate-50">
                          <span className="block">{preset.label}</span>
                          <span className="mt-1 block text-xs font-normal leading-5 text-slate-500">{preset.description}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  </div>
                </details>
              </div>
            </aside>
          ) : null}

          {showControlsPanel ? (
            <aside className="ai-rise border-t border-teal-100 bg-gradient-to-b from-teal-50/60 to-indigo-50/50 lg:w-[340px] lg:shrink-0 lg:border-l lg:border-t-0">
              <div className="space-y-4 p-4 lg:h-[72vh] lg:overflow-y-auto">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-sm font-semibold text-slate-950">Settings</p>
                  <button type="button" onClick={() => setShowControlsPanel(false)} className="rounded-full border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50">
                    Close
                  </button>
                </div>

                <details className="ai-card rounded-2xl border border-slate-200 bg-white p-3.5" open>
                  <summary className="cursor-pointer text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">Pen &amp; notes</summary>
                  <div className="mt-3">
                  <div>
                    <div className="grid grid-cols-3 gap-3">
                      <label className="block text-xs font-medium text-slate-700">
                        Pen color
                        <input type="color" value={penColor} onChange={(event) => setPenColor(event.target.value)} className="mt-2 h-11 w-full rounded-xl border border-slate-300 bg-white p-1" />
                      </label>
                      <label className="block text-xs font-medium text-slate-700">
                        Note color
                        <input type="color" value={noteColor} onChange={(event) => setNoteColor(event.target.value)} className="mt-2 h-11 w-full rounded-xl border border-slate-300 bg-white p-1" />
                      </label>
                      <label className="block text-xs font-medium text-slate-700">
                        Pen width
                        <input type="range" min={1} max={12} value={penWidth} onChange={(event) => setPenWidth(Number(event.target.value))} className="mt-3 w-full" />
                        <span className="mt-1 block text-xs text-slate-500">{penWidth}px</span>
                      </label>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {NOTE_COLOR_SWATCHES.map((color) => (
                        <button
                          key={color}
                          type="button"
                          title={`Use note color ${color}`}
                          onClick={() => setNoteColor(color)}
                          className={noteColor === color
                            ? "h-7 w-7 rounded-full ring-2 ring-slate-950 ring-offset-2"
                            : "h-7 w-7 rounded-full ring-1 ring-slate-200"
                          }
                          style={{ backgroundColor: color }}
                        />
                      ))}
                    </div>
                  </div>

                  </div>
                </details>

                <details className="ai-card rounded-2xl border border-slate-200 bg-white p-3.5">
                  <summary className="cursor-pointer text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">Images &amp; overlays</summary>
                  <div className="mt-3">
                  <div>
                    <label className="mt-2 block text-xs font-medium text-slate-700">
                      Source overlay
                      <input type="file" accept="image/*,.pdf" onChange={handleSourceAttachment} className="mt-2 block w-full text-xs text-slate-600" />
                    </label>
                    <label className="mt-3 block text-xs font-medium text-slate-700">
                      Add image to board
                      <input type="file" accept="image/*" onChange={handleBoardImageAttachment} className="mt-2 block w-full text-xs text-slate-600" />
                      <span className="mt-2 block text-[11px] text-slate-500">Paste copied images with Ctrl+V or use the assistant image action.</span>
                    </label>
                    {sourceAttachmentName ? (
                      <div className="mt-3 rounded-2xl border border-slate-200 bg-white px-3 py-3 text-xs text-slate-600">
                        {sourceAttachmentName}
                        {sourceOverlayKind === "pdf" ? ` • page ${pdfCurrentPage} of ${pdfPageCount}` : ""}
                      </div>
                    ) : null}
                    {sourceOverlayKind === "pdf" ? (
                      <div className="mt-3 rounded-2xl border border-slate-200 bg-white px-3 py-3 text-xs text-slate-600">
                        <div className="flex items-center justify-between gap-2">
                          <button type="button" onClick={() => void goToPdfPage(pdfCurrentPage - 1)} disabled={pdfLoading || pdfCurrentPage <= 1} className="rounded-full border border-slate-300 px-3 py-1 font-medium text-slate-700 disabled:opacity-50">
                            Prev
                          </button>
                          <span>{pdfLoading ? "Rendering..." : `Page ${pdfCurrentPage} / ${pdfPageCount}`}</span>
                          <button type="button" onClick={() => void goToPdfPage(pdfCurrentPage + 1)} disabled={pdfLoading || pdfCurrentPage >= pdfPageCount} className="rounded-full border border-slate-300 px-3 py-1 font-medium text-slate-700 disabled:opacity-50">
                            Next
                          </button>
                        </div>
                      </div>
                    ) : null}
                  </div>
                  </div>
                </details>

              </div>
            </aside>
          ) : null}

          {showCopilot ? (
            <aside className="ai-rise border-t border-teal-100 bg-gradient-to-b from-teal-50/60 to-indigo-50/50 lg:w-[340px] lg:shrink-0 lg:border-l lg:border-t-0">
              <div className="space-y-4 p-4 lg:h-[72vh] lg:overflow-y-auto">
                <div className="flex items-center justify-between gap-3">
                  <p className="flex items-center gap-2.5 text-sm font-semibold text-slate-950"><LogoMark busy={assistLoading !== null} />Assistant</p>
                  <button type="button" onClick={() => setShowCopilot(false)} className="rounded-full border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50">
                    Close
                  </button>
                </div>

                {lastAiChange ? (
                  <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-sm text-emerald-950">
                    <p>{lastAiChange}</p>
                    <div className="mt-2 flex gap-2">
                      <button type="button" onClick={() => { undoBoardState(); setLastAiChange(null); }} disabled={!canUndo} className="rounded-full border border-emerald-300 bg-white px-3 py-1 text-xs font-medium text-emerald-900 hover:bg-emerald-100 disabled:opacity-50">
                        Undo
                      </button>
                      <button type="button" onClick={() => setLastAiChange(null)} className="rounded-full px-2 py-1 text-xs text-emerald-800 hover:bg-emerald-100">
                        Dismiss
                      </button>
                    </div>
                  </div>
                ) : null}

                <div className="ai-card rounded-2xl border border-slate-200 bg-white p-3.5">
                  <p className={sectionTitleClass}>Add from a note</p>
                  <div role="radiogroup" aria-label="What to add" className="mt-2 grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
                    {([
                      ["note", "Simple note"],
                      ["diagram", "Diagram"],
                      ["concept-map", "Concept map"],
                      ["flowchart", "Flow chart"],
                    ] as Array<[NoteMode, string]>).map(([mode, label]) => (
                      <button
                        key={mode}
                        type="button"
                        role="radio"
                        aria-checked={noteMode === mode}
                        onClick={() => setNoteMode(mode)}
                        className={noteMode === mode
                          ? "rounded-lg bg-white px-2 py-1.5 text-xs font-semibold text-teal-900 shadow-sm ring-1 ring-teal-200"
                          : "rounded-lg px-2 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-950"}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <div className="ai-composer mt-2">
                    <textarea
                      value={annotationDraft}
                      onChange={(event) => setAnnotationDraft(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) void addFromNote();
                      }}
                      placeholder={noteMode === "note"
                        ? "Type a note to drop on the board"
                        : noteMode === "flowchart"
                          ? "Describe a process: who does what, in what order, and what decisions come up"
                          : noteMode === "concept-map"
                            ? "Paste notes on a topic; Mate-E maps the ideas and how they connect"
                            : "Describe a system, plan or structure; Mate-E draws its parts and links"}
                      className="block min-h-[88px] w-full rounded-[0.9rem] bg-white px-3 py-2 text-sm text-slate-900 outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => void addFromNote()}
                    disabled={!annotationDraft.trim() || assistLoading !== null || (noteMode !== "note" && Boolean(assistEntitlement?.locked))}
                    className="mt-2 rounded-full bg-slate-950 px-4 py-1.5 text-sm font-medium text-white hover:bg-slate-800 disabled:bg-slate-300 disabled:text-slate-600"
                  >
                    {assistLoading === "from-note"
                      ? "Building…"
                      : noteMode === "note" ? "Place on board" : noteMode === "flowchart" ? "Make flow chart" : noteMode === "concept-map" ? "Make concept map" : "Make diagram"}
                  </button>
                </div>

                <div className="ai-card rounded-2xl border border-slate-200 bg-white p-3.5">
                  <p className={sectionTitleClass}>Organize the board</p>
                  <p className="mt-1 text-xs leading-5 text-slate-500">Rearranges what&apos;s already here: groups, sequences and connects your notes, sketches and images, and adds titles and frames.</p>
                  <div className="ai-composer mt-2">
                    <textarea
                      value={organizePrompt}
                      onChange={(event) => setOrganizePrompt(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) void organizeWithMateE();
                      }}
                      placeholder="How should it be organized? e.g. group by owner, make it a timeline, or add the missing steps"
                      className="block min-h-[64px] w-full rounded-[0.9rem] bg-white px-3 py-2 text-sm text-slate-900 outline-none"
                    />
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {[
                      ["Group by theme", "Group these by theme and name each group."],
                      ["Timeline", "Turn this into a timeline in the order things happen."],
                      ["Flow", "Lay this out as a step-by-step flow and add any obvious missing step."],
                      ["Mind map", "Make a mind map around the main idea."],
                    ].map(([label, instruction]) => (
                      <button
                        key={label}
                        type="button"
                        onClick={() => void organizeWithMateE(instruction)}
                        disabled={assistLoading !== null || Boolean(assistEntitlement?.locked)}
                        className="rounded-full border border-teal-200 bg-teal-50 px-3 py-1 text-xs font-medium text-teal-950 hover:bg-teal-100 disabled:opacity-60"
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => void organizeWithMateE()}
                    disabled={assistLoading !== null || Boolean(assistEntitlement?.locked)}
                    className="mt-2 rounded-full bg-slate-950 px-4 py-1.5 text-sm font-medium text-white hover:bg-slate-800 disabled:bg-slate-300 disabled:text-slate-600"
                  >
                    {assistLoading === "organize" ? "Organizing…" : "Organize"}
                  </button>
                </div>

                <div className="ai-card rounded-2xl border border-slate-200 bg-white p-3.5">
                  <p className={sectionTitleClass}>Generate a drawing</p>
                  <div className="ai-composer mt-2">
                    <textarea
                      value={drawPrompt}
                      onChange={(event) => setDrawPrompt(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) void drawWithMateE();
                      }}
                      placeholder="e.g. the water cycle, a labeled plant cell, our office layout"
                      className="block min-h-[64px] w-full rounded-[0.9rem] bg-white px-3 py-2 text-sm text-slate-900 outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => void drawWithMateE()}
                    disabled={assistLoading !== null || !drawPrompt.trim() || Boolean(assistEntitlement?.locked)}
                    className="mt-2 rounded-full bg-slate-950 px-4 py-1.5 text-sm font-medium text-white hover:bg-slate-800 disabled:bg-slate-300 disabled:text-slate-600"
                  >
                    {assistLoading === "drawing" ? "Drawing… (about 20s)" : "Draw it"}
                  </button>
                  <p className="mt-1.5 text-[11px] text-slate-500">Drawn with the pen, arrow and text tools, so every line can be moved, erased or edited.</p>
                </div>

                {assistEntitlement ? (
                  <div className={assistEntitlement.locked
                    ? "rounded-2xl border border-amber-200 bg-amber-50 px-3 py-3 text-sm text-amber-950"
                    : "rounded-2xl border border-slate-200 bg-white px-3 py-3 text-sm text-slate-700"
                  }>
                    <p>{assistEntitlement.message}</p>
                    {!assistEntitlement.premiumActive ? (
                      <div className="mt-3">
                        <Link href="/billing" className="rounded-full border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-900 hover:bg-slate-50">
                          Upgrade to Premium
                        </Link>
                      </div>
                    ) : null}
                  </div>
                ) : null}

                <div className="ai-card rounded-2xl border border-slate-200 bg-white p-3.5">
                  <p className={sectionTitleClass}>What I notice</p>
                  {observations.length ? (
                    <ul className="mt-2 space-y-2">
                      {observations.map((item) => (
                        <li key={item.id} className="rounded-xl border border-teal-100 bg-teal-50/50 px-3 py-2.5 text-sm leading-5 text-slate-700">
                          <p className="break-words">{item.text}</p>
                          <button
                            type="button"
                            onClick={item.run}
                            disabled={assistLoading !== null || addingGoals || Boolean(item.needsAi && assistEntitlement?.locked)}
                            className="mt-2 rounded-full border border-teal-200 bg-white px-3 py-1 text-xs font-medium text-teal-950 hover:bg-teal-100 disabled:opacity-60"
                          >
                            {item.action}
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-1 text-xs leading-5 text-slate-500">
                      {notes.length ? "No loose ends right now." : "Add a few notes and I'll point out to-dos, repeats and notes that aren't linked yet."}
                    </p>
                  )}
                </div>

                {recentActivity.length ? (
                  <details className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
                    <summary className="cursor-pointer text-xs font-semibold uppercase tracking-[0.12em] text-slate-500">Recent activity</summary>
                    <div className="mt-3 space-y-2">
                      {recentActivity.map((item) => (
                        <div key={`${item.createdAt}-${item.content}`} className="rounded-2xl border border-slate-200 bg-white px-3 py-3 text-sm leading-6 text-slate-700">
                          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">{item.role === "assistant" ? "Mate-E" : "You"} • {formatSavedAt(item.createdAt)}</p>
                          <p className="mt-1">{truncateText(item.content, 140)}</p>
                        </div>
                      ))}
                    </div>
                  </details>
                ) : null}

                {savedNotes.length ? (
                  <details className="ai-card rounded-2xl border border-slate-200 bg-white p-3.5">
                    <summary className="cursor-pointer text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">Saved notes ({savedNotes.length})</summary>
                    <p className="mt-2 text-xs leading-5 text-slate-500">Notes kept with an older version of this board.</p>
                    <ul className="mt-2 space-y-2">
                      {savedNotes.map((text) => (
                        <li key={text} className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-700">
                          <p className="break-words">{text}</p>
                          <button type="button" onClick={() => placeSavedNote(text)} className="mt-2 rounded-full border border-teal-200 bg-teal-50 px-3 py-1 text-xs font-medium text-teal-950 hover:bg-teal-100">
                            Put on board
                          </button>
                        </li>
                      ))}
                    </ul>
                  </details>
                ) : null}
              </div>
            </aside>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-teal-100 px-4 py-2 text-xs text-slate-500">
          <span>{boardSummary}</span>
          {sourceAttachmentName ? <span>Overlay: {sourceAttachmentName}</span> : null}
          <span className="ml-auto hidden sm:inline">Paste images with Ctrl+V</span>
        </div>
      </section>
    </div>
  );
}

function BoardIcon({ path }: { path: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 shrink-0">
      <path d={path} />
    </svg>
  );
}

function getBoardPoint(
  clientX: number,
  clientY: number,
  viewport: HTMLDivElement | null,
  offset: { x: number; y: number },
  scale: number
) {
  if (!viewport) return null;
  const rect = viewport.getBoundingClientRect();
  return {
    x: clamp((clientX - rect.left - offset.x) / scale, 0, CANVAS_WIDTH),
    y: clamp((clientY - rect.top - offset.y) / scale, 0, CANVAS_HEIGHT),
  };
}

function renderBoardShape(
  shape: BoardShape,
  selected: boolean,
  interactive: boolean,
  onPointerDown: (shapeId: string, event: React.PointerEvent<SVGElement>) => void
) {
  const strokeWidth = selected ? 4 : 3;
  if (shape.kind === "rectangle") {
    return (
      <rect
        key={shape.id}
        x={shape.x}
        y={shape.y}
        width={shape.width}
        height={shape.height}
        rx={18}
        fill="transparent"
        stroke={shape.color}
        strokeDasharray={selected ? "10 6" : undefined}
        strokeWidth={strokeWidth}
        pointerEvents={interactive ? "auto" : "none"}
        onPointerDown={(event) => onPointerDown(shape.id, event)}
      />
    );
  }

  return (
    <g key={shape.id} pointerEvents={interactive ? "auto" : "none"} onPointerDown={(event) => onPointerDown(shape.id, event)}>
      <line x1={shape.start.x} y1={shape.start.y} x2={shape.end.x} y2={shape.end.y} stroke={shape.color} strokeWidth={strokeWidth} strokeDasharray={selected ? "10 6" : undefined} />
      {renderArrowHead(shape)}
    </g>
  );
}

function renderDraftShape(draftShape: DraftShape, color: string) {
  const shape = toBoardShape(draftShape, color);
  return shape ? renderBoardShape(shape, false, false, () => undefined) : null;
}

function renderRectangleHandles(shape: BoardRectangle, onStartResize: (shape: BoardRectangle, handle: ResizeHandle, event: React.PointerEvent<SVGCircleElement>) => void) {
  const handles: Array<{ handle: ResizeHandle; x: number; y: number }> = [
    { handle: "nw", x: shape.x, y: shape.y },
    { handle: "ne", x: shape.x + shape.width, y: shape.y },
    { handle: "sw", x: shape.x, y: shape.y + shape.height },
    { handle: "se", x: shape.x + shape.width, y: shape.y + shape.height },
  ];
  return handles.map((item) => (
    <circle
      key={`${shape.id}-${item.handle}`}
      cx={item.x}
      cy={item.y}
      r={7}
      fill="#ffffff"
      stroke="#0d9488"
      strokeWidth={2}
      pointerEvents="auto"
      onPointerDown={(event) => onStartResize(shape, item.handle, event)}
    />
  ));
}

function renderArrowHandles(shape: BoardArrow, onStartDrag: (shape: BoardArrow, edge: "start" | "end", event: React.PointerEvent<SVGCircleElement>) => void) {
  return [
    <circle
      key={`${shape.id}-start`}
      cx={shape.start.x}
      cy={shape.start.y}
      r={7}
      fill="#ffffff"
      stroke="#0d9488"
      strokeWidth={2}
      pointerEvents="auto"
      onPointerDown={(event) => onStartDrag(shape, "start", event)}
    />,
    <circle
      key={`${shape.id}-end`}
      cx={shape.end.x}
      cy={shape.end.y}
      r={7}
      fill="#ffffff"
      stroke="#0d9488"
      strokeWidth={2}
      pointerEvents="auto"
      onPointerDown={(event) => onStartDrag(shape, "end", event)}
    />,
  ];
}

function renderNoteHandles(note: BoardNote, onStartResize: (note: BoardNote, handle: ResizeHandle, event: React.PointerEvent<HTMLButtonElement>) => void) {
  const positions: Array<{ handle: ResizeHandle; className: string }> = [
    { handle: "nw", className: "left-[-6px] top-[-6px] cursor-nwse-resize" },
    { handle: "ne", className: "right-[-6px] top-[-6px] cursor-nesw-resize" },
    { handle: "sw", className: "bottom-[-6px] left-[-6px] cursor-nesw-resize" },
    { handle: "se", className: "bottom-[-6px] right-[-6px] cursor-nwse-resize" },
  ];
  return positions.map((item) => (
    <button
      key={`${note.id}-${item.handle}`}
      type="button"
      aria-label={`Resize note ${item.handle}`}
      onPointerDown={(event) => onStartResize(note, item.handle, event)}
      className={`absolute h-3.5 w-3.5 rounded-full border-2 border-teal-500 bg-white ${item.className}`}
    />
  ));
}

function renderArrowHead(shape: BoardArrow) {
  return <polygon points={getArrowHeadPoints(shape)} fill={shape.color} />;
}

function getArrowHeadPoints(shape: BoardArrow) {
  const angle = Math.atan2(shape.end.y - shape.start.y, shape.end.x - shape.start.x);
  const size = 12;
  const left = {
    x: shape.end.x - size * Math.cos(angle - Math.PI / 6),
    y: shape.end.y - size * Math.sin(angle - Math.PI / 6),
  };
  const right = {
    x: shape.end.x - size * Math.cos(angle + Math.PI / 6),
    y: shape.end.y - size * Math.sin(angle + Math.PI / 6),
  };

  return `${round2(shape.end.x)},${round2(shape.end.y)} ${round2(left.x)},${round2(left.y)} ${round2(right.x)},${round2(right.y)}`;
}

function toBoardShape(draftShape: DraftShape, color: string): BoardShape | null {
  if (draftShape.kind === "rectangle") {
    const width = Math.abs(draftShape.current.x - draftShape.start.x);
    const height = Math.abs(draftShape.current.y - draftShape.start.y);
    if (width < 8 || height < 8) return null;
    return {
      id: `rect-${Date.now()}`,
      kind: "rectangle",
      x: Math.min(draftShape.start.x, draftShape.current.x),
      y: Math.min(draftShape.start.y, draftShape.current.y),
      width,
      height,
      color,
      text: "",
    };
  }

  const length = Math.hypot(draftShape.current.x - draftShape.start.x, draftShape.current.y - draftShape.start.y);
  if (length < 10) return null;
  return {
    id: `arrow-${Date.now()}`,
    kind: "arrow",
    start: draftShape.start,
    end: draftShape.current,
    color,
  };
}

function drawStroke(context: CanvasRenderingContext2D, stroke: Stroke) {
  if (!stroke.points.length) return;

  context.strokeStyle = stroke.color;
  context.lineWidth = stroke.width;
  context.lineJoin = "round";
  context.lineCap = "round";
  context.beginPath();
  context.moveTo(stroke.points[0].x, stroke.points[0].y);
  for (const point of stroke.points.slice(1)) {
    context.lineTo(point.x, point.y);
  }
  context.stroke();
}

async function renderBoardSnapshot({
  sourceAttachmentUrl,
  strokes,
  shapes,
  notes,
  images,
  mimeType = "image/png",
  quality,
}: {
  sourceAttachmentUrl: string | null;
  strokes: Stroke[];
  shapes: BoardShape[];
  notes: BoardNote[];
  images: BoardImage[];
  mimeType?: "image/png" | "image/jpeg" | "image/webp";
  quality?: number;
}) {
  const canvas = window.document.createElement("canvas");
  canvas.width = CANVAS_WIDTH;
  canvas.height = CANVAS_HEIGHT;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas unavailable");

  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

  if (sourceAttachmentUrl) {
    const image = await loadImage(sourceAttachmentUrl);
    context.save();
    context.globalAlpha = 0.3;
    drawContainedImage(context, image, CANVAS_WIDTH, CANVAS_HEIGHT);
    context.restore();
  }

  for (const boardImage of images) {
    const image = await loadImage(boardImage.src);
    context.drawImage(image, boardImage.x, boardImage.y, boardImage.width, boardImage.height);
  }

  for (const stroke of strokes) drawStroke(context, stroke);
  for (const shape of shapes) drawShapeOnCanvas(context, shape);
  for (const note of notes) drawNoteOnCanvas(context, note);

  return canvas.toDataURL(mimeType, quality);
}

function renderBoardSvg({
  sourceAttachmentUrl,
  strokes,
  shapes,
  notes,
  images,
}: {
  sourceAttachmentUrl: string | null;
  strokes: Stroke[];
  shapes: BoardShape[];
  notes: BoardNote[];
  images: BoardImage[];
}) {
  const parts = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${CANVAS_WIDTH}" height="${CANVAS_HEIGHT}" viewBox="0 0 ${CANVAS_WIDTH} ${CANVAS_HEIGHT}">`,
    `<rect width="100%" height="100%" fill="#ffffff" />`,
  ];

  if (sourceAttachmentUrl?.startsWith("data:")) {
    parts.push(`<image href="${escapeAttribute(sourceAttachmentUrl)}" x="0" y="0" width="${CANVAS_WIDTH}" height="${CANVAS_HEIGHT}" opacity="0.3" preserveAspectRatio="xMidYMid meet" />`);
  }

  for (const image of images) {
    parts.push(`<image href="${escapeAttribute(image.src)}" x="${round2(image.x)}" y="${round2(image.y)}" width="${round2(image.width)}" height="${round2(image.height)}" preserveAspectRatio="xMidYMid meet" />`);
  }

  for (const stroke of strokes) {
    if (!stroke.points.length) continue;
    const path = stroke.points.map((point, index) => `${index === 0 ? "M" : "L"} ${round2(point.x)} ${round2(point.y)}`).join(" ");
    parts.push(`<path d="${path}" fill="none" stroke="${escapeAttribute(stroke.color)}" stroke-width="${round2(stroke.width)}" stroke-linecap="round" stroke-linejoin="round" />`);
  }

  for (const shape of shapes) {
    if (shape.kind === "rectangle") {
      parts.push(`<rect x="${round2(shape.x)}" y="${round2(shape.y)}" width="${round2(shape.width)}" height="${round2(shape.height)}" rx="18" fill="none" stroke="${escapeAttribute(shape.color)}" stroke-width="3" />`);
      const textLines = wrapSvgText(shape.text || "", Math.max(80, shape.width - 24), Math.max(2, Math.floor((shape.height - 36) / 22)));
      textLines.forEach((line, index) => {
        parts.push(`<text x="${round2(shape.x + 12)}" y="${round2(shape.y + 34 + index * 22)}" font-family="Aptos, sans-serif" font-size="15" fill="#0F172A">${escapeText(line)}</text>`);
      });
      continue;
    }

    parts.push(`<line x1="${round2(shape.start.x)}" y1="${round2(shape.start.y)}" x2="${round2(shape.end.x)}" y2="${round2(shape.end.y)}" stroke="${escapeAttribute(shape.color)}" stroke-width="3" />`);
    parts.push(`<polygon points="${getArrowHeadPoints(shape)}" fill="${escapeAttribute(shape.color)}" />`);
  }

  for (const note of notes) {
    if (note.variant) {
      parts.push(svgVariantNote(note));
      continue;
    }
    parts.push(`<rect x="${round2(note.x)}" y="${round2(note.y)}" width="${round2(note.width)}" height="${round2(note.height)}" rx="18" fill="${escapeAttribute(note.color)}" stroke="#D97706" stroke-width="1.2" />`);
    const textLines = wrapSvgText(note.text, Math.max(80, note.width - 24), Math.max(2, Math.floor((note.height - 30) / 22)));
    textLines.forEach((line, index) => {
      parts.push(`<text x="${round2(note.x + 12)}" y="${round2(note.y + 26 + index * 22)}" font-family="Aptos, sans-serif" font-size="15" fill="#0F172A">${escapeText(line)}</text>`);
    });
  }

  parts.push(`</svg>`);
  return parts.join("");
}

function drawShapeOnCanvas(context: CanvasRenderingContext2D, shape: BoardShape) {
  context.strokeStyle = shape.color;
  context.fillStyle = shape.color;
  context.lineWidth = 3;

  if (shape.kind === "rectangle") {
    context.beginPath();
    context.roundRect(shape.x, shape.y, shape.width, shape.height, 18);
    context.stroke();
    context.fillStyle = "#0F172A";
    context.font = '15px "Aptos", sans-serif';
    wrapText(context, shape.text || "", shape.x + 12, shape.y + 34, Math.max(80, shape.width - 24), 22, Math.max(2, Math.floor((shape.height - 36) / 22)));
    return;
  }

  context.beginPath();
  context.moveTo(shape.start.x, shape.start.y);
  context.lineTo(shape.end.x, shape.end.y);
  context.stroke();

  const angle = Math.atan2(shape.end.y - shape.start.y, shape.end.x - shape.start.x);
  const size = 12;
  context.beginPath();
  context.moveTo(shape.end.x, shape.end.y);
  context.lineTo(shape.end.x - size * Math.cos(angle - Math.PI / 6), shape.end.y - size * Math.sin(angle - Math.PI / 6));
  context.lineTo(shape.end.x - size * Math.cos(angle + Math.PI / 6), shape.end.y - size * Math.sin(angle + Math.PI / 6));
  context.closePath();
  context.fill();
}

function svgVariantNote(note: BoardNote) {
  const parts: string[] = [];
  const { x, y, width: w, height: h } = note;
  if (note.variant === "node") {
    const attrs = `fill="${escapeAttribute(note.color)}" stroke="#64748B" stroke-width="1.5"`;
    if (note.shape === "diamond") parts.push(`<polygon points="${round2(x + w / 2)},${round2(y)} ${round2(x + w)},${round2(y + h / 2)} ${round2(x + w / 2)},${round2(y + h)} ${round2(x)},${round2(y + h / 2)}" ${attrs} />`);
    else if (note.shape === "ellipse") parts.push(`<ellipse cx="${round2(x + w / 2)}" cy="${round2(y + h / 2)}" rx="${round2(w / 2)}" ry="${round2(h / 2)}" ${attrs} />`);
    else parts.push(`<rect x="${round2(x)}" y="${round2(y)}" width="${round2(w)}" height="${round2(h)}" rx="${note.shape === "pill" ? round2(h / 2) : 14}" ${attrs} />`);
  }
  const size = note.variant === "label" ? note.fontSize ?? 13 : 14;
  const lines = wrapSvgText(note.text, Math.max(40, w - (note.variant === "node" ? 28 : 8)), Math.max(1, Math.floor(h / (size + 6))));
  const top = y + h / 2 - ((lines.length - 1) * (size + 5)) / 2 + size / 3;
  lines.forEach((line, index) => {
    parts.push(`<text x="${round2(x + w / 2)}" y="${round2(top + index * (size + 5))}" text-anchor="middle" font-family="Aptos, sans-serif" font-size="${size}" fill="${escapeAttribute(note.variant === "label" ? note.color : "#0F172A")}">${escapeText(line)}</text>`);
  });
  return parts.join("");
}

function drawVariantNoteOnCanvas(context: CanvasRenderingContext2D, note: BoardNote) {
  const { x, y, width: w, height: h } = note;
  if (note.variant === "node") {
    context.fillStyle = note.color;
    context.strokeStyle = "#64748B";
    context.lineWidth = 1.5;
    context.beginPath();
    if (note.shape === "diamond") {
      context.moveTo(x + w / 2, y);
      context.lineTo(x + w, y + h / 2);
      context.lineTo(x + w / 2, y + h);
      context.lineTo(x, y + h / 2);
      context.closePath();
    } else if (note.shape === "ellipse") {
      context.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
    } else {
      context.roundRect(x, y, w, h, note.shape === "pill" ? h / 2 : 14);
    }
    context.fill();
    context.stroke();
  }
  const size = note.variant === "label" ? note.fontSize ?? 13 : 14;
  context.fillStyle = note.variant === "label" ? note.color : "#0F172A";
  context.font = `${size}px "Aptos", sans-serif`;
  context.textAlign = "center";
  const lines = wrapSvgText(note.text, Math.max(40, w - (note.variant === "node" ? 28 : 8)), Math.max(1, Math.floor(h / (size + 6))));
  const top = y + h / 2 - ((lines.length - 1) * (size + 5)) / 2 + size / 3;
  lines.forEach((line, index) => context.fillText(line, x + w / 2, top + index * (size + 5)));
  context.textAlign = "start";
}

function drawNoteOnCanvas(context: CanvasRenderingContext2D, note: BoardNote) {
  if (note.variant) {
    drawVariantNoteOnCanvas(context, note);
    return;
  }
  context.fillStyle = note.color;
  context.strokeStyle = "#D97706";
  context.lineWidth = 1.2;
  context.beginPath();
  context.roundRect(note.x, note.y, note.width, note.height, 18);
  context.fill();
  context.stroke();

  context.fillStyle = "#0F172A";
  context.font = '15px "Aptos", sans-serif';
  wrapText(context, note.text, note.x + 12, note.y + 26, Math.max(80, note.width - 24), 22, Math.max(2, Math.floor((note.height - 30) / 22)));
}

function wrapText(
  context: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
  maxLines: number
) {
  const words = text.split(/\s+/).filter(Boolean);
  let line = "";
  let lineIndex = 0;

  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (context.measureText(next).width > maxWidth && line) {
      context.fillText(line, x, y + lineIndex * lineHeight);
      line = word;
      lineIndex += 1;
      if (lineIndex >= maxLines) break;
    } else {
      line = next;
    }
  }

  if (lineIndex < maxLines && line) {
    context.fillText(line, x, y + lineIndex * lineHeight);
  }
}

function drawContainedImage(context: CanvasRenderingContext2D, image: HTMLImageElement, width: number, height: number) {
  const scale = Math.min(width / image.width, height / image.height);
  const drawWidth = image.width * scale;
  const drawHeight = image.height * scale;
  const x = (width - drawWidth) / 2;
  const y = (height - drawHeight) / 2;
  context.drawImage(image, x, y, drawWidth, drawHeight);
}

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Image failed to load"));
    image.src = src;
  });
}

function createStrokeId() {
  return `stroke-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function splitStrokeByEraser(stroke: Stroke, point: StrokePoint, tolerance: number) {
  if (!stroke.points.length) return [];

  const segments: Stroke[] = [];
  let currentPoints: StrokePoint[] = [];

  for (const strokePoint of stroke.points) {
    const shouldErasePoint = Math.hypot(strokePoint.x - point.x, strokePoint.y - point.y) <= tolerance;
    if (shouldErasePoint) {
      if (currentPoints.length >= 2) {
        segments.push({
          ...stroke,
          id: createStrokeId(),
          points: currentPoints,
        });
      }
      currentPoints = [];
      continue;
    }

    currentPoints = [...currentPoints, strokePoint];
  }

  if (currentPoints.length >= 2) {
    segments.push({
      ...stroke,
      id: createStrokeId(),
      points: currentPoints,
    });
  }

  if (!segments.length && !stroke.points.some((strokePoint) => Math.hypot(strokePoint.x - point.x, strokePoint.y - point.y) <= tolerance)) {
    return [stroke];
  }

  return segments;
}

function createNote(text: string, x: number, y: number, color: string, width = DEFAULT_NOTE_WIDTH, height = DEFAULT_NOTE_HEIGHT): BoardNote {
  return {
    id: `note-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    x,
    y,
    width,
    height,
    text,
    color,
  };
}

function createArrow(start: StrokePoint, end: StrokePoint, color = "#0284C7"): BoardArrow {
  return {
    id: `arrow-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    kind: "arrow",
    start,
    end,
    color,
  };
}

function createEmptySnapshot(): PersistedWhiteboardState {
  return {
    strokes: [],
    shapes: [],
    notes: [],
    images: [],
    annotations: [],
    workspaceGoal: "",
    toolMode: "select",
    viewportScale: 1,
    viewportOffset: { x: 0, y: 0 },
  };
}

function resizeBox(
  origin: { x: number; y: number; width: number; height: number },
  handle: ResizeHandle,
  deltaX: number,
  deltaY: number,
  minWidth: number,
  minHeight: number
) {
  let left = origin.x;
  let right = origin.x + origin.width;
  let top = origin.y;
  let bottom = origin.y + origin.height;

  if (handle === "nw" || handle === "sw") left += deltaX;
  if (handle === "ne" || handle === "se") right += deltaX;
  if (handle === "nw" || handle === "ne") top += deltaY;
  if (handle === "sw" || handle === "se") bottom += deltaY;

  const normalizedLeft = Math.min(left, right);
  const normalizedRight = Math.max(left, right);
  const normalizedTop = Math.min(top, bottom);
  const normalizedBottom = Math.max(top, bottom);

  left = normalizedLeft;
  right = normalizedRight;
  top = normalizedTop;
  bottom = normalizedBottom;

  if (right - left < minWidth) {
    right = left + minWidth;
  }

  if (bottom - top < minHeight) {
    bottom = top + minHeight;
  }

  return {
    x: left,
    y: top,
    width: right - left,
    height: bottom - top,
  };
}

function clampRectToBoard(rect: { x: number; y: number; width: number; height: number }) {
  return {
    x: clamp(rect.x, 0, CANVAS_WIDTH - rect.width),
    y: clamp(rect.y, 0, CANVAS_HEIGHT - rect.height),
    width: clamp(rect.width, 1, CANVAS_WIDTH),
    height: clamp(rect.height, 1, CANVAS_HEIGHT),
  };
}

function findBoardImageAtPoint(images: BoardImage[], point: StrokePoint) {
  return [...images].reverse().find((image) => pointInRect(point, { x: image.x, y: image.y, width: image.width, height: image.height })) ?? null;
}

function toggleId(current: string[], id: string, multi: boolean) {
  if (!multi) return [id];
  return current.includes(id) ? current.filter((item) => item !== id) : [...current, id];
}

function unionIds(a: string[], b: string[]) {
  return Array.from(new Set([...a, ...b]));
}

function normalizeSelectionBox(box: SelectionBox) {
  return {
    x: Math.min(box.start.x, box.current.x),
    y: Math.min(box.start.y, box.current.y),
    width: Math.abs(box.current.x - box.start.x),
    height: Math.abs(box.current.y - box.start.y),
  };
}

function getStrokeBounds(stroke: Stroke) {
  if (!stroke.points.length) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }
  const xs = stroke.points.map((point) => point.x);
  const ys = stroke.points.map((point) => point.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  return {
    x: minX,
    y: minY,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY),
  };
}

function findStrokeAtPoint(strokes: Stroke[], point: StrokePoint) {
  return [...strokes].reverse().find((stroke) => {
    const bounds = getStrokeBounds(stroke);
    const padding = Math.max(8, stroke.width * 2);
    return point.x >= bounds.x - padding
      && point.x <= bounds.x + bounds.width + padding
      && point.y >= bounds.y - padding
      && point.y <= bounds.y + bounds.height + padding;
  }) ?? null;
}

function isPointNearStroke(stroke: Stroke, point: StrokePoint, tolerance: number) {
  if (!stroke.points.length) return false;
  if (stroke.points.length === 1) {
    return Math.hypot(stroke.points[0].x - point.x, stroke.points[0].y - point.y) <= tolerance;
  }

  for (let index = 1; index < stroke.points.length; index += 1) {
    if (distancePointToSegment(point, stroke.points[index - 1], stroke.points[index]) <= tolerance) {
      return true;
    }
  }

  return false;
}

function getShapeBounds(shape: BoardShape) {
  if (shape.kind === "rectangle") {
    return { x: shape.x, y: shape.y, width: shape.width, height: shape.height };
  }
  return {
    x: Math.min(shape.start.x, shape.end.x),
    y: Math.min(shape.start.y, shape.end.y),
    width: Math.abs(shape.end.x - shape.start.x),
    height: Math.abs(shape.end.y - shape.start.y),
  };
}

function isPointNearShape(shape: BoardShape, point: StrokePoint, tolerance: number) {
  if (shape.kind === "rectangle") {
    return pointInRect(point, { x: shape.x, y: shape.y, width: shape.width, height: shape.height }, tolerance);
  }

  return distancePointToSegment(point, shape.start, shape.end) <= tolerance;
}

function pointInRect(point: StrokePoint, rect: { x: number; y: number; width: number; height: number }, padding = 0) {
  return point.x >= rect.x - padding
    && point.x <= rect.x + rect.width + padding
    && point.y >= rect.y - padding
    && point.y <= rect.y + rect.height + padding;
}

function distancePointToSegment(point: StrokePoint, start: StrokePoint, end: StrokePoint) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  if (dx === 0 && dy === 0) {
    return Math.hypot(point.x - start.x, point.y - start.y);
  }

  const t = clamp(((point.x - start.x) * dx + (point.y - start.y) * dy) / (dx * dx + dy * dy), 0, 1);
  const projectedX = start.x + t * dx;
  const projectedY = start.y + t * dy;
  return Math.hypot(point.x - projectedX, point.y - projectedY);
}

function rectsIntersect(a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }) {
  return a.x <= b.x + b.width && a.x + a.width >= b.x && a.y <= b.y + b.height && a.y + a.height >= b.y;
}

function cloneSnapshot(snapshot: PersistedWhiteboardState): PersistedWhiteboardState {
  return JSON.parse(JSON.stringify(snapshot)) as PersistedWhiteboardState;
}

function serializeSnapshot(snapshot: PersistedWhiteboardState) {
  return JSON.stringify(snapshot);
}

function sanitizePersistedState(value: Partial<PersistedWhiteboardState> | null | undefined): PersistedWhiteboardState {
  return {
    strokes: Array.isArray(value?.strokes) ? (value.strokes ?? []).map(sanitizeStroke).filter(Boolean) as Stroke[] : [],
    shapes: Array.isArray(value?.shapes) ? (value.shapes ?? []).map(sanitizeShape).filter(Boolean) as BoardShape[] : [],
    notes: Array.isArray(value?.notes) ? (value.notes ?? []).map(sanitizeNote).filter(Boolean) as BoardNote[] : [],
    images: Array.isArray(value?.images) ? (value.images ?? []).map(sanitizeImage).filter(Boolean) as BoardImage[] : [],
    annotations: Array.isArray(value?.annotations) ? value.annotations.filter((item): item is string => typeof item === "string").slice(0, 8) : [],
    workspaceGoal: typeof value?.workspaceGoal === "string" ? value.workspaceGoal : "",
    toolMode: isToolMode(value?.toolMode) ? value.toolMode : "select",
    viewportScale: clamp(Number(value?.viewportScale) || 1, MIN_ZOOM, 2.5),
    viewportOffset: {
      x: Number(value?.viewportOffset?.x) || 0,
      y: Number(value?.viewportOffset?.y) || 0,
    },
  };
}

function sanitizeStroke(value: unknown): Stroke | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as Record<string, unknown>;
  return {
    id: typeof candidate.id === "string" && candidate.id.trim() ? candidate.id : createStrokeId(),
    color: typeof candidate.color === "string" ? candidate.color : "#0f172a",
    width: clamp(Number(candidate.width) || 3, 1, 20),
    points: Array.isArray(candidate.points)
      ? candidate.points
          .map((point) => {
            if (!point || typeof point !== "object") return null;
            const current = point as Record<string, unknown>;
            return {
              x: clamp(Number(current.x) || 0, 0, CANVAS_WIDTH),
              y: clamp(Number(current.y) || 0, 0, CANVAS_HEIGHT),
            };
          })
          .filter(Boolean) as StrokePoint[]
      : [],
  };
}

function sanitizeShape(value: unknown): BoardShape | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as Record<string, unknown>;
  if (candidate.kind === "rectangle") {
    return {
      id: String(candidate.id || `rect-${Date.now()}`),
      kind: "rectangle",
      x: clamp(Number(candidate.x) || 0, 0, CANVAS_WIDTH),
      y: clamp(Number(candidate.y) || 0, 0, CANVAS_HEIGHT),
      width: clamp(Number(candidate.width) || MIN_RECT_WIDTH, MIN_RECT_WIDTH, CANVAS_WIDTH),
      height: clamp(Number(candidate.height) || MIN_RECT_HEIGHT, MIN_RECT_HEIGHT, CANVAS_HEIGHT),
      color: typeof candidate.color === "string" ? candidate.color : "#0f172a",
      text: typeof candidate.text === "string" ? candidate.text : "",
    };
  }
  if (candidate.kind === "arrow") {
    return {
      id: String(candidate.id || `arrow-${Date.now()}`),
      kind: "arrow",
      start: { x: clamp(Number((candidate.start as Record<string, unknown> | undefined)?.x) || 0, 0, CANVAS_WIDTH), y: clamp(Number((candidate.start as Record<string, unknown> | undefined)?.y) || 0, 0, CANVAS_HEIGHT) },
      end: { x: clamp(Number((candidate.end as Record<string, unknown> | undefined)?.x) || 0, 0, CANVAS_WIDTH), y: clamp(Number((candidate.end as Record<string, unknown> | undefined)?.y) || 0, 0, CANVAS_HEIGHT) },
      color: typeof candidate.color === "string" ? candidate.color : "#0284C7",
    };
  }
  return null;
}

function sanitizeNote(value: unknown): BoardNote | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as Record<string, unknown>;
  const variant = candidate.variant === "node" || candidate.variant === "label" ? candidate.variant : undefined;
  const minWidth = variant === "label" ? 24 : variant === "node" ? 60 : MIN_NOTE_WIDTH;
  const minHeight = variant === "label" ? 16 : variant === "node" ? 36 : MIN_NOTE_HEIGHT;
  return {
    id: String(candidate.id || `note-${Date.now()}`),
    x: clamp(Number(candidate.x) || 0, 0, CANVAS_WIDTH),
    y: clamp(Number(candidate.y) || 0, 0, CANVAS_HEIGHT),
    width: clamp(Number(candidate.width) || DEFAULT_NOTE_WIDTH, minWidth, CANVAS_WIDTH),
    height: clamp(Number(candidate.height) || DEFAULT_NOTE_HEIGHT, minHeight, CANVAS_HEIGHT),
    text: typeof candidate.text === "string" ? candidate.text : "",
    color: typeof candidate.color === "string" ? candidate.color : DEFAULT_NOTE_COLOR,
    ...(variant ? { variant } : {}),
    ...(variant && isNodeShape(candidate.shape) ? { shape: candidate.shape } : {}),
    ...(variant && Number.isFinite(Number(candidate.fontSize)) ? { fontSize: clamp(Number(candidate.fontSize), 10, 40) } : {}),
  };
}

function isNodeShape(value: unknown): value is NodeShape {
  return value === "box" || value === "pill" || value === "diamond" || value === "ellipse";
}

/** Fill and outline for a Mate-E diagram node. */
function renderNodeBackground(note: BoardNote, selected: boolean) {
  const stroke = selected ? "#0ea5e9" : "#64748b";
  const width = selected ? 3 : 1.5;
  const w = note.width;
  const h = note.height;
  return (
    <svg className="pointer-events-none absolute inset-0 overflow-visible" width={w} height={h} viewBox={`0 0 ${w} ${h}`}>
      {note.shape === "diamond" ? (
        <polygon points={`${w / 2},1 ${w - 1},${h / 2} ${w / 2},${h - 1} 1,${h / 2}`} fill={note.color} stroke={stroke} strokeWidth={width} />
      ) : note.shape === "ellipse" ? (
        <ellipse cx={w / 2} cy={h / 2} rx={w / 2 - 1} ry={h / 2 - 1} fill={note.color} stroke={stroke} strokeWidth={width} />
      ) : (
        <rect x={1} y={1} width={w - 2} height={h - 2} rx={note.shape === "pill" ? (h - 2) / 2 : 14} fill={note.color} stroke={stroke} strokeWidth={width} />
      )}
    </svg>
  );
}

function sanitizeImage(value: unknown): BoardImage | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as Record<string, unknown>;
  if (typeof candidate.src !== "string" || !candidate.src) return null;
  return {
    id: String(candidate.id || `image-${Date.now()}`),
    x: clamp(Number(candidate.x) || 0, 0, CANVAS_WIDTH),
    y: clamp(Number(candidate.y) || 0, 0, CANVAS_HEIGHT),
    width: clamp(Number(candidate.width) || DEFAULT_BOARD_IMAGE_WIDTH, MIN_BOARD_IMAGE_WIDTH, CANVAS_WIDTH),
    height: clamp(Number(candidate.height) || DEFAULT_BOARD_IMAGE_HEIGHT, MIN_BOARD_IMAGE_HEIGHT, CANVAS_HEIGHT),
    src: candidate.src,
    name: typeof candidate.name === "string" ? candidate.name : "Board image",
  };
}

function hasMeaningfulBoardContent(snapshot: PersistedWhiteboardState) {
  return Boolean(snapshot.workspaceGoal.trim() || snapshot.annotations.length || snapshot.notes.length || snapshot.images.length || snapshot.shapes.length || snapshot.strokes.length);
}

/** The words of a to-do: a checklist line, or one that starts with a verb. Null for anything else. */
function todoText(line: string) {
  const trimmed = line.trim();
  if (/^(?:[-*]\s*)?\[x\]/i.test(trimmed)) return null;
  const marked = trimmed.match(/^(?:[-*]\s*)?\[ ?\]\s*(.+)$/);
  if (marked) return marked[1].trim();
  const text = trimmed.replace(/^(?:[-*•]|\d+[.)])\s+/, "");
  if (text.length > 200) return null;
  return /^(add|ask|book|build|buy|call|cancel|check|confirm|contact|create|draft|email|finish|fix|follow up|hire|install|investigate|invite|launch|order|organize|pay|plan|prepare|publish|record|register|remind|renew|research|resolve|review|schedule|send|set up|ship|sign|submit|test|update|upload|write)\s+\S/i.test(text) ? text : null;
}

/** 'Call Dana', 'Book the venue' and 2 more */
function quoteSome(texts: string[], limit = 2) {
  const shown = texts.slice(0, limit).map((text) => `“${truncateText(text, 36)}”`);
  const rest = texts.length - shown.length;
  return rest > 0 ? `${shown.join(", ")} and ${rest} more` : shown.join(" and ");
}

function truncateText(value: string, limit: number) {
  const normalized = value.replace(/\s+/g, " ").trim();
  if (normalized.length <= limit) return normalized;
  return `${normalized.slice(0, Math.max(0, limit - 1)).trimEnd()}...`;
}

function formatSavedAt(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "recently";
  return date.toLocaleString();
}

function clamp(value: number, min: number, max: number) {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function round2(value: number) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function isToolMode(value: unknown): value is ToolMode {
  return value === "select" || value === "draw" || value === "erase" || value === "pan" || value === "rectangle" || value === "arrow" || value === "note";
}

function renderImageHandles(image: BoardImage, onStartResize: (image: BoardImage, handle: ResizeHandle, event: React.PointerEvent<SVGCircleElement>) => void) {
  const handles: Array<{ handle: ResizeHandle; x: number; y: number }> = [
    { handle: "nw", x: image.x, y: image.y },
    { handle: "ne", x: image.x + image.width, y: image.y },
    { handle: "sw", x: image.x, y: image.y + image.height },
    { handle: "se", x: image.x + image.width, y: image.y + image.height },
  ];
  return handles.map((item) => (
    <circle
      key={`${image.id}-${item.handle}`}
      cx={item.x}
      cy={item.y}
      r={7}
      fill="#ffffff"
      stroke="#0d9488"
      strokeWidth={2}
      pointerEvents="auto"
      onPointerDown={(event) => onStartResize(image, item.handle, event)}
    />
  ));
}

type PreparedBoardImage = { src: string; width: number; height: number };

/**
 * Reads an image and, when it is large, scales it to at most MAX_STORED_IMAGE_SIDE and re-encodes it,
 * so a full-screen screenshot stays small enough for browser storage and a cloud save.
 */
async function prepareBoardImage(file: Blob): Promise<PreparedBoardImage> {
  if (file.type && !file.type.startsWith("image/")) throw new Error("That file isn't an image.");
  const original = await readBlobAsDataUrl(file);
  let image: HTMLImageElement;
  try {
    image = await loadImage(original);
  } catch {
    throw new Error("We couldn't read that image. Try a PNG, JPEG, GIF or WebP.");
  }
  const naturalWidth = image.naturalWidth || image.width;
  const naturalHeight = image.naturalHeight || image.height;
  const fitsAsIs = Math.max(naturalWidth, naturalHeight) <= MAX_STORED_IMAGE_SIDE;
  if ((fitsAsIs && file.size <= KEEP_ORIGINAL_IMAGE_BYTES) || file.type === "image/svg+xml") {
    return { src: original, width: naturalWidth, height: naturalHeight };
  }

  let side = MAX_STORED_IMAGE_SIDE;
  let quality = 0.86;
  let best: PreparedBoardImage | null = null;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const scale = Math.min(1, side / Math.max(naturalWidth, naturalHeight));
    const width = Math.max(1, Math.round(naturalWidth * scale));
    const height = Math.max(1, Math.round(naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) break;
    context.drawImage(image, 0, 0, width, height);
    let src = canvas.toDataURL("image/webp", quality);
    if (!src.startsWith("data:image/webp")) src = canvas.toDataURL("image/jpeg", quality);
    best = { src, width, height };
    if (dataUrlBytes(src) <= MAX_STORED_IMAGE_BYTES) break;
    side = Math.round(side * 0.8);
    quality = Math.max(0.6, quality - 0.08);
  }
  if (!best) return { src: original, width: naturalWidth, height: naturalHeight };
  // Keep the original if re-encoding didn't help (it's already small and compact).
  if (fitsAsIs && dataUrlBytes(original) <= dataUrlBytes(best.src)) return { src: original, width: naturalWidth, height: naturalHeight };
  return best;
}

function dataUrlBytes(dataUrl: string) {
  const comma = dataUrl.indexOf(",");
  return Math.floor(((dataUrl.length - comma - 1) * 3) / 4);
}

function clipboardImageFiles(data: DataTransfer) {
  const fromFiles = Array.from(data.files || []).filter((file) => file.type.startsWith("image/"));
  if (fromFiles.length) return fromFiles;
  return Array.from(data.items || [])
    .filter((item) => item.kind === "file" && item.type.startsWith("image/"))
    .map((item) => item.getAsFile())
    .filter((file): file is File => Boolean(file));
}

/** The first image in pasted or dragged HTML (e.g. a selection copied from a web page). */
function imageSourceFromHtml(html: string) {
  if (!html || !html.includes("<img")) return null;
  const doc = new DOMParser().parseFromString(html, "text/html");
  const src = doc.querySelector("img")?.getAttribute("src")?.trim();
  if (!src) return null;
  if (src.startsWith("data:image/") || /^https?:\/\//i.test(src)) return src;
  return null;
}

function pastedImageName(file: File) {
  const name = file.name?.trim();
  return name && !/^image\.(png|jpe?g|gif|webp)$/i.test(name) ? name : "Pasted image";
}

function imageNameFromUrl(source: string) {
  if (source.startsWith("data:")) return "Pasted image";
  try {
    const last = new URL(source).pathname.split("/").filter(Boolean).pop();
    return last ? decodeURIComponent(last).slice(0, 120) : "Pasted image";
  } catch {
    return "Pasted image";
  }
}

function readBlobAsDataUrl(file: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("We couldn't read that image file."));
    };
    reader.onerror = () => reject(new Error("We couldn't read that image file."));
    reader.readAsDataURL(file);
  });
}

function getContainedSize(sourceWidth: number, sourceHeight: number, maxWidth: number, maxHeight: number) {
  const safeWidth = Math.max(1, sourceWidth);
  const safeHeight = Math.max(1, sourceHeight);
  const scale = Math.min(maxWidth / safeWidth, maxHeight / safeHeight, 1);
  return {
    width: Math.max(MIN_BOARD_IMAGE_WIDTH, Math.round(safeWidth * scale)),
    height: Math.max(MIN_BOARD_IMAGE_HEIGHT, Math.round(safeHeight * scale)),
  };
}

function triggerDownload(url: string, filename: string) {
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
}

function wrapSvgText(text: string, maxWidth: number, maxLines: number) {
  const averageCharacterWidth = 8;
  const maxCharactersPerLine = Math.max(8, Math.floor(maxWidth / averageCharacterWidth));
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let currentLine = "";

  for (const word of words) {
    const nextLine = currentLine ? `${currentLine} ${word}` : word;
    if (nextLine.length > maxCharactersPerLine && currentLine) {
      lines.push(currentLine);
      currentLine = word;
      if (lines.length >= maxLines) break;
    } else {
      currentLine = nextLine;
    }
  }

  if (lines.length < maxLines && currentLine) {
    lines.push(currentLine);
  }

  return lines.slice(0, maxLines);
}

function escapeText(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function escapeAttribute(value: string) {
  return escapeText(value);
}
