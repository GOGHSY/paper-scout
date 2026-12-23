import * as db from "../lib/db.js";
import { getSettings } from "../lib/settings.js";
import { inLibrary } from "../lib/store.js";
import { bm25 } from "../lib/rank.js";
import { ask, explain } from "../lib/claude.js";
import { icon } from "../lib/icons.js";
import { h, busy, fill, readerUrl, renderAnswer } from "../lib/ui.js";

export async function askPage() {
  const [settings, papers, chunks, marks] = await Promise.all([
    getSettings(),
    db.all("papers"),
    db.all("chunks"),
    db.all("highlights"),
  ]);
  const byId = new Map(papers.map((p) => [p.id, p]));
  const read = new Set(chunks.map((c) => c.paperId));
  // Papers never opened still take part through their abstracts.
  const pool = [
    ...chunks.filter((c) => byId.has(c.paperId)),
    ...papers
      .filter((p) => inLibrary(p) && !read.has(p.id) && p.abstract)
      .map((p) => ({ key: `abs:${p.id}`, paperId: p.id, page: 1, text: p.abstract })),
    ...marks
      .filter((m) => m.note && byId.has(m.paperId))
      .map((m) => ({
        key: `note:${m.key}`,
        paperId: m.paperId,
        page: m.page,
        text: `${m.text}\nReader's note: ${m.note}`,
      })),
  ];
  const q = h("textarea", { rows: 2, placeholder: "What do my papers say about…", "aria-label": "Question" }),
    out = h("div", { class: "stack" });
  const label = (c) =>
    `${(byId.get(c.paperId).authors?.[0] || byId.get(c.paperId).title).split(" ").at(-1)}, p. ${c.page}`;
  const open = (c) =>
    browser.tabs.create({
      url: browser.runtime.getURL(readerUrl(c.paperId, { page: c.page, find: c.quote || c.text || "" })),
    });
  const run = busy(null, async () => {
    if (!q.value.trim()) return q.focus();
    const hits = bm25(pool, q.value, { limit: 14 }).map((r) => r.doc);
    const sources = h(
      "div",
      {},
      h("h2", { style: "margin-bottom:12px" }, "Closest passages"),
      hits.map((c) =>
        h(
          "button",
          { class: "passage", onclick: () => open(c) },
          h("b", {}, `${byId.get(c.paperId).title.slice(0, 90)} · p. ${c.page}`),
          h("span", {}, `${c.text.slice(0, 320)}${c.text.length > 320 ? "…" : ""}`),
        ),
      ),
    );
    if (!hits.length)
      return fill(out, h("p", {}, "Nothing in your library uses those words. Try other terms."));
    if (!settings.claudeKey) return fill(out, sources);
    const live = h("p", { "aria-live": "polite" }, "Reading the passages…");
    fill(out, h("div", { class: "card" }, live), sources);
    try {
      const { parts, cutOff } = await ask({
        key: settings.claudeKey,
        model: settings.claudeModel,
        passages: hits,
        question: q.value.trim(),
        titleOf: (id) => byId.get(id).title,
        onText: (t) => {
          live.textContent = t;
        },
      });
      fill(
        out,
        h(
          "div",
          { class: "card" },
          renderAnswer(parts, open, label),
          cutOff && h("p", { class: "warn small" }, "The answer hit the length limit and is cut off."),
        ),
        sources,
      );
    } catch (e) {
      live.textContent = explain(e);
      live.className = "warn";
    }
  });
  const go = h("button", { class: "primary square", "aria-label": "Ask", onclick: run }, icon("send"));
  q.onkeydown = (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      go.click();
    }
  };
  return h(
    "div",
    { class: "view" },
    h("h1", {}, "Ask your library"),
    h(
      "p",
      { class: "muted", style: "margin-top:-14px" },
      `Searches ${read.size} opened ${read.size === 1 ? "paper" : "papers"} in full, plus saved abstracts and your notes. `,
      settings.claudeKey
        ? "The closest passages go to Claude, which answers with page links."
        : [
            "Finds the closest passages on this computer, without AI. ",
            h("a", { href: "#settings" }, "Add a Claude key"),
            " if you also want written answers.",
          ],
    ),
    h("div", { class: "askbox" }, q, go),
    out,
  );
}
