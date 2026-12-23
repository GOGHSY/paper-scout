import { feed, upsert } from "./lib/store.js";
import { paperId, cleanDoi } from "./lib/paper.js";
import "./lib/theme.js";
import { icon } from "./lib/icons.js";
import { cover } from "./lib/cover.js";
import { h, toast, busy, readerUrl, dateLabel } from "./lib/ui.js";

const go = (path) => {
  browser.tabs.create({ url: browser.runtime.getURL(path) });
  window.close();
};

// Runs inside the open web page. Journals describe each article in <meta name="citation_…"> tags.
function readPage() {
  const all = (n) =>
    [...document.querySelectorAll(`meta[name="${n}" i], meta[property="${n}" i]`)]
      .map((m) => m.content?.trim())
      .filter(Boolean);
  const one = (...names) => names.map((n) => all(n)[0]).find(Boolean) || "";
  return {
    pdf: document.contentType === "application/pdf",
    doi: one("citation_doi", "dc.identifier", "prism.doi"),
    title: one("citation_title", "dc.title", "og:title") || document.title,
    authors: all("citation_author"),
    journal: one("citation_journal_title", "prism.publicationName", "og:site_name"),
    date: one("citation_online_date", "citation_publication_date", "citation_date"),
    abstract: one("citation_abstract", "dc.description"),
    pdfUrl: one("citation_pdf_url"),
  };
}

async function openCurrent() {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  if (!/^https?:/.test(tab.url || "")) return toast("Open a paper's web page or PDF first");
  let info;
  // Firefox blocks scripts in its PDF viewer, so a refusal here means the tab is most likely a PDF.
  try {
    info = (await browser.scripting.executeScript({ target: { tabId: tab.id }, func: readPage }))[0].result;
  } catch {
    info = { pdf: true };
  }
  const abs = (u) => {
    try {
      return u ? new URL(u, tab.url).href : "";
    } catch {
      return "";
    }
  };
  const isPdf = info?.pdf || /\.pdf($|\?)/i.test(tab.url);
  const date = /^(\d{4})[/-](\d{1,2})[/-](\d{1,2})/.exec(info?.date || "");
  const paper = {
    title: isPdf ? tab.title || tab.url : info.title,
    authors: (info?.authors || []).map((a) =>
      a.includes(",")
        ? a
            .split(",")
            .map((x) => x.trim())
            .reverse()
            .join(" ")
        : a,
    ),
    journal: info?.journal || "",
    date: date
      ? `${date[1]}-${date[2].padStart(2, "0")}-${date[3].padStart(2, "0")}`
      : (info?.date || "").slice(0, 4),
    abstract: info?.abstract || "",
    doi: cleanDoi(info?.doi) || cleanDoi(decodeURIComponent(tab.url)),
    url: tab.url,
    pdfUrl: isPdf ? tab.url : abs(info.pdfUrl),
    source: "page",
  };
  paper.doi = paper.doi.replace(/(\.pdf|\/pdf|\/full|\/abstract)$/, "");
  paper.id = paperId(paper);
  await upsert(paper, "saved");
  go(readerUrl(paper.id));
}

const rows = (await feed()).slice(0, 5);
document.body.append(
  h(
    "div",
    { class: "popup" },
    h(
      "button",
      { class: "primary", onclick: busy("Opening…", openCurrent) },
      icon("read"),
      "Read this page's paper",
    ),
    h(
      "div",
      {},
      rows.length
        ? rows.map(({ paper: p }) =>
            h(
              "a",
              {
                class: "item",
                href: "#",
                onclick: (e) => {
                  e.preventDefault();
                  go(readerUrl(p.id));
                },
              },
              cover(p, "mini"),
              h(
                "span",
                {},
                h("b", {}, p.title),
                h("span", { class: "muted small" }, `${p.journal} · ${dateLabel(p.date)}`),
              ),
            ),
          )
        : h("p", { class: "muted" }, "No new papers in your feed."),
    ),
    h(
      "nav",
      { "aria-label": "Open Paper Scout" },
      ["feed", "library", "map", "ask", "settings"].map((t) =>
        h(
          "button",
          { class: "quiet", onclick: () => go(`app.html#${t}`) },
          icon(t),
          t[0].toUpperCase() + t.slice(1),
        ),
      ),
    ),
  ),
);
