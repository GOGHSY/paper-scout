// End-to-end tests in a real browser. Obsidian is replaced by a small local server.
// Usage: node test/browser.mjs feed|reader|map. Each part runs alone, so they can run side by side.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { By, Key, until } from "selenium-webdriver";
import { launch } from "./harness.mjs";

const PART = process.argv[2] || "feed";
const shots = process.env.SHOTS || "test/out/shots";
mkdirSync(shots, { recursive: true });

const notes = {};
const obsidian = createServer((req, res) => {
  const k = decodeURIComponent(req.url);
  let b = "";
  req
    .on("data", (d) => {
      b += d;
    })
    .on("end", () => {
      if (req.headers.authorization !== "Bearer test") return res.writeHead(401).end();
      if (req.method === "PUT") {
        notes[k] = b;
        return res.writeHead(204).end();
      }
      k in notes ? res.end(notes[k]) : res.writeHead(404).end();
    });
}).listen(0, "127.0.0.1");
await new Promise((r) => obsidian.on("listening", r));

const { driver, downloads, shot, el, btn, field, run, visit, store, addPapers, scheme } = await launch(PART, {
  shots,
});
const step = async (name, fn) => {
  const t = Date.now();
  await fn();
  console.log(`ok  ${name} (${((Date.now() - t) / 1000).toFixed(1)}s)`);
};
const saved = () =>
  driver.executeAsyncScript((done) => browser.storage.local.get("settings").then((x) => done(x.settings)));

let failed = 0;
try {
  const ax = "arxiv:2005.11401";
  // Real papers with real links, written straight to storage so these parts don't depend on today's feed.
  const seed = async () => {
    const mk = (id, title, status, abstract, extra) => ({
      id,
      title,
      status,
      abstract,
      authors: ["Patrick Lewis", "Ethan Perez"],
      journal: "arXiv",
      date: "2026-12-20",
      url: `https://arxiv.org/abs/${id.slice(6)}`,
      pdfUrl: `https://arxiv.org/pdf/${id.slice(6)}`,
      addedAt: new Date().toISOString(),
      ...extra,
    });
    await addPapers([
      mk(
        ax,
        "Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks",
        "saved",
        "Large pre-trained language models store factual knowledge. We combine a retriever with a language model for knowledge-intensive generation.",
      ),
      mk(
        "arxiv:1706.03762",
        "Attention Is All You Need",
        "saved",
        "We propose the Transformer, a network architecture based solely on attention mechanisms.",
      ),
      mk(
        "arxiv:2004.04906",
        "Dense Passage Retrieval for Open-Domain Question Answering",
        "done",
        "Open-domain question answering relies on passage retrieval. We show dense retrieval outperforms sparse retrieval.",
      ),
      mk(
        "arxiv:1810.04805",
        "BERT: Pre-training of Deep Bidirectional Transformers for Language Understanding",
        "reading",
        "We introduce a language representation model called BERT based on Transformers.",
      ),
      mk(
        "arxiv:2002.08909",
        "REALM: Retrieval-Augmented Language Model Pre-Training",
        "new",
        "Language model pre-training can capture world knowledge. We augment pre-training with a neural knowledge retriever.",
      ),
    ]);
    await store({
      topics: [{ id: "t", name: "RAG", keywords: ["language model"], exclude: [] }],
      journals: [{ name: "Nature", issns: ["1476-4687"] }],
    });
  };
  if (PART === "feed") {
    await step("welcome: topics and journals are picked on the first run", async () => {
      await visit("app.html");
      await el(".welcome");
      await scheme(1);
      await shot("0-welcome-empty");
      const go = await btn("Find my papers");
      assert.equal(await go.isEnabled(), false);
      await (await btn("protein design")).click();
      await (await el('[aria-label="Topic"]')).sendKeys("sleep", Key.ENTER);
      assert.equal(await go.isEnabled(), false);
      for (const name of ["Nature", "eLife", "arXiv", "Science", "Science"])
        await (await el(`.volume[title="${name}"]`)).click();
      assert.equal(await go.isEnabled(), true);
      await driver.sleep(400);
      await shot("0-welcome");
      await scheme(0);
      await shot("0-welcome-dark");
      const { topics, journals, arxiv } = await saved();
      assert.deepEqual(
        [topics.map((t) => t.name), journals.map((j) => j.name), arxiv],
        [["protein design", "sleep"], ["Nature", "eLife"], true],
      );
      await store({ topics: [], journals: [], arxiv: false });
    });
    await step("settings: add a topic and a journal", async () => {
      await visit("app.html#settings");
      await (await field("Name")).sendKeys("RAG");
      await (await field("Keywords")).sendKeys('retrieval augmented generation, "language model"');
      await (await btn("Add topic")).click();
      await (await el('input[aria-label="Find a journal"]')).sendKeys("Nature Machine Intelligence");
      await (await btn("Search")).click();
      await (await btn("Add", 20000)).click();
      await el(".chip");
      await (await driver.findElement(By.xpath('//label[contains(.,"Also watch arXiv")]/input'))).click();
      await driver.wait(until.elementIsVisible(await field("arXiv categories")), 5000);
      await shot("1-settings");
    });
    await step("feed: check finds papers", async () => {
      await (await btn("Check for papers now")).click();
      await driver
        .wait(
          async () => (await driver.findElements(By.css(".paper"))).length > 0,
          30000,
          "papers in the feed",
        )
        .catch(async (e) => {
          throw new Error(
            `${e.message} | button: ${await run(() => [...document.querySelectorAll("button:disabled")].map((b) => b.textContent).join())} | toast: ${await run(() => document.querySelector(".toast")?.textContent)} | last: ${await driver.executeAsyncScript((done) => browser.storage.local.get("lastRefresh").then((x) => done(JSON.stringify(x))))}`,
          );
        });
      assert.ok((await driver.findElements(By.css(".paper"))).length > 3);
      await shot("2-feed");
    });
    await step("feed: save three, hide one", async () => {
      for (const b of ["Save", "Save", "Save", "Not for me"]) {
        await (await btn(b)).click();
        await driver.wait(
          async () => (await run(() => document.querySelector(".toast")?.textContent || "")) && true,
          5000,
        );
        await driver.sleep(250);
      }
      await visit("app.html#library");
      assert.equal((await driver.findElements(By.css(".paper-item"))).length, 3);
      await shot("3-library");
    });
    if (PART === "feed") {
      await step("a scheduled slow check wakes the sleeping worker and finishes", async () => {
        await store({
          topics: ["protein", "language model", "robot", "graph"].map((k) => ({
            id: k,
            name: k,
            keywords: [k],
          })),
        });
        await driver.executeAsyncScript((done) =>
          browser.storage.local.remove("lastRefresh").then(() => {
            browser.alarms.create("refresh", { when: Date.now() + 6000 });
            done();
          }),
        );
        const t = Date.now(),
          last = () =>
            driver.executeAsyncScript((done) =>
              browser.storage.local.get("lastRefresh").then((x) => done(x.lastRefresh || null)),
            );
        await driver.wait(last, 45000, "scheduled check to finish");
        console.log(
          "   ",
          `finished after ${((Date.now() - t) / 1000).toFixed(1)}s (worker idle limit ${process.env.IDLE || 2000} ms):`,
          JSON.stringify(await last()),
        );
        assert.ok(Date.now() - t > 14000 && (await last()).added > 0);
      });
    }
  }
  if (PART === "reader") {
    await el("main h1");
    await seed();
    await step("reader: opens an arXiv PDF", async () => {
      await visit(`reader.html?id=${encodeURIComponent(ax)}`);
      await el(".textLayer span", 60000);
      await driver.wait(
        () =>
          driver.executeAsyncScript((id, done) => {
            const r = indexedDB.open("paper-scout");
            r.onsuccess = () => {
              r.result.transaction("chunks").objectStore("chunks").count().onsuccess = (e) =>
                done(e.target.result > 0);
            };
          }, ax),
        30000,
        "text index",
      );
    });
    await step("reader: highlight survives zoom and reload", async () => {
      const spans = "#viewerContainer .textLayer span[role=presentation]";
      await run((q) => {
        const s = [...document.querySelectorAll(q)].filter((x) => x.textContent.trim().length > 30),
          r = document.createRange();
        r.setStart(s[4].firstChild, 0);
        r.setEnd(s[6].firstChild, s[6].firstChild.length);
        getSelection().removeAllRanges();
        getSelection().addRange(r);
        s[6].dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
      }, spans);
      await driver.wait(until.elementIsVisible(await el(".selbar")), 5000);
      await shot("4-selection");
      await (await el('.selbar [aria-label="Highlight as key finding"]')).click();
      await el(".hl.yellow");
      // The text layer has to sit exactly on the page image, or highlights look shifted although they match the text layer.
      const gap = () =>
        run(() => {
          const p = document.querySelector('.page[data-page-number="1"]'),
            a = p.querySelector("canvas").getBoundingClientRect(),
            b = p.querySelector(".textLayer").getBoundingClientRect();
          return Math.max(...["left", "top", "right", "bottom"].map((k) => Math.abs(a[k] - b[k])));
        });
      assert.ok((await gap()) < 1.5, `text layer is ${await gap()}px off the page image`);
      const off = () =>
        run((q) => {
          const s = [...document.querySelectorAll(q)]
              .filter((x) => x.textContent.trim().length > 30)[4]
              .getBoundingClientRect(),
            m = document.querySelector(".hl").getBoundingClientRect();
          return [Math.abs(s.left - m.left), Math.abs(s.top - m.top)];
        }, spans);
      assert.ok(
        (await off()).every((d) => d < 4),
        `offset ${await off()}`,
      );
      await (await el('[aria-label="Zoom in"]')).click();
      await driver.sleep(1500);
      assert.ok(
        (await off()).every((d) => d < 5),
        `offset after zoom ${await off()}`,
      );
      // Width and height have to grow together, well past the window's width.
      const shape = () =>
        run(() => {
          const p = document.querySelector('.page[data-page-number="1"]'),
            c = p.querySelector("canvas").getBoundingClientRect();
          return [c.width, c.width / c.height];
        });
      const [w0, r0] = await shape();
      for (let i = 0; i < 6; i++) {
        await (await el('[aria-label="Zoom in"]')).click();
        await driver.sleep(150);
      }
      await driver.sleep(900);
      const [w1, r1] = await shape();
      console.log(
        "   ",
        `page width ${Math.round(w0)} to ${Math.round(w1)} px, proportions ${r0.toFixed(3)} and ${r1.toFixed(3)}`,
      );
      assert.ok(w1 > w0 * 1.5 && Math.abs(r1 - r0) < 0.01, `zoom distorts the page: ${[w0, r0, w1, r1]}`);
      assert.ok((await gap()) < 1.5 && (await off()).every((d) => d < 5));
      await shot("20-zoomed");
      await driver.navigate().refresh();
      await el(".hl.yellow", 20000);
      await (
        await driver.findElement(By.xpath('//button[@role="tab"][starts-with(.,"Highlights")]'))
      ).click();
      await (await el(".note textarea")).sendKeys("Check this claim\t");
      await shot("5-reader");
    });
    await step("ask: passages without a key, clear message for a bad key", async () => {
      await (await btn("Paper")).click();
      await (await btn("Pick key sentences")).click();
      await el(".answer .cite");
      await shot("6-key-sentences");
      console.log("   ", (await (await el(".answer")).getText()).slice(0, 1500).replace(/\n/g, "\n     "));
      await (await btn("Ask")).click();
      await (await el('textarea[aria-label="Question"]')).sendKeys("what are the limitations of the method");
      await (await driver.findElement(By.css(".tabbody button.primary"))).click();
      await el(".passage");
      await shot("6-ask");
      await (await el(".passage")).click();
      await store({ claudeKey: "sk-ant-not-a-real-key" });
      await visit(`reader.html?id=${encodeURIComponent(ax)}`);
      await el(".textLayer span", 30000);
      await (await btn("Ask")).click();
      await (await el('textarea[aria-label="Question"]')).sendKeys("what is the method");
      await (await driver.findElement(By.css(".tabbody button.primary"))).click();
      await driver.wait(until.elementLocated(By.css(".tabbody .warn")), 30000);
      assert.match(await (await el(".tabbody .warn")).getText(), /didn't accept the API key/);
      await store({ claudeKey: "" });
    });
    await step("obsidian: a wrong old vault name is replaced, vaults can be switched", async () => {
      await store({ obsidianMode: "app", obsidianVault: "No such vault" });
      await visit(`reader.html?id=${encodeURIComponent(ax)}`);
      await btn("Send to Obsidian");
      // Catches the links that would go to the Obsidian app.
      await run(() => {
        window.links = [];
        document.addEventListener(
          "click",
          (e) => {
            const a = e.target.closest?.("a");
            if (a?.href.startsWith("obsidian:")) {
              e.preventDefault();
              links.push(a.href);
            }
          },
          true,
        );
      });
      const links = () => run(() => links),
        dialog = async (text) => {
          await el("dialog[open]");
          await driver.sleep(200);
          return btn(text);
        };
      await (await btn("Send to Obsidian")).click();
      const go = await dialog("Send here");
      await shot("21-choose-vault");
      assert.equal((await links()).length, 0);
      await go.click();
      await driver.wait(async () => (await links()).length === 1, 10000, "first link");
      assert.match((await links())[0], /^obsidian:\/\/new\?file=Papers%2F/);
      await (await btn("It didn't arrive")).click();
      await dialog("Send again");
      await (await field("Add a vault you have")).sendKeys("vault");
      await (await btn("Add vault")).click();
      await driver.wait(
        async () =>
          run(() =>
            [...document.querySelectorAll(".choice")].some(
              (c) => c.querySelector("input").checked && c.querySelector("b").textContent === "vault",
            ),
          ),
        5000,
        "vault picked",
      );
      await (await btn("Send again")).click();
      await driver.wait(async () => (await links()).length === 2, 10000, "second link");
      assert.match(
        (await links())[1],
        /^obsidian:\/\/new\?vault=vault&file=Papers%2F.*(content=|clipboard=true)/,
      );
      await (await el('[aria-label="Settings"]')).click();
      await el("dialog[open]");
      await (await btn("Dark")).click();
      await driver.sleep(200);
      await shot("22-quick-settings");
      assert.equal(await run(() => getComputedStyle(document.documentElement).colorScheme), "dark");
      await (await btn("Light")).click();
      await driver.sleep(200);
      await shot("23-quick-settings-light");
      await (await btn("System")).click();
      await (await btn("Done")).click();
      await visit("app.html#library");
      assert.equal(await (await el(".vaultname")).getText(), "vault");
      await shot("24-sidebar-vault");
      assert.equal(await run(() => window.errs.length), 0);
    });
    await step("obsidian: note is written, then updated around my text", async () => {
      await store({
        obsidianMode: "rest",
        obsidianUrl: `http://127.0.0.1:${obsidian.address().port}`,
        obsidianToken: "test",
      });
      await visit(`reader.html?id=${encodeURIComponent(ax)}`);
      await (await btn("Send to Obsidian")).click();
      await driver.wait(() => Object.keys(notes).length > 0, 10000);
      await driver.wait(() => Object.keys(notes).some((n) => n.endsWith(".md")), 10000);
      assert.ok(notes[Object.keys(notes).find((n) => n.endsWith(".pdf"))].startsWith("%PDF-"));
      const k = Object.keys(notes).find((n) => n.endsWith(".md"));
      notes[k] += "KEEP ME";
      assert.match(notes[k], /## Brief[\s\S]*### Key findings[\s\S]*Check this claim/);
      await driver.sleep(500);
      await (await btn("Send to Obsidian")).click();
      await driver.sleep(1000);
      assert.ok(notes[k].endsWith("KEEP ME"));
      writeFileSync(`${shots}/note.md`, notes[k]);
    });
    await step("library: real covers, edge marks, list view, menu, light mode", async () => {
      await visit("app.html#library");
      await driver.wait(
        async () => (await driver.findElements(By.css(".shelf .cover.sheet img"))).length === 4,
        45000,
        "four covers",
      );
      assert.ok((await run(() => document.querySelectorAll(".edge .tick").length)) >= 1);
      await el(".now .title");
      await driver.sleep(300);
      await shot("13-library-dark");
      await scheme(1);
      await driver.sleep(500);
      await shot("14-library-light");
      await (await el('[aria-haspopup="menu"]')).click();
      await el(".menu");
      await driver.sleep(250);
      await shot("15-menu");
      await run(() =>
        document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })),
      );
      assert.equal((await driver.findElements(By.css(".menu"))).length, 0);
      await (await el('[aria-label="List"]')).click();
      await el(".rows .book");
      await shot("16-list");
      await (await el('[aria-label="Covers"]')).click();
      await visit("app.html#feed");
      await el(".paper");
      await shot("17-feed-light");
      await visit("app.html#settings");
      await el(".section");
      await shot("18-settings-light");
      await visit(`reader.html?id=${encodeURIComponent(ax)}`);
      await el(".hl", 20000);
      await driver.sleep(400);
      await shot("19-reader-light");
      await scheme(0);
    });
    await step("vault: created with notes and PDFs, second run adds nothing", async () => {
      await visit("app.html#settings");
      const box = await field("New vault's name");
      await box.clear();
      await box.sendKeys("My/papers");
      const create = async (want) => {
        await (await btn("Create vault")).click();
        await driver.wait(
          async () =>
            (await driver.findElements(By.xpath(`//p[@role="status"][starts-with(.,"${want}")]`))).length,
          60000,
          want,
        );
      };
      await create("Added 4 notes. 4 of 4");
      const dir = `${downloads}/My papers`,
        md = readdirSync(`${dir}/Papers`).filter((f) => f.endsWith(".md")),
        pdf = readdirSync(`${dir}/Papers/PDFs`);
      console.log("   ", readdirSync(dir).join(", "), "|", md.length, "notes |", pdf.length, "PDFs");
      assert.equal(md.length, 4);
      assert.equal(pdf.length, 4);
      assert.ok(
        pdf.every((f) => readFileSync(`${dir}/Papers/PDFs/${f}`).subarray(0, 5).toString() === "%PDF-"),
      );
      assert.match(
        readFileSync(`${dir}/Papers/${md.find((f) => f.includes("Retrieval-Augmented"))}`, "utf8"),
        /PDF: \[\[2026 Retrieval-Augmented.*\.pdf\]\][\s\S]*#page=1\|p\. 1\]\][\s\S]*Check this claim/,
      );
      await run(() => document.querySelector("[role=status]").scrollIntoView({ block: "center" }));
      await shot("12-vault");
      await create("Added 0 notes");
      assert.equal(readdirSync(`${dir}/Papers`).length, 5);
    });
    await step("backup: everything comes back after the library is lost", async () => {
      await store({ claudeKey: "sk-secret", obsidianToken: "token-secret" });
      const count = () =>
        driver.executeAsyncScript((done) => {
          const open = indexedDB.open("paper-scout");
          open.onsuccess = () => {
            const names = ["papers", "files", "highlights", "chunks", "answers"];
            const t = open.result.transaction(names);
            const found = names.map((n) => t.objectStore(n).count());
            t.oncomplete = () => {
              open.result.close();
              done(found.map((r) => r.result));
            };
          };
        });
      const wipe = () =>
        driver.executeAsyncScript((done) => {
          const open = indexedDB.open("paper-scout");
          open.onsuccess = () => {
            const names = ["papers", "files", "highlights", "chunks", "answers"];
            const t = open.result.transaction(names, "readwrite");
            names.forEach((n) => t.objectStore(n).clear());
            t.oncomplete = () => {
              open.result.close();
              browser.storage.local.clear().then(() => done());
            };
          };
        });
      await visit("app.html#settings");
      const before = await count();
      await (await btn("Download a backup")).click();
      const find = () =>
        readdirSync(downloads).find((f) => f.startsWith("paper-scout-backup-") && f.endsWith(".jsonl"));
      await driver.wait(
        async () => /^Saved/.test(await run(() => document.querySelector(".toast")?.textContent || "")),
        20000,
        "backup",
      );
      const file = `${downloads}/${find()}`;
      assert.doesNotMatch(readFileSync(file, "utf8"), /-secret/);
      await wipe();
      assert.deepEqual(await count(), [0, 0, 0, 0, 0]);
      await visit("app.html#settings");
      await run(() => document.querySelector("input[type=file]").scrollIntoView());
      await (await driver.findElement(By.css("input[type=file]"))).sendKeys(file);
      await driver.wait(
        async () => /^Added/.test(await run(() => document.querySelector(".toast")?.textContent || "")),
        30000,
        "restore",
      );
      console.log(
        "   ",
        before.join(" "),
        "|",
        await run(() => document.querySelector(".toast").textContent),
      );
      assert.deepEqual(await count(), before);
      assert.equal((await saved()).topics[0].name, "RAG");
      await run(() => scrollTo(0, 1e6));
      await shot("27-backup-about");
    });
  }
  if (PART === "map") {
    await el("main h1");
    await seed();
    await step("map: draws, selects and finds related papers", async () => {
      await visit(`app.html#map/${encodeURIComponent(ax)}`);
      await btn("Find related");
      await driver.sleep(3500);
      await shot("7-map");
      await (await btn("Find related")).click();
      const toast = () => run(() => document.querySelector(".toast")?.textContent || "");
      await driver.wait(
        async () => /related papers|daily allowance/i.test(await toast()),
        45000,
        "related papers",
      );
      console.log("   ", await toast());
      if (/daily allowance/.test(await toast())) {
        await shot("8-map-limit");
        console.log("SKIPPED: finding related papers needs OpenAlex. Run this again tomorrow.");
        return;
      }
      await driver.sleep(3500);
      await shot("8-map-related");
      assert.equal(
        await driver.executeAsyncScript((done) => {
          const r = indexedDB.open("paper-scout");
          r.onsuccess = () => {
            r.result.transaction("papers").objectStore("papers").getAll().onsuccess = (e) => {
              const t = e.target.result.map((p) => p.title.toLowerCase());
              r.result.close();
              done(t.length - new Set(t).size);
            };
          };
        }),
        0,
        "duplicate titles on the map",
      );
    });
    await step("feed: keyboard shortcuts", async () => {
      await visit("app.html#feed");
      await el(".paper");
      const press = (key) => driver.actions().sendKeys(key).perform();
      await press("j");
      assert.equal(await run(() => document.activeElement.className), "title");
      await press("s");
      await driver.wait(
        async () => /Saved/.test(await run(() => document.querySelector(".toast")?.textContent || "")),
        5000,
      );
      await (await btn("Undo")).click();
      await el(".paper");
      await press("?");
      await el("dialog[open] .keys");
      await driver.sleep(200);
      await shot("26-shortcuts");
      await (await el('[aria-label="Close"]')).click();
    });
    await step("ask library, popup, narrow window", async () => {
      await visit("app.html#ask");
      await (await el("textarea")).sendKeys("language model evaluation");
      await (await driver.findElement(By.css("main button.primary"))).click();
      await el(".passage");
      await shot("9-ask-library");
      await visit("app.html#settings");
      await el(".choices");
      await run(() => document.querySelector(".choices").scrollIntoView({ block: "center" }));
      await shot("25-settings-vault");
      await visit("popup.html");
      await el(".popup .item");
      await shot("10-popup");
      await driver.manage().window().setRect({ width: 520, height: 900 });
      await visit("app.html#feed");
      await el(".paper");
      await shot("11-narrow");
      assert.equal(await run(() => document.documentElement.scrollWidth <= innerWidth), true);
    });
  }
} catch (e) {
  failed = 1;
  console.error("FAILED:", e.message?.slice(0, 900));
  await shot(`failure-${PART}`).catch(() => {});
  console.error("page errors:", await run(() => JSON.stringify(window.errs)).catch(() => ""));
  console.error(await run(() => document.body.innerText.slice(0, 300)).catch(() => ""));
} finally {
  await driver.quit();
  obsidian.close();
}
process.exit(failed);
