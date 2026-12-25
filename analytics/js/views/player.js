// The running-back and receiver player page, #/player/:gsis (D182: a view built for HIS position; D193 re-cut,
// increment 7a). RB and FB read as a back, WR and TE as a receiver; both draw the kit's five layers
// (views/kit.js): (1) a HEADLINE row, each tile with its league figure, his rank in his position's reference pool
// and its tier colour; (2) the FANTASY band - DraftKings points per week with two share lines, a vertical game log
// (one row per game, season totals, a grand total when the window spans two seasons) and the Opportunity tiles;
// (3) a RUSHING (gold) and a RECEIVING (purple) block side by side, the existing week-by-week strips, target zones
// and plays table inside them; (4) a VARIANCE strip, his rate beside the league's; (5) the Madden blocking foot.
// QBs and anyone else get a "coming next" stub. The filter bar keeps season, Include previous, window and the
// PI-targets switch; team, opponent and the position chips do not apply to one man and are hidden. Every figure
// comes from agg_player.js (pure: playerView and its `recut` layers); this file only picks, formats, draws and
// wires clicks.
// Interactivity (D177): a weekly bar (the fantasy chart's too) sets the window to that week and back; a zone cell
// lists the plays behind it; the header has a Back button (router.js backLink: the page he came from, else his
// position's section, D188) and links to his depth-chart card (new tab) and his team page.
import {
  fromQuery,
  toQuery,
  seasonsOf,
  weekLabel,
  splitKey,
  gamesInWindow,
  rankHref,
  defaultState,
} from "../filters.js?v=2727f8689d";
import { backLink } from "../router.js?v=2727f8689d";
import {
  loadFor,
  loadTeams,
  displayName,
  loadStatusFeed,
  loadTeamView,
  findCardByGsis,
  loadPlayerStats,
  loadPlayerHistory,
  loadPlayerGameLog,
  clubCards,
  loadMadden,
  pendingWords,
} from "../data.js?v=2727f8689d";
import { playerView, maddenBlocking, maddenSeasonLabel, pageState, lastTeam, trendFigures } from "../agg_player.js?v=2727f8689d";
import { weekState, seasonBlocks, weekAllowedCells, clubTargetCounts, weekStrip, VS_USUAL_TEXT } from "../agg_week.js?v=2727f8689d";
import { teammateSplits } from "../agg_absence.js?v=2727f8689d";
import {
  aggregateUsage,
  usageReference,
  clubGames,
  colIndex,
  REF_POS,
  poolSnapShare,
  snapMethodNote,
  SNAP_SHARE_DEF,
  countsAsClubAttempt,
  partialSpans,
  routeWeekEstimated,
  routeWeekEstText,
  routeTotalEstText,
  routeMark,
} from "../agg.js?v=2727f8689d";
import { renderFilterBar } from "../filterbar.js?v=2727f8689d";
import { tierOf } from "../table.js?v=2727f8689d";
import { tierNote } from "../agg.js?v=2727f8689d";
import { rushTier, RUSH_MIN_CAR } from "../agg_rush.js?v=2727f8689d";
import { weeklyStrips } from "../charts/bars.js?v=2727f8689d";
import { zoneField, zoneLegend, ZONE_MODES, zoneName } from "../charts/zonefield.js?v=2727f8689d";
import { ratingBars, routeList } from "../charts/hbars.js?v=2727f8689d";
import {
  headlineRow,
  fantasyBand,
  phaseBlock,
  varianceStrip,
  maddenFoot,
  playerHead,
  currentStatus,
  latestWeekIn,
  trendStrip,
  thisWeekStrip,
} from "./kit.js?v=2727f8689d";
// D209 part (2): the depth-chart card block that opens every player page, drawn by the SAME code the
// depth-chart panel uses (public/js/panel.js) — never a copy. See cardBlockHtml/loadCard below.
import { cardBodyHtml, mountCardData } from "../../../js/panel.js?v=2727f8689d";
import { remPx } from "../../../js/rempx.js?v=2727f8689d";

const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
const NA = `<span class="an-na">–</span>`;
const isNum = (v) => v !== null && v !== undefined && Number.isFinite(v);
const signed = (v, d) => (isNum(v) ? (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(d) : NA);
const BAND = (pos) => (pos === "RB" || pos === "FB" ? "BACKFIELD" : pos);
// Plain-text formatters for the kit (it escapes everything it is given, so no HTML here): a missing figure is "–".
const DASH = "–";
const tInt = (v) => (isNum(v) ? String(Math.round(v)) : DASH);
const tFix = (v, d) => (isNum(v) ? v.toFixed(d) : DASH);
const tPct = (v, d = 1) => (isNum(v) ? (v * 100).toFixed(d) + "%" : DASH);
const tSigned = (v, d) => (isNum(v) ? (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(d) : DASH);
const ratio = (a, b) => (b > 0 ? a / b : null);
const isBackPos = (pos) => pos === "RB" || pos === "FB";
// D224 E: the With-and-without teammate in the link (ww=<gsis>), read beside the filter query and written back after it.
export const wwOf = (query) => {
  const v = new URLSearchParams(String(query || "").replace(/^\?/, "")).get("ww");
  return v && /^[A-Za-z0-9_.-]{1,20}$/.test(v) ? v : null;
};
// PURE: the pick after a draw whose link carries `linkWw`. held = { ww, wwQ }: the reader's pick and what the link said
// at the last adoption. A link whose ww changed (a new address) wins; the same link again (the game-log fold redraws
// from the address of the first draw) keeps the reader's pick. A teammate click changes ww only, never wwQ.
export function wwFromLink(held, linkWw) {
  return linkWw !== held.wwQ ? { ww: linkWw, wwQ: linkWw } : { ww: held.ww, wwQ: held.wwQ };
}
export function playerHash(gsis, st, ww = null) {
  const q = toQuery({ ...st, open: "" });
  const all = [q, ww ? `ww=${encodeURIComponent(ww)}` : ""].filter(Boolean).join("&");
  return `#/player/${encodeURIComponent(gsis)}${all ? "?" + all : ""}`;
}

// D209 part (2): his depth-chart card — the same TeamView-derived PlayerCard the depth-chart app's own
// panel.js draws (cardBodyHtml/mountCardData below), for his current club. `teams` is the Map renderPlayer
// already loaded for the header's team pill; a club the fetch cannot resolve, or a man no longer on that
// club's compiled chart, reads a one-line note instead of a broken block — never nothing (the ruling's own
// words). loadTeamView caches per club per page load, so opening several players on the same team costs one
// fetch.
// `currentTeam` (D209 🔵 fix round) is his CURRENT club — see currentTeamOf below — and always wins when
// known; `v.team` (the page's filter-window club, which for a traded man viewed on an older date range can
// be the club he USED to play for) is only the fallback for the rare man neither source names.
export async function loadCard(v, teams, currentTeam = null) {
  const team = currentTeam || v.team;
  if (!team) return { card: null, teamMeta: null, teamView: null, note: "No current club on file for him." };
  const teamMeta = teams.get(team) || null;
  let teamView;
  try {
    teamView = await loadTeamView(team);
  } catch {
    return { card: null, teamMeta, teamView: null, note: "Could not load his depth-chart card." };
  }
  const card = findCardByGsis(teamView, v.gsis);
  if (!card) return { card: null, teamMeta, teamView, note: "He is not on his club's current depth chart." };
  return { card, teamMeta, teamView, note: null };
}

// D209 🔵 fix round (item 2): his CURRENT club, for loadCard's lookup — never the page's filter-window club,
// which a traded man viewed on an older date range would still show as his old team, wrongly reading "not on
// his club's current depth chart" once he is looked up there. The injury-status feed (current season only,
// refreshed more often than the weekly roster snapshots) wins when it names him; agg_player.js's lastTeam
// (his latest roster week on file) is the fallback; null when neither source knows him, so loadCard falls
// back to its own v.team. PURE.
export function currentTeamOf(gsis, meta, feed) {
  return feed?.players?.[gsis]?.team || lastTeam(meta) || null;
}

// "WR2 · starter" for a starting slot; a backup slot already reads "RB backup" from clubCards()'s own
// " backup" suffix (D199), so it prints as-is rather than doubling up. clubCards() derives this from the
// SAME TeamView loadCard just fetched, so the label on this page and the depth chart can never disagree.
export function chartSlotLine(slot) {
  if (!slot) return null;
  return / backup$/.test(slot) ? slot : `${slot} · starter`;
}

// The card block: his depth-chart card's own markup (panel.js's cardBodyHtml, unchanged, D209's byte-for-
// byte rule) plus one added line above it, his chart slot linking to the depth chart (the same route the
// header's own "Depth chart" link uses). A missing card renders the one-line note instead.
// D209 🔵 fix round (item 3): the link's player segment is info.card.playerKey, not v.gsis — the depth
// chart's own card finder (public/js/main.js's findCard) matches on playerKey, which for a card keyed by
// name rather than gsis (no gsisId on file) is not the same string, and opening with the wrong one lands on
// the team page with no panel. The link's team segment is the club the card actually came from (info.teamMeta
// / info.teamView, which loadCard resolves from his CURRENT club per item 2) rather than v.team, so the two
// halves of the link always name the same club.
// The one depth-chart address for a player page (the card block's slot line and the header's "Depth chart" link): his
// card's own playerKey on the club the card came from; with no card, that club's chart (or v.team's) with no panel;
// null when no club is known at all.
export function depthChartHref(info, v) {
  const abbr = info?.teamMeta?.abbr || info?.teamView?.abbr || v?.team || "";
  if (!abbr) return null;
  const base = `../#/team/${encodeURIComponent(abbr)}`;
  return info?.card?.playerKey ? `${base}/player/${encodeURIComponent(info.card.playerKey)}` : base;
}
export function cardBlockHtml(info, v) {
  if (!info.card)
    return `<div class="an-note an-pl-cardnote">${esc(info.note || "No depth-chart card on file for him.")}</div>`;
  const slot = clubCards(info.teamView)[v.gsis]?.slot ?? null;
  const line = chartSlotLine(slot);
  const depth = depthChartHref(info, v);
  return `<div class="panel-inner an-pl-card" style="--team-primary:${esc(info.teamMeta?.colourPrimary || "#333")};--team-secondary:${esc(info.teamMeta?.colourSecondary || "#777")}">
    ${line ? `<a class="an-pl-cardslot" href="${esc(depth)}">${esc(line)}</a>` : ""}
    ${cardBodyHtml(info.card, info.teamView?.season, info.teamMeta, info.teamView)}
  </div>`;
}

// Mounts the card's async pieces (history, season stats, game log tab, games chip, draft round) once the
// block above is actually in the DOM. The analytics app's own data.js loaders replace panel.js's default
// fetches — not for path reasons any more (api.js's own getPlayer/getHistory/getGameLog now anchor every
// static path to the site root from api.js's own module address, so they already reach the right file from
// any page depth) but so each fetch is cached per player/club key (data.js's own loadPlayerStats /
// loadPlayerHistory / loadPlayerGameLog), which api.js's bare getPlayer/getHistory do not do on their own —
// see data.js's own header comment on those three. statsLink is off: this page IS the depth-chart card's
// "Stats ↗" destination, so patching that link in here would point it at itself.
// D209 🔵 fix round (item 1): the caller (renderPlayer/renderQbPlayer) calls this ONCE per player — a redraw
// of the SAME player (filter change, week click, PI toggle, game-log fold) reuses the already-mounted card
// element untouched instead of calling this again, so it never re-fetches or loses an open Game log tab. See
// reusesCard below.
export function mountCard(root, info) {
  if (!info.card) return;
  const box = root.querySelector(".an-pl-card");
  if (!box) return;
  mountCardData(box, info.card, info.teamView, info.teamMeta, {
    statsLink: false,
    fetchPlayerFn: loadPlayerStats,
    getHistoryFn: loadPlayerHistory,
    getGameLogFn: loadPlayerGameLog,
  });
}

// PURE (D209 🔵 fix round, item 1): whether a draw should reuse the depth-chart card element it is already
// holding (`held`: { gsis, el }, the player id and DOM node a previous draw stashed) instead of building a
// fresh one from cardHtml. True only when `held` names THIS draw's player — a different player (a navigation,
// including a trade that moves him to a new club) or the very first draw for a player always gets a fresh
// element, which the caller then actually mounts (fetches history/stats/game log); a redraw of the same
// player reuses the held element as-is, so mounting never runs twice for one visit to his page.
// D224 increment B: the This-week strip under the card (agg_week.js builds it, kit.js thisWeekStrip draws it), on
// the current season only, season to date whatever the page's window. kind: "receiver" | "back" | "qb"; trendOf:
// (blocks, state) -> that kind's trend (the page passes it so a QB's comes from agg_qb.js). Every figure is fed the
// current season's blocks alone (seasonBlocks), so Include previous never leaks last season in. The club is the one
// his card came from, and only when the card was found there: a released or unlisted man gets no strip rather than
// his old club's. Never throws: a strip that cannot be built prints nothing rather than breaking the page.
export function weekStripHtml({ data, st, gsis, pos, kind, cardInfo, feed, teamsPayload, trendOf }) {
  try {
    if (!cardInfo?.card) return "";
    const club = cardInfo.teamMeta?.abbr || cardInfo.teamView?.abbr || null;
    if (!club || !teamsPayload || +teamsPayload.season !== +st.season) return "";
    const ws = weekState(st);
    const blocks = seasonBlocks(data.blocks, st.season);
    const strip = weekStrip({
      kind,
      pos,
      gsis,
      season: st.season,
      teamsPayload,
      club,
      trend: trendOf ? trendOf(blocks, ws) : null,
      cells: weekAllowedCells(blocks, data.players, ws),
      view: cardInfo.teamView || null,
      feed,
      targets: clubTargetCounts(blocks, ws, club),
    });
    return thisWeekStrip(strip, { vsText: VS_USUAL_TEXT, weekFmt: (k) => weekLabel(k, st.season) });
  } catch (e) {
    console.warn("This-week strip:", e);
    return "";
  }
}

export function reusesCard(held, gsis) {
  return !!(held && held.el && held.gsis === gsis);
}

export function windowName(st, weeks) {
  if (st.window === "last3") return "Last 3";
  if (st.window === "range" && weeks.length)
    return weeks.length === 1
      ? weekLabel(weeks[0], st.season)
      : `${weekLabel(weeks[0], st.season)}–${weekLabel(weeks[weeks.length - 1], st.season)}`;
  return st.with2025 ? `${String(st.season - 1).slice(-2)}+${String(st.season).slice(-2)}` : "Season";
}

// The "picked season[ + previous season]" prefix that opens every sub-header (D184: derived from st.season, not
// hard-coded to any real year, so a historical pick like 2023 reads "2023 + 2022").
export function seasonLabel(st) {
  return `${st.season}${st.with2025 ? " + " + (st.season - 1) : ""}`;
}

// D188 cold open (no page to go back to): his position's section. D193 renamed Usage to Receivers and Rushing to
// Running backs; the old #/usage and #/rushing routes still work, only the wording and target moved.
export function backFallback(pos) {
  const p = String(pos || "").toUpperCase();
  if (isBackPos(p)) return { href: "#/rbs", name: "Running backs" };
  if (p === "QB") return { href: "#/qb", name: "Quarterbacks" };
  return { href: "#/receivers", name: "Receivers" };
}

// Page-local view state that does not belong in the link: the zone measure and the open zone.
// pastOpen: the game log's previous-season weeks unfolded (👁 fix round; folded to its totals row by default).
// layout: the measured fits (fantasy chart width, log beside or under it, the strips' widths), keyed by the page's
// link and width so a redraw (a zone click, the log toggle) lands right first time.
// cardEl/cardGsis: the mounted depth-chart card element the page is currently holding, and which player it
// belongs to (D209 🔵 fix round, item 1) — a redraw of the SAME player reuses it untouched instead of
// rebuilding and remounting it.
// ww/wwQ/wwSplit (D224 E): the teammate picked in the With-and-without section, the ww the link last carried (a redraw
// from a stale query keeps the reader's own pick) and the memoised splits.
const ui = {
  gsis: null,
  zoneMode: "tgt",
  zone: null,
  pastOpen: false,
  layout: null,
  club: null,
  cardEl: null,
  cardGsis: null,
  ww: null,
  wwQ: null,
  wwSplit: null,
};

// D182 (Adam, 2026-09-24): the RB week-by-week block drops the air-yards-share strip (his carries and rush share
// show in the rushing block); WR and TE keep all three weekly strips. They now sit in the receiving block's body.
export const RB_WEEKLY_KEYS = ["v", "snap"];
export const CATCHER_WEEKLY_KEYS = ["v", "ay", "snap"];
export const weeklyKeysFor = (pos) => (pos === "RB" ? RB_WEEKLY_KEYS : CATCHER_WEEKLY_KEYS);
// D191: a back's rushing block keeps its Carries, Opportunities and Rush share strips (now in the block's body).
export const RB_RUSH_STRIP_KEYS = ["car", "oppN", "rushShare"];

// ---- the re-cut's tile and column orders (D193, PROJECT.md Part 4 A; exported so tests pin them) ----------------
// D193: no fantasy tile in the headline (DK lives in the fantasy band's header). D182 still holds: a back's tiles
// carry no AY %, WOPR or aDOT.
export const RB_HEADLINE_ORDER = ["scrimYds", "totTd", "ydsOpp", "epaOpp", "ypc"];
export const REC_HEADLINE_ORDER = ["rec", "yds", "td", "yprr", "epaTgt"];
export const RB_OPP_ORDER = ["oppG", "oppShare", "car", "tgt", "rzOpp", "i5Share", "snapPct"];
export const REC_OPP_ORDER = ["tgtG", "tgtShare", "ayShare", "wopr", "rz", "routePct"];
// The game log (one row per game, D193 fourth draft). The back's opponent column reads "vs" so it never shares a
// header with Opp (opportunities, D191's name for targets + carries on every table).
export const RB_LOG_COLUMNS = [
  ["wk", "Wk"],
  ["vs", "vs"],
  ["snap", "Snap %"],
  ["oppN", "Opp"],
  ["car", "Car"],
  ["rushYds", "Rush yds"],
  ["rushTd", "Rush TD"],
  ["tgt", "Tgt"],
  ["rec", "Rec"],
  ["recYds", "Rec yds"],
  ["recTd", "Rec TD"],
  ["tgtPct", "Tgt %"],
  ["dk", "DK"],
];
export const REC_LOG_COLUMNS = [
  ["wk", "Wk"],
  ["vs", "Opp"],
  ["snap", "Snap %"],
  ["routes", "Routes"],
  ["tgt", "Tgt"],
  ["tgtPct", "Tgt %"],
  ["ayPct", "AY %"],
  ["rec", "Rec"],
  ["recYds", "Yds"],
  ["recTd", "TD"],
  ["yprr", "YPRR"],
  ["dk", "DK"],
];
export const logColumnsFor = (kind) => (kind === "back" ? RB_LOG_COLUMNS : REC_LOG_COLUMNS);
// Heat tint per column (D193 fourth draft: the opportunity, share and DK cells), against his position pool's per-game
// or share cuts (recut.cuts). None of these is lower-is-better.
const LOG_HEAT = {
  back: { snap: "snapPct", oppN: "oppG", car: "carG", tgtPct: "tgtShare", dk: "dkG" },
  receiver: { snap: "snapPct", tgtPct: "tgtShare", ayPct: "ayShare", dk: "dkG" },
};
// The two share lines on the chart, and which log column matches each line's colour.
export const SHARE_LINES = { back: ["Opp share", "Target share"], receiver: ["Target share", "Air-yards share"] };
const LOG_KIND = { back: { tgtPct: "share2", dk: "dk" }, receiver: { tgtPct: "share1", ayPct: "share2", dk: "dk" } };
// Phase blocks: front tiles, then the side column.
// YPC is in the headline, so the rushing front does not repeat it.
export const RB_RUSH_FRONT = ["yds", "td", "epaCar", "ryoeAtt"];
export const RB_RUSH_SIDE = ["succPct", "explPct", "long", "eff", "rz"];
export const RB_REC_FRONT = ["rec", "yds", "yprr", "epaTgt"];
export const RB_REC_SIDE = [
  "catchPct",
  "yacRec",
  "yacOE",
  "tprr",
  "routes",
  "ez",
  "td",
  "succPct",
  "rz",
  "sep",
  "cushion",
];
export const REC_REC_FRONT = ["catchPct", "ydsTgt", "yacRec", "succPct"];
export const REC_REC_SIDE = ["sep", "cushion", "routes", "ay", "opp", "oppG", "oppShare", "ydsOpp", "epaOpp"];
export const REC_RUSH_FRONT = ["car", "yds", "td"];
export const REC_RUSH_SIDE = ["ypc", "epaCar"];
export const RB_VARIANCE_ORDER = ["rzOppTdRate", "in10TdRate", "yds20Share", "ybcCar", "flRate", "dkTdShare"];
export const REC_VARIANCE_ORDER = ["tdTgt", "rzTdRate", "cpoeTgt", "yacOE", "dropPer100", "flRate", "dkTdShare"];

// ---- pure helpers (no DOM; tested) ------------------------------------------------------------------------------
export const ordinal = (n) => {
  const m100 = n % 100,
    m10 = n % 10;
  return n + (m100 >= 11 && m100 <= 13 ? "th" : m10 === 1 ? "st" : m10 === 2 ? "nd" : m10 === 3 ? "rd" : "th");
};
// His competition rank (1, 2, 2, 4) on `key` inside his position's reference pool (recut.pool), higher first,
// compared at the displayed precision (`digits`) so men who print the same figure share a rank. `n` counts only the
// pool rows with a real figure for that key. rank is null with a reason: "outside" (he is not in the pool, under
// its 2-a-game floor) or "nofig" (in the pool, no figure for this key).
export function rankIn(pool, key, gsis, digits = 2) {
  const round = (x) => Math.round(x * 10 ** digits) / 10 ** digits;
  const have = (pool || []).filter((r) => isNum(r[key]));
  const me = (pool || []).find((r) => r.gsis === gsis);
  if (!me) return { rank: null, n: have.length, reason: "outside" };
  if (!isNum(me[key])) return { rank: null, n: have.length, reason: "nofig" };
  const v = round(me[key]);
  return { rank: 1 + have.filter((r) => round(r[key]) > v).length, n: have.length, reason: null };
}
// "4th" and "68 RBs", or "50 WRs with a figure" when some of the pool have none for that key.
export function rankText(rk, pos, poolN) {
  if (!rk?.rank) return { rank: null, rankOf: null };
  return { rank: ordinal(rk.rank), rankOf: `${rk.n} ${pos}s${rk.n < poolN ? " with a figure" : ""}` };
}
const UNRANKED = {
  outside: "unranked: he is outside the pool (under its 2-a-game floor)",
  nofig: "unranked: he is in the pool but has no figure for this",
};

// The game log's and chart's rows, from the row's own series weeks inside the window (never from fantasy.games:
// a week whose only play was a lost fumble costs him the point but is not one of his games, 🔵 on increment 3).
// A club bye reads BYE, a club game he did not play reads DNP. DK per game from fantasy.games matched on the week
// (0 when he played and scored nothing). Two seasons in the window: a season header, the season's rows and a
// season total each, then a grand total; one season: the rows and one total. Season DK totals sum every scoring
// game of that season and the grand total is the window's dk, so the log's totals always match the header's.
export function gameLogRows(v, st, kind = v?.recut?.kind) {
  const R = v.recut || {};
  const cols = logColumnsFor(kind);
  const heatKeys = LOG_HEAT[kind] || {};
  const games = new Map((R.fantasy?.games || []).map((g) => [String(g.gk).split("|")[0], g]));
  // His own window: a week his club played outside it (Last 3 across clubs with different byes) is left out; a bye
  // week inside the league's window stays.
  const weeks = (v.series || []).filter((s) => s.inWin && s.inMyWin !== false);
  const seasons = [...new Set(weeks.map((s) => splitKey(s.key).season))];
  const multi = seasons.length > 1;
  const out = [];
  const weekRow = (s) => {
    const season = splitKey(s.key).season;
    const wk = weekLabel(s.key, st.season);
    const played = !s.dnp && (s.v !== null || s.snap !== null || (s.car !== null && s.car !== undefined));
    const note = s.dnp ? "dnp" : played ? null : "bye";
    const g = games.get(s.key);
    const line = g?.line || {};
    const pts = played ? (g?.pts ?? 0) : null;
    const oppShare = played ? ratio((s.tgt || 0) + (s.car || 0), (s.att || 0) + (s.runs || 0)) : null;
    const f = {
      wk,
      vs: s.opp ? (s.home === false ? "@" : "") + s.opp : "",
      snap: s.snap,
      snapN: s.snapN ?? null,
      snapClub: s.snapClub ?? null,
      oppN: s.oppN,
      car: s.car,
      rushYds: line.rushYds ?? 0,
      rushTd: line.rushTd ?? 0,
      tgt: s.tgt ?? 0,
      rec: line.rec ?? 0,
      recYds: line.recYds ?? 0,
      recTd: line.recTd ?? 0,
      tgtPct: s.v,
      ayPct: s.ay,
      routes: s.routes,
      yprr: isNum(s.routes) && s.routes > 0 ? (line.recYds ?? 0) / s.routes : null,
      dk: pts,
      routesSpan: s.routesSpan ?? null,
    };
    const heat = {};
    for (const c of Object.keys(heatKeys)) if (isNum(f[c])) heat[c] = f[c];
    // D241: a count spread from the routes source's average over several weeks reads "~30" and says so; a week
    // published before its routes leaves the cells blank and says that instead.
    const est = isNum(s.routes) && routeWeekEstimated(s.routesSpan);
    const routeTitle = est
      ? routeWeekEstText(s.routesSpan)
      : played && !isNum(s.routes) && s.pending?.routes
        ? `${wk}: ${pendingWords(s.pending)}`
        : "";
    return {
      type: "week",
      key: s.key,
      wk,
      opp: f.vs,
      season,
      pts,
      note,
      shares: kind === "back" ? [oppShare, s.v] : [s.v, s.ay],
      cells: cols.map(([k]) => (k === "routes" ? routeMark(fmtLog(k, f[k]), est) : fmtLog(k, f[k]))),
      ...(routeTitle ? { titles: cols.map(([k]) => (k === "routes" || k === "yprr" ? routeTitle : "")) } : {}),
      heat,
      _f: f,
      _played: played,
    };
  };
  // Totals: counts summed; Snap % pooled (D150, agg.js poolSnapShare, the app's snap rule): his snaps over his club's
  // in the games he played plus any week he dressed for without an offensive snap (a DNP row whose snap count is 0),
  // the mean of the per-game percentages when a club total is not established; Tgt % total over total (D181); AY % his
  // air yards (the week's share x the club's air) over the club's air, likewise; YPRR = yards in charted weeks / routes.
  const totalRow = (label, list, dk) => {
    const P = list.filter((r) => r._played);
    const sum = (k) => P.reduce((s, r) => s + (isNum(r._f[k]) ? r._f[k] : 0), 0);
    const snapPool = poolSnapShare(
      list.map((r) =>
        r._played && isNum(r._f.snap)
          ? { pct: r._f.snap, n: r._f.snapN, club: r._f.snapClub }
          : r._f.snapN === 0
            ? { pct: 0, n: 0, club: r._f.snapClub }
            : null,
      ),
    );
    const wOf = (r) => weeks.find((w) => w.key === r.key) || {};
    const att = P.reduce((s, r) => s + (wOf(r).att || 0), 0);
    const clubAy = P.reduce((s, r) => s + (wOf(r).clubAy || 0), 0);
    const myAy = P.reduce((s, r) => s + (isNum(wOf(r).ay) ? wOf(r).ay * (wOf(r).clubAy || 0) : 0), 0);
    const charted = P.filter((r) => isNum(r._f.routes));
    const routes = charted.reduce((s, r) => s + r._f.routes, 0);
    const f = {
      wk: label,
      vs: `${P.length} g`,
      snap: snapPool ? snapPool.share : null,
      oppN: sum("oppN"),
      car: sum("car"),
      rushYds: sum("rushYds"),
      rushTd: sum("rushTd"),
      tgt: sum("tgt"),
      rec: sum("rec"),
      recYds: sum("recYds"),
      recTd: sum("recTd"),
      tgtPct: ratio(sum("tgt"), att),
      ayPct: ratio(myAy, clubAy),
      routes: charted.length ? routes : null,
      yprr: routes > 0 ? charted.reduce((s, r) => s + (r._f.recYds || 0), 0) / routes : null,
      dk,
    };
    // D150: the Snap % cell says when it is the source's mean rather than pooled.
    const snapNote = isNum(f.snap) ? snapMethodNote(snapPool?.method) : "";
    // D241: the Routes total is an estimate only when these weeks hold part of an averaged span, never the whole of one.
    const parts = partialSpans(
      charted.map((r) => ({ season: r.season, week: splitKey(r.key).week, span: r._f.routesSpan })),
    );
    const estNote = isNum(f.routes) && parts.length ? routeTotalEstText(parts) : "";
    return {
      type: "total",
      cells: cols.map(([k]) => (k === "routes" ? routeMark(fmtLog(k, f[k]), !!estNote) : fmtLog(k, f[k]))),
      ...(snapNote || estNote
        ? { titles: cols.map(([k]) => (k === "snap" ? snapNote : k === "routes" ? estNote : "")) }
        : {}),
    };
  };
  const dkSeason = (season) =>
    (R.fantasy?.games || [])
      .filter((g) => splitKey(String(g.gk).split("|")[0]).season === season)
      .reduce((s, g) => s + (g.pts || 0), 0);
  const all = [];
  for (const season of seasons) {
    const list = weeks.filter((s) => splitKey(s.key).season === season).map(weekRow);
    if (multi) out.push({ type: "season", label: String(season) });
    out.push(...list);
    all.push(...list);
    if (multi) out.push(totalRow(`${season}`, list, dkSeason(season)));
  }
  if (all.length) out.push(totalRow("Total", all, R.fantasy?.dk ?? all.reduce((s, r) => s + (r.pts || 0), 0)));
  // The private working fields stay off what the kit sees.
  return out.map((r) => {
    if (r.type !== "week") return r;
    const { _f, _played, ...rest } = r;
    return rest;
  });
}
function fmtLog(k, x) {
  if (k === "wk" || k === "vs") return x ?? "";
  if (k === "snap" || k === "tgtPct" || k === "ayPct") return isNum(x) ? Math.round(x * 100) + "%" : DASH;
  if (k === "yprr") return tFix(x, 2);
  if (k === "dk") return tFix(x, 1);
  return tInt(x);
}
export function logColumns(kind, cuts) {
  const heat = LOG_HEAT[kind] || {},
    kinds = LOG_KIND[kind] || {};
  return logColumnsFor(kind).map(([key, label], i) => ({
    key,
    label,
    align: i < 2 ? "left" : "right",
    kind: kinds[key],
    cuts: heat[key] ? cuts?.[heat[key]]?.cuts || null : null,
  }));
}

// ---- Club targets (D196, Adam): his club's main pass catchers in the window, side by side -----------------------
// PURE. The club's WR/TE/RB/FB rows from aggregateUsage with the club filter (the page's own window, the same shares
// the tables show: target share and air-yards share over each man's games, route % from the charted weeks), the top
// `n` by targets (ties by name), and HIM added at the foot when he is outside them. Red-zone target share: his
// red-zone targets over his club's red-zone pass attempts plus its red-zone pass-interference targets in the games he
// played for the club: a PI target is his (agg.js) and counts on the club's side too, so the share never passes 100%
// (agg_player.js rzI5Shares' rule); with "excl. PI targets" it is out of both sides. League ticks: each row's own
// position reference pool (usageReference over the whole league's rows in the same window). null without a club.
const truthy = (v) => v === true || v === 1 || v === "1" || v === "true";
export function clubTargets(blocks, players, st, gsis, team, { n = 6 } = {}) {
  if (!team) return null;
  const base = pageState(st);
  const ref = usageReference(aggregateUsage(blocks, players, base).rows);
  const rows = aggregateUsage(blocks, players, { ...base, team })
    .rows.filter((r) => REF_POS.has(r.pos) && (r.tgt > 0 || r.gsis === gsis))
    .sort((a, b) => b.tgt - a.tgt || String(a.name).localeCompare(String(b.name)));
  const pick = rows.slice(0, n);
  const top = pick.length;
  const me = rows.find((r) => r.gsis === gsis);
  if (me && !pick.includes(me)) pick.push(me);
  const inWin = gamesInWindow(clubGames(blocks), base);
  const rzAtt = new Map();
  for (const b of blocks) {
    const C = colIndex(b.cols);
    const gk = `${b.key}|${team}`;
    if (!inWin.has(gk)) continue;
    for (const r of b.plays || []) {
      if (r[C.posteam] !== team || r[C.type] !== "pass" || !truthy(r[C.redzone])) continue;
      if (!countsAsClubAttempt(r, C, base)) continue; // D178
      rzAtt.set(gk, (rzAtt.get(gk) || 0) + 1);
    }
  }
  return {
    team,
    gsis,
    top,
    rows: pick.map((r) => {
      // His games for the club: the series weeks with a target-share figure (a week he did not play reads null).
      const den = (r.series || [])
        .filter((s) => s.v !== null && s.v !== undefined)
        .reduce((s, x) => s + (rzAtt.get(`${x.key}|${team}`) || 0), 0);
      const L = ref.at(r.pos).lg?.overall || {};
      // A back's air-yards share dashes, as on the tables (D182: no AY % for a back), with no league tick.
      const back = r.pos === "RB" || r.pos === "FB";
      return {
        gsis: r.gsis,
        name: r.name,
        pos: r.pos,
        g: r.g,
        tgt: r.tgt,
        rz: r.rz,
        rzAtt: den,
        tgtShare: r.tgtShare,
        ayShare: back ? null : r.ayShare,
        rzShare: ratio(r.rz, den),
        routePct: r.routePct,
        lgTgt: isNum(L.tgtShare) ? L.tgtShare : null,
        lgAy: !back && isNum(L.ayShare) ? L.ayShare : null,
        me: r.gsis === gsis,
      };
    }),
  };
}
// The block: one compact row per man, his own in the accent colour and bold; four small bars with the figure (a thin
// league tick on the target-share and air-yards bars). The shares' bars share one scale per column (the column's
// largest figure or tick), route % runs 0 to 100. The name links to that man's page; hovering opens nothing.
export function clubTargetsHtml(ct, { qs = "", wn = "" } = {}) {
  if (!ct || !ct.rows?.length) return "";
  const cols = [
    ["tgtShare", "Tgt %", "lgTgt", "Targets / the club's pass attempts in his games"],
    ["ayShare", "AY %", "lgAy", "Air yards on his targets / the club's air yards in his games"],
    [
      "rzShare",
      "RZ tgt %",
      null,
      "Red-zone targets / the club's red-zone pass attempts in his games (a pass-interference target there counts on both sides)",
    ],
    ["routePct", "Route %", null, "Routes / club dropbacks (heatradar.app, charted weeks)"],
  ];
  const scale = (k, lk) =>
    k === "routePct" ? 1 : Math.max(0.1, ...ct.rows.flatMap((r) => [r[k], lk ? r[lk] : null]).filter(isNum));
  const S = Object.fromEntries(cols.map(([k, , lk]) => [k, scale(k, lk)]));
  const w = (v, s) => Math.round(Math.max(0, Math.min(1, v / s)) * 1000) / 10;
  const body = ct.rows
    .map((r) => {
      const cells = cols
        .map(([k, label, lk, def]) => {
          const v = r[k],
            lg = lk ? r[lk] : null;
          const extra =
            k === "tgtShare"
              ? `; ${r.tgt} targets in ${r.g} games`
              : k === "rzShare"
                ? `; ${r.rz} of ${r.rzAtt} club red-zone attempts`
                : "";
          const tip = `${label}: ${def}${isNum(v) ? ` = ${tPct(v, 1)}${extra}` : ": no figure"}${isNum(lg) ? `. League (${r.pos} reference pool): ${tPct(lg, 1)}` : ""}`;
          return `<td title="${esc(tip)}"><span class="an-rc-cbar">${isNum(v) ? `<i class="an-rc-cfill" style="width:${w(v, S[k])}%"></i>` : ""}${isNum(lg) ? `<i class="an-rc-ctick" style="left:${w(lg, S[k])}%"></i>` : ""}</span><b>${isNum(v) ? Math.round(v * 100) + "%" : DASH}</b></td>`;
        })
        .join("");
      return `<tr${r.me ? ` class="me"` : ""}><td class="an-rc-cname"><a href="#/player/${encodeURIComponent(r.gsis)}${qs ? "?" + qs : ""}">${esc(r.name)}</a></td><td><span class="an-pospill" data-band="${BAND(r.pos)}">${esc(r.pos)}</span></td>${cells}</tr>`;
    })
    .join("");
  return (
    `<div class="an-pl-rcclub"><div class="an-dh">Club targets <span class="an-dsub">${esc(ct.team)} · top ${ct.top} by targets${wn ? ` · ${esc(wn)}` : ""}</span></div>` +
    `<table class="an-rc-club"><thead><tr><th></th><th></th>${cols.map(([, label]) => `<th>${esc(label)}</th>`).join("")}</tr></thead><tbody>${body}</tbody></table></div>`
  );
}

// ---- D224 increment E: with and without a teammate (agg_absence.js teammateSplits) -----------------------------
// PURE. One section: a picker of the teammates who qualify (2+ games on each side) and, for the picked one, his figures
// WITH that teammate and WITHOUT him: games, target share, route %, carry share (a back only) and DK/g. `pick` is the
// wanted teammate (the link's ww); one that does not qualify falls back to the first that does. Nothing qualifies (or
// no split at all): "" so the section is simply not there. nameOf gives the depth chart's spelling.
export const WW_WHY = {
  qb1: ["QB1", "QB1 by pass attempts"],
  targets: ["targets", "top three on the club by targets"],
  back: ["RB", "the club's top back by designed runs"],
};
export function wwPicked(split, pick) {
  const q = split?.qualified || [];
  return q.find((c) => c.gsis === pick) || q[0] || null;
}
// chartedSeasons: the loaded seasons whose week files carry heatradar routes (D39: the no-routes hover names them from
// the data, never a fixed year); null leaves the hover at the source name alone.
export function withWithoutHtml(
  split,
  { pick = null, back = false, qs = "", nameOf = (id, n) => n, weekFmt = (k) => k, chartedSeasons = null } = {},
) {
  const c = wwPicked(split, pick);
  if (!c) return "";
  const shown = [...(split.seasons || [])].sort((a, b) => b - a);
  const charted = (chartedSeasons || []).filter((s) => shown.includes(s)).sort((a, b) => b - a);
  const noRoutes = !chartedSeasons
    ? "No charted routes in those games (heatradar.app)"
    : !charted.length
      ? `No charted routes in those games (heatradar.app has none for ${shown.join(" + ")})`
      : charted.length < shown.length
        ? `No charted routes in those games (heatradar.app charts ${charted.join(" + ")} only)`
        : "No charted routes in those games (heatradar.app)";
  const nm = (x) => nameOf(x.gsis, x.name);
  const scope = `${split.seasons.join(" + ")} season to date, whatever the filters`;
  const buttons = split.qualified
    .map((x) => {
      const [tag, why] = WW_WHY[x.why] || ["", ""];
      const unit = x.why === "qb1" ? "pass attempts" : x.why === "back" ? "designed runs" : "targets";
      return `<button type="button" data-ww="${esc(x.gsis)}" class="${x === c ? "on" : ""}" title="${esc(`${nm(x)}: ${why}, ${x.count} ${unit} in ${split.season}`)}">${esc(nm(x))} <small>${esc(tag)}</small></button>`;
    })
    .join("");
  const W = c.with,
    O = c.without;
  const pct = (v) => (isNum(v) ? (v * 100).toFixed(1) + "%" : DASH);
  const games = (x) => x.keys.map((k) => weekFmt(k)).join(", ");
  const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
  const rows = [
    ["Games", (x) => String(x.games), (x) => `${plural(x.games, "game")} he played for ${split.team}: ${games(x)}`],
    [
      "Target share",
      (x) => pct(x.tgtShare),
      (x) =>
        `His ${x.tgt} targets / the club's ${x.att} pass attempts in those games, pass-interference targets included on both sides while PI targets is on (nflverse play-by-play)`,
    ],
    [
      "Route %",
      (x) => pct(x.routePct),
      (x) =>
        x.routeGames
          ? `His ${routeMark(String(x.routes), x.routesEst?.length > 0)} routes / the club dropbacks each charted week implies, ${plural(x.routeGames, "charted game")} (heatradar.app)${x.routesEst?.length ? `. ${routeTotalEstText(x.routesEst)}` : ""}`
          : noRoutes,
    ],
    ...(back
      ? [
          [
            "Carry share",
            (x) => pct(x.carShare),
            (x) =>
              `His ${x.des} designed runs / the club's ${x.runs} designed runs in those games (nflverse play-by-play)`,
          ],
        ]
      : []),
    [
      "DK / g",
      (x) => tFix(x.dkG, 1),
      (x) => `${tFix(x.dk, 1)} DraftKings points over ${plural(x.games, "game")} (D194 scoring)`,
    ],
  ];
  const body = rows
    .map(
      ([label, f, t]) =>
        `<tr><th>${esc(label)}</th><td title="${esc(t(W))}">${esc(f(W))}</td><td title="${esc(t(O))}">${esc(f(O))}</td></tr>`,
    )
    .join("");
  const link = `<a href="#/player/${encodeURIComponent(c.gsis)}${qs ? "?" + qs : ""}">${esc(nm(c))}</a>`;
  return (
    `<div class="an-pl-ww" data-wwsec><div class="an-dh">With and without <span class="an-dsub">${esc(split.team)} · ${esc(scope)} · only games both men were on ${esc(split.team)}; without = games he played and the teammate did not (a man signed mid-season counts his weeks before arriving as without)</span></div>` +
    `<div class="an-pl-wwbody"><div class="an-seg an-pl-wwpick">${buttons}</div>` +
    `<table class="an-pl-wwtab"><thead><tr><th></th><th>With ${link}</th><th>Without</th></tr></thead><tbody>${body}</tbody></table></div></div>`
  );
}

// ---- the page ------------------------------------------------------------------------------------------------
export async function renderPlayer(ctx, params, query) {
  const { root, isCurrent } = ctx;
  const gsis = params.gsis;
  const st = fromQuery(query);
  if (ui.gsis !== gsis) {
    ui.gsis = gsis;
    ui.zone = null;
    ui.pastOpen = false;
    ui.cardEl = null;
    ui.cardGsis = null;
    ui.ww = null;
    ui.wwQ = null;
  }
  // D224 E: the link's ww is adopted only when it changed, so a redraw from an older query keeps the reader's pick.
  Object.assign(ui, wwFromLink(ui, wwOf(query)));
  const go = (n) => {
    location.hash = playerHash(gsis, n, ui.ww);
  };
  if (!root.querySelector(".an-pl")) root.innerHTML = `<div class="an-msg">Loading player…</div>`;
  let data, teams, madden, feed;
  try {
    // The page draws the whole timeline, so every week of the season(s) is loaded whatever the window. The injury
    // status feed (D196) never fails: an empty feed simply shows no status.
    [data, teams, madden, feed] = await Promise.all([
      loadFor(seasonsOf(st), { ...st, window: "season" }),
      loadTeams()
        .then((j) => new Map((j.teams || []).map((t) => [t.abbr, t])))
        .catch(() => new Map()),
      loadMadden(st.season),
      loadStatusFeed(),
    ]);
  } catch (e) {
    if (!isCurrent()) return;
    root.innerHTML = `<div class="an-msg an-msg-err">Could not load the analytics data: ${esc(e.message)}</div>`;
    return;
  }
  if (!isCurrent()) return;
  const v = playerView(data.blocks, data.players, st, gsis);
  const qs = toQuery({ ...st, open: "" });
  if (!v) {
    const fb = backFallback("");
    document.title = "Player · NFL Analytics";
    root.innerHTML = `<div class="an-msg"><div class="an-msg-title">No such player</div>No player with id ${esc(gsis)} appears in the ${esc(seasonsOf(st).join(" + "))} analytics files. <a href="${fb.href}${qs ? "?" + qs : ""}">Back to ${fb.name}</a></div>`;
    return;
  }
  const name = displayName(gsis, data.players);
  document.title = `${name} · NFL Analytics`;
  const block = maddenBlocking(madden, gsis, v.pos, st.season);
  // D209 part (2): his depth-chart card opens every player page, catcher or not — only the analytics
  // sections below it differ by kind (the no-jumble rule: the card is the one shared thing besides the
  // header strip, everything else stays each app's own).
  const cardInfo = await loadCard(v, teams, currentTeamOf(gsis, data.players[gsis], feed));
  if (!isCurrent()) return;
  const head = headerHtml(
    v,
    name,
    teams,
    qs,
    {
      status: currentStatus(feed, gsis, seasonsOf(st)),
      statusSeason: feed?.season ?? null,
      latestWeek: latestWeekIn(data.keys, feed?.season),
    },
    cardInfo,
  );
  const cardHtml = cardBlockHtml(cardInfo, v);
  const teamsPayload = await loadTeams().catch(() => null);
  if (!isCurrent()) return;
  if (v.kind !== "catcher") {
    const fb = backFallback(v.pos);
    const back = `<a href="${fb.href}${qs ? "?" + qs : ""}">Back to ${fb.name}</a>`;
    root.innerHTML = `<section class="an-pl">${head}${cardHtml}<div class="an-msg"><div class="an-msg-title">${v.kind === "qb" ? "Quarterback page" : `${esc(v.pos || "This position")} page`}: coming next</div>
      ${v.kind === "qb" ? "EPA per dropback, CPOE, success rate, aDOT, pressure and play-action splits, with the zone chart." : "Blocking-first views for linemen and the rest follow the pass catchers."} ${back}</div></section>`;
    mountCard(root, cardInfo);
    return;
  }

  const wn = windowName(st, v.weeks);
  const isBackKind = v.recut?.kind === "back";
  const weekHtml = weekStripHtml({
    data,
    st,
    gsis,
    pos: v.pos,
    kind: isBackKind ? "back" : "receiver",
    cardInfo,
    feed,
    teamsPayload,
    trendOf: (blocks, ws) => trendFigures(blocks, data.players, ws, gsis, isBackKind),
  });
  // D196: his club's pass catchers in the window, names in the depth chart's spelling.
  // Memoised per page link (the game log's fold toggle redraws without re-aggregating the league).
  const clubKey = `${gsis}|${toQuery({ ...st, open: "" })}|${v.team}`;
  if (ui.club?.key !== clubKey) {
    const ct = clubTargets(data.blocks, data.players, st, gsis, v.team);
    if (ct) for (const r of ct.rows) r.name = displayName(r.gsis, data.players);
    ui.club = { key: clubKey, ct };
  }
  const club = ui.club.ct;
  // D224 E: the with-and-without splits, season to date (memoised per blocks, man and the switches they read).
  const wwKey = `${gsis}|${st.season}|${st.with2025}|${st.pi}|${st.po}`;
  if (ui.wwSplit?.key !== wwKey || ui.wwSplit.blocks !== data.blocks) {
    let split = null;
    try {
      split = teammateSplits(data.blocks, data.players, st, gsis);
    } catch (e) {
      console.warn("With and without:", e);
    }
    ui.wwSplit = { key: wwKey, blocks: data.blocks, split };
  }
  const chartedSeasons = [
    ...new Set(data.blocks.filter((b) => b.routes && Object.keys(b.routes).length).map((b) => b.season)),
  ];
  const wwOpts = {
    back: isBackKind,
    qs,
    nameOf: (id, n) => displayName(id, data.players) || n,
    weekFmt: (k) => weekLabel(k, st.season),
    chartedSeasons,
  };
  const wwHtml = () => withWithoutHtml(ui.wwSplit.split, { ...wwOpts, pick: ui.ww });
  const activeKey = st.window === "range" && st.from && st.from === st.to ? st.from : null;
  const sub = `${seasonLabel(st)} · ${v.weeks.length ? (v.weeks.length === 1 ? weekLabel(v.weeks[0], st.season) : `${weekLabel(v.weeks[0], st.season)} to ${weekLabel(v.weeks[v.weeks.length - 1], st.season)}`) : "no games"}${st.window === "last3" ? " (his club's last 3 games)" : ""} · league reference: ${v.recut.opportunityRefText}`;
  // The band's chart fits the page column (the kit caps each week's column, so it never stretches): the root's
  // content width (its gutters taken off) less the band's own padding and border, in chart (design) pixels.
  const cs = typeof getComputedStyle === "function" ? getComputedStyle(root) : null;
  const gutters = cs ? (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0) : 0;
  const bandW = Math.max(600, ((root.clientWidth || 1400) - gutters) / remPx(1) - 32);
  const layoutKey = `${gsis}|${toQuery({ ...st, open: "" })}|${root.clientWidth}|${ui.pastOpen}`;
  // D209 🔵 fix round (item 1): a redraw of the SAME player (a filter change, a week click, the PI toggle, the
  // game-log fold — draw() can run here once or twice a render, both from this one call) must not rebuild his
  // depth-chart card: that would re-fetch its history/stats/game-log and snap an open Game log tab shut. When
  // ui.cardEl already holds this player's mounted card, draw() detaches it before the innerHTML swap discards
  // it and splices the SAME element back into the new markup afterwards; only a fresh player (or the very
  // first draw) embeds cardHtml and lets the caller mount it below.
  const draw = (lay) => {
    const bodyHtml = pageBody(v, st, {
      wn,
      activeKey,
      block,
      bandW,
      pastOpen: ui.pastOpen,
      club,
      clubQs: qs,
      wwHtml: wwHtml(),
      ...lay,
    });
    const reuse = reusesCard({ gsis: ui.cardGsis, el: ui.cardEl }, gsis) ? ui.cardEl : null;
    if (reuse?.parentNode) reuse.remove();
    root.innerHTML = `<section class="an-pl an-pl-rc">
    ${head}
    ${reuse ? `<div data-cardslot></div>` : cardHtml}
    ${weekHtml}
    <div class="an-pl-bar"><div class="an-filters"></div>
      <label class="an-switch" title="A defensive pass interference is a no-play in the play-by-play; on, it counts as a target for the receiver and as a club attempt beside it, so a share cannot pass 100% (never a catch or yards)"><input type="checkbox" data-pi${st.pi === false ? "" : " checked"}><span>${st.pi === false ? "excl. PI targets" : "PI targets"}</span></label></div>
    <div class="an-sub an-pl-sub">${esc(sub)}</div>
    ${data.missing.length ? `<div class="an-warn">${esc(data.missing.join(", "))} files are not built yet.</div>` : ""}
    ${bodyHtml}
    <p class="an-foot">Targets, air yards, zones, EPA, success, YAC, carries, red-zone and goal-line looks, fumbles and DraftKings points (DK Classic scoring from the play rows: no 2-point conversions or return TDs, D194): nflverse play-by-play. Routes, Rt %, TPRR, YPRR: heatradar.app (charted). Snaps: nflverse snap counts. Separation, cushion, YAC over expected, rush yards over expected, NGS efficiency: Next Gen Stats. Yards before contact, drops: Pro Football Reference charting. Ranks and league figures: his position's reference pool in the window. Zone and route references pool every target to his position in the window. Blocking: EA Madden ratings.</p>
  </section>`;
    if (reuse) root.querySelector("[data-cardslot]")?.replaceWith(reuse);
    else {
      ui.cardEl = root.querySelector(".an-pl-card");
      ui.cardGsis = gsis;
    }
  };
  // Drawn once at the last measured fits (or the defaults), then measured and, when a fit moved, drawn once more.
  let lay = ui.layout?.key === layoutKey ? ui.layout.lay : {};
  const cardAlreadyMounted = reusesCard({ gsis: ui.cardGsis, el: ui.cardEl }, gsis); // before either draw() below
  draw(lay);
  const measured = measureLayout(root, v, bandW);
  if (JSON.stringify(measured) !== JSON.stringify(lay)) {
    lay = measured;
    draw(lay);
  }
  ui.layout = { key: layoutKey, lay };
  if (!cardAlreadyMounted) mountCard(root, cardInfo); // after the final draw(), so it targets the DOM actually on screen

  renderFilterBar(root.querySelector(".an-filters"), st, { keys: data.keys, teams: [] }, go);
  root.querySelector("[data-gl-toggle]")?.addEventListener("click", () => {
    ui.pastOpen = !ui.pastOpen;
    renderPlayer(ctx, params, query);
  });
  root.querySelector("[data-pi]")?.addEventListener("change", (e) => go({ ...st, pi: e.target.checked }));
  // D224 E: a teammate button redraws the section alone and rewrites the link's ww in place (no re-render, no history entry).
  const wireWw = (sec) =>
    sec?.querySelectorAll("[data-ww]").forEach((b) =>
      b.addEventListener("click", () => {
        ui.ww = b.dataset.ww; // wwQ stays what the link said, so a redraw from that link keeps this pick
        try {
          history.replaceState(history.state, "", playerHash(gsis, st, ui.ww));
        } catch {
          /* the pick still shows */
        }
        const box = document.createElement("div");
        box.innerHTML = wwHtml();
        const next = box.firstElementChild;
        if (next) {
          sec.replaceWith(next);
          wireWw(next);
        }
      }),
    );
  wireWw(root.querySelector("[data-wwsec]"));
  // A weekly column (the fantasy chart's too) sets the window to that week; the same week again goes back.
  root.querySelectorAll(".an-wb-hit[data-key]").forEach((h) =>
    h.addEventListener("click", () => {
      const k = h.dataset.key;
      go(
        k === activeKey
          ? { ...st, window: "season", from: null, to: null }
          : { ...st, window: "range", from: k, to: k },
      );
    }),
  );
  const zbox = root.querySelector("[data-zones]");
  if (!zbox) return;
  const wireZones = () => {
    zbox.querySelectorAll("[data-zmode] button").forEach((b) =>
      b.addEventListener("click", () => {
        ui.zoneMode = b.dataset.v;
        zbox.innerHTML = zoneHtml(v, st, wn);
        wireZones();
      }),
    );
    zbox.querySelectorAll("[data-zone]").forEach((c) =>
      c.addEventListener("click", () => {
        ui.zone = ui.zone === c.dataset.zone ? null : c.dataset.zone;
        zbox.innerHTML = zoneHtml(v, st, wn);
        wireZones();
      }),
    );
    zbox.querySelector("[data-close]")?.addEventListener("click", () => {
      ui.zone = null;
      zbox.innerHTML = zoneHtml(v, st, wn);
      wireZones();
    });
  };
  wireZones();
}

const zoneHtml = (
  v,
  st,
  wn,
) => `<div class="an-pl-zhead"><div class="an-seg" data-zmode>${ZONE_MODES.map((m) => `<button type="button" data-v="${m.k}" class="${ui.zoneMode === m.k ? "on" : ""}">${m.label}</button>`).join("")}</div>${zoneLegend(ui.zoneMode)}</div>
    <div class="an-pl-zbody">${zoneField(v.zones, ui.zoneMode, { selected: ui.zone })}<div class="an-pl-plays">${playsHtml(v, ui.zone, st)}</div></div>`;

// Everything under the sub-header, as one HTML string (pure given the view; the page only adds the wiring).
// Layout fits (👁 fix round; all optional, measured by the page - pageBody itself never touches the DOM): chartW, the
// fantasy chart's width budget (default bandW); stack, the game log under the chart instead of beside it; recFit and
// rushFit, the widths the receiving and rushing week strips spread across (default: their natural width); zoneMin,
// the zone field plus its plays list's 260px minimum, so the zones wrap under the strips rather than squeeze; pastOpen,
// the log's previous-season weeks unfolded.
export function pageBody(
  v,
  st,
  {
    wn = windowName(st, v.weeks || []),
    activeKey = null,
    block = { status: "absent" },
    bandW = 1400,
    chartW = null,
    stack = false,
    recFit = null,
    rushFit = null,
    zoneMin = null,
    pastOpen = false,
    club = null,
    clubQs = "",
    clubUnder = false,
    wwHtml = "",
  } = {},
) {
  const R = v.recut;
  const back = R.kind === "back";
  const pos = v.pos;
  const cuts = R.cuts || {};
  const pool = R.pool || [];
  const poolTxt = R.opportunityRefText;
  const refNote = `Colour and league figure: ${poolTxt}`;
  const r = v.row || {};
  const rr = R.rushRow || null;
  const E = v.eff || {},
    LE = v.lgEff || {};
  const L = v.lg?.overall || {};
  const H = R.headline || {},
    HL = R.headlineLg || {};
  // A coloured value's tier, plus the pool fallback note when his position was too small to set the cuts.
  const tierFor = (k, val, c = cuts) => (k === "eff" ? rushTier(k, val, c) : tierOf(k, val, c));
  const note = (k, val, c = cuts) => (isNum(val) ? tierNote(c?.[k], pos) : "");
  const tip = (...parts) => parts.filter(Boolean).join(". ");
  // A side item or a sub-line prints no league figure, so its league figure goes into the tooltip.
  const lgTip = (x) => (x && x !== DASH ? `League: ${x}` : "");
  // D150: his snap share's hover says when it is the source's mean rather than pooled (the row it comes from).
  const snapNote = snapMethodNote((back ? R.rushRow || v.row : v.row)?.snapMethod);
  // D225b: a figure tile opens his position's leaderboard sorted by that figure's own column, on this page's season and
  // window, with his row highlighted (filters.js rankHref; null when the board has no column for the figure). A man
  // under a board's default minimum opens it with his own count as the minimum so his row is on the table.
  const board = back ? "rbs" : "receivers";
  const boardMin = back
    ? (rr?.car ?? 0) < RUSH_MIN_CAR
      ? (rr?.car ?? 0)
      : null
    : (r.tgt || 0) < defaultState().minTgt
      ? r.tgt || 0
      : null;
  // D224 A: the two share columns ignore the opponent filter and print a dash under it, so their links drop it.
  const rl = (k) =>
    rankHref(board, k, k === "i5Share" || k === "rzTgtShare" ? { ...st, opp: "" } : st, {
      gsis: v.gsis,
      pos,
      min: boardMin,
    });
  // The receiving figures a back's table carries under other names (his Rec yds and Rec TD); the rest of a back's
  // receiving tiles link only where the Running backs table has the same figure (its RZ and Succ % are carries').
  const RB_REC_COL = {
    rec: "rec",
    yds: "recYds",
    td: "recTd",
    yprr: "yprr",
    epaTgt: "epaTgt",
    catchPct: "catchPct",
    tprr: "tprr",
    routes: "routes",
    oppG: "oppG",
    oppShare: "oppShare",
    ydsOpp: "ydsOpp",
    epaOpp: "epaOpp",
  };
  const recLink = (k) => (back ? (RB_REC_COL[k] ? rl(RB_REC_COL[k]) : null) : rl(k));

  // (1) HEADLINE: each tile with the pool's league figure, his rank in the pool and the pool's tier colour.
  const HEAD_DIGITS = {
    scrimYds: 0,
    totTd: 0,
    ydsOpp: 1,
    epaOpp: 2,
    ypc: 1,
    rec: 0,
    yds: 0,
    td: 0,
    yprr: 2,
    epaTgt: 2,
  };
  const hl = (k, label, value, lg, def, sub = null, subLg = "") => {
    const val = k === "ypc" ? (rr?.ypc ?? null) : H[k];
    const rk = rankIn(pool, k, v.gsis, HEAD_DIGITS[k]);
    return {
      label,
      value,
      lg,
      ...rankText(rk, pos, pool.length),
      sub,
      tier: tierFor(k, val),
      href: rl(k),
      title: tip(
        def,
        refNote + (rk.rank ? "; rank: his place among them at the shown precision" : `; ${UNRANKED[rk.reason]}`),
        subLg,
        note(k, val),
      ),
    };
  };
  const headTiles = back
    ? {
        scrimYds: hl(
          "scrimYds",
          "Scrimmage yds",
          tInt(H.scrimYds),
          tFix(HL.scrimYds, 0),
          "Rushing yards + receiving yards (nflverse play-by-play)",
          rr || r.rushYds !== undefined
            ? `${tInt(rr?.yds ?? r.rushYds)} rush · ${tInt(rr?.recYds ?? r.yds)} rec`
            : null,
        ),
        totTd: hl(
          "totTd",
          "Total TD",
          tInt(H.totTd),
          tFix(HL.totTd, 1),
          "Rushing touchdowns + receiving touchdowns (nflverse play-by-play)",
          `${tInt(rr?.td ?? r.rushTd)} rush · ${tInt(rr?.recTd ?? r.td)} rec`,
        ),
        ydsOpp: hl(
          "ydsOpp",
          "Yds / opp",
          tFix(H.ydsOpp, 1),
          tFix(HL.ydsOpp, 1),
          "(Rushing yards + receiving yards) / opportunities (carries + targets); nflverse play-by-play",
        ),
        epaOpp: hl(
          "epaOpp",
          "EPA / opp",
          tSigned(H.epaOpp, 2),
          tSigned(HL.epaOpp, 2),
          "(EPA over his carries + EPA over his targets) / opportunities; nflverse play-by-play",
        ),
        ypc: hl(
          "ypc",
          "YPC",
          tFix(rr?.ypc, 1),
          tFix(R.rushRef?.lg?.ypc, 1),
          "Rushing yards per carry (nflverse play-by-play)",
        ),
      }
    : {
        rec: hl(
          "rec",
          "Receptions",
          tInt(H.rec),
          tFix(HL.rec, 1),
          "Catches (nflverse play-by-play)",
          `${tInt(r.tgt)} targets`,
          lgTip(tFix(L.tgt, 1)) && `Targets under it, ${lgTip(tFix(L.tgt, 1))}`,
        ),
        yds: hl(
          "yds",
          "Receiving yds",
          tInt(H.yds),
          tFix(HL.yds, 0),
          "Receiving yards (nflverse play-by-play); per game under it",
          `${tFix(H.ydsG, 1)} per game`,
        ),
        td: hl("td", "Receiving TD", tInt(H.td), tFix(HL.td, 1), "Receiving touchdowns (nflverse play-by-play)"),
        yprr: hl(
          "yprr",
          "YPRR",
          tFix(H.yprr, 2),
          tFix(HL.yprr, 2),
          "Receiving yards per route run (routes: heatradar.app, charted)",
        ),
        epaTgt: hl(
          "epaTgt",
          "EPA / target",
          tSigned(H.epaTgt, 2),
          tSigned(HL.epaTgt, 2),
          "Expected points added per target (nflverse play-by-play)",
        ),
      };
  const headline = headlineRow((back ? RB_HEADLINE_ORDER : REC_HEADLINE_ORDER).map((k) => headTiles[k]));

  // (2) FANTASY band: DK per week, the pool's DK per game as the league line, two share lines, the game log, then
  // the Opportunity tiles.
  const O = R.opportunity || {},
    OL = R.opportunityLg || {};
  const ot = (k, label, value, lg, def, extra = {}) => ({
    label,
    value,
    lg,
    href: rl(k),
    tier: extra.plain ? null : tierFor(k, O[k]),
    title: tip(
      def,
      refNote,
      lgTip(extra.subLg) && `The figure under it, ${lgTip(extra.subLg)}`,
      extra.plain ? "" : note(k, O[k]),
    ),
    sub: extra.sub ?? null,
    share: !!extra.share,
    bar: extra.share ? O[k] : null,
    lgBar: extra.share ? OL[k] : null,
  });
  const oppTiles = back
    ? {
        oppG: ot(
          "oppG",
          "Opp / g",
          tFix(O.oppG, 1),
          tFix(OL.oppG, 1),
          "Opportunities (carries + targets) per game he played; nflverse play-by-play",
          { sub: `${tInt(rr?.opp ?? v.opps?.opp)} in all`, subLg: tFix(R.rushRef?.lg?.opp, 0) },
        ),
        oppShare: ot(
          "oppShare",
          "Opp %",
          tPct(O.oppShare),
          tPct(OL.oppShare),
          "(His targets + his designed runs) / (his club's pass attempts + designed runs) in his games; scrambles on neither side",
          { share: true },
        ),
        car: ot(
          "car",
          "Carries",
          tInt(O.car),
          tFix(OL.car, 0),
          "Carries (nflverse play-by-play); rush share under it: his carries / his club's designed runs in his games",
          { plain: true, sub: `rush share ${tPct(O.rushShare)}`, subLg: tPct(OL.rushShare) },
        ),
        tgt: ot(
          "tgt",
          "Targets",
          tInt(O.tgt),
          tFix(OL.tgt, 0),
          `Targets (${st.pi === false ? "excludes" : "includes"} pass-interference targets); target share under it: his targets / his club's pass attempts in his games`,
          { plain: true, sub: `target share ${tPct(O.tgtShare)}`, subLg: tPct(OL.tgtShare) },
        ),
        rzOpp: ot(
          "rzOpp",
          "RZ opp",
          tInt(O.rzOpp),
          tFix(OL.rzOpp, 1),
          "Red-zone opportunities: carries + targets inside the opponent's 20; goal-line carries (inside the 5) under it; nflverse play-by-play",
          { plain: true, sub: `${tInt(O.gl)} goal-line carries`, subLg: tFix(OL.gl, 1) },
        ),
        // D219 figure 5: the club Offense page's Carry distribution figure (agg_player.js rzI5Shares), shown however small
        // the sample with its count under it (D219: no floor for inside-the-5).
        i5Share: (() => {
          const x = R.i5 || { i5Des: 0, i5Runs: 0, i5Share: null };
          const def =
            "Inside-the-5 carry share: his designed runs from the opponent's 5 or closer / his clubs' designed runs there in his games (every club he played for in the window; scrambles on neither side); the league figure is his position's pool pooled the same way (its designed runs inside the 5 / its clubs' in their games, not a mean of percentages); nflverse play-by-play";
          const t = ot(
            "i5Share",
            "I5 carry %",
            tPct(x.i5Share),
            tPct(R.i5Lg),
            isNum(x.i5Share) ? def : `${def}. His clubs ran no such run in his games`,
            { plain: true, sub: `${x.i5Des} of ${x.i5Runs} club runs` },
          );
          return t;
        })(),
        snapPct: ot(
          "snapPct",
          "Snap %",
          tPct(O.snapPct, 0),
          tPct(OL.snapPct, 0),
          tip(
            `Snap %: ${SNAP_SHARE_DEF} (nflverse snap counts); route % under it: routes / club dropbacks (heatradar.app)`,
            snapNote,
          ),
          { share: true, sub: `route % ${tPct(O.routePct, 0)}`, subLg: tPct(OL.routePct, 0) },
        ),
      }
    : {
        tgtG: ot(
          "tgtG",
          "Targets / g",
          tFix(O.tgtG, 1),
          tFix(OL.tgtG, 1),
          `Targets per game he played (${st.pi === false ? "excludes" : "includes"} pass-interference targets)`,
          { plain: true, sub: `${tInt(r.tgt)} in all`, subLg: tFix(L.tgt, 1) },
        ),
        tgtShare: ot(
          "tgtShare",
          "Tgt %",
          tPct(O.tgtShare),
          tPct(OL.tgtShare),
          "His targets / his club's pass attempts in his games (nflverse play-by-play); targets per route run under it (routes: heatradar.app)",
          { share: true, sub: `TPRR ${tFix(O.tprr, 2)}`, subLg: tFix(OL.tprr, 2) },
        ),
        ayShare: ot(
          "ayShare",
          "AY %",
          tPct(O.ayShare),
          tPct(OL.ayShare),
          "His air yards / his club's air yards in his games; aDOT (air yards per target) under it; nflverse play-by-play",
          { share: true, sub: `aDOT ${tFix(O.adot, 1)}`, subLg: tFix(OL.adot, 1) },
        ),
        wopr: ot(
          "wopr",
          "WOPR",
          tFix(O.wopr, 2),
          tFix(OL.wopr, 2),
          "1.5 x target share + 0.7 x air-yards share (nflverse play-by-play)",
        ),
        rz: ot(
          "rz",
          "RZ targets",
          tInt(O.rz),
          tFix(OL.rz, 1),
          "Red-zone targets (inside the opponent's 20); end-zone targets under it; nflverse play-by-play",
          { plain: true, sub: `${tInt(O.ez)} end-zone`, subLg: tFix(OL.ez, 1) },
        ),
        routePct: ot(
          "routePct",
          "Route %",
          tPct(O.routePct, 0),
          tPct(OL.routePct, 0),
          tip(
            `Routes / club dropbacks (heatradar.app, charted); snap % under it: ${SNAP_SHARE_DEF} (nflverse snap counts)`,
            snapNote,
          ),
          { share: true, sub: `snap % ${tPct(O.snapPct, 0)}`, subLg: tPct(OL.snapPct, 0) },
        ),
      };
  const logRows = gameLogRows(v, st, R.kind);
  const dk = R.fantasy?.dk,
    dkG = R.fantasy?.dkG;
  const dkRank = rankText(rankIn(pool, "dkG", v.gsis, 1), pos, pool.length);
  // The chart's scale covers his best week and the league line, so the line never pins to the top.
  const maxPts = Math.max(
    0,
    isNum(HL.dkG) ? HL.dkG : 0,
    ...logRows.filter((x) => x.type === "week").map((x) => x.pts || 0),
  );
  const band = fantasyBand({
    title: "Fantasy · DraftKings",
    sub: `${tFix(dkG, 1)} per game · ${tFix(dk, 1)} in the window${dkRank.rank ? ` · ${dkRank.rank} of ${dkRank.rankOf}` : ""} · lg ${tFix(HL.dkG, 1)}/g`,
    rows: logRows,
    columns: logColumns(R.kind, cuts),
    shareLabels: SHARE_LINES[R.kind],
    total: `${wn} ${tFix(dk, 1)}`,
    avg: isNum(HL.dkG) ? HL.dkG : null,
    avgText: `lg ${tFix(HL.dkG, 1)}/g`,
    scale: maxPts,
    width: chartW || bandW,
    current: st.season,
    pastOpen,
    stack,
    tiles: (back ? RB_OPP_ORDER : REC_OPP_ORDER).map((k) => oppTiles[k]),
    // D196 B: the Trend strip under the Opportunity tiles (omitted under 2 games in the window).
    foot: trendStrip(R.trend, { weekFmt: (k) => weekLabel(k, st.season) }),
  });

  // (3) the RUSHING and RECEIVING blocks. Figures already on the page before the re-cut keep their source and value
  // (a back's rushing figures from playerView's rush block, his receiving figures from his Receivers row and the
  // efficiency set); new ones come from his Running backs row.
  const weekly = weeklyHtml(v, st, wn, activeKey, recFit);
  const clubHtml = clubTargetsHtml(club, { qs: clubQs, wn });
  const zones = `<div class="an-pl-rczones"${zoneMin ? ` style="min-width:min(100%, ${zoneMin / 16}rem)"` : ""}><div class="an-dh">Target zones <span class="an-dsub">${v.zoned} targets with a depth and direction · ${esc(wn)}</span></div><div data-zones>${zoneHtml(v, st, wn)}</div>${clubUnder ? clubHtml : ""}</div>`;
  const routesHtml =
    v.routes && v.routes.length
      ? `<div class="an-pl-rcroutes" data-band="${BAND(pos)}"><div class="an-dh">Routes · ${esc((v.routeSeasons || []).join(" + "))} <span class="an-dsub">${v.routes.reduce((s, x) => s + x.n, 0)} targets with a route label (nflverse participation)</span></div>${routeList(v.routes)}</div>`
      : "";
  // D39: the routes list covers whichever seasons in the window carry route labels (agg_player.js routeSeasons).
  // D196: the club's pass catchers beside the zone field (the row wraps them under the strips when it must). The
  // routes list goes under Club targets in that side column, so neither leaves an empty block beside the other; with
  // Club targets under the zone grid (clubUnder) or absent, the routes list sits beside the zones on its own.
  const side =
    !clubUnder && clubHtml && routesHtml
      ? `<div class="an-pl-rcside">${clubHtml}${routesHtml}</div>`
      : `${clubUnder ? "" : clubHtml}${routesHtml}`;
  const recBody = `<div class="an-pl-row">${weekly}${zones}${side}</div>`;
  const usageNote = (k, val) => note(k, val, v.cuts);
  const recItems = {
    rec: { label: "Receptions", value: tInt(r.rec), title: "Catches (nflverse play-by-play)" },
    yds: { label: "Rec yards", value: tInt(r.yds), title: "Receiving yards (nflverse play-by-play)" },
    yprr: {
      label: "YPRR",
      value: tFix(r.yprr, 2),
      lg: tFix(L.yprr, 2),
      tier: tierOf("yprr", r.yprr, v.cuts),
      title: tip(
        "Receiving yards per route run (routes: heatradar.app, charted)",
        `League figure and colour: ${v.refText}`,
        usageNote("yprr", r.yprr),
      ),
    },
    epaTgt: {
      label: "EPA / target",
      value: tSigned(E.epaTgt, 2),
      lg: tSigned(LE.epaTgt, 2),
      tier: tierOf("epaTgt", E.epaTgt, v.cuts),
      title: tip(
        "Expected points added per target (nflverse play-by-play)",
        `League figure and colour: ${v.refText}`,
        usageNote("epaTgt", E.epaTgt),
      ),
    },
    catchPct: {
      label: "Catch %",
      value: tPct(E.catchPct, 0),
      lg: tPct(LE.catchPct, 0),
      title: "Catches / targets (a pass-interference target is neither); nflverse play-by-play",
    },
    ydsTgt: {
      label: "Yds / target",
      value: tFix(r.ydsTgt, 1),
      lg: tFix(meanKey(pool, "ydsTgt"), 1),
      title: tip("Receiving yards / targets (nflverse play-by-play)", `League figure: ${poolTxt}`),
    },
    yacRec: {
      label: "YAC / catch",
      value: tFix(E.yacRec, 1),
      lg: tFix(LE.yacRec, 1),
      title: "Yards after the catch per reception (nflverse play-by-play)",
    },
    succPct: {
      label: back ? "Rec success %" : "Success %",
      value: tPct(E.succPct, 0),
      lg: tPct(LE.succPct, 0),
      title: "Share of his targets that were successful plays (nflverse success)",
    },
    yacOE: {
      label: "YAC over exp",
      value: tSigned(E.yacOE, 1),
      lg: tSigned(LE.yacOE, 1),
      title: "NGS: YAC per catch above the tracking model's expectation",
    },
    tprr: {
      label: "TPRR",
      value: tFix(r.tprr, 2),
      lg: tFix(L.tprr, 2),
      title: "Targets per route run (routes: heatradar.app, charted)",
    },
    routes: {
      label: "Routes",
      // D241: the window's total is an estimate only when it takes in part of an averaged span.
      value: routeMark(tInt(r.routes), isNum(r.routes) && r.routesEst?.length > 0),
      lg: tFix(L.routes, 0),
      title:
        isNum(r.routes) && r.routesEst?.length
          ? `Routes run (heatradar.app, charted). ${routeTotalEstText(r.routesEst)}`
          : "Routes run (heatradar.app, charted)",
    },
    ez: {
      label: "EZ targets",
      value: tInt(r.ez),
      lg: tFix(L.ez, 1),
      title: "End-zone targets (nflverse play-by-play)",
    },
    td: { label: "Rec TD", value: tInt(r.td), title: "Receiving touchdowns (nflverse play-by-play)" },
    rz: {
      label: "RZ targets",
      value: tInt(r.rz),
      lg: tFix(L.rz, 1),
      title: "Red-zone targets, inside the opponent's 20 (nflverse play-by-play)",
    },
    sep: {
      label: "Separation",
      value: tFix(E.sep, 1),
      lg: tFix(LE.sep, 1),
      title:
        "NGS: yards from the nearest defender at the catch or incompletion (weeks NGS lists him, weighted by targets)",
    },
    cushion: {
      label: "Cushion",
      value: tFix(E.cushion, 1),
      lg: tFix(LE.cushion, 1),
      title: "NGS: yards off the defender at the snap",
    },
    ay: { label: "Air yards", value: tInt(r.ay), title: "Air yards on his targets (nflverse play-by-play)" },
    opp: {
      label: "Opp",
      value: tInt(v.opps?.opp),
      lg: tFix(L.opp, 1),
      title: `Opportunities: targets + carries (${st.pi === false ? "excludes" : "includes"} pass-interference targets); nflverse play-by-play`,
    },
    oppG: {
      label: "Opp / g",
      value: tFix(v.opps?.oppG, 1),
      lg: tFix(L.oppG, 1),
      title: "Opportunities (targets + carries) per game he played; nflverse play-by-play",
    },
    oppShare: {
      label: "Opp %",
      value: tPct(v.opps?.oppShare),
      lg: tPct(L.oppShare),
      title:
        "(His targets + his designed runs) / (his club's pass attempts + designed runs) in his games; scrambles are on neither side; nflverse play-by-play",
    },
    ydsOpp: {
      label: "Yds / opp",
      value: tFix(v.opps?.ydsOpp, 1),
      lg: tFix(L.ydsOpp, 1),
      title: "(Receiving yards + rushing yards) / opportunities; nflverse play-by-play",
    },
    epaOpp: {
      label: "EPA / opp",
      value: tSigned(v.opps?.epaOpp, 2),
      lg: tSigned(L.epaOpp, 2),
      title: "(EPA over his targets + EPA over his carries) / opportunities; nflverse play-by-play",
    },
  };
  for (const k of Object.keys(recItems)) recItems[k].href = recLink(k);
  // NGS figures are shown only when NGS has him or the pool (as the efficiency tiles always did).
  const ngsHidden = (k) => ["sep", "cushion", "yacOE"].includes(k) && !isNum(E[k]) && !isNum(LE[k]);
  const pickItems = (keys, items) => keys.filter((k) => !ngsHidden(k)).map((k) => items[k]);
  // A side item prints label and value only, so its league figure moves into its tooltip (and off the item).
  const sideItems = (keys, items) =>
    pickItems(keys, items).map(({ lg, ...it }) => ({
      ...it,
      title: tip(it.title, lgTip(lg) && `${lgTip(lg)} (${v.refText})`),
    }));
  const receiving = phaseBlock({
    title: "Receiving",
    tint: "pass",
    front: pickItems(back ? RB_REC_FRONT : REC_REC_FRONT, recItems),
    side: sideItems(back ? RB_REC_SIDE : REC_REC_SIDE, recItems),
    body: recBody,
  });
  let rushing;
  if (back) {
    const X = v.rush || {},
      XL = X.lg || {};
    const rt = (k, val) => ({ tier: tierFor(k, val, X.cuts), note: note(k, val, X.cuts) });
    const rushRef = `League figure and colour: ${X.refText || poolTxt}`;
    const RL = R.rushRef?.lg || {};
    const items = {
      yds: {
        label: "Rush yards",
        value: tInt(X.yds),
        lg: tFix(RL.yds, 0),
        title: tip("Rushing yards on designed runs (nflverse play-by-play)", `League figure: ${poolTxt}`),
      },
      td: {
        label: "Rush TD",
        value: tInt(X.td),
        lg: tFix(RL.td, 1),
        title: tip("Rushing touchdowns (nflverse play-by-play)", `League figure: ${poolTxt}`),
      },
      epaCar: {
        label: "EPA / carry",
        value: tSigned(X.epaCar, 2),
        lg: tSigned(XL.epaCar, 2),
        tier: rt("epaCar", X.epaCar).tier,
        title: tip("Expected points added per carry (nflverse play-by-play)", rushRef, rt("epaCar", X.epaCar).note),
      },
      ryoeAtt: {
        label: "RYOE / att",
        value: tSigned(X.ryoeAtt, 2),
        lg: tSigned(XL.ryoeAtt, 2),
        tier: rt("ryoeAtt", X.ryoeAtt).tier,
        title: tip(
          "NGS rush yards over expected per carry (weeks NGS lists him)",
          rushRef,
          rt("ryoeAtt", X.ryoeAtt).note,
        ),
      },
      succPct: {
        label: "Success %",
        value: tPct(X.succPct, 0),
        tier: rt("succPct", X.succPct).tier,
        title: tip(
          "Share of his carries that were successful plays (nflverse success)",
          `League ${tPct(XL.succPct, 0)}`,
          rushRef,
        ),
      },
      explPct: {
        label: "Explosive %",
        value: tPct(rr?.explPct, 1),
        tier: tierFor("explPct", rr?.explPct),
        title: tip(
          "Share of his carries gaining 10+ yards (nflverse play-by-play)",
          `League ${tPct(RL.explPct, 1)}; colour: ${poolTxt}`,
        ),
      },
      long: {
        label: "Long",
        value: tInt(rr?.long),
        title: tip("His longest carry in the window (nflverse play-by-play)", `League mean ${tFix(RL.long, 0)}`),
      },
      eff: {
        label: "NGS efficiency",
        value: tFix(rr?.eff, 2),
        tier: tierFor("eff", rr?.eff),
        title: tip(
          "NGS: yards travelled per rushing yard gained, lower is more north-south",
          `League ${tFix(RL.eff, 2)}; colour: ${poolTxt}`,
        ),
      },
      rz: { label: "RZ carries", value: tInt(X.rz), title: "Carries inside the opponent's 20 (nflverse play-by-play)" },
    };
    for (const k of Object.keys(items)) items[k].href = rl(k);
    rushing = phaseBlock({
      title: "Rushing",
      tint: "rush",
      front: RB_RUSH_FRONT.map((k) => items[k]),
      side: RB_RUSH_SIDE.map((k) => items[k]),
      body: rushStripsHtml(v, st, wn, activeKey, rushFit),
    });
  } else if (rr && rr.car > 0) {
    // A receiver's rushing pool (WRs or TEs with 2+ carries a game) is nearly empty: no league figure, no colour.
    const items = {
      car: {
        label: "Carries",
        value: tInt(rr.car),
        title:
          "Carries: designed runs, a jet sweep or end-around included (nflverse play-by-play); no league figure for a receiver",
      },
      yds: { label: "Rush yards", value: tInt(rr.yds), title: "Rushing yards (nflverse play-by-play)" },
      td: { label: "Rush TD", value: tInt(rr.td), title: "Rushing touchdowns (nflverse play-by-play)" },
      ypc: { label: "YPC", value: tFix(rr.ypc, 1), title: "Yards per carry (nflverse play-by-play)" },
      epaCar: {
        label: "EPA / carry",
        value: tSigned(rr.epaCar, 2),
        title: "Expected points added per carry (nflverse play-by-play)",
      },
    };
    rushing = phaseBlock({
      title: "Rushing",
      tint: "rush",
      front: REC_RUSH_FRONT.map((k) => items[k]),
      side: REC_RUSH_SIDE.map((k) => items[k]),
    });
  } else {
    // 👁 fix round: a receiver with no carries gets no rushing block at all (the plan: it appears only when he has
    // carries).
    rushing = "";
  }
  const phases = `<div class="an-pl-phases${back ? "" : " an-pl-phases-rec"}">${back ? rushing + receiving : receiving + rushing}</div>`;

  // (4) VARIANCE: his rate beside the pool's pooled rate, a neutral above/below marker.
  const VR = R.variance || {},
    VL = R.varianceLg || {};
  const fum = back ? rr?.fum : r.fum,
    fl = back ? rr?.fl : r.fl;
  const varDefs = {
    rzOppTdRate: [
      "TD rate, red-zone opp",
      (x) => tPct(x, 1),
      "Touchdowns / red-zone opportunities (carries + targets inside the 20)",
    ],
    in10TdRate: [
      "TD rate, carries inside 10",
      (x) => tPct(x, 1),
      "Rushing touchdowns / carries inside the opponent's 10",
    ],
    yds20Share: [
      "Rush yds from 20+ runs",
      (x) => tPct(x, 1),
      "Share of his rushing yards gained on carries of 20+ yards",
    ],
    ybcCar: [
      "Yds before contact / car",
      (x) => tFix(x, 2),
      "Yards before contact per carry, Pro Football Reference charting (weeks PFR lists him)",
    ],
    // Adam 2026-11-11: the game log keeps nflverse's weekly total (a lost return fumble included); this count is the
    // play rows', so it says so.
    flRate: [
      "Fumbles lost, from play-by-play",
      (x) => tPct(x, 0),
      "Fumbles lost / fumbles, counted from the play-by-play rows (his as the ball carrier; a fumble lost on a kick or punt return is not in them, so the card's game log, which uses nflverse's weekly total, can read one more)",
    ],
    dkTdShare: [
      "TD share of DK points",
      (x) => tPct(x, 0),
      "Touchdown points (6 per rushing or receiving TD) / his DraftKings points; the league figure is the pool's plain mean",
    ],
    tdTgt: ["TD rate per target", (x) => tPct(x, 1), "Receiving touchdowns / targets"],
    rzTdRate: ["TD rate, red-zone targets", (x) => tPct(x, 1), "Receiving touchdowns / red-zone targets"],
    cpoeTgt: [
      "Catch % over expected",
      (x) => (isNum(x) ? tSigned(x, 1) + "%" : DASH),
      "nflverse's per-throw catch probability: catches minus expected catches per target, averaged over his targets that carry one",
    ],
    yacOE: [
      "YAC over expected",
      (x) => tSigned(x, 1),
      "NGS: YAC per catch above the tracking model's expectation; league: the pool's NGS mean",
    ],
    dropPer100: [
      "Drops per 100 targets",
      (x) => tFix(x, 1),
      "Pro Football Reference charted drops per 100 targets in the weeks PFR lists him",
    ],
  };
  const optional = new Set(["ybcCar", "dropPer100"]); // PFR: shown only when present
  const varItems = (back ? RB_VARIANCE_ORDER : REC_VARIANCE_ORDER)
    .filter((k) => !(optional.has(k) && !isNum(VR[k])))
    .map((k) => {
      const [label, f, def] = varDefs[k];
      const me = VR[k],
        lg = VL[k];
      // The marker follows the printed figures: equal at the shown precision reads as no marker.
      const dir = isNum(me) && isNum(lg) && f(me) !== f(lg) ? (me > lg ? "up" : "down") : null;
      const shown = k === "flRate" ? `${tInt(fl ?? 0)} of ${tInt(fum ?? 0)}` : f(me);
      return {
        label,
        me: shown,
        lg: f(lg),
        dir,
        title: tip(
          def,
          `League: ${poolTxt}, pooled (the pool's total over its total)`,
          "Above or below only, never good or bad",
        ),
      };
    });
  const variance = `<div class="an-pl-rcvar"><div class="an-dh">Variance <span class="an-dsub">his rate beside the league's; ▲ above, ▼ below, never good or bad</span></div>${varianceStrip(varItems)}</div>`;

  // (5) Madden foot: the blocking block, unchanged.
  const blockHtml = `<div class="an-card an-pl-block"><div class="an-dh">Blocking ${block.title ? `<span class="an-dsub">${esc(block.title)}</span>` : ""}</div>
    ${
      block.status === "absent"
        ? `<div class="an-note">Madden ratings not on file.</div>`
        : block.status === "unrated"
          ? `<div class="an-note">No ${esc(maddenSeasonLabel(st.season))} rating on file for him.</div>`
          : ratingBars(block.bars, block.pos) +
            `<div class="an-note">EA's blocking attributes; the tick is the ${esc(block.pos)} median (${block.peers} rated). No free per-player blocking stat exists this season (D182).</div>`
    }</div>`;

  // D224 E: the With-and-without section (drawn by the page; "" when no teammate qualifies) sits under the Variance strip.
  return `${headline}${band}${phases}${variance}${wwHtml || ""}${maddenFoot(`<div class="an-pl-row">${blockHtml}</div>`)}`;
}
const meanKey = (rows, k) => {
  const x = (rows || []).map((r) => r[k]).filter(isNum);
  return x.length ? x.reduce((a, b) => a + b, 0) / x.length : null;
};

// The receiving block's week-by-week strips (target share, air-yards share for WR/TE, snap share), unchanged.
function weeklyHtml(v, st, wn, activeKey, fit = null) {
  const r = v.row || {},
    L = v.lg?.overall || {};
  const shareStrip = (k, label, totKey, fixedScale) => {
    const tot = r[totKey],
      avg = L[totKey];
    const maxV = Math.max(0, ...v.series.map((s) => s[k] ?? 0));
    return {
      k,
      label,
      scale: Math.max(fixedScale, maxV * 1.05),
      fmt: (x) => `${(x * 100).toFixed(1)}%`,
      short: (x) => String(Math.round(x * 100)),
      total: tot,
      totalText: `${wn} ${isNum(tot) ? (tot * 100).toFixed(1) + "%" : "–"}`,
      avg,
      avgText: `lg avg ${isNum(avg) ? Math.round(avg * 100) + "%" : "–"}`,
      tier: (x) => tierOf(totKey, x, v.cuts),
    };
  };
  const defs = {
    v: () => shareStrip("v", "Target share", "tgtShare", 0.4),
    ay: () => shareStrip("ay", "Air-yards share", "ayShare", 0.5),
    snap: () => shareStrip("snap", "Snap share", "snapPct", 1),
  };
  const inner = v.series.length
    ? weeklyStrips(
        v.series,
        weeklyKeysFor(v.pos).map((k) => defs[k]()),
        { season: st.season, activeKey, fit },
      )
    : `<div class="an-note">No weeks loaded.</div>`;
  return `<div class="an-pl-rcweeks"><div class="an-dh">Week by week <span class="an-dsub">click a week to show it alone; click it again for the whole window</span></div><div class="an-pl-scroll">${inner}</div></div>`;
}

// The rushing block's strips for a back (Carries, Opportunities, Rush share), unchanged.
function rushStripsHtml(v, st, wn, activeKey, fit = null) {
  const R = v.rush || {},
    RL = R.lg || {},
    O = v.opps || {};
  const maxCar = Math.max(1, ...v.series.map((s) => s.car ?? 0));
  const maxSh = Math.max(0.6, ...v.series.map((s) => s.rushShare ?? 0));
  const maxOpp = Math.max(1, ...v.series.map((s) => s.oppN ?? 0));
  const stripDefs = {
    oppN: {
      k: "oppN",
      label: "Opportunities",
      scale: maxOpp * 1.05,
      fmt: (x) => `${x} opportunities (targets + carries)`,
      short: (x) => String(x),
      total: O.opp,
      totalText: `${wn} ${isNum(O.opp) ? O.opp : "–"}`,
      avg: RL.oppG,
      avgText: `lg avg ${isNum(RL.oppG) ? RL.oppG.toFixed(1) : "–"}/g`,
    },
    car: {
      k: "car",
      label: "Carries",
      scale: maxCar * 1.05,
      fmt: (x) => `${x} carries`,
      short: (x) => String(x),
      total: R.car,
      totalText: `${wn} ${R.car}`,
      avg: RL.carG,
      avgText: `lg avg ${isNum(RL.carG) ? RL.carG.toFixed(1) : "–"}/g`,
    },
    rushShare: {
      k: "rushShare",
      label: "Rush share",
      scale: maxSh * 1.05,
      fmt: (x) => `${(x * 100).toFixed(1)}% of club runs`,
      short: (x) => String(Math.round(x * 100)),
      total: R.rushShare,
      totalText: `${wn} ${isNum(R.rushShare) ? (R.rushShare * 100).toFixed(1) + "%" : "–"}`,
      avg: RL.rushShare,
      avgText: `lg avg ${isNum(RL.rushShare) ? Math.round(RL.rushShare * 100) + "%" : "–"}`,
    },
  };
  return `<div class="an-pl-scroll an-pl-rcrush">${weeklyStrips(
    v.series,
    RB_RUSH_STRIP_KEYS.map((k) => stripDefs[k]),
    { season: st.season, activeKey, sh: 50, fit },
  )}</div>`;
}

// The page's fits, measured off the drawn page (👁 fix round). The game log sits beside the chart when the chart
// keeps at least 44px a week beside it (room for a "25-W10" label), else under it. The receiving strips take the
// body's width left of the zone field (its plays list at its 260px minimum) when that keeps 44px a week, else the
// body's full width with the zones under them; a back's rushing strips take the rushing body's full width; a width
// under 44px a week leaves the strips at their natural size (they scroll). weeklyStrips' label and league-label
// columns are 150 + 86px.
export function layoutFrom({ bandW, logW, chartWeeks, recBodyW, zoneW, rushBodyW, weeks, clubW = 0 }) {
  const out = {};
  if (logW > 0 && chartWeeks > 0) {
    const beside = bandW - logW - 28;
    if (beside >= 242 + chartWeeks * 44) out.chartW = Math.floor(beside);
    else out.stack = true;
  }
  if (recBodyW > 0 && weeks > 0) {
    // D196: the Club targets block (clubW, 0 when absent) sits beside the zones when the strips keep their room with
    // it there too; else the strips and zones keep their old arrangement and the block goes under the zone grid in the
    // zones' column when it fits that column (👁: not under the strips, which left a hole beside it), clubUnder.
    const leftOf = (c) => recBodyW - (zoneW > 0 ? zoneW + 14 + 260 : 0) - (c > 0 ? c + 16 : 0) - 12;
    const room = (w) => w >= 236 + weeks * 44;
    const left = clubW > 0 && room(leftOf(clubW)) ? leftOf(clubW) : leftOf(0);
    if (zoneW > 0 && room(left)) out.recFit = Math.floor(left);
    else if (room(recBodyW)) out.recFit = Math.floor(recBodyW);
    if (clubW > 0 && zoneW > 0 && left === leftOf(0) && room(left) && zoneW + 14 + 260 >= clubW) out.clubUnder = true;
    if (zoneW > 0) out.zoneMin = Math.ceil(zoneW + 14 + 260);
  }
  if (rushBodyW > 0 && weeks > 0 && rushBodyW >= 236 + weeks * 44) out.rushFit = Math.floor(rushBodyW);
  return out;
}
function measureLayout(root, v, bandW) {
  const w = (sel, prop = "clientWidth") => (root.querySelector(sel)?.[prop] || 0) / remPx(1); // chart pixels
  const band = root.querySelector(".an-rc-fanband");
  return layoutFrom({
    bandW,
    logW: w(".an-rc-fanband .an-rc-gl", "offsetWidth"),
    chartWeeks: band ? band.querySelectorAll(".an-rc-fanchart .an-wb-hit").length : 0,
    recBodyW: w(".an-rc-phase-pass .an-rc-phasebody"),
    zoneW: w(".an-pl-rczones .an-pl-zbody > :first-child", "offsetWidth"),
    rushBodyW: v.recut?.kind === "back" ? w(".an-rc-phase-rush .an-rc-phasebody") : 0,
    weeks: (v.series || []).length,
    // The side column (Club targets with the routes list under it) when drawn, else Club targets alone.
    clubW: w(".an-pl-rcside", "offsetWidth") || w(".an-pl-rcclub", "offsetWidth"),
  });
}

// D217: the header is Back, the man's name (with his status badge) and the links; his headshot, team and position chips
// and OVR pill are the depth-chart card block's job right below it (D209), so they are not repeated here. The club
// wash and rule stay. The "Depth chart" link is depthChartHref (his card's playerKey and club; cardInfo: loadCard's
// result). Exported for the test.
export function headerHtml(v, name, teams, qs, stat = {}, cardInfo = null) {
  const depth = depthChartHref(cardInfo, v);
  const fb = backFallback(v.pos);
  return playerHead({
    lead: backLink(`${fb.href}${qs ? "?" + qs : ""}`, fb.name),
    name,
    shot: false,
    colour: teams.get(v.team)?.colourPrimary,
    links: `<div class="an-pl-links">${depth ? `<a href="${esc(depth)}">Depth chart →</a>` : ""}${v.team ? `<a href="#/team/${esc(v.team)}${qs ? "?" + qs : ""}">Team page →</a>` : ""}</div>`,
    // D196: his injury badge, red name and status line (already gated to the season on screen).
    status: stat.status || null,
    statusSeason: stat.statusSeason ?? null,
    latestWeek: stat.latestWeek ?? null,
  });
}

const ord = (n) => (n === 1 ? "1st" : n === 2 ? "2nd" : n === 3 ? "3rd" : n === 4 ? "4th" : "");
export function playsHtml(v, zone, st) {
  if (!zone) return `<div class="an-note">Click a zone to list the plays behind it.</div>`;
  const plays = v.zones[zone]?.plays || [];
  const rows = plays
    .map(
      (p) =>
        `<tr class="res-${esc(p.result.toLowerCase())}"><td>${esc(weekLabel(p.key, st.season))}</td><td>${esc(p.opp || "")}</td>` +
        `<td>${p.down ? `${ord(p.down)} &amp; ${p.togo ?? ""}` : ""}${isNum(p.yl) ? ` <small>${p.yl <= 50 ? "opp" : "own"} ${p.yl <= 50 ? p.yl : 100 - p.yl}</small>` : ""}</td>` +
        `<td>${esc(p.result)}</td><td class="num">${p.yards}</td><td class="num">${signed(p.epa, 2)}</td></tr>`,
    )
    .join("");
  return `<div class="an-pl-plhead"><b>${esc(zoneName(zone))}</b> <span>${plays.length} target${plays.length === 1 ? "" : "s"}</span><button type="button" data-close title="Close">×</button></div>
    <div class="an-pl-pltable"><table><thead><tr><th>Wk</th><th>Opp</th><th>Down</th><th>Result</th><th class="num">Yds</th><th class="num">EPA</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}
