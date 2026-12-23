// A backup is a text file with one JSON record per line, so a large library never has to fit in memory at once.
// Keys and passwords are left out on purpose. Covers are left out too, since they are drawn again from the PDFs.
import * as db from "./db.js";
import { DEFAULTS, getSettings, saveSettings } from "./settings.js";
import { COLORS } from "./obsidian.js";
import { isPdf } from "./pdffile.js";

const FORMAT = 1;
const STATUSES = ["new", "saved", "reading", "done", "hidden", "found"];
// Only these come back from a file. An address or key in a stranger's backup must never be used.
const SETTINGS = [
  "topics",
  "journals",
  "arxiv",
  "arxivCategories",
  "daysBack",
  "refreshHours",
  "notify",
  "claudeModel",
  "obsidianFolder",
  "vaults",
];

const line = (kind, value) => `${JSON.stringify({ kind, value })}\n`;

const toBase64 = (blob) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.slice(reader.result.indexOf(",") + 1));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

const fromBase64 = (text) => new Blob([Uint8Array.fromBase64(text)], { type: "application/pdf" });

export async function makeBackup({ pdfs = true, version = "" } = {}) {
  const settings = await getSettings();
  const parts = [
    `${JSON.stringify({ app: "paper-scout", format: FORMAT, version, at: new Date().toISOString() })}\n`,
    line("settings", Object.fromEntries(SETTINGS.map((k) => [k, settings[k]]))),
  ];
  for (const stored of await db.all("papers")) {
    const paper = { ...stored, thumb: undefined };
    parts.push(line("papers", paper));
    for (const store of ["highlights", "chunks", "answers"])
      for (const row of await db.byPaper(store, paper.id)) parts.push(line(store, row));
    const file = pdfs && (await db.get("files", paper.id));
    // Wrapped in a Blob right away, so the browser can keep it on disk.
    if (file) parts.push(new Blob([line("files", { id: paper.id, pdf: await toBase64(file.blob) })]));
  }
  return new Blob(parts, { type: "application/x-ndjson" });
}

async function* linesOf(blob) {
  const reader = blob.stream().pipeThrough(new TextDecoderStream()).getReader();
  let held = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    const bits = value.split("\n");
    held.push(bits[0]);
    for (const bit of bits.slice(1)) {
      yield held.join("");
      held = [bit];
    }
  }
  if (held.some(Boolean)) yield held.join("");
}

const isText = (...values) => values.every((v) => typeof v === "string");
const isWeb = (u) => !u || /^https?:\/\//i.test(u);
const isBox = (r) => Array.isArray(r) && r.length === 4 && r.every(Number.isFinite);

const VALID = {
  papers: (p) =>
    isText(p.id, p.title) &&
    p.id &&
    STATUSES.includes(p.status) &&
    isWeb(p.url) &&
    isWeb(p.pdfUrl) &&
    (!p.authors || (Array.isArray(p.authors) && isText(...p.authors))),
  highlights: (m) =>
    isText(m.key, m.paperId, m.text) &&
    Object.hasOwn(COLORS, m.color) &&
    Number.isInteger(m.page) &&
    Array.isArray(m.rects) &&
    m.rects.length > 0 &&
    m.rects.every(isBox),
  chunks: (c) => isText(c.key, c.paperId, c.text) && Number.isInteger(c.page),
  answers: (a) => isText(a.key, a.paperId, a.question, a.text),
};

const sameType = (a, b) => typeof a === typeof b && Array.isArray(a) === Array.isArray(b);

async function restoreSettings(value) {
  const now = await getSettings();
  if (now.topics.length) return false; // never overwrite a setup that is in use
  const kept = SETTINGS.filter((k) => sameType(value?.[k], DEFAULTS[k])).map((k) => [k, value[k]]);
  await saveSettings(Object.fromEntries(kept));
  return true;
}

// Adds what is missing and leaves everything already here as it is.
export async function restoreBackup(blob) {
  const count = { papers: 0, highlights: 0, pdfs: 0, skipped: 0, settings: false };
  let first = true;
  for await (const text of linesOf(blob)) {
    if (!text) continue;
    let row;
    try {
      row = JSON.parse(text);
    } catch {
      row = null;
    }
    if (first) {
      if (row?.app !== "paper-scout") throw new Error("This isn't a Paper Scout backup");
      if (row.format > FORMAT)
        throw new Error("This backup was made by a newer version. Update Paper Scout first.");
      first = false;
      continue;
    }
    const { kind, value } = row || {};
    if (kind === "settings") {
      count.settings = await restoreSettings(value);
    } else if (kind === "files" && isText(value?.id, value?.pdf)) {
      const pdf = fromBase64(value.pdf);
      if (!(await isPdf(pdf))) count.skipped++;
      else if (!(await db.get("files", value.id))) {
        await db.put("files", { id: value.id, blob: pdf });
        count.pdfs++;
      }
    } else if (Object.hasOwn(VALID, kind ?? "") && value && VALID[kind](value)) {
      let added = false;
      await db.update(kind, kind === "papers" ? value.id : value.key, (old) => {
        added = !old;
        return old ? undefined : value;
      });
      if (added && kind in count) count[kind]++;
    } else {
      count.skipped++;
    }
  }
  if (first) throw new Error("This file is empty");
  return count;
}
