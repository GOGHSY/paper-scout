export const DEFAULTS = {
  topics: [], // { id, name, keywords: [], exclude: [] }
  journals: [], // { name, issns: [], publisher }
  arxiv: false, // also search arXiv preprints
  arxivCategories: "", // e.g. "cs.CL, q-bio.NC"; empty means all
  daysBack: 21,
  refreshHours: 6,
  notify: true,
  openAlexKey: "",
  claudeKey: "",
  claudeModel: "claude-opus-5-6",
  obsidianMode: "app", // "app" = obsidian:// link, "rest" = Local REST API plugin, "folder" = vault we made in Downloads
  obsidianVault: "",
  obsidianFolder: "Papers",
  vaultPath: "", // where the vault we made is on disk
  vaults: [], // the ones to switch between: { mode: "app" | "folder", name, path }
  vaultChosen: false, // false until the user has picked one; until then nothing is assumed
  obsidianUrl: "http://127.0.0.1:27123",
  obsidianToken: "",
};

export async function getSettings() {
  const { settings } = await browser.storage.local.get("settings");
  const s = { ...DEFAULTS, ...settings },
    mode = s.obsidianMode;
  // Versions before 0.3 took any typed vault name, right or wrong. Such a name is dropped, so notes go to the vault that is open.
  if (mode === "app" && !s.vaultChosen) s.obsidianVault = "";
  if (
    mode !== "rest" &&
    s.obsidianVault &&
    !s.vaults.some((v) => v.mode === mode && v.name === s.obsidianVault)
  )
    s.vaults = [...s.vaults, { mode, name: s.obsidianVault, path: s.vaultPath }];
  return s;
}

// Under a lock, so two quick changes can't overwrite each other.
export const saveSettings = (patch) =>
  navigator.locks.request("settings", async () => {
    const next = { ...(await getSettings()), ...patch };
    await browser.storage.local.set({ settings: next });
    return next;
  });
