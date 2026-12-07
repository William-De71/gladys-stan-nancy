import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  zipEntries,
  readEntry,
  splitCsvLine,
  eachRow,
  gtfsSeconds,
  serviceDates,
  readGtfs,
  cleanName,
} from '../src/gtfs.js';
import { GTFS_ZIP, makeZip, gtfsFiles } from './helpers/fixtures.js';

test('a zip, deflated or stored, read through its central directory', async () => {
  for (const store of [false, true]) {
    const zip = makeZip({ 'a.txt': 'héllo', 'dir/b.txt': 'b' }, { store });
    const entries = zipEntries(zip);
    assert.deepEqual([...entries.keys()], ['a.txt', 'b.txt']);
    assert.equal((await readEntry(zip, entries, 'a.txt')).toString('utf8'), 'héllo');
    assert.equal(await readEntry(zip, entries, 'none.txt'), null);
  }
  assert.throws(() => zipEntries(Buffer.from('not a zip at all, not at all')), {
    kind: 'invalid',
  });
});

test('CSV: quotes, CRLF, a byte order mark', () => {
  assert.deepEqual(splitCsvLine('a,"b, c",d'), ['a', 'b, c', 'd']);
  assert.deepEqual(splitCsvLine('"say ""hi""",x'), ['say "hi"', 'x']);
  const rows = [];
  eachRow(Buffer.from('﻿id,name\r\n1,"Gare, Nancy"\r\n\r\n2,GARE\r\n'), (row, column) =>
    rows.push([row[column('id')], row[column('name')]]),
  );
  assert.deepEqual(rows, [
    ['1', 'Gare, Nancy'],
    ['2', 'GARE'],
  ]);
  eachRow(null, () => assert.fail('no row'));
});

test('GTFS times beyond midnight; the dates of the services', () => {
  assert.equal(gtfsSeconds('06:43:00'), 6 * 3600 + 43 * 60);
  assert.equal(gtfsSeconds('25:10:30'), 25 * 3600 + 10 * 60 + 30);
  assert.equal(gtfsSeconds('soon'), null);
  const calendar = Buffer.from(
    'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\n' +
      'WEEK,1,1,1,1,1,0,0,20261001,20261231\n',
  );
  const dates = Buffer.from(
    'service_id,date,exception_type\nWEEK,20261028,2\nSUN,20261101,1\nOLD,20250101,1\n',
  );
  assert.deepEqual(Object.fromEntries(serviceDates(calendar, dates, '20261026', '20261102')), {
    WEEK: ['20261026', '20261027', '20261029', '20261030', '20261102'],
    SUN: ['20261101'],
  });
});

test('names as written, spaces tidied', () => {
  assert.equal(cleanName('  Place  Stanislas - Dom Calmet '), 'Place Stanislas - Dom Calmet');
  assert.equal(cleanName('Gare - Saint-Léon'), 'Gare - Saint-Léon');
  assert.equal(cleanName(undefined), '');
});

test('the GTFS of Stan: reference data, then the departures of some platforms', async () => {
  const reference = await readGtfs(GTFS_ZIP);
  // The routes that run (all route_type 3: the Tempo lines are buses); the
  // route ids are numbers ("1" for T1); no sort order. The evening line
  // FLEXO is left out.
  assert.deepEqual(
    reference.routes.map((route) => [route.id, route.shortName, route.type, route.sortOrder]),
    [
      ['11', '11', 3, null],
      ['12', '12', 3, null],
      ['13', '13', 3, null],
      ['15', '15', 3, null],
      ['16', '16', 3, null],
      ['2', 'T2', 3, null],
      ['3', 'T3', 3, null],
      ['4', 'T4', 3, null],
      ['5', 'T5', 3, null],
      ['1', 'T1', 3, null],
      ['7', 'Corol', 3, null],
    ],
  );
  // The platforms only: the stations (location_type 1, "18") are skipped,
  // and so is the made-up platform of FLEXO.
  assert.equal(reference.stops.length, 605);
  assert.equal(reference.timetable, null);
  assert.ok(!reference.stops.some((stop) => stop.id === '18'));
  assert.ok(!reference.stops.some((stop) => /flexo/i.test(stop.name)));
  assert.deepEqual(
    reference.stops
      .filter((stop) => stop.name === 'Place Charles III - Point Central')
      .map((stop) => stop.id),
    ['NYCOU0', 'NYMAR0'],
  );
  // The names as Stan writes them, accents included.
  assert.ok(reference.stops.some((stop) => stop.name === 'Gare - Saint-Léon'));
  assert.ok(reference.stops.some((stop) => stop.name === 'Essey Mouzimpré'));
  // Gare - Saint-Léon: the T1 at TRLEO0 / TRLEO1, the other lines at NYKEN1.
  const lines = (id) => [...reference.linesByStop[id]].sort();
  assert.deepEqual(lines('TRLEO0'), ['1']);
  assert.deepEqual(lines('NYKEN1'), ['11', '16', '2', '3', '4', '7']);
  assert.deepEqual(lines('NYCOU0'), ['11', '12', '13', '15', '2', '4', '5', '7']);
  const ids = ['NYCOU0', 'NYMAR0'];
  const { timetable } = await readGtfs(GTFS_ZIP, {
    stopIds: new Set(ids),
    from: '20261207',
    to: '20261208',
  });
  assert.equal(timetable.rows.length, 50);
  assert.deepEqual(
    ids.map((id) => timetable.rows.filter((row) => row[1] === id).length),
    [26, 24],
  );
  // calendar.txt and calendar_dates.txt: the Monday, then the Tuesday morning.
  assert.deepEqual(timetable.services, {
    '11707:4-7-127': ['20261207'],
    '11707:5-7-127': ['20261208'],
  });
  // The destination: the name of the last stop ("Vand. Roberval" in the
  // GTFS).
  assert.deepEqual(timetable.trips['STAN-S1-3_13599287'], [
    '5',
    '11707:4-7-127',
    'Vandoeuvre Roberval',
    0,
  ]);
  for (const [tripId, stopId, seconds] of timetable.rows) {
    assert.ok(ids.includes(stopId));
    assert.ok(seconds >= 5 * 3600 && seconds <= 21 * 3600, `${tripId} ${seconds}`);
    const trip = timetable.trips[tripId];
    assert.ok(timetable.services[trip[1]].length > 0, tripId);
  }
  // A terminus is an arrival, never a departure: the last stop of a trip
  // (its highest stop_sequence).
  const files = gtfsFiles();
  const rows = files['stop_times.txt']
    .trim()
    .split('\n')
    .slice(1)
    .map((line) => line.split(','));
  const tripId = rows.at(-1)[0];
  const last = rows
    .filter((row) => row[0] === tripId)
    .sort((a, b) => Number(b[4]) - Number(a[4]))[0];
  const { timetable: end } = await readGtfs(GTFS_ZIP, {
    stopIds: new Set([last[3]]),
    from: '20261206',
    to: '20261213',
  });
  assert.ok(!end.rows.some(([id]) => id === last[0]));
});

test('on demand (pickup_type 2): never a departure', async () => {
  // Stan sends no call on demand today: a call of the T5 at Point Central
  // turned on demand by hand is no departure.
  const trip = 'STAN-S1-3_13599287';
  const files = gtfsFiles();
  const regular = `${trip},19:48:00,19:48:00,NYCOU0,12,,,3976`;
  assert.ok(files['stop_times.txt'].includes(regular));
  const range = { stopIds: new Set(['NYCOU0']), from: '20261207', to: '20261207' };
  const { timetable } = await readGtfs(GTFS_ZIP, range);
  assert.ok(timetable.rows.some(([tripId]) => tripId === trip));
  const onDemand = files['stop_times.txt'].replace(
    regular,
    `${trip},19:48:00,19:48:00,NYCOU0,12,2,2,3976`,
  );
  const { timetable: booked } = await readGtfs(
    makeZip({ ...files, 'stop_times.txt': onDemand }),
    range,
  );
  assert.ok(!booked.rows.some(([tripId]) => tripId === trip));
});

test('the evening line FLEXO, through a made-up platform, is left out', async () => {
  const files = gtfsFiles();
  assert.ok(files['trips.txt'].includes('FLEXO,11707:4-7-127,STAN-S1-3_13667074,FLEXO,'));
  assert.ok(files['stops.txt'].includes('FLEXO0,4840253,FLEXO SOIREE,'));
  const reference = await readGtfs(GTFS_ZIP);
  assert.ok(!reference.routes.some((route) => /^FLEX/.test(route.id)));
  assert.ok(!Object.values(reference.linesByStop).flat().includes('FLEXO'));
  // Its made-up platform is no stop; Nancy Gare - République, where it
  // leaves from, is.
  assert.ok(!reference.stops.some((stop) => stop.id === 'FLEXO0'));
  assert.ok(reference.stops.some((stop) => stop.id === 'NYREP0'));
  const all = new Set(reference.stops.map((stop) => stop.id));
  const { timetable } = await readGtfs(GTFS_ZIP, {
    stopIds: all,
    from: '20261207',
    to: '20261207',
  });
  assert.ok(!Object.keys(timetable.trips).includes('STAN-S1-3_13667074'));
});

test('destinations: the last stop of the trip, whatever the headsign', async () => {
  const files = {
    'routes.txt': 'route_id,route_short_name,route_type\nR,9,3\n',
    'stops.txt':
      'stop_id,stop_name,stop_lat,stop_lon\nS1,Un,48.00,0.19\nS2,Deux Sèvres,48.01,0.19\n',
    'trips.txt':
      'route_id,service_id,trip_id,trip_headsign\nR,W,t1,DEUX SEVRES\nR,W,t2,Aller\nR,W,t3,\n',
    'calendar.txt':
      'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\n' +
      'W,1,1,1,1,1,1,1,20261201,20261231\n',
    'stop_times.txt':
      'trip_id,arrival_time,departure_time,stop_id,stop_sequence,pickup_type\n' +
      't1,08:00:00,08:00:00,S1,1,0\nt1,08:05:00,08:05:00,S2,2,0\n' +
      't2,09:00:00,09:00:00,S1,1,\nt2,09:05:00,09:05:00,S2,2,\n' +
      't3,10:00:00,10:00:00,S1,1,2\nt3,10:05:00,10:05:00,S2,2,2\n',
  };
  const zip = makeZip(files);
  const reference = await readGtfs(zip);
  assert.deepEqual(reference.linesByStop, { S1: ['R'], S2: ['R'] });
  const { timetable } = await readGtfs(zip, {
    stopIds: new Set(['S1']),
    from: '20261203',
    to: '20261203',
  });
  assert.deepEqual(
    timetable.rows.map(([tripId]) => [tripId, timetable.trips[tripId][2]]),
    [
      ['t1', 'Deux Sèvres'],
      ['t2', 'Deux Sèvres'],
    ],
  );
  // A line on demand everywhere is no line.
  const onDemand = await readGtfs(
    makeZip({
      ...files,
      'stop_times.txt': files['stop_times.txt'].replace(/,0\n/g, ',2\n').replace(/,\n/g, ',2\n'),
    }),
  );
  assert.deepEqual(onDemand.routes, []);
});

test('a GTFS without its files is refused', async () => {
  await assert.rejects(readGtfs(makeZip({ 'agency.txt': 'agency_id\n1\n' })), {
    kind: 'invalid',
  });
});
