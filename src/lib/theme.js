// Light, dark, or whatever the system uses. Shared by every page of the extension.
export const theme = () => localStorage.theme || "";
const apply = () => {
  if (theme()) document.documentElement.dataset.theme = theme();
  else delete document.documentElement.dataset.theme;
};
export function setTheme(v) {
  localStorage.theme = v;
  apply();
  dispatchEvent(new Event("themechange"));
}
addEventListener("storage", (e) => {
  if (e.key === "theme") {
    apply();
    dispatchEvent(new Event("themechange"));
  }
});
apply();
