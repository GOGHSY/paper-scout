// The first run: pick topics, take journals off the shelf, and go.
import { getSettings, saveSettings } from "../lib/settings.js";
import { words } from "../lib/text.js";
import { WELL_KNOWN, sameJournal, journalSearch } from "../lib/journals.js";
import { cloth } from "../lib/cover.js";
import { icon } from "../lib/icons.js";
import { h, fill, busy } from "../lib/ui.js";
import { checkNow } from "../shell.js";

const IDEAS = [
  "large language models",
  "protein design",
  "climate adaptation",
  "visual cortex",
  "gene editing",
  "battery materials",
  "sleep and memory",
  "exoplanet atmospheres",
];

export async function welcomePage() {
  let s = await getSettings();
  const save = async (change) => {
    s = { ...s, ...change }; // right away, so a second quick click builds on this one
    draw();
    await saveSettings(change);
  };

  const box = h("input", { placeholder: "A topic, such as protein design", "aria-label": "Topic" });
  const addTopic = async (text) => {
    const name = text.trim();
    const known = s.topics.some((t) => t.name.toLowerCase() === name.toLowerCase());
    // Emptied before saving, so it can't wipe what is typed in the meantime.
    box.value = "";
    box.focus();
    if (words(name).length && !known)
      await save({ topics: [...s.topics, { id: crypto.randomUUID(), name, keywords: [name], exclude: [] }] });
  };
  box.onkeydown = (e) => {
    if (e.key === "Enter") addTopic(box.value);
  };

  const has = (j) => s.journals.some((x) => sameJournal(x, j));
  const toggleJournal = ({ name, issns }) => {
    const j = { name, issns };
    return save({ journals: has(j) ? s.journals.filter((x) => !sameJournal(x, j)) : [...s.journals, j] });
  };
  const volume = (name, label, picked, onclick) =>
    h(
      "button",
      { class: `volume cloth c${cloth(name)}`, "aria-pressed": String(picked), title: name, onclick },
      h("span", {}, label),
    );

  const topics = h("div", { class: "row" });
  const ideas = h("div", { class: "row" });
  const shelf = h("div", { class: "volumes" });
  const missing = h("p", { class: "muted", "aria-live": "polite" });
  const find = busy("Looking for papers…", async () => {
    // Anything still in the box counts, even without pressing Add.
    if (box.value.trim()) await addTopic(box.value);
    await checkNow();
  });
  const go = h("button", { class: "primary large", onclick: find }, "Find my papers");
  const search = journalSearch({
    key: s.openAlexKey,
    has,
    add: (j) => save({ journals: [...s.journals, j] }),
  });

  function draw() {
    fill(
      topics,
      s.topics.map((t) =>
        h(
          "span",
          { class: "chip" },
          t.name,
          h(
            "button",
            {
              "aria-label": `Remove ${t.name}`,
              onclick: () => save({ topics: s.topics.filter((x) => x !== t) }),
            },
            icon("close", 15),
          ),
        ),
      ),
    );
    const left = IDEAS.filter((i) => !s.topics.some((t) => t.name === i));
    fill(
      ideas,
      left.map((i) => h("button", { class: "idea", onclick: () => addTopic(i) }, icon("plus", 14), i)),
    );
    const extra = s.journals.filter((j) => !WELL_KNOWN.some((w) => sameJournal(w, j)));
    const focused = document.activeElement?.closest?.(".volume")?.title;
    fill(
      shelf,
      volume("arXiv", "arXiv", s.arxiv, () => save({ arxiv: !s.arxiv })),
      WELL_KNOWN.map((j) => volume(j.name, j.short || j.name, has(j), () => toggleJournal(j))),
      extra.map((j) => volume(j.name, j.name, true, () => toggleJournal(j))),
    );
    if (focused) [...shelf.children].find((v) => v.title === focused)?.focus();
    const needTopic = !s.topics.length;
    const needSource = !s.journals.length && !s.arxiv;
    go.disabled = needTopic || needSource;
    missing.textContent = needTopic
      ? "Add a topic to start."
      : needSource
        ? "Now take at least one journal off the shelf."
        : "You can change all of this later in Settings.";
  }
  draw();

  return h(
    "div",
    { class: "view welcome" },
    h(
      "header",
      {},
      h("h1", {}, "What do you want to keep up with?"),
      h(
        "p",
        { class: "lead" },
        "Paper Scout checks the journals you choose and brings you the new papers that fit.",
      ),
    ),
    h(
      "section",
      {},
      h(
        "div",
        { class: "bigfield" },
        box,
        h("button", { class: "soft", onclick: () => addTopic(box.value) }, "Add"),
      ),
      topics,
      ideas,
    ),
    h("section", {}, h("h2", {}, "Which journals should it watch?"), shelf, search),
    h("footer", { class: "row" }, go, missing),
  );
}
