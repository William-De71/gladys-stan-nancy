// The whole integration against the fake Gladys of the SDK
// (`@gladysassistant/integration-sdk/testing`), which checks the discovered
// devices, the states and the scene events like the host API does, and a
// fake Stan serving real (reduced) open data.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';

import { createApp, SCENE_ACTIONS, ACTIONS, IDLE_INTERVAL_MS } from '../src/app.js';
import { WIDGETS } from '../src/widgets.js';
import { TRIGGERS } from '../src/events.js';
import { formatTime } from '../src/time.js';
import {
  fakeStan,
  storePath,
  silent,
  encodeFeed,
  NOW,
  TZ,
  GTFS_URL,
  TRIP_UPDATES_URL,
  GTFS_LAST_MODIFIED,
} from './helpers/fixtures.js';

const CONFIG = {
  stop_1: 'Gare - Saint-Léon',
  stop_1_line: 'tempo 1',
  stop_1_direction: 'Essey Mouzimpré',
  stop_2: 'dom calmet',
  stop_3: 'Nulle part',
  // A field of an older form: Stan has no traffic, it is ignored.
  lines: 'T1, 11',
  interval: '60',
  language: 'fr',
};
const URLS = { gtfsUrl: GTFS_URL, tripUpdatesUrl: TRIP_UPDATES_URL };
const PREFIX = 'ext:test-integration';
const GARES_T1 = `${PREFIX}:stop:gare-saint-leon_t1_essey-mouzimpre`;
const REPUBLIQUE = `${PREFIX}:stop:place-stanislas-dom-calmet`;
const MINUTE = 60 * 1000;
const TRIP_UPDATES = 'trip_updates';

/**
 * @description The integration, connected to a fake Gladys and a fake Stan.
 * @param {object} [options] - `{ config, path, logger, tripUpdates }`:
 * `tripUpdates` the feed of the first reading (the real one by default).
 * @returns {Promise<object>} `{ gladys, app, api, clock, path }`.
 */
async function startApp({
  config = CONFIG,
  path = storePath(),
  logger = silent,
  tripUpdates = null,
} = {}) {
  const clock = { now: NOW };
  const api = fakeStan();
  if (tripUpdates) {
    api.state.tripUpdates = tripUpdates;
  }
  const gladys = createFakeGladys({ config });
  const app = createApp(gladys, {
    fetch: api,
    ...URLS,
    storePath: path,
    now: () => clock.now,
    timeZone: TZ,
    timers: false,
    logger,
  });
  await gladys.connect();
  await app.whenReady();
  return { gladys, app, api, clock, path };
}

/**
 * @description A trip update written like Stan writes it: a time and a
 * delay on its platform (Stan sends no service day: none here either).
 * @param {object} passage - The passage it updates.
 * @param {object} [fields] - `{ delay }` in minutes, or `{ cancelled }`.
 * @returns {object} For encodeFeed().
 */
const updateOf = (passage, { delay = 0, cancelled = false } = {}) => ({
  tripId: passage.trip.split('@')[0],
  routeId: passage.lineId,
  cancelled,
  stops: cancelled
    ? []
    : [
        {
          stopId: passage.platform,
          time: (passage.scheduled + delay * MINUTE) / 1000,
          delay: delay * 60,
        },
      ],
});

const created = async (gladys, externalId) => {
  const device = gladys.fake.discoveredDevices.find((d) => d.external_id === externalId);
  assert.ok(device, `${externalId} is offered`);
  await gladys.fake.deviceCreated(device);
  return device;
};
const eventsOf = (gladys, key) => gladys.fake.sceneEvents.filter((event) => event.key === key);
const realtimeReads = (app) => app.api.requests.byEndpoint[TRIP_UPDATES] ?? 0;

test('two stops become two devices; unknown names are reported', async (t) => {
  const { gladys, api } = await startApp();
  t.after(() => gladys.fake.shutdown());
  assert.deepEqual(
    gladys.fake.discoveredDevices.map((device) => [device.external_id, device.name]),
    [
      [GARES_T1, 'Stan Gare - Saint-Léon (T1 → Essey Mouzimpré)'],
      [REPUBLIQUE, 'Stan Place Stanislas - Dom Calmet'],
    ],
  );
  const status = gladys.fake.connectionStatus;
  assert.equal(status.connected, true);
  assert.equal(
    status.message.fr,
    'Connecté au réseau Stan : 2 arrêt(s), temps réel lu toutes les 60 s. Inconnu ou ambigu : Nulle part.',
  );
  // The timetable once, the real time of both stops in one request; no alert.
  assert.deepEqual(
    api.calls.map((call) => call.path),
    [GTFS_URL, TRIP_UPDATES_URL],
  );
  // The first readings are a baseline: nothing fires.
  assert.deepEqual(gladys.fake.sceneEvents, []);
});

test('created devices get their states, sent again after the creation', async (t) => {
  const { gladys, app, api, clock } = await startApp();
  t.after(() => gladys.fake.shutdown());
  await created(gladys, GARES_T1);
  await created(gladys, REPUBLIQUE);
  const [next] = app.getSnapshot('gare-saint-leon_t1_essey-mouzimpre').passages;
  assert.deepEqual(
    [next.trip, next.destination, next.realtime],
    ['STAN-S1-3_13685544@20261207', 'Essey Mouzimpré', true],
  );
  assert.equal(gladys.fake.lastState(`${GARES_T1}:wait`), Math.floor((next.at - NOW) / MINUTE));
  assert.equal(gladys.fake.lastState(`${GARES_T1}:next`), 'T1 → Essey Mouzimpré · À l’approche');
  // 32 s early: an early one counts 0.
  assert.equal(gladys.fake.lastState(`${GARES_T1}:delay`), 0);
  // Place Stanislas: the 11 and the 15 at the platform.
  assert.equal(
    gladys.fake.lastState(`${REPUBLIQUE}:next`),
    '11 → Tomblaine Maria Deraismes · À l’approche',
  );
  assert.equal(gladys.fake.lastState(`${REPUBLIQUE}:following`), 0);
  // The bus gets four minutes late (still before the next one, 19:54).
  api.state.tripUpdates = encodeFeed({
    timestamp: (NOW + MINUTE) / 1000,
    tripUpdates: [updateOf(next, { delay: 4 })],
  });
  clock.now += MINUTE;
  await app.readStops();
  assert.equal(gladys.fake.lastState(`${GARES_T1}:delay`), 4);
  assert.match(gladys.fake.lastState(`${GARES_T1}:next`), /\(\+4 min de retard\)$/);
});

test('departure soon: fired close to its mark, once, between two readings too', async (t) => {
  const { gladys, app, api, clock } = await startApp({
    config: {
      stop_1: 'Gare - Saint-Léon',
      stop_1_line: 'T1',
      stop_1_direction: 'Essey Mouzimpré',
      language: 'en',
    },
  });
  t.after(() => gladys.fake.shutdown());
  // A T1 due in more than 20 minutes.
  const passage = app
    .getSnapshot('gare-saint-leon_t1_essey-mouzimpre')
    .passages.find((entry) => entry.scheduled > NOW + 20 * MINUTE);
  assert.equal(passage.trip, 'STAN-S1-3_13685247@20261207');
  clock.now += MINUTE;
  const at = clock.now + 12 * MINUTE;
  api.state.tripUpdates = encodeFeed({
    timestamp: clock.now / 1000,
    tripUpdates: [updateOf(passage, { delay: (at - passage.scheduled) / MINUTE })],
  });
  await app.readStops({ force: true });
  const ours = () =>
    eventsOf(gladys, TRIGGERS.DEPARTURE_SOON).filter(
      (event) => event.data.time === formatTime(at, TZ),
    );
  assert.deepEqual(ours(), []);
  // Seven minutes later, without a reading: the 5-minute mark (between readings).
  clock.now += 7 * MINUTE + 10000;
  await app.checkReminders();
  assert.deepEqual(
    ours().map((event) => [event.data.minutes, event.data.line, event.data.destination]),
    [['5', 'T1', 'Essey Mouzimpré']],
  );
  assert.equal(ours()[0].data.stop, `${PREFIX}:stop:gare-saint-leon_t1_essey-mouzimpre`);
  assert.match(
    ours()[0].data.summary,
    new RegExp(
      `^T1 towards Essey Mouzimpré leaves Gare - Saint-Léon in 5 min \\(${formatTime(at, TZ)}`,
    ),
  );
  await app.checkReminders();
  await app.readStops({ force: true });
  assert.equal(ours().length, 1);
});

test('departure cancelled: fired once per trip of the next hour, kept across a restart', async (t) => {
  const path = storePath();
  const config = { stop_1: 'Gare - Saint-Léon', stop_1_line: 'T1', language: 'fr' };
  const { gladys, app, api, clock } = await startApp({ config, path });
  t.after(() => gladys.fake.shutdown());
  const passage = app
    .getSnapshot('gare-saint-leon_t1')
    .passages.filter((entry) => entry.destination === 'Essey Mouzimpré')[0];
  assert.equal(formatTime(passage.scheduled, TZ), '19:48');
  api.state.tripUpdates = encodeFeed({ tripUpdates: [updateOf(passage, { cancelled: true })] });
  await app.readStops({ force: true });
  await app.readStops({ force: true });
  const cancelled = eventsOf(gladys, TRIGGERS.DEPARTURE_CANCELLED);
  assert.deepEqual(
    cancelled.map((event) => [event.data.line, event.data.time, event.data.stop]),
    [['T1', '19:48', `${PREFIX}:stop:gare-saint-leon_t1`]],
  );
  assert.equal(
    cancelled[0].data.summary,
    'Le T1 de 19:48 vers Essey Mouzimpré à Gare - Saint-Léon est supprimé.',
  );
  // Shown in the widget, left out of the waits.
  const widget = await gladys.fake.widgetGet(WIDGETS.DEPARTURES, { settings: {}, language: 'fr' });
  assert.deepEqual(
    widget.data.content.components[2].items
      .filter((item) => item.label === 'T1 → Essey Mouzimpré')
      .map((item) => [item.value, item.color]),
    [['supprimé 19:48 · 7 min', 'warning']],
  );
  // A restart on the same /data: nothing replayed, nothing downloaded again.
  const second = createFakeGladys({ config });
  t.after(() => second.fake.shutdown());
  const calls = api.calls.length;
  clock.now += MINUTE;
  const restarted = createApp(second, {
    fetch: api,
    ...URLS,
    storePath: path,
    now: () => clock.now,
    timeZone: TZ,
    timers: false,
    logger: silent,
  });
  await second.connect();
  await restarted.whenReady();
  await restarted.readStops({ force: true });
  assert.deepEqual(eventsOf(second, TRIGGERS.DEPARTURE_CANCELLED), []);
  assert.deepEqual(
    api.calls.slice(calls).map((call) => call.path),
    [TRIP_UPDATES_URL, TRIP_UPDATES_URL],
  );
});

test('a platform skipped at the first reading: a cancelled passage, a baseline', async (t) => {
  // Stan skipped no platform in the reading of the fixtures: a T1 towards
  // Essey Mouzimpré skipping Gare - Saint-Léon (a diversion), by hand.
  const { gladys, app } = await startApp({
    config: {
      stop_1: 'Gare - Saint-Léon',
      stop_1_line: 'T1',
      stop_1_direction: 'Essey',
      language: 'fr',
    },
    tripUpdates: encodeFeed({
      tripUpdates: [
        {
          tripId: 'STAN-S1-3_13685254',
          routeId: '1',
          stops: [{ stopId: 'TRLEO0', skipped: true }],
        },
      ],
    }),
  });
  t.after(() => gladys.fake.shutdown());
  const stop = `${PREFIX}:stop:gare-saint-leon_t1_essey`;
  await created(gladys, stop);
  assert.deepEqual(
    app
      .getSnapshot('gare-saint-leon_t1_essey')
      .passages.slice(0, 3)
      .map((p) => [p.destination, formatTime(p.scheduled, TZ), p.cancelled]),
    [
      ['Essey Mouzimpré', '19:48', false],
      ['Essey Mouzimpré', '19:54', true],
      ['Essey Mouzimpré', '20:00', false],
    ],
  );
  // Left out of the waits: the next bus is the one of 19:48, by the timetable
  // (the feed holds no other update).
  assert.equal(gladys.fake.lastState(`${stop}:next`), 'T1 → Essey Mouzimpré · 1 min (théorique)');
  // Already cancelled at the first reading: no event.
  await app.readStops({ force: true });
  assert.deepEqual(eventsOf(gladys, TRIGGERS.DEPARTURE_CANCELLED), []);
  const widget = await gladys.fake.widgetGet(WIDGETS.DEPARTURES, { settings: {}, language: 'fr' });
  assert.deepEqual(
    widget.data.content.components[2].items.map((item) => [item.label, item.value]),
    [['T1 → Essey Mouzimpré', '1 min · supprimé 19:54']],
  );
});

test('without an estimate: the timetable, said so, no delay published', async (t) => {
  const { gladys, app, api } = await startApp({
    config: {
      stop_1: 'Gare - Saint-Léon',
      stop_1_line: 'T1',
      stop_1_direction: 'Essey Mouzimpré',
      language: 'fr',
    },
  });
  t.after(() => gladys.fake.shutdown());
  const stop = `${PREFIX}:stop:gare-saint-leon_t1_essey-mouzimpre`;
  await created(gladys, stop);
  const delays = () =>
    gladys.fake.states.filter((state) => state.device_feature_external_id === `${stop}:delay`)
      .length;
  const published = delays();
  assert.equal(published, 1);
  api.state.tripUpdates = encodeFeed({ tripUpdates: [] });
  await app.readStops({ force: true });
  assert.equal(gladys.fake.lastState(`${stop}:next`), 'T1 → Essey Mouzimpré · 1 min (théorique)');
  assert.equal(delays(), published);
});

test('one request for every stop; quiet stops every 10 minutes', async (t) => {
  const { gladys, app, clock } = await startApp({
    config: {
      stop_1: 'Gare - Saint-Léon',
      stop_2: 'Place Charles III - Point Central',
      stop_2_line: '11',
      interval: '30',
      added_stops: [
        { stop: 'place-stanislas-dom-calmet', line: '', direction: '' },
        { stop: 'gare-saint-leon', line: '7', direction: '' },
      ],
    },
  });
  t.after(() => gladys.fake.shutdown());
  assert.equal(app.getStops().length, 4);
  // The stored route id "7" is the line Corol.
  assert.equal(app.getStops()[3].name, 'Gare - Saint-Léon (Corol)');
  const before = realtimeReads(app);
  clock.now += 31 * 1000;
  await app.readStops();
  assert.equal(realtimeReads(app), before + 1, 'four devices, one request');
  // The Corol reaches Foch at 20:43 only: read every 10 minutes.
  const quietStop = await startApp({
    config: { stop_1: 'Foch', stop_1_line: 'Corol' },
  });
  t.after(() => quietStop.gladys.fake.shutdown());
  const quiet = realtimeReads(quietStop.app);
  quietStop.clock.now += MINUTE;
  await quietStop.app.readStops();
  assert.equal(realtimeReads(quietStop.app), quiet);
  quietStop.clock.now += IDLE_INTERVAL_MS;
  await quietStop.app.readStops();
  assert.equal(realtimeReads(quietStop.app), quiet + 1);
});

test('the open data down: a clear status; without real time, the timetable', async (t) => {
  const { gladys, app, api, clock } = await startApp();
  t.after(() => gladys.fake.shutdown());
  await created(gladys, GARES_T1);
  api.state.fail = 503;
  clock.now += 2 * MINUTE;
  await app.readStops();
  assert.equal(gladys.fake.connectionStatus.connected, false);
  assert.match(gladys.fake.connectionStatus.message.en, /do not answer \(trip_updates: HTTP 503\)/);
  // The timetable kept in /data still gives the departures.
  assert.match(gladys.fake.lastState(`${GARES_T1}:next`), /\(théorique\)$/);
  api.state.fail = null;
  clock.now += 2 * MINUTE;
  await app.readStops();
  assert.equal(gladys.fake.connectionStatus.connected, true);
  assert.doesNotMatch(gladys.fake.lastState(`${GARES_T1}:next`), /théorique/);
  // The real time alone failing (the timetable is kept): the status says it,
  // the timetable meanwhile.
  api.state.failRealtime = 502;
  clock.now += 2 * MINUTE;
  await app.readStops();
  assert.equal(gladys.fake.connectionStatus.connected, false);
  assert.match(gladys.fake.lastState(`${GARES_T1}:next`), /\(théorique\)$/);
});

test('widgets: followed stops, a typed stop; valid in every language', async (t) => {
  const { gladys } = await startApp();
  t.after(() => gladys.fake.shutdown());
  for (const language of ['en', 'fr', 'de', 'es']) {
    const answers = [
      await gladys.fake.widgetGet(WIDGETS.DEPARTURES, { settings: {}, language }),
      await gladys.fake.widgetGet(WIDGETS.DEPARTURES, {
        settings: { stops: [GARES_T1, REPUBLIQUE] },
        language,
      }),
      await gladys.fake.widgetGet(WIDGETS.DEPARTURES, {
        settings: { stop_name: 'Place Charles III - Point Central', line: 'T2' },
        language,
      }),
    ];
    for (const answer of answers) {
      assert.equal(answer.success, true);
      assert.deepEqual(validateWidgetContent(answer.data.content), [], language);
    }
  }
  const typed = await gladys.fake.widgetGet(WIDGETS.DEPARTURES, {
    settings: { stop_name: 'Place Charles III - Point Central', line: 'T2' },
    language: 'fr',
  });
  const [heading, , status] = typed.data.content.components;
  assert.equal(heading.text, 'Place Charles III - Point Central (T2)');
  assert.deepEqual(
    status.items.map((item) => [item.label, item.value]),
    [
      ['T2 → Laneuveville Centre', '5 min · 15 min'],
      ['T2 → Laxou Sapiniere', '5 min · 15 min'],
    ],
  );
  const unknown = await gladys.fake.widgetGet(WIDGETS.DEPARTURES, {
    settings: { stop_name: 'Gare - Saint-Léon', line: 'Z9' },
    language: 'en',
  });
  assert.equal(unknown.data.content.components[0].text, 'Unknown or ambiguous: Z9.');
});

test('scene action: the next departures of a stop', async (t) => {
  const { gladys } = await startApp();
  t.after(() => gladys.fake.shutdown());
  const next = await gladys.fake.sceneAction(SCENE_ACTIONS.GET_NEXT_DEPARTURES, {
    stop: REPUBLIQUE,
  });
  assert.equal(next.success, true);
  const { outputs } = next.data;
  assert.deepEqual(
    [outputs.found, outputs.line, outputs.destination, outputs.minutes, outputs.realtime],
    [true, '11', 'Tomblaine Maria Deraismes', 0, true],
  );
  assert.equal(outputs.delay_minutes, -1);
  // The 15 towards Seichamps, at the platform too, follows.
  assert.equal(
    outputs.summary,
    'Prochain passage à Place Stanislas - Dom Calmet : 11 vers Tomblaine Maria Deraismes à l’approche. Le suivant à l’approche.',
  );
  // No device given: the first stop.
  const first = await gladys.fake.sceneAction(SCENE_ACTIONS.GET_NEXT_DEPARTURES, {});
  assert.equal(first.data.outputs.stop_name, 'Gare - Saint-Léon (T1 → Essey Mouzimpré)');
  assert.deepEqual(Object.values(SCENE_ACTIONS), ['get_next_departures']);
});

test('configuration actions: test, find a stop, diagnostic', async (t) => {
  const { gladys, api } = await startApp();
  t.after(() => gladys.fake.shutdown());
  const tested = await gladys.fake.action(ACTIONS.TEST_CONNECTION);
  assert.equal(tested.success, true);
  const fr = tested.data.message.fr;
  assert.match(fr, /^Open data Stan joint : 11 lignes, 350 arrêts/);
  assert.match(
    fr,
    /Gare - Saint-Léon \(T1 → Essey Mouzimpré\) : \d+ passage\(s\), prochain T1 à l’approche/,
  );
  assert.match(fr, /Place Stanislas - Dom Calmet : 35 passage\(s\), prochain 11 à l’approche/);
  assert.match(fr, /inconnu ou ambigu : Nulle part$/);
  // The timetable asked again with If-Modified-Since: a 304.
  const gtfs = api.calls.filter((call) => call.path === GTFS_URL);
  assert.equal(gtfs.length, 2);
  assert.equal(gtfs[1].headers['if-modified-since'], GTFS_LAST_MODIFIED);
  const found = await gladys.fake.action(ACTIONS.SEARCH_STOP, { query: 'dom calmet' });
  const text = found.data.message.fr;
  assert.match(text, /^Saisissez le nom/);
  // The short ids of the platforms, the lines in the order of the network.
  assert.match(
    text,
    /\n• Place Stanislas - Dom Calmet \[NYPCL1, NYSTN0\] → T2, T4, T5, 11, 12, 13, 15, Corol$/,
  );
  const short = await gladys.fake.action(ACTIONS.SEARCH_STOP, { query: 'r' });
  assert.match(short.data.message.en, /at least two letters/);
  const none = await gladys.fake.action(ACTIONS.SEARCH_STOP, { query: 'zzz' });
  assert.equal(none.data.message.en, 'No stop matches "zzz".');
  const diagnostic = await gladys.fake.action(ACTIONS.DIAGNOSTIC);
  assert.match(diagnostic.data.message.en, /Stan diagnostic/);
});

test('test the connection: the open data unreachable', async (t) => {
  const { gladys, api } = await startApp();
  t.after(() => gladys.fake.shutdown());
  api.state.fail = 'network';
  const tested = await gladys.fake.action(ACTIONS.TEST_CONNECTION);
  // The timetable kept answers for the lines and stops; the real time says
  // the failure.
  assert.match(tested.data.message.fr, /^Open data Stan joint : 11 lignes, 350 arrêts · /);
  assert.match(
    tested.data.message.fr,
    / · Open data Stan : l’open data du réseau Stan ne répond pas · /,
  );
  assert.match(tested.data.message.en, /Stan open data: the open data of Stan do not answer/);
});

test('add, list and remove stops with the buttons, beyond the three of the form', async (t) => {
  const { gladys, app } = await startApp();
  t.after(() => gladys.fake.shutdown());
  const added = await gladys.fake.action(ACTIONS.ADD_STOP, {
    stop: 'foch',
    line: 'ligne Corol',
  });
  assert.match(added.data.message.en, /^Stop added: Foch \(Corol\)\. 3 stop\(s\)/);
  // Stored as resolved: the stop code and the route id of the Corol.
  assert.deepEqual(gladys.fake.config.added_stops, [{ stop: 'foch', line: '7', direction: '' }]);
  assert.ok(
    gladys.fake.discoveredDevices.some(
      (device) => device.external_id === `${PREFIX}:stop:foch_corol`,
    ),
  );
  const snapshot = app.getSnapshot('foch_corol');
  assert.ok(snapshot.passages.length > 0);
  assert.ok(snapshot.passages.every((p) => p.lineId === '7' && p.line === 'Corol'));
  const again = await gladys.fake.action(ACTIONS.ADD_STOP, { stop: 'Foch', line: 'Corol' });
  assert.match(again.data.message.en, /already followed/);
  const unknown = await gladys.fake.action(ACTIONS.ADD_STOP, { stop: 'Nowhere' });
  assert.equal(unknown.data.message.en, 'Unknown or ambiguous: Nowhere.');
  const list = await gladys.fake.action(ACTIONS.LIST_STOPS);
  assert.equal(
    list.data.message.fr,
    '4 arrêt(s) suivi(s) :\n' +
      '1. Gare - Saint-Léon (T1 → Essey Mouzimpré) (formulaire, arrêt 1)\n' +
      '2. Place Stanislas - Dom Calmet (formulaire, arrêt 2)\n' +
      '3. Nulle part (formulaire, arrêt 3, inconnu ou ambigu)\n' +
      '4. Foch (Corol)',
  );
  const inForm = await gladys.fake.action(ACTIONS.REMOVE_STOP, { stop: '2' });
  assert.match(inForm.data.message.en, /is stop 2 of the form/);
  const removed = await gladys.fake.action(ACTIONS.REMOVE_STOP, { stop: '4' });
  assert.match(removed.data.message.en, /^Stop removed: Foch \(Corol\)/);
  assert.deepEqual(gladys.fake.config.added_stops, []);
  assert.equal(app.getStops().length, 2);
});
