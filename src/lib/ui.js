// Tiny DOM helper. Text always goes in as text nodes, so nothing from a paper or a website can run as HTML.
export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else if (k === "value" || k === "checked" || k === "selected") el[k] = v;
    else if (k === "href" && !/^(https?:|#|[a-z]+\.html|moz-extension:)/i.test(v)) continue;
    else el.setAttribute(k, v === true ? "" : v);
  }
  el.append(...kids.flat(Infinity).filter((k) => k != null && k !== false));
  return el;
}

// replaceChildren that skips the empty results of `condition && element`.
export const fill = (el, ...kids) =>
  el.replaceChildren(...kids.flat(Infinity).filter((k) => k != null && k !== false));

let timer;
export function toast(text, action) {
  document.querySelector(".toast")?.remove();
  clearTimeout(timer);
  const el = h(
    "div",
    { class: "toast", role: "status" },
    text,
    action &&
      h(
        "button",
        {
          onclick: () => {
            el.remove();
            action.run();
          },
        },
        action.label,
      ),
  );
  (document.querySelector("dialog[open]") || document.body).append(el); // an open dialog covers everything outside it
  timer = setTimeout(() => el.remove(), action?.ms || (action ? 8000 : 4500));
}

// Disables a button while its work runs and shows any failure instead of swallowing it.
export const busy = (label, fn) => async (e) => {
  const b = e.currentTarget,
    old = [...b.childNodes];
  b.disabled = true;
  if (label) b.replaceChildren(label);
  try {
    await fn(e);
  } catch (err) {
    console.error(err);
    toast(err.message || "Something went wrong");
  } finally {
    b.disabled = false;
    if (label) b.replaceChildren(...old);
  }
};

export const openLink = (url) => {
  const a = document.createElement("a");
  a.href = url;
  document.body.append(a);
  a.click();
  a.remove();
};
export const readerUrl = (id, extra = {}) => `reader.html?${new URLSearchParams({ id, ...extra })}`;

export const dateLabel = (d) => {
  if (!d) return "";
  const t = new Date(d.length === 10 ? `${d}T12:00:00` : d),
    days = Math.round((new Date().setHours(12, 0, 0, 0) - new Date(t).setHours(12, 0, 0, 0)) / 864e5);
  return days === 0
    ? "Today"
    : days === 1
      ? "Yesterday"
      : days > 1 && days < 7
        ? `${days} days ago`
        : t.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
};

// Shows a Claude answer: **bold**, "- " lists and numbered source buttons. `open` gets the cited passage.
export function renderAnswer(parts, open, labelOf = (c) => `p. ${c.page}`) {
  const root = h("div", { class: "answer" });
  let block = null,
    list = null,
    bold = false;
  const line = () => (block ??= root.appendChild(h("p")));
  for (const part of parts) {
    part.text.split("\n").forEach((raw, i) => {
      if (i > 0) block = null;
      let text = raw;
      if (!block && /^\s*[-•*]\s+/.test(text)) {
        text = text.replace(/^\s*[-•*]\s+/, "");
        if (!list) list = root.appendChild(h("ul"));
        block = list.appendChild(h("li"));
      } else if (!block && text.trim()) {
        list = null;
      }
      if (!text) return;
      if (!block && !text.trim()) return;
      text.split("**").forEach((bit, j) => {
        if (j > 0) bold = !bold;
        if (bit) line().append(bold ? h("strong", {}, bit) : bit);
      });
    });
    for (const c of part.cites)
      (block ?? root.lastElementChild ?? line()).append(
        h("button", { class: "cite", title: c.quote, onclick: () => open(c) }, labelOf(c)),
      );
  }
  return root;
}

export const answerText = (parts, labelOf = (c) => `p. ${c.page}`) =>
  parts
    .map((p) => p.text + (p.cites.length ? ` (${[...new Set(p.cites.map(labelOf))].join(", ")})` : ""))
    .join("");

// A small action menu next to its button. items: { label, run, checked } or "-" for a line.
export function openMenu(button, items) {
  document.querySelector(".menu")?.remove();
  const close = () => {
    el.remove();
    removeEventListener("pointerdown", away, true);
    removeEventListener("scroll", close, true);
    button.setAttribute("aria-expanded", "false");
  };
  const away = (e) => {
    if (!el.contains(e.target)) close();
  };
  const el = h(
    "div",
    {
      class: "menu",
      role: "menu",
      onkeydown: (e) => {
        const all = [...el.querySelectorAll("button")],
          i = all.indexOf(document.activeElement);
        if (e.key === "Escape") {
          close();
          button.focus();
        }
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          all[(i + (e.key === "ArrowDown" ? 1 : -1) + all.length) % all.length].focus();
        }
        if (e.key === "Tab") close();
      },
    },
    items.map((it) =>
      it === "-"
        ? h("hr")
        : h(
            "button",
            {
              role: it.checked == null ? "menuitem" : "menuitemradio",
              "aria-checked": it.checked == null ? null : String(it.checked),
              onclick: async (e) => {
                if (it.confirm && !e.currentTarget.dataset.sure) {
                  e.currentTarget.dataset.sure = "1";
                  e.currentTarget.textContent = it.confirm;
                  e.currentTarget.classList.add("warn");
                  return;
                }
                close();
                button.focus();
                try {
                  await it.run();
                } catch (err) {
                  console.error(err);
                  toast(err.message || "Something went wrong");
                }
              },
            },
            it.label,
          ),
    ),
  );
  document.body.append(el);
  const b = button.getBoundingClientRect();
  el.style.left = `${Math.max(8, Math.min(innerWidth - el.offsetWidth - 8, b.right - el.offsetWidth))}px`;
  el.style.top = `${b.bottom + el.offsetHeight + 8 > innerHeight ? Math.max(8, b.top - el.offsetHeight - 4) : b.bottom + 4}px`;
  button.setAttribute("aria-expanded", "true");
  el.querySelector("button").focus({ focusVisible: false });
  addEventListener("pointerdown", away, true);
  addEventListener("scroll", close, true);
}
