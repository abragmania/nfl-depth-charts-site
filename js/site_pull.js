// The public site's Pull now (cloud pull, Adam's order 11:43 AM 2026-12-04), in the shape of NBADFSRankings'
// site-src/site-pull.js. The published copy has no server, so its Pull now starts the cloud job
// (.github/workflows/cloud-pull.yml) through GitHub's API with a fine-grained key Adam pastes once (Actions read and write
// on abragmania/NFLDepthCharts). The key is kept in this browser's localStorage, sent to api.github.com in a header and
// nowhere else, never in an address or a log; Forget key removes it. The press follows the run every 5 s for up to
// 15 minutes with a short status line; when the run pushed a publish it waits for the site to serve it (its source.json)
// and reloads the page. A 401 or 403 says the key is wrong or expired and offers Replace key; any other error is one line.
// The local app keeps its Refresh Now (public/js/refresh.js mounts this in static mode). Pure parts are tested in node
// (tests/site_pull.test.mjs); nothing here touches the document at load.

export const DATA_REPO = "abragmania/NFLDepthCharts";
export const WORKFLOW = "cloud-pull.yml";
export const POLL_MS = 5_000,
  MAX_MS = 15 * 60_000;
export const FIND_AFTER_ERROR_MS = 60_000; // after an unclear answer to the start, how long the runs list is watched for the run
export const POLL_ERRORS = 3; // GitHub errors in a row while following a run before the answer is "unknown"
export const SITE_WAIT_MS = 4 * 60_000; // after a run that pushed, how long the site's source.json is watched for the publish
export const STORE_KEY = "nfl:githubKey";
// The workflow step that runs when, and when alone, the run's publish pushed (the workflow test pins this name).
export const PUSHED_STEP = "snapshot pack and upload";
const API = "https://api.github.com";
const CHECK_ACTIONS = "check Actions on GitHub before pressing again";
const QUEUED = Object.freeze(["queued", "waiting", "pending", "requested"]);

// ---------- the key, in this browser alone ----------
export function keyStore(storage = globalThis.localStorage) {
  return {
    get() {
      try {
        return storage?.getItem(STORE_KEY) || null;
      } catch {
        return null;
      }
    },
    set(v) {
      try {
        storage?.setItem(STORE_KEY, v);
        return true;
      } catch {
        return false;
      }
    },
    forget() {
      try {
        storage?.removeItem(STORE_KEY);
      } catch {
        /* this browser keeps nothing, so there is nothing to remove */
      }
    },
  };
}

/** The headers every GitHub call carries; the key goes here and nowhere else. Pure. */
export const ghHeaders = (key) => ({
  Accept: "application/vnd.github+json",
  Authorization: `Bearer ${key}`,
  "X-GitHub-Api-Version": "2022-11-28",
});

/** The dispatch call: the cloud job on main. Pure. */
export const dispatchRequest = (key) => ({
  url: `${API}/repos/${DATA_REPO}/actions/workflows/${WORKFLOW}/dispatches`,
  init: {
    method: "POST",
    headers: { ...ghHeaders(key), "Content-Type": "application/json" },
    body: JSON.stringify({ ref: "main" }),
  },
});
export const runsUrl = () =>
  `${API}/repos/${DATA_REPO}/actions/workflows/${WORKFLOW}/runs?event=workflow_dispatch&per_page=10`;
export const runUrl = (id) => `${API}/repos/${DATA_REPO}/actions/runs/${encodeURIComponent(id)}`;
export const jobsUrl = (id) => `${runUrl(id)}/jobs`;

/** What a refused GitHub answer means, as a sentence; key: true when the key itself is the problem. Pure. */
export function refusal(status, message = "") {
  const said = String(message ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 160);
  if (status === 401) return { key: true, why: "GitHub refused the key (401): it is wrong or expired" };
  if (status === 403)
    return {
      key: true,
      why: `GitHub refused the key (403${said ? `: ${said}` : ""}): it needs Actions read and write on ${DATA_REPO}, or it has expired`,
    };
  if (status === 404)
    return {
      key: true,
      why: `GitHub could not find the cloud job with this key (404): it needs Actions read and write on ${DATA_REPO}`,
    };
  return { key: false, why: `GitHub answered ${status}${said ? ` (${said})` : ""}` };
}

/** The run this press started: the newest workflow_dispatch run that was not listed before the press, or null. Pure. */
export function pickRun(runs, knownIds) {
  const known = new Set(knownIds ?? []);
  return (
    (Array.isArray(runs) ? runs : [])
      .filter((r) => r && r.event === "workflow_dispatch" && Number.isFinite(r.id) && !known.has(r.id))
      .sort((a, b) => b.id - a.id)[0] ?? null
  );
}

/** "45 s", "2 min 05 s". Pure. */
export function elapsedWords(secs) {
  const s = Math.max(0, Math.round(Number(secs) || 0));
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")} s`;
}

/** The status line while a run is followed. run: GitHub's run, or null before it shows. Pure. */
export function runStatusLine(run, secs) {
  if (!run) return `Cloud pull asked for ${elapsedWords(secs)} ago; GitHub has not started it yet…`;
  if (QUEUED.includes(run.status)) return `Cloud pull waiting in GitHub's queue… ${elapsedWords(secs)}`;
  return `Cloud pull running… ${elapsedWords(secs)}`;
}

/** Whether a finished run's publish pushed, from its jobs' steps: true, false, or null when the steps do not say. Pure. */
export function publishPushedFromJobs(jobs) {
  const steps = (Array.isArray(jobs) ? jobs : []).flatMap((j) => (Array.isArray(j?.steps) ? j.steps : []));
  const step = steps.find((s) => s?.name === PUSHED_STEP);
  if (!step) return null;
  if (step.conclusion === "success") return true;
  if (step.conclusion === "skipped") return false;
  return step.conclusion === "failure" ? true : null; // a failed snapshot upload still means the publish pushed
}

/** Whether the site's source.json shows a newer publish than `before` (builtAt, else dataAsOf). Pure. */
export function stampChanged(before, after) {
  const t = (s) => {
    const v = Date.parse(s?.builtAt ?? s?.dataAsOf ?? "");
    return Number.isFinite(v) ? v : null;
  };
  const a = t(after);
  if (a === null) return false;
  const b = t(before);
  return b === null || a > b;
}

/** The last line of a press, by what is known. at: "3:41 PM". Pure. */
export function doneLine({ conclusion, pushed, siteChanged, at }) {
  const ok = conclusion === "success";
  if (siteChanged)
    return ok
      ? `Cloud pull done at ${at}; loading the new data…`
      : `Cloud pull ended with a fault at ${at} (${conclusion}), but the site was published; loading the new data…`;
  if (!ok)
    return `Cloud pull ended at ${at} (${conclusion ?? "no result"}); the site was not updated. The run's log on GitHub says why.`;
  if (pushed === false)
    return `Cloud pull done at ${at}; the site was not republished (nothing new, no push key, or a publish check said no). The run's summary on GitHub says which.`;
  return `Cloud pull done at ${at}, but the site does not show the new publish yet; it should appear within minutes (reload then).`;
}

const atWords = (ms) => new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const stampUrl = () =>
  /^https?:/.test(import.meta.url) ? new URL("../source.json", import.meta.url).href : "source.json";

/**
 * The press. deps: { fetchImpl, store, now, sleep, ask(text) (resolves the pasted key or null), readStamp() (the site's
 * source.json or null), reload() }. run({ progress(line) }) resolves { state: "pulled" | "done" | "failed" | "unknown", line }.
 */
export function createSitePull({
  fetchImpl = (...a) => fetch(...a),
  store = keyStore(),
  now = Date.now,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  ask,
  readStamp,
  reload = () => globalThis.location?.reload(),
} = {}) {
  const gh = async (key, url, init = {}) => {
    const r = await fetchImpl(url, {
      cache: "no-store",
      ...init,
      headers: { ...ghHeaders(key), ...(init.headers ?? {}) },
    });
    if (!r.ok && r.status !== 204) {
      let message = "";
      try {
        message = (await r.json())?.message ?? "";
      } catch {
        message = "";
      }
      const said = refusal(r.status, message);
      throw Object.assign(new Error(said.why), { keyProblem: said.key, status: r.status });
    }
    return r;
  };
  const listRuns = async (key) => {
    const b = await (await gh(key, runsUrl())).json();
    return Array.isArray(b?.workflow_runs) ? b.workflow_runs : [];
  };
  const stamp = async () => {
    try {
      return (await (readStamp ?? defaultReadStamp(fetchImpl))()) ?? null;
    } catch {
      return null;
    }
  };
  let lastKeyProblem = false;
  const failed = (why) => ({ state: "failed", line: `Not pulled: ${why}.` });
  const unknown = (why) => ({ state: "unknown", line: `Cloud pull: ${why}.` });

  async function start(key, known, progress) {
    const d = dispatchRequest(key);
    try {
      await gh(key, d.url, d.init);
      return { runId: null };
    } catch (e) {
      if (e.keyProblem) {
        lastKeyProblem = true;
        return { out: failed(e.message) };
      }
      // An unclear answer: the run may have started all the same, so the runs list is watched for it first.
      const until = now() + FIND_AFTER_ERROR_MS;
      while (now() < until) {
        await sleep(POLL_MS);
        progress?.(`GitHub's answer to the start was unclear (${e.message}); looking for the run…`);
        try {
          const id = pickRun(await listRuns(key), known)?.id ?? null;
          if (id !== null) return { runId: id };
        } catch {
          /* asked again on the next turn */
        }
      }
      return { out: unknown(`the cloud job may have started (${e.message}); ${CHECK_ACTIONS}`) };
    }
  }

  async function follow(key, known, firstId, progress, startedAt) {
    let runId = firstId,
      errors = 0;
    while (now() - startedAt < MAX_MS) {
      await sleep(POLL_MS);
      const secs = (now() - startedAt) / 1000;
      try {
        if (runId === null) {
          runId = pickRun(await listRuns(key), known)?.id ?? null;
          if (runId === null) {
            progress?.(runStatusLine(null, secs));
            errors = 0;
            continue;
          }
        }
        const run = await (await gh(key, runUrl(runId))).json();
        errors = 0;
        if (run?.status !== "completed") {
          progress?.(runStatusLine(run, secs));
          continue;
        }
        let pushed = null;
        try {
          pushed = publishPushedFromJobs((await (await gh(key, jobsUrl(runId))).json())?.jobs);
        } catch {
          pushed = null;
        }
        return { run, pushed };
      } catch (e) {
        errors += 1;
        if (e.keyProblem) lastKeyProblem = true;
        if (errors >= POLL_ERRORS)
          return {
            out: unknown(
              `GitHub stopped answering while the run was followed (${e.message}); it may still finish, and the site then updates by itself; ${CHECK_ACTIONS}`,
            ),
          };
      }
    }
    return {
      out: unknown(
        `the run had not finished after ${MAX_MS / 60_000} minutes; it may still finish, and the site then updates by itself`,
      ),
    };
  }

  async function run({ progress } = {}) {
    let key = store.get();
    if (!key) {
      key =
        (
          await ask?.(`Paste a GitHub key with Actions read and write on ${DATA_REPO}; it stays in this browser.`)
        )?.trim() || null;
      if (!key) return failed("no GitHub key was given");
      if (!store.set(key))
        progress?.("This browser will not keep the key; it is used for this press and then dropped.");
    }
    lastKeyProblem = false;
    const startedAt = now();
    const before = await stamp();
    let known;
    try {
      known = (await listRuns(key)).map((r) => r.id);
    } catch (e) {
      lastKeyProblem = !!e.keyProblem;
      return failed(e.message);
    }
    progress?.("Starting the cloud pull…");
    const s = await start(key, known, progress);
    if (s.out) return s.out;
    const f = await follow(key, known, s.runId, progress, startedAt);
    if (f.out) return f.out;
    let changed = stampChanged(before, await stamp());
    if (!changed && f.pushed !== false) {
      const until = now() + SITE_WAIT_MS;
      while (!changed && now() < until) {
        progress?.(
          `Cloud pull finished; waiting for the site to serve the new publish… ${elapsedWords((now() - startedAt) / 1000)}`,
        );
        await sleep(POLL_MS);
        changed = stampChanged(before, await stamp());
      }
    }
    const line = doneLine({
      conclusion: f.run?.conclusion ?? null,
      pushed: f.pushed,
      siteChanged: changed,
      at: atWords(now()),
    });
    if (changed) {
      progress?.(line);
      reload();
      return { state: "pulled", line };
    }
    return { state: f.run?.conclusion === "success" ? "done" : "failed", line };
  }

  /** The controls beside the line: Replace key after a refusal of the key, and Forget key while one is kept. Each returns the line's new words. */
  function actions() {
    if (!store.get()) return [];
    const forget = {
      label: "Forget key",
      run: () => {
        store.forget();
        return "The GitHub key was removed from this browser.";
      },
    };
    return lastKeyProblem
      ? [
          {
            label: "Replace key",
            run: () => {
              store.forget();
              return "Key removed; press Pull now to paste a new one.";
            },
          },
          forget,
        ]
      : [forget];
  }

  return { run, actions };
}

// ---------- the page: a Pull now button beside the published-time chip (#asof), its line and its key controls ----------
// Inline styles: the stylesheets are not this file's; the button takes the chip's muted colour and size (styles.css .asof).
const BOX_CSS = "display:flex;align-items:center;gap:.5rem;margin-left:-.875rem;min-width:0;";
const BTN_CSS =
  "font:inherit;font-size:.78125rem;color:var(--ink);background:rgba(255,255,255,.06);border:1px solid #2a323b;border-radius:999px;padding:.1875rem .6875rem;cursor:pointer;white-space:nowrap;";
const LINE_CSS =
  "color:var(--muted);font-size:.75rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:26.25rem;";
const LINK_CSS =
  "font:inherit;font-size:.75rem;color:var(--muted);background:none;border:0;padding:0;cursor:pointer;text-decoration:underline;white-space:nowrap;";

/** Puts Pull now after `anchor` once (a second call does nothing). doc: the document. */
export function mountPullNow(anchor, { doc = globalThis.document } = {}) {
  if (!anchor || doc.getElementById("pull-now-box")) return;
  const box = doc.createElement("span");
  box.id = "pull-now-box";
  box.style.cssText = BOX_CSS;
  const btn = doc.createElement("button");
  btn.type = "button";
  btn.textContent = "Pull now";
  btn.style.cssText = BTN_CSS;
  btn.title = "Refresh the data and republish this site on GitHub's servers (the cloud pull), then reload";
  const line = doc.createElement("span");
  line.style.cssText = LINE_CSS;
  line.hidden = true;
  const links = doc.createElement("span");
  links.style.cssText = "display:flex;gap:.5rem;";
  box.append(btn, line, links);
  anchor.insertAdjacentElement("afterend", box);
  const pull = createSitePull({ ask: askPanel(doc) });
  const say = (text) => {
    line.textContent = text ?? "";
    line.title = text ?? "";
    line.hidden = !text;
  };
  const drawLinks = () => {
    links.replaceChildren(
      ...pull.actions().map((a) => {
        const b = doc.createElement("button");
        b.type = "button";
        b.textContent = a.label;
        b.style.cssText = LINK_CSS;
        b.addEventListener("click", () => {
          say(a.run());
          drawLinks();
        });
        return b;
      }),
    );
  };
  btn.addEventListener("click", async () => {
    btn.disabled = true;
    btn.style.opacity = ".6";
    links.replaceChildren();
    try {
      say((await pull.run({ progress: say })).line);
    } catch (e) {
      say(`Not pulled: ${e?.message ?? e}.`);
    } finally {
      btn.disabled = false;
      btn.style.opacity = "";
      drawLinks();
    }
  });
  drawLinks();
}

/** The key prompt: a small panel under the header's right end with a password box, Save and Cancel. Resolves the key or null. */
export function askPanel(doc = globalThis.document) {
  return (text) =>
    new Promise((resolve) => {
      doc.getElementById("pull-now-ask")?.remove();
      const box = doc.createElement("div");
      box.id = "pull-now-ask";
      box.style.cssText =
        "position:fixed;top:3.5rem;right:1.75rem;z-index:50;display:flex;flex-direction:column;gap:.5rem;max-width:23.75rem;padding:.75rem .875rem;" +
        "background:var(--panel);border:1px solid #2a323b;border-radius:.5rem;box-shadow:0 6px 20px rgba(0,0,0,.45);color:var(--ink);font-size:.8125rem;";
      const p = doc.createElement("div");
      p.textContent = text;
      const input = doc.createElement("input");
      input.type = "password";
      input.autocomplete = "off";
      input.placeholder = "github_pat_…";
      input.setAttribute("aria-label", "GitHub key");
      input.style.cssText =
        "padding:.375rem .5625rem;border-radius:.375rem;border:1px solid #2a323b;background:#0f1317;color:var(--ink);font:inherit;";
      const row = doc.createElement("div");
      row.style.cssText = "display:flex;gap:.5rem;justify-content:flex-end;";
      const save = doc.createElement("button"),
        cancel = doc.createElement("button");
      save.type = cancel.type = "button";
      save.textContent = "Save";
      cancel.textContent = "Cancel";
      save.style.cssText = cancel.style.cssText = BTN_CSS;
      const end = (v) => {
        box.remove();
        resolve(v);
      };
      save.addEventListener("click", () => end(input.value.trim() || null));
      cancel.addEventListener("click", () => end(null));
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") end(input.value.trim() || null);
        if (e.key === "Escape") end(null);
      });
      row.append(cancel, save);
      box.append(p, input, row);
      doc.body.append(box);
      input.focus();
    });
}

function defaultReadStamp(fetchImpl) {
  return async () => {
    const r = await fetchImpl(`${stampUrl()}?t=${Date.now()}`, { cache: "no-store" });
    if (!r.ok) return null;
    const s = await r.json();
    return s && typeof s === "object" && !Array.isArray(s) ? s : null;
  };
}
