import { searchJournals } from "./sources.js";
import { h, fill, busy } from "./ui.js";

// Shown on the first run. The ISSNs are checked against OpenAlex by `npm run test:live`.
export const WELL_KNOWN = [
  { name: "Nature", issns: ["0028-0836", "1476-4687"] },
  { name: "Science", issns: ["0036-8075", "1095-9203"] },
  { name: "Cell", issns: ["0092-8674", "1097-4172"] },
  { name: "The Lancet", issns: ["0140-6736", "1474-547X"] },
  {
    name: "Proceedings of the National Academy of Sciences",
    short: "PNAS",
    issns: ["0027-8424", "1091-6490"],
  },
  { name: "Nature Communications", short: "Nature Comms", issns: ["2041-1723"] },
  { name: "Science Advances", issns: ["2375-2548"] },
  { name: "eLife", issns: ["2050-084X"] },
  { name: "PLOS One", issns: ["1932-6203"] },
];

export const sameJournal = (a, b) => a.name === b.name || a.issns.some((i) => b.issns.includes(i));

// A search box with its results. has(journal) says if it was already added.
export function journalSearch({ key, has, add }) {
  const box = h("input", {
    type: "search",
    placeholder: "Journal name or ISSN",
    "aria-label": "Find a journal",
  });
  const results = h("div", { class: "results", hidden: true });
  const row = (j) =>
    h(
      "div",
      {},
      h(
        "div",
        { class: "grow" },
        j.name,
        h("p", { class: "muted small" }, [j.publisher, j.issns[0] || "no ISSN"].filter(Boolean).join(" · ")),
      ),
      h(
        "button",
        {
          disabled: has(j),
          onclick: async (e) => {
            e.currentTarget.disabled = true;
            e.currentTarget.textContent = "Added";
            await add(j);
          },
        },
        has(j) ? "Added" : "Add",
      ),
    );
  const search = busy("Searching…", async () => {
    if (!box.value.trim()) return box.focus();
    const found = await searchJournals(box.value, key);
    results.hidden = false;
    fill(
      results,
      found.map(row),
      !found.length && h("div", {}, "No journal found. Try its full name or its ISSN."),
    );
  });
  const go = h("button", { onclick: search }, "Search");
  box.onkeydown = (e) => {
    if (e.key === "Enter") go.click();
  };
  return [h("div", { class: "row" }, h("div", { class: "grow" }, box), go), results];
}
