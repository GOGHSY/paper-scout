const STOP = new Set(
  (
    "a an and are as at be been but by can could did do does for from had has have how i if in into is it its may more most no not of on or our " +
    "such than that the their them then there these they this to was we were what when where which who why will with would you your also using used use via between both during each et al fig"
  ).split(" "),
);

// PDFs often store "fi" and "fl" as single characters, which breaks search in other apps.
export const plainLetters = (s) => s.replace(/[\uFB00-\uFB06]/g, (c) => c.normalize("NFKD"));
export const fold = (s) =>
  (s || "")
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase();

// Small suffix stripper: enough to match "networks" with "network" without a full stemmer.
export function stem(w) {
  if (w.length <= 3 || /\d/.test(w)) return w;
  if (w.endsWith("ies") && w.length > 4) return w.slice(0, -3) + "y";
  if (/(ss|us|is)$/.test(w)) return w;
  if (/(ches|shes|sses|xes)$/.test(w)) return w.slice(0, -2);
  if (w.endsWith("s")) w = w.slice(0, -1);
  if (w.endsWith("ing") && w.length > 6) w = w.slice(0, -3);
  else if (w.endsWith("ed") && w.length > 5) w = w.slice(0, -2);
  return w.length > 4 && w.endsWith("e") ? w.slice(0, -1) : w;
}

export const words = (s) => fold(s).match(/[\p{L}\p{N}]+/gu) || [];
export const tokens = (s) =>
  words(s)
    .filter((w) => !STOP.has(w) && (w.length > 1 || /\p{N}|\p{Script=Han}/u.test(w)))
    .map(stem);

// Splits pages into overlapping passages that never cross a page, so every passage can be cited by page number.
export function chunkPages(pages, size = 170, overlap = 35) {
  const out = [];
  pages.forEach((text, i) => {
    const w = (text || "")
      .replace(/(\p{L})-\s+(\p{Ll})/gu, "$1$2")
      .split(/\s+/)
      .filter(Boolean);
    for (let start = 0; start < w.length; start += size - overlap) {
      const part = w.slice(start, start + size);
      if (start > 0 && part.length <= overlap) break;
      out.push({ page: i + 1, text: part.join(" ") });
      if (start + size >= w.length) break;
    }
  });
  return out;
}

export const stripMarkup = (s) =>
  (s || "")
    // Citation numbers after a word go; exponents such as 10<sup>3</sup> and m<sup>2</sup> stay.
    .replace(/(?<=[a-z]{3}|[.,;)])\s*<(?:jats:)?sup>[\d\s,–-]+<\/(?:jats:)?sup>/gi, "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
