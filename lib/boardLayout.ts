/**
 * Turns Mate-E's board plans into real board objects (notes, arrows, strokes) with
 * computed positions. The model decides *what* goes on the board; this file decides
 * *where*, so layouts are always tidy and never overlap. Pure functions: no React.
 */

export const BOARD_WIDTH = 2400;
export const BOARD_HEIGHT = 1600;

export type Point = { x: number; y: number };
export type NodeShape = "box" | "pill" | "diamond" | "ellipse";
export type LayoutNote = {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
  color: string;
  variant?: "node" | "label";
  shape?: NodeShape;
  /** Text size for labels. */
  fontSize?: number;
};
export type LayoutArrow = { id: string; kind: "arrow"; start: Point; end: Point; color: string };
export type LayoutStroke = { id: string; color: string; width: number; points: Point[] };
export type Bounds = { x: number; y: number; width: number; height: number };

export type BoardAddition = { notes: LayoutNote[]; arrows: LayoutArrow[]; strokes: LayoutStroke[] };

// ---------- Shared helpers ----------

let idCounter = 0;
export function makeId(prefix: string) {
  idCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${idCounter}-${Math.random().toString(36).slice(2, 6)}`;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const round = (value: number) => Math.round(value * 10) / 10;

export const PALETTE: Record<string, string> = {
  black: "#0f172a",
  gray: "#64748b",
  blue: "#0284c7",
  teal: "#0f766e",
  green: "#16a34a",
  violet: "#7c3aed",
  red: "#dc2626",
  amber: "#d97706",
  pink: "#db2777",
  brown: "#92400e",
};

export const GROUP_FILLS = ["#DBEAFE", "#DCFCE7", "#FCE7F3", "#FEF3C7", "#E9D5FF", "#CFFAFE", "#FFE4E6", "#ECFCCB"];
const GROUP_STROKES = ["#3b82f6", "#16a34a", "#db2777", "#d97706", "#7c3aed", "#0891b2", "#e11d48", "#65a30d"];

export function colorFor(name: unknown, fallback = PALETTE.black) {
  if (typeof name !== "string") return fallback;
  const key = name.trim().toLowerCase();
  if (PALETTE[key]) return PALETTE[key];
  return /^#[0-9a-f]{6}$/i.test(key) ? key : fallback;
}

/** Rough text box size for a node label (15px text, 20px lines). */
export function sizeForLabel(text: string, shape: NodeShape = "box") {
  const chars = Math.max(4, text.trim().length);
  const width = clamp(Math.round(48 + Math.sqrt(chars) * 26), 130, 260);
  const perLine = Math.max(8, Math.floor((width - 28) / 7.6));
  const lines = Math.ceil(chars / perLine);
  const height = Math.max(54, 26 + lines * 20);
  if (shape === "diamond") return { width: Math.round(width * 1.4), height: Math.round(height * 1.6) };
  if (shape === "ellipse") return { width: Math.round(width * 1.2), height: Math.round(height * 1.3) };
  return { width, height };
}

export function boundsOf(rects: Array<{ x: number; y: number; width: number; height: number }>): Bounds | null {
  if (!rects.length) return null;
  const minX = Math.min(...rects.map((r) => r.x));
  const minY = Math.min(...rects.map((r) => r.y));
  const maxX = Math.max(...rects.map((r) => r.x + r.width));
  const maxY = Math.max(...rects.map((r) => r.y + r.height));
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

export function additionBounds(addition: BoardAddition): Bounds | null {
  const rects = [
    ...addition.notes,
    ...addition.arrows.map((a) => ({ x: Math.min(a.start.x, a.end.x), y: Math.min(a.start.y, a.end.y), width: Math.abs(a.end.x - a.start.x), height: Math.abs(a.end.y - a.start.y) })),
    ...addition.strokes.map((s) => strokeBounds(s.points)),
  ];
  return boundsOf(rects);
}

export function strokeBounds(points: Point[]): Bounds {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

/** Moves an addition by dx/dy. */
export function translateAddition(addition: BoardAddition, dx: number, dy: number): BoardAddition {
  return {
    notes: addition.notes.map((n) => ({ ...n, x: round(n.x + dx), y: round(n.y + dy) })),
    arrows: addition.arrows.map((a) => ({ ...a, start: { x: round(a.start.x + dx), y: round(a.start.y + dy) }, end: { x: round(a.end.x + dx), y: round(a.end.y + dy) } })),
    strokes: addition.strokes.map((s) => ({ ...s, points: s.points.map((p) => ({ x: round(p.x + dx), y: round(p.y + dy) })) })),
  };
}

/**
 * Where to put something new of the given size: the empty spot nearest the viewport
 * centre that overlaps nothing already on the board. Falls back to the centre.
 */
export function findFreeSpot(size: { width: number; height: number }, occupied: Bounds[], center: Point, margin = 40): Point {
  const fallback = {
    x: clamp(center.x - size.width / 2, 20, Math.max(20, BOARD_WIDTH - size.width - 20)),
    y: clamp(center.y - size.height / 2, 20, Math.max(20, BOARD_HEIGHT - size.height - 20)),
  };
  if (!occupied.length) return fallback;
  const free = (x: number, y: number) =>
    occupied.every((r) => x + size.width + margin <= r.x || r.x + r.width + margin <= x || y + size.height + margin <= r.y || r.y + r.height + margin <= y);
  let best: Point | null = null;
  let bestDistance = Infinity;
  for (let y = 20; y + size.height <= BOARD_HEIGHT - 20; y += 40) {
    for (let x = 20; x + size.width <= BOARD_WIDTH - 20; x += 40) {
      if (!free(x, y)) continue;
      const d = Math.hypot(x + size.width / 2 - center.x, y + size.height / 2 - center.y);
      if (d < bestDistance) {
        bestDistance = d;
        best = { x, y };
      }
    }
  }
  return best ?? fallback;
}

/** True when something of this size fits somewhere on the board without overlapping. */
export function hasFreeSpot(size: { width: number; height: number }, occupied: Bounds[]) {
  const far = { x: -99999, y: -99999 };
  const spot = findFreeSpot(size, occupied, far);
  return occupied.every((r) => spot.x + size.width + 40 <= r.x || r.x + r.width + 40 <= spot.x || spot.y + size.height + 40 <= r.y || r.y + r.height + 40 <= spot.y);
}

/** Pulls an addition back inside the board if it spills over an edge. */
export function keepInside(addition: BoardAddition): BoardAddition {
  const bounds = additionBounds(addition);
  if (!bounds) return addition;
  const dx = bounds.x < 10 ? 10 - bounds.x : bounds.x + bounds.width > BOARD_WIDTH - 10 ? Math.max(10 - bounds.x, BOARD_WIDTH - 10 - (bounds.x + bounds.width)) : 0;
  const dy = bounds.y < 10 ? 10 - bounds.y : bounds.y + bounds.height > BOARD_HEIGHT - 10 ? Math.max(10 - bounds.y, BOARD_HEIGHT - 10 - (bounds.y + bounds.height)) : 0;
  return dx || dy ? translateAddition(addition, dx, dy) : addition;
}

/** Point where the line from a box's centre towards `toward` leaves the box. */
function edgePoint(box: Bounds, toward: Point, shape: NodeShape = "box", gap = 6): Point {
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const dx = toward.x - cx;
  const dy = toward.y - cy;
  if (!dx && !dy) return { x: cx, y: cy };
  const hw = box.width / 2 + gap;
  const hh = box.height / 2 + gap;
  let t: number;
  if (shape === "diamond") t = 1 / (Math.abs(dx) / hw + Math.abs(dy) / hh);
  else if (shape === "ellipse") t = 1 / Math.sqrt((dx * dx) / (hw * hw) + (dy * dy) / (hh * hh));
  else t = Math.min(hw / Math.abs(dx || 1e-6), hh / Math.abs(dy || 1e-6));
  return { x: round(cx + dx * t), y: round(cy + dy * t) };
}

export function connect(from: Bounds & { shape?: NodeShape }, to: Bounds & { shape?: NodeShape }, color = "#475569"): LayoutArrow {
  const fc = { x: from.x + from.width / 2, y: from.y + from.height / 2 };
  const tc = { x: to.x + to.width / 2, y: to.y + to.height / 2 };
  return { id: makeId("ai-arrow"), kind: "arrow", start: edgePoint(from, tc, from.shape), end: edgePoint(to, fc, to.shape), color };
}

export function labelNote(text: string, center: Point, opts: { size?: "s" | "m" | "l"; color?: string } = {}): LayoutNote {
  const size = opts.size ?? "s";
  const charW = size === "l" ? 11 : size === "m" ? 8.6 : 7.4;
  const lineH = size === "l" ? 30 : size === "m" ? 24 : 20;
  const width = clamp(Math.round(text.length * charW + 20), 40, size === "l" ? 520 : 260);
  const lines = Math.max(1, Math.ceil((text.length * charW) / Math.max(40, width - 16)));
  const height = lines * lineH + 8;
  return {
    id: makeId("ai-label"),
    x: round(center.x - width / 2),
    y: round(center.y - height / 2),
    width,
    height,
    text,
    color: opts.color ?? (size === "s" ? "#475569" : "#0f172a"),
    variant: "label",
    fontSize: size === "l" ? 24 : size === "m" ? 17 : 13,
  };
}

function roundedRectStroke(box: Bounds, color: string, radius = 22, width = 2): LayoutStroke {
  const r = Math.min(radius, box.width / 2, box.height / 2);
  const points: Point[] = [];
  const corner = (cx: number, cy: number, start: number) => {
    for (let i = 0; i <= 6; i += 1) {
      const a = start + (i / 6) * (Math.PI / 2);
      points.push({ x: round(cx + r * Math.cos(a)), y: round(cy + r * Math.sin(a)) });
    }
  };
  corner(box.x + box.width - r, box.y + r, -Math.PI / 2);
  corner(box.x + box.width - r, box.y + box.height - r, 0);
  corner(box.x + r, box.y + box.height - r, Math.PI / 2);
  corner(box.x + r, box.y + r, Math.PI);
  points.push(points[0]);
  return { id: makeId("ai-frame"), color, width, points };
}

// ---------- Graph layout (flow charts, diagrams, concept maps) ----------

export type GraphNode = { id: string; width: number; height: number; shape?: NodeShape };
export type GraphEdge = { from: string; to: string; label?: string };
export type GraphDirection = "down" | "right" | "radial";

/** Positions (top-left) for each node, starting at 0,0. */
export function positionGraph(nodes: GraphNode[], edges: GraphEdge[], direction: GraphDirection, rootId?: string): Map<string, Point> {
  const ids = new Set(nodes.map((n) => n.id));
  const validEdges = edges.filter((e) => ids.has(e.from) && ids.has(e.to) && e.from !== e.to);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  if (direction === "radial") return positionRadial(nodes, validEdges, byId, rootId);

  // Layers by longest path from the roots, ignoring edges that loop back.
  const outgoing = new Map<string, string[]>();
  const incoming = new Map<string, string[]>();
  for (const n of nodes) {
    outgoing.set(n.id, []);
    incoming.set(n.id, []);
  }
  const order = new Map(nodes.map((n, i) => [n.id, i]));
  const forward: GraphEdge[] = [];
  const visiting = new Set<string>();
  const done = new Set<string>();
  const adjacency = new Map<string, string[]>();
  for (const e of validEdges) adjacency.set(e.from, [...(adjacency.get(e.from) ?? []), e.to]);
  const backEdges = new Set<string>();
  const dfs = (id: string) => {
    visiting.add(id);
    for (const next of adjacency.get(id) ?? []) {
      if (visiting.has(next)) backEdges.add(`${id}>${next}`);
      else if (!done.has(next)) dfs(next);
    }
    visiting.delete(id);
    done.add(id);
  };
  const starts = [...nodes].sort((a, b) => (incomingCount(a.id) - incomingCount(b.id)) || (order.get(a.id)! - order.get(b.id)!));
  function incomingCount(id: string) {
    return validEdges.filter((e) => e.to === id).length;
  }
  for (const n of starts) if (!done.has(n.id)) dfs(n.id);
  for (const e of validEdges) {
    if (backEdges.has(`${e.from}>${e.to}`)) continue;
    forward.push(e);
    outgoing.get(e.from)!.push(e.to);
    incoming.get(e.to)!.push(e.from);
  }

  const layer = new Map<string, number>();
  const assign = (id: string, depth: number) => {
    if ((layer.get(id) ?? -1) >= depth) return;
    layer.set(id, depth);
    if (depth > nodes.length) return;
    for (const next of outgoing.get(id) ?? []) assign(next, depth + 1);
  };
  for (const n of nodes) if (!(incoming.get(n.id) ?? []).length) assign(n.id, 0);
  for (const n of nodes) if (!layer.has(n.id)) assign(n.id, 0);

  const layers: string[][] = [];
  for (const n of nodes) {
    const l = layer.get(n.id) ?? 0;
    (layers[l] ??= []).push(n.id);
  }
  const compact = layers.filter(Boolean);

  // One barycenter pass to reduce crossings.
  const indexIn = new Map<string, number>();
  compact.forEach((row) => row.forEach((id, i) => indexIn.set(id, i)));
  for (let l = 1; l < compact.length; l += 1) {
    compact[l].sort((a, b) => bary(a) - bary(b));
    compact[l].forEach((id, i) => indexIn.set(id, i));
  }
  function bary(id: string) {
    const parents = incoming.get(id) ?? [];
    if (!parents.length) return indexIn.get(id) ?? 0;
    return parents.reduce((sum, p) => sum + (indexIn.get(p) ?? 0), 0) / parents.length;
  }

  const along = direction === "down" ? "height" : "width";
  const across = direction === "down" ? "width" : "height";
  const layerGap = direction === "down" ? 80 : 110;
  const siblingGap = direction === "down" ? 56 : 40;
  const positions = new Map<string, Point>();
  const rowSpans = compact.map((row) => row.reduce((sum, id) => sum + byId.get(id)![across], 0) + siblingGap * (row.length - 1));
  const widest = Math.max(...rowSpans);
  let cursor = 0;
  compact.forEach((row, l) => {
    const depth = Math.max(...row.map((id) => byId.get(id)![along]));
    let offset = (widest - rowSpans[l]) / 2;
    for (const id of row) {
      const node = byId.get(id)!;
      const alongPos = cursor + (depth - node[along]) / 2;
      positions.set(id, direction === "down" ? { x: offset, y: alongPos } : { x: alongPos, y: offset });
      offset += node[across] + siblingGap;
    }
    cursor += depth + layerGap;
  });
  return positions;
}

function positionRadial(nodes: GraphNode[], edges: GraphEdge[], byId: Map<string, GraphNode>, rootId?: string) {
  const degree = new Map(nodes.map((n) => [n.id, 0]));
  for (const e of edges) {
    degree.set(e.from, (degree.get(e.from) ?? 0) + 1);
    degree.set(e.to, (degree.get(e.to) ?? 0) + 1);
  }
  const root = rootId && byId.has(rootId) ? rootId : [...nodes].sort((a, b) => (degree.get(b.id) ?? 0) - (degree.get(a.id) ?? 0))[0]?.id;
  const positions = new Map<string, Point>();
  if (!root) return positions;
  const neighbours = (id: string) => edges.flatMap((e) => (e.from === id ? [e.to] : e.to === id ? [e.from] : []));
  const level1 = [...new Set(neighbours(root))];
  const placed = new Set([root, ...level1]);
  const children = new Map<string, string[]>();
  for (const parent of level1) {
    const kids = neighbours(parent).filter((id) => !placed.has(id));
    kids.forEach((id) => placed.add(id));
    children.set(parent, kids);
  }
  const orphans = nodes.map((n) => n.id).filter((id) => !placed.has(id));
  // Unconnected nodes hang off the root as extra branches.
  for (const id of orphans) level1.push(id);

  const centre = { x: 0, y: 0 };
  const rootNode = byId.get(root)!;
  positions.set(root, { x: centre.x - rootNode.width / 2, y: centre.y - rootNode.height / 2 });
  const count = Math.max(1, level1.length);
  const maxW = Math.max(...nodes.map((n) => n.width));
  const r1 = Math.max(260, (count * (maxW + 30)) / (2 * Math.PI), rootNode.width / 2 + maxW / 2 + 80);
  level1.forEach((id, i) => {
    const angle = -Math.PI / 2 + (i / count) * Math.PI * 2;
    const node = byId.get(id)!;
    const cx = centre.x + Math.cos(angle) * r1 * 1.25; // wider than tall, like the board
    const cy = centre.y + Math.sin(angle) * r1 * 0.82;
    positions.set(id, { x: cx - node.width / 2, y: cy - node.height / 2 });
    const kids = children.get(id) ?? [];
    const spread = Math.min(Math.PI / 2.2, (Math.PI * 2) / count * 0.9);
    kids.forEach((kid, k) => {
      const kidAngle = angle + (kids.length === 1 ? 0 : (k / (kids.length - 1) - 0.5) * spread);
      const kidNode = byId.get(kid)!;
      const r2 = r1 + Math.max(200, maxW * 0.9);
      const kx = centre.x + Math.cos(kidAngle) * r2 * 1.25;
      const ky = centre.y + Math.sin(kidAngle) * r2 * 0.82;
      positions.set(kid, { x: kx - kidNode.width / 2, y: ky - kidNode.height / 2 });
    });
  });
  return resolveOverlaps(positions, byId);
}

/** Nudges overlapping boxes apart (a few relaxation passes). */
function resolveOverlaps(positions: Map<string, Point>, byId: Map<string, GraphNode>) {
  const ids = [...positions.keys()];
  for (let pass = 0; pass < 40; pass += 1) {
    let moved = false;
    for (let i = 0; i < ids.length; i += 1) {
      for (let j = i + 1; j < ids.length; j += 1) {
        const a = positions.get(ids[i])!;
        const b = positions.get(ids[j])!;
        const na = byId.get(ids[i])!;
        const nb = byId.get(ids[j])!;
        const overlapX = Math.min(a.x + na.width, b.x + nb.width) + 24 - Math.max(a.x, b.x);
        const overlapY = Math.min(a.y + na.height, b.y + nb.height) + 24 - Math.max(a.y, b.y);
        if (overlapX > 0 && overlapY > 0) {
          moved = true;
          const acx = a.x + na.width / 2;
          const bcx = b.x + nb.width / 2;
          const acy = a.y + na.height / 2;
          const bcy = b.y + nb.height / 2;
          if (overlapX < overlapY) {
            const push = overlapX / 2 * (acx <= bcx ? 1 : -1);
            positions.set(ids[i], { x: a.x - push, y: a.y });
            positions.set(ids[j], { x: b.x + push, y: b.y });
          } else {
            const push = overlapY / 2 * (acy <= bcy ? 1 : -1);
            positions.set(ids[i], { x: a.x, y: a.y - push });
            positions.set(ids[j], { x: b.x, y: b.y + push });
          }
        }
      }
    }
    if (!moved) break;
  }
  return positions;
}

// ---------- Edge routing (arrows go around boxes, not through them) ----------

export type RouteBox = Bounds & { shape?: NodeShape };

function pointInBox(p: Point, box: Bounds, pad: number) {
  return p.x > box.x - pad && p.x < box.x + box.width + pad && p.y > box.y - pad && p.y < box.y + box.height + pad;
}

function pathHits(points: Point[], obstacles: Bounds[]) {
  let hits = 0;
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 8));
    for (let k = 0; k <= steps; k += 1) {
      const p = { x: a.x + ((b.x - a.x) * k) / steps, y: a.y + ((b.y - a.y) * k) / steps };
      for (const box of obstacles) if (pointInBox(p, box, 10)) hits += 1;
    }
  }
  return hits;
}

function quadPoints(a: Point, c: Point, b: Point, n = 24): Point[] {
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    const u = 1 - t;
    return { x: round(u * u * a.x + 2 * u * t * c.x + t * t * b.x), y: round(u * u * a.y + 2 * u * t * c.y + t * t * b.y) };
  });
}

const FILLER_LABEL = /^(next( step)?|then|step|leads? to next|continue|->|→)$/i;

/**
 * Connectors between placed boxes. Straight when the way is clear, otherwise a curve
 * that bends around the boxes in between (drawn as a stroke ending in a short arrow).
 */
export function routeEdges(boxes: Map<string, RouteBox>, edges: GraphEdge[], color = "#475569"): BoardAddition {
  const arrows: LayoutArrow[] = [];
  const strokes: LayoutStroke[] = [];
  const notes: LayoutNote[] = [];
  const pairs = new Set(edges.map((e) => `${e.from}>${e.to}`));
  for (const edge of edges) {
    const from = boxes.get(edge.from);
    const to = boxes.get(edge.to);
    if (!from || !to || edge.from === edge.to) continue;
    const obstacles = [...boxes.entries()].filter(([id]) => id !== edge.from && id !== edge.to).map(([, box]) => box);
    const fc = { x: from.x + from.width / 2, y: from.y + from.height / 2 };
    const tc = { x: to.x + to.width / 2, y: to.y + to.height / 2 };
    const twoWay = pairs.has(`${edge.to}>${edge.from}`);
    const straightStart = edgePoint(from, tc, from.shape);
    const straightEnd = edgePoint(to, fc, to.shape);
    let labelAt = { x: (straightStart.x + straightEnd.x) / 2, y: (straightStart.y + straightEnd.y) / 2 };
    if (!twoWay && !pathHits([straightStart, straightEnd], obstacles)) {
      arrows.push({ id: makeId("ai-arrow"), kind: "arrow", start: straightStart, end: straightEnd, color });
    } else {
      const mid = { x: (fc.x + tc.x) / 2, y: (fc.y + tc.y) / 2 };
      const len = Math.hypot(tc.x - fc.x, tc.y - fc.y) || 1;
      const perp = { x: -(tc.y - fc.y) / len, y: (tc.x - fc.x) / len };
      let best: { points: Point[]; hits: number } | null = null;
      for (const d of twoWay ? [45, 90, 140] : [90, -90, 150, -150, 220, -220, 320, -320, 440, -440]) {
        const ctrl = { x: mid.x + perp.x * d * 2, y: mid.y + perp.y * d * 2 };
        const start = edgePoint(from, ctrl, from.shape);
        const end = edgePoint(to, ctrl, to.shape);
        const points = quadPoints(start, ctrl, end);
        const hits = pathHits(points, obstacles);
        if (!best || hits < best.hits) best = { points, hits };
        if (!hits) break;
      }
      const points = best!.points;
      const tail = points.length - 4;
      strokes.push({ id: makeId("ai-link"), color, width: 2.5, points: points.slice(0, tail + 1) });
      arrows.push({ id: makeId("ai-arrow"), kind: "arrow", start: points[tail], end: points[points.length - 1], color });
      labelAt = points[Math.floor(points.length / 2)];
    }
    const label = edge.label?.trim();
    if (label && !FILLER_LABEL.test(label)) notes.push(labelNote(label, labelAt));
  }
  return { notes, arrows, strokes };
}

/** Positions that fit inside maxW x maxH: preferred direction, then sideways, then a snake. */
export function fitGraph(nodes: GraphNode[], edges: GraphEdge[], preferred: GraphDirection, maxW: number, maxH: number, rootId?: string) {
  const measure = (positions: Map<string, Point>) => {
    const rects = nodes.map((n) => ({ ...(positions.get(n.id) ?? { x: 0, y: 0 }), width: n.width, height: n.height }));
    return boundsOf(rects) ?? { x: 0, y: 0, width: 0, height: 0 };
  };
  const first = positionGraph(nodes, edges, preferred, rootId);
  const b1 = measure(first);
  if (preferred === "radial" || (b1.width <= maxW && b1.height <= maxH)) return first;
  const other: GraphDirection = preferred === "down" ? "right" : "down";
  const second = positionGraph(nodes, edges, other, rootId);
  const b2 = measure(second);
  if (b2.width <= maxW && b2.height <= maxH) return second;
  // Snake: keep the flow order, fill rows left-to-right then right-to-left.
  const order = [...nodes].sort((a, b) => {
    const pa = first.get(a.id)!;
    const pb = first.get(b.id)!;
    return preferred === "down" ? pa.y - pb.y || pa.x - pb.x : pa.x - pb.x || pa.y - pb.y;
  });
  const cellW = Math.max(...nodes.map((n) => n.width)) + 80;
  const cellH = Math.max(...nodes.map((n) => n.height)) + 90;
  const perRow = Math.max(2, Math.floor(maxW / cellW));
  const positions = new Map<string, Point>();
  order.forEach((node, i) => {
    const row = Math.floor(i / perRow);
    const col = row % 2 === 0 ? i % perRow : perRow - 1 - (i % perRow);
    positions.set(node.id, { x: col * cellW + (cellW - 80 - node.width) / 2, y: row * cellH + (cellH - 90 - node.height) / 2 });
  });
  return positions;
}

// ---------- "From note" diagrams ----------

export type DiagramStyle = "diagram" | "concept-map" | "flowchart";
export type DiagramPlan = {
  title?: string;
  nodes: Array<{ id: string; label: string; kind?: string }>;
  edges: Array<{ from: string; to: string; label?: string }>;
};

const KIND_LOOK: Record<string, { shape: NodeShape; fill: string; edge: string }> = {
  start: { shape: "pill", fill: "#DCFCE7", edge: "#16a34a" },
  end: { shape: "pill", fill: "#FFE4E6", edge: "#e11d48" },
  process: { shape: "box", fill: "#DBEAFE", edge: "#2563eb" },
  decision: { shape: "diamond", fill: "#FEF3C7", edge: "#d97706" },
  io: { shape: "box", fill: "#E0F2FE", edge: "#0284c7" },
  central: { shape: "ellipse", fill: "#E9D5FF", edge: "#7c3aed" },
  concept: { shape: "box", fill: "#E0E7FF", edge: "#4f46e5" },
  detail: { shape: "box", fill: "#F1F5F9", edge: "#64748b" },
  component: { shape: "box", fill: "#DBEAFE", edge: "#2563eb" },
  actor: { shape: "ellipse", fill: "#DCFCE7", edge: "#16a34a" },
  store: { shape: "pill", fill: "#FEF3C7", edge: "#d97706" },
  external: { shape: "box", fill: "#F1F5F9", edge: "#64748b" },
};

export function nodeLook(kind: string | undefined, style: DiagramStyle) {
  const fallback = style === "flowchart" ? "process" : style === "concept-map" ? "concept" : "component";
  return KIND_LOOK[kind ?? ""] ?? KIND_LOOK[fallback];
}

/** Builds a diagram at 0,0 (caller moves it to a free spot). */
export function buildDiagram(plan: DiagramPlan, style: DiagramStyle): BoardAddition {
  const notes: LayoutNote[] = [];
  const arrows: LayoutArrow[] = [];
  const graphNodes: GraphNode[] = plan.nodes.map((node) => {
    const look = nodeLook(node.kind, style);
    return { id: node.id, shape: look.shape, ...sizeForLabel(node.label, look.shape) };
  });
  const direction: GraphDirection = style === "flowchart" ? "down" : style === "concept-map" ? "radial" : "right";
  const root = style === "concept-map" ? plan.nodes.find((n) => n.kind === "central")?.id : undefined;
  const titleSpace = plan.title ? 70 : 0;
  const positions = fitGraph(graphNodes, plan.edges, direction, BOARD_WIDTH - 120, BOARD_HEIGHT - 120 - titleSpace, root);
  const placed = new Map<string, Bounds & { shape: NodeShape }>();
  const minX = Math.min(...[...positions.values()].map((p) => p.x));
  const minY = Math.min(...[...positions.values()].map((p) => p.y));
  for (const node of plan.nodes) {
    const graphNode = graphNodes.find((n) => n.id === node.id)!;
    const pos = positions.get(node.id) ?? { x: 0, y: 0 };
    const look = nodeLook(node.kind, style);
    const box = { x: round(pos.x - minX), y: round(pos.y - minY + titleSpace), width: graphNode.width, height: graphNode.height, shape: look.shape };
    placed.set(node.id, box);
    notes.push({ id: makeId("ai-node"), ...box, text: node.label, color: look.fill, variant: "node" });
  }
  const routed = routeEdges(placed, plan.edges);
  arrows.push(...routed.arrows);
  notes.push(...routed.notes);
  const strokes = routed.strokes;
  if (plan.title) {
    const bounds = boundsOf(notes.filter((n) => n.variant === "node"))!;
    notes.unshift(labelNote(plan.title, { x: bounds.x + bounds.width / 2, y: 26 }, { size: "l" }));
  }
  return { notes, arrows, strokes };
}

// ---------- Drawings ----------

export type DrawingElement = {
  type?: string;
  points?: unknown;
  closed?: boolean;
  cx?: number;
  cy?: number;
  rx?: number;
  ry?: number;
  r?: number;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  from?: unknown;
  to?: unknown;
  text?: string;
  size?: string;
  color?: string;
  width?: number;
};

function toPoint(value: unknown): Point | null {
  if (Array.isArray(value) && value.length >= 2 && Number.isFinite(Number(value[0])) && Number.isFinite(Number(value[1]))) {
    return { x: clamp(Number(value[0]), 0, 1000), y: clamp(Number(value[1]), 0, 1000) };
  }
  if (value && typeof value === "object") {
    const v = value as Record<string, unknown>;
    if (Number.isFinite(Number(v.x)) && Number.isFinite(Number(v.y))) return { x: clamp(Number(v.x), 0, 1000), y: clamp(Number(v.y), 0, 1000) };
  }
  return null;
}

function toPoints(value: unknown): Point[] {
  return Array.isArray(value) ? value.map(toPoint).filter((p): p is Point => Boolean(p)).slice(0, 200) : [];
}

/** Catmull-Rom spline through the points, for smooth curves. */
function smooth(points: Point[], closed: boolean): Point[] {
  if (points.length < 3) return points;
  const pts = closed ? [points[points.length - 1], ...points, points[0], points[1]] : [points[0], ...points, points[points.length - 1]];
  const out: Point[] = [];
  for (let i = 1; i < pts.length - 2; i += 1) {
    const [p0, p1, p2, p3] = [pts[i - 1], pts[i], pts[i + 1], pts[i + 2]];
    for (let t = 0; t < 1; t += 0.125) {
      const t2 = t * t;
      const t3 = t2 * t;
      out.push({
        x: 0.5 * (2 * p1.x + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
        y: 0.5 * (2 * p1.y + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
      });
    }
  }
  out.push(closed ? out[0] : points[points.length - 1]);
  return out;
}

function ellipsePoints(cx: number, cy: number, rx: number, ry: number): Point[] {
  const steps = Math.max(24, Math.round((rx + ry) / 4));
  return Array.from({ length: steps + 1 }, (_, i) => {
    const a = (i / steps) * Math.PI * 2;
    return { x: cx + rx * Math.cos(a), y: cy + ry * Math.sin(a) };
  });
}

/**
 * Converts drawing elements in a 1000x1000 frame into board strokes, arrows and labels,
 * scaled to `size` board pixels and placed at 0,0.
 */
export function buildDrawing(elements: DrawingElement[], size: number): BoardAddition {
  const scale = size / 1000;
  const strokes: LayoutStroke[] = [];
  const arrows: LayoutArrow[] = [];
  const notes: LayoutNote[] = [];
  const s = (p: Point) => ({ x: round(p.x * scale), y: round(p.y * scale) });
  const widthOf = (el: DrawingElement) => clamp(Number(el.width) || 3, 1, 10);

  for (const el of elements.slice(0, 120)) {
    const color = colorFor(el.color);
    const type = String(el.type || "").toLowerCase();
    let points: Point[] = [];
    if (type === "line" || type === "polyline" || type === "polygon") {
      points = toPoints(el.points);
      if ((el.closed || type === "polygon") && points.length > 2) points = [...points, points[0]];
    } else if (type === "curve") {
      points = smooth(toPoints(el.points), Boolean(el.closed));
    } else if (type === "circle" || type === "ellipse") {
      const cx = clamp(Number(el.cx), 0, 1000);
      const cy = clamp(Number(el.cy), 0, 1000);
      const rx = clamp(Number(el.rx ?? el.r), 1, 500);
      const ry = clamp(Number(el.ry ?? el.r ?? el.rx), 1, 500);
      if ([cx, cy, rx, ry].every(Number.isFinite)) points = ellipsePoints(cx, cy, rx, ry);
    } else if (type === "rect") {
      const x = clamp(Number(el.x), 0, 1000);
      const y = clamp(Number(el.y), 0, 1000);
      const w = clamp(Number(el.w), 1, 1000);
      const h = clamp(Number(el.h), 1, 1000);
      if ([x, y, w, h].every(Number.isFinite)) points = [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }, { x, y }];
    } else if (type === "arrow") {
      const from = toPoint(el.from);
      const to = toPoint(el.to);
      if (from && to) arrows.push({ id: makeId("ai-arrow"), kind: "arrow", start: s(from), end: s(to), color });
      continue;
    } else if (type === "text") {
      const at = toPoint([el.x, el.y]);
      const text = String(el.text || "").trim().slice(0, 80);
      if (at && text) {
        const label = labelNote(text, s(at), { size: el.size === "l" ? "l" : el.size === "m" ? "m" : "s" });
        notes.push({ ...label, color });
      }
      continue;
    }
    if (points.length >= 2) strokes.push({ id: makeId("ai-stroke"), color, width: widthOf(el), points: points.map(s) });
  }
  // Models often draw small in one corner: scale the whole drawing up to fill the frame.
  const drawn = additionBounds({ notes, arrows, strokes });
  if (drawn && drawn.width > 0 && drawn.height > 0) {
    const grow = Math.min(size / drawn.width, size / drawn.height, 4);
    if (grow > 1.15) {
      const sx = (p: Point) => ({ x: round((p.x - drawn.x) * grow), y: round((p.y - drawn.y) * grow) });
      return {
        strokes: strokes.map((st) => ({ ...st, points: st.points.map(sx) })),
        arrows: arrows.map((a) => ({ ...a, start: sx(a.start), end: sx(a.end) })),
        // Labels keep their text size; only their position moves.
        notes: notes.map((n) => {
          const c = sx({ x: n.x + n.width / 2, y: n.y + n.height / 2 });
          return { ...n, x: round(c.x - n.width / 2), y: round(c.y - n.height / 2) };
        }),
      };
    }
  }
  return translateAddition({ notes, arrows, strokes }, drawn ? -drawn.x : 0, drawn ? -drawn.y : 0);
}

// ---------- Organizing what is already on the board ----------

export type BoardItem = {
  id: string;
  kind: "note" | "frame" | "image" | "sketch";
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
};

export type OrganizePlan = {
  layout: "columns" | "grid" | "timeline" | "flow" | "mindmap";
  title?: string;
  groups: Array<{ title: string; itemIds: string[] }>;
  connections: Array<{ from: string; to: string; label?: string }>;
  newNotes: Array<{ id: string; text: string; group?: number }>;
  recolor?: boolean;
};

export type OrganizeResult = {
  /** New top-left for each existing item that moves. */
  moves: Map<string, Point>;
  /** New fill colour for existing notes, by group. */
  recolor: Map<string, string>;
  /** Titles, frames, connectors and new notes to add. */
  addition: BoardAddition;
};

/**
 * Lays out existing board items following the plan. New notes get ids "new:<n>"
 * in the plan; connections can use them.
 */
export function organizeBoard(items: BoardItem[], plan: OrganizePlan, origin: Point): OrganizeResult {
  const byId = new Map(items.map((item) => [item.id, item]));
  const moves = new Map<string, Point>();
  const recolor = new Map<string, string>();
  const notes: LayoutNote[] = [];
  const arrows: LayoutArrow[] = [];
  const strokes: LayoutStroke[] = [];

  // Items as layout boxes; new notes become real notes.
  type Box = { id: string; width: number; height: number; group: number; isNew: boolean; text: string; shape?: NodeShape };
  const boxes: Box[] = [];
  const seen = new Set<string>();
  plan.groups.forEach((group, g) => {
    for (const id of group.itemIds) {
      const item = byId.get(id);
      if (!item || seen.has(id)) continue;
      seen.add(id);
      boxes.push({ id, width: item.width, height: item.height, group: g, isNew: false, text: item.text });
    }
  });
  const leftovers = items.filter((item) => !seen.has(item.id));
  const groups = [...plan.groups.map((g) => g.title)];
  if (leftovers.length) {
    const otherIndex = groups.length;
    groups.push(plan.layout === "timeline" || plan.layout === "flow" ? "" : "Other");
    for (const item of leftovers) boxes.push({ id: item.id, width: item.width, height: item.height, group: otherIndex, isNew: false, text: item.text });
  }
  for (const note of plan.newNotes) {
    const group = Number.isInteger(note.group) && note.group! >= 0 && note.group! < groups.length ? note.group! : Math.max(0, groups.length - 1);
    const size = sizeForLabel(note.text);
    boxes.push({ id: note.id, width: Math.max(180, size.width), height: Math.max(90, size.height + 20), group, isNew: true, text: note.text });
  }

  const place = new Map<string, Bounds & { shape?: NodeShape }>();
  const setPos = (box: Box, x: number, y: number) => place.set(box.id, { x: round(x), y: round(y), width: box.width, height: box.height, shape: box.shape });
  let titleBottom = origin.y;
  if (plan.title?.trim()) titleBottom = origin.y + 70;

  if (plan.layout === "columns" || plan.layout === "grid") {
    const groupBoxes = groups.map((_, g) => boxes.filter((b) => b.group === g)).map((list, g) => ({ list, g })).filter((entry) => entry.list.length);
    const gap = 24;
    const pad = 22;
    const headerH = 44;
    let x = origin.x;
    let y = titleBottom;
    let rowHeight = 0;
    for (const { list, g } of groupBoxes) {
      const cols = plan.layout === "grid" ? Math.min(3, Math.ceil(Math.sqrt(list.length))) : 1;
      const colW = Math.max(...list.map((b) => b.width));
      const rows: Box[][] = [];
      list.forEach((b, i) => (rows[Math.floor(i / cols)] ??= []).push(b));
      const innerW = cols * colW + (cols - 1) * gap;
      const innerH = rows.reduce((sum, row) => sum + Math.max(...row.map((b) => b.height)), 0) + gap * (rows.length - 1);
      const frameW = innerW + pad * 2;
      const frameH = innerH + pad * 2 + headerH;
      if (x + frameW > BOARD_WIDTH - 20 && x > origin.x) {
        x = origin.x;
        y += rowHeight + 50;
        rowHeight = 0;
      }
      let cy = y + pad + headerH;
      for (const row of rows) {
        row.forEach((b, c) => setPos(b, x + pad + c * (colW + gap), cy));
        cy += Math.max(...row.map((b) => b.height)) + gap;
      }
      const stroke = GROUP_STROKES[g % GROUP_STROKES.length];
      if (groups[g]) {
        strokes.push(roundedRectStroke({ x, y, width: frameW, height: frameH }, stroke));
        notes.push({ ...labelNote(groups[g], { x: x + frameW / 2, y: y + 26 }, { size: "m" }) });
      }
      if (plan.recolor !== false) list.forEach((b) => recolor.set(b.id, GROUP_FILLS[g % GROUP_FILLS.length]));
      x += frameW + 50;
      rowHeight = Math.max(rowHeight, frameH);
    }
  } else if (plan.layout === "timeline") {
    const ordered = groups.flatMap((_, g) => boxes.filter((b) => b.group === g));
    const slot = Math.max(200, ...ordered.map((b) => b.width)) + 36;
    const perRow = Math.max(2, Math.floor((BOARD_WIDTH - 40 - origin.x) / slot));
    const rows: Box[][] = [];
    ordered.forEach((b, i) => (rows[Math.floor(i / perRow)] ??= []).push(b));
    let y = titleBottom + 40;
    for (const row of rows) {
      const upH = Math.max(0, ...row.filter((_, i) => i % 2 === 0).map((b) => b.height));
      const downH = Math.max(0, ...row.filter((_, i) => i % 2 === 1).map((b) => b.height));
      const lineY = y + upH + 50;
      const startX = origin.x;
      const endX = origin.x + row.length * slot;
      strokes.push({ id: makeId("ai-timeline"), color: "#334155", width: 4, points: [{ x: startX, y: lineY }, { x: endX, y: lineY }] });
      row.forEach((b, i) => {
        const cx = startX + i * slot + slot / 2;
        const up = i % 2 === 0;
        setPos(b, cx - b.width / 2, up ? lineY - 40 - b.height : lineY + 40);
        strokes.push({ id: makeId("ai-tick"), color: "#334155", width: 3, points: [{ x: cx, y: up ? lineY - 40 : lineY }, { x: cx, y: up ? lineY : lineY + 40 }] });
        strokes.push({ id: makeId("ai-dot"), color: GROUP_STROKES[b.group % GROUP_STROKES.length], width: 4, points: ellipsePoints(cx, lineY, 7, 7) });
      });
      // Phase names under the line where a new group starts.
      row.forEach((b, i) => {
        const previous = i > 0 ? row[i - 1] : rows[rows.indexOf(row) - 1]?.slice(-1)[0];
        if (groups[b.group] && (!previous || previous.group !== b.group)) {
          notes.push(labelNote(groups[b.group], { x: startX + i * slot + slot / 2, y: lineY + (i % 2 === 1 ? 60 + b.height : 24) }, { size: "s", color: "#0f172a" }));
        }
      });
      if (plan.recolor !== false) row.forEach((b) => recolor.set(b.id, GROUP_FILLS[b.group % GROUP_FILLS.length]));
      y = lineY + downH + 120;
    }
  } else {
    // flow / mindmap: graph layout using the real item sizes.
    const graphNodes: GraphNode[] = boxes.map((b) => ({ id: b.id, width: b.width, height: b.height }));
    let edges: GraphEdge[] = plan.connections.map((c) => ({ from: c.from, to: c.to }));
    let rootId: string | undefined;
    if (plan.layout === "mindmap") {
      rootId = "hub:root";
      const rootText = plan.title?.trim() || "Main idea";
      const rootSize = sizeForLabel(rootText, "ellipse");
      graphNodes.push({ id: rootId, ...rootSize, shape: "ellipse" });
      boxes.push({ id: rootId, ...rootSize, group: -1, isNew: true, text: rootText, shape: "ellipse" });
      const hubEdges: GraphEdge[] = [];
      groups.forEach((title, g) => {
        const members = boxes.filter((b) => b.group === g);
        if (!members.length) return;
        if (title) {
          const hubId = `hub:${g}`;
          const size = sizeForLabel(title);
          graphNodes.push({ id: hubId, ...size });
          boxes.push({ id: hubId, ...size, group: g, isNew: true, text: title });
          hubEdges.push({ from: rootId!, to: hubId });
          members.forEach((m) => hubEdges.push({ from: hubId, to: m.id }));
        } else members.forEach((m) => hubEdges.push({ from: rootId!, to: m.id }));
      });
      edges = hubEdges;
    } else if (!edges.length) {
      const ordered = groups.flatMap((_, g) => boxes.filter((b) => b.group === g));
      edges = ordered.slice(1).map((b, i) => ({ from: ordered[i].id, to: b.id }));
    }
    // In a flow, items nothing connects to sit in a row of their own underneath.
    const linked = new Set(edges.flatMap((e) => [e.from, e.to]));
    const loose = plan.layout === "flow" && linked.size ? boxes.filter((b) => !linked.has(b.id)) : [];
    const flowNodes = graphNodes.filter((n) => !loose.some((b) => b.id === n.id));
    const positions = fitGraph(flowNodes, edges, plan.layout === "mindmap" ? "radial" : "down", BOARD_WIDTH - 80 - origin.x, BOARD_HEIGHT - 40 - titleBottom - (loose.length ? 200 : 0), rootId);
    const minX = Math.min(...[...positions.values()].map((p) => p.x));
    const minY = Math.min(...[...positions.values()].map((p) => p.y));
    for (const b of boxes) {
      if (loose.includes(b)) continue;
      const p = positions.get(b.id) ?? { x: 0, y: 0 };
      setPos(b, origin.x + p.x - minX, titleBottom + p.y - minY);
    }
    if (loose.length) {
      const flowBottom = Math.max(...[...place.values()].map((r) => r.y + r.height));
      notes.push(labelNote("Not in the flow", { x: origin.x + 70, y: flowBottom + 50 }, { size: "s" }));
      let lx = origin.x;
      for (const b of loose) {
        setPos(b, lx, flowBottom + 76);
        lx += b.width + 24;
      }
    }
    if (plan.layout === "mindmap") {
      const routed = routeEdges(place, edges, "#64748b");
      arrows.push(...routed.arrows);
      strokes.push(...routed.strokes);
    }
    if (plan.recolor !== false) boxes.forEach((b) => b.group >= 0 && recolor.set(b.id, GROUP_FILLS[b.group % GROUP_FILLS.length]));
  }

  // Connections the plan asked for. Mindmaps draw their own spokes above, and a
  // timeline's line already shows the order.
  if (plan.layout !== "mindmap" && plan.layout !== "timeline") {
    const connections = plan.layout === "flow" && !plan.connections.length
      ? (() => {
          const ordered = groups.flatMap((_, g) => boxes.filter((b) => b.group === g));
          return ordered.slice(1).map((b, i) => ({ from: ordered[i].id, to: b.id, label: "" }));
        })()
      : plan.connections;
    const routed = routeEdges(place, connections);
    arrows.push(...routed.arrows);
    strokes.push(...routed.strokes);
    notes.push(...routed.notes);
  }

  for (const b of boxes) {
    const at = place.get(b.id);
    if (!at) continue;
    if (b.isNew) {
      const hub = b.id.startsWith("hub:");
      notes.push({
        id: makeId(hub ? "ai-node" : "ai-note"),
        x: at.x,
        y: at.y,
        width: b.width,
        height: b.height,
        text: b.text,
        color: b.id === "hub:root" ? "#E9D5FF" : GROUP_FILLS[Math.max(0, b.group) % GROUP_FILLS.length],
        ...(hub ? { variant: "node" as const, shape: b.shape ?? ("box" as const) } : {}),
      });
    } else {
      moves.set(b.id, { x: at.x, y: at.y });
    }
  }

  if (plan.title?.trim()) {
    const all = boundsOf([...place.values()]) ?? { x: origin.x, y: origin.y, width: 400, height: 0 };
    notes.unshift(labelNote(plan.title.trim(), { x: all.x + all.width / 2, y: origin.y + 26 }, { size: "l" }));
  }

  // Everything organize adds is redrawn (not moved) next time: mark it.
  return {
    moves,
    recolor,
    addition: {
      notes: notes.map((n) => (n.variant === "label" ? { ...n, id: makeId("ai-group") } : n)),
      arrows: arrows.map((a) => ({ ...a, id: makeId("ai-garrow") })),
      strokes: strokes.map((st) => ({ ...st, id: st.id.startsWith("ai-link") ? makeId("ai-glink") : st.id })),
    },
  };
}

/** Groups nearby strokes into sketches so they can be organized as one item. */
export function clusterStrokes(strokes: Array<{ id: string; points: Point[] }>, gap = 40) {
  const clusters: Array<{ ids: string[]; bounds: Bounds }> = [];
  for (const stroke of strokes) {
    if (!stroke.points.length) continue;
    let bounds = strokeBounds(stroke.points);
    const ids = [stroke.id];
    for (let i = clusters.length - 1; i >= 0; i -= 1) {
      const c = clusters[i].bounds;
      const near = bounds.x <= c.x + c.width + gap && c.x <= bounds.x + bounds.width + gap && bounds.y <= c.y + c.height + gap && c.y <= bounds.y + bounds.height + gap;
      if (near) {
        ids.push(...clusters[i].ids);
        bounds = boundsOf([bounds, c])!;
        clusters.splice(i, 1);
      }
    }
    clusters.push({ ids, bounds });
  }
  return clusters;
}
