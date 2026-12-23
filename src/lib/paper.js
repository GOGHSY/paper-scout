import { fold } from "./text.js";

export const cleanDoi = (s) => {
  const m = /10\.\d{4,9}\/[^\s"<>?#]+/i.exec(s || "");
  return m ? m[0].replace(/[.,;)]+$/, "").toLowerCase() : "";
};

export const arxivId = (s) => {
  const m =
    /(?:arxiv\.org\/(?:abs|pdf|html)\/|arxiv[.:])((?:\d{4}\.\d{4,5})|(?:[a-z-]+(?:\.[a-z]{2})?\/\d{7}))/i.exec(
      s || "",
    );
  return m ? m[1].toLowerCase() : "";
};

// One id per paper whichever source found it. arXiv DOIs and links collapse to the arXiv number.
export function paperId({ doi, url, pdfUrl, title }) {
  const ax = arxivId(doi) || arxivId(url) || arxivId(pdfUrl);
  if (ax) return `arxiv:${ax}`;
  const d = cleanDoi(doi) || "";
  if (d) return `doi:${d}`;
  if (url || pdfUrl) return `url:${(url || pdfUrl).split("#")[0]}`;
  return `title:${fold(title).replace(/\W+/g, "-").slice(0, 120)}`;
}

export const paperLink = (p) => (p.doi ? `https://doi.org/${p.doi}` : p.url || p.pdfUrl || "");
export const year = (p) => (p.date || "").slice(0, 4);
export const shortAuthors = (p) => {
  const a = p.authors || [];
  return a.length > 3 ? `${a.slice(0, 2).join(", ")} … ${a.at(-1)}` : a.join(", ");
};

// Merge a fresh copy into what we have: fill gaps, never touch what the user did (status, highlights, dates).
export function merge(old, fresh) {
  if (!old) return fresh;
  const out = { ...old };
  for (const [k, v] of Object.entries(fresh)) {
    if (k === "status" || k === "addedAt" || k === "id") continue;
    const empty = out[k] == null || out[k] === "" || (Array.isArray(out[k]) && !out[k].length);
    if (empty && v) out[k] = v;
  }
  if ((fresh.abstract || "").length > (out.abstract || "").length) out.abstract = fresh.abstract;
  return out;
}

const texSafe = (s) => (s || "").replace(/([&%$#_])/g, "\\$1").replace(/[{}\\](?![&%$#_])/g, "");

export function citeKey(p) {
  const last = fold((p.authors?.[0] || "anon").split(" ").at(-1)).replace(/\W/g, "");
  const first = fold(p.title).match(/[a-z0-9]{4,}/)?.[0] || "paper";
  return `${last}${year(p)}${first}`;
}

export function bibtex(p) {
  const ax = p.id.startsWith("arxiv:") ? p.id.slice(6) : "";
  const fields = {
    title: `{${texSafe(p.title)}}`,
    author: (p.authors || []).map(texSafe).join(" and "),
    year: year(p),
    journal: texSafe(p.journal),
    doi: p.doi,
    eprint: ax,
    archivePrefix: ax && "arXiv",
    url: paperLink(p),
  };
  const body = Object.entries(fields)
    .filter(([, v]) => v)
    .map(([k, v]) => `  ${k} = {${v}}`)
    .join(",\n");
  return `@${ax && !/^(?!arxiv)/i.test(p.journal || "") ? "misc" : "article"}{${citeKey(p)},\n${body}\n}`;
}
