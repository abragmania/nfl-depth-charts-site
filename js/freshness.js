// The one rule for the freshness mark (R249), shared by the server, the publish step and the page: the data is
// current until the refresh cadence (README, `Refresh cadence`) says new football data was due and it has not been
// fetched since. That is: the NFL week has advanced, or the Wednesday 5 AM Eastern re-pull has passed. No fixed
// age decides it. Injuries, ratings and analytics are due by age alone, so they do not colour the mark; a fetch of
// theirs that fails still shows.

const ET = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hourCycle: "h23",
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  minute: "numeric",
});
const WEDNESDAY_5AM = Date.UTC(1970, 0, 7, 5);
const WEEK_MS = 7 * 24 * 3600e3;

// Which Wednesday-to-Wednesday (5 AM Eastern wall clock, so daylight saving needs no care) an instant falls in.
function repullWeek(ms) {
  const p = {};
  for (const { type, value } of ET.formatToParts(ms)) p[type] = Number(value);
  return Math.floor((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - WEDNESDAY_5AM) / WEEK_MS);
}

/**
 * Why the data needs updating, or null while it is current. dataAt: when the football data was fetched.
 * dataWeek / currentWeek: the NFL week of that fetch and the week now. weekEndsAt: the instant the schedule says the
 * week ends, for a page that carries no newer week number. Returns "unknown" (no usable data time), "week",
 * "repull" or null. Pure.
 */
export function dataOverdue({ dataAt, dataWeek = null, currentWeek = null, weekEndsAt = null } = {}, now = Date.now()) {
  const at = Date.parse(dataAt ?? "");
  if (!Number.isFinite(at)) return "unknown";
  if (Number.isInteger(dataWeek) && Number.isInteger(currentWeek) && dataWeek < currentWeek) return "week";
  const ends = Date.parse(weekEndsAt ?? "");
  if (at < ends && ends <= now) return "week";
  if (repullWeek(at) < repullWeek(now)) return "repull";
  return null;
}

/** dataOverdue's inputs out of a /api/refresh/status body ({cadence, lastRun}). Pure. */
export function statusInputs(status) {
  const football = status?.cadence?.classes?.weekly;
  return {
    dataAt: football?.at ?? status?.lastRun?.finishedAt ?? null,
    dataWeek: football?.week ?? null,
    currentWeek: status?.cadence?.week ?? null,
  };
}

const WHY = {
  unknown: "Needs updating: no record of when this data was fetched.",
  week: "Needs updating: the NFL week has moved on since this data was fetched.",
  repull: "Needs updating: this week's Wednesday files have not been fetched.",
};

// The page's one copy of what it last learnt, so a header drawn later gets the same mark, judged when it is drawn.
let known = null;
export function setFreshness(inputs) {
  known = inputs;
}

/** {cls: "green" | "amber" | "", why} for the mark right now; cls "" until the page has heard from the data. */
export function freshnessMark(now = Date.now()) {
  if (!known) return { cls: "", why: "" };
  const reason = dataOverdue(known, now);
  return reason ? { cls: "amber", why: WHY[reason] } : { cls: "green", why: "" };
}
