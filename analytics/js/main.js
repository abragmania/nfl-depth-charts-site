// NFL Analytics (D177): a separate app from the depth charts, opened in its own tab from the depth-chart app
// bar. D193 (2026-09-25) regrouped the app bar into PLAYERS (Quarterbacks, Running backs, Receivers) and TEAMS
// (Offense, Defense, Grid); Receivers is today's Usage view and Running backs is today's Rushing view, each
// keeping its own title and body this increment (only the route, nav and default position chip move). D198
// (2026-09-26) split TEAMS into Teams (the club picker), Offense (a new league table), Defense and Grid, and
// gave every club a defense sub-page beside its offense page. D208 (2026-09-27) folded Offense and Defense back
// into one Rankings page (an Offense | Defense switch on top, views/rankings.js) and renamed the picker's tab
// Clubs, so TEAMS now reads Grid, Rankings, Clubs. The old links (#/usage, #/rushing, #/teams, #/team, #/offense,
// #/defense) keep working as aliases so nothing already bookmarked breaks.
import * as router from "./router.js?v=3f25615d40";
import "../../js/sitebar.js?v=3f25615d40"; // side effect only: paints the shared site strip into #sitebar (D209 part 1)
import { renderNav, sectionForPos } from "./nav.js?v=3f25615d40";
import { renderUsage } from "./views/usage.js?v=3f25615d40";
import { renderPlayer } from "./views/player.js?v=3f25615d40";
import { renderQb } from "./views/qb.js?v=3f25615d40";
import { renderQbPlayer } from "./views/qbplayer.js?v=3f25615d40";
import { renderRushing } from "./views/rushing.js?v=3f25615d40";
import { renderTeams, renderTeam } from "./views/team.js?v=3f25615d40";
import { renderTeamDefense } from "./views/team_def.js?v=3f25615d40";
import { renderGrid } from "./views/grid.js?v=3f25615d40";
import { renderRankings, legacyHash } from "./views/rankings.js?v=3f25615d40";
import { renderWeek } from "./views/week.js?v=3f25615d40";
import { loadSeason, loadSeasons, pendingNote } from "./data.js?v=3f25615d40";
import {
  fromQuery,
  seasonsOf,
  weekKey,
  weekLabel,
  currentSeason,
  setKnownSeasons,
  seasonsInTime,
  SEASONS_WAIT_MS,
} from "./filters.js?v=3f25615d40";

const root = document.getElementById("app");
const nav = document.getElementById("an-nav");
const asof = document.getElementById("an-asof");
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );

// The nav keeps whatever filter query is on screen, so switching section keeps the filters.
function paintNav(active, query) {
  nav.innerHTML = renderNav(active, query);
}

// D-badge fix (2026-09-25): every page used to set #an-asof itself, so a team or player page opened cold showed
// nothing, and a page that never touches it again (any page reached after viewing a past season) left the badge
// reading the earlier season's week. One source instead: after every successful render, the view wrapper below
// derives the badge from the season on screen (fromQuery(query).season, the same rule every page's own filter
// bar uses) and that season's cached manifest (data.js's loadSeason). weekLabel(key, season) already reads "W3"
// for the season passed as its own `currentSeason` argument (filters.js), so passing st.season both ways gives the
// bare week token - "WC"/"DIV"/"CONF"/"SB" for weeks 19-22, "W<n>" otherwise - with no season prefix to strip.
async function paintAsof(query, isCurrent) {
  if (!asof) return;
  const st = fromQuery(query);
  try {
    const { manifest } = await loadSeason(st.season);
    if (!isCurrent()) return;
    const weeks = manifest?.weeks || [];
    if (!weeks.length) {
      asof.hidden = true;
      return;
    }
    const last = weeks.reduce((a, b) => (a.week > b.week ? a : b));
    const label = weekLabel(weekKey(st.season, last.week), st.season);
    // Usage.js's old "· built <date>" suffix, kept for the current season only - a past season's build time means
    // nothing to a reader.
    const t = st.season === currentSeason() && last.builtAt ? new Date(last.builtAt) : null;
    const built =
      t && !isNaN(t)
        ? ` · built ${t.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`
        : "";
    // The one shared spot for a week published before its routes or PFR pressure: a few words on the badge, the
    // details (weeks, clubs) in its hover; the blank weekly cells carry the same words.
    const pend = pendingNote(manifest, (w) => weekLabel(weekKey(st.season, w), st.season));
    asof.textContent = `Through ${label}${built}${pend.text ? ` · ${pend.text}` : ""}`;
    asof.title = pend.title;
    asof.hidden = false;
  } catch {
    if (isCurrent()) asof.hidden = true;
  } // the season's files are not built yet, or could not load: no badge
}

let seq = 0;
const view = (section, fn) => async (params, query) => {
  const my = ++seq;
  paintNav(section, query);
  try {
    await fn(params, query, { root, asof, isCurrent: () => my === seq });
    if (my === seq) await paintAsof(query, () => my === seq);
  } catch (e) {
    if (my === seq) {
      root.innerHTML = `<div class="an-msg an-msg-err">Something broke: ${esc(e.message)}</div>`;
      if (asof) asof.hidden = true;
      router.forgetCurrent(); // the reader's Back button must not return to this dead page
    }
  }
};

router.on(
  "/",
  view("receivers", (p, q, ctx) => renderUsage(ctx, q)),
);
router.on(
  "/receivers",
  view("receivers", (p, q, ctx) => renderUsage(ctx, q)),
);
router.on(
  "/usage",
  view("receivers", (p, q, ctx) => renderUsage(ctx, q)),
); // alias, D193
// D182: a player page is built for his position. Quarterback -> Quarterbacks tab and the QB page; RB/FB ->
// Running backs tab; everyone else -> Receivers. The newest loaded season's players file supplies his position;
// sectionForPos (nav.js, pure) is the one rule both this lookup and nav.js's own tests use.
async function sectionForPlayer(gsis, query) {
  for (const s of seasonsOf(fromQuery(query))) {
    try {
      const p = (await loadSeason(s)).players?.[gsis];
      if (p) return sectionForPos(p.pos);
    } catch {
      /* season not built */
    }
  }
  return "receivers";
}
// 🔵 review (2026-09-25): no tab lights while his position is still being looked up, rather than lighting
// Receivers and then correcting to Quarterbacks/Running backs once the lookup resolves.
router.on(
  "/player/:gsis",
  view("", async (p, q, ctx) => {
    const section = await sectionForPlayer(p.gsis, q);
    if (ctx.isCurrent()) paintNav(section, q);
    if (section === "qb") return renderQbPlayer(ctx, p, q);
    return renderPlayer(ctx, p, q);
  }),
);
router.on(
  "/qb",
  view("qb", (p, q, ctx) => renderQb(ctx, q)),
);
router.on(
  "/rbs",
  view("rbs", (p, q, ctx) => renderRushing(ctx, q)),
);
router.on(
  "/rushing",
  view("rbs", (p, q, ctx) => renderRushing(ctx, q)),
); // alias, D193
// D198 (2026-09-26): #/teams (and a bare #/team) is the club picker, its own "teams" tab (labelled Clubs, D208);
// #/team/:abbr the club's offense page (old links hold; /offense is an alias of it); #/team/:abbr/defense the
// club's defense page; #/grid the team grid. All three of a club's addresses light the "teams" tab (the picker's
// own tab), matching router.previousPage's rule that they are one page for the Back button.
router.on(
  "/teams",
  view("teams", (p, q, ctx) => renderTeams(ctx, q)),
);
router.on(
  "/team",
  view("teams", (p, q, ctx) => renderTeams(ctx, q)),
);
router.on(
  "/team/:abbr",
  view("teams", (p, q, ctx) => renderTeam(ctx, p, q)),
);
router.on(
  "/team/:abbr/offense",
  view("teams", (p, q, ctx) => renderTeam(ctx, p, q)),
); // alias of the club's offense page
router.on(
  "/team/:abbr/defense",
  view("teams", (p, q, ctx) => renderTeamDefense(ctx, p, q)),
);
router.on(
  "/grid",
  view("grid", (p, q, ctx) => renderGrid(ctx, q)),
);
// D208 (2026-09-27): the old Offense and Defense league tables became one Rankings page with a switch on top
// (views/rankings.js); #/offense and #/defense keep working as aliases, redirected (not rendered directly, so
// the "rankings" tab lights and the address bar shows the new form) the same way main.js's own unmatched-route
// fallback below redirects a dead link - location.replace, not location.hash=, so the old address gets no entry
// of its own in browser history.
router.on(
  "/rankings",
  view("rankings", (p, q, ctx) => renderRankings(ctx, q)),
);
// D224 increment C: the This-week matchup page, one game per screen; a bare #/week opens the next game to kick off.
router.on(
  "/week",
  view("week", (p, q, ctx) => renderWeek(ctx, p, q)),
);
router.on(
  "/week/:away/:home",
  view("week", (p, q, ctx) => renderWeek(ctx, p, q)),
);
router.on("/offense", (p, q) => location.replace(legacyHash("off", q)));
router.on("/defense", (p, q) => location.replace(legacyHash("def", q)));
// "/" is its own route above; any hash that matches nothing (a stale link, a typo) goes to Receivers too, the
// app's new default section, rather than showing a dead end (D193 plan, Routes). location.replace (🔵 review,
// 2026-09-25), not location.hash =, so the bad address does not get its own entry in browser history - Back
// from Receivers should leave the app, not bounce to the dead link that sent the reader here.
// D39: the seasons list is recorded before the first page draws, so a link with no season opens the newest season
// the data holds (filters.js currentSeason). The page never waits blank: "Loading…" shows meanwhile, and after
// SEASONS_WAIT_MS the router starts on the date rule; a list that arrives later is not recorded (filters.js seasonsInTime).
root.innerHTML = `<div class="an-msg">Loading…</div>`;
seasonsInTime(loadSeasons(), SEASONS_WAIT_MS).then((list) => {
  if (list) setKnownSeasons(list);
  router.start(() => {
    location.replace("#/receivers");
  });
});
