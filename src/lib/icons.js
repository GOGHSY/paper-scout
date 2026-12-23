import {
  Newspaper,
  LibraryBig,
  Waypoints,
  TextSearch,
  Settings2,
  Ellipsis,
  LayoutGrid,
  List,
  Search,
  ArrowLeft,
  Minus,
  Plus,
  Moon,
  PanelRight,
  RefreshCw,
  Bookmark,
  ArrowUp,
  X,
  BookOpen,
  Vault,
} from "lucide";

const ICONS = {
  feed: Newspaper,
  library: LibraryBig,
  map: Waypoints,
  ask: TextSearch,
  settings: Settings2,
  more: Ellipsis,
  grid: LayoutGrid,
  list: List,
  search: Search,
  back: ArrowLeft,
  minus: Minus,
  plus: Plus,
  night: Moon,
  panel: PanelRight,
  refresh: RefreshCw,
  save: Bookmark,
  send: ArrowUp,
  close: X,
  read: BookOpen,
  vault: Vault,
};
const make = (tag, attrs) => {
  const e = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
};

// Always decorative: every button that uses one also has text or an aria-label.
export function icon(name, size = 18) {
  const svg = make("svg", {
    viewBox: "0 0 24 24",
    width: size,
    height: size,
    fill: "none",
    stroke: "currentColor",
    "stroke-width": 1.7,
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "aria-hidden": "true",
    class: "icon",
  });
  svg.append(...ICONS[name].map(([tag, attrs]) => make(tag, attrs)));
  return svg;
}
