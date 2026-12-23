// Takes the pictures in docs/images. Run `npm run build` first. Needs a network connection for the three arXiv PDFs.
import { readFile } from "node:fs/promises";
import { until } from "selenium-webdriver";
import { launch } from "../test/harness.mjs";

const SHOTS = "docs/images";
const READING = "arxiv:2310.11511";
const demo = JSON.parse(await readFile("scripts/demo-papers.json", "utf8")).papers;
const { driver, shot, el, btn, run, visit, store, addPapers, scheme } = await launch("screenshots", {
  shots: SHOTS,
  width: 1518,
  height: 816,
  scale: 2,
});

// Selects whole lines of text on the first page, then presses a highlight button.
async function highlight(from, to, label) {
  await run(
    (a, b) => {
      const all = document.querySelectorAll('.page[data-page-number="1"] .textLayer span[role=presentation]');
      const lines = [...all].filter((s) => s.textContent.trim().length > 60);
      const range = document.createRange();
      range.setStart(lines[a].firstChild, 0);
      range.setEnd(lines[b].firstChild, lines[b].firstChild.length);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
      lines[b].dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    },
    from,
    to,
  );
  await driver.wait(until.elementIsVisible(await el(".selbar")), 5000);
  await (await el(`.selbar [aria-label="Highlight as ${label}"]`)).click();
  await driver.sleep(300);
}

try {
  await scheme(1);
  await visit("app.html");
  await (await btn("large language models")).click();
  for (const name of ["Nature", "Nature Communications", "eLife", "arXiv"])
    await (await el(`.volume[title="${name}"]`)).click();
  await driver.sleep(500);
  await shot("welcome");

  const addedAt = new Date().toISOString();
  await addPapers(
    demo.map((p) => ({ ...p, addedAt, unseen: p.status === "new", linksAt: Date.now(), source: "demo" })),
  );
  await store({ topics: [{ id: "t", name: "Language models", keywords: ["language models"], exclude: [] }] });
  await run(() => browser.storage.local.set({ lastRefresh: { at: Date.now(), added: 4, problems: [] } }));
  await visit("app.html#feed");
  await el(".paper");
  await driver.sleep(300);
  await shot("feed");

  await visit(`reader.html?id=${encodeURIComponent(READING)}`);
  await el('.page[data-page-number="1"] .textLayer span[role=presentation]', 45000);
  await driver.sleep(1500);
  await highlight(2, 4, "question");
  await highlight(7, 9, "method");
  await highlight(12, 14, "key finding");
  await (await driver.findElement({ xpath: '//button[@role="tab"][starts-with(.,"Highlights")]' })).click();
  await run(() => getSelection().removeAllRanges());
  await driver.sleep(400);
  await shot("reader");

  await visit("app.html#library");
  await driver.wait(() => run(() => document.querySelectorAll(".shelf .sheet img").length === 3), 45000);
  await driver.sleep(500);
  await shot("library");
  await scheme(0);
  await shot("library-dark");
  await visit("app.html#map");
  await driver.sleep(4000);
  await (await btn("Fit")).click();
  await driver.sleep(500);
  await shot("map");
  console.log(`Saved the screenshots in ${SHOTS}`);
} finally {
  await driver.quit();
}
