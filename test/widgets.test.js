// The widget contents pass the validator of the SDK (what the core would
// drop or truncate), in every language.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';

import {
  buildDeparturesWidget,
  messageContent,
  readCount,
  routeValue,
  BOARD_COUNT,
  WIDGETS,
} from '../src/widgets.js';
import { LANGUAGES } from '../src/i18n.js';
import { NOW, TZ, passage, fixturePassages } from './helpers/fixtures.js';

const STANISLAS = await fixturePassages('Place Stanislas - Dom Calmet');
const SAINT_LEON = await fixturePassages('Gare - Saint-Léon');

/**
 * @description Assert that the core would keep the content whole.
 * @param {object} content - The content.
 * @param {string} label - For the message.
 */
function assertValid(content, label) {
  assert.deepEqual(validateWidgetContent(content), [], label);
}

test('one widget only: the departures (Stan publishes no traffic)', () => {
  assert.deepEqual(WIDGETS, { DEPARTURES: 'departures' });
});

test('departures widget: one compact row per route, soonest first, in every language', () => {
  for (const language of LANGUAGES) {
    const content = buildDeparturesWidget({
      title: 'Place Stanislas - Dom Calmet',
      passages: STANISLAS,
      readAt: NOW,
      count: 6,
      language,
      now: NOW,
      timeZone: TZ,
    });
    assertValid(content, language);
    const [heading, caption, status] = content.components;
    assert.equal(heading.text, 'Place Stanislas - Dom Calmet');
    assert.match(caption.text, /^Stan · .*19:46/);
    assert.equal(status.items.length, 6);
  }
  // Place Stanislas: three buses at the platform now, the T2 both ways; a
  // long destination keeps its next trip only.
  const stanislas = buildDeparturesWidget({
    title: 'Place Stanislas - Dom Calmet',
    passages: STANISLAS,
    readAt: NOW,
    count: 6,
    language: 'fr',
    now: NOW,
    timeZone: TZ,
  });
  assert.deepEqual(
    stanislas.components[2].items.map((item) => [item.label, item.value, item.color]),
    [
      ['11 → Tomblaine Maria Deraismes', 'À l’approche', 'success'],
      ['15 → Seichamps Ecoquartier', 'À l’approche', 'success'],
      ['T5 → Vandoeuvre Roberval', 'À l’approche · 13 min', 'success'],
      ['T2 → Laneuveville Centre', '3 min · 13 min', 'success'],
      ['12 → Heillecourt', '4 min · 31 min', 'success'],
      ['T2 → Laxou Sapiniere', '7 min · 16 min', 'success'],
    ],
  );
  // Gare - Saint-Léon: the T1 both ways at its own platforms, the other
  // buses at theirs; a delay under 5 minutes keeps its row green.
  const saintLeon = buildDeparturesWidget({
    title: 'Gare - Saint-Léon',
    passages: SAINT_LEON,
    readAt: NOW,
    count: 6,
    language: 'fr',
    now: NOW,
    timeZone: TZ,
  });
  assert.deepEqual(
    saintLeon.components[2].items.map((item) => [item.label, item.value, item.color]),
    [
      ['T2 → Laneuveville Centre', 'À l’approche · 10 min', 'success'],
      ['T3 → Seichamps Haie Cerlin', 'À l’approche', 'success'],
      ['T1 → Essey Mouzimpré', 'À l’approche · 6 min', 'success'],
      ['T1 → Vandoeuvre Brabois - H.', '1 min · 10 min', 'success'],
      ['16 → Malzéville', '2 min · 21 min', 'success'],
      ['T4 → Houdemont Porte Sud', '3 min · 16 min', 'success'],
    ],
  );
});

test('departures widget: a cancelled trip and a late one colour their row', () => {
  const passages = [
    passage({ time: '19:51', cancelled: true, trip: 'C1' }),
    passage({ time: '19:59', trip: 'C2' }),
    passage({ time: '19:49', line: 'T5', destination: 'Vandoeuvre Roberval', delay: 6 }),
    passage({ time: '19:53', line: 'T3', destination: 'Seichamps Haie Cerlin' }),
  ].sort((a, b) => a.at - b.at);
  const content = buildDeparturesWidget({
    title: 'Gare - Saint-Léon',
    passages,
    readAt: NOW,
    count: 6,
    language: 'fr',
    now: NOW,
    timeZone: TZ,
  });
  assertValid(content, 'troubled');
  assert.deepEqual(
    content.components[2].items.map((item) => [item.label, item.value, item.color]),
    [
      ['T3 → Seichamps Haie Cerlin', '6 min', 'success'],
      ['T5 → Vandoeuvre Roberval', '8 min', 'warning'],
      ['T1 → Essey Mouzimpré', 'supprimé 19:51 · 12 min', 'warning'],
    ],
  );
});

test('departures widget: the two next trips, the cancellations of the hour, the colour of what is shown', () => {
  const rows = (passages) =>
    buildDeparturesWidget({
      title: 'Gare - Saint-Léon',
      passages: passages.sort((a, b) => a.at - b.at),
      readAt: NOW,
      count: 6,
      language: 'fr',
      now: NOW,
      timeZone: TZ,
    }).components[2].items.map((item) => [item.label, item.value, item.color]);
  // A short destination: room for two trips and a cancellation.
  const short = (fields) => passage({ destination: 'Vélodrome', ...fields });
  // A cancellation after the two next trips is shown: it explains the orange.
  assert.deepEqual(
    rows([
      short({ time: '19:53' }),
      short({ time: '20:03' }),
      short({ time: '20:13', cancelled: true }),
    ]),
    [['T1 → Vélodrome', '6 min · 16 min · supprimé 20:13', 'warning']],
  );
  // A cancellation between two trips does not hide the second one.
  assert.deepEqual(
    rows([
      short({ time: '19:53' }),
      short({ time: '20:03', cancelled: true }),
      short({ time: '20:13' }),
    ]),
    [['T1 → Vélodrome', '6 min · supprimé 20:03 · 26 min', 'warning']],
  );
  // Beyond the hour, the same service day: still two trips.
  assert.deepEqual(rows([short({ time: '21:06' }), short({ time: '21:15' })]), [
    ['T1 → Vélodrome', '21:06 · 21:15', 'success'],
  ]);
  // Too long for one line: the trip after the next goes first, then the
  // latest cancellations; the next trip that runs always stays.
  const far = (fields) => passage({ destination: 'Laxou Sapiniere', ...fields });
  assert.deepEqual(
    rows([
      far({ time: '19:50', cancelled: true }),
      far({ time: '19:51', cancelled: true }),
      far({ time: '19:54' }),
      far({ time: '20:08' }),
    ]),
    [['T1 → Laxou Sapiniere', 'supprimé 19:50 · 7 min', 'warning']],
  );
  // A row cut down to its next trip is no longer orange for what it hides.
  const longest = (fields) =>
    passage({
      destination: 'Vandoeuvre Brabois Hôpitaux / Essey Mouzimpré / Laneuveville Centre',
      ...fields,
    });
  assert.deepEqual(
    rows([longest({ time: '19:51', cancelled: true }), longest({ time: '19:54' })]).map(
      ([, value, color]) => [value, color],
    ),
    [['7 min', 'success']],
  );
});

test('departures widget: times beyond an hour, the next days, nothing announced', () => {
  const options = { language: 'en', now: NOW, timeZone: TZ };
  const late = [passage({ time: '19:53' }), passage({ time: '20:19', realtime: false })];
  assert.equal(routeValue(late, options), '6 min · 32 min');
  // Later today on the clock stays a plain time.
  assert.equal(routeValue([passage({ time: '21:15' })], options), '21:15');
  const timetable = (time) => passage({ time, realtime: false });
  assert.equal(routeValue([timetable('23:50')], options), '23:50');
  const sunday = buildDeparturesWidget({
    title: 'Essey Mouzimpré',
    passages: [timetable('29:55'), timetable('30:16')],
    readAt: NOW,
    count: 6,
    language: 'fr',
    now: NOW,
    timeZone: TZ,
  });
  assertValid(sunday, 'tomorrow');
  assert.equal(sunday.components[2].items[0].value, 'demain 05:55');
  assert.equal(routeValue([timetable('53:10')], options), 'Wed 05:10');
  const empty = buildDeparturesWidget({
    title: 'Essey Mouzimpré',
    passages: [],
    readAt: NOW,
    count: 6,
    language: 'de',
    now: NOW,
    timeZone: TZ,
  });
  assertValid(empty, 'empty');
  assert.equal(
    empty.components[1].text,
    'Keine Abfahrt angekündigt. Stan · aktualisiert um 19:46.',
  );
  assert.equal(empty.ttl_seconds, 300);
});

test('departures widget: several stops in one list, a row per stop then its routes', () => {
  const content = buildDeparturesWidget({
    boards: [
      {
        title: 'Gare - Saint-Léon',
        label: 'Gare - Saint-Léon',
        passages: SAINT_LEON.filter((p) => p.lineId === '1'),
        readAt: NOW,
      },
      {
        title: 'Place Stanislas - Dom Calmet',
        label: 'Place Stanislas - Dom Calmet',
        passages: STANISLAS,
        readAt: NOW - 60000,
      },
      { title: 'Essey Mouzimpré', label: 'Essey Mouzimpré', passages: [], readAt: NOW },
    ],
    count: 6,
    language: 'fr',
    now: NOW,
    timeZone: TZ,
  });
  assertValid(content, 'several');
  const [heading, caption, status] = content.components;
  // Cut to the length the core keeps.
  assert.equal(heading.text, 'Gare - Saint-Léon · Place Stanislas - D…');
  assert.equal(caption.text, 'Stan');
  assert.equal(status.items[0].icon, 'map-pin');
  assert.equal(status.items[0].value, 'lu à 19:46');
  // Ten rows at most: each stop keeps its row, its routes share the rest.
  assert.deepEqual(
    status.items.map((item) => [item.label, item.value]),
    [
      ['Gare - Saint-Léon', 'lu à 19:46'],
      ['T1 → Essey Mouzimpré', 'À l’approche · 6 min'],
      ['T1 → Vandoeuvre Brabois - H.', '1 min · 10 min'],
      ['Place Stanislas - Dom Calmet', 'lu à 19:45'],
      ['11 → Tomblaine Maria Deraismes', 'À l’approche'],
      ['15 → Seichamps Ecoquartier', 'À l’approche'],
      ['Essey Mouzimpré', 'Aucun passage annoncé'],
    ],
  );
  assert.ok(status.items.length <= 10);
});

test('messages and settings', () => {
  assertValid(messageContent('Hello'), 'message');
  assert.equal(readCount(undefined, BOARD_COUNT), BOARD_COUNT.default);
  assert.equal(readCount('99', BOARD_COUNT), BOARD_COUNT.max);
  assert.equal(readCount(0, BOARD_COUNT), BOARD_COUNT.min);
});
