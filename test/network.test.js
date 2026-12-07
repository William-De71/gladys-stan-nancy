import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

import {
  fold,
  slug,
  lineOf,
  byLine,
  groupStops,
  findLine,
  findStop,
  shortId,
  searchStops,
  gtfsDate,
  createNetwork,
  MODES,
} from '../src/network.js';
import { readGtfs } from '../src/gtfs.js';
import { createStanClient } from '../src/stan-api.js';
import { createStore } from '../src/store.js';
import { newDaySince } from '../src/time.js';
import {
  GTFS_ZIP,
  NOW,
  TZ,
  fakeStan,
  makeZip,
  gtfsFiles,
  GTFS_URL,
  TRIP_UPDATES_URL,
  storePath,
  silent,
  GTFS_LAST_MODIFIED,
} from './helpers/fixtures.js';
import { fingerprint } from '../src/stan-api.js';

const reference = await readGtfs(GTFS_ZIP);
const lines = reference.routes.map(lineOf).sort(byLine);
const stops = groupStops(reference.stops, reference.linesByStop);

test('names folded for comparisons, slugs for the ids', () => {
  assert.equal(fold('Place Stanislas - Dom Calmet'), 'place stanislas dom calmet');
  assert.equal(fold('Gare - Saint-Léon'), 'gare saint leon');
  assert.equal(slug("Fléville l'Orée du Bois"), 'fleville-l-oree-du-bois');
  assert.equal(slug('Essey Mouzimpré'), 'essey-mouzimpre');
  assert.equal(gtfsDate(NOW, TZ), '20261207');
  // The short form of a GTFS id: Stan sends plain ids.
  assert.equal(shortId('NYCOU0'), 'NYCOU0');
  assert.equal(shortId('STAN:StopPoint:NYCOU0'), 'NYCOU0');
  assert.equal(shortId(''), '');
});

test('lines: route id, public name, mode and colour, in the order of the map of Stan', () => {
  assert.deepEqual(
    lines.find((line) => line.name === 'T1'),
    {
      id: '1',
      name: 'T1',
      longName: 'Tempo 1',
      mode: 'bus',
      color: '#E30613',
      order: null,
    },
  );
  // No route_sort_order: the Tempo lines, then the numbered lines, then
  // the others (Corol). Every line is a bus.
  assert.deepEqual(
    lines.map((line) => [line.name, line.mode]),
    [
      ['T1', 'bus'],
      ['T2', 'bus'],
      ['T3', 'bus'],
      ['T4', 'bus'],
      ['T5', 'bus'],
      ['11', 'bus'],
      ['12', 'bus'],
      ['13', 'bus'],
      ['15', 'bus'],
      ['16', 'bus'],
      ['Corol', 'bus'],
    ],
  );
  // The whole network: the express 14exp among the numbered lines, the
  // names in capitals in title case, then Citadines, Corol, Pleine Lune.
  const all = [
    { id: '43', shortName: 'PLEINE LUNE', type: 3 },
    { id: '42', shortName: 'CITADINE 2', type: 3 },
    { id: '41', shortName: 'CITADINE 1', type: 3 },
    { id: '7', shortName: 'Corol', type: 3 },
    { id: '15', shortName: '15', type: 3 },
    { id: '14', shortName: '14exp', type: 3 },
    { id: '11', shortName: '11', type: 3 },
    { id: '5', shortName: 'T5', type: 3 },
    { id: '1', shortName: 'T1', type: 3 },
    { id: 'X', shortName: 'X', type: 715 },
  ]
    .map(lineOf)
    .sort(byLine);
  assert.deepEqual(
    all.map((line) => line.name),
    ['T1', 'T5', '11', '14exp', '15', 'Citadine 1', 'Citadine 2', 'Corol', 'Pleine Lune', 'X'],
  );
  assert.equal(all.at(-1).mode, MODES.BUS);
  // A network that sends its order keeps it.
  const ordered = [
    { id: '2', shortName: '2', type: 3, sortOrder: 1 },
    { id: 'T', shortName: 'T', type: 0, sortOrder: 2 },
  ]
    .map(lineOf)
    .sort(byLine);
  assert.deepEqual(
    ordered.map((line) => line.id),
    ['2', 'T'],
  );
});

test('a line is typed the way riders read it', () => {
  const id = (typed) => findLine(lines, typed)?.id ?? null;
  assert.equal(id('T1'), '1');
  assert.equal(id('t1'), '1');
  assert.equal(id('tempo 2'), '2');
  assert.equal(id('ligne T3'), '3');
  assert.equal(id('Corol'), '7');
  assert.equal(id('ligne 11'), '11');
  assert.equal(id('bus 16'), '16');
  // A number alone names the Tempo line of that number: no other line is
  // numbered 1 to 5.
  assert.equal(id('1'), '1');
  assert.equal(id('5'), '5');
  // No tram since 2023: "tram" names none.
  assert.equal(id('Tramway'), null);
  // One tram only (another network): that one.
  const single = [lineOf({ id: 'T', shortName: 'T', type: 0 })];
  assert.equal(findLine(single, 'tram')?.id, 'T');
  // The route ids that differ from the names: by name, or by route id.
  const network = [
    ...lines,
    lineOf({ id: '14', shortName: '14exp', type: 3 }),
    lineOf({ id: '41', shortName: 'CITADINE 1', type: 3 }),
  ];
  assert.equal(findLine(network, '14exp')?.id, '14');
  assert.equal(findLine(network, '14')?.id, '14');
  assert.equal(findLine(network, 'bus 14')?.id, '14');
  assert.equal(findLine(network, 'Citadine 1')?.id, '41');
  assert.equal(findLine(network, 'CITADINE 1')?.id, '41');
  assert.equal(findLine(network, 'ligne 41')?.id, '41');
  // Not in the fixture, or not a line: unknown.
  assert.equal(id('21'), null);
  assert.equal(id('Citadine'), null);
  assert.equal(id('A'), null);
  assert.equal(id(''), null);
});

test('stops: the platforms of one name in one place, their codes and lines', () => {
  assert.equal(stops.length, 350);
  // Place Charles III - Point Central: both directions of the buses.
  assert.deepEqual(
    stops.find((stop) => stop.name === 'Place Charles III - Point Central'),
    {
      code: 'place-charles-iii-point-central',
      name: 'Place Charles III - Point Central',
      ids: ['NYCOU0', 'NYMAR0'],
      platforms: ['NYCOU0', 'NYMAR0'],
      lines: ['5', '7', '12', '2', '11', '13', '15', '4'],
      lat: 48.68931,
      lon: 6.18274,
    },
  );
  // Gare - Saint-Léon: the platforms of the T1 and of the other buses.
  const station = stops.find((stop) => stop.name === 'Gare - Saint-Léon');
  assert.equal(station.code, 'gare-saint-leon');
  assert.deepEqual(station.platforms, ['NYKEN1', 'TRLEO0', 'TRLEO1']);
  assert.deepEqual(station.lines, ['7', '2', '11', '16', '3', '4', '1']);
  // "Point Central" is another stop, of the T1 (100 m away, another name).
  assert.deepEqual(stops.find((stop) => stop.name === 'Point Central').lines, ['1']);
  // Every code is unique; no homonym in the fixture (two in the network:
  // Gambetta at Maxéville and Nancy, Emile Gallé at Essey and Heillecourt).
  assert.equal(new Set(stops.map((stop) => stop.code)).size, stops.length);
  // A name in two places makes two stops, "-2" for the place of the
  // greater smallest platform id.
  const homonyms = groupStops(
    [
      { id: 'NYGAM0', code: '', name: 'Gambetta', lat: 48.69216, lon: 6.18045 },
      { id: 'MXGMB0', code: '', name: 'Gambetta', lat: 48.71257, lon: 6.16685 },
      { id: 'NYKEN1', code: '', name: 'Gare - Saint-Léon', lat: 48.68835, lon: 6.1732 },
      { id: 'TRLEO0', code: '', name: 'Gare Saint-Léon', lat: 48.68755, lon: 6.17401 },
    ],
    {},
  );
  assert.deepEqual(
    homonyms.map((stop) => [stop.code, stop.ids]),
    [
      ['gambetta', ['MXGMB0']],
      ['gambetta-2', ['NYGAM0']],
      ['gare-saint-leon', ['NYKEN1', 'TRLEO0']],
    ],
  );
});

test('a stop is typed by its name, a few of its words or a platform id', () => {
  const name = (typed) => findStop(stops, typed)?.name ?? null;
  assert.equal(name('Place Charles III - Point Central'), 'Place Charles III - Point Central');
  assert.equal(name('PLACE CHARLES III POINT CENTRAL'), 'Place Charles III - Point Central');
  assert.equal(name('place-charles-iii-point-central'), 'Place Charles III - Point Central');
  assert.equal(name('gare saint leon'), 'Gare - Saint-Léon');
  assert.equal(name('saint leon'), 'Gare - Saint-Léon');
  assert.equal(name('dom calmet'), 'Place Stanislas - Dom Calmet');
  assert.equal(name('mouzimpre'), 'Essey Mouzimpré');
  // The exact name first: "Point Central" is the stop of the T1.
  assert.equal(name('point central'), 'Point Central');
  // A platform id.
  assert.equal(name('NYCOU0'), 'Place Charles III - Point Central');
  assert.equal(name('TRLEO0'), 'Gare - Saint-Léon');
  // Several stops hold the words: the user says which.
  assert.equal(name('stanislas'), null);
  assert.equal(name('gare'), null);
  assert.equal(name('Nulle part'), null);
  assert.equal(name(''), null);
  assert.deepEqual(
    searchStops(stops, 'gare').map((stop) => stop.name),
    [
      'Gare - Joffre',
      'Gare - Pierre Semard',
      'Gare - Poirel',
      'Gare - Raymond Poincaré',
      'Gare - Saint-Léon',
      'Gare - Simone Veil',
      'Garenne - Rose Wild',
      'Garenne - Saurupt',
    ],
  );
  assert.deepEqual(searchStops(stops, '  '), []);
});

/**
 * @description A network on the fake Stan, with its store.
 * @param {object} [options] - `{ path, clock }`.
 * @returns {Promise<object>} `{ network, api, fetch, store, clock, path }`.
 */
async function network({ path = storePath(), clock = { now: NOW } } = {}) {
  const fetch = fakeStan();
  const api = createStanClient({
    fetch,
    now: () => clock.now,
    gtfsUrl: GTFS_URL,
    tripUpdatesUrl: TRIP_UPDATES_URL,
  });
  const store = createStore({ path });
  await store.load();
  return {
    network: createNetwork({
      api,
      store,
      zipPath: join(dirname(path), 'stan-nancy-gtfs.zip'),
      now: () => clock.now,
      isNewDay: (since) => newDaySince(since, clock.now, TZ),
      timeZone: TZ,
      logger: silent,
    }),
    api,
    fetch,
    store,
    clock,
    path,
  };
}

test('the timetable is read once, kept with the zip, asked again with If-Modified-Since', async () => {
  const first = await network();
  assert.equal((await first.network.lines()).length, 11);
  assert.equal((await first.network.stops()).length, 350);
  await first.network.resolveStop('dom calmet');
  assert.equal(first.fetch.calls.length, 1);
  assert.equal(first.store.data.network.version, GTFS_LAST_MODIFIED);
  assert.ok(existsSync(join(dirname(first.path), 'stan-nancy-gtfs.zip')));
  // A restart: the store and the zip, nothing downloaded.
  const restart = await network({ path: first.path });
  assert.equal((await restart.network.resolveLine('tempo 4')).id, '4');
  assert.equal(restart.fetch.calls.length, 0);
  // The next day (after 04:00): asked again, a 304, nothing read.
  restart.clock.now = NOW + 24 * 3600 * 1000;
  await restart.network.lines();
  assert.deepEqual(
    restart.fetch.calls.map((call) => [call.path, call.headers['if-modified-since']]),
    [[GTFS_URL, GTFS_LAST_MODIFIED]],
  );
  assert.equal(restart.api.requests.notModified, 1);
  // A new timetable is read: a line less.
  const files = gtfsFiles();
  restart.fetch.state.zip = makeZip({
    ...files,
    'routes.txt': files['routes.txt']
      .split('\n')
      .filter((line) => !line.startsWith('16,'))
      .join('\n'),
  });
  restart.fetch.state.lastModified = 'Sat, 05 Dec 2026 18:30:00 GMT';
  assert.equal((await restart.network.lines(true)).length, 10);
  assert.equal(restart.store.data.network.version, 'Sat, 05 Dec 2026 18:30:00 GMT');
  // A failure keeps what is known.
  restart.fetch.state.fail = 503;
  assert.equal((await restart.network.lines(true)).length, 10);
});

test('a server without Last-Modified: the zip compared by its SHA-1', async () => {
  const { network: net, fetch, store } = await network();
  fetch.state.lastModified = '';
  await net.lines();
  assert.equal(store.data.network.version, fingerprint(GTFS_ZIP));
});

test('without anything kept, a failure is an error', async () => {
  const { network: net, fetch } = await network();
  fetch.state.fail = 'network';
  await assert.rejects(net.lines(), { kind: 'unreachable' });
});

test('the timetable of the stops: built from the zip, kept while it holds them', async () => {
  const { network: net } = await network();
  const central = await net.resolveStop('Place Charles III - Point Central');
  const station = await net.resolveStop('gare saint leon');
  const first = await net.timetable([central]);
  assert.deepEqual(first.codes, ['place-charles-iii-point-central']);
  // From yesterday (by the calendar) to six days ahead.
  assert.equal(first.from, '20261206');
  assert.equal(first.to, '20261213');
  assert.ok(first.rows.length > 10);
  assert.ok(first.rows.every(([, stopId]) => central.ids.includes(stopId)));
  // Kept as is for the same stop.
  assert.equal(await net.timetable([central]), first);
  // Another stop: both.
  const both = await net.timetable([station]);
  assert.deepEqual(both.codes, ['place-charles-iii-point-central', 'gare-saint-leon']);
  assert.equal(net.describeTimetable().stops.length, 2);
  // The lines of the stop of a platform.
  assert.deepEqual(net.linesOfPlatform('TRLEO0'), ['7', '2', '11', '16', '3', '4', '1']);
  assert.equal(net.peekLine('1').name, 'T1');
  assert.equal(net.peekLine('7').name, 'Corol');
  assert.equal(net.peekLine('1').mode, 'bus');
});
