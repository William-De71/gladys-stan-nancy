import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  directionTerms,
  serviceStart,
  indexTripUpdates,
  applyRealtime,
  buildPassages,
  minutesLeft,
  upcomingPassages,
  cancelledPassages,
  routeOf,
} from '../src/departures.js';
import { decodeFeed } from '../src/gtfs-rt.js';
import {
  NOW,
  TRIP_UPDATES,
  encodeFeed,
  paris,
  passage,
  fixturePassages,
  GTFS_ZIP,
} from './helpers/fixtures.js';
import { readGtfs } from '../src/gtfs.js';
import { groupStops } from '../src/network.js';

const MINUTE = 60 * 1000;
const index = (tripUpdates) => indexTripUpdates(decodeFeed(encodeFeed({ tripUpdates })));

test('GTFS times count from noon minus 12 hours, even when the clocks change', () => {
  assert.equal(serviceStart('20261207'), Date.parse('2026-12-06T23:00:00Z'));
  // 25 October 2026: back to winter time at 03:00. Noon minus 12 hours is
  // 01:00 summer time, not midnight.
  assert.equal(serviceStart('20261025'), Date.parse('2026-10-24T23:00:00Z'));
  // The time of the fixture is 19:46:45 of the service day of the 7th.
  assert.equal(paris('19:46:45'), NOW);
  assert.deepEqual(directionTerms('Essey Mouzimpré | Brabois'), ['essey mouzimpre', 'brabois']);
  assert.deepEqual(directionTerms(''), []);
});

test('real time: the estimate of the platform closest to the timetable', () => {
  const scheduled = paris('19:50');
  const at = (minutes) => (scheduled + minutes * MINUTE) / 1000;
  const POINT_CENTRAL = 'NYCOU0';
  const STANISLAS = 'NYPCL1';
  const SAINT_LEON = 'NYKEN1';
  const updates = index([
    {
      // A loop calls twice at one platform.
      tripId: '1',
      startDate: '20261207',
      stops: [
        { stopId: POINT_CENTRAL, time: at(-40), delay: 0 },
        { stopId: STANISLAS, time: at(-5), delay: 0 },
        { stopId: POINT_CENTRAL, time: at(3), delay: 180 },
        { stopId: POINT_CENTRAL, time: at(2), delay: 120 },
      ],
    },
    { tripId: '2', startDate: '20261207', cancelled: true },
    // A skipped platform (no time: a diversion).
    { tripId: '3', startDate: '20261207', stops: [{ stopId: POINT_CENTRAL, skipped: true }] },
    // A platform left out in the middle of a run: the platform before gives
    // its delay.
    {
      tripId: '4',
      startDate: '20261207',
      stops: [{ stopId: STANISLAS, time: at(-5) + 30, delay: 30 }],
    },
  ]);
  assert.equal(updates.get('1').startDate, '20261207');
  assert.deepEqual(applyRealtime(updates.get('1'), POINT_CENTRAL, scheduled, NOW), {
    at: scheduled + 2 * MINUTE,
    realtime: true,
    cancelled: false,
    passed: false,
  });
  assert.equal(applyRealtime(updates.get('2'), POINT_CENTRAL, scheduled, NOW).cancelled, true);
  // A cancelled trip of today says nothing of tomorrow.
  assert.equal(
    applyRealtime(updates.get('2'), POINT_CENTRAL, scheduled + 24 * 60 * MINUTE, NOW).cancelled,
    false,
  );
  assert.equal(
    applyRealtime(updates.get('3'), POINT_CENTRAL, scheduled + MINUTE, NOW).cancelled,
    true,
  );
  // No update, or one of another day: the timetable only.
  assert.deepEqual(applyRealtime(undefined, POINT_CENTRAL, scheduled, NOW), {
    at: scheduled,
    realtime: false,
    cancelled: false,
    passed: false,
  });
  assert.equal(
    applyRealtime(updates.get('1'), POINT_CENTRAL, scheduled + 24 * 60 * MINUTE, NOW).realtime,
    false,
  );
  assert.deepEqual(applyRealtime(updates.get('4'), SAINT_LEON, scheduled, NOW), {
    at: scheduled + 30000,
    realtime: true,
    cancelled: false,
    passed: false,
  });
  // A platform missing from the update of a run under way, before the
  // first platform sent (those left long ago, dropped by Stan), due within
  // half an hour, is passed.
  const missing = index([
    { tripId: '5', stops: [{ stopId: STANISLAS, time: at(45) + 60, delay: 60 }] },
  ]);
  assert.deepEqual(applyRealtime(missing.get('5'), SAINT_LEON, scheduled, NOW), {
    at: scheduled,
    realtime: false,
    cancelled: false,
    passed: true,
  });
  // Due later, it keeps its timetable.
  assert.deepEqual(applyRealtime(missing.get('5'), SAINT_LEON, scheduled + 35 * MINUTE, NOW), {
    at: scheduled + 35 * MINUTE,
    realtime: false,
    cancelled: false,
    passed: false,
  });
  // The run of another day (21 hours later) says nothing of it.
  assert.equal(
    applyRealtime(missing.get('5'), SAINT_LEON, scheduled + 21 * 60 * MINUTE, NOW).passed,
    false,
  );
  // A platform sent without a delay repeats the timetable: no estimate. A
  // run not started yet (its first platform alone, so) keeps its timetable,
  // and the platforms after it are not passed.
  const notStarted = index([{ tripId: '7', stops: [{ stopId: STANISLAS, time: at(-5) }] }]);
  assert.deepEqual(notStarted.get('7').stops, [
    { stopId: STANISLAS, at: null, delay: null, skipped: false },
  ]);
  assert.deepEqual(applyRealtime(notStarted.get('7'), SAINT_LEON, scheduled, NOW), {
    at: scheduled,
    realtime: false,
    cancelled: false,
    passed: false,
  });
  assert.equal(applyRealtime(notStarted.get('7'), STANISLAS, scheduled, NOW).realtime, false);
  // A start_date that is no date is ignored.
  assert.equal(index([{ tripId: '6', startDate: 'soon' }]).get('6').startDate, '');
});

test('the start_date of an update: another service day is not corrected', () => {
  const POINT_CENTRAL = 'NYCOU0';
  const timetable = {
    services: { W: ['20261207'] },
    trips: { t1: ['T1', 'W', 'Université', 0] },
    rows: [['t1', POINT_CENTRAL, (19 * 60 + 50) * 60]],
  };
  const update = (startDate) =>
    index([
      {
        tripId: 't1',
        startDate,
        stops: [{ stopId: POINT_CENTRAL, time: (paris('19:50') + 3 * MINUTE) / 1000, delay: 180 }],
      },
    ]);
  const today = buildPassages({
    timetable,
    stop: { ids: [POINT_CENTRAL] },
    realtime: update('20261207'),
    now: NOW,
  });
  assert.deepEqual(
    today.map((p) => [p.trip, p.realtime, p.delay]),
    [['t1@20261207', true, 3]],
  );
  // The update of the run of the 5th: today keeps its timetable.
  const other = buildPassages({
    timetable,
    stop: { ids: [POINT_CENTRAL] },
    realtime: update('20261206'),
    now: NOW,
  });
  assert.deepEqual(
    other.map((p) => [p.trip, p.realtime]),
    [['t1@20261207', false]],
  );
});

test('the real feed: runs under way, runs not started yet', async () => {
  const updates = indexTripUpdates(decodeFeed(TRIP_UPDATES));
  assert.equal(updates.size, 63);
  // The T1 towards Essey Mouzimpré due at 19:48 at Gare - Saint-Léon
  // (TRLEO0): 32 s early.
  const bus = updates.get('STAN-S1-3_13685544');
  assert.equal(bus.startDate, '');
  assert.deepEqual(
    bus.stops.find((stop) => stop.stopId === 'TRLEO0'),
    { stopId: 'TRLEO0', at: 1796669248000, delay: -32, skipped: false },
  );
  // Its first platform (CHU Brabois, TRCHU0, left at 19:30) is dropped: 23
  // platforms of 24.
  assert.equal(bus.stops.length, 23);
  assert.equal(bus.stops[0].stopId, 'TRTEC0');
  assert.ok(!bus.stops.some((stop) => stop.stopId === 'TRCHU0'));
  // The runs not started yet: their first platform alone, at its
  // timetable, without a delay — no estimate.
  const waiting = [...updates.values()].filter((update) =>
    update.stops.every((stop) => stop.at === null),
  );
  assert.equal(waiting.length, 5);
  assert.ok(waiting.every((update) => update.stops.length === 1));
  assert.deepEqual(updates.get('STAN-S1-3_13685255').stops, [
    { stopId: 'TRMZM1', at: null, delay: null, skipped: false },
  ]);
  // A run whose first platform is sent at its timetable, the next ones with
  // a delay.
  assert.deepEqual(updates.get('STAN-S1-3_13599288').stops.slice(0, 2), [
    { stopId: 'MXVIL0', at: null, delay: null, skipped: false },
    { stopId: 'MXPON1', at: 1796669234000, delay: -46, skipped: false },
  ]);
  const central = await fixturePassages('Place Charles III - Point Central');
  const timetable = await fixturePassages('Place Charles III - Point Central', {
    realtime: false,
  });
  assert.equal(central.length, timetable.length);
  assert.ok(timetable.every((p) => !p.realtime && p.delay === 0));
  assert.ok(central.slice(0, 10).every((p) => p.realtime));
});

test('the passages of a real stop: timetable, real time, filters', async () => {
  const central = await fixturePassages('Place Charles III - Point Central');
  assert.equal(central.length, 35);
  assert.equal(central.filter((p) => p.realtime).length, 32);
  assert.ok(central.every((p, i) => i === 0 || central[i - 1].at <= p.at));
  // The delay is the estimate minus the timetable.
  assert.deepEqual(
    central
      .slice(0, 5)
      .map((p) => [p.line, p.destination, p.realtime, p.delay, minutesLeft(p, NOW)]),
    [
      ['15', 'Seichamps Ecoquartier', true, 1, 1],
      ['11', 'Tomblaine Maria Deraismes', true, -2, 1],
      ['T5', 'Vandoeuvre Roberval', true, 1, 2],
      ['T2', 'Laneuveville Centre', true, -3, 5],
      ['T2', 'Laxou Sapiniere', true, -3, 5],
    ],
  );
  // Both platforms of the stop, every line calling there.
  assert.deepEqual(
    new Set(central.map((p) => p.line)),
    new Set(['T2', 'T4', 'T5', '11', '12', '13', '15', 'Corol']),
  );
  assert.deepEqual(new Set(central.map((p) => p.platform)), new Set(['NYCOU0', 'NYMAR0']));
  assert.ok(central.every((p) => p.at > NOW - 30000 && p.at <= NOW + 24 * 60 * MINUTE));
  const routes = Map.groupBy(central, routeOf);
  assert.ok([...routes.values()].every((list) => list.length <= 8));
  // Filters: the T1 (route id "1") towards Essey Mouzimpré at Gare -
  // Saint-Léon.
  const t1 = await fixturePassages('Gare - Saint-Léon', { lineId: '1', direction: 'essey' });
  assert.deepEqual(
    t1.slice(0, 4).map((p) => [p.trip.split('@')[0], p.realtime, p.delay, minutesLeft(p, NOW)]),
    [
      ['STAN-S1-3_13685544', true, -1, 0],
      ['STAN-S1-3_13685254', true, 0, 6],
      ['STAN-S1-3_13685546', true, -2, 11],
      ['STAN-S1-3_13685277', true, -2, 17],
    ],
  );
  assert.ok(t1.every((p) => p.line === 'T1' && p.platform === 'TRLEO0'));
  assert.deepEqual(buildPassages({ timetable: null, stop: { ids: [] }, now: NOW }), []);
});

test('a line silent for three hours: its first departure of the next 24 hours', async () => {
  const reference = await readGtfs(GTFS_ZIP);
  const stop = groupStops(reference.stops, reference.linesByStop).find(
    (s) => s.name === 'Place Charles III - Point Central',
  );
  const { timetable } = await readGtfs(GTFS_ZIP, {
    stopIds: new Set(stop.ids),
    from: '20261206',
    to: '20261213',
  });
  // Monday 21:30 (the fixture holds no later evening): the first Tempo
  // buses of Tuesday.
  const list = buildPassages({ timetable, stop, now: paris('21:30') });
  assert.deepEqual(
    list.map((p) => [p.line, p.destination, p.trip, p.realtime, p.at]),
    [
      ['5', 'Vandoeuvre Roberval', 'STAN-S1-3_23599282@20261208', false, paris('29:15')],
      ['2', 'Laxou Sapiniere', 'STAN-S1-3_23586484@20261208', false, paris('29:15')],
      ['4', 'Houdemont Porte Sud', 'STAN-S1-3_23656893@20261208', false, paris('29:21')],
    ],
  );
});

test('a cancelled trip or a skipped platform: a cancelled passage', async () => {
  // Stan cancelled nothing in the reading of the fixtures: a T1 at Gare -
  // Saint-Léon turned into a cancelled trip by hand, another one skipping
  // the platform (a diversion).
  const reference = await readGtfs(GTFS_ZIP);
  const stop = groupStops(reference.stops, reference.linesByStop).find(
    (s) => s.name === 'Gare - Saint-Léon',
  );
  const { timetable } = await readGtfs(GTFS_ZIP, {
    stopIds: new Set(stop.ids),
    from: '20261206',
    to: '20261213',
  });
  const realtime = index([
    { tripId: 'STAN-S1-3_13685254', cancelled: true },
    { tripId: 'STAN-S1-3_13685546', stops: [{ stopId: 'TRLEO0', skipped: true }] },
  ]);
  const passages = buildPassages({
    timetable,
    stop,
    realtime,
    now: NOW,
    lineId: '1',
    direction: 'essey',
  });
  assert.deepEqual(
    cancelledPassages(passages, NOW).map((p) => [p.trip.split('@')[0], p.destination, p.realtime]),
    [
      ['STAN-S1-3_13685254', 'Essey Mouzimpré', false],
      ['STAN-S1-3_13685546', 'Essey Mouzimpré', false],
    ],
  );
  assert.equal(upcomingPassages(passages, NOW).length, passages.length - 2);
});

test('an early vehicle gone from the platform is not announced', () => {
  const POINT_CENTRAL = 'NYCOU0';
  const timetable = {
    services: { W: ['20261207'] },
    trips: {
      t1: ['T1', 'W', 'Université', 0],
      t2: ['T1', 'W', 'Université', 0],
    },
    rows: [
      ['t1', POINT_CENTRAL, (19 * 60 + 47) * 60],
      ['t2', POINT_CENTRAL, (20 * 60 + 2) * 60],
    ],
  };
  const realtime = index([
    // t1 is ahead of its time: Point Central is already left (its estimate in the
    // past).
    { tripId: 't1', stops: [{ stopId: POINT_CENTRAL, time: NOW / 1000 - 60, delay: -137 }] },
    {
      tripId: 't2',
      stops: [{ stopId: POINT_CENTRAL, time: (NOW + 15 * MINUTE) / 1000 + 15, delay: 0 }],
    },
  ]);
  const list = buildPassages({ timetable, stop: { ids: [POINT_CENTRAL] }, realtime, now: NOW });
  assert.deepEqual(
    list.map((p) => [p.trip, p.realtime, p.delay]),
    [['t2@20261207', true, 0]],
  );
  // Without real time, the timetable.
  assert.equal(buildPassages({ timetable, stop: { ids: [POINT_CENTRAL] }, now: NOW }).length, 2);
});

test('a trip leaving from two platforms of one stop is listed once', () => {
  const timetable = {
    services: { W: ['20261207'] },
    trips: { t1: ['7', 'W', 'Laxou Plateau de Haye', 0] },
    rows: [
      ['t1', 'NYCOU0', (19 * 60 + 50) * 60],
      ['t1', 'NYMAR0', (19 * 60 + 52) * 60],
    ],
  };
  const list = buildPassages({
    timetable,
    stop: { ids: ['NYCOU0', 'NYMAR0'] },
    now: NOW,
    lineName: (id) => id,
  });
  assert.deepEqual(
    list.map((p) => [p.line, p.platform]),
    [['7', 'NYMAR0']],
  );
});

test('waits, the passages to come, the cancelled ones', () => {
  const list = [
    passage({ time: '19:46' }),
    passage({ time: '19:55', cancelled: true }),
    passage({ time: '19:58' }),
  ];
  assert.equal(minutesLeft(list[2], NOW), 11);
  assert.equal(minutesLeft(list[0], NOW), 0);
  assert.deepEqual(
    upcomingPassages(list, NOW).map((p) => p.trip),
    ['T1-19:58'],
  );
  assert.deepEqual(
    cancelledPassages(list, NOW).map((p) => p.trip),
    ['T1-19:55'],
  );
  assert.equal(routeOf(list[0]), '1|essey mouzimpre');
  assert.equal(passage({ line: '11' }).lineId, '11');
  assert.equal(passage({ line: 'T2' }).lineId, '2');
});
