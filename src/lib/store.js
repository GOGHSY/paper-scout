// Actions shared by the background worker and the pages.
import * as db from "./db.js";
import { getSettings } from "./settings.js";
import { merge } from "./paper.js";
import { findNew } from "./sources.js";
import { rankFeed, similar } from "./rank.js";
import { sendPaper, sentTo } from "./obsidian.js";

export const IN_LIBRARY = ["saved", "reading", "done"];
export const inLibrary = (p) => IN_LIBRARY.includes(p.status);

// status: new = in the feed, saved/reading/done = library, hidden = dismissed, found = on the map only
export const upsert = (paper, status = "new") =>
  db.update("papers", paper.id, (old) =>
    old ? merge(old, paper) : { ...paper, status, addedAt: new Date().toISOString() },
  );

export const patch = (id, change) => db.update("papers", id, (p) => p && { ...p, ...change });
export const setStatus = (id, status) => patch(id, { status, statusAt: new Date().toISOString() });

export async function refresh() {
  const settings = await getSettings();
  if (!settings.topics.length || !(settings.journals.length || settings.arxiv))
    return { added: 0, problems: [], needsSetup: true };
  const { papers, problems } = await findNew(settings);
  let added = 0;
  for (const p of papers) {
    await db.update("papers", p.id, (old) => {
      if (!old) {
        added++;
        return { ...p, status: "new", unseen: true, addedAt: new Date().toISOString() };
      }
      const next = merge(old, p);
      if (old.status === "found") {
        added++;
        return { ...next, status: "new", unseen: true };
      }
      return next;
    });
  }
  // Forget feed papers nobody touched for three months, so the database stays small.
  const cutoff = new Date(Date.now() - 90 * 864e5).toISOString();
  for (const p of await db.all("papers"))
    if (p.status === "new" && p.addedAt < cutoff) await db.deletePaper(p.id);
  // A failed source shouldn't look like a successful check with nothing new.
  await browser.storage.local.set({ lastRefresh: { at: Date.now(), added, problems } });
  return { added, problems };
}

export async function feed() {
  const [settings, papers] = await Promise.all([getSettings(), db.all("papers")]);
  return rankFeed(papers, settings.topics);
}

export async function updateBadge() {
  const n = (await feed()).filter((r) => r.paper.unseen).length;
  await browser.action.setBadgeText({ text: n ? String(n > 99 ? "99+" : n) : "" });
  return n;
}

export async function exportPaper(id, io) {
  const [settings, paper, highlights, answers, papers, file] = await Promise.all([
    getSettings(),
    db.get("papers", id),
    db.byPaper("highlights", id),
    db.byPaper("answers", id),
    db.all("papers"),
    db.get("files", id),
  ]);
  // Only link to notes that exist, so Obsidian's own graph fills up without dead links.
  const related = similar(
    paper,
    papers.filter((p) => sentTo(settings, p) && p.id !== id),
  ).map((r) => r.paper);
  const record = await sendPaper(settings, paper, { highlights, answers, related, file: file?.blob }, io);
  const kept = {
      path: record.path,
      target: record.target,
      pdf: record.pdf,
      at: record.at,
      keys: record.keys,
    },
    last = paper.obsidian;
  await patch(id, {
    obsidian: kept,
    sent: { ...(last?.target && { [last.target]: last }), ...paper.sent, [kept.target]: kept },
    status: inLibrary(paper) ? paper.status : "saved",
  });
  return record;
}

// Pages and the background worker both call this directly; messages to a sleeping worker can get lost.
// The lock is shared between them, so two checks never run at once.
export const check = () =>
  navigator.locks.request("refresh", async () => {
    const r = await refresh();
    await updateBadge();
    return r;
  });

export async function schedule() {
  const { refreshHours } = await getSettings();
  const old = await browser.alarms.get("refresh");
  if (old?.periodInMinutes !== refreshHours * 60)
    browser.alarms.create("refresh", { delayInMinutes: 1, periodInMinutes: refreshHours * 60 });
}
