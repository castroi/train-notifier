import type { RailApiGetRoutesResult, Train } from './types.ts';

export interface TrainSummary {
  departHHMM: string;
  arriveHHMM: string;
  delayMin: number;
  platform: number;
  /** Day marker relative to "now": "" for today, "tomorrow", or e.g. "Thu 19/06". */
  dayNote: string;
  /** Absolute departure epoch (ms) — lets the wizard render the service-day header. */
  departEpoch: number;
}

/** Shown in place of a time the rail API sent in an unusable form. */
const UNKNOWN_TIME = '--:--';

function toJerusalemHHMM(timeStr: unknown): string {
  if (typeof timeStr !== 'string') return UNKNOWN_TIME;
  const date = new Date(timeStr);
  if (Number.isNaN(date.getTime())) {
    // Accept a bare "HH:MM…" clock; never echo arbitrary upstream text.
    const hm = timeStr.match(/^([01]\d|2[0-3]):([0-5]\d)/);
    return hm ? `${hm[1]}:${hm[2]}` : UNKNOWN_TIME;
  }
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jerusalem',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

/** "YYYY-MM-DD" for an epoch, in Asia/Jerusalem. */
export function jerusalemDateStr(ms: number): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jerusalem',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(ms));
}

/**
 * Day marker for a departure relative to `nowMs`, in Asia/Jerusalem:
 * "" if same day, "tomorrow" if the next day, else a short "Wkd DD/MM".
 */
function dayNoteFor(departMs: number, nowMs: number): string {
  if (!Number.isFinite(departMs)) return '';
  const dep = jerusalemDateStr(departMs);
  if (dep === jerusalemDateStr(nowMs)) return '';
  if (dep === jerusalemDateStr(nowMs + 24 * 60 * 60 * 1000)) return 'tomorrow';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jerusalem',
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
  }).format(new Date(departMs));
}

/**
 * Delay minutes from the rail API, or 0 when missing or not a sane number.
 * Bounded so a bogus value cannot produce a huge or odd "+N min" line.
 */
function safeDelay(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.min(Math.max(Math.round(value), -999), 999);
}

/** Platform number from the rail API, or 0 (omitted) when not a small positive integer. */
function safePlatform(value: unknown): number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 && value < 100
    ? value
    : 0;
}

/** Trains whose (delay-adjusted) departure is older than this are treated as past. */
const PAST_GRACE_MS = 60_000;

/**
 * Summarise the next `count` upcoming trains.
 *
 * The rail API always returns the full day's (and next service day's) timetable,
 * so we filter to trains still catchable at the boarding station here.
 *
 * Primary signal: live position. `trains[0].routeStations` is the train's full
 * physical route and `trainPosition.currentLastStation` is where it currently is;
 * a train is catchable while it has not yet passed the boarding station
 * (`orignStation`). This keeps a delayed train that is still upstream of — or
 * sitting at — the boarding station, even after its scheduled time has passed.
 *
 * Fallback (no usable position, e.g. a train not yet moving): the original
 * delay-adjusted scheduled-time filter — a train is kept until its (delayed)
 * scheduled departure passes.
 *
 * Departure strings carry no timezone and are Israel-local; the process runs
 * `TZ=Asia/Jerusalem`, so `new Date(str)` yields the correct epoch to compare
 * against `nowMs`.
 */
export function extractTrains(
  result: RailApiGetRoutesResult,
  count: number,
  nowMs: number = Date.now(),
): TrainSummary[] {
  const travels = result.result.travels;
  const summaries: TrainSummary[] = [];

  for (const travel of travels) {
    if (summaries.length >= count) break;

    // trains[0] is the boarding leg of the journey, so its `orignStation` is the
    // queried station and its position/route describe the train the rider catches.
    const firstTrain: Train | undefined = travel.trains[0];
    if (!firstTrain) continue;

    const pos = firstTrain.trainPosition;
    const delayMin = safeDelay(pos?.calcDiffMinutes);
    const departMs = new Date(travel.departureTime).getTime();
    // No usable departure time → we cannot tell when (or on which day) the
    // train leaves, so it is dropped rather than shown as "--:--" forever.
    if (!Number.isFinite(departMs)) continue;

    // Locate the boarding station and the train's current position on the route.
    // Routes are acyclic, so first-occurrence `indexOf` uniquely orders the stops.
    const route = firstTrain.routeStations?.map((s) => s.stationId);
    const boardIx = route ? route.indexOf(firstTrain.orignStation) : -1;
    const curIx =
      route && pos?.currentLastStation !== undefined ? route.indexOf(pos.currentLastStation) : -1;

    if (boardIx >= 0 && curIx >= 0) {
      // Position is usable: drop the train only once it has rolled past the
      // boarding station (curIx > boardIx). Upstream or at-platform → keep.
      if (curIx > boardIx) continue;
    } else if (Number.isFinite(departMs) && departMs + delayMin * 60_000 < nowMs - PAST_GRACE_MS) {
      // Fallback: no usable position → original delay-adjusted scheduled-time filter.
      continue;
    }

    summaries.push({
      departHHMM: toJerusalemHHMM(travel.departureTime),
      arriveHHMM: toJerusalemHHMM(travel.arrivalTime),
      delayMin,
      platform: safePlatform(firstTrain.originPlatform),
      dayNote: dayNoteFor(departMs, nowMs),
      departEpoch: departMs,
    });
  }

  return summaries;
}

/**
 * Summarise every travel in the response, unfiltered, with `dayNote` relative
 * to `refMs`. Used for day timetables (first / last / all), where a train that
 * already left must still count as the day's first train.
 */
export function summarizeAll(result: RailApiGetRoutesResult, refMs: number): TrainSummary[] {
  const summaries: TrainSummary[] = [];
  for (const travel of result.result.travels) {
    const firstTrain: Train | undefined = travel.trains[0];
    if (!firstTrain) continue;
    const departMs = new Date(travel.departureTime).getTime();
    if (!Number.isFinite(departMs)) continue; // same rule as extractTrains
    summaries.push({
      departHHMM: toJerusalemHHMM(travel.departureTime),
      arriveHHMM: toJerusalemHHMM(travel.arrivalTime),
      delayMin: safeDelay(firstTrain.trainPosition?.calcDiffMinutes),
      platform: safePlatform(firstTrain.originPlatform),
      dayNote: dayNoteFor(departMs, refMs),
      departEpoch: departMs,
    });
  }
  return summaries;
}

/** Trains departing within this window of "now" keep their live status. */
const LIVE_WINDOW_MS = 60 * 60_000;

/**
 * Day lists (first / last / all) decide "departed" from the scheduled departure
 * alone — no delay, no live position — so a train is never both listed as
 * remaining and tagged departed. (The next-trains path keeps its live filter.)
 */
export function isDeparted(summary: TrainSummary, nowMs: number): boolean {
  return Number.isFinite(summary.departEpoch) && summary.departEpoch < nowMs - PAST_GRACE_MS;
}

/**
 * Compact line for day lists (first / last / all): plain "HH:MM → HH:MM".
 * Live status and platform only mean something for a train about to leave, so
 * trains within an hour of `nowMs` get the full line (minus the day marker —
 * the header already names the day); a departed train is tagged "departed".
 */
export function formatCompactLine(summary: TrainSummary, nowMs: number): string {
  const { departHHMM, arriveHHMM, departEpoch } = summary;
  const base = `${departHHMM} → ${arriveHHMM}`;
  if (!Number.isFinite(departEpoch)) return base;
  if (isDeparted(summary, nowMs)) return `${base} · departed`;
  if (departEpoch - nowMs <= LIVE_WINDOW_MS) {
    return formatTrainLine({ ...summary, dayNote: '' });
  }
  return base;
}

export function formatTrainLine(summary: TrainSummary): string {
  const { departHHMM, arriveHHMM, delayMin, platform, dayNote } = summary;

  const status = delayMin <= 0 ? 'on time' : `+${delayMin} min`;
  const platPart = platform ? ` · plat ${platform}` : '';
  const dayPart = dayNote ? ` · ${dayNote}` : '';

  return `${departHHMM} → ${arriveHHMM} · ${status}${platPart}${dayPart}`;
}
