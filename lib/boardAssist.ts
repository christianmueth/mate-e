import { callLLMResult } from "@/lib/aiClient";
import type { DiagramPlan, DiagramStyle, DrawingElement, OrganizePlan } from "@/lib/boardLayout";

/**
 * Board assistant. Mate-E plans *what* goes on the capture board; lib/boardLayout
 * places it. Three jobs:
 *  - drawing:   a line drawing made of strokes, arrows and labels
 *  - from-note: a diagram, concept map or flow chart from a note's text
 *  - organize:  rearrange what is already on the board, following an instruction
 */

export type BoardAssistMode = "drawing" | "from-note" | "organize";

export type BoardItemInput = { id: string; kind: string; text: string; x: number; y: number; width: number; height: number };

export type BoardAssistResult =
  | { ok: true; mode: "drawing"; title: string; summary: string; elements: DrawingElement[] }
  | { ok: true; mode: "from-note"; style: DiagramStyle; summary: string; plan: DiagramPlan }
  | { ok: true; mode: "organize"; summary: string; plan: OrganizePlan }
  | { ok: false; error: string; status: number };

const MAX_PROMPT = 4_000;
const MAX_ITEMS = 80;

const DRAWING_PROMPT = `You draw clear, recognizable line drawings on a whiteboard, the way a skilled person sketches with a marker.

Coordinates are a 1000 x 1000 frame: x grows right, y grows down. Use most of the frame. Strokes only, no fills.
Reply with JSON only: {"plan": "<first, list the parts you will draw and where each goes in the frame>", "title": "<2-6 words>", "summary": "<one sentence on what you drew>", "elements": [ ... ]}

Element types (use any mix, 8 to 80 elements):
- {"type":"line","points":[[x,y],[x,y],...],"closed":false,"color":"black","width":3}  straight segments
- {"type":"curve","points":[[x,y],...],"closed":false,"color":"black","width":3}  smooth curve through the points (use for organic shapes)
- {"type":"circle","cx":500,"cy":500,"r":80,"color":"blue"}
- {"type":"ellipse","cx":500,"cy":500,"rx":120,"ry":60,"color":"teal"}
- {"type":"rect","x":100,"y":100,"w":200,"h":120,"color":"black"}
- {"type":"arrow","from":[x,y],"to":[x,y],"color":"black"}
- {"type":"text","x":500,"y":900,"text":"short label","size":"s"|"m"|"l","color":"black"}  x,y is the label centre

Colors: black, gray, blue, teal, green, violet, red, amber, pink, brown. Width 2-6.

Rules:
- Draw the actual subject with real structure and proportions (e.g. a bicycle has two wheels, a frame triangle, handlebars, seat, pedals). Build complex objects from several parts.
- For explanatory drawings (a process, a system, the water cycle, an anatomy sketch), combine pictures with arrows and short text labels.
- Labels: at most 6 words each, never overlapping lines.
- Keep everything inside 20..980.`;

const STYLE_RULES: Record<DiagramStyle, string> = {
  flowchart: `Make a FLOW CHART of the process in the note.
- Node kinds: "start" (exactly one), "end" (one or more), "process" (an action, verb first), "decision" (a yes/no question ending in "?"), "io" (an input or output).
- Every decision has 2+ outgoing edges with labels such as "Yes"/"No".
- Edges follow the order things happen. Loops back are allowed.
- 5 to 14 nodes.`,
  "concept-map": `Make a CONCEPT MAP of the ideas in the note.
- Exactly one node of kind "central": the main topic.
- 3 to 6 nodes of kind "concept" linked to the central node; 0 to 3 nodes of kind "detail" linked to each concept.
- Every edge has a short linking phrase as its label ("causes", "is part of", "leads to", "requires", "example of").
- Add cross-links between concepts when the note supports them.`,
  diagram: `Make a DIAGRAM (block diagram) of the system, structure or relationships in the note.
- Node kinds: "component" (a part, step or idea), "actor" (a person, team or user), "store" (data, a document, a resource), "external" (something outside the system).
- Edges show how things connect or flow, with short labels when it helps ("sends", "owns", "feeds").
- 4 to 12 nodes.`,
};

const FROM_NOTE_PROMPT = (style: DiagramStyle) => `You turn a person's note into a clear visual on their whiteboard.
${STYLE_RULES[style]}

Reply with JSON only: {"title": "<2-6 words>", "summary": "<one sentence>", "nodes": [{"id":"n1","label":"...","kind":"..."}], "edges": [{"from":"n1","to":"n2","label":""}]}
- Labels: at most 8 words, taken from the note's own wording where possible.
- Use only what the note says or clearly implies. Don't pad with generic filler.
- Ids are short and unique; edges use those ids only.`;

const ORGANIZE_PROMPT = `You organize a person's whiteboard. You receive the items on the board (sticky notes, frames, images, freehand sketches) with ids and text, and an instruction. You decide the structure; the app places everything neatly.

Reply with JSON only:
{"summary": "<one or two sentences on how you organized it>",
 "layout": "columns" | "grid" | "timeline" | "flow" | "mindmap",
 "title": "<optional board heading, 2-6 words, or empty>",
 "groups": [{"title": "<group name>", "itemIds": ["..."]}],
 "connections": [{"from": "<id>", "to": "<id>", "label": "<optional, 1-4 words>"}],
 "newNotes": [{"text": "<note text>", "group": <group index>}]}

How to choose:
- "columns": themes or categories side by side (default for "group", "sort", "categorize", "clean up").
- "grid": many small groups, compact.
- "timeline": things in time order or phases (groups are phases, in order; items in order within each).
- "flow": steps or a process; give connections in order (decisions can branch).
- "mindmap": everything around one central idea (title = the central idea, groups = branches).

Rules:
- Use only the given ids. Put each item in exactly one group, in a sensible order. Name groups from the content, not "Group 1".
- connections: only where a relationship really exists or the instruction asks for one. For "flow", connect every step (including new notes) in order; decisions can branch. For "timeline", "columns" and "grid", usually none.
- Connection labels only when they add meaning ("if approved", "blocks"); never generic ones like "next step".
- newNotes: only when the instruction asks for new content (a summary, missing steps, next actions, questions) or a gap is obvious; at most 6. They can be connected using ids "new:0", "new:1", ... in the order you list them.
- A [sketch] item is a whole drawing or diagram that moves as one block; its text ("diagram: ..." or "drawing labeled: ...") says what it shows. Group it by that meaning; if it has no text, keep it with the notes nearest to it.`;

function parseJson(text: string): Record<string, unknown> | null {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```$/, "").trim();
  try {
    const parsed = JSON.parse(trimmed);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const str = (value: unknown, max = 200) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");

// Drawing needs real spatial reasoning, so it uses a stronger model when one is set up.
const DRAWING_MODEL = process.env.BOARD_DRAWING_MODEL || "gpt-4.1";

async function ask(system: string, user: string, feature: string, maxTokens: number, context: { userId?: string | null; projectId?: string | null }, model?: string) {
  const call = (modelName?: string) => callLLMResult(
    [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
    maxTokens,
    0.4,
    { responseFormat: { type: "json_object" }, timeoutMs: 90_000, model: modelName, run: { feature, userId: context.userId, projectId: context.projectId ?? null } },
  );
  let result = await call(model);
  // Fall back to the default model if the stronger one isn't available on this account.
  if (!result.ok && model) result = await call(undefined);
  if (!result.ok) return null;
  return parseJson(result.content);
}

export async function runBoardAssist(
  input: { mode: BoardAssistMode; prompt?: string; style?: DiagramStyle; items?: BoardItemInput[]; boardGoal?: string },
  context: { userId?: string | null; projectId?: string | null } = {},
): Promise<BoardAssistResult> {
  const prompt = (input.prompt ?? "").trim().slice(0, MAX_PROMPT);
  const goal = str(input.boardGoal, 200);

  if (input.mode === "drawing") {
    if (!prompt) return { ok: false, error: "Describe what to draw.", status: 400 };
    const data = await ask(DRAWING_PROMPT, `Draw: ${prompt}${goal ? `\n(Board topic: ${goal})` : ""}`, "board_drawing", 8_000, context, DRAWING_MODEL);
    const elements = Array.isArray(data?.elements) ? (data!.elements as DrawingElement[]).filter((el) => el && typeof el === "object").slice(0, 120) : [];
    if (!elements.length) return { ok: false, error: "Mate-E couldn't draw that. Try describing it differently.", status: 502 };
    return { ok: true, mode: "drawing", title: str(data!.title, 60) || prompt.slice(0, 40), summary: str(data!.summary, 300), elements };
  }

  if (input.mode === "from-note") {
    const style: DiagramStyle = input.style === "concept-map" || input.style === "flowchart" ? input.style : "diagram";
    if (!prompt) return { ok: false, error: "Write the note first.", status: 400 };
    const data = await ask(FROM_NOTE_PROMPT(style), `Note:\n${prompt}`, `board_${style}`, 3_000, context);
    const rawNodes = Array.isArray(data?.nodes) ? (data!.nodes as Array<Record<string, unknown>>) : [];
    const seen = new Set<string>();
    const nodes = rawNodes
      .map((node) => ({ id: str(node?.id, 40), label: str(node?.label, 90), kind: str(node?.kind, 20).toLowerCase() }))
      .filter((node) => node.id && node.label && !seen.has(node.id) && seen.add(node.id))
      .slice(0, 24);
    const ids = new Set(nodes.map((n) => n.id));
    const edges = (Array.isArray(data?.edges) ? (data!.edges as Array<Record<string, unknown>>) : [])
      .map((edge) => ({ from: str(edge?.from, 40), to: str(edge?.to, 40), label: str(edge?.label, 40) }))
      .filter((edge) => ids.has(edge.from) && ids.has(edge.to) && edge.from !== edge.to)
      .slice(0, 40);
    if (nodes.length < 2) return { ok: false, error: "Mate-E couldn't find enough in that note to diagram. Add a bit more detail.", status: 422 };
    return { ok: true, mode: "from-note", style, summary: str(data!.summary, 300), plan: { title: str(data!.title, 60), nodes, edges } };
  }

  // organize
  const items = (input.items ?? []).slice(0, MAX_ITEMS).map((item) => ({ ...item, id: str(item.id, 80), text: str(item.text, 240), kind: str(item.kind, 12) }));
  if (!items.length) return { ok: false, error: "The board is empty. Add notes or sketches first.", status: 400 };
  const listing = items
    .map((item) => `- id=${item.id} [${item.kind}] at (${Math.round(item.x)},${Math.round(item.y)}): ${item.text || (item.kind === "sketch" ? "(freehand sketch)" : item.kind === "image" ? "(image)" : "(empty)")}`)
    .join("\n");
  const instruction = prompt || "Organize this board so it's easy to read: group related items and name the groups.";
  const data = await ask(ORGANIZE_PROMPT, `Board items:\n${listing}\n${goal ? `\nBoard topic: ${goal}\n` : ""}\nInstruction: ${instruction}`, "board_organize", 3_000, context);
  if (!data) return { ok: false, error: "Mate-E couldn't organize the board right now. Try again.", status: 502 };

  const layouts = ["columns", "grid", "timeline", "flow", "mindmap"] as const;
  const layout = layouts.includes(data.layout as (typeof layouts)[number]) ? (data.layout as OrganizePlan["layout"]) : "columns";
  const validIds = new Set(items.map((i) => i.id));
  const used = new Set<string>();
  const groups = (Array.isArray(data.groups) ? (data.groups as Array<Record<string, unknown>>) : [])
    .map((group) => ({
      title: str(group?.title, 60),
      itemIds: (Array.isArray(group?.itemIds) ? group.itemIds : []).map((id) => str(id, 80)).filter((id) => validIds.has(id) && !used.has(id) && used.add(id)),
    }))
    .filter((group) => group.itemIds.length || group.title)
    .slice(0, 12);
  const newNotes = (Array.isArray(data.newNotes) ? (data.newNotes as Array<Record<string, unknown>>) : [])
    .map((note, index) => ({ id: `new:${index}`, text: str(note?.text, 240), group: Number.isInteger(note?.group) ? (note.group as number) : undefined }))
    .filter((note) => note.text)
    .slice(0, 6);
  const allIds = new Set([...validIds, ...newNotes.map((n) => n.id)]);
  const connections = (Array.isArray(data.connections) ? (data.connections as Array<Record<string, unknown>>) : [])
    .map((c) => ({ from: str(c?.from, 80), to: str(c?.to, 80), label: str(c?.label, 40) }))
    .filter((c) => allIds.has(c.from) && allIds.has(c.to) && c.from !== c.to)
    .slice(0, 40);
  // Empty groups are kept so newNotes' group indexes still line up; the layout skips them.
  const plan: OrganizePlan = { layout, title: str(data.title, 60), groups, connections, newNotes };
  return { ok: true, mode: "organize", summary: str(data.summary, 400) || "Organized the board.", plan };
}
