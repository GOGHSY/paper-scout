import * as db from "./db.js";

export const isPdf = async (blob) =>
  new TextDecoder("latin1").decode(await blob.slice(0, 1024).arrayBuffer()).includes("%PDF-");
export const pdfAddress = (paper) => paper.pdfUrl.replace(/^http:/, "https:");
export const mayFetch = (paper) =>
  browser.permissions.contains({ origins: [`${new URL(pdfAddress(paper)).origin}/*`] });

export async function fetchPdf(paper) {
  const res = await fetch(pdfAddress(paper), { credentials: "include", signal: AbortSignal.timeout(90000) }),
    blob = await res.blob();
  if (!res.ok || !(await isPdf(blob))) throw new Error("The site didn't send a PDF");
  await db.put("files", { id: paper.id, blob });
  return blob;
}
