import { type DateSlot, type DayPick, resolveDate, resolvePick } from './datetime.ts';
import { normalize } from './normalize.ts';
import type { BotRoute, BotWindow } from './types.ts';

export type ParseResult = { kind: 'route'; route: BotRoute } | { kind: 'menu' };

/**
 * Parse user input text and resolve to a route or a menu prompt.
 *
 * Rule order (§5.1):
 * (a) If the text begins with an integer (leading whitespace allowed):
 *     - value in 1..routes.length → that route (by 1-based index; trailing text ignored)
 *     - value out of range         → menu
 * (b) Else: exact normalized full-text alias match
 *     (normalize(text) === normalize(alias) for any alias of any route) → that route
 * (c) Else → menu
 */
export function parseInput(text: string, routes: BotRoute[]): ParseResult {
  // Rule (a): leading integer
  const intMatch = text.match(/^\s*(\d+)/);
  if (intMatch !== null) {
    const n = parseInt(intMatch[1], 10);
    if (n >= 1 && n <= routes.length) {
      // Find the route whose .index === n (1-based)
      const route = routes.find((r) => r.index === n);
      if (route !== undefined) {
        return { kind: 'route', route };
      }
    }
    // Integer present but out of range (or no matching index) → menu
    return { kind: 'menu' };
  }

  // Rule (b): exact normalized alias match
  const normalizedText = normalize(text);
  for (const route of routes) {
    for (const alias of route.aliases) {
      if (normalize(alias) === normalizedText) {
        return { kind: 'route', route };
      }
    }
  }

  // Rule (c): no match → menu
  return { kind: 'menu' };
}

/** A saved route plus a day pick: "home all", "work tomorrow last", "אחרונה בית". */
export interface SavedPick {
  route: BotRoute;
  date: DateSlot;
  pick: DayPick;
}

/** A saved route named by its whole text: a bare menu number or an exact alias. */
function savedRoute(text: string, routes: BotRoute[]): BotRoute | undefined {
  if (/^\d+$/.test(text)) return routes.find((r) => r.index === Number(text));
  return routes.find((r) => r.aliases.some((a) => normalize(a) === text));
}

/**
 * Parse "<route> [date] <pick>" or "<pick> [date] <route>" for a saved route,
 * e.g. "home all", "2 tomorrow last", "last home", "בית מחר הכל". The date is
 * optional (default today) and may sit on either side of the route. Returns
 * null unless every word is accounted for, so plain "home" / "2" and any free
 * text keep their existing meaning.
 */
export function parseSavedPick(text: string, routes: BotRoute[], now: Date): SavedPick | null {
  const words = normalize(text).split(' ');
  if (words.length < 2 || words.length > 5) return null;

  // The pick word(s) — one or two words ("כל היום") — at either end.
  const splits: Array<[DayPick, string[]]> = [];
  for (const n of [2, 1]) {
    if (words.length <= n) continue;
    const tail = resolvePick(words.slice(-n).join(' '));
    if (tail !== null) splits.push([tail, words.slice(0, -n)]);
    const head = resolvePick(words.slice(0, n).join(' '));
    if (head !== null) splits.push([head, words.slice(n)]);
  }

  for (const [pick, rest] of splits) {
    // Optional single-word date at either end of what is left.
    const options: Array<[string[], string | null]> = [[rest, null]];
    if (rest.length > 1) {
      options.push([rest.slice(0, -1), rest[rest.length - 1]]);
      options.push([rest.slice(1), rest[0]]);
    }
    for (const [routeWords, dateWord] of options) {
      const date = resolveDate(dateWord ?? 'today', now);
      if (date === null) continue;
      const route = savedRoute(routeWords.join(' '), routes);
      if (route !== undefined) return { route, date, pick };
    }
  }
  return null;
}

/**
 * Given the current time and a list of time windows, return the route_key
 * of the first window whose [start, end) interval contains the current
 * Asia/Jerusalem local time, or null if no window matches or the matching
 * window has no route_key.
 *
 * Windows are "HH:mm" strings and do not cross midnight.
 */
export function resolveEager(now: Date, windows: BotWindow[]): string | null {
  // Format current time as HH:mm in Asia/Jerusalem
  const timeStr = now.toLocaleTimeString('en-GB', {
    timeZone: 'Asia/Jerusalem',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  for (const window of windows) {
    if (timeStr >= window.start && timeStr < window.end) {
      return window.route_key ?? null;
    }
  }

  return null;
}
