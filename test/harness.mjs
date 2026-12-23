// Starts a real Firefox-based browser, headless, with its own temporary profile and the built extension in it.
// BROWSER_BIN picks the browser.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { Builder, By, until } from "selenium-webdriver";
import firefox from "selenium-webdriver/firefox.js";
import { download } from "geckodriver";

const bin =
  process.env.BROWSER_BIN ||
  ["/Applications/Firefox.app/Contents/MacOS/firefox", "/Applications/Zen.app/Contents/MacOS/zen"].find(
    existsSync,
  );

export async function launch(name, { shots, width = 1360, height = 900, scale = 1 }) {
  if (!bin) throw new Error("No browser found. Set BROWSER_BIN to the path of Firefox.");
  const zip = `${name}.zip`;
  const args = ["build", "--source-dir", "dist", "--artifacts-dir", "web-ext-artifacts", "--overwrite-dest"];
  execFileSync("npx", ["web-ext", ...args, "--filename", zip], { stdio: "ignore" });
  const downloads = mkdtempSync(`${realpathSync(tmpdir())}/paper-scout-downloads-`);
  const uuid = "11111111-2222-4333-8444-555555555555",
    base = `moz-extension://${uuid}/`;
  const opts = new firefox.Options()
    .setBinary(bin)
    .addArguments("-headless", "-no-remote", `--width=${width}`, `--height=${height}`)
    .setPreference("extensions.webextensions.uuids", JSON.stringify({ "paper-scout@local.extension": uuid }))
    .setPreference("extensions.background.idle.timeout", +(process.env.IDLE || 2000))
    // Zen restarts itself on a brand-new profile, which would cut the connection. These mark its first-run steps as done.
    .setPreference("zen.ui.migration.version", 10)
    .setPreference("layout.css.devPixelsPerPx", String(scale))
    .setPreference("zen.welcome-screen.seen", true)
    .setPreference("zen.library.migrated-downloads-button", true)
    .setPreference("zen.ui.migration.compact-mode-button-added", true);
  opts.setPreference("browser.download.folderList", 2).setPreference("browser.download.dir", downloads);
  process.env.MOZ_HEADLESS = "1"; // stays in force even if the browser relaunches itself
  const driver = await new Builder()
    .forBrowser("firefox")
    .setFirefoxOptions(opts)
    .setFirefoxService(new firefox.ServiceBuilder(await download()).addArguments("--allow-system-access"))
    .build();
  const shot = async (n) => writeFileSync(`${shots}/${n}.png`, await driver.takeScreenshot(), "base64");
  const el = (css, ms = 10000) => driver.wait(until.elementLocated(By.css(css)), ms, css);
  const btn = (text, ms = 10000) =>
    driver.wait(
      until.elementLocated(By.xpath(`//button[normalize-space()="${text}"]`)),
      ms,
      `button ${text}`,
    );
  const field = (label) =>
    el(`label.field`).then(() =>
      driver.findElement(
        By.xpath(
          `//label[contains(@class,"field")][span[1][normalize-space()="${label}"]]//*[self::input or self::select]`,
        ),
      ),
    );
  const run = (fn, ...a) => driver.executeScript(fn, ...a);
  // WebDriver may not open moz-extension pages itself, so move around from inside the tab the extension opens on install.
  const visit = async (path) => {
    await run((u) => {
      window.__old = true;
      const a = new URL(u);
      if (a.pathname === location.pathname && a.search === location.search) {
        history.replaceState(null, "", a.hash || a.pathname + a.search);
        location.reload();
      } else location.href = u;
    }, base + path);
    await driver.wait(
      () => run(() => !window.__old && document.readyState === "complete").catch(() => false),
      15000,
      `open ${path}`,
    );
    await run(() => {
      window.errs = [];
      addEventListener("error", (e) => window.errs.push(e.message));
      addEventListener("unhandledrejection", (e) => window.errs.push(String(e.reason?.stack || e.reason)));
    });
  };
  const store = (o) =>
    driver.executeAsyncScript(
      (x, done) =>
        browser.storage.local
          .get("settings")
          .then(({ settings }) => browser.storage.local.set({ settings: { ...settings, ...x } }))
          .then(() => done()),
      o,
    );
  await driver.manage().setTimeouts({ script: 60000 });
  await driver.installAddon(`web-ext-artifacts/${zip}`, true);
  await driver.wait(
    async () => {
      for (const w of await driver.getAllWindowHandles()) {
        await driver.switchTo().window(w);
        if ((await driver.getCurrentUrl()).startsWith(base)) return true;
      }
      return false;
    },
    15000,
    "the extension's own tab",
  );

  const db = (fn, ...args) => driver.executeAsyncScript(fn, ...args);
  const addPapers = (rows) =>
    db((papers, done) => {
      const open = indexedDB.open("paper-scout");
      open.onsuccess = () => {
        const t = open.result.transaction("papers", "readwrite");
        papers.forEach((p) => t.objectStore("papers").put(p));
        t.oncomplete = () => {
          open.result.close();
          done();
        };
      };
    }, rows);
  // 0 is dark, 1 is light, whatever the system says.
  const scheme = async (value) => {
    await driver.setContext("chrome");
    await run((v) => Services.prefs.setIntPref("layout.css.prefers-color-scheme.content-override", v), value);
    await driver.setContext("content");
    await driver.sleep(300);
  };
  return { driver, downloads, shot, el, btn, field, run, visit, store, addPapers, scheme };
}
