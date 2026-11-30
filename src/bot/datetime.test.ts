import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  combine,
  type DateSlot,
  describeDay,
  resolveDate,
  resolvePick,
  resolveTime,
  type TimeSlot,
} from './datetime.ts';

// Fixed reference instant: 2026-06-22 12:00 Asia/Jerusalem (IDT, UTC+3) → 09:00Z.
const NOW = new Date(Date.UTC(2026, 5, 22, 9, 0, 0));

/** Render an instant as Jerusalem "YYYY-MM-DD HH:MM" — host-TZ independent. */
function jeru(d: Date): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jerusalem',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
    .format(d)
    .replace(',', '');
}

describe('resolveDate', () => {
  it('resolves "now"', () => {
    assert.deepEqual(resolveDate('now', NOW), { kind: 'now' });
  });

  it('resolves "today" to the Jerusalem date of now', () => {
    assert.deepEqual(resolveDate('today', NOW), { kind: 'date', y: 2026, m: 6, d: 22 });
  });

  it('resolves "tomorrow" to the next Jerusalem day', () => {
    assert.deepEqual(resolveDate('tomorrow', NOW), { kind: 'date', y: 2026, m: 6, d: 23 });
  });

  it('resolves "D/M" with the current year', () => {
    assert.deepEqual(resolveDate('17/09', NOW), { kind: 'date', y: 2026, m: 9, d: 17 });
  });

  it('resolves "D/M/YYYY"', () => {
    assert.deepEqual(resolveDate('17/09/2027', NOW), { kind: 'date', y: 2027, m: 9, d: 17 });
  });

  it('resolves Hebrew "עכשיו" (now)', () => {
    assert.deepEqual(resolveDate('עכשיו', NOW), { kind: 'now' });
  });

  it('resolves Hebrew "היום" (today), incl. final-letter normalization', () => {
    assert.deepEqual(resolveDate('היום', NOW), { kind: 'date', y: 2026, m: 6, d: 22 });
    // Padded / wrapped in an RTL mark still resolves (normalize() strips them).
    assert.deepEqual(resolveDate(' ‏היום ', NOW), { kind: 'date', y: 2026, m: 6, d: 22 });
  });

  it('resolves Hebrew "מחר" (tomorrow)', () => {
    assert.deepEqual(resolveDate('מחר', NOW), { kind: 'date', y: 2026, m: 6, d: 23 });
  });

  it('rejects weekday words (Phase 2)', () => {
    assert.equal(resolveDate('sunday', NOW), null);
    assert.equal(resolveDate('ראשון', NOW), null);
  });

  it('rejects garbage', () => {
    assert.equal(resolveDate('banana', NOW), null);
  });

  it('rejects out-of-range month/day', () => {
    assert.equal(resolveDate('40/13', NOW), null);
  });

  it('rejects a bare hour (that is a time, not a date)', () => {
    assert.equal(resolveDate('8', NOW), null);
  });
});

describe('resolveTime', () => {
  it('resolves "now"', () => {
    assert.deepEqual(resolveTime('now'), { kind: 'now' });
  });

  it('resolves Hebrew "עכשיו" (now)', () => {
    assert.deepEqual(resolveTime('עכשיו'), { kind: 'now' });
  });

  it('resolves "HH:MM"', () => {
    assert.deepEqual(resolveTime('17:00'), { kind: 'hm', hh: 17, mm: 0 });
    assert.deepEqual(resolveTime('12:30'), { kind: 'hm', hh: 12, mm: 30 });
  });

  it('resolves a bare hour as HH:00 (24h)', () => {
    assert.deepEqual(resolveTime('7'), { kind: 'hm', hh: 7, mm: 0 });
    assert.deepEqual(resolveTime('19'), { kind: 'hm', hh: 19, mm: 0 });
    assert.deepEqual(resolveTime('8'), { kind: 'hm', hh: 8, mm: 0 });
  });

  it('rejects an invalid time', () => {
    assert.equal(resolveTime('25:00'), null);
    assert.equal(resolveTime('12:60'), null);
    assert.equal(resolveTime('24'), null);
    assert.equal(resolveTime('banana'), null);
  });
});

describe('combine', () => {
  it('date "now" returns now unchanged', () => {
    const out = combine({ kind: 'now' }, { kind: 'now' }, NOW);
    assert.equal(out.getTime(), NOW.getTime());
  });

  it('explicit date + explicit time → that Jerusalem wall-clock', () => {
    const date: DateSlot = { kind: 'date', y: 2026, m: 6, d: 23 };
    const time: TimeSlot = { kind: 'hm', hh: 17, mm: 0 };
    assert.equal(jeru(combine(date, time, NOW)), '23/06/2026 17:00');
  });

  it('explicit date + time "now" → chosen day at the current Jerusalem time', () => {
    const date: DateSlot = { kind: 'date', y: 2026, m: 6, d: 23 };
    // NOW is 12:00 Jerusalem, so the result is 23 Jun 12:00.
    assert.equal(jeru(combine(date, { kind: 'now' }, NOW)), '23/06/2026 12:00');
  });

  it('resolves a winter date across DST (offset is computed, not hard-coded)', () => {
    // Jan 2026: Jerusalem is UTC+2 (IST). 08:00 wall-clock must round-trip.
    const date: DateSlot = { kind: 'date', y: 2026, m: 1, d: 15 };
    const time: TimeSlot = { kind: 'hm', hh: 8, mm: 0 };
    assert.equal(jeru(combine(date, time, NOW)), '15/01/2026 08:00');
  });
});

describe('describeDay', () => {
  it('labels the current day "today"', () => {
    assert.equal(describeDay({ kind: 'date', y: 2026, m: 6, d: 22 }, NOW), 'today');
  });

  it('labels the next day "tomorrow"', () => {
    assert.equal(describeDay({ kind: 'date', y: 2026, m: 6, d: 23 }, NOW), 'tomorrow');
  });

  it('labels any other day "on D/M"', () => {
    assert.equal(describeDay({ kind: 'date', y: 2026, m: 9, d: 17 }, NOW), 'on 17/9');
  });
});

describe('day picks', () => {
  it('resolvePick accepts English and Hebrew words', () => {
    assert.equal(resolvePick('first'), 'first');
    assert.equal(resolvePick('LAST'), 'last');
    assert.equal(resolvePick('all'), 'all');
    assert.equal(resolvePick('full day'), 'all');
    assert.equal(resolvePick('all day'), 'all');
    assert.equal(resolvePick('ראשונה'), 'first');
    assert.equal(resolvePick('אחרונה'), 'last');
    assert.equal(resolvePick('אחרון'), 'last');
    assert.equal(resolvePick('הכל'), 'all');
    assert.equal(resolvePick('הכול'), 'all');
    assert.equal(resolvePick(' כל  היום '), 'all');
  });

  it('resolvePick tolerates the bidi marks Hebrew keyboards add', () => {
    assert.equal(resolvePick('\u200fאחרונה\u200f'), 'last');
  });

  it('masculine ראשון is not a pick (it also means Sunday / Rishon)', () => {
    assert.equal(resolvePick('ראשון'), null);
  });

  it('resolvePick rejects other words', () => {
    assert.equal(resolvePick('lastly'), null);
    assert.equal(resolvePick('tomorrow'), null);
    assert.equal(resolvePick('7'), null);
  });

  it('resolveTime returns a pick slot', () => {
    assert.deepEqual(resolveTime('last'), { kind: 'pick', pick: 'last' });
    assert.deepEqual(resolveTime('ראשונה'), { kind: 'pick', pick: 'first' });
    assert.deepEqual(resolveTime('all'), { kind: 'pick', pick: 'all' });
  });

  it('resolveDate does not treat picks as dates', () => {
    assert.equal(resolveDate('last', NOW), null);
  });

  it('combine with a pick → 00:00 of the chosen day', () => {
    const date: DateSlot = { kind: 'date', y: 2026, m: 6, d: 23 };
    assert.equal(jeru(combine(date, { kind: 'pick', pick: 'last' }, NOW)), '23/06/2026 00:00');
  });

  it('combine with a "now" date and a pick → 00:00 today', () => {
    assert.equal(
      jeru(combine({ kind: 'now' }, { kind: 'pick', pick: 'all' }, NOW)),
      '22/06/2026 00:00',
    );
  });

  it('combine with a pick on a winter date → 00:00 local (UTC+2)', () => {
    const date: DateSlot = { kind: 'date', y: 2026, m: 12, d: 1 };
    const out = combine(date, { kind: 'pick', pick: 'first' }, NOW);
    assert.equal(out.getTime(), Date.UTC(2026, 10, 30, 22, 0, 0));
  });
});

describe('resolveDate — calendar validation', () => {
  it('rejects days that do not exist in the month', () => {
    assert.equal(resolveDate('31/2', NOW), null);
    assert.equal(resolveDate('31/4', NOW), null);
  });

  it('accepts the last real day of each month, leap years included', () => {
    assert.deepEqual(resolveDate('28/2/2027', NOW), { kind: 'date', y: 2027, m: 2, d: 28 });
    assert.deepEqual(resolveDate('29/2/2028', NOW), { kind: 'date', y: 2028, m: 2, d: 29 });
    assert.deepEqual(resolveDate('30/4', NOW), { kind: 'date', y: 2027, m: 4, d: 30 });
    assert.deepEqual(resolveDate('31/12', NOW), { kind: 'date', y: 2026, m: 12, d: 31 });
  });

  it('29/2 in a non-leap year means the next day, 1 March', () => {
    assert.deepEqual(resolveDate('29/2/2027', NOW), { kind: 'date', y: 2027, m: 3, d: 1 });
  });

  it('rejects years outside 2000–2099', () => {
    assert.equal(resolveDate('1/1/0000', NOW), null);
    assert.equal(resolveDate('1/1/1999', NOW), null);
    assert.equal(resolveDate('31/12/9999', NOW), null);
    assert.deepEqual(resolveDate('1/1/2027', NOW), { kind: 'date', y: 2027, m: 1, d: 1 });
  });
});

describe('resolveDate — a past D/M means next year', () => {
  // NOW is 22 Jun 2026.
  it('a day earlier this year rolls to next year', () => {
    assert.deepEqual(resolveDate('1/1', NOW), { kind: 'date', y: 2027, m: 1, d: 1 });
    assert.deepEqual(resolveDate('21/6', NOW), { kind: 'date', y: 2027, m: 6, d: 21 });
  });

  it('today and later days stay in the current year', () => {
    assert.deepEqual(resolveDate('22/6', NOW), { kind: 'date', y: 2026, m: 6, d: 22 });
    assert.deepEqual(resolveDate('23/6', NOW), { kind: 'date', y: 2026, m: 6, d: 23 });
  });

  it('works across the year end (1/1 asked in December)', () => {
    const dec30 = new Date(Date.UTC(2026, 11, 30, 10, 0, 0)); // 30 Dec 2026, 12:00 IST
    assert.deepEqual(resolveDate('1/1', dec30), { kind: 'date', y: 2027, m: 1, d: 1 });
    assert.deepEqual(resolveDate('31/12', dec30), { kind: 'date', y: 2026, m: 12, d: 31 });
  });

  it('checks 29/2 against the year it lands in', () => {
    const jun2027 = new Date(Date.UTC(2027, 5, 1, 9, 0, 0));
    assert.deepEqual(resolveDate('29/2', jun2027), { kind: 'date', y: 2028, m: 2, d: 29 });
    // Lands in 2027 (not a leap year) → the next day, 1 Mar 2027.
    assert.deepEqual(resolveDate('29/2', NOW), { kind: 'date', y: 2027, m: 3, d: 1 });
  });

  it('"today" is the Jerusalem day even when UTC is still on the previous day', () => {
    // 30 Nov 2026 22:30Z = 1 Dec 00:30 in Jerusalem (UTC+2).
    const late = new Date(Date.UTC(2026, 10, 30, 22, 30, 0));
    assert.deepEqual(resolveDate('1/12', late), { kind: 'date', y: 2026, m: 12, d: 1 });
    assert.deepEqual(resolveDate('30/11', late), { kind: 'date', y: 2027, m: 11, d: 30 });
    assert.deepEqual(resolveDate('today', late), { kind: 'date', y: 2026, m: 12, d: 1 });
  });

  it('an explicit year is used as given', () => {
    assert.deepEqual(resolveDate('1/1/2026', NOW), { kind: 'date', y: 2026, m: 1, d: 1 });
  });
});
