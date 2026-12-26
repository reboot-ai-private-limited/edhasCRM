import { describe, expect, it } from 'vitest';
import { amendEntries, changedDates, clearedForType, dayProblem, monthRows, monthSummary, offDayLabel, planDayLabel, sortedEntries, tripLines, withDay, type DraftDay } from './plans';

describe('monthSummary / planDayLabel / sortedEntries', () => {
  it('counts days by working type', () => {
    expect(
      monthSummary([
        { workingType: 'FIELD_WORK' },
        { workingType: 'FIELD_WORK' },
        { workingType: 'MEETING' },
      ]),
    ).toBe('2 Field work · 1 Meeting');
    expect(monthSummary([])).toBe('No days planned.');
  });
  it('labels a day with its weekday in a fixed zone', () => {
    expect(planDayLabel('2026-10-05')).toBe('Mon, 5 Oct');
  });
  it('sorts entries by date without changing the input', () => {
    const input = [{ planDate: '2026-10-03' }, { planDate: '2026-10-01' }];
    expect(sortedEntries(input).map((e) => e.planDate)).toEqual(['2026-10-01', '2026-10-03']);
    expect(input[0]?.planDate).toBe('2026-10-03');
  });
});

describe('monthRows / offDayLabel', () => {
  const off = [
    { date: '2026-10-02', reason: 'HOLIDAY' as const, name: 'Gandhi Jayanti' },
    { date: '2026-10-04', reason: 'WEEKLY_OFF' as const, name: null },
  ];
  it('puts planned and locked days together in date order, flagging a planned day that is locked', () => {
    const rows = monthRows([{ planDate: '2026-10-05' }, { planDate: '2026-10-02' }], off);
    expect(rows.map((r) => [r.date, r.entry !== null, r.off?.reason ?? null])).toEqual([
      ['2026-10-02', true, 'HOLIDAY'],
      ['2026-10-04', false, 'WEEKLY_OFF'],
      ['2026-10-05', true, null],
    ]);
  });
  it('names the day', () => {
    expect(offDayLabel(off[0]!)).toBe('Holiday · Gandhi Jayanti');
    expect(offDayLabel(off[1]!)).toBe('Weekly off');
  });
});


describe('editing a month', () => {
  const day = (over: Partial<DraftDay> = {}): DraftDay => ({ workingType: 'FIELD_WORK', dayKind: 'NORMAL', workWith: [], routeIds: ['r1'], remarks: null, returnDate: null, ...over });
  const out = { id: 'o1', name: 'Out', routeType: 'OUT_STATION' as const };

  it('counts only real changes, ignoring trip filler days', () => {
    const original = { '2026-10-01': day(), '2026-10-02': day({ dayKind: 'STAY' }) };
    expect(changedDates(original, { ...original })).toEqual([]);
    expect(changedDates(original, { ...original, '2026-10-01': day({ routeIds: ['r2'] }), '2026-10-05': day() })).toEqual(['2026-10-01', '2026-10-05']);
  });
  it('sends no stay/transit days and only a trip start’s returnDate', () => {
    const body = amendEntries({ '2026-10-02': day({ dayKind: 'STAY' }), '2026-10-01': day({ routeIds: ['o1'], returnDate: '2026-10-03' }), '2026-10-04': day({ remarks: '  ' }) });
    expect(body.map((e) => e.planDate)).toEqual(['2026-10-01', '2026-10-04']);
    expect(body[0]).toMatchObject({ returnDate: '2026-10-03' });
    expect(body[1]).toMatchObject({ remarks: null });
    expect(body[1]).not.toHaveProperty('returnDate');
  });
  it('flags a field day without routes and a trip that runs over a planned or locked day', () => {
    const ctx = { routes: [out], edited: { '2026-10-02': day() }, offDates: ['2026-10-04'] };
    expect(dayProblem(day({ routeIds: [] }), '2026-10-01', ctx)).toMatch(/where the day starts/);
    // A From → To day (2026-11-26) needs both ends, and no trip.
    expect(dayProblem(day({ routeIds: [], fromPlaceId: 'p1' }), '2026-10-01', ctx)).toMatch(/where you work/);
    expect(dayProblem(day({ routeIds: [], fromPlaceId: 'p1', toPlaceId: 'p1' }), '2026-10-01', ctx)).toBeNull();
    expect(dayProblem(day({ routeIds: ['o1'], returnDate: '2026-10-03' }), '2026-10-01', ctx)).toMatch(/already planned/);
    // a trip may run over a weekly off or holiday
    expect(dayProblem(day({ routeIds: ['o1'], returnDate: '2026-10-05' }), '2026-10-03', { ...ctx, edited: {} })).toBeNull();
    expect(dayProblem(day({ routeIds: ['r1'], returnDate: '2026-10-05' }), '2026-10-03', ctx)).toMatch(/out-station/);
    expect(dayProblem(day({ routeIds: ['o1'], returnDate: '2026-10-09' }), '2026-10-06', { ...ctx, edited: {} })).toBeNull();
  });
  it('drops a trip’s filler days when its first day is changed or cleared', () => {
    const edited = { '2026-10-01': day({ routeIds: ['o1'], returnDate: '2026-10-03' }), '2026-10-02': day({ dayKind: 'STAY' }), '2026-10-03': day({ dayKind: 'TRANSIT' }) };
    expect(Object.keys(withDay(edited, '2026-10-01', null))).toEqual([]);
    expect(Object.keys(withDay(edited, '2026-10-01', day()))).toEqual(['2026-10-01']);
  });
  it('drops routes, colleagues and trip when the type is not a field day', () => {
    const strike = clearedForType(day({ workingType: 'STRIKE', routeIds: ['o1'], workWith: ['u1'], returnDate: '2026-10-05', remarks: 'x' }));
    expect(strike).toMatchObject({ routeIds: [], workWith: [], returnDate: null, remarks: 'x' });
    const keep = day({ workingType: 'DOCTOR_CAMPAIGN', routeIds: ['r1'], workWith: ['u1'] });
    expect(clearedForType(keep)).toBe(keep);
  });
  it('never sends routes or a trip for a non-field day, and refuses them in the check', () => {
    const stale = day({ workingType: 'MEETING', routeIds: ['r1'], workWith: ['u1'], returnDate: '2026-10-05' });
    expect(amendEntries({ '2026-10-01': stale })[0]).toMatchObject({ routeIds: [], workWith: [] });
    expect(amendEntries({ '2026-10-01': stale })[0]).not.toHaveProperty('returnDate');
    expect(dayProblem(stale, '2026-10-01', { routes: [], edited: {}, offDates: [] })).toMatch(/Only a field work/);
    expect(dayProblem(day({ workingType: 'STRIKE', routeIds: [] }), '2026-10-01', { routes: [], edited: {}, offDates: [] })).toBeNull();
  });
});

describe('tripLines', () => {
  it('says leave, stay, then in transit, each with the real route', () => {
    expect(tripLines('2026-11-02', '2026-11-05', ['SILIGURI to GANGTOK'])).toEqual([
      'Mon, 2 Nov · Leaves (SILIGURI to GANGTOK)',
      'Tue, 3 Nov · Stay (SILIGURI to GANGTOK)',
      'Wed, 4 Nov · Stay (SILIGURI to GANGTOK)',
      'Thu, 5 Nov · In transit, back home (SILIGURI to GANGTOK)',
    ]);
  });
  it('has no stay for a one-night trip', () => {
    expect(tripLines('2026-11-02', '2026-11-03', ['SILIGURI to GANGTOK'])).toHaveLength(2);
  });
});

describe('a From → To day (2026-11-26)', () => {
  const day = (over: Partial<DraftDay> = {}): DraftDay => ({ workingType: 'FIELD_WORK', dayKind: 'NORMAL', workWith: [], routeIds: [], remarks: null, returnDate: null, ...over });
  it('is sent as its two places, with no routes and no trip; the server finds the route', () => {
    const edited = { '2026-10-01': day({ routeIds: ['old'], fromPlaceId: 'p1', toPlaceId: 'p2', returnDate: '2026-10-03' }) };
    expect(amendEntries(edited)).toEqual([
      { planDate: '2026-10-01', workingType: 'FIELD_WORK', workWith: [], routeIds: [], fromPlaceId: 'p1', toPlaceId: 'p2', workAt: null, returnDay: null, remarks: null },
    ]);
  });

  it('keeps which end the day works at (2026-12-04): sent with the places, and a change to it counts as a change to the day', () => {
    const back = day({ routeIds: [], fromPlaceId: 'gtk', toPlaceId: 'slg', workAt: 'FROM' });
    expect(amendEntries({ '2026-10-01': back })[0]).toMatchObject({ fromPlaceId: 'gtk', toPlaceId: 'slg', workAt: 'FROM' });
    expect(changedDates({ '2026-10-01': back }, { '2026-10-01': { ...back, workAt: 'TO' } })).toEqual(['2026-10-01']);
    expect(changedDates({ '2026-10-01': back }, { '2026-10-01': { ...back } })).toEqual([]);
  });
});
