// Shows the page named in the address: app.html#library, app.html#map/<paper id>, and so on.
import { TABS, main, drawNav } from "./shell.js";
import { fill } from "./lib/ui.js";
import { feedPage } from "./pages/feed.js";
import { libraryPage } from "./pages/library.js";
import { mapPage } from "./pages/map.js";
import { askPage } from "./pages/ask.js";
import { settingsPage } from "./pages/settings.js";

const PAGES = { feed: feedPage, library: libraryPage, map: mapPage, ask: askPage, settings: settingsPage };
let cleanUps = [];

async function route() {
  const name = location.hash.slice(1).split("/")[0];
  const tab = TABS[name] ? name : "feed";
  cleanUps.forEach((fn) => fn());
  cleanUps = [];
  document.title = `${TABS[tab]} · Paper Scout`;
  await drawNav(tab);
  // A page can pass a function to run when the reader moves on.
  fill(main, await PAGES[tab]((fn) => cleanUps.push(fn)));
  scrollTo(0, 0);
}

addEventListener("hashchange", route);
addEventListener("reload-page", route);
route();
