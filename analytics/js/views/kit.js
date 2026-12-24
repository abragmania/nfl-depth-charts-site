// The player-page kit (D193 re-cut, B3 increment 5; PROJECT.md "Analytics re-cut and team grid — the plan",
// section A and B3). Every re-cut player page (QB, RB, Receivers - increments 6 and 7a) draws its layers with
// these builders instead of hand-rolling markup, so the layers look identical across positions: (1) HEADLINE,
// compact large-type tiles, each carrying the league figure and his league rank; (2) FANTASY BAND (Adam's third-
// draft call): one section among equals, not the whole page - ONE compact chart (DK points per week as bars,
// with up to two participation shares - opportunity/target share for a back, target/air-yards share for a
// receiver - overlaid as thin lines on a right-hand 0-100% scale), a compact game log table (one row per game, a
// totals row, cross-season grouping with a season header and a per-season + grand total when the window spans
// more than one season, a per-column heat tint by tier against a caller-supplied cuts reference so a season of
// rows reads as a quiet heat strip down the tinted columns), then the Opportunity tiles; (3) a PASSING (purple)
// or RUSHING (gold) phaseBlock, front tiles up top and a narrow tinted side column
// for the rest, with room below for the zone field the pages already draw; (4) a VARIANCE strip, his rate beside
// the league's, marked above/below in a neutral colour, never good/bad; (5) a small Madden foot.
//
// PURE STRING BUILDERS ONLY: no DOM access, no computed figures - every number, label, rank and tier arrives
// already worked out by the calling page's agg_*.js. Every plain-text field is HTML-escaped here; the spots that
// take ready-made HTML (`body` in phaseBlock, `html` in maddenFoot) are passed through unescaped by design, the
// same convention every other analytics view file uses for its own assembled fragments. The one exception is
// geometry math for laying out the fantasy chart (column widths, bar heights, line points) - that is rendering,
// not football logic, the same kind of math oppRow's bar-fill percentage already does.
//
// The fantasy chart is its OWN SVG string built here, not charts/bars.js's weeklyStrips - that renderer draws
// bars only, one measure per row, and has no notion of a second 0-100% line overlay; teaching it one for this
// single caller would be more invasive than just drawing the (much simpler, single-row) chart this band needs.
// charts/bars.js is untouched by this file as of this draft.

import { displayed } from "../agg_grid.js?v=05c1abc9de";
import { svgSize } from "../../../js/rempx.js?v=05c1abc9de";
import { snapMethodNote } from "../agg.js?v=05c1abc9de";

export const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );

// A tier string is only ever used inside a class="" attribute, so it is restricted to word characters rather than
// merely escaped - anything else (an accidental quote, say) is dropped rather than risking a broken attribute.
const tierClass = (tier) => (tier && /^[a-zA-Z0-9_-]+$/.test(String(tier)) ? ` t-${tier}` : "");
const titleAttr = (title) => (title ? ` title="${esc(title)}"` : "");
const has = (v) => v !== null && v !== undefined && v !== "";

// tileData: the one shape every tile-taking builder below expects ({ label, value, lg, rank, rankOf, sub, tier,
// title }, plus oppRow's own `share`/`bar`/`lgBar`). Pages may build the plain object themselves; this just fills
// in the blanks so a page can pass only the fields it has. Never computes anything, never touches HTML.
// rank/rankOf: his league rank beside the league figure ("lg 812 · 4th of 68 RBs") - both pre-formatted strings
// the caller already worked out ("4th", "68 RBs"); kit.js only ever joins and escapes them.
export function tileData({
  label = "",
  value = "",
  lg = null,
  rank = null,
  rankOf = null,
  sub = null,
  tier = null,
  title = null,
  share = false,
  bar = null,
  lgBar = null,
  href = null,
} = {}) {
  return { label, value, lg, rank, rankOf, sub, tier, title, share, bar, lgBar, href };
}

// D225b: a tile that carries an href (a player page's ranking link to his leaderboard; the club page's D206 tiles) is
// wrapped in the same .an-tile-link the club page uses (display:contents, so the tile's own layout is untouched).
const tileLink = (d, body) => (d.href ? `<a class="an-tile-link" href="${esc(d.href)}">${body}</a>` : body);

// The "lg 812 · 4th of 68 RBs" line shared by headlineRow and oppRow: lg alone, rank alone, or both joined by " · ".
function lgRankEm(cls, d) {
  const parts = [];
  if (has(d.lg)) parts.push(`lg ${esc(d.lg)}`);
  // The rank rides in its own span so the stylesheet can print it a notch brighter than the league figure (👁 fix
  // round: the rank is what Adam asked for).
  if (has(d.rank))
    parts.push(`<span class="an-rc-rank">${has(d.rankOf) ? `${esc(d.rank)} of ${esc(d.rankOf)}` : esc(d.rank)}</span>`);
  // The separator is its own span so a block that prints the rank on a second line (the line blocks) can hide it.
  return parts.length ? `<em class="${cls}">${parts.join(`<span class="an-rc-sep"> · </span>`)}</em>` : "";
}

// ---- (1) HEADLINE: compact large-type tiles, each with the league figure and his league rank -------------------
export function headlineRow(tiles = []) {
  const items = (tiles || [])
    .map((t) => {
      const d = tileData(t);
      return tileLink(
        d,
        `<div class="an-rc-htile${tierClass(d.tier)}"${titleAttr(d.title)}>` +
          `<span class="an-rc-label">${esc(d.label)}</span>` +
          `<b class="an-rc-val">${esc(d.value)}</b>` +
          lgRankEm("an-rc-lg", d) +
          (d.sub ? `<div class="an-rc-sub">${esc(d.sub)}</div>` : "") +
          `</div>`,
      );
    })
    .join("");
  return `<div class="an-rc-headline">${items}</div>`;
}

// ---- OPPORTUNITY tiles: count tiles plain, share tiles carry a bar + league tick --------------------------------
// Lives inside fantasyBand, under the game log (Adam's third-draft call). oppRow itself is unchanged - a page may
// still call it standalone.
export function oppRow(tiles = []) {
  const items = (tiles || [])
    .map((t) => {
      const d = tileData(t);
      const kind = d.share ? "share" : "count";
      const bar = d.share
        ? `<div class="an-rc-obar">` +
          `<i class="an-rc-ofill" style="width:${pctOf(d.bar)}%"></i>` +
          (has(d.lgBar) && Number.isFinite(+d.lgBar)
            ? `<i class="an-rc-otick" style="left:${pctOf(d.lgBar)}%"></i>`
            : "") +
          `</div>`
        : "";
      return tileLink(
        d,
        `<div class="an-rc-otile ${kind}${tierClass(d.tier)}"${titleAttr(d.title)}>` +
          `<span class="an-rc-olabel">${esc(d.label)}</span>` +
          `<b class="an-rc-oval">${esc(d.value)}</b>` +
          lgRankEm("an-rc-olg", d) +
          bar +
          (d.sub ? `<div class="an-rc-osub">${esc(d.sub)}</div>` : "") +
          `</div>`,
      );
    })
    .join("");
  return `<div class="an-rc-opp"><div class="an-rc-opph">Opportunity</div><div class="an-rc-opprow">${items}</div></div>`;
}
// A share/lgBar/overlay fraction (0..1) clamped to a percentage; anything non-numeric reads as 0, never "NaN%".
function pctOf(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.round(Math.max(0, Math.min(100, n * 100)) * 100) / 100;
}

// ---- the fantasy chart: DK points (bars) + up to two 0-100% share lines overlaid, columns filling `fit` --------
// weekRows: [{ key, wk, opp, season, pts, shares:[n0|null, n1|null], note: null|"bye"|"dnp" }] (chart-only fields;
// the game log table below reads its own `cells` off the same row objects). shareLabels: [label0, label1] - a
// falsy entry skips that line and its legend entry entirely (a receiver with only one relevant share still works).
const OV_CLASS = ["an-rc-ov1", "an-rc-ov2"];
// ovScale (increment 6, additive; absent = the 0-100% scale above, as before): { max, top, bottom } puts the
// overlay lines on a COUNT scale instead - a value v sits at v / max of the plot height (clamped), and the right-hand
// axis prints `top` and `bottom` (pre-formatted, e.g. "40" and "0") in place of "100%" and "0%". The QB page uses it
// for pass attempts and carries per week; a share caller simply omits it.
function fanChartSvg(
  weekRows,
  shareLabels,
  { fit = null, label = "DK points", totalText = "", avg = null, avgText = "", scale = null, ovScale = null } = {},
) {
  const ovMax = ovScale && Number(ovScale.max) > 0 ? Number(ovScale.max) : null;
  const ovFrac = (v) => (ovMax ? Number(v) / ovMax : v);
  // sh is the plot height alone: about the size of today's week-by-week card (Adam, third draft: the band is one
  // section among equals, not the whole page), plus top0/week-label margins bring the whole SVG to ~200px tall.
  const n = weekRows.length;
  // Two seasons AND a share legend (increment 6 nit): the legend takes its own line at the top and the season names
  // drop to a second line under it, so neither overprints the other; a one-season chart keeps the old geometry.
  const multi = n > 0 && weekRows[0].season !== weekRows[n - 1].season;
  const stack = multi && (shareLabels || []).slice(0, 2).some(Boolean);
  const lw = 150,
    rw = 92,
    top0 = stack ? 34 : 20,
    sh = 114;
  const seasonY = stack ? 27 : 11,
    legendY = 12;
  let bw = 40,
    gap = 10;
  // Fourth draft (Adam: "you don't have to fill up all the space"): the chart no longer stretches to the band's
  // full width. Each week still gets an even share of `fit`, but that share is capped at maxCell (~120px) so five
  // weeks in a wide band don't turn into five giant columns - when the natural share is under the cap nothing
  // changes from before; when it's over, the chart simply ends short of the band's edge, legend and all (the
  // legend sits at the chart's own right edge, x = W - rw, so it moves in with it).
  const maxCell = 120;
  if (fit && n > 0) {
    const cell = Math.min(maxCell, (fit - lw - rw) / n);
    bw = Math.max(18, Math.min(90, cell * 0.72));
    gap = Math.max(gap, cell - bw);
  }
  const W = lw + n * (bw + gap) + rw;
  const H = top0 + sh + 16 + 30;
  const x = (i) => lw + i * (bw + gap);
  const maxPts = Math.max(scale || 0, ...weekRows.map((w) => w.pts || 0)) * 1.05 || 10;
  const yFor = (v) => top0 + sh - Math.min(1, Math.max(0, v) / maxPts) * (sh - 14);
  let g = "";
  // Season divider(s) and season names across the top (only prints when the rows actually span more than one).
  let segStart = 0;
  for (let i = 1; i <= n; i++) {
    if (i === n || weekRows[i].season !== weekRows[i - 1].season) {
      if (multi)
        g += `<text class="an-wb-season" x="${x(segStart)}" y="${seasonY}">${esc(weekRows[segStart].season)}</text>`;
      if (i < n) {
        const dx = x(i) - gap / 2;
        g += `<line class="an-wb-div" x1="${dx}" x2="${dx}" y1="2" y2="${H - 2}"/>`;
      }
      segStart = i;
    }
  }
  g +=
    `<text class="an-wb-lab" x="0" y="${top0 + sh / 2 - 4}">${esc(label)}</text>` +
    `<text class="an-wb-tot" x="0" y="${top0 + sh / 2 + 13}">${esc(totalText)}</text>` +
    `<line class="an-wb-base" x1="${lw - 5}" x2="${W - rw + 5}" y1="${top0 + sh}" y2="${top0 + sh}"/>`;
  // The bar value labels are collected and drawn AFTER the overlay lines (increment 6 nit), so a share line never
  // crosses over a label; the stylesheet gives them a thin dark halo. A halo alone still lets a line show between the
  // glyphs (👁 fix round: Goff W2 "32.8", Bijan W2 "11.1"), so a label whose text box sits on the league line or on
  // an overlay line's point at that week is lifted to just above it (repeated, so it clears a second line too).
  const ovY = (shareLabels || []).slice(0, 2).map((lbl, si) =>
    weekRows.map((w) => {
      const v = w.shares?.[si];
      return lbl && has(v) ? top0 + sh - Math.max(0, Math.min(1, ovFrac(v))) * sh : null;
    }),
  );
  const avgY = has(avg) ? yFor(avg) : null;
  const labelY = (i, y0) => {
    const obs = [];
    if (avgY !== null) obs.push([avgY, 1.5]);
    for (const col of ovY) if (col[i] !== null) obs.push([col[i], 4]);
    let y = y0,
      first = null;
    for (let pass = 0; pass < 4; pass++) {
      const hit = obs.filter(([oy, pad]) => oy > y - 10 - pad && oy < y + 3 + pad).sort((a, b) => a[0] - b[0])[0];
      if (!hit) break;
      first = first || hit;
      y = hit[0] - hit[1] - 4;
    }
    // Lifted into the legend and season-name lines above the plot: it goes just under the line instead.
    return y >= top0 + 5 || !first ? y : first[0] + first[1] + 12;
  };
  let vals = "";
  weekRows.forEach((w, i) => {
    const bx = x(i);
    if (w.note === "bye") g += `<text class="an-wb-na" x="${bx + bw / 2}" y="${top0 + sh - 4}">BYE</text>`;
    else if (w.note === "dnp") g += `<text class="an-wb-dnp" x="${bx + bw / 2}" y="${top0 + sh - 4}">DNP</text>`;
    else if (has(w.pts)) {
      const h = Math.max(1.5, top0 + sh - yFor(w.pts));
      g += `<rect class="an-wb-bar" x="${bx}" y="${(top0 + sh - h).toFixed(1)}" width="${bw}" height="${h.toFixed(1)}" rx="3"/>`;
      vals += `<text class="an-wb-val" x="${bx + bw / 2}" y="${labelY(i, top0 + sh - h - 4).toFixed(1)}">${(+w.pts).toFixed(1)}</text>`;
    }
    g +=
      `<text class="an-wb-wk" x="${bx + bw / 2}" y="${H - 16}">${esc(w.wk)}</text>` +
      `<text class="an-wb-opp" x="${bx + bw / 2}" y="${H - 3}">${esc(w.opp || "")}</text>`;
  });
  if (has(avg)) {
    const ay = yFor(avg).toFixed(1);
    g += `<line class="an-wb-avg" x1="${lw - 5}" x2="${W - rw + 5}" y1="${ay}" y2="${ay}"/><text class="an-wb-avglab" x="${W - rw + 9}" y="${+ay + 3.5}">${esc(avgText)}</text>`;
  }
  // Up to two overlay lines, each on the full sh height as its own 0-100% scale (independent of the bars' scale).
  (shareLabels || []).slice(0, 2).forEach((lbl, si) => {
    if (!lbl) return;
    const pts = weekRows
      .map((w, i) => {
        const v = w.shares?.[si];
        return has(v) ? [x(i) + bw / 2, top0 + sh - Math.max(0, Math.min(1, ovFrac(v))) * sh] : null;
      })
      .filter(Boolean);
    if (!pts.length) return;
    g += `<polyline class="an-rc-ovline ${OV_CLASS[si]}" points="${pts.map((p) => p[0].toFixed(1) + "," + p[1].toFixed(1)).join(" ")}"/>`;
    pts.forEach(([px, py]) => {
      g += `<circle class="an-rc-ovdot ${OV_CLASS[si]}" cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="3"/>`;
    });
  });
  g += vals;
  g +=
    `<text class="an-rc-ovaxis" x="${W - rw + 9}" y="${top0 + 4}">${ovMax ? esc(ovScale.top ?? "") : "100%"}</text>` +
    `<text class="an-rc-ovaxis" x="${W - rw + 9}" y="${top0 + sh}">${ovMax ? esc(ovScale.bottom ?? "") : "0%"}</text>`;
  const legend = (shareLabels || [])
    .slice(0, 2)
    .map((lbl, si) => (lbl ? `<tspan class="${OV_CLASS[si]}">— </tspan>${esc(lbl)}` : ""))
    .filter(Boolean);
  if (legend.length)
    g += `<text class="an-rc-ovlegend" x="${W - rw}" y="${legendY}" text-anchor="end">${legend.join("   ")}</text>`;
  weekRows.forEach((w, i) => {
    const bx = x(i);
    const tip = [
      `${w.wk}${w.opp ? (w.note === "bye" ? "" : String(w.opp).startsWith("@") ? " " + w.opp : " vs " + w.opp) : ""}`,
      w.note === "bye" ? "Bye" : w.note === "dnp" ? "Did not play" : `DK: ${has(w.pts) ? (+w.pts).toFixed(1) : "–"}`,
    ].join("\n");
    g += `<rect class="an-wb-hit" data-key="${esc(w.key)}" x="${bx - gap / 2}" y="${top0 - 6}" width="${bw + gap}" height="${H - top0 - 2}" rx="4"><title>${esc(tip)}</title></rect>`;
  });
  return `<svg class="an-wbars an-wbars-lg an-rc-fansvg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" style="${svgSize(W)}" role="img" aria-label="${esc(label)} by week">${g}</svg>`;
}

// ---- the game log table: one row per game, a totals row, season headers + per-season/grand totals when the ----
// window spans more than one season. `rows` is one ordered list mixing three row shapes (a page builds this once
// and hands the whole thing to both the chart and the table, since the chart reads its own fields off the same
// week rows and ignores the rest):
//   { type: "week", key, wk, opp, season, pts, shares, note, cells, heat, titles? }
//                                                                          - cells.length === columns.length;
//                                                                            titles[i], when set, is cell i's hover
//   { type: "season", label }                                              - a small season header ("2025")
//   { type: "total", cells, titles? }                                      - a totals row (untinted, never heat);
//                                                                            titles[i], when set, is cell i's hover
// columns: [{ key, label, align: "left"|"right", kind: "dk"|"share1"|"share2", cuts }] - kind drives text colour
// (DK gold, share columns tinted to match their overlay line); `cuts`, when given, turns on this column's heat:
// four descending numbers, elite/strong/avg/weak (same shape as the app's existing per-key tier cuts, e.g.
// rushReference(...).cuts[key].cuts) - the caller is responsible for orienting values so "higher is better" the
// same way those cuts objects already are (negate first for a lower-is-better stat, as the rest of the app does).
// A week row's `heat[col.key]` supplies that cell's value on the SAME orientation; no cuts or no heat entry means
// the cell is left untinted. Adam (fourth draft): "low-alpha fills of the existing tier hues, no coloured text" -
// the tier only ever sets a background wash here, never the DK/share columns' own text colour.
const TIER_NAMES = ["elite", "strong", "avg", "weak", "flat"];
function tierFromCuts(v, cuts) {
  if (!cuts || !Number.isFinite(v)) return null;
  const i = cuts.findIndex((c) => v >= c);
  return TIER_NAMES[i < 0 ? 4 : i];
}
function glCellClass(col, tier) {
  // The tier token always carries its own leading space (rather than joining it in with the rest and hoping
  // something else came first) so `[class*=" t-"]` (the heat-tint CSS rule, and every other tier rule in
  // analytics.css) matches even when a tinted column has no other class - e.g. a plain numeric column with cuts
  // but no `kind`.
  const base = [
    col.align === "left" ? "" : "num",
    col.kind === "dk"
      ? "an-rc-gl-dk"
      : col.kind === "share1"
        ? "an-rc-gl-s1"
        : col.kind === "share2"
          ? "an-rc-gl-s2"
          : "",
  ]
    .filter(Boolean)
    .join(" ");
  const cls = base + (tier ? ` t-${tier}` : "");
  return cls ? ` class="${cls}"` : "";
}
// current/pastOpen (👁 fix round, optional): with `current` (the picked season) given and the rows spanning more than
// one season, a past season's week rows are left out unless `pastOpen`, so the log shows the current season's rows
// plus that season's header and totals row; the past season's header carries a small "show <season> weeks" / "hide
// <season> weeks" button (data-gl-toggle, named for that past season) the page wires. Without `current` nothing changes.
function glTable(rows, columns, { current = null, pastOpen = false } = {}) {
  const head = (columns || []).map((c) => `<th${glCellClass(c)}>${esc(c.label)}</th>`).join("");
  const seasons = (rows || []).filter((r) => r.type === "season").map((r) => String(r.label));
  const collapsing = has(current) && seasons.length > 1;
  let section = null;
  const body = (rows || [])
    .map((r) => {
      if (r.type === "season") {
        section = String(r.label);
        const past = collapsing && section !== String(current);
        const btn = past
          ? ` <button type="button" class="an-rc-gl-tog" data-gl-toggle aria-expanded="${pastOpen ? "true" : "false"}">${pastOpen ? "hide" : "show"} ${esc(section)} weeks</button>`
          : "";
        return `<tr class="an-rc-gl-season"><td colspan="${columns.length}">${esc(r.label)}${btn}</td></tr>`;
      }
      if (r.type === "total")
        return `<tr class="an-rc-gl-total">${(r.cells || []).map((v, i) => `<td${glCellClass(columns[i] || {})}${titleAttr(r.titles?.[i])}>${esc(v)}</td>`).join("")}</tr>`;
      if (collapsing && !pastOpen && section !== null && section !== String(current)) return "";
      // type === "week"
      if (r.note === "bye" || r.note === "dnp") {
        return `<tr class="an-rc-gl-row dim"><td>${esc(r.cells?.[0])}</td><td colspan="${Math.max(1, columns.length - 1)}">${r.note === "bye" ? "BYE" : "DNP"}</td></tr>`;
      }
      return `<tr class="an-rc-gl-row">${(r.cells || [])
        .map((v, i) => {
          const col = columns[i] || {};
          const tier = col.cuts ? tierFromCuts(Number(r.heat?.[col.key]), col.cuts) : null;
          return `<td${glCellClass(col, tier)}${titleAttr(r.titles?.[i])}>${esc(v)}</td>`;
        })
        .join("")}</tr>`;
    })
    .join("");
  return `<table class="an-rc-gl"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
}

// ---- FANTASY BAND: one section among equals - a compact chart, a compact game log, the Opportunity tiles -----
// title/sub: pre-built header text - kit.js never assembles stat phrases itself, only escapes what it is given.
// total/avg/avgText/scale: the chart's left-hand total and dashed league-average line (avg is a number for the
// line's height; avgText is its pre-formatted label, e.g. "lg 13.2/g").
// width: the band's available content width in px (kit.js has no DOM access, so a DOM-aware caller - a page, or
// this file's own demo - measures its container and passes the number down; without it the chart falls back to
// its own default bar width). tiles: fed straight to oppRow, printed under the game log inside this same band.
// ovScale: optional, see fanChartSvg - a count scale for the overlay lines (the QB page); omitted = 0-100%.
// current/pastOpen: see glTable (a past season's weeks folded to its totals row; the chart always draws every week).
// stack (👁 fix round): the stylesheet puts the game log BESIDE the chart and the band's frame ends at its content;
// a page whose chart and log will not fit side by side passes stack: true and the log goes under the chart.
// foot (D196, additive): ready-made HTML printed under the Opportunity tiles across the band's full width (the
// Trend strip, trendStrip below) - not escaped, see file header; absent or empty prints nothing.
export function fantasyBand({
  title = "Fantasy",
  sub = "",
  rows = [],
  columns = [],
  shareLabels = [],
  total = "",
  avg = null,
  avgText = "",
  scale = null,
  width = null,
  tiles = [],
  ovScale = null,
  current = null,
  pastOpen = false,
  stack = false,
  foot = "",
} = {}) {
  const weekRows = (rows || []).filter((r) => r.type === "week");
  const chart = weekRows.length
    ? fanChartSvg(weekRows, shareLabels, {
        fit: width,
        label: "DK points",
        totalText: total,
        avg,
        avgText,
        scale,
        ovScale,
      })
    : "";
  return (
    `<div class="an-rc-fanband${stack ? " an-rc-fanstack" : ""}">` +
    `<div class="an-rc-fanhead"><span class="an-rc-fanh">${esc(title)}</span>${sub ? `<span class="an-rc-fansub">${esc(sub)}</span>` : ""}</div>` +
    (chart ? `<div class="an-rc-fanchart">${chart}</div>` : "") +
    glTable(rows, columns, { current, pastOpen }) +
    oppRow(tiles) +
    (foot || "") +
    `</div>`
  );
}

// ---- D196: injury status (the depth chart's badge look, copied here: public/css/styles.css .badge-*, cards.js) ----
// status: one entry of data.js loadStatusFeed().players ({ code, label, scratch, detail, returnDate, shortComment,
// willNotPlay, lastPlayed, missed, missedThrough, playedThisSeason, ... }). The colours follow cards.js STATUS_CLASS:
// Q yellow, D orange, OUT / IR / PUP / NFI red, SUSP / EXEMPT purple, INACTIVE grey; an unknown code reads red (as the
// depth chart's). A coach's-decision scratch (scratch: true) is grey whatever its code (D60: not an injury).
const ST_CLASS = {
  Q: "q",
  D: "d",
  OUT: "out",
  IR: "out",
  PUP: "out",
  NFI: "out",
  SUSP: "susp",
  EXEMPT: "susp",
  INACTIVE: "inactive",
};
const SCRATCH_TEXT = "Inactive · coach's decision";

// PURE: his status on the page being viewed, or null. The feed carries the CURRENT season's statuses only, so it
// shows only when the seasons on screen (seasonsOf(state): the picked season, plus the previous one with Include
// previous) include the feed's season; a historical page, or a feed that failed to load, shows nothing.
export function currentStatus(feed, gsis, seasonsOnScreen = []) {
  const s = feed?.players?.[gsis];
  if (!s || !s.code || !has(feed?.season)) return null;
  return (seasonsOnScreen || []).map(Number).includes(Number(feed.season)) ? s : null;
}

// PURE: the latest week of `season` among the loaded week keys ("2026-02" shape, data.js loadFor's `keys`), or null.
export function latestWeekIn(keys, season) {
  const w = (keys || [])
    .map((k) => String(k).split("-"))
    .filter(([s]) => +s === +season)
    .map(([, wk]) => +wk)
    .filter(Number.isFinite);
  return w.length ? Math.max(...w) : null;
}

// The red rule (Adam, D196: "have the injury icon and maybe write them in red"): the name is red when he will not
// play and it is not a coach's-decision scratch. A Questionable or Doubtful man is never red; a scratch is never red.
export const isRedName = (status) => !!status && status.willNotPlay === true && !status.scratch;
export const statusNameClass = (status) => (isRedName(status) ? "an-st-name-out" : "");

// "2026-10-04" -> "Oct 4" ("Feb 15, 2027" when the date's year is not `season`); anything unparseable as it came.
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function shortDate(iso, season = null) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso ?? ""));
  if (!m || +m[2] < 1 || +m[2] > 12) return String(iso ?? "");
  const md = `${MONTHS[+m[2] - 1]} ${+m[3]}`;
  return has(season) && +m[1] !== +season ? `${md}, ${m[1]}` : md;
}
// ESPN's injury detail, "Knee - ACL (Leg) - Surgery" -> "knee, ACL, surgery": the body-region parenthetical dropped,
// the parts joined, a capitalised ordinary word lowered (an acronym such as ACL or MCL kept).
export function injuryText(detail) {
  const parts = String(detail ?? "")
    .replace(/\s*\([^)]*\)/g, "")
    .split(/\s+-\s+/)
    .map((p) => p.trim())
    .filter(Boolean);
  return parts
    .map((p) =>
      p
        .split(/\s+/)
        .map((w) => (/^[A-Z][a-z'’]+$/.test(w) ? w.toLowerCase() : w))
        .join(" "),
    )
    .join(", ");
}

// The badge. long: the page header's wording (the feed's label, "Questionable", "Injured Reserve"); short (the
// default, for tables and lists): the code, as the depth chart prints it. The hover carries the label, the injury,
// ESPN's short note and ESPN's return date (never on a scratch; `season`, the feed's season, adds the year to a date
// in another year, as statusLine does).
export function statusChip(status, { long = false, season = null } = {}) {
  if (!status || !status.code) return "";
  const code = String(status.code).toUpperCase();
  const scratch = !!status.scratch;
  const cls = scratch ? "inactive" : ST_CLASS[code] || "out";
  const text = scratch ? (long ? SCRATCH_TEXT : "INACTIVE") : long ? status.label || code : code;
  const tip = [
    scratch ? SCRATCH_TEXT : status.label || code,
    scratch ? null : status.detail,
    status.shortComment,
    !scratch && status.returnDate ? `ESPN return date: ${shortDate(status.returnDate, season)}` : null,
  ]
    .filter(Boolean)
    .join(" — ");
  return `<span class="an-stchip an-st-${cls}${long ? " an-stchip-lg" : ""}" title="${esc(tip)}">${esc(text)}</span>`;
}

// PURE: the one muted line under the name of a man who will not play, is Doubtful or is Questionable (👁: Q and D get it
// too; "" for anyone else), built only
// from the feed fields that exist:
//   "Out: knee · last played W2 vs CAR (51% snaps) · missed 2 · ESPN return Oct 5"
// - the head is the label and ESPN's injury ("Inactive: coach's decision" for a scratch);
// - "last played" when the feed has his last game (a previous season's week carries its year, "25·W17");
// - "has not played this season" when playedThisSeason is false (and then no missed count);
// - "missed N" when missed is a number above 0, with " through Wn" when the count stops short of the latest week
//   on screen (latestWeek, the current season's last loaded week: the snap file runs behind the play-by-play);
// - "ESPN return <date>" when ESPN gives one and he will not play; never for a scratch, a Q or a D (the next game).
// season: the feed's season (a last-played week or a return date in another year says so).
export function statusLine(status, { season = null, latestWeek = null } = {}) {
  if (!status || !status.code) return "";
  const scratch = !!status.scratch;
  if (!(status.willNotPlay === true || scratch || ["D", "Q"].includes(String(status.code).toUpperCase()))) return "";
  const parts = [];
  const inj = injuryText(status.detail);
  parts.push(scratch ? "Inactive: coach's decision" : `${status.label || status.code}${inj ? `: ${inj}` : ""}`);
  const lp = status.lastPlayed;
  if (lp && has(lp.week)) {
    const wk = `${has(season) && has(lp.season) && +lp.season !== +season ? `${String(lp.season).slice(-2)}·` : ""}W${lp.week}`;
    parts.push(
      `last played ${wk}${lp.opp ? ` vs ${lp.opp}` : ""}${Number.isFinite(lp.snapPct) ? ` (${Math.round(lp.snapPct)}% snaps)` : ""}`,
    );
  }
  if (status.playedThisSeason === false) parts.push("has not played this season");
  else if (Number.isFinite(status.missed) && status.missed > 0) {
    const short =
      Number.isFinite(status.missedThrough) && Number.isFinite(latestWeek) && status.missedThrough < latestWeek;
    parts.push(`missed ${status.missed}${short ? ` through W${status.missedThrough}` : ""}`);
  }
  // Only for a man who will not play (Adam, D196: on a Q or D line ESPN's date is just the next game).
  if (!scratch && status.willNotPlay === true && status.returnDate)
    parts.push(`ESPN return ${shortDate(status.returnDate, season)}`);
  return parts.join(" · ");
}

// ---- D196 B: the Trend strip - his last 3 games played beside the whole window, one compact line ----------------
// trend: agg_player.js recut.trend ({ kind, keys, games, last3Games, short, last3Weeks, figures: { [key]: { last3,
// season, pts, n3, n } } }). Each item reads "Snap % 64 → 70 ▲": the window's figure, then the last 3 games', in whole
// percent; the arrow compares the printed figures and is neutral (never good or bad colour). Omitted entirely ("")
// unless the window holds more games than the last 3 (🔵: under 4 games it could only read "45 → 45"); the "(n games)"
// wording for a short last 3 therefore never prints today and stays only as a guard.
// weekFmt: turns a week key into its label (the page passes filters.js weekLabel); default "W<n>".
export const TREND_LABELS = {
  oppShare: "Opp %",
  snapPct: "Snap %",
  tgtShare: "Tgt %",
  ayShare: "AY %",
  routePct: "Route %",
  rzShare: "RZ share",
  rzTgtShare: "RZ tgt %",
};
const TREND_DEFS = {
  oppShare: "(targets + designed runs) / (club pass attempts + club designed runs)",
  snapPct: "his offensive snaps / his club's offensive snaps (pooled, D150)",
  tgtShare: "targets / club pass attempts",
  ayShare: "air yards on his targets / club air yards",
  routePct: "routes / club dropbacks (charted weeks)",
  rzShare: "(red-zone targets + red-zone designed runs) / the club's red-zone pass attempts + designed runs",
  rzTgtShare: "red-zone targets / club red-zone pass attempts (a pass-interference target there counts on both sides)",
};
export function trendStrip(trend, { weekFmt = null } = {}) {
  // Omitted when the last 3 are the whole window (it would only read "45 → 45"): under 4 games he played.
  if (!trend || !(trend.games >= 2) || trend.games <= trend.last3Games) return "";
  const wf = weekFmt || ((k) => `W${+String(k).split("-")[1]}`);
  const pct = (x) => (Number.isFinite(x) ? Math.round(x * 100) : null);
  const items = (trend.keys || [])
    .map((k) => {
      const f = trend.figures?.[k];
      if (!f) return "";
      const a = pct(f.season),
        b = pct(f.last3);
      if (a === null && b === null) return "";
      const dir = a !== null && b !== null && a !== b ? (b > a ? "up" : "down") : "";
      const tip = `${TREND_LABELS[k] || k}: ${TREND_DEFS[k] || ""}. Window: ${a === null ? "–" : a + "%"} over ${f.n} game${f.n === 1 ? "" : "s"}; last 3: ${b === null ? "–" : b + "%"} over ${f.n3} game${f.n3 === 1 ? "" : "s"}. Above or below only, never good or bad${[f.method, f.method3].includes("source-mean") ? `. ${snapMethodNote("source-mean")}` : ""}`;
      return `<span class="an-rc-tritem" title="${esc(tip)}"><span class="an-rc-trlabel">${esc(TREND_LABELS[k] || k)}</span> ${a === null ? "–" : a} → <b>${b === null ? "–" : b}</b>${dir ? ` <i class="an-rc-trarrow ${dir}">${dir === "up" ? "▲" : "▼"}</i>` : ""}</span>`;
    })
    .filter(Boolean);
  if (!items.length) return "";
  const n = trend.last3Games;
  const weeks = (trend.last3Weeks || []).map(wf).join(", ");
  const head = `Last 3 vs season${trend.short ? ` (${n} game${n === 1 ? "" : "s"})` : ""}`;
  const tip = `His last ${n} game${n === 1 ? "" : "s"} played in the window (${weeks}) beside all ${trend.games} he played in it; a game his club played without him is left out, never a zero. Each figure: the window's → the last 3's, in percent; ▲ or ▼ is above or below only, never good or bad`;
  return `<div class="an-rc-trend" title="${esc(tip)}"><span class="an-rc-trhead">${esc(head)}:</span> ${items.join(`<span class="an-rc-trsep"> · </span>`)}</div>`;
}

// ---- (3) a PASSING (purple) or RUSHING (gold) phase block: front tiles + a narrow tinted side column ----------
// front/side: [{ label, value, lg, sub, tier, title }] (tileData shape; lg/sub apply to front tiles only - side
// items stay compact, label + value only, because the whole point of the side column is that it is secondary).
// body: ready-made HTML the page already drew (the zone field) - not escaped, see file header.
export function phaseBlock({ title = "", tint = "pass", front = [], side = [], body = "" } = {}) {
  const t = tint === "rush" ? "rush" : "pass";
  const frontHtml = (front || [])
    .map((f) => {
      const d = tileData(f);
      return tileLink(
        d,
        `<div class="an-tile${tierClass(d.tier)}"${titleAttr(d.title)}>` +
          `<span>${esc(d.label)}</span><b>${esc(d.value)}</b>` +
          (has(d.lg) ? `<em> · lg ${esc(d.lg)}</em>` : "") +
          (d.sub ? `<div class="an-rc-sub">${esc(d.sub)}</div>` : "") +
          `</div>`,
      );
    })
    .join("");
  const sideHtml = (side || [])
    .map((s) => {
      const d = tileData(s);
      return tileLink(
        d,
        `<div class="an-rc-sideitem${tierClass(d.tier)}"${titleAttr(d.title)}><span>${esc(d.label)}</span><b>${esc(d.value)}</b></div>`,
      );
    })
    .join("");
  return (
    `<div class="an-rc-phase an-rc-phase-${t}">` +
    `<div class="an-rc-phase-top">` +
    `<div class="an-rc-phase-main"><div class="an-rc-phaseh">${esc(title)}</div><div class="an-rc-fronttiles">${frontHtml}</div></div>` +
    `<div class="an-rc-phase-side"><div class="an-rc-sideh">More</div>${sideHtml}</div>` +
    `</div>` +
    (body ? `<div class="an-rc-phasebody">${body}</div>` : "") +
    `</div>`
  );
}

// ---- (4) VARIANCE: his rate beside the league's, marked above/below in a neutral colour, never good/bad --------
// items: [{ label, me, lg, dir ("up"|"down"|null), title }]. `dir` only ever picks an up/down glyph; it never
// changes colour (Adam: never good/bad colouring) - both glyphs render in the same muted tone.
export function varianceStrip(items = []) {
  const html = (items || [])
    .map((it) => {
      const dir = it?.dir === "up" ? "up" : it?.dir === "down" ? "down" : "";
      const arrow = dir === "up" ? "▲" : dir === "down" ? "▼" : "";
      return (
        `<div class="an-rc-varitem"${titleAttr(it?.title)}>` +
        `<span class="an-rc-varlabel">${esc(it?.label)}</span>` +
        `<span class="an-rc-varvals"><b>${esc(it?.me)}</b>` +
        (arrow ? `<i class="an-rc-vararrow ${dir}">${arrow}</i>` : "") +
        `<span class="an-rc-varlg">lg ${esc(it?.lg)}</span></span>` +
        `</div>`
      );
    })
    .join("");
  return `<div class="an-rc-variance">${html}</div>`;
}

// ---- D198: the O-line / D-line block (team.js's offense sub-page, team_def.js's defense sub-page) --------------
// Two grid-look rating chips (Pass protection/Run blocking on offense, Pass rush/Run stuff on defense) over a row
// of tier tiles carrying counts and a rank. headline: [{ label, rating (0-100, the grid's z-rating; null/NaN reads
// "not yet"), rank, of (pre-formatted strings, e.g. "12th"/"32 clubs"), title }]. tiles: the tileData shape (value,
// tier, lg, rank, rankOf, sub - the counts line); rendered with the same .an-tile look every team/offense/defense
// page tile already uses. foot: ready-made HTML (the proxy note, the PFR-lag caption) - not escaped, see file
// header. lbStop/lbAmt mirror views/grid.js's own gridStop/tileAmt formulas byte for byte rather than importing
// them: grid.js already imports from views/team.js, so importing grid.js back into kit.js (which team.js and
// team_def.js both pull lineBlock from) would risk a module cycle. Duplicated on purpose; keep the two in step.
const lbStop = (rating) => (Number.isFinite(rating) ? Math.min(1, Math.max(0, (rating - 20) / 60)) : null);
const lbAmt = (g) => 22 + 50 * Math.sqrt(Math.abs(2 * g - 1));
// strip (D224 increment G, additive): ready-made HTML (the per-game strips) drawn under the tiles and above the foot;
// with none the block is exactly as before.
export function lineBlock({ title = "", headline = [], tiles = [], foot = "", strip = "" } = {}) {
  const chips = (headline || [])
    .map((h) => {
      const g = Number.isFinite(h?.rating) ? lbStop(h.rating) : null;
      const rank = has(h?.rank) ? (has(h.of) ? `${esc(h.rank)} of ${esc(h.of)}` : esc(h.rank)) : "";
      const body =
        g === null
          ? `<div class="gc gc-null"><b>not yet</b></div>`
          : `<div class="gc" style="--g:${g.toFixed(3)};--amt:${lbAmt(g).toFixed(1)}%"><b>${Math.round(h.rating)}</b>${rank ? `<span>${rank}</span>` : ""}</div>`;
      return `<div class="an-lc"${titleAttr(h?.title)}><span class="an-lc-label">${esc(h?.label)}</span>${body}</div>`;
    })
    .join("");
  const tileHtml = (tiles || [])
    .map((t) => {
      const d = tileData(t);
      const body =
        `<div class="an-tile${tierClass(d.tier)}"${titleAttr(d.title)}>` +
        `<span>${esc(d.label)}</span><b>${esc(d.value)}</b>` +
        lgRankEm("an-rc-lg", d) +
        (d.sub ? `<div class="an-rc-sub">${esc(d.sub)}</div>` : "") +
        `</div>`;
      // D206: a tile links to Rankings sorted by its own column only when the calling page set an href (a key with no
      // Rankings column passes none) - the same .an-tile-link wrapper every other figure tile on the club page uses.
      return d.href ? `<a class="an-tile-link" href="${esc(d.href)}">${body}</a>` : body;
    })
    .join("");
  return (
    `<div class="an-card an-line"><div class="an-dh">${esc(title)}</div>` +
    `<div class="an-line-head">${chips}</div>` +
    `<div class="an-line-tiles">${tileHtml}</div>` +
    (strip || "") +
    (foot ? `<div class="an-line-foot">${foot}</div>` : "") +
    `</div>`
  );
}

// ---- the player-page header: headshot, name, a quiet club-colour wash (Adam, 👁 fix round) -----------------------
// "have a guy's headshot and do some colouring stuff for his team; doesn't need to be an art project". The photo is
// ESPN's, on the same URL rule the depth-chart cards' headshots carry (server/compile/crosswalk.js stores ESPN's
// headshot href, which is this pattern on the ESPN id); no id, or a photo that fails to load, leaves the neutral
// silhouette the stylesheet paints in the same box, never a broken image. colour: the club's primary (a hex from
// teams.json); anything else is dropped and the header keeps the neutral panel. lead/pills/links: ready-made HTML the
// page already builds (the Back button; team, position and OVR pills; the links) - not escaped, see file header.
export function headshotUrl(espnId) {
  const id = String(espnId ?? "").trim();
  return /^\d+$/.test(id) ? `https://a.espncdn.com/i/headshots/nfl/players/full/${id}.png` : null;
}
// status/statusSeason/latestWeek (D196, additive): his status entry when it applies to this page (currentStatus
// above has already gated it on the season), the feed's season and the latest week on screen. With a status the name
// carries the long badge after it and, under it, statusLine's one muted line; the name is red by isRedName. Without
// one the header is exactly as before. shot: false (D217) leaves the headshot circle out, so the header is Back, the name and the
// links only.
export function playerHead({
  lead = "",
  name = "",
  espnId = null,
  colour = null,
  pills = "",
  links = "",
  status = null,
  statusSeason = null,
  latestWeek = null,
  shot: withShot = true,
} = {}) {
  const c = /^#[0-9a-fA-F]{3,8}$/.test(String(colour ?? "").trim()) ? String(colour).trim() : null;
  const url = headshotUrl(espnId);
  const shot = !withShot
    ? ""
    : `<span class="an-rc-shot">${url ? `<img src="${esc(url)}" alt="" width="56" height="56" loading="lazy" decoding="async" onerror="this.remove()">` : ""}</span>`;
  const chip = statusChip(status, { long: true, season: statusSeason });
  const nameCls = statusNameClass(status);
  const h1 = `<h1${nameCls ? ` class="${nameCls}"` : ""}>${esc(name)}${chip ? ` ${chip}` : ""}</h1>`;
  const line = statusLine(status, { season: statusSeason, latestWeek });
  const nameHtml = line ? `<div class="an-rc-namebox">${h1}<div class="an-rc-stline">${esc(line)}</div></div>` : h1;
  return `<div class="an-pl-head an-rc-head${c ? " club" : ""}"${c ? ` style="--club:${c}"` : ""}>${lead || ""}${shot}${nameHtml}${pills || ""}${links || ""}</div>`;
}

// ---- (5) a small wrapper for the Madden ratings at the bottom --------------------------------------------------
// html: ready-made HTML (e.g. the ratingBars() output pages already build) - not escaped, see file header.
export function maddenFoot(html = "") {
  return `<div class="an-rc-maddenfoot">${html || ""}</div>`;
}

// ---- D224 increment B: the This-week strip, one quiet line under the depth-chart card -------------------------
// data: agg_week.js weekStrip() ({ kind, grp, game, matchup, trend, health }); null or undefined prints nothing.
// Never a tile (D196 struck a next-opponent tile): a single muted line, parts separated by thin rules. Figures arrive
// computed; this only formats: the vs-usual value and its colour are the allowed table's (tier as that table colours
// it: green = the defense held the position under its norm, a tough matchup), the rank its rank among the defenses.
// maxChips: health chips shown before the rest fold into a "+n" whose hover lists them (one line at 1536 wide).
export const WEEK_TREND_LABELS = {
  ...TREND_LABELS,
  routePct: "Rt %",
  dbG: "Db/g",
  carG: "Car/g",
  rzDbG: "RZ db/g",
  snapPct: "Snap %",
};
const WEEK_FIG_LABEL = { dk: "DK/g", targets: "Tgt/g", carries: "Car/g", passYds: "Pass yds/g" };
const WEEK_POS_SHORT = { QB: "QBs", RB: "RBs", WR: "WRs", TE: "TEs" };
const WEEK_POS_NAME = { QB: "quarterbacks", RB: "running backs", WR: "wide receivers", TE: "tight ends" };
const ord = (n) => {
  const v = n % 100;
  return `${n}${v >= 11 && v <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th"}`;
};
// A signed figure with a true minus ("+2.4", "−1.0", "0.0"), rounded by the allowed table's own rule (agg_grid.js
// displayed(), what its figNum prints and its ranks tie on), so the strip never differs from the table on a half.
// sign: false prints the magnitude alone (the hover's words).
export function fmtVsUsual(v, digits = 1, { sign = true } = {}) {
  if (!Number.isFinite(v)) return "–";
  const x = displayed(+v, { digits, pct: false });
  if (x === 0) return (0).toFixed(digits);
  const t = Math.abs(x).toFixed(digits);
  return sign ? `${x < 0 ? "−" : "+"}${t}` : t;
}
// "Jalen Hurts" -> "J. Hurts"; a one-word name as it is.
export const shortName = (name) => {
  const p = String(name || "")
    .trim()
    .split(/\s+/);
  return p.length > 1 ? `${p[0][0]}. ${p.slice(1).join(" ")}` : p[0] || "";
};

// "Green means good for him" (Adam, 2026-10-01): the allowed table colours a vs-usual figure from the DEFENSE's side
// (elite = held men furthest under their norm; for INT the table already flips its direction, so elite is still the
// defense's good side). Every place that shows the figure from a PLAYER's side mirrors that tier here, once: elite <->
// flat, strong <-> weak, avg stays, none stays none. The number and the rank are never touched.
const PLAYER_VIEW_TIER = Object.freeze({ elite: "flat", strong: "weak", avg: "avg", weak: "strong", flat: "elite" });
export const playerViewTier = (tier) => PLAYER_VIEW_TIER[tier] || "";
const vsTierClass = (f) => tierClass(playerViewTier(f.tier));

// D224 increment C: the vs-usual hover, shared by thisWeekStrip and the This-week page's vsUsualCell below. m: agg_week.js
// vsUsualFor()'s { team, n, grp, figs }; vsText: agg_week.js VS_USUAL_TEXT. One line per figure in words (a soft or a
// tough matchup for HIM; the colour reads from his side too: green = soft), then the definition and
// each figure's allowed-against-usual line.
const vsUsualLabel = (f) => WEEK_FIG_LABEL[f.k] || f.label;
export function vsUsualTip(m, vsText = "") {
  const pn = WEEK_POS_NAME[m.grp] || "that position";
  const lab = vsUsualLabel;
  const plainNum = (v, d) => fmtVsUsual(v, d, { sign: false });
  const tipOf = (f) =>
    `${lab(f)} to ${pn}: ${plainNum(f.allowed, f.digits)} allowed against ${plainNum(f.usual, f.digits)} usual over ${m.n} game${m.n === 1 ? "" : "s"} this season with a baseline${f.rank ? `, ${ord(f.rank)} of ${f.of} (1st = held furthest under their norm)` : ""}`;
  const short = WEEK_POS_SHORT[m.grp] || pn;
  const plain = (f) => {
    if (!Number.isFinite(f.v)) return null;
    const x = plainNum(f.v, f.digits),
      rk = f.rank ? ` (${ord(f.rank)} of ${f.of})` : "";
    if (+x === 0) return `An even matchup: ${m.team} gives ${short} what they usually get in ${lab(f)}${rk}`;
    return `${f.v > 0 ? "A soft" : "A tough"} matchup: ${m.team} gives ${short} ${x} ${lab(f)} ${f.v > 0 ? "more" : "less"} than they usually get${rk}`;
  };
  return [
    ...m.figs.map(plain).filter(Boolean),
    "",
    `This season to date, whatever the page's window. ${vsText}.`,
    ...m.figs.map(tipOf),
  ].join("\n");
}
// D224 increment C: the This-week page's vs-usual cell beside a man: the headline figure (DK/g) coloured and ranked
// exactly as the strip prints it, the position's other figures small after it, the same hover. A dash when the defense
// has no baseline yet.
export function vsUsualCell(m, { vsText = "" } = {}) {
  if (!m || !m.figs?.length || !Number.isFinite(m.figs[0].v))
    return `<span class="an-wv-cell" title="No baseline yet: no game of this defense's against an offense with another game to compare">–</span>`;
  const [h, ...rest] = m.figs;
  const sub = rest
    .filter((f) => Number.isFinite(f.v))
    .map(
      (f) =>
        `<span class="an-wk-fig"><span class="an-wk-lab">${esc(vsUsualLabel(f))}</span> <b class="an-wk-v${vsTierClass(f)}">${fmtVsUsual(f.v, f.digits)}</b>${f.rank ? ` <span class="an-wk-rk">${ord(f.rank)}</span>` : ""}</span>`,
    )
    .join("");
  return `<span class="an-wv-cell"${titleAttr(vsUsualTip(m, vsText))}><b class="an-wk-v${vsTierClass(h)}">${fmtVsUsual(h.v, h.digits)}</b>${h.rank ? ` <span class="an-wk-rk">${ord(h.rank)}</span>` : ""}${sub}</span>`;
}

export function thisWeekStrip(data, { maxChips = 5, vsText = "", weekFmt = null } = {}) {
  if (!data) return "";
  const parts = [];
  const g = data.game;
  // A kickoff already past (the teams file not yet moved on) prints the opponent alone; a game outside the league's
  // current week says which week. No next game prints no game part.
  if (g)
    parts.push(
      `<span class="an-wk-game">${g.kind === "bye" ? "Bye" : `${g.home ? "vs" : "@"} ${esc(g.opp)}${g.kickText ? ` · ${esc(g.kickText)}` : ""}${g.otherWeek && g.week ? ` · Wk ${g.week}` : ""}`}</span>`,
    );
  const m = data.matchup;
  if (m && m.figs?.length && Number.isFinite(m.figs[0].v)) {
    const lab = vsUsualLabel;
    const [h, ...rest] = m.figs;
    const tip = vsUsualTip(m, vsText);
    const sub = rest
      .filter((f) => Number.isFinite(f.v))
      .map(
        (f) =>
          `<span class="an-wk-fig"><span class="an-wk-lab">${esc(lab(f))}</span> <b class="an-wk-v${vsTierClass(f)}">${fmtVsUsual(f.v, f.digits)}</b>${f.rank ? ` <span class="an-wk-rk">${ord(f.rank)}</span>` : ""}</span>`,
      )
      .join("");
    parts.push(
      `<span class="an-wk-vs"${titleAttr(tip)}><b class="an-wk-v${vsTierClass(h)}">${fmtVsUsual(h.v, h.digits)}</b> ${esc(lab(h))} vs usual${h.rank ? `, <span class="an-wk-rk">${ord(h.rank)}</span>` : ""}${sub}</span>`,
    );
  }
  const t = data.trend;
  if (t && !t.hidden && t.marks?.length) {
    const wf = weekFmt || ((k) => `W${+String(k).split("-")[1]}`);
    const items = t.marks.map((x) => {
      const dir = x.delta > 0.05 ? "up" : x.delta < -0.05 ? "down" : "";
      const lab = WEEK_TREND_LABELS[x.k] || x.k;
      const fmt = (v) => (!Number.isFinite(v) ? "–" : x.unit === "pts" ? `${(v * 100).toFixed(1)}%` : v.toFixed(1));
      const tip = `${lab}: last 3 ${fmt(x.last3)} over ${x.n3} game${x.n3 === 1 ? "" : "s"}, season ${fmt(x.season)} over ${x.n} (${x.unit === "pts" ? "percentage points" : "per game"}); above or below only, never good or bad${x.sourceMean ? `. ${snapMethodNote("source-mean")}` : ""}`;
      return `<span class="an-wk-tr"${titleAttr(tip)}><span class="an-wk-lab">${esc(lab)}</span> ${dir ? `<i class="an-wk-arrow">${dir === "up" ? "▲" : "▼"}</i> ` : ""}${fmtVsUsual(x.delta, 1)}</span>`;
    });
    parts.push(
      `<span class="an-wk-trend"${titleAttr(`His last ${t.last3Games} games played (${(t.last3Weeks || []).map(wf).join(", ")}) against all ${t.games} this season`)}><span class="an-wk-lab">Last 3</span>${items.join("")}</span>`,
    );
  }
  const hl = data.health || [];
  if (hl.length) {
    const chip = (c) =>
      `<span class="an-wk-chip${c.code ? "" : " ok"}" title="${esc(`${c.name} (${c.why === "QB1" ? "his QB1" : c.why === "OL" ? "line starter" : c.why === "back" ? "listed back" : "top target"})${c.status?.label ? `: ${c.status.label}` : ""}`)}"><span class="${statusNameClass(c.status)}">${esc(shortName(c.name))}</span>${c.code ? statusChip(c.status) : ""}</span>`;
    // The 🔵 rule: a flagged man never folds away for a healthy one. Stable order: missing first, then any status,
    // then healthy; only healthy chips fold into "+n" (every flagged chip shows, even past maxChips).
    const rank = (c) => (c.missing ? 0 : c.code ? 1 : 2);
    const sorted = hl
      .map((c, i) => [c, i])
      .sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1])
      .map(([c]) => c);
    const flagged = sorted.filter((c) => rank(c) < 2),
      healthy = sorted.filter((c) => rank(c) === 2);
    const room = Math.max(0, maxChips - flagged.length);
    const shown = [...flagged, ...healthy.slice(0, room)],
      more = healthy.slice(room);
    const moreHtml = more.length
      ? `<span class="an-wk-more" title="${esc(more.map((c) => `${c.name}${c.code ? ` (${c.code})` : ""}`).join(", "))}">+${more.length}</span>`
      : "";
    parts.push(`<span class="an-wk-health">${shown.map(chip).join("")}${moreHtml}</span>`);
  }
  return `<div class="an-wk"><span class="an-wk-head">This week</span>${parts.join(`<i class="an-wk-sep"></i>`)}</div>`;
}
