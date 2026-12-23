// The frame around every page: the sidebar, and the few actions pages share.
import * as db from "./lib/db.js";
import { getSettings } from "./lib/settings.js";
import { feed, inLibrary, check } from "./lib/store.js";
import { icon } from "./lib/icons.js";
import { h, fill, toast } from "./lib/ui.js";
import { vaultLabel, quickSettings } from "./lib/vaultui.js";

export const TABS = { feed: "Feed", library: "Library", map: "Paper map", ask: "Ask", settings: "Settings" };
export const main = h("main");
const nav = h("nav", { class: "side", "aria-label": "Main" });
document.body.append(h("div", { class: "shell" }, nav, main));

// app.js listens for this and draws the current page again.
export const reload = () => dispatchEvent(new Event("reload-page"));

export async function drawNav(tab) {
  const papers = await db.all("papers"),
    unseen = (await feed()).filter((r) => r.paper.unseen).length,
    lib = papers.filter(inLibrary).length;
  fill(
    nav,
    h(
      "div",
      { class: "brand" },
      h("img", { src: "icons/icon-96.png", alt: "" }),
      h("span", {}, "Paper Scout"),
    ),
    ...Object.entries(TABS).map(([id, label]) =>
      h(
        "a",
        { href: `#${id}`, "aria-current": id === tab && "page" },
        icon(id),
        h("span", {}, label),
        id === "feed" && unseen > 0 && h("span", { class: "count new" }, unseen),
        id === "library" && lib > 0 && h("span", { class: "count" }, lib),
      ),
    ),
    h(
      "button",
      { class: "vaultbtn", title: "Change where your papers go", onclick: () => quickSettings(reload) },
      icon("vault"),
      h(
        "span",
        { class: "grow" },
        h("small", {}, "Obsidian vault"),
        h("span", { class: "vaultname" }, vaultLabel(await getSettings())),
      ),
    ),
  );
}

export async function checkNow() {
  const { added, problems } = await check();
  toast(
    added
      ? `${added} new ${added === 1 ? "paper" : "papers"}`
      : problems.length
        ? "The check had problems"
        : "No new papers since last time",
  );
  if (["", "#feed"].includes(location.hash)) reload();
}
