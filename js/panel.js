// Renders the 440px player detail panel into the <aside class="player-panel"> that team.js already creates
// as a hidden sibling of the field (D21: everything besides name/number/position/rating/status/headshot
// lives here, behind the click). openPanel(asideEl, card, teamView, teamMeta) fills and shows the aside for
// one player. It is an idempotent DOM operation on the aside element the caller passes in: this module never
// touches the field/columns/trays and never re-renders anything outside the aside, so opening the panel does
// not trigger a field re-render. Closing is a navigation: the close button leaves the player sub-route
// (navigateAwayFromPlayer below) and the team route draws the page without the panel.
//
// Finding 1: the route (`#/team/ABBR/player/{playerKey}`) carries the depth-chart playerKey (usually the
// gsis id), never the ESPN id — resolving that key to a card is team.js's job (it already has the in-memory
// TeamView). openPanel's contract, unchanged from the original spec, is that it receives the resolved
// `card` object directly. A small number of real players (2 of 1,639 at last count) have no ESPN id on
// file: when `card.espnId` is null this panel renders everything it already knows from `card` and never
// calls the network or shows an error.
//
// Finding 6: rating, status, and roster designation are already computed on the compiled card and are
// NEVER refetched here — only bio (draft round, full season/college stats) comes from the network, via
// GET /api/player/{espnId} (server/api/player.js).
import { esc, snapHistoryHtml, espnPlacement, espnSchemeOf, gameEndNote } from "./cards.js?v=09eb36cab2";
import { renderHistory, historyRequest } from "./history.js?v=09eb36cab2";
import { getPlayer, getHistory, getGameLog, getJson } from "./api.js?v=09eb36cab2";
import { dkGamePoints } from "../analytics/js/agg_fantasy.js?v=09eb36cab2";

const dash = "—";
const STATUS_CLASS = {
  Q: "badge-q",
  D: "badge-d",
  OUT: "badge-out",
  IR: "badge-out",
  PUP: "badge-out",
  NFI: "badge-out",
  SUSP: "badge-susp",
  EXEMPT: "badge-susp",
  INACTIVE: "badge-inactive",
};

// --- small render helpers (deliberately not imported from cards.js beyond esc(): those are internal,
// unexported helpers there, and duplicating a handful of one-line functions here keeps this module
// self-contained per finding 2 without reaching into another builder's file for private implementation
// details) --------------------------------------------------------------------------------------------
function initials(card) {
  const a = (card.first || card.name || "?").trim()[0] || "?";
  const b = (card.last || "").trim()[0] || "";
  return (a + b).toUpperCase();
}

function headshotHtml(card, size) {
  const ini = esc(initials(card));
  const fallback = `this.replaceWith(Object.assign(document.createElement('div'),{className:'panel-headshot-fallback',textContent:'${ini}',style:'width:${size}px;height:${size}px;font-size:${Math.round(size * 0.32)}px'}))`;
  if (!card.headshot)
    return `<div class="panel-headshot-fallback" style="width:${size}px;height:${size}px;font-size:${Math.round(size * 0.32)}px">${ini}</div>`;
  return `<img class="panel-headshot" src="${esc(card.headshot)}" alt="" width="${size}" height="${size}" loading="lazy" onerror="${fallback}">`;
}

function statusBadge(status) {
  if (!status) return "";
  const cls = STATUS_CLASS[status.code] || "badge-out";
  return `<span class="badge ${cls}">${esc(status.code)}</span>`;
}

function heightFromInches(h) {
  if (h == null) return null;
  const n = Number(h);
  if (!Number.isFinite(n)) return null;
  return `${Math.floor(n / 12)}'${n % 12}"`;
}

// D43's same tier thresholds, duplicated here exactly like cards.js/zoom.js/matchup.js already do (each
// file owns its own copy rather than reaching into another builder's private helpers — see this file's
// header comment) — now doubling as the PFF-inspired tier-COLOUR class (styles.css :root's --tier-*).
function ratingTier(v) {
  if (v == null) return "tier-flat";
  if (v >= 90) return "tier-elite";
  if (v >= 80) return "tier-strong";
  if (v >= 70) return "tier-avg";
  if (v >= 60) return "tier-weak";
  return "tier-flat";
}

// PFF-inspired (Adam, 2026-09-11): "a big rating number in a colour-scaled box, with '#4 of 119 at RB'
// directly under it and the launch rating as a small delta" — replaces the old flat team-colour bar.
// D34: season years only, never a Madden edition number.
// D91: the last-three-games snap trio sits beside the big number here too (cards.js's snapHistoryHtml,
// reused rather than duplicated). This panel is only ever handed the resolved `card` (see openPanel's
// contract in this file's header), never which side of the ball he's on, and the compiled card carries no
// unit of its own — so this calls snapHistoryHtml with no `unit`, which renders as "81% of snaps" rather
// than guessing "offensive".
function gradeBoxHtml(rating, season, card) {
  if (!rating || rating.current == null) return "";
  const tier = ratingTier(rating.current);
  const rank =
    rating.posRank && rating.posCount
      ? `#${esc(rating.posRank)} of ${esc(rating.posCount)} ${esc(rating.maddenPos || "")}`
      : esc(season ?? "");
  let delta = "";
  if (rating.launch != null && rating.launch !== rating.current) {
    const diff = rating.current - rating.launch;
    delta = `<div class="panel-grade-delta">launch ${esc(rating.launch)} (${diff >= 0 ? "+" : ""}${diff})</div>`;
  }
  const snaps = snapHistoryHtml(card, {});
  return `<div class="panel-grade ${tier}">
    <div class="panel-grade-num">${esc(rating.current)}</div>
    <div class="panel-grade-rank">${rank}</div>
    ${delta}
    ${snaps ? `<div class="panel-grade-snaps-label" title="Share of his unit's snaps, most recent game first">snap %</div>` : ""}
    ${snaps}
  </div>`;
}

// Finding 7: the round number only ever comes from the ESPN core-athlete draft object (server/api/player.js
// reads draftRaw.round/year/selection directly) — never parsed out of any bio "displayDraft" string. The
// compiled card's own `bio.draft` (from the roster fetch) has no round yet, so the initial render below
// shows what the card already has and fillDraftRound() upgrades it in place once /api/player responds.
// Formatted as "2020 · R2 #53" — round as "R2", no team name (the cell already sits inside that team's own
// panel) — rather than "Drafted 2020, Rd 2, #53 (Philadelphia Eagles)", which overflows the 12.5px bio-row
// cell and truncates before the pick number.
function draftLine(draft) {
  if (!draft || draft.year == null) return null;
  const round = draft.round != null ? ` · R${esc(draft.round)}` : "";
  const pick = draft.pick != null ? ` #${esc(draft.pick)}` : "";
  return `${esc(draft.year)}${round}${pick}`.trim();
}

function bioRowHtml(card) {
  const b = card.bio || {};
  const height = heightFromInches(b.height) ?? dash;
  const weight = b.weight != null ? `${esc(b.weight)} lbs` : dash;
  const age = b.age != null ? `${esc(b.age)} yo` : dash;
  // An International Player Pathway man never attended a college, so the compile leaves b.college null (it is a
  // matching field) and states the fact in b.collegeNote. A dash would read as "we don't know" — this is known.
  const college = b.college || (b.collegeNote === "international" ? "No college (international)" : dash);
  const expNum = Number(b.exp);
  const exp = b.exp == null ? dash : Number.isFinite(expNum) ? `${expNum} yr${expNum === 1 ? "" : "s"}` : esc(b.exp); // "R" for rookies on some sources
  const draft = draftLine(b.draft) || dash;
  // No "Drafted " prefix: it cost 8 of this narrow grid cell's characters for no real information (the
  // whole row is obviously bio data), and dropping it is what lets "2020 · R2 #53" fit.
  // D115 (Adam, 2026-09-16): a seventh cell, spanning the grid's full width as its own row, for the games
  // chip below (gamesChipData/patchGamesChip). The draft cell above already reads "—" for the many
  // undrafted men on file, which looked like a free slot, but that dash is a real answer ("undrafted") for
  // a drafted player it instead shows his round/pick — overwriting it would destroy that data, so this adds
  // a cell rather than repurposing one. History hasn't resolved yet when this first renders (see openPanel),
  // so it starts on the same dash placeholder every other unknown cell uses and is patched in place once the
  // /api/history fetch lands.
  return `<div class="panel-bio-row">
    <span>${esc(height)}</span><span>${weight}</span><span>${age}</span>
    <span>${esc(college)}</span><span>${exp}</span><span data-bio-draft title="Draft">${draft}</span>
    <span class="panel-bio-games" data-games title="Regular-season games on file">${dash}</span>
  </div>`;
}

// "Snap-share as a thin bar when snap data exists" (Adam) — the compile fills card.snapShare from nflverse's
// snap counts (server/compile/chart.js's snapShares), and it stays null for a man the file has no rows for.
// Guarded on it being a real number, so such a man gets nothing at all rather than a fake zero bar.
// Shared by snapShareHtml and the Game log totals row (D181): both print the same season figure, so the
// fraction-or-percent-already conversion lives in one place rather than twice.
function snapSharePercent(v) {
  if (v == null || !Number.isFinite(Number(v))) return null;
  return Math.max(0, Math.min(100, Math.round(Number(v) <= 1 ? Number(v) * 100 : Number(v))));
}

export function snapShareHtml(card) {
  const pct = snapSharePercent(card.snapShare);
  if (pct == null) return "";
  // D150: a share this app pooled out of the snap counts stands on its own; one it could only average out of
  // the source's per-game percentages says so, here and in the card's tooltip (public/js/cards.js), because
  // which of the two a number is is Adam's own rule.
  const label =
    card.snapShareMethod === "source-mean" ? "Snap share (average of the source's per-game percentages)" : "Snap share";
  return `<div class="panel-snaps">
    <span class="panel-snaps-label">${esc(label)}</span>
    <span class="panel-snaps-bar"><span class="panel-snaps-fill" style="width:${pct}%"></span></span>
    <span class="panel-snaps-pct">${pct}%</span>
  </div>`;
}

// D142 (Adam, 2026-09-17): "ESPN lists him elsewhere can appear in his player card, don't think it's
// necessary to see on the main page." The dashed ring is gone from the cards; the fact is this one muted
// line, in words. Exported so the wording is tested directly — this project has no DOM in its test runner.
//
// The verdict itself is cards.js's espnPlacement, the same rule the rings used — including D137's amendment
// that ESPN's codes are read in ESPN's OWN formation, which is not always the club's. The column this man is
// standing in is found in the compiled TeamView, so the sentence can name what the club charts him as.
const ORDINALS = ["", "first", "second", "third", "fourth", "fifth"];
const ordinal = (n) => (n % 100 >= 11 && n % 100 <= 13 ? `${n}th` : `${n}${["th", "st", "nd", "rd"][n % 10] ?? "th"}`);
function slotHolding(teamView, playerKey) {
  for (const unit of ["OFF", "DEF"]) {
    for (const slot of teamView?.units?.[unit] || []) {
      if ((slot.players || []).some((p) => p.playerKey === playerKey)) return slot;
    }
  }
  return null;
}
export function espnPlacementLine(card, teamView) {
  const slot = card && slotHolding(teamView, card.playerKey);
  if (!slot) return "";
  const v = espnPlacement(card, slot.band, teamView?.scheme, slot.labelSource, espnSchemeOf(teamView));
  if (!v) return "";
  const club = String(slot.label || slot.band || "").toUpperCase();
  const rank = v.rank != null ? ordinal(v.rank) : null;
  // Rank only: ESPN agrees about the position group and differs about where in it he stands, so naming the
  // position twice would read as a contradiction that isn't there.
  if (!v.bandDiffers) {
    const clubRank = v.clubRank != null ? ORDINALS[v.clubRank] || ordinal(v.clubRank) : null;
    return `ESPN ranks him ${rank || "differently"} at ${club}${clubRank ? `; the club lists him ${clubRank}` : ""}.`;
  }
  return `ESPN lists him at ${v.code}${rank ? ` (${rank})` : ""}; the club charts him at ${club}.`;
}
function espnPlacementHtml(card, teamView) {
  const line = espnPlacementLine(card, teamView);
  return line ? `<div class="panel-espn-note">${esc(line)}</div>` : "";
}

function statusBlockHtml(card) {
  const s = card.status;
  const parts = [
    `<div class="panel-status-head">${statusBadge(s)}<span class="panel-roster-desig">${esc(card.rosterDesignation || "")}</span></div>`,
  ];
  const comment = s?.longComment || s?.shortComment;
  if (comment) parts.push(`<div class="panel-status-comment">${esc(comment)}</div>`);
  if (s?.returnDate) parts.push(`<div class="panel-status-return">Expected return: ${esc(s.returnDate)}</div>`);
  // D26: an INACTIVE tag whose game end ESPN never confirmed says so (the shared wording in cards.js).
  const endNote = gameEndNote(s);
  if (endNote) parts.push(`<div class="panel-status-return">${esc(endNote)}</div>`);
  return `<div class="panel-status">${parts.join("")}</div>`;
}

// --- D30 stat-line families ---------------------------------------------------------------------------
// Column definitions as [header, category name, ESPN stat `name`] triples, matching the `name` keys
// server/api/player.js keys every season's `stats` object by (see that file's own comment on why `name`,
// never `label`, is the safe key). category "__missing" marks a D30 column ESPN's per-athlete stats API
// does not expose at all (confirmed live 2026-09-11: no tacklesForLoss/quarterbackHits field anywhere in
// the "defensive" category, and no starts/snap-count category for offensive linemen) — shown as "—" with
// an explanatory note rather than silently substituting a different, mislabeled stat.
// D170 (Adam, 2026-09-23: "important stat"): fumbles lost, every kind ESPN keeps. ESPN has no passing fumble field;
// a quarterback's are filed under rushing, so the rushing + receiving sum is the whole figure for every family.
// Null (a dash) only when neither category has a figure at all.
const FL = [
  "FL",
  (s) => {
    const r = s.stats?.rushing?.rushingFumblesLost?.value,
      c = s.stats?.receiving?.receivingFumblesLost?.value;
    return r == null && c == null ? null : (Number(r) || 0) + (Number(c) || 0);
  },
  "fumblesLost",
];
const STAT_FAMILIES = {
  // D169 (Adam, 2026-09-23): a quarterback's rushing sits on the same line after his passing (CAR = carries).
  QB: [
    ["CMP", "passing", "completions"],
    ["ATT", "passing", "passingAttempts"],
    ["YDS", "passing", "passingYards"],
    ["TD", "passing", "passingTouchdowns"],
    ["INT", "passing", "interceptions"],
    ["RTG", "passing", "QBRating"],
    ["CAR", "rushing", "rushingAttempts"],
    ["R YDS", "rushing", "rushingYards"],
    ["R TD", "rushing", "rushingTouchdowns"],
    FL,
  ],
  RB: [
    ["ATT", "rushing", "rushingAttempts"],
    ["YDS", "rushing", "rushingYards"],
    ["AVG", "rushing", "yardsPerRushAttempt"],
    ["TD", "rushing", "rushingTouchdowns"],
    ["REC", "receiving", "receptions"],
    ["REC YDS", "receiving", "receivingYards"],
    FL,
  ],
  WR_TE: [
    ["TGT", "receiving", "receivingTargets"],
    ["REC", "receiving", "receptions"],
    ["YDS", "receiving", "receivingYards"],
    ["TD", "receiving", "receivingTouchdowns"],
    FL,
  ],
  DL_EDGE: [
    ["TKL", "defensive", "totalTackles"],
    ["SACK", "defensive", "sacks"],
    ["TFL", "__missing", "tacklesForLoss"],
    ["QB HITS", "__missing", "quarterbackHits"],
  ],
  LB: [
    ["TKL", "defensive", "totalTackles"],
    ["SACK", "defensive", "sacks"],
    ["INT", "defensive", "interceptions"],
    ["PD", "defensive", "passesDefended"],
  ],
  DB: [
    ["TKL", "defensive", "totalTackles"],
    ["INT", "defensive", "interceptions"],
    ["PD", "defensive", "passesDefended"],
    ["FF", "defensive", "fumblesForced"],
  ],
  OL: [], // no ESPN category at all for this family — seasonsTableHtml falls back to a Season/Team/GP-only table
};

function stripOrdinal(s) {
  return String(s || "").replace(/\d+$/, "");
}

// Position family is chosen from, in order: the card's Madden position (most canonical, independent of
// scheme/display quirks), then `position`, then `displayLabel` (spec's own fallback order). Known gap:
// a plain "OLB" is ambiguous between a 3-4 edge rusher (D54/D66, wants the DL_EDGE line) and a true 4-3
// off-ball backer, and neither `position` nor `displayLabel` carries scheme context here — this defaults
// ambiguous OLBs to the LB family (tkl/sacks/INT/PD), which still surfaces sack production, just not
// TFL/QB hits (ESPN doesn't expose those at all regardless, see STAT_FAMILIES above).
function statFamily(card) {
  const raw = stripOrdinal(card.rating?.maddenPos || card.position || card.displayLabel || "").toUpperCase();
  if (raw === "QB") return "QB";
  if (raw === "RB" || raw === "HB" || raw === "FB") return "RB";
  if (raw === "WR" || raw === "TE") return "WR_TE";
  if (["LT", "LG", "C", "RG", "RT", "OL", "OT", "G"].includes(raw)) return "OL";
  if (["DT", "DE", "NT", "EDGE", "LE", "RE", "LOLB", "ROLB"].includes(raw)) return "DL_EDGE";
  if (["LB", "MLB", "OLB", "ILB"].includes(raw)) return "LB";
  if (["CB", "S", "FS", "SS", "DB"].includes(raw)) return "DB";
  return null;
}

function statValue(season, cat, name) {
  if (cat === "__missing") return null;
  if (typeof cat === "function") return cat(season); // D170: a summed column (fumbles lost across categories)
  return season.stats?.[cat]?.[name]?.value ?? null;
}

// Adam, 2026-09-18 (with D151): games is a column of its own, right after TEAM, for every stat family - "so a
// season where he played 2 games at 90 percent of snaps reads as the anomaly it is". The figure is OURS, the
// same one the experience chip sums and the snap share is measured over (D115/D147: games he took an offensive
// or defensive snap in, from the history rows), never ESPN's own gamesPlayed, so the chip, the SNAP % column in
// the table above and this column can never disagree. A season the history rows say nothing about shows a dash
// rather than borrowing ESPN's count, and college seasons have no G column at all - our figure is NFL only.
export const gamesBySeason = (seasons) => {
  const m = new Map();
  for (const r of seasons ?? []) {
    const s = Number(r?.season);
    if (Number.isFinite(s) && r?.games != null) m.set(s, r.games);
  }
  return m;
};

// Adam, 2026-09-23 (Andrew Thomas: "didn't play football in '23, '24 or '25???"): ESPN's per-player stats feed
// lists only the seasons a man has a stat line in, so a lineman's table skipped whole seasons he started. The
// table's rows are therefore the UNION of ESPN's seasons and our own history rows (every season he took a snap
// in): a season ESPN has nothing for still gets its row, with the team and the G column from our rows and
// dashes for the stats. Newest first, ESPN's row wins when both exist. Pure (tests/panel.test.mjs).
export function mergeSeasons(espnSeasons, histSeasons) {
  const rows = new Map();
  for (const r of histSeasons ?? []) {
    const s = Number(r?.season);
    if (Number.isFinite(s) && (r?.games ?? 0) > 0)
      rows.set(s, { season: s, teamAbbr: r.team ?? null, stats: {}, fromHistory: true });
  }
  for (const r of espnSeasons ?? []) {
    const s = Number(r?.season);
    if (Number.isFinite(s)) rows.set(s, r);
  }
  return [...rows.values()].sort((a, b) => Number(b.season) - Number(a.season));
}

export function seasonsTableHtml(family, seasons, collegeFallback, games = null) {
  const rows = (seasons || []).slice(0, 10); // D33: ten seasons max
  if (!rows.length)
    return `<div class="panel-stats-empty">No ${collegeFallback ? "college" : "NFL"} season stats on file.</div>`;
  const cols = STAT_FAMILIES[family] || [];
  const showG = !collegeFallback;
  const gHead = showG ? `<th>G</th>` : "";
  const gCell = (s) => (showG ? `<td>${esc(games?.get(Number(s.season)) ?? dash)}</td>` : "");
  if (!cols.length) {
    const body = rows
      .map(
        (s) =>
          `<tr><td>${esc(s.season)}</td><td>${esc(s.teamAbbr || dash)}</td>${showG ? gCell(s) : `<td>${esc(s.games ?? dash)}</td>`}</tr>`,
      )
      .join("");
    return `<table class="panel-stats-table"><thead><tr><th>Season</th><th>Team</th>${showG ? gHead : `<th>GP</th>`}</tr></thead><tbody>${body}</tbody></table>
      <div class="panel-stats-note">ESPN's per-player stats feed does not report starts or snap counts for this position.</div>`;
  }
  const head = `<th>Season</th><th>Team</th>${gHead}${cols.map(([h]) => `<th>${esc(h)}</th>`).join("")}`;
  const body = rows
    .map((s) => {
      const cells = cols.map(([, cat, name]) => `<td>${esc(statValue(s, cat, name) ?? dash)}</td>`).join("");
      return `<tr><td>${esc(s.season)}</td><td>${esc(s.teamAbbr || dash)}</td>${gCell(s)}${cells}</tr>`;
    })
    .join("");
  const note = cols.some(([, cat]) => cat === "__missing")
    ? `<div class="panel-stats-note">ESPN's per-player stats feed does not report tackles-for-loss or QB hits.</div>`
    : "";
  // D169: a quarterback's row carries passing and rushing on one line (12 columns); the wide class tightens
  // the cells so it still fits the panel instead of running off its right edge.
  const wide = cols.length >= 8 ? " panel-stats-wide" : "";
  return `<table class="panel-stats-table${wide}"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>${note}`;
}

// --- D165: the season's game log --------------------------------------------------------------------------
// The second tab of the stats box: one row per club game this season, newest first (the order the card's own
// snap figures read in), from GET /api/gamelog/{abbr} (server/compile/gamelog.js). The headings are the SAME
// ones STAT_FAMILIES prints, each mapped to the nflverse column it reads; a family column nflverse has no
// equivalent for is left out rather than invented (the QB's RTG - nflverse publishes no passer rating). The
// compile stores only non-zero values, so a column missing from a present stats line is a 0. TKL is all three of
// nflverse's tackle counts (solo, with an assist, assists); AVG is the game's rushing yards over its carries.
const col = (c) => (s) => s[c] ?? 0;
const TKL = ["TKL", (s) => (s.def_tackles_solo ?? 0) + (s.def_tackles_with_assist ?? 0) + (s.def_tackle_assists ?? 0)];
// D200: DraftKings points for a fantasy-eligible family (QB, RB/FB, WR_TE), from the game log's own nflverse
// weekly fields mapped onto agg_fantasy.js's dkGamePoints line shape (D194's scoring, shared with the analytics
// app so the two can never disagree). A field the log doesn't carry for this line is 0, same as every other
// game-log column. gameLogTotalsRowHtml special-cases this column (see below): the 300/100-yard bonuses are
// per game, so the total sums each game's own DK figure rather than recomputing off summed season stats.
const dkLine = (s) => ({
  passYds: s.passing_yards ?? 0,
  passTd: s.passing_tds ?? 0,
  int: s.passing_interceptions ?? 0,
  rushYds: s.rushing_yards ?? 0,
  rushTd: s.rushing_tds ?? 0,
  rec: s.receptions ?? 0,
  recYds: s.receiving_yards ?? 0,
  recTd: s.receiving_tds ?? 0,
  fl: s.fumbles_lost_total ?? 0,
});
const DK_COL = ["DK", (s) => dkGamePoints(dkLine(s)).toFixed(1)];
export const GAMELOG_FAMILIES = {
  // A quarterback's catches are rare enough that nflverse's weekly file carries none of note for this family
  // today and no other column already shows receiving here, so D200's "add REC only if the family already
  // shows it" leaves QB's columns as they were, DK appended last.
  QB: [
    ["CMP", col("completions")],
    ["ATT", col("attempts")],
    ["YDS", col("passing_yards")],
    ["TD", col("passing_tds")],
    ["INT", col("passing_interceptions")],
    ["CAR", col("carries")],
    ["R YDS", col("rushing_yards")],
    ["R TD", col("rushing_tds")],
    ["FL", col("fumbles_lost_total")],
    DK_COL,
  ], // D169 rushing, D170 FL, D200 DK
  RB: [
    ["ATT", col("carries")],
    ["YDS", col("rushing_yards")],
    ["AVG", (s) => (s.carries ? (Math.round(((s.rushing_yards ?? 0) / s.carries) * 10) / 10).toFixed(1) : dash)],
    ["TD", col("rushing_tds")],
    ["TGT", col("targets")],
    ["REC", col("receptions")],
    ["REC YDS", col("receiving_yards")],
    ["REC TD", col("receiving_tds")],
    ["FL", col("fumbles_lost_total")],
    DK_COL,
  ], // D200: REC TD (RB can score there), DK; TGT before REC (Adam, 2026-10-28)
  WR_TE: [
    ["TGT", col("targets")],
    ["REC", col("receptions")],
    ["YDS", col("receiving_yards")],
    ["TD", col("receiving_tds")],
    ["CAR", col("carries")],
    ["R YDS", col("rushing_yards")],
    ["R TD", col("rushing_tds")],
    ["FL", col("fumbles_lost_total")],
    DK_COL,
  ], // D200: a WR/TE's occasional carries score too, DK
  DL_EDGE: [TKL, ["SACK", col("def_sacks")], ["TFL", col("def_tackles_for_loss")], ["QB HITS", col("def_qb_hits")]],
  LB: [TKL, ["SACK", col("def_sacks")], ["INT", col("def_interceptions")], ["PD", col("def_pass_defended")]],
  DB: [TKL, ["INT", col("def_interceptions")], ["PD", col("def_pass_defended")], ["FF", col("def_fumbles_forced")]],
  OL: [],
};

// Pure (tests/panel.test.mjs): `entries` is this man's array from the game-log file, or null when the file
// has none for him. Wk / Opp / Snap % always; the family's stat columns after them. A game he did not play
// reads "did not play" across the snap and stat cells (the card prints that game as a 0 with the same words
// in its tooltip, D162). A game he played with no box-score line at all (a lineman, or a man who recorded
// nothing) shows 0s once the stats file has reached that week and dashes before; a snap share nobody stated (a
// blank cell, a man the snap file dropped, a game with another club) is a dash. An away game reads "@LA".
// `club` is the file's own club (nflverse abbreviation, the game-log file's `team`): a game whose entry carries
// `withTeam` was played for another club, and wherever the club changes between two consecutive games a
// full-width "Traded from X to Y" row sits between them (Adam, 2026-09-23: the opponents stay real, the move is
// the signal).
// D181 (Adam, 2026-09-24: totals apply anywhere a figure is broken down by week): a pinned tfoot row sums the
// season's played games. `snapShare` is the card's season snap share ALREADY converted to a percent (by
// snapSharePercent, the same conversion snapShareHtml uses) — this function only prints it, never recomputes
// it, so the total always agrees with the bar above the tab switch. A "did not play" game contributes nothing;
// a trade separator is not a real row (it's drawn between two entries, not one), so it is never summed. Summing
// happens on the raw stats objects and only then are the family's column functions re-run on the sum, which is
// what makes AVG (a weighted per-game rate) come out correct instead of an average-of-averages.
function gameLogTotalsRowHtml(cols, playedRows, snapShare) {
  if (!playedRows.length) return "";
  const sum = {};
  for (const g of playedRows) {
    if (!g.stats) continue;
    for (const [k, v] of Object.entries(g.stats)) sum[k] = (sum[k] ?? 0) + (Number(v) || 0);
  }
  // D200: DK's 300/100-yard bonuses are per game (agg_fantasy.js), so the total is the sum of each played
  // game's own DK figure, never a recompute of the formula against the season's summed stats (which could
  // trip a bonus off a total no single game reached, or hide one a single big game earned).
  const cells = cols
    .map(([h, get]) => {
      if (h === "DK") {
        // Summed unrounded (the column prints each game to one decimal; summing the printed figures drifts).
        const total = playedRows.reduce((s, g) => s + (g.stats ? dkGamePoints(dkLine(g.stats)) || 0 : 0), 0);
        return `<td class="panel-gamelog-dk">${esc(total.toFixed(1))}</td>`;
      }
      return `<td>${esc(get(sum))}</td>`;
    })
    .join("");
  const snapCell = snapShare == null ? dash : esc(snapShare);
  return `<tfoot><tr class="panel-gamelog-total"><td>Total</td><td>${playedRows.length} G</td><td>${snapCell}</td>${cells}</tr></tfoot>`;
}

export function gameLogTableHtml(family, entries, season = null, club = null, snapShare = null) {
  const rows = Array.isArray(entries) ? entries : [];
  if (!rows.length)
    return `<div class="panel-stats-empty">No ${season != null ? `${esc(season)} ` : ""}regular-season games on file yet.</div>`;
  const cols = GAMELOG_FAMILIES[family] || [];
  const head = `<th>Wk</th><th>Opp</th><th>Snap %</th>${cols.map(([h]) => `<th>${esc(h)}</th>`).join("")}`;
  const clubOf = (g) => g.withTeam ?? club;
  const body = rows
    .map((g, i) => {
      const newer = i > 0 ? clubOf(rows[i - 1]) : null;
      const move =
        newer && clubOf(g) && newer !== clubOf(g)
          ? `<tr class="panel-gamelog-trade"><td colspan="${3 + cols.length}">Traded from ${esc(clubOf(g))} to ${esc(newer)}</td></tr>`
          : "";
      const opp = g.opponent ? `${g.away ? "@" : ""}${g.opponent}` : dash;
      const lead = `<td>${esc(g.week)}</td><td>${esc(opp)}</td>`;
      if (g.played === false)
        return `${move}<tr class="panel-gamelog-dnp">${lead}<td colspan="${1 + cols.length}">did not play</td></tr>`;
      const snap = `<td>${g.snapPct == null ? dash : esc(g.snapPct)}</td>`;
      const cells = cols
        .map(
          ([h, get]) =>
            `<td${h === "DK" ? ' class="panel-gamelog-dk"' : ""}>${g.stats ? esc(get(g.stats)) : dash}</td>`,
        )
        .join("");
      return `${move}<tr>${lead}${snap}${cells}</tr>`;
    })
    .join("");
  const totals = gameLogTotalsRowHtml(
    cols,
    rows.filter((g) => g.played !== false),
    snapShare,
  );
  const wide = cols.length >= 8 ? " panel-stats-wide" : ""; // D169: the QB log has eleven columns
  return `<table class="panel-stats-table panel-gamelog-table${wide}"><thead><tr>${head}</tr></thead><tbody>${body}</tbody>${totals}</table>`;
}

// The tab switch. Season stats is the default and is what the box has always shown; the game log is fetched
// the first time its tab is opened for this panel (one file per club, cached by api.js), and a response that
// lands after the panel has moved on to another player is dropped (the same generation counter openPanel uses).
function showStatsTab(asideEl, tab) {
  for (const b of asideEl.querySelectorAll("[data-stats-tab]"))
    b.setAttribute("aria-selected", String(b.dataset.statsTab === tab));
  const stats = asideEl.querySelector("[data-stats]");
  const log = asideEl.querySelector("[data-gamelog]");
  if (!stats || !log) return;
  stats.hidden = tab !== "season";
  log.hidden = tab !== "log";
  const g = asideEl._gameLogReq;
  if (tab !== "log" || !g || g.started) return;
  g.started = true;
  log.innerHTML = `<div class="panel-loading">Loading game log…</div>`;
  // `g.getGameLogFn` lets a caller other than the depth-chart panel supply its own fetch (mountCardData's
  // opts, below) — defaults to this file's own getGameLog so openPanel's behaviour is unchanged.
  (g.getGameLogFn || getGameLog)(g.abbr)
    .then((file) => {
      if (asideEl._panelGen !== g.gen) return;
      log.innerHTML = gameLogTableHtml(
        g.family,
        file?.players?.[g.playerKey] ?? null,
        file?.season ?? g.season,
        file?.team ?? null,
        snapSharePercent(g.snapShare),
      );
    })
    .catch((err) => {
      if (asideEl._panelGen !== g.gen) return;
      g.started = false; // a later click retries
      log.innerHTML = `<div class="panel-error">${esc(
        `Couldn't load the game log${
          err?.message
            ? `: ${String(err.message)
                .replace(/https?:\/\/\S+/g, "")
                .trim()}`
            : ""
        }`,
      )}</div>`;
    });
}

// --- network -------------------------------------------------------------------------------------------
// api.js owns the URL, the error contract and (D67) the live-vs-published rewrite; this is just the name
// the rest of this file already calls.
const fetchPlayer = (espnId) => getPlayer(espnId);

// --- "Stats ↗" link to the separate analytics app (Job 2) -----------------------------------------------
// Most of the roster has no analytics data at all, so the link only appears for a man who is a key in that
// season's players.json ({[gsis]: {name, pos, teams, espnId}} — server/api/analytics.js, GET
// /api/analytics/{season}/players). Fetched once per season and cached here: opening several panels on the
// same team's page must not refetch the whole-league file each time. A failed fetch (offline, a season the
// published snapshot doesn't carry) resolves to null rather than throwing — this decoration shows no link
// rather than a red error over it.
const analyticsPlayersCache = new Map();
function analyticsPlayersFor(season) {
  const key = String(season ?? "");
  if (!analyticsPlayersCache.has(key)) {
    // A failed fetch is not remembered: the next panel tries again rather than losing the link until a reload.
    analyticsPlayersCache.set(
      key,
      getJson(`/api/analytics/${encodeURIComponent(key)}/players`).catch(() => {
        analyticsPlayersCache.delete(key);
        return null;
      }),
    );
  }
  return analyticsPlayersCache.get(key);
}

// The depth-chart playerKey is usually the gsis id already (finding 1's header comment); card.gsisId is the
// explicit field for the rest. Matched against the gsis id's own shape ("00-0012345") so a name-based
// fallback key (D74's "name:DEN:liljordan-humphrey" form) is never sent to the analytics lookup as if it
// were one.
const GSIS_RE = /^00-\d{7}$/;
export const ANALYTICS_PAGE_POS = new Set(["QB", "RB", "FB", "WR", "TE"]); // nflverse labels, what players.json carries
export function analyticsGsisFor(card) {
  if (card?.gsisId) return String(card.gsisId);
  if (card?.playerKey && GSIS_RE.test(String(card.playerKey))) return String(card.playerKey);
  return null;
}

// Patches the hidden placeholder link in place once the season's players file resolves — same pattern as
// fillDraftRound/patchGamesChip. `myGen` ties this to the openPanel() call that started it, so a fetch that
// lands after the aside moved on to a different player never shows the wrong man's link.
async function patchStatsLink(asideEl, myGen, card, season) {
  const gsis = analyticsGsisFor(card);
  if (!gsis) return; // no analytics id on this card at all -> no fetch, placeholder stays hidden
  const players = await analyticsPlayersFor(season);
  if (asideEl._panelGen !== myGen) return; // aside moved on to a different player/team while this was in flight
  if (!players || !(gsis in players)) return; // not in this season's analytics file -> no link
  // The analytics app has a real page only for quarterbacks, backs and receivers; every other position renders a
  // "coming next" stub, so a lineman or defender (who is in the file through snaps and PFR rows) gets no link.
  if (!ANALYTICS_PAGE_POS.has(String(players[gsis]?.pos || "").toUpperCase())) return;
  const el = asideEl.querySelector("[data-stats-link]");
  if (!el) return;
  el.href = `./analytics/#/player/${encodeURIComponent(gsis)}`;
  el.hidden = false;
}

// --- D115: season-stats fetch failure classification ----------------------------------------------------
// "This player has no ESPN stats" is a normal answer, not a bug — the coverage audit already knows ~160
// players (mostly offensive linemen) have no ESPN stats page at all. It reaches getPlayer()'s throw two
// different ways depending which mode api.js is running in, and both need to render the same muted line
// instead of the red error box:
//   - live server: server/api/player.js's 404 handler (added alongside this fix) answers with this exact
//     message when the ESPN bio/stats fetch itself 404s.
//   - published static site (D67): api.js's getPlayer() (~line 88) turns a missing pre-rendered player
//     file into this exact message when isStatic() && the fetch 404s.
// Matched on the exact strings rather than a generic "contains 404" check so a real 404 elsewhere (a
// malformed URL, a broken proxy) still reads as a genuine error, not a shrug.
const NO_STATS_MESSAGES = new Set([
  "no ESPN season stats on file for this player",
  "season stats are not part of this published snapshot",
]);

// One muted line, worded for the family: the OL family (D30's STAT_FAMILIES) never has an ESPN stats
// category at all (see STAT_FAMILIES's own "OL: []" comment above), so its wording says that outright
// instead of implying this one lineman is somehow unusual.
function noStatsMessage(family) {
  return family === "OL" ? "ESPN keeps no season stats for linemen." : "No ESPN season stats for this player.";
}

// Real failures (network error, 5xx, malformed JSON) still get the red error box, but as one short line:
// a bare ESPN URL in the message reads like a crash even when it's just one player missing a page, so any
// URL is stripped out; what's left (a status code, "network down", etc.) is still useful on its own.
function shortErrorMessage(err) {
  const msg = String(err?.message ?? "")
    .replace(/https?:\/\/\S+/g, "")
    .trim();
  return `Couldn't load season stats${msg ? `: ${msg}` : ""}`;
}

// Pure classifier so the fetch/render code below (and the tests) share one place that decides muted-note
// vs. red-error — exported for tests/panel.test.mjs, which has no DOM available to exercise the real
// openPanel() catch handler through.
export function classifyStatsError(err, family) {
  const message = String(err?.message ?? "");
  if (NO_STATS_MESSAGES.has(message)) return { muted: true, text: noStatsMessage(family) };
  return { muted: false, text: shortErrorMessage(err) };
}

// --- close/back behaviour (finding 2) -------------------------------------------------------------------
// HashChangeEvent.oldURL/newURL are computed by the browser itself, so this is race-free regardless of
// what order other modules' own hashchange listeners run in — no dependency on team.js's own routing code.
let lastOldHash = null;
if (typeof window !== "undefined") {
  window.addEventListener("hashchange", (e) => {
    try {
      lastOldHash = new URL(e.oldURL).hash;
    } catch {
      lastOldHash = null;
    }
  });
}

// Bug 3 (Adam): the panel can open from ANY page that draws a clickable card — the whole-team page,
// offense/defense side views (D72/D75's shared field-plus-aside shell), a position-group page, a matchup
// page (either team's half), even the landing page — and the × / Escape must return to THAT page, not
// always the whole-team page. A "page" hash is anything that is not itself a /player/ sub-route: two
// player routes can appear back to back when the panel is already open and the man clicks a DIFFERENT
// player's card without closing it first (main.js's openPlayerPanel/keepView keeps the same aside alive
// for that navigation), and that in-between player hash must never overwrite the real origin.
// Pure and exported so the origin choice is testable without a DOM (tests/panel.test.mjs).
const PLAYER_ROUTE = /\/player\//;
export function originFor(lastHash, previousOrigin, abbr) {
  if (typeof lastHash === "string" && lastHash && !PLAYER_ROUTE.test(lastHash)) return lastHash;
  return previousOrigin || `#/team/${abbr}`;
}

function navigateAwayFromPlayer(asideEl) {
  const abbr = asideEl.dataset.teamAbbr || "";
  // originHash is the page the panel actually opened from — set by openPanel below via originFor(); a
  // direct link or an unrecognized origin still falls back to the whole-team page, same as before.
  const origin = asideEl.dataset.originHash || `#/team/${abbr}`;
  // history.back() is only correct when the immediately-preceding history entry IS that origin (the
  // ordinary case: he clicked a card and the panel opened right on top of it) — openPanel sets this flag
  // by comparing lastOldHash to the chosen origin, so a player-to-player hop in between (where back()
  // would land on the wrong player, not the origin page) falls through to setting the hash directly.
  if (asideEl.dataset.cameFromTeamRoute === "true" && history.length > 1) history.back();
  else location.hash = origin;
}

// The Season stats / Game log tab click, split out of the close/back handler below so mountCardData can wire
// it on its own (a container with no close button and no Escape-to-origin behaviour — the analytics player
// page's card block) without pulling in navigateAwayFromPlayer's aside-only chrome. Wired once per container
// (a fresh element each render, so "once" means once per render, not once ever), same as before.
function wireStatsTabsOnce(containerEl) {
  if (containerEl.dataset.statsTabsWired === "true") return;
  containerEl.dataset.statsTabsWired = "true";
  containerEl.addEventListener("click", (e) => {
    const tab = e.target.closest("[data-stats-tab]");
    if (tab) showStatsTab(containerEl, tab.dataset.statsTab);
  });
}

// Escape and the close button both call this; wired once per aside element (a fresh <aside> is created
// each time team.js re-renders a team page, so "once" means once per team-page render, not once ever).
function wireCloseHandlersOnce(asideEl) {
  if (asideEl.dataset.panelWired === "true") return;
  asideEl.dataset.panelWired = "true";
  wireStatsTabsOnce(asideEl);
  asideEl.addEventListener("click", (e) => {
    if (e.target.closest(".panel-close")) navigateAwayFromPlayer(asideEl);
  });
  // The listener sits on the document, so it outlives this aside when the page re-renders: once the aside has
  // left the page it removes itself, and a stale aside can never fire history.back() from a later page.
  const onKey = (e) => {
    if (!asideEl.isConnected) {
      document.removeEventListener("keydown", onKey);
      return;
    }
    if (e.key === "Escape" && !asideEl.hidden) navigateAwayFromPlayer(asideEl);
  };
  document.addEventListener("keydown", onKey);
}

function fillDraftRound(asideEl, apiDraft) {
  if (!apiDraft || apiDraft.round == null) return;
  const el = asideEl.querySelector("[data-bio-draft]");
  if (el) el.textContent = draftLine(apiDraft);
}

// --- D115/D147: game-experience chip ------------------------------------------------------------------
// Pure summarizer over the /api/history/{abbr}/{playerKey} `seasons` rows (server/history/index.js's
// buildHistory: nine completed seasons plus D87's current-season row, each carrying a `games` number, null
// when that year has no data on file). Exported for tests/panel.test.mjs, which has no DOM to drive the real
// fetch through.
// D147 (Adam, 2026-09-17; amends D115): "I don't really care about starts just show me game experience." The
// chip is games and nothing else. The API rows still carry a per-season `starts` figure for any other reader;
// this summarizer no longer looks at it, so a season whose starts are unknown - which is every season since
// nflverse switched to the daily depth-chart format in 2025 - no longer changes what the chip says.
// A row with no games number is skipped entirely: it contributes to neither the total nor the season span
// printed in the tooltip.
export function gamesChipData(seasons) {
  const rows = Array.isArray(seasons) ? seasons : [];
  let games = 0,
    minSeason = null,
    maxSeason = null;
  for (const r of rows) {
    if (!r || r.games == null) continue;
    games += Number(r.games) || 0;
    const s = Number(r.season);
    if (Number.isFinite(s)) {
      minSeason = minSeason == null ? s : Math.min(minSeason, s);
      maxSeason = maxSeason == null ? s : Math.max(maxSeason, s);
    }
  }
  const span = minSeason == null ? "" : minSeason === maxSeason ? `, ${minSeason}` : `, ${minSeason}–${maxSeason}`;
  // "1 game", not "1 games": with this season counted (D147), every rookie in the league reads exactly 1
  // after week one, which is the case this chip was reported broken for.
  return { text: `${games} game${games === 1 ? "" : "s"}`, title: `Regular-season games on file${span}` };
}

// The games chip reads the same /api/history request the season table does (history.js's historyRequest,
// made once in mountCardData). Returns [] (not a throw) for the deliberate "no prior NFL seasons on record"
// 404 — a rookie's honest chip is "0 games", not an error.
async function fetchGamesSeasons(request) {
  if (!request.team || !request.key) return [];
  const { ok, status, body } = await request.response;
  if (status === 404 && body?.error?.code === "no_history") return [];
  if (!ok) throw new Error(body?.error?.message || `${status} /api/history`);
  return body?.seasons || [];
}

// Patches the placeholder dash in place once the history fetch resolves — same pattern as fillDraftRound
// above and as history.js's own strip/table (the header can render before any network response lands).
function patchGamesChip(asideEl, data) {
  const el = asideEl.querySelector("[data-games]");
  if (!el) return; // the aside moved on to a different player/team while this fetch was in flight
  el.textContent = data.text;
  el.title = data.title;
}

// `histSeasons` is the /api/history rows the games chip already fetched (see openPanel): the G column's
// figures. The two fetches land in either order, so whichever arrives second re-renders the table.
export function renderStats(asideEl, data, family, histSeasons = null) {
  const box = asideEl.querySelector("[data-stats]");
  if (!box) return; // the aside moved on to a different player/team while this fetch was in flight
  const useCollege =
    (!data.seasons || data.seasons.length === 0) &&
    Array.isArray(data.collegeSeasons) &&
    data.collegeSeasons.length > 0;
  const seasons = useCollege ? data.collegeSeasons : data.seasons || [];
  const staleNote = data.stale
    ? `<div class="panel-stats-note">Showing cached data from ${esc(new Date(data.fetchedAt).toLocaleString())} — live refresh failed.</div>`
    : "";
  // D165: the "Season stats" tab above the box names it now; only the college fallback still needs saying.
  const heading = useCollege ? `<div class="panel-stats-heading">College season stats</div>` : "";
  const rows = useCollege ? seasons : mergeSeasons(seasons, histSeasons);
  box.innerHTML = staleNote + heading + seasonsTableHtml(family, rows, useCollege, gamesBySeason(histSeasons));
}

// --- public API ------------------------------------------------------------------------------------------
// D209 part (2): the depth-chart card's own content, split out of panelShellHtml so the analytics player page
// can draw the SAME markup above its own sections (public/analytics/js/views/player.js / views/qbplayer.js),
// never a copy. Everything here is unchanged from what panelShellHtml used to build inline — this is a pure
// extraction, proven byte-for-byte identical by tests/panel.test.mjs — panelShellHtml below just wraps it in
// the aside's own chrome (the team-coloured box and the close button), which stays there for the depth-chart
// panel only.
export function cardBodyHtml(card, season, teamMeta, teamView = null) {
  const wordmark = teamMeta?.wordmarkUrl
    ? `<img class="panel-wordmark" src="${esc(teamMeta.wordmarkUrl)}" alt="${esc(teamMeta.abbr || "")}">`
    : "";
  return `<div class="panel-head">
      <span class="panel-headshot-backdrop">${headshotHtml(card, 88)}</span>
      ${gradeBoxHtml(card.rating, season, card)}
      <div class="panel-head-main">
        <div class="panel-name">${esc(card.name)} <span class="panel-number">#${esc(card.number ?? dash)}</span></div>
        <div class="panel-label">${esc(card.displayLabel || card.position || "")}</div>
        <a class="panel-stats-link" data-stats-link href="#" title="Open this player in NFL Analytics" hidden>Stats →</a>
        ${wordmark}
      </div>
    </div>
    ${bioRowHtml(card)}
    ${snapShareHtml(card)}
    ${statusBlockHtml(card)}
    ${espnPlacementHtml(card, teamView)}
    <div class="panel-position-line" data-history>history loading…</div>
    ${statsBoxHtml(card)}`;
}

// Exported so tests/panel.test.mjs can prove this shell really wraps cardBodyHtml's own output (never a
// second copy of it) without needing a DOM.
export function panelShellHtml(card, season, teamMeta, teamView = null) {
  return `<div class="panel-inner" style="--team-primary:${esc(teamMeta?.colourPrimary || "#333")};--team-secondary:${esc(teamMeta?.colourSecondary || "#777")}">
    <button type="button" class="panel-close" aria-label="Close player panel">&times;</button>
    ${cardBodyHtml(card, season, teamMeta, teamView)}
  </div>`;
}

// D165: the stats box is two tabs, "Season stats" (the ESPN table, the default) and "Game log". Exported for
// tests/panel.test.mjs. A man with no ESPN id has no season table to load (finding 1), so that tab says so.
export function statsBoxHtml(card) {
  const season = card?.espnId
    ? `<div class="panel-loading">Loading season stats…</div>`
    : `<div class="panel-stats-empty">No ESPN season stats for this player.</div>`;
  return `<div class="panel-stats-box">
      <div class="panel-tabs" role="tablist">
        <button type="button" class="panel-tab" role="tab" aria-selected="true" data-stats-tab="season">Season stats</button>
        <button type="button" class="panel-tab" role="tab" aria-selected="false" data-stats-tab="log">Game log</button>
      </div>
      <div class="panel-stats" data-stats>${season}</div>
      <div class="panel-gamelog" data-gamelog hidden></div>
    </div>`;
}

// D209 part (2): mounts everything cardBodyHtml's markup needs once it is already in the DOM under
// `containerEl` — the season-history block (history.js's renderHistory), the games-experience chip, the ESPN
// season-stats/game-log fetches and the draft-round patch. Split out of openPanel so the analytics player
// page can draw the SAME card content above its own sections (public/analytics/js/views/player.js and
// views/qbplayer.js) without duplicating any of this wiring — openPanel below is now a thin wrapper that adds
// the aside-only chrome (origin tracking, the close button, Escape) around this.
// `containerEl` owns its own generation counter (containerEl._panelGen, the same field openPanel always used)
// so a container reused for a different player later voids any fetch still in flight from this call.
// opts:
//   statsLink (default true) — patch in the depth-chart panel's own "Stats ↗" link to the analytics page.
//     The analytics page passes false: it IS that destination, so the link would point at itself.
//   fetchPlayerFn / getHistoryFn / getGameLogFn — override the network calls this file's own api.js normally
//     makes. api.js's own calls already resolve from any page depth (its static-mode paths anchor to the
//     SITE ROOT from api.js's own module address, D209 🔵 fix round) — the analytics app passes its own
//     data.js loaders here for CACHING, not path resolution: a card mounted for a player it has already
//     fetched this page load costs no second request (data.js's loadPlayerStats/loadPlayerHistory; getGameLog
//     already caches per club inside api.js itself). Default to this file's own fetchPlayer/getHistory/
//     getGameLog, so openPanel's behaviour is unchanged.
export function mountCardData(
  containerEl,
  card,
  teamView,
  teamMeta,
  { statsLink = true, fetchPlayerFn = fetchPlayer, getHistoryFn = getHistory, getGameLogFn = getGameLog } = {},
) {
  if (!containerEl || !card) return;
  const myGen = (containerEl._panelGen = (containerEl._panelGen || 0) + 1);
  const abbr = teamMeta?.abbr || teamView?.abbr || "";

  wireStatsTabsOnce(containerEl);
  const historyReq = historyRequest(card, abbr, getHistoryFn); // one fetch for the season table and the games chip
  {
    const h = containerEl.querySelector("[data-history]");
    if (h) renderHistory(h, card, teamMeta, { request: historyReq });
  }
  if (statsLink) patchStatsLink(containerEl, myGen, card, teamView?.season); // Job 2: shows itself only if this man has analytics data

  // D115: independent of the ESPN-bio fetch below (gated on card.espnId) — the games count comes from
  // gsis/pfr/name matching against nflverse history, not from ESPN, so this runs even for the small number
  // of players with no ESPN id on file.
  // The two fetches below feed each other: the history rows are the G column of the ESPN stats table (Adam,
  // 2026-09-18), and they land in either order. Each stores what it got and re-renders the table if the other
  // is already in. Both are cleared first, so a container opened on a second player never shows the first one's.
  const family = statFamily(card);
  containerEl._histSeasons = null;
  containerEl._espnStats = null;
  // D165: what the Game log tab fetches when it is first opened (showStatsTab); gen ties it to this opening.
  containerEl._gameLogReq = {
    gen: myGen,
    abbr,
    playerKey: String(card.playerKey ?? ""),
    family,
    season: teamView?.season ?? null,
    snapShare: card.snapShare ?? null,
    started: false,
    getGameLogFn,
  };

  fetchGamesSeasons(historyReq)
    .then((seasons) => {
      if (containerEl._panelGen !== myGen) return;
      patchGamesChip(containerEl, gamesChipData(seasons));
      containerEl._histSeasons = seasons;
      if (containerEl._espnStats) renderStats(containerEl, containerEl._espnStats, family, seasons);
    })
    // The chip keeps its dash and says why on hover; the history block above shows the same failure in full.
    .catch((err) => {
      if (containerEl._panelGen === myGen)
        patchGamesChip(containerEl, {
          text: dash,
          title: `Games unavailable: ${err?.message || "history request failed"}`,
        });
    });

  if (!card.espnId) return; // finding 1: no ESPN id on file -> card-only panel, no fetch, no error state

  fetchPlayerFn(card.espnId)
    .then((data) => {
      if (containerEl._panelGen !== myGen) return; // superseded by a later mountCardData() call
      containerEl._espnStats = data;
      renderStats(containerEl, data, family, containerEl._histSeasons);
      fillDraftRound(containerEl, data.bio?.draft);
    })
    .catch((err) => {
      if (containerEl._panelGen !== myGen) return;
      const box = containerEl.querySelector("[data-stats]");
      if (!box) return;
      const { muted, text } = classifyStatsError(err, family);
      box.innerHTML = `<div class="${muted ? "panel-stats-note" : "panel-error"}">${esc(text)}</div>`;
    });
}

// openPanel(asideEl, card, teamView, teamMeta): fills and shows the aside for one player. `card` is the
// already-resolved PlayerCard from the in-memory TeamView (team.js's job — see file header); `teamView` is
// the whole compiled TeamView (used here only for its `season`); `teamMeta` is the team registry entry
// (colours/wordmark/abbr). Safe to call repeatedly on the same aside for a different player — any
// still-in-flight fetch from a previous call is ignored when it resolves (mountCardData's own generation
// counter).
export function openPanel(asideEl, card, teamView, teamMeta) {
  if (!asideEl || !card) return;
  wireCloseHandlersOnce(asideEl);
  const abbr = teamMeta?.abbr || teamView?.abbr || "";
  asideEl.dataset.teamAbbr = abbr;
  const origin = originFor(lastOldHash, asideEl.dataset.originHash, abbr);
  asideEl.dataset.originHash = origin;
  asideEl.dataset.cameFromTeamRoute = String(lastOldHash === origin);

  asideEl.hidden = false;
  asideEl.innerHTML = panelShellHtml(card, teamView?.season, teamMeta, teamView);
  mountCardData(asideEl, card, teamView, teamMeta);
}
