// A paper's cover is its real first page. Until there is a PDF it gets a cloth cover in its journal's color.
import * as db from "./db.js";
import { patch } from "./store.js";
import { fetchPdf, mayFetch } from "./pdffile.js";
import { year } from "./paper.js";
import { h } from "./ui.js";

const CLOTHS = 8;
export const cloth = (journal = "") =>
  [...journal].reduce((n, c) => (n * 3 + c.codePointAt(0)) >>> 0, 6) % CLOTHS;

const urls = new Map();
export function cover(p, cls = "") {
  if (p.thumb) {
    if (!urls.has(p.id)) urls.set(p.id, URL.createObjectURL(p.thumb));
    return h(
      "div",
      { class: `cover sheet ${cls}` },
      h("img", { src: urls.get(p.id), alt: "", loading: "lazy" }),
    );
  }
  return h(
    "div",
    { class: `cover cloth c${cloth(p.journal)} ${cls}`, "aria-hidden": "true" },
    h("span", { class: "cj" }, p.journal || "Paper"),
    h("span", { class: "ct" }, p.title),
    h("span", { class: "cy" }, year(p)),
  );
}

export async function saveCover(id, doc) {
  const page = await doc.getPage(1),
    base = page.getViewport({ scale: 1 }),
    viewport = page.getViewport({ scale: 460 / base.width });
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  await page.render({ canvas, viewport }).promise;
  const thumb = await new Promise((ok) => canvas.toBlob(ok, "image/webp", 0.86));
  return patch(id, { thumb, pages: doc.numPages });
}

export async function openDocument(blob) {
  const pdfjs = await import("pdfjs-dist"),
    url = (p) => browser.runtime.getURL(`pdfjs/${p}`);
  pdfjs.GlobalWorkerOptions.workerSrc = url("pdf.worker.mjs");
  return pdfjs.getDocument({
    data: new Uint8Array(await blob.arrayBuffer()),
    cMapUrl: url("cmaps/"),
    cMapPacked: true,
    standardFontDataUrl: url("standard_fonts/"),
    wasmUrl: url("wasm/"),
    iccUrl: url("iccs/"),
    isEvalSupported: false,
  }).promise;
}

let leaving = false;
addEventListener("pagehide", () => {
  leaving = true;
});
addEventListener("pageshow", () => {
  leaving = false;
});

// Works through the library one paper at a time: draws missing covers, and downloads PDFs that are free to fetch.
export async function fillCovers(papers, onCover, alive) {
  for (const p of papers) {
    if (p.thumb) continue;
    try {
      let blob = (await db.get("files", p.id))?.blob;
      if (!blob) {
        if (!p.pdfUrl || p.pdfTried > Date.now() - 864e5 || !(await mayFetch(p))) continue;
        try {
          blob = await fetchPdf(p);
        } catch (e) {
          // Wait a day before asking again, unless it only failed because the reader left this page.
          if (!leaving) await patch(p.id, { pdfTried: Date.now() });
          throw e;
        }
        if (alive()) await new Promise((r) => setTimeout(r, 3000)); // arXiv asks for a pause between downloads
      }
      if (!alive()) return;
      const doc = await openDocument(blob);
      const next = await saveCover(p.id, doc);
      doc.loadingTask?.destroy?.();
      if (alive()) onCover(next);
    } catch (e) {
      console.warn("No cover for", p.id, e);
    }
    if (!alive()) return;
  }
}

// How far you got, and where your highlights are, drawn along the paper's length.
export function edge(p, marks = []) {
  const n = p.pages || 0;
  if (!n) return null;
  const at = p.status === "done" ? n : Math.min(n, p.lastPage || 0),
    pct = (x) => `${Math.min(99, Math.max(0, (x / n) * 100))}%`;
  const y = (m) => {
    const v = m.rects?.[0];
    return v ? 1 - Math.min(1, Math.max(0, v[1] / 792)) : 0.5;
  };
  const label = [
    p.status === "done" ? "Read" : at > 1 ? `Page ${at} of ${n}` : `${n} pages`,
    marks.length && `${marks.length} ${marks.length === 1 ? "highlight" : "highlights"}`,
  ]
    .filter(Boolean)
    .join(", ");
  return h(
    "div",
    { class: "edge", role: "img", "aria-label": label, title: label },
    h("i", { class: "done", style: `width:${at > 1 || p.status === "done" ? (at / n) * 100 : 0}%` }),
    marks.map((m) =>
      h("i", { class: "tick", style: `left:${pct(m.page - 1 + y(m))};background:var(--${m.color})` }),
    ),
  );
}
