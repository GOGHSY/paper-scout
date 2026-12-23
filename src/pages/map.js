import { forceSimulation, forceLink, forceManyBody, forceCollide, forceX, forceY } from "d3-force";
import * as db from "../lib/db.js";
import { getSettings } from "../lib/settings.js";
import { inLibrary, patch, setStatus, upsert, feed } from "../lib/store.js";
import { fetchLinks, findRelated, lookup } from "../lib/sources.js";
import { buildGraph, describeLink, LINK_KINDS } from "../lib/graph.js";
import { fold } from "../lib/text.js";
import { shortAuthors, year } from "../lib/paper.js";
import { icon } from "../lib/icons.js";
import { h, toast, busy, fill, readerUrl } from "../lib/ui.js";

const surname = (p) => {
  const w = (p.authors?.[0] || p.title).split(" ");
  return w.findLast((x) => x.replace(/\W/g, "").length > 1) || w.at(-1);
};
const short = (t) => (t.length > 46 ? `${t.slice(0, 45)}…` : t);
const WHY = {
  similar: "Found as similar",
  reference: "Found in references",
  citation: "Found as a citing paper",
};

export async function mapPage(onLeave) {
  const settings = await getSettings();
  let papers = [],
    nodes = [],
    links = [],
    selected = null,
    hover = null,
    alive = true;
  const view = { x: 0, y: 0, k: 1 },
    show = { feed: true, found: true },
    kinds = new Set(Object.keys(LINK_KINDS));
  const canvas = h("canvas", {
      role: "img",
      "aria-label": "Map of related papers. Use the search box and the side list to move between papers.",
    }),
    card = h("aside", { class: "mapcard", "aria-live": "polite" }),
    wrap = h(
      "div",
      { class: "mapwrap" },
      h("div", { style: "position:relative;min-width:0;min-height:0" }, canvas),
      card,
    );
  const ctx = canvas.getContext("2d");
  const sim = forceSimulation([])
    .force("charge", forceManyBody().strength(-190).distanceMax(500))
    .force("x", forceX(0).strength(0.05))
    .force("y", forceY(0).strength(0.06))
    .force(
      "collide",
      forceCollide((n) => n.r + 5),
    )
    .on("tick", () => draw());

  // Colours are resolved through a probe because canvas can't read light-dark().
  const probe = h("span", { hidden: true });
  document.body.append(probe);
  const color = (name) => {
    probe.style.color = `var(${name})`;
    return getComputedStyle(probe).color;
  };
  let paint;
  const readColors = () => {
    paint = {
      ink: color("--ink"),
      muted: color("--muted"),
      accent: color("--accent"),
      line: color("--line"),
      panel: color("--panel"),
      cites: color("--accent"),
      shared: "#d9822b",
      similar: "#8d96ab",
    };
  };
  readColors();

  const linked = (id) =>
    links
      .filter((l) => l.source.id === id || l.target.id === id)
      .map((l) => ({ link: l, other: l.source.id === id ? l.target : l.source }));

  function draw() {
    const dpr = devicePixelRatio || 1,
      w = canvas.clientWidth,
      ht = canvas.clientHeight;
    if (!w) return;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(ht * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(ht * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, ht);
    ctx.translate(w / 2 + view.x, ht / 2 + view.y);
    ctx.scale(view.k, view.k);
    const focus = hover || selected,
      near = focus && new Set([focus.id, ...linked(focus.id).map((x) => x.other.id)]);
    for (const l of links) {
      const on = !focus || l.source === focus || l.target === focus;
      ctx.globalAlpha = on ? 0.45 + 0.4 * l.weight : 0.1;
      ctx.strokeStyle = paint[l.kind];
      ctx.lineWidth = (l.kind === "cites" ? 2 : 1 + l.weight) / Math.sqrt(view.k);
      ctx.beginPath();
      ctx.moveTo(l.source.x, l.source.y);
      ctx.lineTo(l.target.x, l.target.y);
      ctx.stroke();
    }
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    for (const n of nodes) {
      ctx.globalAlpha = near && !near.has(n.id) ? 0.25 : 1;
      ctx.beginPath();
      ctx.arc(n.x, n.y, n.r, 0, 7);
      ctx.fillStyle = inLibrary(n.paper)
        ? paint.accent
        : n.paper.status === "new"
          ? paint.muted
          : paint.panel;
      ctx.fill();
      ctx.lineWidth = n === selected ? 4 : 2;
      ctx.strokeStyle = n === selected ? paint.ink : inLibrary(n.paper) ? paint.accent : paint.muted;
      ctx.stroke();
    }
    // Names go on last, most connected first, and skip any spot already taken.
    const size = 13 / view.k,
      taken = [];
    ctx.font = `500 ${size}px "Instrument Sans", system-ui, sans-serif`;
    ctx.lineWidth = 4 / view.k;
    ctx.lineJoin = "round";
    ctx.strokeStyle = paint.panel;
    const rank = (n) => (n === hover ? 1e6 : n === selected ? 1e5 : near?.has(n.id) ? 1e4 : 0) + n.r;
    for (const n of [...nodes].sort((a, b) => rank(b) - rank(a))) {
      if (near && !near.has(n.id)) continue;
      const t = n === hover || n === selected ? short(n.paper.title) : n.label,
        tw = ctx.measureText(t).width,
        box = [n.x - tw / 2, n.y + n.r + 3 / view.k, n.x + tw / 2, n.y + n.r + 3 / view.k + size * 1.2];
      if (taken.some((b) => b[0] < box[2] && b[2] > box[0] && b[1] < box[3] && b[3] > box[1])) continue;
      taken.push(box);
      ctx.globalAlpha = 1;
      ctx.strokeText(t, n.x, box[1]);
      ctx.fillStyle = paint.ink;
      ctx.fillText(t, n.x, box[1]);
    }
    ctx.globalAlpha = 1;
  }

  function rebuild(anchor) {
    const g = buildGraph(
      papers.filter(
        (p) => inLibrary(p) || (p.status === "new" && show.feed) || (p.status === "found" && show.found),
      ),
      { kinds: [...kinds] },
    );
    const old = new Map(nodes.map((n) => [n.id, n]));
    const degree = new Map();
    for (const l of g.links) for (const id of [l.source, l.target]) degree.set(id, (degree.get(id) || 0) + 1);
    nodes = g.nodes.map((n, i) => {
      const o = old.get(n.id),
        a = i * 2.4,
        d = 22 * Math.sqrt(i + 1);
      return {
        ...n,
        x: o?.x ?? (anchor?.x || 0) + Math.cos(a) * (anchor ? 60 : d),
        y: o?.y ?? (anchor?.y || 0) + Math.sin(a) * (anchor ? 60 : d),
        r: 6 + 2 * Math.sqrt(degree.get(n.id) || 0),
        label: `${surname(n.paper)} ${year(n.paper)}`,
      };
    });
    links = g.links;
    selected = nodes.find((n) => n.id === selected?.id) || null;
    hover = null;
    sim.nodes(nodes).force(
      "link",
      forceLink(links)
        .id((n) => n.id)
        .distance((l) => 120 - 45 * l.weight)
        .strength((l) => 0.15 + 0.3 * l.weight),
    );
    // Settle most of the way before the first frame, so the map doesn't open in a tangle.
    sim.alpha(anchor ? 0.6 : 1);
    if (!anchor || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      sim.stop();
      sim.tick(160);
      if (!anchor) fit();
      draw();
    } else sim.restart();
    drawCard();
  }

  function fit() {
    if (!nodes.length) return;
    const xs = nodes.map((n) => n.x),
      ys = nodes.map((n) => n.y),
      pad = 70,
      w = canvas.clientWidth || 700,
      ht = canvas.clientHeight || 500;
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    view.k = Math.max(0.15, Math.min(1.6, (w - pad * 2) / (x1 - x0 || 1), (ht - pad * 2) / (y1 - y0 || 1)));
    view.x = -((x0 + x1) / 2) * view.k;
    view.y = -((y0 + y1) / 2) * view.k;
  }

  function choose(n, center) {
    selected = n;
    if (n && center) {
      view.x = -n.x * view.k;
      view.y = -n.y * view.k;
    }
    drawCard();
    draw();
  }

  async function load() {
    papers = (await db.all("papers")).filter((p) => p.status !== "hidden");
    const ranked = new Set((await feed()).slice(0, 80).map((r) => r.paper.id));
    papers = papers.filter((p) => p.status !== "new" || ranked.has(p.id));
  }

  async function expand(n) {
    let p = n.paper;
    if (!p.refs?.length || !p.oaId) {
      const l = await fetchLinks([p], settings.openAlexKey).catch(() => ({}));
      if (l[p.id]) p = await patch(p.id, l[p.id]);
    }
    if (!p.abstract && p.id.startsWith("doi:")) {
      const full = await lookup(p.id, settings.openAlexKey).catch(() => null);
      if (full) p = await upsert(full);
    }
    const related = await findRelated(p, settings.openAlexKey);
    const before = await db.all("papers"),
      known = new Set(before.map((x) => x.id)),
      byTitle = new Map(before.map((x) => [fold(x.title), x]));
    let added = 0;
    for (const r of related) {
      // The same paper as preprint and journal version: keep the copy we have and let it take over the links.
      const twin = !known.has(r.id) && byTitle.get(fold(r.title));
      if (twin) {
        await patch(twin.id, {
          oaId: r.oaId,
          refs: r.refs?.length ? r.refs : twin.refs,
          citedBy: Math.max(r.citedBy || 0, twin.citedBy || 0),
        });
        continue;
      }
      if (!known.has(r.id)) added++;
      await upsert({ ...r, foundFrom: p.id }, "found");
    }
    show.found = true;
    foundBox.checked = true;
    await load();
    if (!alive) return;
    rebuild(nodes.find((x) => x.id === p.id));
    toast(added ? `${added} related papers added to the map` : "No related papers beyond those already here");
  }

  function drawCard() {
    if (!selected) {
      const lib = papers.filter(inLibrary).length;
      return fill(
        card,
        h("h2", {}, papers.length ? "Pick a paper" : "Nothing to map yet"),
        h(
          "p",
          { class: "muted" },
          papers.length
            ? `Click a dot to see what it connects to and to find more papers like it. The map has ${lib} from your library.`
            : "Save a paper from your feed, or open a PDF with the toolbar button. It will appear here with its links.",
        ),
      );
    }
    const p = selected.paper,
      near = linked(selected.id).sort((a, b) => b.link.weight - a.link.weight);
    fill(
      card,
      h("p", { class: "title" }, p.title),
      h(
        "p",
        { class: "muted small" },
        [p.journal, year(p), shortAuthors(p)].filter(Boolean).join(" · "),
        p.citedBy > 0 && ` · cited ${p.citedBy.toLocaleString()} times`,
      ),
      p.why && p.status === "found" && h("p", { class: "small muted" }, WHY[p.why]),
      h(
        "div",
        { class: "row" },
        h("button", { class: "primary", onclick: busy("Finding…", () => expand(selected)) }, "Find related"),
        h(
          "button",
          {
            onclick: () => {
              location.href = readerUrl(p.id);
            },
          },
          "Read",
        ),
        !inLibrary(p) &&
          h(
            "button",
            {
              onclick: busy(null, async () => {
                await setStatus(p.id, "saved");
                await load();
                rebuild(selected);
              }),
            },
            "Save",
          ),
        p.status === "found" &&
          h(
            "button",
            {
              class: "quiet",
              onclick: busy(null, async () => {
                await db.deletePaper(p.id);
                selected = null;
                await load();
                rebuild({ x: 0, y: 0 });
              }),
            },
            "Remove",
          ),
      ),
      p.abstract &&
        h("p", { class: "small" }, p.abstract.length > 420 ? `${p.abstract.slice(0, 420)}…` : p.abstract),
      near.length > 0 && h("h3", {}, `Connected to ${near.length}`),
      h(
        "div",
        { class: "linklist" },
        near.map(({ link, other }) =>
          h(
            "button",
            { onclick: () => choose(other, true) },
            other.paper.title,
            h("small", {}, describeLink(link, p.id)),
          ),
        ),
      ),
    );
  }

  const at = (e) => {
    const b = canvas.getBoundingClientRect();
    return {
      x: (e.clientX - b.left - b.width / 2 - view.x) / view.k,
      y: (e.clientY - b.top - b.height / 2 - view.y) / view.k,
    };
  };
  const hit = (e) => {
    const p = at(e);
    let best = null,
      d = Infinity;
    for (const n of nodes) {
      const x = Math.hypot(n.x - p.x, n.y - p.y);
      if (x < n.r + 7 / view.k && x < d) {
        best = n;
        d = x;
      }
    }
    return best;
  };
  let drag = null;
  canvas.onpointerdown = (e) => {
    drag = { node: hit(e), x: e.clientX, y: e.clientY, moved: false };
    canvas.setPointerCapture(e.pointerId);
  };
  canvas.onpointermove = (e) => {
    if (!drag) {
      const n = hit(e);
      if (n !== hover) {
        hover = n;
        canvas.classList.toggle("over", !!n);
        draw();
      }
      return;
    }
    if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 4) return;
    drag.moved = true;
    if (drag.node) {
      const p = at(e);
      drag.node.fx = p.x;
      drag.node.fy = p.y;
      sim.alphaTarget(0.2).restart();
    } else {
      view.x += e.movementX;
      view.y += e.movementY;
      draw();
    }
  };
  canvas.onpointerup = canvas.onpointercancel = (e) => {
    if (!drag) return;
    if (drag.node && drag.moved) {
      drag.node.fx = drag.node.fy = null;
      sim.alphaTarget(0);
    } else if (!drag.moved && e.type === "pointerup") choose(drag.node);
    drag = null;
  };
  const zoom = (f, cx = 0, cy = 0) => {
    const k = Math.max(0.15, Math.min(4, view.k * f)),
      r = k / view.k;
    view.x = cx - (cx - view.x) * r;
    view.y = cy - (cy - view.y) * r;
    view.k = k;
    draw();
  };
  canvas.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      const b = canvas.getBoundingClientRect();
      zoom(
        Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.002)),
        e.clientX - b.left - b.width / 2,
        e.clientY - b.top - b.height / 2,
      );
    },
    { passive: false },
  );
  canvas.parentElement.append(
    h(
      "div",
      { class: "maptools" },
      h("button", { class: "square", "aria-label": "Zoom in", onclick: () => zoom(1.3) }, icon("plus")),
      h("button", { class: "square", "aria-label": "Zoom out", onclick: () => zoom(1 / 1.3) }, icon("minus")),
      h(
        "button",
        {
          onclick: () => {
            fit();
            draw();
          },
        },
        "Fit",
      ),
    ),
  );

  const search = h("input", {
    type: "search",
    placeholder: "Find a paper on the map",
    "aria-label": "Find a paper on the map",
    style: "width:300px;max-width:100%",
    onkeydown: (e) => {
      if (e.key !== "Enter" || !e.target.value.trim()) return;
      const want = fold(e.target.value).split(/\s+/),
        n = nodes.find((x) =>
          want.every((w) => fold(`${x.paper.title} ${(x.paper.authors || []).join(" ")}`).includes(w)),
        );
      n ? choose(n, true) : toast("Not on the map");
    },
  });
  const box = (label, on, change, mark) =>
    h(
      "label",
      {},
      h("input", {
        type: "checkbox",
        checked: on,
        onchange: (e) => {
          change(e.target.checked);
          rebuild();
        },
      }),
      mark,
      label,
    );
  const foundBoxLabel = box(
      "Discovered",
      true,
      (v) => {
        show.found = v;
      },
      h("span", { class: "dot", style: "border-color:var(--muted)" }),
    ),
    foundBox = foundBoxLabel.querySelector("input");
  const legend = h(
    "div",
    { class: "legend" },
    h(
      "span",
      { class: "row", style: "gap:6px" },
      h("span", { class: "dot", style: "border-color:var(--accent);background:var(--accent)" }),
      "Library",
    ),
    box(
      "Feed",
      true,
      (v) => {
        show.feed = v;
      },
      h("span", { class: "dot", style: "border-color:var(--muted);background:var(--muted)" }),
    ),
    foundBoxLabel,
    Object.entries(LINK_KINDS).map(([k, l]) =>
      box(
        l,
        true,
        (v) => {
          v ? kinds.add(k) : kinds.delete(k);
        },
        h("i", { style: `border-color:${paint[k]}` }),
      ),
    ),
  );

  const resize = new ResizeObserver(() => draw());
  resize.observe(canvas);
  const dark = matchMedia("(prefers-color-scheme: dark)"),
    recolor = () => {
      readColors();
      draw();
    };
  dark.addEventListener("change", recolor);
  addEventListener("themechange", recolor);
  onLeave(() => {
    alive = false;
    sim.stop();
    resize.disconnect();
    dark.removeEventListener("change", recolor);
    removeEventListener("themechange", recolor);
    probe.remove();
  });

  await load();
  requestAnimationFrame(() => {
    rebuild();
    const id = decodeURIComponent(location.hash.split("/").slice(1).join("/"));
    const n = id && nodes.find((x) => x.id === id);
    if (n) choose(n, true);
  });
  // Reference lists are fetched once per paper, then kept. A paper with none is asked about again after a week, since new papers get indexed late.
  const stale = papers.filter((p) => !p.refs?.length && !(p.linksAt > Date.now() - 7 * 864e5));
  if (stale.length)
    fetchLinks(stale, settings.openAlexKey)
      .then(async (found) => {
        for (const p of stale) await patch(p.id, { ...found[p.id], linksAt: Date.now() });
        if (alive && Object.keys(found).length) {
          await load();
          if (alive) rebuild();
        }
      })
      .catch((e) => alive && toast(`Citation links are missing for now: ${e.message}`));

  return h(
    "div",
    { class: "stack" },
    h(
      "div",
      { class: "head" },
      h("h1", {}, "Paper map"),
      h("div", { class: "searchbox" }, icon("search"), search),
    ),
    legend,
    wrap,
  );
}
