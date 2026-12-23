import { paperLink, year, citeKey } from "./paper.js";

export const COLORS = {
  yellow: { label: "Key finding", heading: "Key findings" },
  green: { label: "Method", heading: "Methods" },
  blue: { label: "Question", heading: "Questions" },
  pink: { label: "Limitation", heading: "Limitations" },
};

const START = "%% paper-scout:start %%",
  END = "%% paper-scout:end %%";
const yaml = (s) =>
  JSON.stringify(
    String(s ?? "")
      .replace(/\s+/g, " ")
      .trim(),
  );
const quote = (s) =>
  s
    .trim()
    .split(/\n+/)
    .map((l) => `> ${l}`)
    .join("\n");

// Names that are safe on every system Obsidian runs on, and inside [[links]].
export const safeName = (s) =>
  (s || "")
    .replace(/[\\/:*?"<>|#^[\]]+/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[.\s]+|[.\s]+$/g, "")
    .slice(0, 110)
    .trim() || "Untitled";
export const noteName = (p) => safeName([year(p), p.title].filter(Boolean).join(" "));
export const notePath = (p, folder) =>
  [
    ...(folder || "")
      .split("/")
      .map((f) => f.trim())
      .filter((f) => f && f !== "." && f !== ".."),
    noteName(p),
  ].join("/");

export function highlightLines(h, pdf) {
  return `${quote(h.text)}\n> — ${pdf ? `[[${pdf}#page=${h.page}|p. ${h.page}]]` : `p. ${h.page}`}${h.note ? `\n\n${h.note.trim()}` : ""}`;
}

function sections({ highlights, answers, brief, pdf }) {
  const out = [];
  for (const [color, { heading }] of Object.entries(COLORS)) {
    const list = highlights
      .filter((h) => h.color === color)
      .sort((a, b) => a.page - b.page || a.createdAt - b.createdAt);
    if (list.length) out.push(`### ${heading}\n\n${list.map((h) => highlightLines(h, pdf)).join("\n\n")}`);
  }
  const parts = brief ? [`## Brief\n\n${brief.trim()}`] : [];
  if (out.length) parts.push(`## Highlights\n\n${out.join("\n\n")}`);
  if (answers.length)
    parts.push(
      `## Questions I asked\n\n${answers.map((a) => `### ${a.question.replace(/\s+/g, " ")}\n\n${a.text.trim()}`).join("\n\n")}`,
    );
  return parts;
}

export function frontmatter(p) {
  const rows = [
    ["title", yaml(p.title)],
    ["authors", `[${(p.authors || []).map(yaml).join(", ")}]`],
    ["journal", yaml(p.journal)],
    ["published", p.date || ""],
    ["doi", yaml(p.doi)],
    ["url", yaml(paperLink(p))],
    ["citekey", yaml(citeKey(p))],
    ["status", p.status === "new" ? "saved" : p.status],
    ["tags", `[${["paper", ...(p.tags || [])].map((t) => yaml(t.replace(/\s+/g, "-"))).join(", ")}]`],
  ];
  return `---\n${rows.map(([k, v]) => `${k}: ${v}`).join("\n")}\n---`;
}

export function managedBlock(p, { highlights = [], answers = [], related = [], pdf = "" } = {}) {
  const parts = pdf ? [`PDF: [[${pdf}]]`] : [];
  if (p.brief) parts.push(`## Brief\n\n${p.brief.trim()}`);
  if (p.abstract) parts.push(`## Abstract\n\n${p.abstract}`);
  parts.push(...sections({ highlights, answers, pdf }));
  if (related.length) parts.push(`## Related\n\n${related.map((r) => `- [[${noteName(r)}]]`).join("\n")}`);
  return `${START}\n${parts.join("\n\n")}\n${END}`;
}

export const fullNote = (p, extra) =>
  `${frontmatter(p)}\n\n# ${p.title}\n\n${managedBlock(p, extra)}\n\n## My notes\n\n`;

// With the REST plugin we can read the note first, so only the marked block is replaced and the rest stays as written.
export function mergeNote(existing, p, extra) {
  if (!existing) return fullNote(p, extra);
  const a = existing.indexOf(START),
    b = existing.indexOf(END);
  if (a === -1 || b < a) return `${existing.trimEnd()}\n\n${managedBlock(p, extra)}\n`;
  return existing.slice(0, a) + managedBlock(p, extra) + existing.slice(b + END.length);
}

export function appUrl({ vault, file, content, append, clipboard }) {
  const q = [
    vault && `vault=${encodeURIComponent(vault)}`,
    `file=${encodeURIComponent(file)}`,
    clipboard ? "clipboard=true" : `content=${encodeURIComponent(content)}`,
    append && "append=true",
  ].filter(Boolean);
  return `obsidian://new?${q.join("&")}`;
}

const restUrl = (s, path) =>
  `${s.obsidianUrl.replace(/\/+$/, "")}/vault/${path.split("/").map(encodeURIComponent).join("/")}`;

async function rest(s, path, init = {}) {
  let res;
  try {
    res = await fetch(restUrl(s, path), {
      ...init,
      headers: { Authorization: `Bearer ${s.obsidianToken}`, ...init.headers },
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    throw new Error(
      "Couldn't reach Obsidian. Open it and check that the Local REST API plugin is on, with its HTTP server enabled.",
    );
  }
  if (res.status === 401 || res.status === 403)
    throw new Error("Obsidian refused the plugin key. Copy it again from the Local REST API settings.");
  if (!res.ok && res.status !== 404) throw new Error(`Obsidian answered with error ${res.status}`);
  return res;
}

const write = async (s, path, body, method, type = "text/markdown") => {
  const r = await rest(s, path, { method, body, headers: { "Content-Type": type } });
  if (!r.ok) throw new Error(`Obsidian answered with error ${r.status}`);
};

// Opens an obsidian:// link. Long notes travel by clipboard because very long links can get cut off.
async function openApp(s, file, content, append, open) {
  const args = { vault: s.obsidianVault, file, content, append };
  let url = appUrl(args);
  if (url.length > 8000) {
    await navigator.clipboard.writeText(content);
    url = appUrl({ ...args, clipboard: true });
  }
  await open(url);
}

// Returns the paper's new sync record. In app mode an existing note can't be read, so later sends only add what is new.
// Where a note went. A record for another vault says nothing about this one, so the full note is sent there.
export const targetOf = (s) => (s.obsidianMode === "rest" ? "rest" : `${s.obsidianMode}:${s.obsidianVault}`);
// Each vault has its own record in p.sent, so switching back to one doesn't write everything twice.
export const sentTo = (s, p) =>
  p.sent?.[targetOf(s)] || (p.obsidian?.target === targetOf(s) ? p.obsidian : null);

// save(path, blob) writes into the vault we made and returns the path it really got; open(url) hands a link to the Obsidian app.
export async function sendPaper(
  s,
  p,
  { highlights = [], answers = [], related = [], file = null },
  { open, save } = {},
) {
  const before = sentTo(s, p),
    path = before?.path || notePath(p, s.obsidianFolder);
  const sent = {
    path,
    target: targetOf(s),
    pdf: before?.pdf || "",
    at: Date.now(),
    keys: [...highlights, ...answers].map((x) => x.key).concat(p.brief ? ["brief"] : []),
  };
  const pdfPath = `${path.includes("/") ? path.slice(0, path.lastIndexOf("/") + 1) : ""}PDFs/${path.split("/").pop()}.pdf`;
  const newPdf = file && !sent.pdf && s.obsidianMode !== "app";
  const all = () => ({ highlights, answers, related, pdf: sent.pdf });
  if (s.obsidianMode === "rest") {
    if (newPdf) {
      await write(s, pdfPath, file, "PUT", "application/pdf");
      sent.pdf = pdfPath.split("/").pop();
    }
    const res = await rest(s, `${path}.md`);
    await write(s, `${path}.md`, mergeNote(res.ok ? await res.text() : "", p, all()), "PUT");
    return { ...sent, via: "rest" };
  }
  if (newPdf) sent.pdf = (await save(pdfPath, file)).split("/").pop();
  if (!before) {
    if (s.obsidianMode === "folder") {
      sent.path = (
        await save(`${path}.md`, new Blob([fullNote(p, all())], { type: "text/markdown" }))
      ).replace(/\.md$/, "");
      return { ...sent, via: "file" };
    }
    await openApp(s, path, fullNote(p, all()), true, open);
    return { ...sent, via: "link" };
  }
  // The note may hold the user's own writing and can't be read from here, so only add what is new.
  const old = new Set(before.keys);
  const parts = sections({
    highlights: highlights.filter((h) => !old.has(h.key)),
    answers: answers.filter((a) => !old.has(a.key)),
    brief: !old.has("brief") && p.brief,
    pdf: sent.pdf,
  });
  if (newPdf) parts.unshift(`PDF: [[${sent.pdf}]]`);
  if (!parts.length) return { ...sent, via: "none" };
  await openApp(s, path, `\n${parts.join("\n\n")}\n`, true, open);
  return { ...sent, via: "link" };
}

export const clipText = ({ text, title, url }, now = new Date()) => {
  const pad = (n) => String(n).padStart(2, "0");
  const when = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
  const label = (title || url).replace(/[[\]\s]+/g, " ").trim();
  return `\n${quote(text || title)}\n> — [${label}](${url.replace(/\)/g, "%29").replace(/\s/g, "%20")}), ${when}\n`;
};

export async function sendClip(s, clip, open) {
  const path = [
    ...(s.obsidianFolder || "").split("/").filter((f) => f && f !== "." && f !== ".."),
    "Inbox",
  ].join("/");
  if (s.obsidianMode === "rest") return write(s, `${path}.md`, clipText(clip), "POST");
  return openApp(s, path, clipText(clip), true, open);
}
