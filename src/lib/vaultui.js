// Choosing where papers go. The same panel is used on the Settings page and in the dialog behind the vault button.
import { h, fill, toast, busy } from "./ui.js";
import { getSettings, saveSettings } from "./settings.js";
import { createVault, showVault } from "./vault.js";
import { icon } from "./icons.js";
import { dialog } from "./dialog.js";
import { theme, setTheme } from "./theme.js";

const same = (a, b) => a.mode === b.mode && a.name.toLowerCase() === b.name.toLowerCase();
export const vaultLabel = (s) =>
  s.obsidianMode === "rest" ? "Obsidian plugin" : s.obsidianVault || "Currently open";
const field = (label, control, hint) =>
  h(
    "label",
    { class: "field" },
    h("span", {}, label),
    control,
    hint && h("span", { class: "muted small" }, hint),
  );

export async function vaultPanel(onChange = () => {}) {
  let s = await getSettings();
  const group = `vault-${crypto.randomUUID()}`,
    list = h("div", { class: "choices" }),
    state = h("div", { "aria-live": "polite" });
  const save = async (change) => {
    s = await saveSettings(change);
    onChange(s);
  };
  const pick = async (v) => {
    await save({ obsidianMode: v.mode, obsidianVault: v.name, vaultPath: v.path || "", vaultChosen: true });
    draw();
  };
  const input = (key, props = {}) =>
    h("input", {
      value: s[key],
      ...props,
      onchange: async (e) => {
        await save({ [key]: e.target.value.trim() });
        toast("Saved");
      },
    });
  const now = () => ({ mode: s.obsidianMode, name: s.obsidianMode === "rest" ? "" : s.obsidianVault });

  const choice = (v, title, text, ...extra) =>
    h(
      "div",
      { class: "choice" },
      h(
        "label",
        {},
        h("input", { type: "radio", name: group, checked: same(v, now()), onchange: () => pick(v) }),
        h("span", {}, h("b", {}, title), h("span", { class: "muted small" }, text)),
      ),
      extra,
    );
  const forget = (v) =>
    h(
      "button",
      {
        class: "quiet square",
        "aria-label": `Remove ${v.name} from this list`,
        title: "Remove from this list. The vault itself stays.",
        onclick: async () => {
          await save({
            vaults: s.vaults.filter((x) => !same(x, v)),
            ...(same(v, now()) && { obsidianMode: "app", obsidianVault: "", vaultPath: "" }),
          });
          draw();
        },
      },
      icon("close", 15),
    );

  function draw() {
    fill(
      list,
      choice(
        { mode: "app", name: "" },
        "Whichever vault is open in Obsidian",
        "Notes only. No name to type.",
      ),
      s.vaults.map((v) =>
        v.mode === "folder"
          ? choice(
              v,
              v.name,
              "Notes and PDFs, in your Downloads folder.",
              h("button", { class: "quiet", onclick: busy(null, () => showVault(v.path)) }, "Show folder"),
              forget(v),
            )
          : choice(v, v.name, "Notes only, through the Obsidian app.", forget(v)),
      ),
      choice(
        { mode: "rest", name: "" },
        "Local REST API plugin",
        "Notes and PDFs into any vault. Needs that plugin in Obsidian.",
      ),
      s.obsidianMode === "rest" &&
        h(
          "div",
          { class: "two inset" },
          field("Plugin address", input("obsidianUrl")),
          field("Plugin API key", input("obsidianToken", { type: "password", autocomplete: "off" })),
        ),
    );
  }
  draw();

  const have = h("input", { placeholder: "Name shown in Obsidian" }),
    fresh = h("input", { value: "Paper vault" });
  const add = async () => {
    const v = { mode: "app", name: have.value.trim() };
    if (!v.name) return have.focus();
    await save({ vaults: [...s.vaults.filter((x) => !same(x, v)), v] });
    have.value = "";
    await pick(v);
    toast(`Papers now go to “${v.name}”`);
  };
  have.onkeydown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      add();
    }
  };
  const make = h(
    "button",
    {
      onclick: busy("Creating…", async () => {
        if (!fresh.value.trim()) return fresh.focus();
        const r = await createVault(fresh.value, (i, n) =>
          fill(state, h("p", { role: "status" }, `Paper ${i} of ${n}…`)),
        );
        s = await getSettings();
        onChange(s);
        draw();
        fresh.value = s.obsidianVault;
        fill(
          state,
          h(
            "p",
            { role: "status" },
            `Added ${r.notes} ${r.notes === 1 ? "note" : "notes"}. ${r.pdfs} of ${r.pdfs + r.noPdf} papers have their PDF.${r.noPdf ? " For the rest, open the paper here, add its PDF, then send it again." : ""}`,
          ),
          h(
            "p",
            { class: "small" },
            "One last step in Obsidian: open the vault switcher, choose “Open folder as vault” and pick ",
            h("b", { title: s.vaultPath }, s.vaultPath.split(/[\\/]/).filter(Boolean).slice(-2).join(" / ")),
            ".",
          ),
        );
      }),
    },
    "Create vault",
  );

  return h(
    "div",
    { class: "stack vaults" },
    list,
    h(
      "div",
      { class: "two" },
      h(
        "div",
        { class: "addto" },
        field("Add a vault you have", have),
        h("button", { onclick: add }, "Add vault"),
      ),
      h("div", { class: "addto" }, field("New vault's name", fresh), make),
    ),
    h(
      "p",
      { class: "muted small" },
      "New vaults are made in Downloads, the only place a browser extension can write files.",
    ),
    state,
    field("Folder inside the vault", input("obsidianFolder")),
  );
}

// Asks where papers should go. Resolves to false if the question was closed.
export async function chooseVault(title, intro, action) {
  const panel = await vaultPanel();
  const ok = await new Promise((done) =>
    dialog(
      title,
      h("div", { class: "stack" }, h("p", { class: "muted" }, intro), panel),
      (close) => h("button", { class: "primary", onclick: close }, action),
      done,
    ),
  );
  if (ok) await saveSettings({ vaultChosen: true });
  return ok;
}

export const themePicker = () => {
  const el = h("div", { class: "seg", role: "group", "aria-label": "Appearance" });
  const draw = () =>
    fill(
      el,
      [
        ["", "System"],
        ["light", "Light"],
        ["dark", "Dark"],
      ].map(([v, l]) =>
        h(
          "button",
          {
            "aria-pressed": String(theme() === v),
            onclick: () => {
              setTheme(v);
              draw();
            },
          },
          l,
        ),
      ),
    );
  draw();
  return el;
};

export async function quickSettings(onClose) {
  const s = await getSettings();
  dialog(
    "Settings",
    h(
      "div",
      { class: "stack" },
      h("h3", {}, "Obsidian vault"),
      await vaultPanel(),
      h("h3", {}, "Appearance"),
      h("div", {}, themePicker()),
      h(
        "label",
        { class: "check" },
        h("input", {
          type: "checkbox",
          checked: s.notify,
          onchange: (e) => saveSettings({ notify: e.target.checked }),
        }),
        "Notify me about new papers",
      ),
    ),
    (close) => [
      h("a", { href: "app.html#settings", onclick: close }, "Topics, journals and all settings"),
      h("span", { class: "grow" }),
      h("button", { class: "primary", onclick: close }, "Done"),
    ],
    onClose,
  );
}
