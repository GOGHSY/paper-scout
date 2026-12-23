import * as db from "./db.js";
import { exportPaper, patch } from "./store.js";
import { getSettings } from "./settings.js";
import { targetOf } from "./obsidian.js";
import { saverFor } from "./vault.js";
import { chooseVault } from "./vaultui.js";
import { toast, openLink } from "./ui.js";

export async function sendToObsidian(id) {
  let s = await getSettings();
  if (s.obsidianMode === "app" && !s.vaultChosen) {
    if (
      !(await chooseVault(
        "Where should your papers go?",
        "You only choose this once. You can change it any time in Settings.",
        "Send here",
      ))
    )
      return;
    s = await getSettings();
  }
  const before = await db.get("papers", id);
  const r = await exportPaper(id, { open: openLink, save: saverFor(s.obsidianVault) });
  if (r.via === "rest" || r.via === "file") return toast(`Saved in ${s.obsidianVault || "your vault"}`);
  // Obsidian's app link gives no reply, so only the user can tell whether a note arrived.
  if (r.via === "link")
    return toast(s.obsidianVault ? `Sent to “${s.obsidianVault}”` : "Sent to the vault open in Obsidian", {
      label: "It didn't arrive",
      ms: 25000,
      run: async () => {
        await patch(id, { obsidian: before.obsidian || null, sent: before.sent || {} });
        if (
          await chooseVault(
            "Let's try that again",
            s.obsidianVault
              ? `Obsidian may not have a vault called “${s.obsidianVault}”. The first choice below needs no name.`
              : "Open Obsidian with your vault showing, or pick another way below. If the browser asks to open Obsidian, allow it.",
            "Send again",
          )
        )
          await sendToObsidian(id);
      },
    });
  toast("Already sent, nothing new to add", {
    label: "Send the full note again",
    run: async () => {
      const p = await db.get("papers", id),
        sent = { ...p.sent };
      delete sent[targetOf(s)];
      await patch(id, { obsidian: null, sent });
      await sendToObsidian(id);
    },
  });
}
