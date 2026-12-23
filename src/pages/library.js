import * as db from "../lib/db.js";
import { setStatus, inLibrary } from "../lib/store.js";
import { bm25 } from "../lib/rank.js";
import { shortAuthors, bibtex, year } from "../lib/paper.js";
import { icon } from "../lib/icons.js";
import { cover, edge, fillCovers } from "../lib/cover.js";
import { h, toast, busy, fill, openMenu, readerUrl } from "../lib/ui.js";
import { sendToObsidian } from "../lib/send.js";
import { drawNav } from "../shell.js";

const STATUS = { saved: "To read", reading: "Reading", done: "Read" };

export async function libraryPage(onLeave) {
  const papers = (await db.all("papers")).filter(inLibrary),
    marks = Map.groupBy(await db.all("highlights"), (m) => m.paperId),
    of = (p) => marks.get(p.id) || [];
  let status = "",
    rows = localStorage.libraryView === "rows",
    alive = true;
  onLeave(() => {
    alive = false;
  });
  const recent = (p) => p.readAt || p.statusAt || p.addedAt;
  const find = h("input", {
      type: "search",
      placeholder: "Search titles, authors, highlights and notes",
      "aria-label": "Search library",
    }),
    tabs = h("div", { class: "seg", role: "group", "aria-label": "Reading status" }),
    shelf = h("div"),
    now = h("div");

  const move = async (p, to) => {
    Object.assign(p, await setStatus(p.id, to));
    draw();
    toast(`Moved to “${STATUS[to]}”`);
  };
  const more = (p) =>
    h(
      "button",
      {
        class: "quiet square",
        "aria-label": `Actions for ${p.title}`,
        "aria-haspopup": "menu",
        "aria-expanded": "false",
        onclick: (e) =>
          openMenu(e.currentTarget, [
            ...Object.entries(STATUS).map(([v, label]) => ({
              label,
              checked: p.status === v,
              run: () => move(p, v),
            })),
            "-",
            { label: "Send to Obsidian", run: () => sendToObsidian(p.id) },
            {
              label: "Show on map",
              run: () => {
                location.hash = `map/${encodeURIComponent(p.id)}`;
              },
            },
            {
              label: "Copy BibTeX",
              run: async () => {
                await navigator.clipboard.writeText(bibtex(p));
                toast("BibTeX copied");
              },
            },
            "-",
            {
              label: "Delete",
              confirm: "Delete with its highlights?",
              run: async () => {
                await db.deletePaper(p.id);
                papers.splice(papers.indexOf(p), 1);
                draw();
                drawNav("library");
                toast("Deleted");
              },
            },
          ]),
      },
      icon("more"),
    );
  const book = (p) => {
    const line = [p.journal, year(p)].filter(Boolean).join(", ");
    return rows
      ? h(
          "article",
          { class: "paper-item book" },
          h(
            "a",
            { href: readerUrl(p.id) },
            cover(p, "mini"),
            h(
              "span",
              {},
              h("span", { class: "name" }, p.title),
              h("span", { class: "small muted" }, shortAuthors(p)),
            ),
          ),
          h("span", { class: "meta" }, line),
          edge(p, of(p)) || h("span", { class: "edge", style: "visibility:hidden" }),
          more(p),
        )
      : h(
          "article",
          { class: "paper-item book" },
          h("a", { href: readerUrl(p.id) }, cover(p), edge(p, of(p)), h("span", { class: "name" }, p.title)),
          h("div", { class: "foot" }, h("span", { title: line }, line), more(p)),
        );
  };
  function draw() {
    const open = papers
        .filter((p) => p.status === "reading")
        .sort((a, b) => recent(b).localeCompare(recent(a)))[0],
      browsing = !status && !find.value.trim();
    fill(
      now,
      open &&
        browsing &&
        h(
          "section",
          { class: "now", "aria-label": "Continue reading" },
          h("a", { href: readerUrl(open.id), tabindex: "-1", "aria-hidden": "true" }, cover(open)),
          h(
            "div",
            { class: "stack" },
            h("p", { class: "small muted" }, "Continue reading"),
            h("a", { class: "title", href: readerUrl(open.id) }, open.title),
            h("p", { class: "small muted" }, [shortAuthors(open), open.journal].filter(Boolean).join(" · ")),
            edge(open, of(open)),
            h(
              "div",
              { class: "row" },
              h(
                "button",
                {
                  class: "primary",
                  onclick: () => {
                    location.href = readerUrl(open.id);
                  },
                },
                icon("read", 17),
                open.lastPage > 1 ? `Go to page ${open.lastPage}` : "Open",
              ),
            ),
          ),
        ),
    );
    fill(
      tabs,
      Object.entries({ "": "All", ...STATUS }).map(([v, l]) =>
        h(
          "button",
          {
            "aria-pressed": String(v === status),
            onclick: () => {
              status = v;
              draw();
            },
          },
          l,
          h("small", {}, papers.filter((p) => !v || p.status === v).length),
        ),
      ),
    );
    let shown = papers
      .filter((p) => !status || p.status === status)
      .sort((a, b) => recent(b).localeCompare(recent(a)));
    if (find.value.trim())
      shown = bm25(shown, find.value, {
        limit: 200,
        text: (p) =>
          [
            p.title,
            p.abstract,
            ...(p.authors || []),
            p.journal,
            ...of(p).map((m) => `${m.text} ${m.note || ""}`),
          ].join(" "),
      }).map((r) => r.doc);
    shelf.className = rows ? "rows" : "shelf";
    fill(shelf, shown.map(book));
    if (!shown.length) {
      shelf.className = "";
      fill(
        shelf,
        h(
          "div",
          { class: "empty" },
          h(
            "p",
            {},
            find.value.trim()
              ? "No paper matches that search."
              : status
                ? `Nothing under “${STATUS[status]}” yet.`
                : "Papers you save from the feed, and any paper you open with the toolbar button, will stand here.",
          ),
          !papers.length &&
            h(
              "button",
              {
                class: "primary",
                onclick: () => {
                  location.hash = "feed";
                },
              },
              "Go to the feed",
            ),
        ),
      );
    }
  }
  find.oninput = draw;
  const views = h("div", { class: "seg", role: "group", "aria-label": "View" }),
    drawViews = () =>
      fill(
        views,
        [
          [false, "grid", "Covers"],
          [true, "list", "List"],
        ].map(([v, i, l]) =>
          h(
            "button",
            {
              class: "square",
              "aria-label": l,
              title: l,
              "aria-pressed": String(rows === v),
              onclick: () => {
                rows = v;
                localStorage.libraryView = v ? "rows" : "";
                drawViews();
                draw();
              },
            },
            icon(i),
          ),
        ),
      );
  drawViews();
  draw();
  fillCovers(
    papers,
    (p) => {
      const old = papers.find((x) => x.id === p.id);
      if (old) {
        Object.assign(old, { thumb: p.thumb, pages: p.pages });
        if (!document.querySelector(".menu")) draw();
      }
    },
    () => alive,
  );
  return h(
    "div",
    { class: "view wide" },
    h(
      "div",
      { class: "head" },
      h("h1", {}, "Library"),
      papers.length > 0 &&
        h(
          "button",
          {
            class: "quiet",
            onclick: busy(null, async () => {
              await navigator.clipboard.writeText(papers.map(bibtex).join("\n\n"));
              toast(`BibTeX for ${papers.length} ${papers.length === 1 ? "paper" : "papers"} copied`);
            }),
          },
          "Copy all as BibTeX",
        ),
    ),
    now,
    papers.length > 0 &&
      h("div", { class: "tools" }, h("div", { class: "searchbox" }, icon("search"), find), tabs, views),
    shelf,
  );
}
