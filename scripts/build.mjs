// Builds the extension into dist/. With --package it also makes paper-scout.xpi.
import { execFileSync } from "node:child_process";
import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { build } from "esbuild";

const PDFJS = "node_modules/pdfjs-dist";
const PAGES = ["app", "reader", "popup"];

const ours = await readFile("LICENSE", "utf8");

await rm("dist", { recursive: true, force: true });
await mkdir("dist/pdfjs", { recursive: true });

const shared = {
  outdir: "dist",
  bundle: true,
  minify: true,
  target: "firefox140",
  legalComments: "none", // every license goes into THIRD_PARTY_LICENSES.txt instead
  logLevel: "warning",
  external: ["node:*"],
  metafile: true,
};
const results = await Promise.all([
  // The background script is a classic script, so its listeners exist the moment Firefox wakes it.
  build({ ...shared, entryPoints: ["src/background.js"], format: "iife" }),
  build({
    ...shared,
    entryPoints: PAGES.map((p) => `src/${p}.js`),
    format: "esm",
    splitting: true,
    chunkNames: "chunks/[name]-[hash]",
  }),
]);

const copies = ["manifest.json", "style.css", "icons", "fonts", ...PAGES.map((p) => `${p}.html`)];
await Promise.all([
  ...copies.map((f) => cp(`src/${f}`, `dist/${f}`, { recursive: true })),
  cp("LICENSE", "dist/LICENSE.txt"),
  cp(`${PDFJS}/build/pdf.worker.min.mjs`, "dist/pdfjs/pdf.worker.mjs"),
  cp(`${PDFJS}/web/pdf_viewer.css`, "dist/pdfjs/pdf_viewer.css"),
  cp(`${PDFJS}/web/images`, "dist/pdfjs/images", { recursive: true }),
  ...["cmaps", "standard_fonts", "wasm", "iccs"].map((d) =>
    cp(`${PDFJS}/${d}`, `dist/pdfjs/${d}`, { recursive: true }),
  ),
]);
await writeFile("dist/THIRD_PARTY_LICENSES.txt", await licenses());
console.log("Built dist/");

if (process.argv.includes("--package")) {
  const args = ["build", "--source-dir", "dist", "--artifacts-dir", ".", "--overwrite-dest"];
  execFileSync("npx", ["web-ext", ...args, "--filename", "paper-scout.xpi"], { stdio: "ignore" });
  console.log("Packed paper-scout.xpi");
}

// Lists the packages esbuild really bundled, plus the fonts, each with its full license text.
async function licenses() {
  const packages = new Set(["@fontsource-variable/newsreader", "@fontsource-variable/instrument-sans"]);
  for (const { metafile } of results) {
    for (const output of Object.values(metafile.outputs)) {
      for (const [file, { bytesInOutput }] of Object.entries(output.inputs)) {
        const name = /.*node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(file)?.[1];
        if (name && bytesInOutput > 0) packages.add(name);
      }
    }
  }
  const entries = [];
  for (const name of [...packages].sort()) {
    const dir = `node_modules/${name}`;
    const { version, license, author } = JSON.parse(await readFile(`${dir}/package.json`, "utf8"));
    const files = (await readdir(dir)).filter((f) => /^(licen[cs]e|notice)/i.test(f)).sort();
    const texts = await Promise.all(files.map((f) => readFile(`${dir}/${f}`, "utf8")));
    if (!files.length) texts.push(mitText(name, license, author));
    entries.push(`${name} ${version} (${license})\n\n${texts.map((t) => t.trim()).join("\n\n")}`);
  }
  const rule = `\n\n${"-".repeat(78)}\n\n`;
  const intro =
    "Paper Scout includes the software and fonts below. Licenses for the fonts, character maps and decoders\nthat come with PDF.js are next to those files, in the pdfjs folder.";
  return `${intro}${rule}${entries.join(rule)}\n`;
}

// A few packages declare the MIT license but don't ship its text. Anything else has to be looked at by a person.
function mitText(name, license, author) {
  if (license !== "MIT") throw new Error(`${name} (${license}) has no license file to include`);
  return ours.replace(/^Copyright .*$/m, `Copyright (c) ${author?.name || author || `the ${name} authors`}`);
}
