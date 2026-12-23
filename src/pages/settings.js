import { getSettings, saveSettings } from "../lib/settings.js";
import { schedule } from "../lib/store.js";
import { journalSearch, sameJournal } from "../lib/journals.js";
import { makeBackup, restoreBackup } from "../lib/backup.js";
import { download } from "../lib/vault.js";
import { showShortcuts } from "../lib/keys.js";
import { words } from "../lib/text.js";
import { MODELS } from "../lib/claude.js";
import { icon } from "../lib/icons.js";
import { h, toast, busy, fill } from "../lib/ui.js";
import { vaultPanel, themePicker } from "../lib/vaultui.js";
import { drawNav, checkNow, reload } from "../shell.js";

const plural = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;

function backupSection() {
  const pdfs = h("input", { type: "checkbox", checked: true });
  const file = h("input", { type: "file", accept: ".jsonl", hidden: true, "aria-label": "Backup file" });
  const save = busy("Saving…", async () => {
    const { version } = browser.runtime.getManifest();
    const name = `paper-scout-backup-${new Date().toISOString().slice(0, 10)}.jsonl`;
    const item = await download(name, await makeBackup({ pdfs: pdfs.checked, version }));
    toast(`Saved ${item.filename.split(/[\\/]/).pop()} in Downloads`);
  });
  const pick = h("button", { onclick: () => file.click() }, "Restore from a backup");
  file.onchange = async () => {
    if (!file.files[0]) return;
    pick.disabled = true;
    try {
      const n = await restoreBackup(file.files[0]);
      await schedule();
      reload();
      const added = [plural(n.papers, "paper"), plural(n.highlights, "highlight"), plural(n.pdfs, "PDF")];
      const skipped = n.skipped ? ` ${plural(n.skipped, "damaged record")} left out.` : "";
      toast(`Added ${added.join(", ")}.${skipped}`);
    } catch (e) {
      toast(e.message);
    }
    pick.disabled = false;
    file.value = "";
  };
  return h(
    "section",
    { class: "section" },
    h(
      "header",
      {},
      h("h2", {}, "Backup"),
      h(
        "p",
        { class: "small muted" },
        "Removing the extension deletes your library. A backup brings it back.",
      ),
    ),
    h(
      "div",
      {},
      h("label", { class: "check" }, pdfs, "Include the PDFs"),
      h("div", { class: "row" }, h("button", { onclick: save }, "Download a backup"), pick, file),
      h(
        "p",
        { class: "muted small" },
        "API keys are never put in a backup. Restoring adds what is missing and changes nothing you already have.",
      ),
    ),
  );
}

const aboutSection = () =>
  h(
    "section",
    { class: "section" },
    h("header", {}, h("h2", {}, "About")),
    h(
      "div",
      {},
      h(
        "p",
        {},
        `Paper Scout ${browser.runtime.getManifest().version} is open source under the MIT license. Paper data comes from OpenAlex, Crossref and arXiv.`,
      ),
      h(
        "div",
        { class: "row" },
        h("button", { onclick: showShortcuts }, "Keyboard shortcuts"),
        h(
          "a",
          { href: browser.runtime.getURL("THIRD_PARTY_LICENSES.txt"), target: "_blank" },
          "Licenses of the software inside",
        ),
      ),
    ),
  );

export async function settingsPage() {
  let s = await getSettings();
  const save = async (change) => {
    s = { ...s, ...change }; // right away, so a second quick click builds on this one
    await saveSettings(change);
  };
  const bind = (key, props = {}) =>
    h("input", {
      value: s[key],
      ...props,
      onchange: async (e) => {
        await save({
          [key]:
            props.type === "number"
              ? Math.min(+props.max, Math.max(+props.min, +e.target.value || +props.min))
              : e.target.value.trim(),
        });
        e.target.value = s[key];
        if (key === "refreshHours") await schedule();
        toast("Saved");
      },
    });
  const toggle = (key, label, after) =>
    h(
      "label",
      { class: "check" },
      h("input", {
        type: "checkbox",
        checked: s[key],
        onchange: async (e) => {
          await save({ [key]: e.target.checked });
          after?.();
        },
      }),
      label,
    );
  const field = (label, control, hint) =>
    h(
      "label",
      { class: "field" },
      h("span", {}, label),
      control,
      hint && h("span", { class: "muted small", style: "font-weight:400" }, hint),
    );

  const topics = h("div", { class: "stack" });
  const split = (v) =>
    v
      .split(/[,\n]/)
      .map((x) => x.trim())
      .filter((x) => words(x).length);
  const drawTopics = () =>
    fill(
      topics,
      ...s.topics.map((t) =>
        h(
          "div",
          { class: "row" },
          h(
            "div",
            { class: "grow" },
            h("b", {}, t.name),
            h(
              "p",
              { class: "muted small" },
              t.keywords.join(", "),
              t.exclude?.length > 0 && ` · not: ${t.exclude.join(", ")}`,
            ),
          ),
          h(
            "button",
            {
              onclick: () => {
                name.value = t.name;
                keys.value = t.keywords.join(", ");
                not.value = (t.exclude || []).join(", ");
                editing = t.id;
                add.textContent = "Save topic";
                name.focus();
              },
            },
            "Edit",
          ),
          h(
            "button",
            {
              class: "quiet",
              onclick: async () => {
                await save({ topics: s.topics.filter((x) => x.id !== t.id) });
                drawTopics();
              },
            },
            "Remove",
          ),
        ),
      ),
    );
  let editing = "";
  const name = h("input", { placeholder: "Protein design" }),
    keys = h("input", { placeholder: 'protein design, "diffusion model", inverse folding' }),
    not = h("input", { placeholder: "optional" });
  const add = h(
    "button",
    {
      class: "primary",
      onclick: async () => {
        const keywords = split(keys.value).length ? split(keys.value) : split(name.value);
        if (!keywords.length) {
          toast("Type at least one keyword");
          return keys.focus();
        }
        const t = {
          id: editing || crypto.randomUUID(),
          name: name.value.trim() || keywords[0],
          keywords,
          exclude: split(not.value),
        };
        await save({ topics: editing ? s.topics.map((x) => (x.id === editing ? t : x)) : [...s.topics, t] });
        editing = "";
        name.value = keys.value = not.value = "";
        add.textContent = "Add topic";
        drawTopics();
      },
    },
    "Add topic",
  );
  drawTopics();

  const picked = h("div", { class: "row" });
  const drawJournals = () =>
    fill(
      picked,
      ...s.journals.map((j) =>
        h(
          "span",
          { class: "chip" },
          j.name,
          h(
            "button",
            {
              "aria-label": `Remove ${j.name}`,
              onclick: async () => {
                await save({ journals: s.journals.filter((x) => x.name !== j.name) });
                drawJournals();
              },
            },
            icon("close", 15),
          ),
        ),
      ),
    );
  drawJournals();
  const search = journalSearch({
    key: s.openAlexKey,
    has: (j) => s.journals.some((x) => sameJournal(x, j)),
    add: async (j) => {
      await save({ journals: [...s.journals, j] });
      drawJournals();
    },
  });

  const cats = field(
    "arXiv categories",
    bind("arxivCategories", { placeholder: "cs.CL, q-bio.NC" }),
    "Leave empty for all of arXiv.",
  );
  cats.hidden = !s.arxiv;
  return h(
    "div",
    { class: "view" },
    h("h1", {}, "Settings"),
    h(
      "section",
      { class: "section" },
      h(
        "header",
        {},
        h("h2", {}, "Topics"),
        h("p", { class: "small muted" }, "What you want to hear about."),
      ),
      h(
        "div",
        {},
        topics,
        h("div", { class: "two" }, field("Name", name), field("Leave out papers about", not)),
        field(
          "Keywords",
          keys,
          "Separate with commas. A paper needs every word of at least one keyword. Use quotes for an exact phrase.",
        ),
        h("div", {}, add),
      ),
    ),
    h(
      "section",
      { class: "section" },
      h("header", {}, h("h2", {}, "Journals"), h("p", { class: "small muted" }, "Where to look for it.")),
      h(
        "div",
        {},
        picked,
        search,
        toggle("arxiv", "Also watch arXiv preprints", () => {
          cats.hidden = !s.arxiv;
        }),
        cats,
      ),
    ),
    h(
      "section",
      { class: "section" },
      h(
        "header",
        {},
        h("h2", {}, "Checking"),
        h("p", { class: "small muted" }, "How often, and how far back."),
      ),
      h(
        "div",
        {},
        h(
          "div",
          { class: "two" },
          field("Look back (days)", bind("daysBack", { type: "number", min: 1, max: 180 })),
          field("Check every (hours)", bind("refreshHours", { type: "number", min: 1, max: 168 })),
        ),
        toggle("notify", "Notify me about new papers"),
        field("OpenAlex key (optional)", bind("openAlexKey", { type: "password", autocomplete: "off" }), [
          "Works without one. A ",
          h(
            "a",
            { href: "https://openalex.org/settings/api", target: "_blank", rel: "noopener" },
            "free key",
          ),
          " raises the daily limit.",
        ]),
        h(
          "div",
          {},
          h(
            "button",
            {
              class: "primary",
              onclick: busy("Checking…", async () => {
                if (!s.topics.length || !(s.journals.length || s.arxiv))
                  return toast("Add a topic and a journal first");
                await checkNow();
                location.hash = "feed";
              }),
            },
            "Check for papers now",
          ),
        ),
      ),
    ),
    h(
      "section",
      { class: "section" },
      h(
        "header",
        {},
        h("h2", {}, "Obsidian"),
        h("p", { class: "small muted" }, "Where your papers and notes go. Switch any time."),
      ),
      h("div", {}, await vaultPanel(() => drawNav("settings"))),
    ),
    h(
      "section",
      { class: "section" },
      h("header", {}, h("h2", {}, "Appearance")),
      h("div", {}, h("div", {}, themePicker())),
    ),
    h(
      "section",
      { class: "section" },
      h(
        "header",
        {},
        h("h2", {}, "Claude answers (optional)"),
        h(
          "p",
          { class: "small muted" },
          "Everything else works without AI, and nothing is sent to Claude unless you add a key. With one you also get written answers and paper briefs, billed to your Claude Console account.",
        ),
      ),
      h(
        "div",
        {},
        field(
          "API key",
          bind("claudeKey", { type: "password", autocomplete: "off", placeholder: "sk-ant-…" }),
          [
            "Create one in the ",
            h(
              "a",
              { href: "https://platform.claude.com/settings/keys", target: "_blank", rel: "noopener" },
              "Claude Console",
            ),
            ". It is stored unencrypted in this browser profile, so set a spending limit on it.",
          ],
        ),
        field(
          "Model",
          h(
            "select",
            { onchange: (e) => save({ claudeModel: e.target.value }) },
            MODELS.map((m) => h("option", { value: m.id, selected: m.id === s.claudeModel }, m.label)),
          ),
        ),
      ),
    ),
    backupSection(),
    aboutSection(),
  );
}
