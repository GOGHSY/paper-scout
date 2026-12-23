// Talks to the real services. Costs nothing, but needs a connection.
import test from "node:test";
import assert from "node:assert/strict";
import { WELL_KNOWN } from "../src/lib/journals.js";
import { findNew, searchJournals, lookup, fetchLinks, findRelated } from "../src/lib/sources.js";

test("finds new papers in chosen journals and on arXiv", { timeout: 60000 }, async (t) => {
  const { papers, problems } = await findNew({
    daysBack: 30,
    openAlexKey: "",
    arxiv: true,
    arxivCategories: "cs.CL",
    topics: [{ id: "t", name: "T", keywords: ["language model", "neural circuit"] }],
    journals: [
      { name: "Nature", issns: ["0028-0836", "1476-4687"] },
      { name: "bioRxiv", issns: [], sourceId: "S4306402567" },
      { name: "Science", issns: ["0036-8075", "1095-9203"] },
    ],
  });
  t.diagnostic(
    `${papers.length} papers: ${JSON.stringify(papers.reduce((n, p) => ({ ...n, [p.journal]: (n[p.journal] || 0) + 1 }), {}))}; problems: ${problems}`,
  );
  papers.slice(0, 4).forEach((p) => t.diagnostic(`${p.date} ${p.journal}: ${p.title.slice(0, 90)}`));
  assert.deepEqual(problems, []);
  assert.ok(papers.some((p) => p.journal === "arXiv") && papers.some((p) => p.journal !== "arXiv"));
});
test("journal search, by name and ISSN", { timeout: 60000 }, async () => {
  assert.ok((await searchJournals("nature neuroscience")).some((j) => j.name === "Nature Neuroscience"));
  assert.ok((await searchJournals("1546-1726")).length);
  assert.ok((await searchJournals("biorxiv")).length);
});
test("lookup, reference lists and related papers", { timeout: 60000 }, async (t) => {
  const p = await lookup("doi:10.1038/s41586-021-03819-2"),
    ax = await lookup("arxiv:2005.11401");
  assert.match(p.title, /AlphaFold/);
  assert.match(ax.title, /Retrieval-Augmented/);
  const links = await fetchLinks([p, ax]);
  assert.ok(links[p.id].refs.length > 20 && links[ax.id].refs.length > 20);
  const rel = await findRelated({ ...p, ...links[p.id] });
  t.diagnostic(rel.map((r) => `${r.why}: ${r.title.slice(0, 60)}`).join(" | "));
  assert.deepEqual([...new Set(rel.map((r) => r.why))].sort(), ["citation", "reference", "similar"]);
});

test("first run: every suggested journal exists under its ISSN", async () => {
  const issns = WELL_KNOWN.map((j) => j.issns[0]).join("|");
  const url = `https://api.openalex.org/sources?filter=issn:${issns}&per-page=50&select=display_name,issn`;
  const { results } = await (await fetch(url)).json();
  for (const j of WELL_KNOWN) {
    const found = results.find((r) => r.issn.includes(j.issns[0]));
    assert.ok(found, `${j.name} is not in OpenAlex`);
    assert.ok(
      j.issns.every((i) => found.issn.includes(i)),
      `${j.name}: ${found.issn}`,
    );
    assert.equal(
      found.display_name.replace(/^The /, "").toLowerCase().slice(0, 12),
      j.name.replace(/^The /, "").toLowerCase().slice(0, 12),
    );
  }
});
