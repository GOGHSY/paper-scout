import { vectors, cosine } from "./rank.js";

export const LINK_KINDS = {
  cites: "Cites",
  shared: "Same references",
  similar: "Similar topic",
};

// Builds the map: at most one line per pair, the strongest reason first (citation, then shared references, then wording).
export function buildGraph(papers, { kinds = ["cites", "shared", "similar"], perNode = 4 } = {}) {
  const edges = new Map();
  const pair = (a, b) => (a < b ? `${a}\n${b}` : `${b}\n${a}`);
  const add = (a, b, kind, weight, detail) => {
    const k = pair(a.id, b.id);
    if (a.id !== b.id && !edges.has(k)) edges.set(k, { source: a.id, target: b.id, kind, weight, detail });
  };

  if (kinds.includes("cites")) {
    const byOa = new Map(papers.filter((p) => p.oaId).map((p) => [p.oaId, p]));
    for (const p of papers) for (const r of p.refs || []) if (byOa.has(r)) add(p, byOa.get(r), "cites", 1);
  }
  const strongest = (score, kind, min) => {
    papers.forEach((p) => {
      papers
        .filter((o) => o !== p)
        .map((o) => ({ o, ...score(p, o) }))
        .filter((x) => x.s >= min)
        .sort((a, b) => b.s - a.s)
        .slice(0, perNode)
        .forEach((x) => add(p, x.o, kind, Math.min(1, x.s * 2), x.n));
    });
  };
  if (kinds.includes("shared")) {
    const sets = new Map(papers.map((p) => [p.id, new Set(p.refs || [])]));
    strongest(
      (a, b) => {
        let [x, y] = [sets.get(a.id), sets.get(b.id)];
        if (x.size > y.size) [x, y] = [y, x];
        let n = 0;
        for (const r of x) if (y.has(r)) n++;
        return { s: n < 2 ? 0 : n / Math.sqrt(x.size * y.size), n };
      },
      "shared",
      0.06,
    );
  }
  if (kinds.includes("similar")) {
    const vs = vectors(papers);
    strongest((a, b) => ({ s: cosine(vs.get(a.id), vs.get(b.id)) }), "similar", 0.14);
  }
  return { nodes: papers.map((p) => ({ id: p.id, paper: p })), links: [...edges.values()] };
}

export function describeLink(link, fromId) {
  if (link.kind === "cites")
    return (link.source.id ?? link.source) === fromId ? "Cited by this paper" : "Cites this paper";
  return link.kind === "shared" ? `${link.detail} references in common` : "Similar topic";
}
