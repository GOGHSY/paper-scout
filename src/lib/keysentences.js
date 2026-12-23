import { tokens } from "./text.js";

// A brief without AI: the paper's own sentences, picked by the phrases authors use for each part.
const CUES = {
  Question:
    /\b(we (aim|ask|investigate|study|examine|address|explore)|this (paper|study|work|article) (aims|investigates|addresses|examines|explores|asks)|(remains?|is still|are still) (unclear|unknown|open|limited|poorly)|little is known|research questions?|the goal of|open (problem|question)s?)\b/i,
  Method:
    /\b(we (use|used|develop|developed|propose|introduce|train|trained|collect|collected|measure|measured|apply|applied|combine|recruited|fine-tune|built)|participants were|(data|samples) were|were (randomly|recruited|collected)|our (method|approach|model))\b/i,
  Findings:
    /\b(we (find|found|show|showed|demonstrate|observe|observed|report)|(our |the )?results (show|suggest|indicate|demonstrate|reveal)|outperforms?|significantly|state-of-the-art|in conclusion|achieves?)\b/i,
  Limitations:
    /\b(limitations?|limited (by|to)|future (work|research|studies)|caveats?|(we|our \w+) (did|do|does|could|cannot) not|cannot|drawbacks?|should be interpreted|small sample|downsides?|not generali[sz]e)\b/i,
};

function sentences(chunks) {
  const pages = new Map();
  let last = null;
  for (const c of chunks) {
    // Passages overlap by 35 words; drop the repeat when joining them again.
    const w = c.text.split(" "),
      same = last?.page === c.page;
    pages.set(c.page, [...(pages.get(c.page) || []), ...(same ? w.slice(35) : w)]);
    last = c;
  }
  const out = [],
    cut = new Intl.Segmenter("en", { granularity: "sentence" }),
    half = Math.max(...pages.keys()) / 2;
  for (const [page, w] of pages) {
    let text = w.join(" ");
    // Drop the authors and addresses that sit before the abstract.
    if (page === 1) text = text.replace(/^.*?\bAbstract\b[\s.:—-]*/is, "");
    const refs =
      page >= half
        ? text.search(/\b(References|REFERENCES|Bibliography|BIBLIOGRAPHY)\b(?=\s+(\[?\d|[A-Z]))/)
        : -1;
    if (refs >= 0) text = text.slice(0, refs);
    let held = "";
    for (const { segment } of cut.segment(text)) {
      held += segment;
      if (/\b(et al|Fig|Figs|Eq|Sec|Tab|vs|cf|e\.g|i\.e|Dr|No)\.\s*$/.test(held)) continue;
      out.push({ page, text: held.trim() });
      held = "";
    }
    if (refs >= 0) break;
  }
  return out;
}

const readable = (s) => {
  const n = s.split(/\s+/).length;
  return (
    n >= 9 &&
    n <= 60 &&
    /^[A-Z]/.test(s) &&
    /[.!?]["”)]?$/.test(s) &&
    (s.match(/[\p{L}\s]/gu)?.length || 0) / s.length > 0.88
  );
};

export function keySentences(paper, chunks, each = 2) {
  if (!chunks.length) return [];
  const topic = new Set(tokens(`${paper.title} ${paper.abstract || ""}`)),
    used = new Set(),
    parts = [];
  const all = sentences(chunks).filter((s) => readable(s.text)),
    pages = Math.max(...chunks.map((c) => c.page));
  for (const [label, cue] of Object.entries(CUES)) {
    const best = all
      .filter((s) => cue.test(s.text) && !used.has(s.text))
      .map((s) => {
        const t = [...new Set(tokens(s.text))],
          on = t.filter((w) => topic.has(w)).length / Math.sqrt(t.length || 1);
        // Openings state the question; endings state the limits.
        const place =
          label === "Limitations" ? s.page / pages : label === "Question" ? 1 - s.page / pages : 0.5;
        return {
          ...s,
          score:
            on +
            place +
            (label === "Limitations" && /limitation|future|drawback|downside/i.test(s.text) ? 1.5 : 0),
        };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, each)
      .sort((a, b) => a.page - b.page);
    if (!best.length) continue;
    parts.push({ text: `${parts.length ? "\n" : ""}**${label}**\n`, cites: [] });
    for (const s of best) {
      used.add(s.text);
      parts.push(
        { text: `- ${s.text}`, cites: [{ key: "", paperId: paper.id, page: s.page, quote: s.text }] },
        { text: "\n", cites: [] },
      );
    }
  }
  return parts;
}
