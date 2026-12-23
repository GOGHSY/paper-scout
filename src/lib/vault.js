// A vault is just a folder. Extensions may only write inside Downloads, so that is where ours goes.
import * as db from "./db.js";
import { getSettings, saveSettings } from "./settings.js";
import { exportPaper, inLibrary, patch } from "./store.js";
import { safeName, sentTo, targetOf } from "./obsidian.js";
import { fetchPdf, mayFetch } from "./pdffile.js";

export async function download(filename, blob) {
  const url = URL.createObjectURL(blob);
  try {
    // "uniquify" never replaces a file, so nothing written in the vault can be lost.
    const id = await browser.downloads.download({ url, filename, saveAs: false, conflictAction: "uniquify" });
    for (let i = 0; i < 600; i++) {
      const [item] = await browser.downloads.search({ id });
      if (item?.state === "complete") return item;
      if (item?.state === "interrupted")
        throw new Error(`Couldn't write ${filename.split("/").pop()} (${item.error})`);
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error("Writing to the Downloads folder took too long");
  } finally {
    URL.revokeObjectURL(url);
  }
}

export const saverFor = (vault) => async (path, blob) => {
  const item = await download(`${vault}/${path}`, blob);
  await browser.downloads.erase({ id: item.id }); // takes it off the downloads list; the file stays
  return [...path.split("/").slice(0, -1), item.filename.split(/[\\/]/).pop()].join("/");
};

const START = "Start here.md";
const startFile = async (vaultPath) =>
  vaultPath ? (await browser.downloads.search({ filename: vaultPath + START }))[0] : undefined;

export async function showVault(vaultPath) {
  const item = await startFile(vaultPath);
  if (!item?.exists) throw new Error(`Look for the folder at ${vaultPath}`);
  await browser.downloads.show(item.id);
}

// Makes the vault, or adds whatever is missing when it already exists.
export async function createVault(name, progress = () => {}) {
  const vault = safeName(name),
    old = await getSettings();
  const have = old.vaults.find((v) => v.mode === "folder" && v.name === vault),
    start = await startFile(have?.path);
  let vaultPath = start?.exists ? have.path : "";
  if (!vaultPath) {
    const item = await download(
      `${vault}/${START}`,
      new Blob(
        [
          `# ${vault}\n\nPaper Scout keeps your papers here.\n\n- **${old.obsidianFolder || "Papers"}** has one note per paper, with its highlights. Write anything you like under "My notes".\n- **PDFs**, inside it, has the papers themselves. Page links in the notes open them at the right page.\n- Text you collect from web pages goes to **Inbox**.\n\nKeep this folder in Downloads: the browser can't write anywhere else.\n`,
        ],
        { type: "text/markdown" },
      ),
    );
    vaultPath = item.filename.slice(0, -item.filename.split(/[\\/]/).pop().length);
  }
  const settings = await saveSettings({
    obsidianMode: "folder",
    obsidianVault: vault,
    vaultPath,
    vaultChosen: true,
    vaults: [...old.vaults.filter((v) => v !== have), { mode: "folder", name: vault, path: vaultPath }],
  });
  let notes = 0,
    pdfs = 0,
    noPdf = 0;
  const papers = (await db.all("papers")).filter(inLibrary);
  for (const [i, p] of papers.entries()) {
    progress(i + 1, papers.length);
    // A vault we just made is empty, whatever older records say.
    const known = sentTo(settings, p) && start?.exists;
    if (!known && sentTo(settings, p)) {
      const sent = { ...p.sent };
      delete sent[targetOf(settings)];
      await patch(p.id, { obsidian: null, sent });
    }
    let file = (await db.get("files", p.id))?.blob;
    if (!file && p.pdfUrl && (await mayFetch(p))) file = await fetchPdf(p).catch(() => null);
    if (file) pdfs++;
    else noPdf++;
    if (!known) {
      await exportPaper(p.id, { save: saverFor(vault) });
      notes++;
    }
  }
  return { notes, pdfs, noPdf, vaultPath };
}
