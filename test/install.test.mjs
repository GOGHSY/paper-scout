// Runs install.sh against a made-up home folder, with stand-ins for the programs that would touch the real browser.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const SETTING = 'user_pref("xpinstall.signatures.required", false);';

function setup({ os = "Darwin", app = "Zen.app", ini = "", signed = false, installs, profiles }) {
  const home = mkdtempSync(join(tmpdir(), "paper-scout-install-")),
    bin = join(home, "bin");
  const put = (path, text, mode) => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
    if (mode) chmodSync(path, mode);
  };
  const program = (name, body) => put(join(bin, name), `#!/bin/sh\n${body}\n`, 0o755);
  // An add-on file to "download"
  const inside = signed ? "META-INF/mozilla.rsa" : "manifest.json";
  program("unzip", `echo "${inside}"`);
  program("curl", `echo "$2" > "${home}/asked"; echo addon > "$4"`);
  program("uname", `echo ${os}`);
  // The browser is open the first time it's asked about, and closed after that. Closing it rewrites its settings.
  program("pgrep", `[ -f "${home}/closed" ] && exit 1; touch "${home}/closed"`);
  program("sleep", ":");
  program("open", `for a in "$@"; do echo "$a"; done > "${home}/opened"`);
  const data = os === "Darwin" ? join(home, "Library/Application Support/zen") : join(home, ".zen");
  if (os === "Darwin") put(join(home, "Applications", app, "Contents/Resources/application.ini"), ini);
  else program("zen", `echo "$1" > "${home}/opened"`);
  put(join(data, "installs.ini"), installs ?? "[AB12]\nDefault=Profiles/x1.Default (release)\nLocked=1\n");
  Object.entries(profiles ?? { "Profiles/x1.Default (release)": "" }).forEach(([p, text], i) => {
    put(join(data, p, "prefs.js"), text);
    utimesSync(join(data, p, "prefs.js"), 1000 + i, 1000 + i);
  });
  const script = join(home, "piped", "script");
  mkdirSync(dirname(script));
  copyFileSync("install.sh", script);
  const run = (...args) =>
    spawnSync("sh", [script, ...args], {
      env: { HOME: home, PATH: `${bin}:/usr/bin:/bin` },
      encoding: "utf8",
      detached: true, // no terminal to ask in
      timeout: 20000,
    });
  const prefs = (p = "Profiles/x1.Default (release)") => readFileSync(join(data, p, "prefs.js"), "utf8");
  const opened = () => {
    for (let i = 0; i < 40 && !existsSync(join(home, "opened")); i++) execFileSync("/bin/sleep", ["0.05"]);
    return existsSync(join(home, "opened"))
      ? readFileSync(join(home, "opened"), "utf8").trim().split("\n")
      : null;
  };
  return { home, run, prefs, opened };
}

test("install: changes the setting once and opens the add-on in the browser", () => {
  const t = setup({});
  const r = t.run("--yes");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Quit Zen to carry on/);
  assert.match(readFileSync(join(t.home, "asked"), "utf8"), /releases\/latest\/download\/paper-scout\.xpi/);
  assert.equal(t.prefs(), `${SETTING}\n`);
  assert.deepEqual(t.opened(), [
    "-a",
    join(t.home, "Applications/Zen.app"),
    "--args",
    join(t.home, ".cache/paper-scout/paper-scout.xpi"),
  ]);
  assert.equal(t.run().status, 0, "an update has nothing left to ask");
  assert.equal(t.prefs(), `${SETTING}\n`);
});

test("install: without a yes, nothing is changed or opened", () => {
  const t = setup({ profiles: { "Profiles/x1.Default (release)": SETTING.replace("false", "true") + "\n" } });
  const r = t.run();
  assert.equal(r.status, 1);
  assert.match(r.stderr, /add --yes to agree/);
  assert.equal(t.prefs(), SETTING.replace("false", "true") + "\n");
  assert.ok(!existsSync(join(t.home, "opened")));
});

test("install: a signed add-on needs no setting, and works in regular Firefox", () => {
  const t = setup({ signed: true });
  assert.equal(t.run().status, 0);
  assert.equal(t.prefs(), "");
  assert.ok(t.opened());
});

test("install: of several profiles, the one used last is changed", () => {
  const t = setup({
    installs: "[A]\nDefault=Profiles/old\n[B]\nDefault=Profiles/new\n",
    profiles: { "Profiles/old": "", "Profiles/new": "" },
  });
  assert.equal(t.run("--yes").status, 0);
  assert.equal(t.prefs("Profiles/old"), "");
  assert.equal(t.prefs("Profiles/new"), `${SETTING}\n`);
});

test("install: Linux", () => {
  const t = setup({ os: "Linux" });
  const r = t.run("--yes");
  assert.equal(r.status, 0, r.stderr);
  assert.equal(t.prefs(), `${SETTING}\n`);
  assert.deepEqual(t.opened(), [join(t.home, ".cache/paper-scout/paper-scout.xpi")]);
});

test("install: other systems are told to install by hand", () => {
  const r = setup({ os: "Windows_NT" }).run("--yes");
  assert.equal(r.status, 1);
  assert.match(r.stderr, /by hand/);
});
