// Keeps an open page on the newest code and data, in both sections (sitebar.js loads it): the server brings GitHub's down
// by itself (server/lib/arrival.js), and this waits for that, redraws, reloads on newer code, and shows the server's one
// line when GitHub could not be reached or its code could not be taken. The published copy has no server: nothing here runs.
import { isStatic, resolveUrl } from "./api.js?v=0910edf9da";

const POLL_MS = 3000;
const LINE_MS = 60e3; // while the line shows, how often the status is read again
const AWAY_TRIES = 30; // about a minute and a half without an answer: a restart is over by then, so the server is off
const RELOADED_KEY = "nfl:reloadedForCommit";
const here = () => typeof document !== "undefined" && !isStatic();
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let firstCommit = null; // the code this page load began on
let drawnWith; // the last cycle's finish time the view on screen was drawn after; undefined until the first status
let ownCycles = 0; // cycles this page started and follows itself (refresh.js)
let following = null;
let lineTimer = null;

/** Whether a page reloads for this commit. Pure: once per commit, never for one it cannot name. */
export const reloadsFor = ({ first, commit, reloadedFor }) =>
  !!first && !!commit && commit !== first && commit !== reloadedFor;

function reloadForNewCode(commit) {
  firstCommit ??= commit ?? null;
  try {
    if (!reloadsFor({ first: firstCommit, commit, reloadedFor: sessionStorage.getItem(RELOADED_KEY) })) return;
    sessionStorage.setItem(RELOADED_KEY, commit);
  } catch {
    return; // with no storage a reload could not be kept to one
  }
  location.reload();
}

function paintLine(text) {
  const header = document.getElementById("sitebar")?.closest("header");
  let el = document.getElementById("arrive-line");
  if (!header || (el?.textContent ?? "") === (text ?? "")) return;
  if (!text) el.remove();
  else {
    if (!el) {
      el = document.createElement("div");
      el.id = "arrive-line";
      el.className = "arrive-line";
      el.setAttribute("role", "status");
      header.insertAdjacentElement("afterend", el);
    }
    el.textContent = text;
  }
  window.dispatchEvent(new Event("resize")); // the field is fitted to the height below the header
}

/** Takes in a status body read anywhere on the page. */
function noteStatus(body) {
  paintLine(body.app?.line ?? null);
  clearTimeout(lineTimer);
  if (body.app?.line) lineTimer = setTimeout(follow, LINE_MS);
  if (!ownCycles) reloadForNewCode(body.app?.commit);
}

async function readStatus() {
  try {
    const r = await fetch(resolveUrl("/api/refresh/status"), { headers: { accept: "application/json" } });
    return r.ok ? await r.json() : null;
  } catch {
    return null; // the server is away, for a restart or for good
  }
}

// The team pages redraw on the event; every other page keeps the data it was opened with, so it is loaded again.
function redraw() {
  const depth = document.getElementById("sitebar")?.dataset.section !== "analytics";
  if (depth && location.hash.startsWith("#/team/")) window.dispatchEvent(new CustomEvent("nfl:data-refreshed"));
  else location.reload();
}

// Reads the status until nothing is under way. `settled` resolves as soon as no arrival is, a refresh may still run.
function follow() {
  if (following) return following;
  let settle;
  const settled = new Promise((resolve) => (settle = resolve));
  const done = (async () => {
    for (let away = 0; away < AWAY_TRIES;) {
      const body = await readStatus();
      if (!body) away++;
      else {
        away = 0;
        noteStatus(body);
        if (!body.app?.arriving) {
          settle();
          if (!body.running) {
            const finished = body.lastRun?.finishedAt ?? null;
            const newer = drawnWith !== undefined && finished !== drawnWith;
            drawnWith = finished;
            if (newer && !ownCycles) redraw();
            return;
          }
        }
        drawnWith ??= body.lastRun?.finishedAt ?? null;
      }
      await wait(POLL_MS);
    }
  })().finally(() => {
    settle();
    following = null;
  });
  following = { settled, done };
  return following;
}

/** Resolves once no arrival is bringing code or data down (or the server has been away too long to wait for). */
export const arrivalSettled = () => (here() ? follow().settled : Promise.resolve());

/**
 * Runs a cycle this page starts and follows itself: meanwhile nothing here redraws or reloads for it. Returns fn's answer;
 * the status is read once more after it, for code that came down with the press.
 */
export async function duringOwnCycle(fn) {
  ownCycles++;
  try {
    return await fn();
  } finally {
    ownCycles--;
    if (here()) {
      const body = await readStatus();
      if (body && !body.running) drawnWith = body.lastRun?.finishedAt ?? null; // fn's own event redrew the view
      if (body) noteStatus(body);
    }
  }
}

if (here()) {
  follow();
  // Coming back to a tab left open counts as opening it.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") follow();
  });
}
