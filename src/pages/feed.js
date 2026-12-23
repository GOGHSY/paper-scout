import { getSettings } from "../lib/settings.js";
import { feed, setStatus, patch, updateBadge } from "../lib/store.js";
import { stem, words } from "../lib/text.js";
import { shortAuthors } from "../lib/paper.js";
import { icon } from "../lib/icons.js";
import { h, toast, busy, fill, readerUrl, dateLabel } from "../lib/ui.js";
import { onKeys } from "../lib/keys.js";
import { drawNav, checkNow } from "../shell.js";
import { welcomePage } from "./welcome.js";

// Highlights the matched keyword's words inside a title or abstract.
function marked(text, keyword) {
  const want = new Set(words(keyword).map(stem));
  return text
    .split(/([\p{L}\p{N}]+)/u)
    .map((bit, i) => (i % 2 && want.has(stem(words(bit)[0] || "")) ? h("mark", {}, bit) : bit));
}

function paperCard(p, { why, keyword = "", actions, unseen }) {
  const abs = p.abstract && h("p", { class: "abstract" }, marked(p.abstract, keyword));
  const more =
    p.abstract?.length > 230 &&
    h(
      "button",
      {
        class: "quiet",
        "aria-expanded": "false",
        onclick: (e) => {
          const open = abs.classList.toggle("open");
          e.currentTarget.textContent = open ? "Show less" : "Full abstract";
          e.currentTarget.setAttribute("aria-expanded", open);
        },
      },
      "Full abstract",
    );
  return h(
    "article",
    { class: `paper${unseen ? " unseen" : ""}` },
    h("p", { class: "meta" }, h("b", {}, p.journal || "Unknown journal"), dateLabel(p.date)),
    h(
      "div",
      { class: "text" },
      h("a", { class: "title", href: readerUrl(p.id) }, marked(p.title, keyword)),
      p.authors?.length > 0 && h("p", { class: "small muted" }, shortAuthors(p)),
      abs,
      why && h("p", { class: "small muted" }, why),
      h("div", { class: "row" }, actions, more),
    ),
  );
}

// Moves the keyboard focus from paper to paper. Titles are links, so Enter already opens them.
const step = (by) => () => {
  const titles = [...document.querySelectorAll(".paper .title")];
  const at = titles.indexOf(document.activeElement?.closest(".paper")?.querySelector(".title"));
  const next = titles[at < 0 ? 0 : Math.min(titles.length - 1, Math.max(0, at + by))];
  next?.focus();
  next?.closest(".paper").scrollIntoView({ block: "center" });
};

// Presses a button on the focused paper, then moves on to the paper that takes its place.
const press = (name) => () => {
  const card = document.activeElement?.closest(".paper");
  if (!card) return false;
  const at = [...document.querySelectorAll(".paper")].indexOf(card);
  const list = card.parentElement;
  new MutationObserver((_, seen) => {
    seen.disconnect();
    const titles = list.querySelectorAll(".paper .title");
    titles[Math.min(at, titles.length - 1)]?.focus();
  }).observe(list, { childList: true });
  card.querySelector(`[data-does=${name}]`).click();
};

export async function feedPage(onLeave) {
  const [settings, rows, { lastRefresh }] = await Promise.all([
    getSettings(),
    feed(),
    browser.storage.local.get("lastRefresh"),
  ]);
  const ready = settings.topics.length && (settings.journals.length || settings.arxiv);
  if (!ready) return welcomePage();

  const list = h("div", { class: "papers" }),
    topic = h(
      "select",
      { "aria-label": "Topic", style: "width:auto" },
      h("option", { value: "" }, "All topics"),
      settings.topics.map((t) => h("option", { value: t.id }, t.name)),
    );
  const order = h(
    "select",
    { "aria-label": "Order", style: "width:auto" },
    h("option", { value: "best" }, "Best match first"),
    h("option", { value: "new" }, "Newest first"),
  );
  let limit = 40;
  const gone = new Set();
  const draw = () => {
    let shown = rows.filter(
      (r) => !gone.has(r.paper.id) && (!topic.value || r.matches.some((m) => m.topicId === topic.value)),
    );
    if (order.value === "new")
      shown = [...shown].sort((a, b) => (b.paper.date || "").localeCompare(a.paper.date || ""));
    const move = (p, status, text) =>
      busy(null, async () => {
        await setStatus(p.id, status);
        gone.add(p.id);
        draw();
        drawNav("feed");
        toast(text, {
          label: "Undo",
          run: async () => {
            await setStatus(p.id, "new");
            gone.delete(p.id);
            draw();
            drawNav("feed");
          },
        });
      });
    fill(
      list,
      ...shown.slice(0, limit).map(({ paper: p, matches, like }) =>
        paperCard(p, {
          unseen: p.unseen,
          keyword: matches[0].keyword,
          why: [
            `Matches “${matches[0].keyword}”`,
            settings.topics.length > 1 && ` in ${matches.map((m) => m.name).join(", ")}`,
            like && ` · like “${like.title.slice(0, 70)}${like.title.length > 70 ? "…" : ""}”`,
          ],
          actions: [
            h(
              "button",
              { class: "soft", "data-does": "save", onclick: move(p, "saved", "Saved to your library") },
              icon("save", 16),
              "Save",
            ),
            h(
              "button",
              {
                class: "quiet",
                onclick: () => {
                  location.href = readerUrl(p.id);
                },
              },
              "Read",
            ),
            h(
              "button",
              {
                class: "quiet",
                "data-does": "hide",
                onclick: move(p, "hidden", "Hidden. Similar papers will rank lower."),
              },
              "Not for me",
            ),
          ],
        }),
      ),
      shown.length > limit &&
        h(
          "button",
          {
            onclick: () => {
              limit += 40;
              draw();
            },
          },
          `Show more (${shown.length - limit} left)`,
        ),
      !shown.length &&
        h(
          "div",
          { class: "empty" },
          h(
            "p",
            {},
            lastRefresh
              ? `No papers to show from the last ${settings.daysBack} days. Try broader keywords or more journals.`
              : "Check for papers to fill your feed.",
          ),
          h(
            "button",
            {
              onclick: () => {
                location.hash = "settings";
              },
            },
            "Edit topics and journals",
          ),
        ),
    );
  };
  onLeave(onKeys({ j: step(1), k: step(-1), s: press("save"), x: press("hide") }));
  topic.onchange = order.onchange = draw;
  draw();
  // Seen once shown. The dots stay until the page is opened again.
  Promise.all(rows.filter((r) => r.paper.unseen).map((r) => patch(r.paper.id, { unseen: false }))).then(
    updateBadge,
  );
  return h(
    "div",
    { class: "view" },
    h(
      "div",
      { class: "head" },
      h(
        "div",
        {},
        h("h1", {}, "New papers"),
        h(
          "p",
          { class: "muted small" },
          lastRefresh
            ? `Last checked ${new Date(lastRefresh.at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}`
            : "Not checked yet",
        ),
      ),
      h(
        "div",
        { class: "row" },
        topic,
        order,
        h("button", { onclick: busy("Checking…", checkNow) }, icon("refresh", 16), "Check now"),
      ),
    ),
    lastRefresh?.problems?.length > 0 &&
      h("p", { class: "warn small" }, `Some results may be missing: ${lastRefresh.problems.join("; ")}.`),
    list,
  );
}
