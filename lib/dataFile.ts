/**
 * Data files given to the Capture tab (CSV, TSV, Excel .xlsx, JSON) turned into text a model
 * can chart from: each table's columns, totals worked out over every row, then the rows
 * themselves as CSV up to a size limit. Totals are computed here so they are exact even when
 * not every row fits.
 *
 * Excel files are read with JSZip and a few patterns rather than a spreadsheet library, so a
 * crafted file can't reach a parser with known holes. Server only.
 */

export const DATA_FILE_PATTERN = /\.(csv|tsv|tab|xlsx|json)$/i;
export const MAX_DATA_FILE_BYTES = 15 * 1024 * 1024;
const MAX_ROWS = 50_000;
const MAX_COLUMNS = 60;
const MAX_TABLES = 3;
const MAX_XML_CHARS = 60_000_000;

type Table = { name: string; rows: string[][] };

export function isDataFileName(name: string) {
  return DATA_FILE_PATTERN.test(name || "");
}

// ---------------------------------------------------------------------------
// CSV and TSV

/** RFC 4180 rows: quoted fields may hold the separator, quotes ("") and line breaks. */
export function parseDelimited(input: string, separator?: string): string[][] {
  const textValue = input.replace(/^\uFEFF/, "");
  const firstLine = textValue.slice(0, textValue.search(/\r?\n|$/));
  const sep = separator ?? ([",", "\t", ";", "|"].map((item) => ({ item, count: firstLine.split(item).length })).sort((a, b) => b.count - a.count)[0].item);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let at = 0; at < textValue.length; at++) {
    const char = textValue[at];
    if (quoted) {
      if (char === '"') {
        if (textValue[at + 1] === '"') {
          field += '"';
          at++;
        } else quoted = false;
      } else field += char;
      continue;
    }
    if (char === '"' && field === "") quoted = true;
    else if (char === sep) {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && textValue[at + 1] === "\n") at++;
      row.push(field);
      rows.push(row);
      if (rows.length >= MAX_ROWS + 1) return rows;
      row = [];
      field = "";
    } else field += char;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

// ---------------------------------------------------------------------------
// Excel (.xlsx)

function xmlText(value: string) {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Math.min(Number(code), 0x10ffff)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => String.fromCodePoint(Math.min(parseInt(code, 16), 0x10ffff)))
    .replace(/&amp;/g, "&");
}

/** Text of an <si> or <is> element: all its <t> runs joined. */
function runsText(xml: string) {
  return [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((match) => xmlText(match[1])).join("");
}

function attribute(tag: string, name: string) {
  return new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] ?? "";
}

function columnIndex(ref: string) {
  const letters = /^[A-Z]+/.exec(ref)?.[0] ?? "A";
  return [...letters].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0) - 1;
}

/** Excel stores dates as day numbers; style formats say which numbers are dates. */
function dateStyles(stylesXml: string) {
  const custom = new Map<number, string>();
  for (const match of stylesXml.matchAll(/<numFmt\s[^>]*>/g)) custom.set(Number(attribute(match[0], "numFmtId")), xmlText(attribute(match[0], "formatCode")));
  const isDate = (id: number) => (id >= 14 && id <= 22) || (id >= 45 && id <= 47) || /[dmyh]/i.test((custom.get(id) ?? "").replace(/"[^"]*"|\[[^\]]*\]|\\./g, ""));
  const cellXfs = /<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/.exec(stylesXml)?.[1] ?? "";
  return [...cellXfs.matchAll(/<xf\s[^>]*?(?:\/>|>)/g)].map((match) => isDate(Number(attribute(match[0], "numFmtId"))));
}

function excelDate(serial: number) {
  const date = new Date(Math.round((serial - 25569) * 86400 * 1000));
  if (Number.isNaN(date.getTime())) return String(serial);
  const iso = date.toISOString();
  return iso.endsWith("T00:00:00.000Z") ? iso.slice(0, 10) : iso.slice(0, 16).replace("T", " ");
}

async function readXlsx(buffer: Buffer): Promise<Table[]> {
  const JSZip = (await import("jszip")).default;
  const zip = await JSZip.loadAsync(buffer);
  const read = async (path: string) => {
    const file = zip.file(path);
    if (!file) return "";
    // Refuse parts that unpack to something huge (a "zip bomb") before unpacking them.
    const size = (file as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? 0;
    if (size > MAX_XML_CHARS * 2) throw new Error("That spreadsheet is too large to read.");
    const content = await file.async("string");
    return content.length > MAX_XML_CHARS ? content.slice(0, MAX_XML_CHARS) : content;
  };
  const workbook = await read("xl/workbook.xml");
  const rels = await read("xl/_rels/workbook.xml.rels");
  const targets = new Map([...rels.matchAll(/<Relationship\s[^>]*>/g)].map((match) => [attribute(match[0], "Id"), attribute(match[0], "Target")]));
  const shared = [...(await read("xl/sharedStrings.xml")).matchAll(/<si>([\s\S]*?)<\/si>/g)].map((match) => runsText(match[1]));
  const dates = dateStyles(await read("xl/styles.xml"));

  const sheets = [...workbook.matchAll(/<sheet\s[^>]*>/g)]
    .filter((match) => attribute(match[0], "state") !== "hidden")
    .map((match) => {
      const target = targets.get(attribute(match[0], "r:id")) ?? "";
      const path = target.startsWith("/") ? target.slice(1) : `xl/${target.replace(/^\.\//, "")}`;
      return { name: xmlText(attribute(match[0], "name")) || "Sheet", path };
    })
    .filter((sheet) => /^xl\/worksheets\/[\w.-]+\.xml$/.test(sheet.path))
    .slice(0, MAX_TABLES);

  const tables: Table[] = [];
  for (const sheet of sheets) {
    const xml = await read(sheet.path);
    const rows: string[][] = [];
    for (const rowMatch of xml.matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      const row: string[] = [];
      for (const cell of (rowMatch[1] ?? "").matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const attrs = cell[1];
        const body = cell[2] ?? "";
        const at = columnIndex(attribute(attrs, "r"));
        if (at >= MAX_COLUMNS) continue;
        const type = attribute(attrs, "t");
        const raw = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1] ?? "";
        let value = "";
        if (type === "s") value = shared[Number(raw)] ?? "";
        else if (type === "inlineStr") value = runsText(body);
        else if (type === "b") value = raw === "1" ? "TRUE" : "FALSE";
        else if (type === "str" || type === "e") value = xmlText(raw);
        else if (raw) value = dates[Number(attribute(attrs, "s") || 0)] ? excelDate(Number(raw)) : raw;
        while (row.length < at) row.push("");
        row[at] = value;
      }
      rows.push(row);
      if (rows.length > MAX_ROWS) break;
    }
    tables.push({ name: sheet.name, rows });
  }
  return tables;
}

// ---------------------------------------------------------------------------
// JSON

function jsonTables(input: string): Table[] {
  let data: unknown = JSON.parse(input.replace(/^\uFEFF/, ""));
  // Common wrappers: {"data": [...]}, {"rows": [...]}, or the first array value.
  if (data && typeof data === "object" && !Array.isArray(data)) {
    const values = Object.values(data as Record<string, unknown>);
    data = values.find(Array.isArray) ?? [data];
  }
  if (!Array.isArray(data)) return [];
  const items = data.slice(0, MAX_ROWS);
  if (items.every(Array.isArray)) return [{ name: "Data", rows: items.map((row) => (row as unknown[]).map(cellText)) }];
  const records = items.filter((item) => item && typeof item === "object") as Array<Record<string, unknown>>;
  const columns = [...new Set(records.flatMap((item) => Object.keys(item)))].slice(0, MAX_COLUMNS);
  return [{ name: "Data", rows: [columns, ...records.map((item) => columns.map((column) => cellText(item[column])))] }];
}

function cellText(value: unknown) {
  if (value === null || value === undefined) return "";
  if (typeof value === "object") return JSON.stringify(value).slice(0, 200);
  return String(value);
}

// ---------------------------------------------------------------------------
// Describing the tables

function numberOf(value: string) {
  const cleaned = value.trim().replace(/[\s,$€£¥%]/g, "");
  if (!cleaned || !/^[-+]?\d*\.?\d+(e[-+]?\d+)?$/i.test(cleaned)) return null;
  const number = Number(cleaned);
  return Number.isFinite(number) ? number : null;
}

function round(value: number) {
  return Math.abs(value) >= 100 ? Math.round(value * 100) / 100 : Number(value.toPrecision(6));
}

function csvCell(value: string) {
  const clean = value.replace(/\s+/g, " ").trim().slice(0, 120);
  return /[",]/.test(clean) ? `"${clean.replace(/"/g, '""')}"` : clean;
}

function describeTable(table: Table, budget: number) {
  const rows = table.rows.map((row) => row.slice(0, MAX_COLUMNS)).filter((row) => row.some((cell) => cell.trim()));
  if (!rows.length) return "";
  const width = Math.max(...rows.map((row) => row.length));
  const header = rows[0].some((cell) => cell.trim() && numberOf(cell) === null) ? rows[0] : null;
  const body = header ? rows.slice(1) : rows;
  const names = Array.from({ length: width }, (_, at) => (header?.[at] ?? "").replace(/\s+/g, " ").trim() || `Column ${at + 1}`);

  const lines = [`Table "${table.name}": ${body.length.toLocaleString("en-US")} rows, ${width} columns.`, `Columns: ${names.join(", ")}`];
  const summaries: string[] = [];
  names.forEach((name, at) => {
    const values = body.map((row) => numberOf(row[at] ?? "")).filter((value): value is number => value !== null);
    if (values.length < Math.max(2, body.length * 0.6)) return;
    const total = values.reduce((sum, value) => sum + value, 0);
    summaries.push(`- ${name}: ${values.length} numbers, total ${round(total)}, average ${round(total / values.length)}, lowest ${round(Math.min(...values))}, highest ${round(Math.max(...values))}`);
  });
  if (summaries.length) lines.push("Number columns (worked out over every row):", ...summaries);

  const csvRows = [names, ...body].map((row) => Array.from({ length: width }, (_, at) => csvCell(row[at] ?? "")).join(","));
  let used = lines.join("\n").length + 20;
  const kept: string[] = [];
  for (const row of csvRows) {
    if (used + row.length + 1 > budget) break;
    kept.push(row);
    used += row.length + 1;
  }
  lines.push(kept.length - 1 < body.length ? `Rows (the first ${Math.max(0, kept.length - 1)} of ${body.length}, as CSV):` : "Rows (as CSV):", ...kept);
  return lines.join("\n");
}

/** The text of a data file, or "" when it can't be read. */
export async function dataFileText(buffer: Buffer, fileName: string, budget = 28_000): Promise<string> {
  if (buffer.length > MAX_DATA_FILE_BYTES) throw new Error("That data file is too large. Keep it under 15MB.");
  const name = fileName.toLowerCase();
  try {
    let tables: Table[];
    if (name.endsWith(".xlsx")) tables = await readXlsx(buffer);
    else if (name.endsWith(".json")) tables = jsonTables(buffer.toString("utf8"));
    else tables = [{ name: fileName.replace(/^.*[\\/]/, ""), rows: parseDelimited(buffer.toString("utf8"), name.endsWith(".csv") ? undefined : "\t") }];
    tables = tables.filter((table) => table.rows.length).slice(0, MAX_TABLES);
    if (!tables.length) return "";
    const share = Math.floor((budget - 200) / tables.length);
    const parts = tables.map((table) => describeTable(table, share)).filter(Boolean);
    return parts.length ? [`Data file: ${fileName.replace(/^.*[\\/]/, "")}`, ...parts].join("\n\n") : "";
  } catch (error) {
    console.error("[DataFile] Could not read", fileName, error instanceof Error ? error.message : error);
    return "";
  }
}
