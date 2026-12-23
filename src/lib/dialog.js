import { h } from "./ui.js";
import { icon } from "./icons.js";

// foot(close) returns the buttons at the bottom. onClose(ok) gets true when one of them called close().
export function dialog(title, body, foot, onClose) {
  const head = h(
    "div",
    { class: "head" },
    h("h2", {}, title),
    h("button", { class: "quiet square", "aria-label": "Close", onclick: () => el.close() }, icon("close")),
  );
  const el = h("dialog", { class: "sheetbox", "aria-label": title }, head, body);
  if (foot)
    el.append(
      h(
        "div",
        { class: "row foot" },
        foot(() => el.close("ok")),
      ),
    );
  el.addEventListener("close", () => {
    el.remove();
    onClose?.(el.returnValue === "ok");
  });
  el.addEventListener("click", (e) => {
    if (e.target === el) el.close();
  });
  document.body.append(el);
  el.showModal();
}
