import { check, schedule, updateBadge, upsert } from "./lib/store.js";
import { getSettings } from "./lib/settings.js";
import { sendClip } from "./lib/obsidian.js";
import { paperId, cleanDoi } from "./lib/paper.js";

const page = (path) => browser.runtime.getURL(path);

async function menus() {
  await browser.contextMenus.removeAll();
  browser.contextMenus.create({ id: "clip", title: "Send selection to Obsidian", contexts: ["selection"] });
  browser.contextMenus.create({ id: "read", title: "Open paper link in Paper Scout", contexts: ["link"] });
}

browser.runtime.onInstalled.addListener(async ({ reason }) => {
  await menus();
  await schedule();
  if (reason === "install") await browser.tabs.create({ url: page("app.html") });
});
browser.runtime.onStartup.addListener(async () => {
  await menus();
  await schedule();
  await updateBadge();
});
browser.action.setBadgeBackgroundColor({ color: "#1b5e4b" });

// Firefox stops this page when it looks idle, and waiting on a slow website counts as idle. A regular extension call keeps it up.
async function awake(work) {
  const timer = setInterval(() => browser.runtime.getPlatformInfo(), 1000);
  try {
    return await work();
  } finally {
    clearInterval(timer);
  }
}

browser.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== "refresh") return;
  const { added } = await awake(check);
  if (added && (await getSettings()).notify) {
    await browser.notifications.create("new-papers", {
      type: "basic",
      iconUrl: page("icons/icon-96.png"),
      title: "Paper Scout",
      message: `${added} new ${added === 1 ? "paper" : "papers"} on your topics`,
    });
  }
});
browser.notifications.onClicked.addListener(() => browser.tabs.create({ url: page("app.html#feed") }));

browser.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId === "clip") {
    try {
      await sendClip(
        await getSettings(),
        { text: info.selectionText, title: tab.title, url: info.pageUrl || tab.url },
        (url) => browser.tabs.update(tab.id, { url }),
      );
    } catch (e) {
      await browser.notifications.create({
        type: "basic",
        iconUrl: page("icons/icon-96.png"),
        title: "Not sent to Obsidian",
        message: e.message,
      });
    }
  }
  if (info.menuItemId === "read") {
    const url = info.linkUrl;
    const isPdf = /\.pdf($|\?)|\/pdf\//i.test(url);
    const paper = {
      title: info.linkText?.trim() || url,
      doi: cleanDoi(url),
      url,
      pdfUrl: isPdf ? url : "",
      authors: [],
      source: "link",
    };
    paper.id = paperId(paper);
    await upsert(paper, "saved");
    await browser.tabs.create({
      url: page(`reader.html?id=${encodeURIComponent(paper.id)}`),
      openerTabId: tab.id,
    });
  }
});
