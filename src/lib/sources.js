import { cleanDoi, arxivId, paperId, merge } from "./paper.js";
import { stripMarkup, words, tokens, fold } from "./text.js";
import { matchTopic, similar } from "./rank.js";

const OPENALEX = "https://api.openalex.org",
  CROSSREF = "https://api.crossref.org",
  ARXIV = "https://export.arxiv.org/api/query";
const day = (d) => new Date(d).toISOString().slice(0, 10);

export const DAILY_LIMIT =
  "OpenAlex's free daily allowance is used up. Try again tomorrow, or add a free key in Settings";

async function request(url, as = "json", retry = true) {
  const res = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (res.status === 429 && retry) {
    // Usually a short burst limit. Wait as told, unless the wait is long enough to mean a daily limit.
    const wait = +(res.headers.get("retry-after") || 2);
    if (wait <= 10) {
      await new Promise((r) => setTimeout(r, wait * 1000 + 500));
      return request(url, as, false);
    }
  }
  if (!res.ok) {
    const host = new URL(url).hostname;
    if (res.status === 429 && url.toString().startsWith(OPENALEX) && +res.headers.get("retry-after") > 600)
      throw new Error(DAILY_LIMIT);
    throw new Error(
      res.status === 429
        ? `${host} is limiting requests, try again later`
        : `${host} answered with error ${res.status}`,
    );
  }
  return res[as]();
}

const openAlexUrl = (path, params, key) => {
  const u = new URL(OPENALEX + path);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  if (key) u.searchParams.set("api_key", key);
  return u;
};

export function invertAbstract(index) {
  if (!index) return "";
  const out = [];
  for (const [w, at] of Object.entries(index)) for (const i of at) out[i] = w;
  return stripMarkup(out.filter((w) => w !== undefined).join(" ")).replace(/^abstract[:.\s]+/i, "");
}

const WORK_FIELDS =
  "id,doi,title,type,publication_date,authorships,primary_location,best_oa_location,abstract_inverted_index";

export function fromOpenAlex(w) {
  const doi = cleanDoi(w.doi),
    url = w.primary_location?.landing_page_url || "";
  const p = {
    doi,
    title: stripMarkup(w.title),
    authors: (w.authorships || []).map((a) => a.author?.display_name).filter(Boolean),
    journal: w.primary_location?.source?.display_name || "",
    date: w.publication_date || "",
    abstract: invertAbstract(w.abstract_inverted_index),
    url,
    pdfUrl: w.best_oa_location?.pdf_url || w.primary_location?.pdf_url || "",
    source: "OpenAlex",
  };
  return { id: paperId(p), ...p };
}

export function fromCrossref(w) {
  const parts = (w["published-online"] || w.published || w.created)?.["date-parts"]?.[0] || [];
  const created = w.created?.["date-time"]?.slice(0, 10) || "";
  const date = parts.length === 3 ? parts.map((n) => String(n).padStart(2, "0")).join("-") : created;
  const p = {
    doi: cleanDoi(w.DOI),
    title: stripMarkup(w.title?.[0]),
    authors: (w.author || []).map((a) => a.name || [a.given, a.family].filter(Boolean).join(" ")),
    journal: stripMarkup(w["container-title"]?.[0]),
    date,
    abstract: stripMarkup(w.abstract).replace(/^abstract\s+/i, ""),
    url: w.resource?.primary?.URL || w.URL || "",
    pdfUrl: "",
    source: "Crossref",
  };
  return { id: paperId(p), ...p };
}

// arXiv answers in Atom. The feed is regular enough to read without DOMParser, so this also runs in tests.
export function parseArxiv(xml) {
  return xml
    .split("<entry>")
    .slice(1)
    .map((e) => {
      const tag = (t) => stripMarkup(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`).exec(e)?.[1]);
      const id = arxivId(tag("id"));
      const p = {
        doi: cleanDoi(tag("arxiv:doi")),
        title: tag("title"),
        authors: [...e.matchAll(/<name>([\s\S]*?)<\/name>/g)].map((m) => stripMarkup(m[1])),
        journal: "arXiv",
        date: tag("published").slice(0, 10),
        abstract: tag("summary"),
        url: `https://arxiv.org/abs/${id}`,
        pdfUrl: `https://arxiv.org/pdf/${id}`,
        source: "arXiv",
      };
      return { id: `arxiv:${id}`, ...p };
    })
    .filter((p) => p.id !== "arxiv:" && p.title);
}

// "quoted" keywords stay phrases; others need every word. Characters with a meaning in the filter syntax are dropped.
export function openAlexQuery(keywords) {
  return keywords
    .map((k) => {
      const w = words(k).join(" ");
      return !w ? "" : /^".*"$/.test(k.trim()) ? `"${w}"` : `(${w})`;
    })
    .filter(Boolean)
    .join(" OR ");
}

const batches = (list, n) =>
  Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));

async function searchOpenAlex(topic, journals, since, key) {
  const q = openAlexQuery(topic.keywords);
  const out = [];
  if (!q) return out;
  // Preprint servers such as bioRxiv have no ISSN, so those are asked for by their OpenAlex id.
  const issns = [...new Set(journals.flatMap((j) => j.issns))],
    ids = journals.filter((j) => !j.issns.length && j.sourceId).map((j) => j.sourceId);
  const groups = [
    ...batches(issns, 80).map((g) => `issn:${g.join("|")}`),
    ...batches(ids, 80).map((g) => `id:${g.join("|")}`),
  ];
  for (const group of groups) {
    const d = await request(
      openAlexUrl(
        "/works",
        {
          filter: `primary_location.source.${group},from_publication_date:${since},title_and_abstract.search:${q}`,
          sort: "publication_date:desc",
          "per-page": 100,
          select: WORK_FIELDS,
        },
        key,
      ),
    );
    out.push(...d.results.map(fromOpenAlex));
  }
  return out;
}

async function searchCrossref(topic, issns, since) {
  const q = topic.keywords.map((k) => words(k).join(" ")).join(" ");
  const out = [];
  for (const group of batches(issns, 40)) {
    const u = new URL(CROSSREF + "/works");
    u.searchParams.set(
      "filter",
      [...group.map((i) => `issn:${i}`), `from-created-date:${since}`, "type:journal-article"].join(","),
    );
    u.searchParams.set("query.bibliographic", q);
    u.searchParams.set("rows", "100");
    u.searchParams.set(
      "select",
      "DOI,title,author,container-title,published,published-online,created,abstract,URL,resource",
    );
    const d = await request(u);
    out.push(...d.message.items.map(fromCrossref));
  }
  return out;
}

export function arxivQuery(keywords, categories) {
  const kw = keywords
    .map((k) => {
      const w = words(k);
      if (!w.length) return "";
      return /^".*"$/.test(k.trim()) ? `all:"${w.join(" ")}"` : `(${w.map((x) => `all:${x}`).join(" AND ")})`;
    })
    .filter(Boolean)
    .join(" OR ");
  const cats = (categories || "")
    .split(/[\s,;]+/)
    .filter((c) => /^[a-z-]+(\.[A-Za-z-]+)?$/.test(c))
    .map((c) => `cat:${c}${c.includes(".") ? "" : "*"}`)
    .join(" OR ");
  return !kw ? "" : cats ? `(${kw}) AND (${cats})` : kw;
}

async function searchArxiv(topic, categories, since) {
  const q = arxivQuery(topic.keywords, categories);
  if (!q) return [];
  const u = new URL(ARXIV);
  u.search = new URLSearchParams({
    search_query: q,
    sortBy: "submittedDate",
    sortOrder: "descending",
    max_results: "60",
  });
  return parseArxiv(await request(u, "text")).filter((p) => p.date >= since);
}

// Asks every source about every topic. One source failing doesn't lose the others' results; it is reported instead.
export async function findNew(settings, now = Date.now()) {
  const since = day(now - settings.daysBack * 864e5),
    tomorrow = day(now + 864e5);
  const issns = [...new Set(settings.journals.flatMap((j) => j.issns))];
  const found = new Map(),
    problems = new Set();
  const take = async (name, topic, job) => {
    try {
      for (const p of await job()) {
        // Journals register future issue dates; showing those as dates would push old papers to the top.
        if (p.date > tomorrow) p.date = day(now);
        if (p.title && matchTopic(topic, p)) found.set(p.id, merge(found.get(p.id), p));
      }
    } catch (e) {
      problems.add(
        e.name === "TimeoutError"
          ? `${name} took too long to answer`
          : e instanceof TypeError
            ? `Couldn't reach ${name}`
            : e.message,
      );
    }
  };
  let first = true;
  for (const topic of settings.topics) {
    const jobs = [];
    if (settings.journals.length)
      jobs.push(
        take("OpenAlex", topic, () => searchOpenAlex(topic, settings.journals, since, settings.openAlexKey)),
      );
    if (issns.length) {
      jobs.push(take("Crossref", topic, () => searchCrossref(topic, issns, since)));
    }
    if (settings.arxiv) {
      if (!first) await new Promise((r) => setTimeout(r, 3000)); // arXiv asks for three seconds between calls
      jobs.push(take("arXiv", topic, () => searchArxiv(topic, settings.arxivCategories, since)));
    }
    await Promise.all(jobs);
    first = false;
  }
  return { papers: [...found.values()], problems: [...problems] };
}

export async function searchJournals(query, key) {
  const issn = /^\d{4}-\d{3}[\dxX]$/.test(query.trim()) ? query.trim().toUpperCase() : "";
  try {
    const d = await request(
      openAlexUrl(
        "/sources",
        {
          ...(issn
            ? { filter: `issn:${issn}` }
            : { search: query, filter: "type:journal|repository|conference" }),
          "per-page": 12,
          select: "id,display_name,issn,type,host_organization_name",
        },
        key,
      ),
    );
    return d.results.map((s) => ({
      name: s.display_name,
      issns: s.issn || [],
      sourceId: shortId(s.id),
      publisher: s.host_organization_name || "",
    }));
  } catch {
    const d = await request(`${CROSSREF}/journals?rows=12&query=${encodeURIComponent(query)}`);
    return d.message.items
      .filter((j) => j.ISSN?.length)
      .map((j) => ({ name: j.title, issns: j.ISSN, publisher: j.publisher || "" }));
  }
}

// Fill in details for a paper opened from a web page or known only by DOI.
export async function lookup(id, key) {
  if (id.startsWith("arxiv:"))
    return (
      parseArxiv(await request(`${ARXIV}?id_list=${encodeURIComponent(id.slice(6))}`, "text"))[0] || null
    );
  if (!id.startsWith("doi:")) return null;
  const doi = id.slice(4);
  const [a, b] = await Promise.allSettled([
    request(openAlexUrl(`/works/doi:${encodeURIComponent(doi)}`, { select: WORK_FIELDS }, key)).then(
      fromOpenAlex,
    ),
    request(`${CROSSREF}/works/${encodeURIComponent(doi)}`).then((d) => fromCrossref(d.message)),
  ]);
  if (a.value && b.value) return merge(a.value, b.value);
  return a.value || b.value || null;
}

// ---- Paper map ----
const LINK_FIELDS = `${WORK_FIELDS},referenced_works,cited_by_count`;
const shortId = (u) => (u || "").split("/").pop();
const withLinks = (w) => ({
  ...fromOpenAlex(w),
  oaId: shortId(w.id),
  refs: (w.referenced_works || []).map(shortId),
  citedBy: w.cited_by_count || 0,
});
const lookupDoi = (p) => (p.id.startsWith("arxiv:") ? `10.48550/arxiv.${p.id.slice(6)}` : p.doi);

// Fetches reference lists for papers that don't have one yet. Returns { paper id: { oaId, refs, citedBy } }.
export async function fetchLinks(papers, key) {
  const out = {};
  const byDoi = new Map(papers.map((p) => [lookupDoi(p), p.id]).filter(([d]) => d && !/[|,]/.test(d)));
  for (const group of batches([...byDoi.keys()], 50)) {
    const d = await request(
      openAlexUrl(
        "/works",
        {
          filter: `doi:${group.join("|")}`,
          "per-page": 100,
          select: "id,doi,referenced_works,cited_by_count",
        },
        key,
      ),
    );
    for (const w of d.results) {
      const id = byDoi.get(cleanDoi(w.doi));
      if (id)
        out[id] = {
          oaId: shortId(w.id),
          refs: (w.referenced_works || []).map(shortId),
          citedBy: w.cited_by_count || 0,
        };
    }
  }
  return out;
}

// Other versions of a paper, and "Faculty Opinions recommendation of <title>" entries, aren't related work.
const sameWork = (p, paper) => p.id === paper.id || fold(p.title).includes(fold(paper.title));

// Papers related to one paper: closest in meaning, its most cited references, and the most cited papers that cite it.
export async function findRelated(paper, key, each = 6) {
  const list = (params) =>
    request(openAlexUrl("/works", { "per-page": each, select: LINK_FIELDS, ...params }, key)).then((d) =>
      d.results.map(withLinks),
    );
  const refs = (paper.refs || []).slice(0, 80);
  const text = `${paper.title}. ${paper.abstract || ""}`.slice(0, 1500);
  // OpenAlex pauses its meaning-based search when busy. Then search for the title's words and keep the closest by wording.
  const byWords = async () => {
    const terms = [...new Set(words(paper.title).filter((w) => tokens(w).length && w.length > 3))].slice(
      0,
      10,
    );
    if (!terms.length) return [];
    const found = await list({
      filter: `title_and_abstract.search:${terms.join(" OR ")}`,
      sort: "relevance_score:desc",
      "per-page": 50,
    });
    return similar(
      paper,
      found.filter((p) => !sameWork(p, paper)),
      each,
    ).map((r) => r.paper);
  };
  const jobs = [
    ["similar", list({ "search.semantic": text, "per-page": each + 2 }).catch(byWords)],
    [
      "reference",
      refs.length ? list({ filter: `openalex:${refs.join("|")}`, sort: "cited_by_count:desc" }) : [],
    ],
    ["citation", paper.oaId ? list({ filter: `cites:${paper.oaId}`, sort: "cited_by_count:desc" }) : []],
  ];
  const done = await Promise.allSettled(jobs.map(([, j]) => j));
  if (
    done.every((r) => r.status === "rejected") ||
    (done[0].status === "rejected" && !refs.length && !paper.oaId)
  )
    throw done[0].reason;
  const out = new Map(),
    titles = new Set();
  done.forEach((r, i) =>
    (r.value || [])
      .filter((p) => !sameWork(p, paper))
      .slice(0, each)
      .forEach((p) => {
        const t = fold(p.title);
        if (p.title && !titles.has(t)) {
          titles.add(t);
          out.set(p.id, { ...p, why: jobs[i][0] });
        }
      }),
  );
  return [...out.values()];
}
