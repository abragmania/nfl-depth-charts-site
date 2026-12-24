// PURE (no DOM, no fetch): turns the compiled analytics week files into per-player pass-game usage (D177's
// first priority, fantasy in mind). Every figure here is computed from the play-by-play rows (D178: the
// play-by-play is canonical for targets, air yards, receptions, EPA); routes come only from the routes table
// (heatradar, D179) and snaps only from the snap-count table, each used for its own job.
//
// Input `blocks`: [{ season, week, key, cols, plays, snaps, routes }] where key is filters.weekKey(season, week)
// and plays are rows in the order `cols` names (the contract column list). `players`: { [gsis]: { name, pos,
// teams: { [key]: "ATL" } } } with teams keyed by week key (data.js merges the per-season files into this).
//
// Definitions (a player's "games" are the club-games in the window where he took an offensive snap or appears
// on a play, after the team/opponent/home-away filters):
//   target share    = his targets / his club's pass attempts in his games (pass plays only: no sacks, scrambles)
//   air-yards share = his air yards on targets / his club's air yards on pass attempts in his games
//   WOPR            = 1.5 x target share + 0.7 x air-yards share
//   aDOT            = his air yards / his targets that carry an air-yards figure (a target with none, PI or not, is
//                     left out of both sides: missing is missing, never zero); the air-yards share likewise sums only
//                     the air yards that are there, his and the club's
//   TPRR, YPRR      = targets and receiving yards in the weeks the routes table covers him / his routes there
//   route %         = routes / the club dropbacks implied by each week's own route % (routes / pct)
//   snap %          = POOLED (D150, poolSnapShare below): his offensive snaps / his club's offensive snaps summed over
//                     every window game the snap table has a row for him in, a game he dressed for without an
//                     offensive snap adding the club's snaps below and 0 above (that game is not one of his games for
//                     the other figures); one game is the source's own percentage; snapMethod says "pooled",
//                     "source" or "source-mean" (a club total not established, or a season compiled before the counts)
//   zones           = his targets by depth band (D179: B behind the line, S 1-9, I 10-19, D 20+) and direction
// PASS-INTERFERENCE TARGETS (D178 open decision 1, Adam 2026-09-24): a row with pi=1 is a defensive pass
// interference no-play the ledger kept. It counts as a target for the receiver (targets, target share's numerator,
// red-zone targets, EPA per target, TPRR) and, so a share cannot pass 100 percent, on the club's side of the same
// shares too: its club attempts (target share's and Opp %'s denominator) and club air yards count a PI row that has
// a target; it is never a completion and adds no yards. With st.pi false ("excl. PI targets") pi rows are skipped
// entirely, as if the ledger had dropped them.
// OPPORTUNITIES (D191, Adam 2026-09-24: raw opportunities matter more than yards per opportunity):
//   carry           = rushEvent below, the Rushing page's rule to the play: a designed run (he is the rusher) or, for
//                     a passer, a scramble. So a receiver's jet sweep or end-around is a carry.
//   Opp             = his targets + his carries (targets follow the PI-targets switch like Tgt does).
//   Opp/g           = Opp / his games.
//   Opp %           = (his targets + his DESIGNED runs) / (his club's pass attempts + his club's designed runs) in his
//                     games. A scramble is a called pass that is not a pass attempt, so it sits on neither side (as
//                     in the Rushing page's rush share).
//   Yds/opp         = (receiving yards + rushing yards) / Opp.  EPA/opp = (EPA summed over his targets + EPA summed
//                     over his carries) / Opp.  TD/opp = (receiving + rushing touchdowns) / Opp.
// Routes and snaps are weekly tables, so they go blank (null) under a down or quarter filter. A week the
// routes table does not list a man for (heatradar lists 8+ routes only) is left out of his route figures,
// never counted as zero.
// RE-CUT ADDITIONS (increment 3, PROJECT.md Part 4 B2; every one is a new key, no existing key changes):
//   piTgt        = his pass-interference targets (0 with "excl. PI targets").
//   catchPct     = rec / (tgt - piTgt) (a PI target is never a catch or an incompletion).
//   cpoeTgt      = mean play-by-play cpoe over his non-PI targets that carry one (catch % over expected, decision 9);
//                  cpoeN = how many carried one.
//   ydsTgt       = yds / tgt.  tgtG = tgt / g.  tdTgt = td / tgt.
//   rzTd         = TDs on his red-zone targets.  rzCar, rzCarTd = his red-zone carries (rushEvent) and their TDs.
//   rzOpp        = rz + rzCar.  rzOppTd = rzTd + rzCarTd.  rzTdRate = rzTd / rz.  rzOppTdRate = rzOppTd / rzOpp.
//   fum, fl      = rows where he is the fumbler (the offense fumbled), and those lost.  flRate = fl / fum.
//   dropPer100   = PFR receiving drops / his non-PI targets, over the weeks PFR's receiving file lists him, x 100
//                  (pfrDrops, pfrTgt carry the two sums); null when PFR lists him in none (its file may be empty).
//   dk, dkG, dkTdShare = agg_fantasy.js (DraftKings, D194), dkG over this row's g.
// PFR is a weekly table, so dropPer100 goes blank under a down or quarter filter, as routes do.
import { gamesInWindow, playPredicate, posAllowed, isSituational, splitKey } from "./filters.js?v=05c1abc9de";
import { fantasyByPlayer, dkFields } from "./agg_fantasy.js?v=05c1abc9de";

// ROUTE ESTIMATES (D241): for some receivers the routes source gives one average over several weeks (a span), and the
// compile spreads that total over the span's weeks; such a week's routes row carries `span`, the weeks it was spread
// over. A one-week span is the week's own count. A weekly count from a longer span is an estimate (it reads "~30");
// a total over a window is an estimate only when the window takes in some of a span's weeks and leaves others out,
// because over the whole span the total is exact.
// PURE. entries: his routes rows in the window [{season, week, span}] -> [{season, weeks}] of each span (two weeks or
// more) the window holds only part of; [] when every span is whole or there is none.
export function partialSpans(entries) {
  const by = new Map();
  for (const e of entries || []) {
    if (!Array.isArray(e?.span) || e.span.length < 2) continue;
    const k = `${e.season}:${e.span.join(",")}`;
    const x = by.get(k) ?? by.set(k, { season: e.season, weeks: [...e.span], seen: new Set() }).get(k);
    x.seen.add(e.week);
  }
  return [...by.values()]
    .filter((x) => x.weeks.some((w) => !x.seen.has(w)))
    .map(({ season, weeks }) => ({ season, weeks }));
}
// Whether one week's count is an estimate, and the hovers for a weekly count and for a window total.
export const routeWeekEstimated = (span) => Array.isArray(span) && span.length > 1;
export const routeWeekEstText = (span) =>
  `Estimated: the routes source gave only one average over weeks ${span.join(", ")}, so this week's count is that total spread over those weeks by his snaps and his club's dropbacks; over all those weeks together the total is exact`;
export const routeTotalEstText = (parts) =>
  `Estimated: this total takes in only part of ${parts.map((p) => `weeks ${p.weeks.join(", ")} of ${p.season}`).join(" and ")}, which the routes source gave as one average; over all those weeks the total is exact`;
// The figure with its mark: "~30" when estimated.
export const routeMark = (text, est) => (est ? `~${text}` : text);

export const colIndex = (cols) => Object.fromEntries((cols || []).map((c, i) => [c, i]));

// One play row as a carry, or null: { id, designed }. A designed run (ledger type "run", he is the rusher) or, for a
// passer, a scramble (type "scramble"). Kneels and spikes never reach the ledger. The Rushing page (agg_rush.js)
// and the Usage page's opportunities both use this, so the two agree to the play.
export function rushEvent(r, C) {
  const type = r[C.type];
  if (type === "run") return r[C.rusher] ? { id: r[C.rusher], designed: true } : null;
  if (type === "scramble") {
    const id = r[C.passer] || r[C.rusher];
    return id ? { id, designed: false } : null;
  }
  return null;
}
const num = (v) => (v === null || v === undefined || v === "" || !Number.isFinite(+v) ? null : +v);
const truthy = (v) => v === true || v === 1 || v === "1" || v === "true";
const ratio = (a, b) => (b > 0 ? a / b : null);

// D178: is this play row one of the club's pass attempts on a share's denominator? A pass that is not a
// pass-interference no-play, or a PI row with a target while the PI-targets switch counts it (st.pi not false): the
// club side follows the switch exactly as the man's targets do, so no share passes 100 percent. The one copy of the
// rule (target share, air-yards share, Opp %, the red-zone shares and the with/without splits all use it).
export function countsAsClubAttempt(r, C, st) {
  if (r[C.type] !== "pass") return false;
  return !truthy(r[C.pi]) || (!!r[C.target] && st?.pi !== false);
}
// heatradar-style tables may give route % as 0-1 or 0-100; normalise to a fraction.
export const frac = (p) => {
  const x = num(p);
  if (x === null || x <= 0) return null;
  return x > 1.5 ? x / 100 : x;
};

// ---- D150: snap share, POOLED (the ONE helper every page uses for a share over more than one game) ----------
// A week block carries three snap tables (server/analytics/join.js indexSnaps): `snaps` {gsis: {off, def}} the
// source's own percentage per side (0-100, null when he took no snap there), `snapCounts` {gsis: {off, def}} his snap
// counts (0 for a side he dressed for and played none of; null where the source left the cell blank) and `snapTeams`
// {club: {off, def}} the club's own snaps that game where its rows establish them (null where they do not). A week file
// compiled before D150's counts has neither of the last two.
// snapGame: one man's game on one side ("off" | "def") for poolSnapShare: { pct (the source's fraction; 0 for a
// dressed-but-unused game), n (his snaps or null), club (the club's established snaps or null) }, or null when the
// block holds no row for him on that side. `team` is his club that week.
export function snapGame(b, id, side, team) {
  const pct = num(b?.snaps?.[id]?.[side]);
  const n = num(b?.snapCounts?.[id]?.[side]);
  if (pct === null && n !== 0) return null;
  // A blank percentage beside a real count reaches `snaps` as 0 (server/analytics/join.js keeps that published figure)
  // while its count is null: the source has not stated that side, so it is no game, never a 0 (D150's blank-cell rule).
  if (pct === 0 && n === null && b?.snapCounts?.[id]) return null;
  return { pct: pct === null ? 0 : pct / 100, n, club: num(b?.snapTeams?.[team]?.[side]) };
}
// poolSnapShare(games) -> { share, games, snaps, clubSnaps, method } | null (no game). The depth chart's rule
// (server/lib/snapshare.js poolShare; tests/analytics_pooled_share.test.mjs holds the two equal): his snaps over his
// club's snaps summed over the games, a dressed-but-unused game adding the club's snaps below and 0 above
// (method "pooled"). One game is the source's own percentage ("source"). When any game lacks his count or an
// established club total (or his count exceeds it), the whole figure is the mean of the source's per-game
// percentages and says so ("source-mean"); a season compiled before the counts always reads "source-mean".
export function poolSnapShare(games) {
  const g = (games || []).filter(Boolean);
  if (!g.length) return null;
  if (g.length === 1) return { share: g[0].pct, games: 1, snaps: null, clubSnaps: null, method: "source" };
  let snaps = 0,
    club = 0,
    pooled = true;
  for (const x of g) {
    if (!Number.isFinite(x.n) || !(x.club > 0) || x.n > x.club) {
      pooled = false;
      break;
    }
    snaps += x.n;
    club += x.club;
  }
  if (pooled && club > 0) return { share: snaps / club, games: g.length, snaps, clubSnaps: club, method: "pooled" };
  return {
    share: g.reduce((a, x) => a + x.pct, 0) / g.length,
    games: g.length,
    snaps: null,
    clubSnaps: null,
    method: "source-mean",
  };
}
// The hover sentence for a snap share whose method is "source-mean" ("" otherwise), for every place that shows one.
export const SNAP_SOURCE_MEAN_NOTE =
  "Snap % is source-mean here: the mean of his per-game snap percentages, because a club snap total in these games is not established by the snap counts (D150)";
export const snapMethodNote = (method) => (method === "source-mean" ? SNAP_SOURCE_MEAN_NOTE : "");
// The snap share's definition for column and tile hover text.
export const SNAP_SHARE_DEF =
  "his offensive snaps / his club's offensive snaps over the games, a game he dressed for without a snap counting 0 (pooled, D150)";

// Every club-game the blocks hold: [{ key, team, gameId, opp, home }].
export function clubGames(blocks) {
  const seen = new Map();
  for (const b of blocks) {
    const C = colIndex(b.cols);
    for (const r of b.plays || []) {
      const team = r[C.posteam];
      if (!team) continue;
      const id = `${b.key}|${team}`;
      if (!seen.has(id))
        seen.set(id, { key: b.key, team, gameId: r[C.game_id], opp: r[C.defteam], home: truthy(r[C.homeOff]) });
    }
  }
  return [...seen.values()];
}

function gamePasses(st, g) {
  if (st.team && g.team !== st.team) return false;
  if (st.opp && g.opp !== st.opp) return false;
  if (st.ha === "home" && !g.home) return false;
  if (st.ha === "away" && g.home) return false;
  return true;
}

export function aggregateUsage(blocks, players, st) {
  const games = clubGames(blocks);
  const inWin = gamesInWindow(games, st);
  const gameInfo = new Map(games.map((g) => [`${g.key}|${g.team}`, g]));
  const gameOk = (gk) => inWin.has(gk) && gamePasses(st, gameInfo.get(gk));
  const situational = isSituational(st);

  const teamAtt = new Map(),
    teamAir = new Map(),
    teamRuns = new Map();
  const acc = new Map();
  // Kept apart from acc so a man seen only as a fumbler never changes which rows exist or their order.
  const fumOf = new Map(); // gsis -> { fum, fl }
  const pfrRec = new Map(); // gsis -> Map(gk -> PFR drops that week)
  const snapG = new Map(); // gsis -> Map(gk -> snapGame), dressed-but-unused games included (D150); apart from acc likewise
  const P = (id) => {
    if (!acc.has(id))
      acc.set(id, {
        tgt: 0,
        air: 0,
        adotN: 0,
        rz: 0,
        ez: 0,
        rec: 0,
        yds: 0,
        td: 0,
        epa: 0,
        epaN: 0,
        car: 0,
        des: 0,
        ryds: 0,
        repa: 0,
        rtd: 0,
        wkCar: new Map(),
        piTgt: 0,
        cpoe: 0,
        cpoeN: 0,
        rzTd: 0,
        rzCar: 0,
        rzCarTd: 0,
        wkNp: new Map(),
        games: new Set(),
        wk: new Map(),
        wkAir: new Map(),
        wkRec: new Map(),
        snaps: new Map(),
        routes: new Map(),
        zones: {},
      });
    return acc.get(id);
  };
  const add = (m, k, v) => m.set(k, (m.get(k) || 0) + v);

  for (const b of blocks) {
    const C = colIndex(b.cols);
    const pred = playPredicate(st, C);
    for (const r of b.plays || []) {
      const gk = `${b.key}|${r[C.posteam]}`;
      if (!gameOk(gk)) continue;
      const pi = truthy(r[C.pi]);
      if (pi && st.pi === false) continue;
      // Appearance on any play (before the down/quarter filter) makes it one of his games.
      for (const col of ["passer", "target", "rusher"]) if (r[C[col]]) P(r[C[col]]).games.add(gk);
      if (!pred(r)) continue;
      const fid = C.fumbler === undefined ? null : r[C.fumbler];
      if (fid) {
        const f = fumOf.get(fid) || { fum: 0, fl: 0 };
        f.fum++;
        if (truthy(r[C.fumLost])) f.fl++;
        fumOf.set(fid, f);
      }
      // Carries (D191 opportunities): the Rushing page's rule, after the same filters.
      if (r[C.type] === "run") add(teamRuns, gk, 1);
      const ev = rushEvent(r, C);
      if (ev) {
        const p = P(ev.id);
        p.car++;
        if (ev.designed) p.des++;
        p.ryds += num(r[C.yards]) ?? 0;
        const e = num(r[C.epa]);
        if (e !== null) p.repa += e;
        if (truthy(r[C.td])) p.rtd++;
        if (truthy(r[C.redzone])) {
          p.rzCar++;
          if (truthy(r[C.td])) p.rzCarTd++;
        }
        add(p.wkCar, gk, 1);
      }
      if (r[C.type] !== "pass") continue;
      const air = num(r[C.air]);
      // D178: a counted pass-interference target is a club attempt too, its air yards the club's.
      if (countsAsClubAttempt(r, C, st)) {
        add(teamAtt, gk, 1);
        add(teamAir, gk, air ?? 0);
      }
      const id = r[C.target];
      if (!id) continue;
      const p = P(id);
      p.tgt++;
      // A target with no air-yards figure adds nothing to the air yards and is left out of aDOT's denominator.
      if (air !== null) {
        p.air += air;
        add(p.wkAir, gk, air);
        p.adotN++;
      }
      const band = r[C.band],
        dir = r[C.dir];
      if (band && dir) p.zones[`${band}${dir}`] = (p.zones[`${band}${dir}`] || 0) + 1;
      if (truthy(r[C.redzone])) {
        p.rz++;
        if (truthy(r[C.td]) && !truthy(r[C.int])) p.rzTd++;
      }
      if (truthy(r[C.ezTarget])) p.ez++;
      if (pi) p.piTgt++;
      else {
        add(p.wkNp, gk, 1);
        const cp = num(r[C.cpoe]);
        if (cp !== null) {
          p.cpoe += cp;
          p.cpoeN++;
        }
      }
      if (!pi && truthy(r[C.complete])) {
        p.rec++;
        const y = num(r[C.yards]) ?? 0;
        p.yds += y;
        add(p.wkRec, gk, y);
      }
      if (truthy(r[C.td]) && !truthy(r[C.int])) p.td++;
      const e = num(r[C.epa]);
      if (e !== null) {
        p.epa += e;
        p.epaN++;
      }
      add(p.wk, gk, 1);
    }
    // Snaps (percent of the club's offensive snaps, null when he did not play offense); his club that week
    // comes from the players file.
    for (const [id, s] of Object.entries(b.snaps || {})) {
      const off = num(s?.off);
      const team = players?.[id]?.teams?.[b.key];
      if (!team) continue;
      const gk = `${b.key}|${team}`;
      if (!gameOk(gk)) continue;
      const sg = snapGame(b, id, "off", team);
      if (sg) {
        if (!snapG.has(id)) snapG.set(id, new Map());
        snapG.get(id).set(gk, sg);
      }
      if (off === null || off <= 0) continue;
      const p = P(id);
      p.games.add(gk);
      p.snaps.set(gk, off / 100);
    }
    for (const [id, rt] of Object.entries(b.routes || {})) {
      const n = num(rt?.routes);
      const team = players?.[id]?.teams?.[b.key];
      if (!team || n === null) continue;
      const gk = `${b.key}|${team}`;
      if (!gameOk(gk)) continue;
      // span: the weeks a D241 estimate was spread over (null for a measured count), for the estimate mark.
      const { season, week } = splitKey(b.key);
      P(id).routes.set(gk, { n, pct: frac(rt.routePct), span: Array.isArray(rt.span) ? rt.span : null, season, week });
    }
    // PFR receiving (re-cut decision 3): his drops that week, joined to his club's game like the routes table.
    for (const [id, x] of Object.entries(b.pfr?.rec || {})) {
      const d = num(x?.drops);
      const team = players?.[id]?.teams?.[b.key];
      if (!team || d === null) continue;
      const gk = `${b.key}|${team}`;
      if (!gameOk(gk)) continue;
      if (!pfrRec.has(id)) pfrRec.set(id, new Map());
      pfrRec.get(id).set(gk, d);
    }
  }
  const fantasy = fantasyByPlayer(blocks, players, st);

  // The club's games in the window (after the filters): the reference pool's per-game rule scales with it.
  const clubWin = new Map();
  for (const gk of inWin)
    if (gameOk(gk)) {
      const t = gk.split("|")[1];
      clubWin.set(t, (clubWin.get(t) || 0) + 1);
    }
  const weeks = [...new Set([...inWin].filter(gameOk).map((gk) => gk.split("|")[0]))].sort();
  const rows = [];
  for (const [id, p] of acc) {
    const meta = players?.[id] || {};
    const pos = String(meta.pos || "").toUpperCase();
    if (!posAllowed(st.pos, pos)) continue;
    const routesTotal = [...p.routes.values()].reduce((s, x) => s + x.n, 0);
    if (p.tgt === 0 && routesTotal === 0) continue;
    const g = [...p.games].sort();
    const att = g.reduce((s, gk) => s + (teamAtt.get(gk) || 0), 0);
    const teamAy = g.reduce((s, gk) => s + (teamAir.get(gk) || 0), 0);
    const runs = g.reduce((s, gk) => s + (teamRuns.get(gk) || 0), 0);
    const tgtShare = ratio(p.tgt, att);
    const opp = p.tgt + p.car;
    // Missing is missing: targets with not one air-yards figure among them leave his air yards, air-yards share and
    // WOPR blank, never 0 (no targets at all is a real 0).
    const airMissing = p.tgt > 0 && p.adotN === 0;
    const ayShare = airMissing ? null : ratio(p.air, teamAy);
    const wopr = tgtShare === null || ayShare === null ? null : 1.5 * tgtShare + 0.7 * ayShare;

    let routes = null,
      routePct = null,
      tprr = null,
      yprr = null,
      snapPct = null;
    if (!situational && p.routes.size) {
      routes = routesTotal;
      let tRoutes = 0,
        tTgt = 0,
        tYds = 0,
        dropbacks = 0,
        pctOk = true;
      for (const [gk, x] of p.routes) {
        tRoutes += x.n;
        tTgt += p.wk.get(gk) || 0;
        tYds += p.wkRec.get(gk) || 0;
        if (x.pct) dropbacks += x.n / x.pct;
        else if (x.n > 0) pctOk = false;
      }
      routePct = pctOk ? ratio(tRoutes, dropbacks) : null;
      tprr = ratio(tTgt, tRoutes);
      yprr = ratio(tYds, tRoutes);
    }
    const mySnaps = snapG.get(id);
    const pool = situational ? null : poolSnapShare(mySnaps ? [...mySnaps.values()] : []);
    if (pool) snapPct = pool.share;
    // Each week's snap count and club total ride along on the series (null when unknown, and under a down or quarter
    // filter), so the player page's game-log totals pool the same games; a dressed-but-unused week carries them too.
    const snapWeek = new Map();
    if (!situational && mySnaps) for (const [gk, x] of mySnaps) snapWeek.set(gk.split("|")[0], x);
    const byKey = new Map();
    for (const gk of g) byKey.set(gk.split("|")[0], gk);
    const series = weeks.map((key) => {
      const gk = byKey.get(key),
        sw = snapWeek.get(key);
      if (!gk)
        return {
          key,
          v: null,
          ay: null,
          snap: null,
          tgt: 0,
          oppN: 0,
          ...(sw ? { snapN: sw.n, snapClub: sw.club } : {}),
        };
      // A week whose targets carry no air-yards figure has no air-yards share that week (null), never 0.
      const wkAirMissing = (p.wk.get(gk) || 0) > 0 && !p.wkAir.has(gk);
      return {
        key,
        v: ratio(p.wk.get(gk) || 0, teamAtt.get(gk) || 0),
        ay: wkAirMissing ? null : ratio(p.wkAir.get(gk) || 0, teamAir.get(gk) || 0),
        snap: situational ? null : (p.snaps.get(gk) ?? null),
        tgt: p.wk.get(gk) || 0,
        oppN: (p.wk.get(gk) || 0) + (p.wkCar.get(gk) || 0), // opportunities that week (a series "opp" is an opponent elsewhere)
        ...(sw ? { snapN: sw.n, snapClub: sw.club } : {}),
      };
    });
    const lastGk = g[g.length - 1];
    rows.push({
      gsis: id,
      name: meta.name || id,
      pos,
      espnId: meta.espnId ?? null,
      team: lastGk ? lastGk.split("|")[1] : "",
      g: g.length,
      clubG: lastGk ? clubWin.get(lastGk.split("|")[1]) || 0 : 0,
      tgt: p.tgt,
      tgtShare,
      ay: airMissing ? null : p.air,
      ayShare,
      wopr,
      adot: ratio(p.air, p.adotN),
      rz: p.rz,
      ez: p.ez,
      rec: p.rec,
      yds: p.yds,
      td: p.td,
      epaTgt: p.epaN ? p.epa / p.epaN : null,
      routes,
      // The games his route figures cover (the weeks the routes table lists him), the divisor of any per-game route
      // figure: a week published before its routes, or one under 8 routes, is in none of them.
      routeG: routes === null ? null : p.routes.size,
      // D241 spans the window takes only part of ([] when the total is exact; null with no routes): the total is an
      // estimate then (partialSpans).
      routesEst: routes === null ? null : partialSpans([...p.routes.values()]),
      routePct,
      tprr,
      yprr,
      snapPct,
      snapMethod: pool?.method ?? null,
      series,
      zones: p.zones,
      ...depthFields(p.zones),
      recEpa: p.epa,
      car: p.car,
      des: p.des,
      rushYds: p.ryds,
      rushEpa: p.repa,
      rushTd: p.rtd,
      clubAtt: att,
      clubRuns: runs,
      opp,
      oppG: ratio(opp, g.length),
      oppShare: ratio(p.tgt + p.des, att + runs),
      ydsOpp: ratio(p.yds + p.ryds, opp),
      epaOpp: ratio(p.epa + p.repa, opp),
      tdOpp: ratio(p.td + p.rtd, opp),
      ...recutUsage(p, g, fumOf.get(id), pfrRec.get(id), situational),
      ...dkFields(fantasy.get(id), g.length, st),
    });
  }
  return { rows, weeks };
}

// The re-cut's additive usage keys (see the header). `g` is his sorted games list.
function recutUsage(p, g, f, pfr, situational) {
  const rzOpp = p.rz + p.rzCar,
    rzOppTd = p.rzTd + p.rzCarTd;
  const fum = f?.fum ?? 0,
    fl = f?.fl ?? 0;
  let pfrDrops = null,
    pfrTgt = null;
  if (!situational && pfr) {
    const mine = new Set(g);
    for (const [gk, d] of pfr)
      if (mine.has(gk)) {
        pfrDrops = (pfrDrops ?? 0) + d;
        pfrTgt = (pfrTgt ?? 0) + (p.wkNp.get(gk) || 0);
      }
  }
  return {
    piTgt: p.piTgt,
    catchPct: ratio(p.rec, p.tgt - p.piTgt),
    cpoeTgt: ratio(p.cpoe, p.cpoeN),
    cpoeN: p.cpoeN,
    ydsTgt: ratio(p.yds, p.tgt),
    tgtG: ratio(p.tgt, g.length),
    tdTgt: ratio(p.td, p.tgt),
    rzTd: p.rzTd,
    rzCar: p.rzCar,
    rzCarTd: p.rzCarTd,
    rzOpp,
    rzOppTd,
    rzTdRate: ratio(p.rzTd, p.rz),
    rzOppTdRate: ratio(rzOppTd, rzOpp),
    fum,
    fl,
    flRate: ratio(fl, fum),
    pfrDrops,
    pfrTgt,
    dropPer100: pfrDrops === null || !(pfrTgt > 0) ? null : (100 * pfrDrops) / pfrTgt,
  };
}

// PERSPECTIVE (Adam, 2026-09-24): every rate is shown against the league average for the same window. The
// average is the plain mean over the rows given with at least `minTgt` targets; usageReference below passes one
// position's reference pool with minTgt 0. `weekly[key]` holds the same means for each week, over the players
// who played that week. Rows come aggregated with no team or opponent filter, so a one-club view still compares
// with the whole league.
// Re-cut increment 3 appends dkG, dk, tgtG and catchPct (B2).
const AVG_KEYS = [
  "opp",
  "oppG",
  "oppShare",
  "ydsOpp",
  "epaOpp",
  "tdOpp",
  "tgtShare",
  "ayShare",
  "wopr",
  "adot",
  "epaTgt",
  "yprr",
  "tprr",
  "routePct",
  "snapPct",
  "dkG",
  "dk",
  "tgtG",
  "catchPct",
];
export function leagueAverages(rows, minTgt = 0) {
  const q = rows.filter((r) => r.tgt >= minTgt);
  const mean = (vals) => {
    const v = vals.filter((x) => x !== null && x !== undefined);
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
  };
  const overall = Object.fromEntries(AVG_KEYS.map((k) => [k, mean(q.map((r) => r[k]))]));
  const weekly = {};
  for (const r of q)
    r.series.forEach((s) => {
      weekly[s.key] ||= { v: [], ay: [], snap: [] };
      for (const k of ["v", "ay", "snap"]) weekly[s.key][k].push(s[k]);
    });
  for (const key of Object.keys(weekly)) for (const k of ["v", "ay", "snap"]) weekly[key][k] = mean(weekly[key][k]);
  return { overall, weekly, n: q.length };
}

// ---- the reference pool and position tiers (Adam, 2026-09-24) -------------------------------------------
// POOL: the league reference and the colour tiers count the players AT HIS POSITION averaging at least 2
// targets per game of his club's games in the window, with a floor of 5 targets (carries likewise for the
// rushing references). One rule that scales with the window: 5 over one or two club games, 6 over three, 34
// over seventeen. The leaderboard's Min targets box is separate (it only hides rows).
export const POOL_PER_GAME = 2,
  POOL_FLOOR = 5;
export const poolMin = (clubG) => Math.max(POOL_FLOOR, POOL_PER_GAME * (clubG || 0));
export const inPool = (count, clubG) => (count || 0) >= poolMin(clubG);
export const REF_POS = new Set(["WR", "TE", "RB", "FB"]);
// "WRs with 2+ targets/game (min 5) in the window (84)"
export const referenceText = (pos, n, unit = "targets") =>
  `${pos}s with ${POOL_PER_GAME}+ ${unit}/game (min ${POOL_FLOOR}) in the window (${n})`;

// TIERS: each coloured metric is cut at its position pool's 90th, 70th, 40th and 15th percentiles (linear
// interpolation between ranks); a value at or above a cut takes that tier: elite, strong, avg, weak, else flat
// ("low"). A pool under MIN_POOL men with a value falls back to the league-wide pool (every pass-catching position
// together) for that metric; under MIN_POOL there too, the metric is left uncoloured.
export const TIER_PCTS = [0.9, 0.7, 0.4, 0.15];
export const TIER_NAMES = ["elite", "strong", "avg", "weak", "flat"];
export const MIN_POOL = 8;
export const USAGE_TIER_KEYS = [
  "opp",
  "oppG",
  "oppShare",
  "tgtShare",
  "ayShare",
  "wopr",
  "routePct",
  "snapPct",
  "tprr",
  "yprr",
  "epaTgt",
  "dkG",
  "rzTgtShare",
];
const finite = (x) => x !== null && x !== undefined && Number.isFinite(+x);
// D224 (Adam, 2026-11-02): the two red-zone shares (rzTgtShare, i5Share) show at any sample, but a man whose share rests
// on under SHARE_CUT_MIN club plays (its bottom number: rzAttN, i5Runs) does not help set the percentile cuts; his own cell
// is still coloured from them. The league average of each is pooled (his-side counts over club-side counts, usagePooled and
// agg_rush.js rushPooled), never a mean of men's percentages. A row with no count is not judged small.
export const SHARE_CUT_MIN = 3;
export const SHARE_CUT_BASE = { rzTgtShare: "rzAttN", i5Share: "i5Runs" };
const setsCuts = (k, x) => {
  const base = SHARE_CUT_BASE[k];
  return !(base && finite(x[base]) && +x[base] < SHARE_CUT_MIN);
};
export function percentileCuts(vals) {
  const v = vals
    .filter(finite)
    .map(Number)
    .sort((a, b) => a - b);
  if (!v.length) return null;
  const at = (p) => {
    const i = (v.length - 1) * p,
      lo = Math.floor(i),
      hi = Math.ceil(i);
    return v[lo] + (v[hi] - v[lo]) * (i - lo);
  };
  return TIER_PCTS.map(at);
}
export function tierFromCuts(v, cuts) {
  if (!cuts || !finite(v)) return "";
  const i = cuts.findIndex((c) => v >= c);
  return TIER_NAMES[i < 0 ? 4 : i];
}
// { [key]: { cuts, n (men that set the cuts), posN (men at his position that set them), src: "pos" | "league" | null,
// plays: true on the SHARE_CUT_BASE keys, where n and posN count only men on SHARE_CUT_MIN+ club plays } } for one
// position, from his position's pool items and the league-wide pool items.
export function tierCuts(posItems, leagueItems, keys) {
  const out = {};
  for (const k of keys) {
    const extra = SHARE_CUT_BASE[k] ? { plays: true } : {};
    const pv = posItems
      .filter((x) => setsCuts(k, x))
      .map((x) => x[k])
      .filter(finite);
    if (pv.length >= MIN_POOL) {
      out[k] = { cuts: percentileCuts(pv), n: pv.length, posN: pv.length, src: "pos", ...extra };
      continue;
    }
    const lv = leagueItems
      .filter((x) => setsCuts(k, x))
      .map((x) => x[k])
      .filter(finite);
    out[k] =
      lv.length >= MIN_POOL
        ? { cuts: percentileCuts(lv), n: lv.length, posN: pv.length, src: "league", ...extra }
        : { cuts: null, n: lv.length, posN: pv.length, src: null, ...extra };
  }
  return out;
}
// The hover text for a coloured value: empty when his own position set the cuts, else why it did not. A share whose
// cuts count only men on SHARE_CUT_MIN+ club plays (entry.plays) says so instead of "reference pool".
export function tierNote(entry, pos) {
  if (!entry || entry.src === "pos") return "";
  const where = entry.plays ? `on ${SHARE_CUT_MIN}+ club plays` : "in the reference pool";
  if (entry.src === "league")
    return `Colour from the league-wide cuts: only ${entry.posN} ${pos}${entry.posN === 1 ? "" : "s"} ${where} (under ${MIN_POOL})`;
  return `Not coloured: under ${MIN_POOL} players ${where}`;
}

// The usage reference for every position from rows aggregated with no team, opponent or position filter (the
// whole league, the same window): `at(pos)` gives { lg (leagueAverages over his position's pool, with tgt, rz,
// ez and routes means added), n, cuts, text, pooled }. `league` is every pass-catching position's pool together.
// `pooled` (re-cut B2, the variance strip): each rate as the position pool's summed numerator over its summed
// denominator (the zone precedent), except dkTdShare, the plain pool mean. The plain means in lg are untouched.
export function usageReference(rows) {
  const pool = rows.filter((r) => REF_POS.has(r.pos) && inPool(r.tgt, r.clubG));
  const mean = (vals) => {
    const v = vals.filter(finite);
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
  };
  const cache = new Map();
  const at = (posIn) => {
    const pos = String(posIn || "").toUpperCase();
    if (!cache.has(pos)) {
      const q = pool.filter((r) => r.pos === pos);
      const lg = leagueAverages(q, 0);
      for (const k of ["tgt", "rz", "ez", "routes"]) lg.overall[k] = mean(q.map((r) => r[k]));
      cache.set(pos, {
        pos,
        lg,
        n: q.length,
        cuts: tierCuts(q, pool, USAGE_TIER_KEYS),
        text: referenceText(pos, q.length),
        pooled: usagePooled(q),
      });
    }
    return cache.get(pos);
  };
  return { at, pool, n: pool.length };
}

// Σ numerator / Σ denominator over pool rows (rows missing either are left out); null when the denominator sums to 0
// or less. `scale` multiplies the result (100 for a per-100 rate).
export function pooledRatio(rows, numer, denom, scale = 1) {
  let n = 0,
    d = 0;
  for (const r of rows) {
    const x = numer(r),
      y = denom(r);
    if (finite(x) && finite(y)) {
      n += +x;
      d += +y;
    }
  }
  return d > 0 ? (scale * n) / d : null;
}
export const plainMean = (vals) => {
  const v = vals.filter(finite).map(Number);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};
export function usagePooled(q) {
  return {
    tdTgt: pooledRatio(
      q,
      (r) => r.td,
      (r) => r.tgt,
    ),
    rzTdRate: pooledRatio(
      q,
      (r) => r.rzTd,
      (r) => r.rz,
    ),
    rzOppTdRate: pooledRatio(
      q,
      (r) => r.rzOppTd,
      (r) => r.rzOpp,
    ),
    catchPct: pooledRatio(
      q,
      (r) => r.rec,
      (r) => r.tgt - (r.piTgt || 0),
    ),
    cpoeTgt: pooledRatio(
      q,
      (r) => (finite(r.cpoeTgt) ? r.cpoeTgt * r.cpoeN : null),
      (r) => (finite(r.cpoeTgt) ? r.cpoeN : null),
    ),
    dropPer100: pooledRatio(
      q,
      (r) => r.pfrDrops,
      (r) => r.pfrTgt,
      100,
    ),
    flRate: pooledRatio(
      q,
      (r) => r.fl,
      (r) => r.fum,
    ),
    rzTgtShare: pooledRatio(
      q,
      (r) => r.rzTgtN,
      (r) => r.rzAttN,
    ),
    dkTdShare: plainMean(q.map((r) => r.dkTdShare)),
  };
}

// D224 increment D: the target-depth mix. The ledger cuts each target's air yards into a band (D179: B 0 or less behind the
// line, S 1-9, I 10-19, D 20+; server/analytics/ledger.js band()), and a man's `zones` totals are keyed band + direction
// ("SL", "DM"...; a count, or a cell with .n). The mix sums the directions per band. Shares are of the targets that have a
// depth (about 1.5% have none), so they sum to 1; a man with none has n 0 and every share null.
export function depthMix(zones) {
  const c = { B: 0, S: 0, I: 0, D: 0 };
  for (const [k, v] of Object.entries(zones || {})) {
    const n = typeof v === "number" ? v : v?.n;
    if (k[0] in c && Number.isFinite(n)) c[k[0]] += n;
  }
  const out = { behind: c.B, short: c.S, inter: c.I, deep: c.D };
  const n = out.behind + out.short + out.inter + out.deep;
  const shares =
    n > 0
      ? { behind: out.behind / n, short: out.short / n, inter: out.inter / n, deep: out.deep / n }
      : { behind: null, short: null, inter: null, deep: null };
  return { ...out, n, shares };
}
// The usage row's two depth fields: the whole mix, and the deep share the Receivers table sorts by (null with no depth).
const depthFields = (zones) => {
  const depth = depthMix(zones);
  return { depth, depthDeep: depth.n ? depth.shares.deep : null };
};

// Sort helper shared by the table: nulls always last, whichever direction.
export function sortRows(rows, key, dir = "desc") {
  const s = dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = a[key],
      y = b[key];
    if (x === null || x === undefined) return y === null || y === undefined ? 0 : 1;
    if (y === null || y === undefined) return -1;
    if (typeof x === "string") return s * x.localeCompare(y);
    return s * (x - y) || b.tgt - a.tgt;
  });
}
