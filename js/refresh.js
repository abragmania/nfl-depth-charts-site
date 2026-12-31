// window.NFLRefresh — the manual "Refresh now" control (step 8) plus D53's auto-refresh-on-open.
// See the step-8 integration note for the exact <script> tag and header-button markup.
// Talks to server/api/refresh.js: POST /api/refresh to start a cycle, GET /api/refresh/status to poll it.
//
// D67 static mode: the published copy has no server to refresh from, so everything in here that starts a
// cycle turns into a no-op, the Refresh now button is hidden, and the header chip says when the snapshot
// was published instead of how old the data is. isStatic() is api.js's single source of truth for the mode
// (the <meta name="nfl-static"> flag publish.mjs injects); resolveUrl() maps /api/refresh/status onto the
// published api/refresh/status.json.
// Cloud pull: the published copy's Pull now (public/js/site_pull.js) sits beside its published-time chip instead.
import { isStatic, resolveUrl } from "./api.js?v=0910edf9da";
import { mountPullNow } from "./site_pull.js?v=0910edf9da";
import { freshnessMark, setFreshness, statusInputs } from "./freshness.js?v=0910edf9da";
import { arrivalSettled, duringOwnCycle } from "./arrive.js?v=0910edf9da";

const POLL_MS = 5000;

// The app refreshes itself when opened if the data is more than 2 hours old (rule R248) - but never more than once
// per page load (this flag) and never more than once per hour even across reloads (the localStorage
// timestamp below), so hammering F5 or leaving a tab open can't spin up cycle after cycle.
let autoRefreshAttemptedThisLoad = false;
const AUTO_REFRESH_STORAGE_KEY = "nfl:autoRefreshLastAttempt";
const AUTO_REFRESH_MIN_GAP_MS = 60 * 60e3;

// localStorage can throw (private browsing, quota, disabled storage) - never let that crash startup.
// A read failure just means "no record of a recent attempt", which is the safe default.
function readLastAutoRefreshAttempt() {
  try {
    return Number(localStorage.getItem(AUTO_REFRESH_STORAGE_KEY)) || 0;
  } catch {
    return 0;
  }
}
function writeLastAutoRefreshAttempt(ts) {
  try {
    localStorage.setItem(AUTO_REFRESH_STORAGE_KEY, String(ts));
  } catch {
    /* can't persist - the per-page-load flag above still prevents a second attempt this load */
  }
}

// A small non-blocking toast in the corner, built with inline styles (this file may not touch
// public/css/*.css - owned by the Polish agent this session). Reused across calls: one element, its text
// and visibility swapped rather than creating a new node per toast.
let autoRefreshToastEl = null;
function showAutoRefreshToast(text) {
  if (!autoRefreshToastEl) {
    autoRefreshToastEl = document.createElement("div");
    autoRefreshToastEl.style.cssText =
      "position:fixed;bottom:1rem;right:1rem;z-index:9999;font-size:.75rem;" +
      "color:rgba(255,255,255,.85);background:rgba(0,0,0,.75);padding:.375rem .875rem;border-radius:1.25rem;" +
      "box-shadow:0 2px 8px rgba(0,0,0,.4);transition:opacity .3s;pointer-events:none;";
    document.body.appendChild(autoRefreshToastEl);
  }
  autoRefreshToastEl.textContent = text;
  autoRefreshToastEl.style.opacity = "1";
  autoRefreshToastEl.hidden = false;
}
function hideAutoRefreshToast(delayMs = 2500) {
  const el = autoRefreshToastEl;
  if (!el) return;
  setTimeout(() => {
    el.style.opacity = "0";
    setTimeout(() => {
      el.hidden = true;
    }, 300);
  }, delayMs);
}

async function getJson(url, opts) {
  let r;
  try {
    r = await fetch(resolveUrl(url), { headers: { accept: "application/json" }, ...opts });
  } catch (e) {
    return { ok: false, status: 0, body: null, networkError: e };
  }
  let body = null;
  try {
    body = await r.json();
  } catch {
    /* non-JSON body */
  }
  return { ok: r.ok, status: r.status, body };
}

function setSpinning(buttonEl, on) {
  if (!buttonEl) return;
  if (buttonEl.dataset.origLabel === undefined) buttonEl.dataset.origLabel = buttonEl.textContent;
  buttonEl.disabled = on;
  buttonEl.classList.toggle("is-spinning", on);
  buttonEl.textContent = on ? "Refreshing…" : buttonEl.dataset.origLabel;
}

// Polls GET /api/refresh/status every 5s until running is false, then returns the final status. A server that restarts on
// newer code just after it answered a press leaves a few reads unanswered while the cycle runs on, so an unanswered one is
// asked again; an answer starts the count over. Returns null once a minute has passed with no answer: the cycle's end was
// not seen, and the caller must not say the data was updated. onEachStatus is called with each answer, null for none;
// wait is for tests.
const STATUS_TRIES = 12;
const NO_END_SEEN = "the server stopped answering, so whether the refresh finished is not known";
export async function poll(onEachStatus, { wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) } = {}) {
  let unanswered = 0;
  for (;;) {
    const { ok, body } = await getJson("/api/refresh/status");
    const status = ok ? body : null;
    if (onEachStatus) onEachStatus(status);
    if (status && !status.running) return status;
    unanswered = status ? 0 : unanswered + 1;
    if (unanswered > STATUS_TRIES) return null;
    await wait(POLL_MS);
  }
}

// POSTs /api/refresh. A server that is restarting on newer code says so (503) instead of being cut off in its answer; the
// press is made again until the new one takes it.
const RESTART_TRIES = 12;
async function postRefresh(query = "") {
  for (let tries = 1; ; tries++) {
    const r = await getJson(`/api/refresh${query}`, { method: "POST" });
    const away = r.body?.error?.code === "restarting" || (tries > 1 && r.networkError);
    if (!away || tries >= RESTART_TRIES) return r;
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
}

// POSTs /api/refresh, disables buttonEl with a spinner label, polls until the run finishes, then dispatches
// "nfl:data-refreshed" on window so any page (team.js, landing.js) can reload without this file importing them.
// D65: the plain button is never forced - the server decides per source what is actually due, so clicking it
// twenty times does not re-ping the club sites. What it does read every time: injuries, game status, the lines,
// Sleeper's list and the weather. force:true (a deliberate "fetch everything now") is passed
// through as ?force=1 and makes the server ignore the cadence for that one run.
export async function trigger(buttonEl, { force = false } = {}) {
  if (isStatic()) return; // D67: nothing to refresh - the published copy is a snapshot, and the button is hidden
  await duringOwnCycle(() => press(buttonEl, force));
}

async function press(buttonEl, force) {
  setSpinning(buttonEl, true);
  let notRefreshed = false;
  try {
    const { ok, status, body, networkError } = await postRefresh(force ? "?force=1" : "");
    if (networkError) throw new Error("could not reach the server");
    // A 409 other than already_running refreshed nothing and is an error Adam sees.
    if (status === 409 && body?.error?.code !== "already_running") {
      notRefreshed = true;
      throw new Error(body?.error?.message || "this computer did not refresh");
    }
    if (!ok && status !== 409) throw new Error(body?.error?.message || `refresh failed to start (${status})`);
    // A 409 already_running means one is already running (another tab's, or the one that takes in newer data from
    // GitHub) - fall through and poll that run instead of treating it as a failure.
    const final = await poll();
    if (!final) throw new Error(NO_END_SEEN);
    showPublishNote(final.publish ?? null);
    window.dispatchEvent(new CustomEvent("nfl:data-refreshed"));
  } catch (e) {
    console.error("NFLRefresh.trigger failed:", e);
    if (buttonEl) buttonEl.title = e.message;
  } finally {
    setSpinning(buttonEl, false);
    if (notRefreshed) flashLabel(buttonEl, "Not refreshed", NOT_REFRESHED_MS);
  }
}

// The button's own label says the press did nothing, for a few seconds, then reads as before (the reason is in its title).
const NOT_REFRESHED_MS = 8000;
function flashLabel(buttonEl, text, ms) {
  if (!buttonEl) return;
  buttonEl.textContent = text;
  setTimeout(() => {
    if (buttonEl.textContent === text) buttonEl.textContent = buttonEl.dataset.origLabel ?? text;
  }, ms);
}

// What the last cycle did with the public site, in plain words for the line beside the Refresh now button (never
// silent when a publish is held). `pub` is /api/refresh/status's `publish` ({state, at, reason, pending}); null: nothing to say.
export function publishNoteText(pub) {
  if (!pub) return null;
  if (pub.state === "held")
    return "Site not published: uncommitted site code; it publishes on the next cycle once committed";
  if (pub.state === "refused") {
    const why = String(pub.reason ?? "")
      .replace(/^publish refused:\s*/i, "")
      .split(/(?<=\.)\s/)[0]
      .trim();
    return `Site not published: ${why || "this machine is behind GitHub"}`;
  }
  if (pub.state === "failed") return "Site publish failed; it is tried again on the next cycle";
  if (pub.state === "published" && pub.at && !Number.isNaN(Date.parse(pub.at))) return `published ${shortTime(pub.at)}`;
  return null;
}

// One small line after each Refresh now button (the team page re-creates the button on every render, so this is
// called again after each status read and each refresh). Inline style: this file does not own the stylesheets.
function showPublishNote(pub) {
  if (typeof document === "undefined") return;
  const text = publishNoteText(pub);
  for (const btn of document.querySelectorAll(".refresh-btn")) {
    let note = btn.nextElementSibling?.classList?.contains("refresh-publish-note") ? btn.nextElementSibling : null;
    if (!text) {
      note?.remove();
      continue;
    }
    if (!note) {
      note = document.createElement("span");
      note.className = "refresh-publish-note";
      note.style.cssText = "margin-left:.5rem;font-size:.6875rem;opacity:.8;white-space:nowrap;";
      btn.insertAdjacentElement("afterend", note);
    }
    note.textContent = text;
    note.title = pub?.reason ?? "";
    note.style.color = pub?.state === "published" ? "" : "#ffcf8a";
  }
}

function newestSuccess(sources) {
  const times = Object.values(sources || {})
    .map((s) => Date.parse(s?.lastSuccessAt ?? ""))
    .filter((t) => !Number.isNaN(t));
  return times.length ? new Date(Math.max(...times)).toISOString() : null;
}

function hasRecentError(sources) {
  return Object.values(sources || {}).some((s) => s?.lastError);
}

// D65: the two halves of the data now age at completely different rates, so one "data as of <time>" is a lie -
// after an injury-only cycle it would read as though the depth charts had just been refreshed too. The chip says
// what each half actually is: the NFL week the football data is from, and the clock time the injury feeds were
// last read. Kept to one short line (about the width of the old text, which the header is sized for); the full
// timestamps go in the tooltip.
const shortTime = (iso) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

function cadenceChipText(cadence) {
  const football = cadence?.classes?.weekly;
  const injuries = cadence?.classes?.injury;
  const ratings = cadence?.classes?.daily; // D88: Madden ratings, absent entirely on a pre-D88 last_run.json
  if (!football?.at && !injuries?.at && !ratings?.at) return null;
  const parts = [];
  const week = football?.week ?? cadence?.week;
  if (football?.at)
    parts.push(`football: ${Number.isInteger(week) ? `wk ${week}` : new Date(football.at).toLocaleDateString()}`);
  if (injuries?.at) parts.push(`injuries: ${shortTime(injuries.at)}`);
  if (ratings?.at) parts.push(`ratings: ${shortTime(ratings.at)}`);
  return parts.join(" · ");
}

// The same facts spelled out in full for the tooltip.
function cadenceLines(cadence) {
  const out = [];
  const football = cadence?.classes?.weekly;
  const injuries = cadence?.classes?.injury;
  const ratings = cadence?.classes?.daily; // D88
  if (football?.at)
    out.push(
      `Football data: week ${football.week ?? cadence?.week ?? "?"} (fetched ${new Date(football.at).toLocaleString()})`,
    );
  if (injuries?.at) out.push(`Injuries: ${new Date(injuries.at).toLocaleString()}`);
  if (ratings?.at) out.push(`Madden ratings: ${new Date(ratings.at).toLocaleString()}`);
  return out;
}

// Colours the site bar's mark and every team header chip by the shared rule (freshness.js).
function paintMark(el, errored = false) {
  const { cls, why } = freshnessMark();
  for (const chip of [el, ...document.querySelectorAll(".asof-chip")]) {
    if (!chip) continue;
    chip.classList.toggle("green", cls === "green" && !errored);
    chip.classList.toggle("amber", cls === "amber" && !errored);
    if (chip !== el) chip.title = [chip.title.split("\n")[0], why].filter(Boolean).join("\n");
  }
}

// Fills el with "data as of <time>": green while current, amber when an update is due (freshness.js), red if any
// source group's last attempt errored. The red state is an inline style, there being no red chip class.
export async function renderStatus(el) {
  if (!el) return;
  const { ok, body } = await getJson("/api/refresh/status");
  if (isStatic()) return renderPublishedStatus(el, ok ? body : null);
  if (!ok || !body) {
    el.textContent = "data as of —";
    el.classList.remove("amber", "green");
    el.style.background = "";
    el.style.color = "";
    return;
  }
  const asOf = newestSuccess(body.sources);
  setFreshness(statusInputs(body));
  const errored = hasRecentError(body.sources);
  // D65 chip when the server knows the cadence; the old single timestamp is the fallback for a cache that has
  // never been through a post-D65 cycle.
  el.textContent = cadenceChipText(body.cadence) ?? `data as of ${asOf ? new Date(asOf).toLocaleString() : "—"}`;
  paintMark(el, errored);
  el.style.background = errored ? "#5a1414" : "";
  el.style.color = errored ? "#ffb3b3" : "";
  const lines = cadenceLines(body.cadence);
  const headline = errored ? "At least one data source failed on the last refresh." : freshnessMark().why;
  el.title = [headline, ...lines].filter(Boolean).join("\n");
  showPublishNote(body.publish ?? null);
}

// D53: called once at startup (public/js/main.js, after the router starts). Starts a refresh cycle only
// if nothing is already running and the data looks stale, using the same "newest completed cycle, else
// newest per-source success" logic renderStatus/newestSuccess already use elsewhere in this file. Reuses
// poll() and dispatches the same "nfl:data-refreshed" event as the manual trigger() so every open view
// re-renders identically regardless of which path started the cycle.
// D65: the question "should this page ask for a refresh at all" is answered here, but WHAT that refresh fetches
// is the server's decision, per source. So opening the app with data over two hours old reads what a press reads
// (injuries, game status, the lines, Sleeper's list, the weather) and leaves the football sources alone until the NFL
// week has moved on. No computer task refreshes on a
// timer: this, a press, and the weekly cloud run are the only starts, beside the cycle that takes in data another
// computer or the cloud already read (tools/app_arrive.mjs). That one is waited for first, so what it brought counts here.
export async function autoRefreshIfStale({ maxAgeHours = 2 } = {}) {
  if (isStatic()) return; // D67: the published copy never contacts a football source
  if (autoRefreshAttemptedThisLoad) return; // never more than once per page load
  autoRefreshAttemptedThisLoad = true;

  const lastAttempt = readLastAutoRefreshAttempt();
  if (lastAttempt && Date.now() - lastAttempt < AUTO_REFRESH_MIN_GAP_MS) return; // never more than once/hour

  await arrivalSettled();
  const { ok, body } = await getJson("/api/refresh/status");
  if (!ok || !body) return; // server unreachable - nothing to trigger, and no point recording an attempt
  if (body.running) return; // a press or another tab already started one

  const newest = body.lastRun?.finishedAt ?? newestSuccess(body.sources);
  const ageHours = newest ? (Date.now() - Date.parse(newest)) / 3_600_000 : Infinity;
  if (Number.isFinite(ageHours) && ageHours <= maxAgeHours) return; // fresh enough - nothing to do

  writeLastAutoRefreshAttempt(Date.now());
  await duringOwnCycle(autoRefresh);
}

async function autoRefresh() {
  try {
    showAutoRefreshToast("Refreshing data…");
    const { ok: postOk, status, body, networkError } = await postRefresh();
    if (networkError) throw new Error("could not reach the server");
    // 409 already_running = a run started between our status check and this POST (another tab, a manual click)
    // - not a failure, just poll that run instead, exactly like trigger() does. Any other 409
    // refreshed nothing, so "Data updated" is never shown for it.
    if (status === 409 && body?.error?.code !== "already_running")
      throw new Error(body?.error?.message || "this computer did not refresh");
    if (!postOk && status !== 409) throw new Error(`auto-refresh failed to start (${status})`);
    if (!(await poll())) throw new Error(NO_END_SEEN);
    showAutoRefreshToast("Data updated");
    window.dispatchEvent(new CustomEvent("nfl:data-refreshed"));
    hideAutoRefreshToast();
  } catch (e) {
    console.error("NFLRefresh.autoRefreshIfStale failed:", e);
    if (autoRefreshToastEl) autoRefreshToastEl.hidden = true; // fail silent per spec - no error toast
  }
}

// D67: the published chip. "data as of" would be misleading on a copy that can never update itself - what a
// visitor needs to know is when the snapshot was taken. The full football-week / injury-clock detail still
// goes in the tooltip, so the same two facts are one hover away.
// The mark is judged from source.json's data time and the week's end the published schedule carries.
async function renderPublishedStatus(el, body) {
  const [stamp, teams] = await Promise.all([
    getJson(new URL("../source.json", import.meta.url).href),
    getJson("/api/teams"),
  ]);
  if (body || stamp.body?.dataAsOf) {
    const inputs = statusInputs(body);
    setFreshness({
      ...inputs,
      dataAt: stamp.body?.dataAsOf ?? inputs.dataAt,
      weekEndsAt: teams.body?.weekEndsAt ?? null,
    });
  }
  const at = body?.published ?? body?.lastRun?.finishedAt ?? null;
  el.textContent = at
    ? `published ${new Date(at).toLocaleDateString(undefined, { month: "short", day: "numeric" })}`
    : "published snapshot";
  // The header chip ships hidden (index.html) because the live app shows the same fact in the team header.
  // On the published copy it is the only place that says how old the whole snapshot is, so show it.
  el.hidden = false;
  paintMark(el);
  el.style.background = "";
  el.style.color = "";
  el.title = [
    freshnessMark().why,
    at ? `Published ${new Date(at).toLocaleString()}` : "",
    ...cadenceLines(body?.cadence),
    "This is a published copy; Pull now refreshes and republishes it on GitHub's servers.",
  ]
    .filter(Boolean)
    .join("\n");
  mountPullNow(el); // cloud pull: once per page load, after the chip
}

// The Refresh now button is markup owned by public/js/team.js and re-created on every team render, so the
// published copy hides it with one stylesheet rule rather than reaching into that file's DOM after the fact.
function hideRefreshControls() {
  if (typeof document === "undefined" || document.getElementById("nfl-static-style")) return;
  const s = document.createElement("style");
  s.id = "nfl-static-style";
  s.textContent = ".refresh-btn{display:none !important;}";
  (document.head || document.documentElement).appendChild(s);
}
if (isStatic()) hideRefreshControls();
// A tab left open across a week's flip or a Wednesday re-judges its mark on the next navigation.
if (typeof window.addEventListener === "function")
  window.addEventListener("hashchange", () => {
    const el = document.getElementById("asof");
    if (el && !el.style.background) paintMark(el);
  });

window.NFLRefresh = { trigger, poll, renderStatus, autoRefreshIfStale, isStatic };
