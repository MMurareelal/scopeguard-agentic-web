// Scope Desk's three views: Check a deal, Negotiate and After signing.
//
// All three live in one page, because the assistant's website_* actions read and write the
// fields of every view. A view's link is its id as a hash (#negotiate), and a link to
// anything inside a view (#verify-heading) opens that view first. The assistant sits
// outside the views, so a link to it keeps the current one.

const DEFAULT_VIEW = "check";
const SITE_TITLE = document.title;

const views = () => [...document.querySelectorAll("[data-view]")];

/** The element a hash names, or null. */
function target(hash) {
  try {
    return document.getElementById(decodeURIComponent(hash.replace(/^#/, "")));
  } catch {
    return null;
  }
}

/** Show one view, hide the others and mark its link. */
function show(view) {
  for (const v of views()) v.hidden = v !== view;
  for (const link of document.querySelectorAll("[data-view-link]")) {
    if (link.hash === `#${view.id}`) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  document.title = view.id === DEFAULT_VIEW ? SITE_TITLE : `${view.dataset.view} — Fairscope Scope Desk`;
}

/** Open or close the scripted demo's panel. */
export function toggleDemo(open) {
  const panel = document.getElementById("no-key-demo");
  const button = document.getElementById("demo-open");
  panel.hidden = !open;
  button.setAttribute("aria-expanded", String(open));
  button.textContent = open ? "Hide the demo" : "Play the demo";
}

/**
 * Bring an element into view, opening the view or panel that holds it.
 *
 * :param id: The element's id.
 * :param options: focus moves the keyboard there too, for a move the visitor asked for.
 */
export function openSection(id, { focus = true } = {}) {
  const el = document.getElementById(id);
  if (!el) return;
  const view = el.closest("[data-view]");
  if (view) {
    show(view);
    // The page opened this view itself: put it in the address, so reload and Back work.
    const named = target(location.hash)?.closest("[data-view]")?.id || DEFAULT_VIEW;
    if (named !== view.id) history.pushState(null, "", `#${view.id}`);
  }
  if (el.closest("#no-key-demo")) toggleDemo(true);
  if (el === view) window.scrollTo({ top: 0, behavior: "instant" });
  else el.scrollIntoView({ block: "start" });
  if (!focus) return;
  const spot = el === view ? view.querySelector("h1") : el;
  if (spot.tabIndex < 0 && !spot.hasAttribute("tabindex")) spot.tabIndex = -1;
  spot.focus({ preventScroll: true });
}

function start() {
  document.getElementById("demo-open").addEventListener("click", () => {
    if (document.getElementById("no-key-demo").hidden) openSection("demo-heading");
    else toggleDemo(false);
  });
  window.addEventListener("hashchange", () => {
    if (!location.hash) openSection(DEFAULT_VIEW);
    else if (target(location.hash)) openSection(target(location.hash).id);
  });
  // A link to the section already in the address fires no hashchange, but the visitor may
  // have moved to another view or closed the demo since.
  document.addEventListener("click", (event) => {
    const link = event.target instanceof Element ? event.target.closest('a[href^="#"]') : null;
    if (link && link.hash === location.hash && target(link.hash)) openSection(target(link.hash).id);
  });
  const first = target(location.hash);
  if (first) openSection(first.id, { focus: false });
  else show(document.getElementById(DEFAULT_VIEW));
}

start();
