// Keyboard shortcuts. They stay quiet while you type, while a dialog is open, and with Ctrl, Alt or Cmd held.
import { h } from "./ui.js";
import { dialog } from "./dialog.js";

const SHORTCUTS = {
  Feed: [
    ["J", "Next paper"],
    ["K", "Previous paper"],
    ["S", "Save"],
    ["X", "Not for me"],
    ["Enter", "Read"],
  ],
  Reader: [
    ["1 to 4", "Highlight the selected text: finding, method, question, limitation"],
    ["N", "Highlight and add a note"],
    ["/", "Find in paper"],
    ["+ and −", "Zoom"],
  ],
};

export function showShortcuts() {
  const table = (name) => [
    h("h3", {}, name),
    h(
      "dl",
      { class: "keys" },
      SHORTCUTS[name].map(([key, what]) => [h("dt", {}, h("kbd", {}, key)), h("dd", {}, what)]),
    ),
  ];
  dialog("Keyboard shortcuts", h("div", { class: "stack" }, Object.keys(SHORTCUTS).map(table)));
}

// Returns a function that turns the shortcuts off again.
export function onKeys(actions) {
  const listen = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector("dialog[open], .menu")) return;
    if (e.target.closest?.("input, textarea, select")) return;
    const run = e.key === "?" ? showShortcuts : actions[e.key.toLowerCase()];
    if (run && run() !== false) e.preventDefault();
  };
  addEventListener("keydown", listen);
  return () => removeEventListener("keydown", listen);
}
