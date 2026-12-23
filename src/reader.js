import "pdfjs-dist"; // has to be loaded before its viewer
import * as db from "./lib/db.js";
import { getSettings } from "./lib/settings.js";
import { upsert, patch, setStatus, inLibrary } from "./lib/store.js";
import { lookup } from "./lib/sources.js";
import { fetchPdf, isPdf, mayFetch, pdfAddress } from "./lib/pdffile.js";
import { chunkPages, plainLetters } from "./lib/text.js";
import { bm25, similar } from "./lib/rank.js";
import { keySentences } from "./lib/keysentences.js";
import { COLORS } from "./lib/obsidian.js";
import { paperLink, shortAuthors, bibtex } from "./lib/paper.js";
import { ask, explain, BRIEF } from "./lib/claude.js";
import { icon } from "./lib/icons.js";
import { openDocument, saveCover } from "./lib/cover.js";
import { sendToObsidian } from "./lib/send.js";
import { quickSettings } from "./lib/vaultui.js";
import { onKeys } from "./lib/keys.js";
import { h, toast, busy, fill, readerUrl, dateLabel, renderAnswer, answerText } from "./lib/ui.js";

const url = (p) => browser.runtime.getURL(p);

const params = new URLSearchParams(location.search),
  id = params.get("id");
const settings = await getSettings();
let paper = await db.get("papers", id),
  marks = await db.byPaper("highlights", id),
  chunks = await db.byPaper("chunks", id),
  answers = await db.byPaper("answers", id);
let viewer,
  linkService,
  eventBus,
  tab = "paper",
  selection = null;

if (!paper) {
  document.body.append(
    h(
      "div",
      { class: "view", style: "padding:40px" },
      h("h1", {}, "This paper isn't in your library any more"),
      h("a", { href: "app.html#feed" }, "Back to your feed"),
    ),
  );
  throw new Error("Unknown paper");
}

// ---- Layout ----
const pageBox = h("input", {
  class: "num",
  type: "text",
  inputmode: "numeric",
  "aria-label": "Page",
  onchange: (e) => {
    const n = parseInt(e.target.value, 10);
    if (viewer && n >= 1 && n <= viewer.pagesCount) viewer.currentPageNumber = n;
    else e.target.value = viewer?.currentPageNumber || "";
  },
});
const pageCount = h("span", { class: "muted small" });
const findBox = h("input", {
  type: "search",
  placeholder: "Find in paper",
  "aria-label": "Find in paper",
  onkeydown: (e) => {
    if (e.key === "Enter") find(findBox.value, e.shiftKey, true);
  },
  oninput: () => find(findBox.value),
});
const name = h("span", { class: "name grow", title: paper.title }, paper.title);
const stage = h("div", { class: "stage" }),
  body = h("div", { class: "tabbody" }),
  tabs = h("div", { class: "tabs", role: "tablist" });
const root = h(
  "div",
  { class: "reader" },
  h(
    "header",
    { class: "bar" },
    h(
      "a",
      {
        class: "button",
        href: "app.html#library",
        "aria-label": "Back to library",
        title: "Back to library",
      },
      icon("back"),
    ),
    name,
    pageBox,
    pageCount,
    h(
      "button",
      {
        class: "quiet square",
        "aria-label": "Zoom out",
        title: "Zoom out",
        onclick: () => viewer?.decreaseScale(),
      },
      icon("minus"),
    ),
    h(
      "button",
      {
        class: "quiet square",
        "aria-label": "Zoom in",
        title: "Zoom in",
        onclick: () => viewer?.increaseScale(),
      },
      icon("plus"),
    ),
    h("div", { class: "searchbox" }, icon("search", 16), findBox),
    h(
      "button",
      {
        class: "quiet square",
        "aria-label": "Night mode",
        title: "Night mode",
        onclick: () => {
          const on = root.classList.toggle("night");
          localStorage.night = on ? "1" : "";
        },
      },
      icon("night"),
    ),
    h(
      "button",
      {
        class: "quiet square",
        "aria-label": "Side panel",
        title: "Side panel",
        onclick: () => {
          root.classList.toggle("wide");
          if (viewer) viewer.currentScaleValue = "page-width";
        },
      },
      icon("panel"),
    ),
    h(
      "button",
      {
        class: "quiet square",
        "aria-label": "Settings",
        title: "Vault and settings",
        onclick: () => quickSettings(),
      },
      icon("settings"),
    ),
  ),
  stage,
  h("aside", { class: "panel" }, tabs, body),
);
if (localStorage.night) root.classList.add("night");
document.body.append(root);
const container = h("div", { id: "viewerContainer", tabindex: "0" }, h("div", { class: "pdfViewer" }));
const setTitle = () => {
  name.textContent = name.title = paper.title;
  document.title = `${paper.title} · Paper Scout`;
};
setTitle();

function show(next = tab) {
  tab = next;
  fill(
    tabs,
    ...Object.entries({
      paper: "Paper",
      marks: `Highlights${marks.length ? ` ${marks.length}` : ""}`,
      ask: "Ask",
    }).map(([k, l]) =>
      h("button", { role: "tab", "aria-selected": String(k === tab), onclick: () => show(k) }, l),
    ),
  );
  ({ paper: paperTab, marks: marksTab, ask: askTab })[tab]();
}

// ---- Paper tab ----
async function paperTab() {
  const others = (await db.all("papers")).filter(inLibrary),
    near = similar(paper, others, 4);
  if (tab !== "paper") return;
  const goPassage = (c) => jump(c.page, c.quote);
  const brief = h(
    "div",
    { class: "stack" },
    paper.briefParts && [
      h("h2", {}, paper.briefBy === "claude" ? "Brief by Claude" : "Key sentences"),
      renderAnswer(paper.briefParts, goPassage),
    ],
  );
  const link = paperLink(paper);
  fill(
    body,
    h(
      "div",
      { class: "stack" },
      h("h2", {}, paper.title),
      h(
        "p",
        { class: "muted small" },
        [paper.journal, dateLabel(paper.date), shortAuthors(paper)].filter(Boolean).join(" · "),
      ),
      h(
        "div",
        { class: "row" },
        h(
          "select",
          {
            "aria-label": "Reading status",
            style: "width:auto",
            onchange: async (e) => {
              paper = await setStatus(id, e.target.value);
            },
          },
          [
            !inLibrary(paper) && ["", "Not saved"],
            ["saved", "To read"],
            ["reading", "Reading"],
            ["done", "Read"],
          ]
            .filter(Boolean)
            .map(([v, l]) =>
              h("option", { value: v, selected: v === paper.status || (!v && !inLibrary(paper)) }, l),
            ),
        ),
        h("button", { class: "primary", onclick: busy("Sending…", sendNote) }, "Send to Obsidian"),
      ),
      h(
        "div",
        { class: "row" },
        h("a", { href: `app.html#map/${encodeURIComponent(id)}` }, "Show on map"),
        link && h("a", { href: link, target: "_blank", rel: "noopener" }, "Publisher page"),
        h(
          "button",
          {
            class: "quiet",
            onclick: busy(null, async () => {
              await navigator.clipboard.writeText(bibtex(paper));
              toast("BibTeX copied");
            }),
          },
          "Copy BibTeX",
        ),
      ),
      chunks.length > 0 &&
        h(
          "div",
          { class: "row" },
          h(
            "button",
            {
              onclick: busy(null, async () => {
                const parts = keySentences(paper, chunks);
                if (!parts.length) return toast("No clear key sentences found in this paper");
                paper = await patch(id, { briefParts: parts, brief: answerText(parts), briefBy: "text" });
                show();
              }),
            },
            "Pick key sentences",
          ),
          settings.claudeKey &&
            h(
              "button",
              {
                onclick: busy("Writing brief…", async () => {
                  try {
                    const { parts } = await ask({
                      key: settings.claudeKey,
                      model: settings.claudeModel,
                      passages: chunks,
                      question: BRIEF,
                      titleOf: () => paper.title,
                    });
                    paper = await patch(id, {
                      briefParts: parts,
                      brief: answerText(parts),
                      briefBy: "claude",
                    });
                    if (tab === "paper") show();
                  } catch (e) {
                    throw new Error(explain(e));
                  }
                }),
              },
              "Write a brief with Claude",
            ),
        ),
      brief,
      paper.abstract && [h("h2", {}, "Abstract"), h("p", {}, paper.abstract)],
      near.length > 0 && [
        h("h2", {}, "Similar in your library"),
        h(
          "div",
          { class: "linklist" },
          near.map((r) =>
            h(
              "button",
              {
                onclick: () => {
                  location.href = readerUrl(r.paper.id);
                },
              },
              r.paper.title,
            ),
          ),
        ),
      ],
    ),
  );
}

async function sendNote() {
  await sendToObsidian(id);
  paper = await db.get("papers", id);
}

// ---- Highlights ----
function marksTab() {
  const sorted = [...marks].sort((a, b) => a.page - b.page || a.createdAt - b.createdAt);
  fill(
    body,
    h(
      "div",
      { class: "stack" },
      sorted.length
        ? sorted.map((m) => {
            const note = h("textarea", {
              rows: 2,
              placeholder: "Add a note",
              "aria-label": "Note",
              onchange: async (e) => {
                m.note = e.target.value.trim();
                await db.put("highlights", m);
              },
            });
            note.value = m.note || "";
            return h(
              "div",
              { class: "note", id: `m-${m.key}`, style: `--c:var(--${m.color})` },
              h("blockquote", { onclick: () => jump(m.page, null, m) }, h("span", {}, m.text)),
              note,
              h(
                "div",
                { class: "row" },
                h(
                  "select",
                  {
                    "aria-label": "Highlight type",
                    style: "width:auto",
                    onchange: async (e) => {
                      m.color = e.target.value;
                      await db.put("highlights", m);
                      drawMarks(m.page);
                      show();
                    },
                  },
                  Object.entries(COLORS).map(([c, { label }]) =>
                    h("option", { value: c, selected: c === m.color }, label),
                  ),
                ),
                h("span", { class: "muted small grow" }, `p. ${m.page}`),
                h(
                  "button",
                  {
                    class: "quiet",
                    onclick: async () => {
                      await db.remove("highlights", m.key);
                      marks = marks.filter((x) => x !== m);
                      drawMarks(m.page);
                      show();
                      toast("Highlight removed", {
                        label: "Undo",
                        run: async () => {
                          await db.put("highlights", m);
                          marks.push(m);
                          drawMarks(m.page);
                          show();
                        },
                      });
                    },
                  },
                  "Remove",
                ),
              ),
            );
          })
        : h(
            "p",
            { class: "muted" },
            "Select text in the paper to highlight it. Each color has a meaning: key finding, method, question or limitation. Your Obsidian note is grouped the same way.",
          ),
    ),
  );
}

function drawMarks(n) {
  const view = viewer?.getPageView(n - 1);
  if (!view?.div || !view.viewport) return;
  view.div.querySelectorAll(".hl").forEach((e) => e.remove());
  for (const m of marks.filter((x) => x.page === n))
    for (const r of m.rects) {
      const [x1, y1] = view.viewport.convertToViewportPoint(r[0], r[1]),
        [x2, y2] = view.viewport.convertToViewportPoint(r[2], r[3]);
      view.div.append(
        h("div", {
          class: `hl ${m.color}`,
          style: `left:${Math.min(x1, x2)}px;top:${Math.min(y1, y2)}px;width:${Math.abs(x2 - x1)}px;height:${Math.abs(y2 - y1)}px`,
        }),
      );
    }
}

// Splits the selection by page and stores positions in PDF units, so highlights hold at any zoom.
function readSelection() {
  const sel = getSelection();
  if (!sel.rangeCount || sel.isCollapsed || !container.contains(sel.anchorNode)) return null;
  const range = sel.getRangeAt(0),
    out = [];
  for (const layer of container.querySelectorAll(".textLayer")) {
    if (!range.intersectsNode(layer)) continue;
    const pageDiv = layer.closest(".page"),
      n = +pageDiv.dataset.pageNumber,
      view = viewer.getPageView(n - 1),
      box = pageDiv.getBoundingClientRect();
    const walk = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT),
      rects = [];
    let text = "";
    for (let node = walk.nextNode(); node; node = walk.nextNode()) {
      if (!range.intersectsNode(node)) continue;
      if (node.nodeName === "BR") {
        text += "\n";
        continue;
      }
      if (node.nodeType !== 3) continue;
      const part = document.createRange();
      part.selectNodeContents(node);
      if (node === range.startContainer) part.setStart(node, range.startOffset);
      if (node === range.endContainer) part.setEnd(node, range.endOffset);
      if (part.collapsed) continue;
      text += part.toString();
      for (const r of part.getClientRects())
        if (r.width > 1 && r.height > 1)
          rects.push({
            l: r.left - box.left - pageDiv.clientLeft,
            t: r.top - box.top - pageDiv.clientTop,
            r: r.right - box.left - pageDiv.clientLeft,
            b: r.bottom - box.top - pageDiv.clientTop,
          });
    }
    text = plainLetters(text)
      .replace(/(\p{L})-\s*\n\s*(\p{Ll})/gu, "$1$2")
      .replace(/\s+/g, " ")
      .trim();
    if (!text) continue;
    const lines = [];
    for (const r of rects) {
      const last = lines.at(-1);
      if (
        last &&
        Math.abs(last.t - r.t) < 4 &&
        Math.abs(last.b - r.b) < 5 &&
        r.l - last.r < 14 &&
        r.l >= last.l - 1
      ) {
        last.r = Math.max(last.r, r.r);
        last.b = Math.max(last.b, r.b);
        last.t = Math.min(last.t, r.t);
      } else lines.push({ ...r });
    }
    out.push({
      page: n,
      text,
      rects: lines.map((r) => [
        ...view.viewport.convertToPdfPoint(r.l, r.t),
        ...view.viewport.convertToPdfPoint(r.r, r.b),
      ]),
    });
  }
  return out.length
    ? { parts: out, text: out.map((p) => p.text).join(" "), box: range.getBoundingClientRect() }
    : null;
}

const selbar = h(
  "div",
  {
    class: "selbar",
    role: "toolbar",
    "aria-label": "Highlight selection",
    hidden: true,
    onmousedown: (e) => e.preventDefault(),
  },
  Object.entries(COLORS).map(([c, { label }]) =>
    h("button", {
      class: "swatch",
      style: `--c:var(--${c})`,
      title: label,
      "aria-label": `Highlight as ${label.toLowerCase()}`,
      onclick: () => mark(c),
    }),
  ),
  h("button", { onclick: () => mark("yellow", true) }, "Note"),
  h(
    "button",
    {
      onclick: () => {
        const t = selection.text;
        hideBar();
        show("ask");
        question.value = settings.claudeKey ? `Explain this passage: “${t.slice(0, 600)}”` : t.slice(0, 300);
        question.focus();
      },
    },
    "Ask",
  ),
  h(
    "button",
    {
      onclick: busy(null, async () => {
        await navigator.clipboard.writeText(selection.text);
        hideBar();
        toast("Copied");
      }),
    },
    "Copy",
  ),
);
document.body.append(selbar);
const hideBar = () => {
  selbar.hidden = true;
};

async function mark(color, withNote) {
  const made = selection.parts.map((p, i) => ({
    key: crypto.randomUUID(),
    paperId: id,
    page: p.page,
    text: p.text,
    rects: p.rects,
    color,
    note: "",
    createdAt: Date.now() + i,
  }));
  hideBar();
  getSelection().removeAllRanges();
  for (const m of made) await db.put("highlights", m);
  marks.push(...made);
  made.forEach((m) => drawMarks(m.page));
  if (!inLibrary(paper) || paper.status === "saved") paper = await setStatus(id, "reading");
  show(withNote ? "marks" : tab);
  if (withNote) document.querySelector(`#m-${made[0].key} textarea`)?.focus();
}

const checkSelection = () => {
  selection = readSelection();
  if (!selection) return hideBar();
  selbar.hidden = false;
  const b = selection.box,
    w = selbar.offsetWidth,
    ht = selbar.offsetHeight,
    above = b.top - ht - 8;
  selbar.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, b.left + b.width / 2 - w / 2))}px`;
  selbar.style.top = `${above > 60 ? above : Math.min(innerHeight - ht - 8, b.bottom + 8)}px`;
};
container.addEventListener("mouseup", (e) =>
  setTimeout(() => {
    checkSelection();
    if (selection) return;
    // A plain click on a highlight opens it in the side panel.
    const div = e.target.closest?.(".page"),
      view = div && viewer?.getPageView(+div.dataset.pageNumber - 1);
    if (!view?.viewport) return;
    const box = div.getBoundingClientRect(),
      [x, y] = view.viewport.convertToPdfPoint(
        e.clientX - box.left - div.clientLeft,
        e.clientY - box.top - div.clientTop,
      );
    const m = marks.find(
      (k) =>
        k.page === +div.dataset.pageNumber &&
        k.rects.some(
          ([a, b, c, d]) =>
            x >= Math.min(a, c) && x <= Math.max(a, c) && y >= Math.min(b, d) && y <= Math.max(b, d),
        ),
    );
    if (m) {
      root.classList.remove("wide");
      show("marks");
      document.getElementById(`m-${m.key}`)?.scrollIntoView({ block: "center" });
    }
  }),
);
container.addEventListener("keyup", (e) => {
  if (e.shiftKey || e.key === "Shift") checkSelection();
});
container.addEventListener("scroll", hideBar, { passive: true });

const whenSelected = (fn) => () => {
  if (!selection || selbar.hidden) return false;
  fn();
};
onKeys({
  ...Object.fromEntries(Object.keys(COLORS).map((c, i) => [String(i + 1), whenSelected(() => mark(c))])),
  n: whenSelected(() => mark("yellow", true)),
  "/": () => findBox.focus(),
  "+": () => viewer?.increaseScale(),
  "=": () => viewer?.increaseScale(),
  "-": () => viewer?.decreaseScale(),
});

// ---- Ask tab ----
const question = h("textarea", {
  rows: 3,
  placeholder: "Ask about this paper",
  "aria-label": "Question",
  onkeydown: (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      askButton.click();
    }
  },
});
const live = h("div", { class: "stack" });
const askButton = h(
  "button",
  {
    class: "primary",
    onclick: busy("Searching…", async () => {
      const q = question.value.trim();
      if (!q) return question.focus();
      if (!chunks.length)
        return fill(live, h("p", { class: "muted" }, "Open the PDF first, so there is text to search."));
      let hits = bm25(chunks, q, { limit: 10 }).map((r) => r.doc);
      if (!settings.claudeKey)
        return fill(
          live,
          ...(hits.length
            ? hits
                .slice(0, 6)
                .map((c) =>
                  h(
                    "button",
                    { class: "passage", onclick: () => jump(c.page, c.text) },
                    h("b", {}, `Page ${c.page}`),
                    h("span", {}, `${c.text.slice(0, 280)}${c.text.length > 280 ? "…" : ""}`),
                  ),
                )
            : [h("p", {}, "No passage uses those words. Try other terms.")]),
        );
      // The opening gives context, and stands in when a question shares no words with the paper.
      hits = [...new Set([...chunks.slice(0, 2), ...hits])].sort((a, b) => a.n - b.n);
      const text = h("p", { "aria-live": "polite" }, "Reading the passages…");
      fill(live, text);
      try {
        const { parts, cutOff } = await ask({
          key: settings.claudeKey,
          model: settings.claudeModel,
          passages: hits,
          question: q,
          titleOf: () => paper.title,
          onText: (t) => {
            text.textContent = t;
          },
        });
        const a = {
          key: crypto.randomUUID(),
          paperId: id,
          question: q,
          parts,
          text: answerText(parts) + (cutOff ? " [cut off]" : ""),
          createdAt: Date.now(),
        };
        await db.put("answers", a);
        answers.push(a);
        question.value = "";
        fill(live);
        show();
      } catch (e) {
        text.textContent = explain(e);
        text.className = "warn";
      }
    }),
  },
  "Ask",
);

function askTab() {
  fill(
    body,
    h(
      "div",
      { class: "stack" },
      question,
      h("div", {}, askButton),
      !settings.claudeKey &&
        h(
          "p",
          { class: "muted small" },
          "Shows the closest passages. ",
          h("a", { href: "app.html#settings" }, "Add a Claude key"),
          " for written answers with page links.",
        ),
      live,
      [...answers]
        .sort((a, b) => b.createdAt - a.createdAt)
        .map((a) =>
          h(
            "div",
            { class: "card" },
            h("h3", {}, a.question),
            renderAnswer(a.parts, (c) => jump(c.page, c.quote)),
            h(
              "div",
              {},
              h(
                "button",
                {
                  class: "quiet",
                  onclick: async () => {
                    await db.remove("answers", a.key);
                    answers = answers.filter((x) => x !== a);
                    show();
                  },
                },
                "Remove",
              ),
            ),
          ),
        ),
    ),
  );
}

// ---- PDF ----
function find(query, back = false, again = false) {
  eventBus?.dispatch("find", {
    source: window,
    type: again ? "again" : "",
    query,
    caseSensitive: false,
    entireWord: false,
    highlightAll: true,
    findPrevious: back,
    matchDiacritics: false,
  });
}

function jump(page, quote, m) {
  if (!viewer) return;
  viewer.scrollPageIntoView({
    pageNumber: page,
    ...(m && { destArray: [null, { name: "XYZ" }, null, Math.max(m.rects[0][1], m.rects[0][3]) + 60, null] }),
  });
  const start = (quote || "").split(/\s+/).slice(0, 6).join(" ");
  if (start.length > 8) find(start);
}

const prompt = (title, text, ...actions) =>
  fill(
    stage,
    h(
      "div",
      { class: "drop" },
      h("div", {}, h("h2", {}, title), h("p", {}, text), h("div", { class: "row" }, actions)),
    ),
  );

const fileInput = h("input", {
  type: "file",
  accept: "application/pdf,.pdf",
  hidden: true,
  onchange: () => fileInput.files[0] && useFile(fileInput.files[0]),
});
document.body.append(fileInput);
const chooser = () => h("button", { onclick: () => fileInput.click() }, "Choose a PDF file");
const site = () =>
  paperLink(paper) &&
  h("button", { onclick: () => browser.tabs.create({ url: paperLink(paper) }) }, "Open publisher page");
async function useFile(file) {
  if (!(await isPdf(file))) return toast("That file isn't a PDF");
  await db.put("files", { id, blob: file });
  await openPdf(file);
}
addEventListener("dragover", (e) => e.preventDefault());
addEventListener("drop", (e) => {
  e.preventDefault();
  if (e.dataTransfer.files[0]) useFile(e.dataTransfer.files[0]);
});
async function load() {
  const saved = await db.get("files", id);
  if (saved) return openPdf(saved.blob);
  fill(stage, h("div", { class: "drop" }, h("p", {}, "Getting the paper…")));
  if (!paper.pdfUrl || !paper.abstract) {
    const full = await lookup(id, settings.openAlexKey).catch(() => null);
    if (full) {
      // A page or link only gives a rough title; the databases have the real one.
      paper = await upsert(full);
      if (["link", "page"].includes(paper.source) && full.title)
        paper = await patch(id, {
          title: full.title,
          authors: full.authors.length ? full.authors : paper.authors,
          source: full.source,
        });
      setTitle();
      show();
    }
  }
  if (!paper.pdfUrl)
    return prompt(
      "No free PDF found",
      "If you have access, open the publisher page and use the Paper Scout toolbar button on the PDF there. You can also drop a downloaded PDF anywhere on this page.",
      site(),
      chooser(),
    );
  if (!(await mayFetch(paper))) {
    return prompt(
      "Allow PDF downloads",
      `This PDF is on ${new URL(pdfAddress(paper)).hostname}. Firefox needs your permission before Paper Scout can download PDFs from journal sites. It asks once and covers all sites.`,
      h(
        "button",
        {
          class: "primary",
          onclick: async () => {
            if (await browser.permissions.request({ origins: ["<all_urls>"] })) load();
          },
        },
        "Allow",
      ),
      chooser(),
    );
  }
  try {
    await openPdf(await fetchPdf(paper));
  } catch (e) {
    console.warn(e);
    prompt(
      "The site didn't send the PDF",
      "It may need a login or a check that you're human. Open the publisher page, download the PDF, then drop it here.",
      site(),
      chooser(),
      h("button", { onclick: load }, "Try again"),
    );
  }
}

async function openPdf(blob) {
  const { EventBus, PDFViewer, PDFLinkService, PDFFindController } =
    await import("pdfjs-dist/web/pdf_viewer.mjs");
  let doc;
  try {
    doc = await openDocument(blob);
  } catch (e) {
    console.warn(e);
    return prompt(
      "This PDF can't be opened",
      e.name === "PasswordException"
        ? "It is protected by a password."
        : "The file seems to be damaged. Try downloading it again.",
      chooser(),
      site(),
    );
  }
  fill(stage, container);
  eventBus = new EventBus();
  linkService = new PDFLinkService({ eventBus, externalLinkTarget: 2 });
  const findController = new PDFFindController({ eventBus, linkService });
  viewer = new PDFViewer({
    container,
    viewer: container.firstElementChild,
    eventBus,
    linkService,
    findController,
    imageResourcesPath: url("pdfjs/images/"),
  });
  linkService.setViewer(viewer);
  eventBus.on("pagesinit", () => {
    viewer.currentScaleValue = "page-width";
    const page = +params.get("page") || paper.lastPage || 1;
    if (page > 1 || params.get("find"))
      setTimeout(() => jump(Math.min(page, doc.numPages), params.get("find")), 300);
  });
  eventBus.on("pagerendered", ({ pageNumber }) => drawMarks(pageNumber));
  let saveTimer;
  eventBus.on("pagechanging", ({ pageNumber }) => {
    pageBox.value = pageNumber;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => patch(id, { lastPage: pageNumber }), 800);
  });
  if (!paper.thumb)
    saveCover(id, doc)
      .then((p) => {
        paper = p;
      })
      .catch(console.warn);
  viewer.setDocument(doc);
  linkService.setDocument(doc);
  pageBox.value = 1;
  pageCount.textContent = `of ${doc.numPages}`;
  if (!chunks.length) await index(doc);
}

// Reads the text once and stores it as passages for search.
async function index(doc) {
  const pages = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const { items } = await (await doc.getPage(n)).getTextContent();
    pages.push(items.map((i) => (i.str ?? "") + (i.hasEOL ? "\n" : "")).join(""));
  }
  chunks = chunkPages(pages.map(plainLetters)).map((c, n) => ({ ...c, n, key: `${id}#${n}`, paperId: id }));
  await db.replaceForPaper("chunks", id, chunks);
  if (!chunks.length) toast("This PDF is a scan without text, so highlighting and search won't work in it");
  show();
}

patch(id, { readAt: new Date().toISOString() });
show();
load();
