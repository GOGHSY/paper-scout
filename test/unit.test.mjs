import "fake-indexeddb/auto";
import test from "node:test";
import assert from "node:assert/strict";
import { tokens, chunkPages, stripMarkup, stem } from "../src/lib/text.js";
import { bm25, keywordScore, matchTopic, rankFeed, similar } from "../src/lib/rank.js";
import { paperId, cleanDoi, arxivId, merge, bibtex } from "../src/lib/paper.js";
import { openAlexQuery, arxivQuery, parseArxiv, fromCrossref, invertAbstract } from "../src/lib/sources.js";
import { buildGraph, describeLink } from "../src/lib/graph.js";
import {
  noteName,
  fullNote,
  mergeNote,
  appUrl,
  sendPaper,
  clipText,
  notePath,
  frontmatter,
} from "../src/lib/obsidian.js";
import { buildRequest, readAnswer, ask, explain } from "../src/lib/claude.js";
import { keySentences } from "../src/lib/keysentences.js";
import * as db from "../src/lib/db.js";
import { refresh, exportPaper } from "../src/lib/store.js";
import { getSettings } from "../src/lib/settings.js";
import { restoreBackup } from "../src/lib/backup.js";

const P = (id, title, extra = {}) => ({
  id,
  title,
  abstract: "",
  authors: ["Ada Lovelace"],
  journal: "Nature",
  date: "2026-12-20",
  status: "new",
  addedAt: "2026-12-20T00:00:00Z",
  ...extra,
});

test("words: singular and plural meet, accents fold", () => {
  for (const [a, b] of [
    ["networks", "network"],
    ["studies", "study"],
    ["glasses", "glass"],
    ["trees", "tree"],
    ["genes", "gene"],
    ["diseases", "disease"],
    ["analyses", "analyse"],
    ["boxes", "box"],
    ["learning", "learned"],
    ["databases", "database"],
    ["viruses", "virus"],
    ["sizes", "size"],
    ["cells", "cell"],
  ])
    assert.equal(stem(a), stem(b), `${a} / ${b}`);
  assert.deepEqual(tokens("The Schrödinger equations"), ["schrodinger", "equation"]);
});

test("passages overlap, stay on their page and mend hyphenation", () => {
  const c = chunkPages([Array.from({ length: 400 }, (_, i) => `w${i}`).join(" "), "", "a trans- formation"]);
  assert.ok(c.filter((x) => x.page === 1).length >= 3);
  assert.ok(c.some((x) => x.text.includes("w399")));
  assert.equal(c.at(-1).page, 3);
  assert.equal(c.at(-1).text, "a transformation");
});

test("search puts the right passage first", () => {
  const docs = [
    { text: "Mice were housed in cages" },
    { text: "Limitations include the small sample size" },
    { text: "The sample was large" },
  ];
  assert.equal(bm25(docs, "what limitation does the sample size have")[0].doc, docs[1]);
  assert.deepEqual(bm25(docs, "of the"), []);
});

test("keywords: phrase, all words, quotes, exclusions", () => {
  const a = P("a", "Protein design with diffusion models"),
    b = P("b", "Design of a protein assay"),
    c = P("c", "Protein folding");
  assert.equal(keywordScore("diffusion model", a), 1);
  assert.ok(keywordScore("protein design", b) > 0 && keywordScore("protein design", b) < 1);
  assert.equal(keywordScore('"protein design"', b), 0);
  assert.equal(keywordScore("protein design", c), 0);
  assert.equal(matchTopic({ id: "t", keywords: ["protein design"], exclude: ["diffusion"] }, a), null);
});

test("feed learns from saved and hidden papers", () => {
  const t = [{ id: "t", name: "Learning", keywords: ["learning"] }];
  const papers = [
    P("a", "Learning protein structure folding"),
    P("b", "Learning traffic congestion cities"),
    P("s", "Protein structure folding kinetics", { status: "saved" }),
    P("h", "Traffic congestion in cities", { status: "hidden" }),
  ];
  const r = rankFeed(papers, t);
  assert.deepEqual(
    r.map((x) => x.paper.id),
    ["a", "b"],
  );
  assert.equal(r[0].like.id, "s");
  assert.equal(similar(papers[0], papers)[0].paper.id, "s");
});

test("one paper gets one id", () => {
  assert.equal(paperId({ doi: "https://doi.org/10.48550/arXiv.2005.11401" }), "arxiv:2005.11401");
  assert.equal(paperId({ url: "https://arxiv.org/pdf/2005.11401v4" }), "arxiv:2005.11401");
  assert.equal(arxivId("https://arxiv.org/abs/hep-th/9901001"), "hep-th/9901001");
  assert.equal(cleanDoi("doi:10.1038/S41586-021-03819-2."), "10.1038/s41586-021-03819-2");
});

test("a refresh never overwrites reading status or highlights", () => {
  const m = merge(
    P("a", "T", { status: "done", obsidian: { path: "x" } }),
    P("a", "T", { abstract: "New", pdfUrl: "u" }),
  );
  assert.equal(m.status, "done");
  assert.equal(m.abstract, "New");
  assert.equal(m.pdfUrl, "u");
  assert.ok(m.obsidian);
});

test("source queries drop filter syntax", () => {
  assert.equal(
    openAlexQuery(["protein, design|x", '"diffusion model"']),
    '(protein design x) OR "diffusion model"',
  );
  assert.equal(
    arxivQuery(["graph networks"], "cs.CL, math; bad:x"),
    "((all:graph AND all:networks)) AND (cat:cs.CL OR cat:math*)",
  );
});

test("source records are read correctly", () => {
  const x = parseArxiv(
    `<feed><entry><id>http://arxiv.org/abs/2612.1234v2</id><title>x</title></entry><entry><id>http://arxiv.org/abs/2612.12345v1</id><title>A &amp; B\n  C</title><published>2026-12-22T17:00:00Z</published><summary>Hi</summary><author><name>A B</name></author></entry></feed>`,
  );
  const p = x.at(-1);
  assert.equal(p.id, "arxiv:2612.12345");
  assert.equal(p.title, "A & B C");
  assert.deepEqual(p.authors, ["A B"]);
  const c = fromCrossref({
    DOI: "10.1/ABC",
    title: ["<i>E. coli</i> growth"],
    author: [{ given: "A", family: "B" }],
    "container-title": ["Nature"],
    published: { "date-parts": [[2026, 12]] },
    created: { "date-time": "2026-12-21T00:00:00Z" },
    abstract: "<jats:title>Abstract</jats:title><jats:p>Text</jats:p>",
  });
  assert.equal(c.title, "E. coli growth");
  assert.equal(c.date, "2026-12-21");
  assert.equal(c.abstract, "Text");
  assert.equal(invertAbstract({ world: [1], hello: [0], constructor: [2] }), "hello world constructor");
  assert.equal(stripMarkup("a &amp;lt; b"), "a &lt; b");
  assert.match(
    bibtex(P("doi:10.1/a", "A & B", { doi: "10.1/a" })),
    /@article\{lovelace2026paper,[\s\S]*A \\& B/,
  );
  assert.match(bibtex(P("arxiv:1", "Deep nets", { journal: "arXiv" })), /^@misc/);
});

test("map links: citation beats shared references beats wording", () => {
  const refs = ["W1", "W2", "W3"];
  const g = buildGraph([
    P("a", "Alpha beta gamma", { oaId: "W10", refs: [...refs, "W20"] }),
    P("b", "Alpha beta gamma", { oaId: "W20", refs }),
    P("c", "Other words entirely", { oaId: "W30", refs }),
    P("d", "Alpha beta delta"),
  ]);
  const kind = (x, y) =>
    g.links.find((l) => [l.source, l.target].sort().join() === [x, y].sort().join())?.kind;
  assert.equal(kind("a", "b"), "cites");
  assert.equal(kind("a", "c"), "shared");
  assert.equal(kind("a", "d"), "similar");
  assert.equal(kind("c", "d"), undefined);
  const l = g.links.find((x) => x.kind === "cites");
  assert.equal(describeLink(l, "a"), "Cited by this paper");
  assert.equal(describeLink(l, "b"), "Cites this paper");
});

const S = {
  obsidianMode: "app",
  obsidianVault: "vault",
  obsidianFolder: "Papers",
  obsidianUrl: "http://127.0.0.1:1",
  obsidianToken: "k",
};
const H = (key, color = "yellow", extra = {}) => ({
  key,
  paperId: "a",
  page: 2,
  text: "Quote",
  color,
  note: "",
  createdAt: 1,
  rects: [],
  ...extra,
});

test("notes: safe names, valid front matter, grouped highlights", () => {
  const p = P("a", 'What is "X"? A/B: [test] #1', { doi: "10.1/a" });
  assert.equal(noteName(p), "2026 What is X A B test 1");
  assert.equal(notePath(p, "../Papers//x"), "Papers/x/2026 What is X A B test 1");
  assert.match(frontmatter(p), /title: "What is \\"X\\"\? A\/B: \[test\] #1"/);
  const n = fullNote(p, {
    highlights: [H("1"), H("2", "pink", { note: "Hmm" })],
    related: [P("b", "Other")],
  });
  assert.ok(n.indexOf("### Key findings") < n.indexOf("### Limitations"));
  assert.match(n, /\[\[2026 Other\]\]/);
});

test("updating a note keeps what the user wrote", () => {
  const p = P("a", "T"),
    first = fullNote(p, { highlights: [H("1")] }) + "MY OWN WORDS\n";
  const second = mergeNote(first, p, { highlights: [H("1"), H("2", "blue", { text: "Second" })] });
  assert.match(second, /MY OWN WORDS/);
  assert.match(second, /Second/);
  assert.equal(second.match(/paper-scout:start/g).length, 1);
});

test("app mode sends everything once, then only what's new", async () => {
  const p = P("a", "T", { status: "saved" }),
    urls = [],
    open = (u) => urls.push(u);
  const r = await sendPaper(S, p, { highlights: [H("1")] }, { open });
  assert.match(urls[0], /^obsidian:\/\/new\?vault=vault&file=Papers%2F2026%20T&content=/);
  assert.match(urls[0], /append=true$/);
  const again = await sendPaper(S, { ...p, obsidian: r }, { highlights: [H("1")] }, { open });
  assert.equal(again.via, "none");
  assert.equal(urls.length, 1);
  await sendPaper(
    S,
    { ...p, obsidian: r, brief: "BRIEF" },
    { highlights: [H("1"), H("2", "blue", { text: "Fresh" })] },
    { open },
  );
  const last = decodeURIComponent(urls[1]);
  assert.match(last, /Fresh/);
  assert.match(last, /BRIEF/);
  assert.doesNotMatch(last, /Quote/);
  assert.match(appUrl({ file: "a", clipboard: true, append: true }), /clipboard=true&append=true/);
  assert.match(
    clipText({ text: "a\nb", title: "T [x]", url: "https://e.org/a(b)" }),
    /> a\n> b\n> — \[T +x\]\(https:\/\/e\.org\/a\(b%29\)/,
  );
});

const passages = [
  { key: "a#0", paperId: "a", page: 1, text: "one" },
  { key: "b#0", paperId: "b", page: 4, text: "two" },
  { key: "a#5", paperId: "a", page: 3, text: "three" },
];

test("Claude request groups passages by paper and citations map back", () => {
  const { params, order } = buildRequest({
    model: "claude-opus-5-6",
    passages,
    question: "Q",
    titleOf: (x) => x,
  });
  assert.equal(params.messages[0].content.length, 3);
  assert.equal(params.fallbacks, "default");
  assert.equal(params.thinking, undefined);
  assert.equal(
    buildRequest({ model: "claude-haiku-5-5", passages, question: "Q", titleOf: (x) => x }).params.fallbacks,
    undefined,
  );
  const parts = readAnswer(
    [
      { type: "thinking" },
      {
        type: "text",
        text: "A",
        citations: [
          {
            type: "content_block_location",
            document_index: 0,
            start_block_index: 1,
            end_block_index: 2,
            cited_text: "three",
          },
        ],
      },
    ],
    order,
  );
  assert.deepEqual(parts, [{ text: "A", cites: [{ key: "a#5", paperId: "a", page: 3, quote: "three" }] }]);
});

const withFetch = async (fake, fn) => {
  const real = globalThis.fetch;
  globalThis.fetch = fake;
  try {
    return await fn();
  } finally {
    globalThis.fetch = real;
  }
};

test("Claude answers stream in with their sources; a bad key is explained", async () => {
  const ev = [
    {
      type: "message_start",
      message: {
        id: "m",
        type: "message",
        role: "assistant",
        model: "claude-opus-5-6",
        content: [],
        stop_reason: null,
        usage: { input_tokens: 1, output_tokens: 1 },
      },
    },
    { type: "content_block_start", index: 0, content_block: { type: "text", text: "", citations: [] } },
    {
      type: "content_block_delta",
      index: 0,
      delta: {
        type: "citations_delta",
        citation: {
          type: "content_block_location",
          document_index: 1,
          start_block_index: 0,
          end_block_index: 1,
          cited_text: "two",
          document_title: "b",
        },
      },
    },
    { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Two." } },
    { type: "content_block_stop", index: 0 },
    { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 3 } },
    { type: "message_stop" },
  ];
  let sent,
    live = "";
  const args = {
    key: "k",
    model: "claude-opus-5-6",
    passages,
    question: "Q",
    titleOf: (x) => x,
    onText: (t) => {
      live = t;
    },
  };
  const r = await withFetch(
    async (u, i) => {
      sent = { u: String(u), h: new Headers(i.headers), b: JSON.parse(i.body) };
      return new Response(ev.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(""), {
        headers: { "content-type": "text/event-stream" },
      });
    },
    () => ask(args),
  );
  assert.equal(r.parts[0].cites[0].key, "b#0");
  assert.equal(live, "Two.");
  assert.equal(sent.h.get("anthropic-dangerous-direct-browser-access"), "true");
  assert.match(sent.h.get("anthropic-beta"), /server-side-fallback/);
  assert.equal(sent.b.betas, undefined);
  const e = await withFetch(
    async () =>
      new Response(JSON.stringify({ type: "error", error: { type: "authentication_error", message: "x" } }), {
        status: 401,
      }),
    () => ask(args).catch((x) => x),
  );
  assert.match(explain(e), /API key/);
});

test("refresh: sources merge, one failing is reported, a second run adds nothing", async () => {
  const mem = {
    settings: {
      topics: [{ id: "t", name: "T", keywords: ["neural circuits"] }],
      journals: [{ name: "Nature", issns: ["1476-4687"] }],
    },
  };
  globalThis.browser = {
    storage: { local: { get: async (k) => ({ [k]: mem[k] }), set: async (o) => Object.assign(mem, o) } },
  };
  const today = new Date().toISOString().slice(0, 10);
  const oa = {
    results: [
      {
        id: "https://openalex.org/W1",
        doi: "https://doi.org/10.1234/x",
        title: "Neural circuits",
        publication_date: today,
        authorships: [],
        abstract_inverted_index: { Abs: [0] },
        best_oa_location: { pdf_url: "https://x/y.pdf" },
      },
    ],
  };
  const cr = {
    message: {
      items: [
        { DOI: "10.1234/X", title: ["Neural circuits"], "container-title": ["Nature"] },
        { DOI: "10.1234/z", title: ["Neural nonsense"] },
      ],
    },
  };
  const fake = async (u) => Response.json(String(u).includes("openalex") ? oa : cr);
  const r = await withFetch(fake, refresh);
  assert.deepEqual([r.added, r.problems], [1, []]);
  const p = await db.get("papers", "doi:10.1234/x");
  assert.equal(p.journal, "Nature");
  assert.equal(p.pdfUrl, "https://x/y.pdf");
  const r2 = await withFetch(
    async (u) =>
      String(u).includes("openalex")
        ? new Response("", { status: 429, headers: { "retry-after": "3600" } })
        : Response.json(cr),
    refresh,
  );
  assert.equal(r2.added, 0);
  assert.match(r2.problems[0], /daily allowance/);
  // REST export: read, replace the marked part, write back
  const vault = {};
  mem.settings.obsidianMode = "rest";
  const obs = async (u, i = {}) => {
    const k = new URL(u).pathname;
    if (i.method === "PUT") {
      vault[k] = i.body;
      return new Response(null, { status: 204 });
    }
    return k in vault ? new Response(vault[k]) : new Response("", { status: 404 });
  };
  await db.put("highlights", H("h1", "yellow", { paperId: p.id }));
  await withFetch(obs, () => exportPaper(p.id));
  const key = Object.keys(vault)[0];
  vault[key] += "mine";
  await db.put("highlights", H("h2", "green", { paperId: p.id, text: "Later" }));
  await withFetch(obs, () => exportPaper(p.id));
  assert.match(vault[key], /Later[\s\S]*mine$/);
  assert.equal((await db.get("papers", p.id)).status, "saved");
  await db.deletePaper(p.id);
  assert.equal((await db.byPaper("highlights", p.id)).length, 0);
});

test("key sentences come from the paper, by section, without references", () => {
  const pages = [
    "How cells sense heat is important, but the way neurons share this signal remains unclear in mammals. We used calcium imaging to record neurons in awake mice during heating of the skin.",
    "Our results show that heat signals spread through neurons in the skin within a few seconds. One limitation is the small number of mice, and future work should record neurons for longer. References [1] We found that other people wrote about neurons and heat and skin before this paper did.",
  ];
  const parts = keySentences(P("a", "Heat sensing neurons"), chunkPages(pages)),
    text = parts.map((x) => x.text).join("");
  for (const s of [
    "**Question**\n- How cells",
    "**Method**\n- We used",
    "**Findings**\n- Our results",
    "**Limitations**\n- One limitation",
  ])
    assert.ok(text.includes(s), s);
  assert.doesNotMatch(text, /other people/);
  assert.equal(parts.at(-2).cites[0].page, 2);
});

test("a note that went to another vault is sent again in full", async () => {
  const p = P("a", "T", { status: "saved" }),
    urls = [],
    open = (u) => urls.push(decodeURIComponent(u));
  const wrong = await sendPaper({ ...S, obsidianVault: "nope" }, p, { highlights: [H("1")] }, { open });
  for (const record of [wrong, { path: "Papers/old", keys: ["1"] }]) {
    // the second is a record from version 0.1.0
    const r = await sendPaper(S, { ...p, obsidian: record }, { highlights: [H("1")] }, { open });
    assert.equal(r.via, "link");
    assert.match(urls.at(-1), /vault=vault&file=Papers\/2026 T&content=---[\s\S]*Quote/);
    assert.equal((await sendPaper(S, { ...p, obsidian: r }, { highlights: [H("1")] }, { open })).via, "none");
  }
});

test("our own vault: PDF and note are files, later highlights are added, nothing is replaced", async () => {
  const F = { ...S, obsidianMode: "folder" },
    p = P("a", "T", { status: "saved" }),
    disk = {},
    urls = [];
  const io = {
    open: (u) => urls.push(decodeURIComponent(u)),
    save: async (path, blob) => {
      const real = path in disk ? path.replace(/(\.\w+)$/, "(1)$1") : path;
      disk[real] = await blob.text();
      return real;
    },
  };
  const first = await sendPaper(F, p, { highlights: [H("1")] }, io);
  assert.deepEqual(Object.keys(disk), ["Papers/2026 T.md"]);
  assert.equal(first.via, "file");
  assert.equal(urls.length, 0);
  const second = await sendPaper(
    F,
    { ...p, obsidian: first },
    { highlights: [H("1"), H("2", "blue", { text: "Fresh" })], file: new Blob(["%PDF-"]) },
    io,
  );
  assert.equal(disk["Papers/PDFs/2026 T.pdf"], "%PDF-");
  assert.match(urls[0], /PDF: \[\[2026 T\.pdf\]\][\s\S]*Fresh[\s\S]*\[\[2026 T\.pdf#page=2\|p\. 2\]\]/);
  assert.equal(
    (
      await sendPaper(
        F,
        { ...p, obsidian: second },
        { highlights: [H("1"), H("2")], file: new Blob(["%PDF-"]) },
        io,
      )
    ).via,
    "none",
  );
  assert.equal((await sendPaper(F, p, {}, io)).path, "Papers/2026 T(1)");
});

test("vaults: an old, unchecked vault name is dropped, a chosen one is kept", async () => {
  const old = globalThis.browser,
    use = (settings) => {
      globalThis.browser = { ...old, storage: { local: { get: async () => ({ settings }) } } };
      return getSettings();
    };
  try {
    assert.equal((await use({ obsidianMode: "app", obsidianVault: "No such vault" })).obsidianVault, "");
    assert.equal(
      (await use({ obsidianMode: "app", obsidianVault: "vault", vaultChosen: true })).obsidianVault,
      "vault",
    );
    assert.deepEqual(
      (await use({ obsidianMode: "folder", obsidianVault: "Mine", vaultPath: "/d/Mine/" })).vaults,
      [{ mode: "folder", name: "Mine", path: "/d/Mine/" }],
    );
  } finally {
    globalThis.browser = old;
  }
});

test("vaults: with no name the link has no vault, and switching back doesn't send twice", async () => {
  const urls = [],
    open = async (u) => urls.push(u),
    p = P("a", "T"),
    A = { obsidianMode: "app", obsidianVault: "", obsidianFolder: "Papers" },
    B = { ...A, obsidianVault: "Other" };
  const a = await sendPaper(A, p, {}, { open });
  assert.ok(!urls[0].includes("vault=") && urls[0].startsWith("obsidian://new?file=Papers%2F"));
  const b = await sendPaper(B, { ...p, obsidian: a, sent: { [a.target]: a } }, {}, { open });
  assert.equal(b.via, "link");
  assert.match(urls[1], /vault=Other/);
  assert.equal(
    (await sendPaper(A, { ...p, obsidian: b, sent: { [a.target]: a, [b.target]: b } }, {}, { open })).via,
    "none",
  );
});

test("backup: a tampered file can't bring in odd addresses, colors or settings", async () => {
  const mem = {};
  const old = globalThis.browser;
  navigator.locks ??= { request: (_name, fn) => fn() };
  const local = { get: async (k) => ({ [k]: mem[k] }), set: async (o) => Object.assign(mem, o) };
  globalThis.browser = { storage: { local } };
  try {
    const rows = [
      { app: "paper-scout", format: 1 },
      {
        kind: "settings",
        value: { daysBack: 9, topics: "no", obsidianUrl: "http://evil.example", claudeKey: "x" },
      },
      { kind: "papers", value: P("ok:1", "Fine") },
      { kind: "papers", value: P("bad:1", "Script", { url: "javascript:alert(1)" }) },
      { kind: "papers", value: P("bad:2", "Status", { status: "admin" }) },
      {
        kind: "highlights",
        value: { key: "k", paperId: "ok:1", text: "t", page: 1, rects: [[0, 0, 1, 1]], color: "red;}" },
      },
      { kind: "settings2", value: {} },
      { kind: "constructor", value: {} },
    ];
    const n = await restoreBackup(new Blob([rows.map((r) => JSON.stringify(r)).join("\n"), "\nnot json\n"]));
    assert.equal(n.papers, 1);
    assert.equal(n.highlights, 0);
    assert.equal(n.skipped, 6);
    assert.equal(mem.settings.daysBack, 9);
    assert.deepEqual(mem.settings.topics, []);
    assert.equal(mem.settings.obsidianUrl, "http://127.0.0.1:27123");
    assert.equal(mem.settings.claudeKey, "");
    assert.equal(await db.get("papers", "bad:1"), undefined);
    await assert.rejects(restoreBackup(new Blob(["{}\n"])), /isn't a Paper Scout backup/);
    await assert.rejects(restoreBackup(new Blob([""])), /empty/);
  } finally {
    globalThis.browser = old;
    await db.remove("papers", "ok:1");
  }
});

test("abstracts: citation numbers are dropped, exponents are kept", () => {
  assert.equal(
    stripMarkup("improved models<sup>1–3</sup>, in distillation<jats:sup>4,5</jats:sup>."),
    "improved models, in distillation.",
  );
  assert.equal(stripMarkup("over 10<sup>3</sup> m<sup>2</sup>"), "over 10 3 m 2");
});
