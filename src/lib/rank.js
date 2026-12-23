import { tokens, words, stem } from "./text.js";

// BM25 over an in-memory list. A few thousand passages rank in milliseconds, with no model to download.
export function bm25(docs, query, { limit = 8, text = (d) => d.text, k1 = 1.4, b = 0.75 } = {}) {
  const q = [...new Set(tokens(query))];
  if (!q.length || !docs.length) return [];
  const rows = docs.map((doc) => {
    const t = tokens(text(doc));
    const tf = new Map();
    for (const w of t) tf.set(w, (tf.get(w) || 0) + 1);
    return { doc, tf, len: t.length };
  });
  const avg = rows.reduce((n, r) => n + r.len, 0) / rows.length || 1;
  const idf = new Map(
    q.map((w) => {
      const n = rows.filter((r) => r.tf.has(w)).length;
      return [w, Math.log(1 + (rows.length - n + 0.5) / (n + 0.5))];
    }),
  );
  return rows
    .map((r) => {
      let score = 0;
      for (const w of q) {
        const f = r.tf.get(w);
        if (f) score += (idf.get(w) * f * (k1 + 1)) / (f + k1 * (1 - b + (b * r.len) / avg));
      }
      return { doc: r.doc, score };
    })
    .filter((r) => r.score > 0)
    .sort((x, y) => y.score - x.score)
    .slice(0, limit);
}

const paperText = (p) => `${p.title} ${p.title} ${p.abstract || ""}`;

export function vectors(papers) {
  const lists = papers.map((p) => tokens(paperText(p)));
  const df = new Map();
  for (const l of lists) for (const w of new Set(l)) df.set(w, (df.get(w) || 0) + 1);
  return new Map(
    papers.map((p, i) => {
      const v = new Map();
      for (const w of lists[i]) v.set(w, (v.get(w) || 0) + 1);
      let norm = 0;
      for (const [w, f] of v) {
        const x = (1 + Math.log(f)) * Math.log(1 + papers.length / df.get(w));
        v.set(w, x);
        norm += x * x;
      }
      norm = Math.sqrt(norm) || 1;
      for (const [w, x] of v) v.set(w, x / norm);
      return [p.id, v];
    }),
  );
}

export function cosine(a, b) {
  if (a.size > b.size) [a, b] = [b, a];
  let s = 0;
  for (const [w, x] of a) s += x * (b.get(w) || 0);
  return s;
}

export function similar(paper, papers, limit = 5) {
  const vs = vectors([paper, ...papers.filter((p) => p.id !== paper.id)]);
  const me = vs.get(paper.id);
  return papers
    .filter((p) => p.id !== paper.id)
    .map((p) => ({ paper: p, score: cosine(me, vs.get(p.id)) }))
    .filter((r) => r.score > 0.08)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

// How well a keyword matches: 0 none, up to 1 for the exact phrase in the title. Every word has to be present.
export function keywordScore(keyword, paper) {
  const exact = /^".*"$/.test(keyword.trim());
  const need = words(keyword).map(stem);
  if (!need.length) return 0;
  const title = words(paper.title).map(stem),
    abs = words(paper.abstract).map(stem);
  const phrase = (list) => list.some((_, i) => need.every((w, j) => list[i + j] === w));
  if (phrase(title)) return 1;
  if (phrase(abs)) return 0.7;
  if (exact) return 0;
  const inTitle = need.filter((w) => title.includes(w)).length;
  const inAny = need.filter((w) => title.includes(w) || abs.includes(w)).length;
  return inAny === need.length ? 0.35 + 0.25 * (inTitle / need.length) : 0;
}

export function matchTopic(topic, paper) {
  if ((topic.exclude || []).some((k) => keywordScore(k, paper) >= 0.35)) return null;
  const hits = topic.keywords
    .map((k) => ({ keyword: k.replace(/"/g, ""), score: keywordScore(k, paper) }))
    .filter((h) => h.score > 0)
    .sort((a, b) => b.score - a.score);
  if (!hits.length) return null;
  // Extra keywords add a little, so a paper on two of your interests beats a paper on one.
  return {
    topicId: topic.id,
    name: topic.name,
    keyword: hits[0].keyword,
    score: Math.min(1, hits[0].score + 0.1 * (hits.length - 1)),
  };
}

const LIKED = { saved: 1, reading: 1.2, done: 1.2 };

// Final order = topic match + likeness to papers you kept - likeness to papers you hid + freshness.
export function rankFeed(papers, topics, now = Date.now()) {
  const vs = vectors(papers);
  const liked = papers.filter((p) => LIKED[p.status]),
    hidden = papers.filter((p) => p.status === "hidden");
  return papers
    .filter((p) => p.status === "new")
    .map((p) => {
      const matches = topics
        .map((t) => matchTopic(t, p))
        .filter(Boolean)
        .sort((a, b) => b.score - a.score);
      if (!matches.length) return null;
      const me = vs.get(p.id);
      const near = (list) =>
        list
          .map((o) => ({ paper: o, s: cosine(me, vs.get(o.id)) * (LIKED[o.status] || 1) }))
          .sort((a, b) => b.s - a.s)
          .slice(0, 3);
      const up = near(liked),
        down = near(hidden);
      const mean = (l) => (l.length ? l.reduce((n, x) => n + x.s, 0) / l.length : 0);
      const age = Math.max(0, (now - Date.parse(p.date || p.addedAt)) / 864e5) || 0;
      const score =
        matches[0].score +
        1.2 * mean(up) -
        0.8 * mean(down) +
        0.25 * Math.exp(-age / 10) +
        (p.abstract ? 0.1 : 0);
      return { paper: p, score, matches, like: up[0]?.s > 0.15 ? up[0].paper : null };
    })
    .filter(Boolean)
    .sort((a, b) => b.score - a.score);
}
