// The traps of the Gladys core that the fake Gladys does not catch
// (community feedback, thread 11005): a device is only polled with
// should_poll AND poll_frequency, every feature needs min / max / read_only /
// has_feedback, a wrong category / type pair shows no icon nor label, and a
// single invalid field rejects the whole discovery batch.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import {
  DEVICE_FEATURE_CATEGORIES,
  DEVICE_FEATURE_TYPES,
  DEVICE_FEATURE_UNITS,
} from '@gladysassistant/integration-sdk';

import {
  stopKey,
  followedName,
  idsOf,
  parseExternalId,
  buildStopDevice,
  buildStopStates,
  DEVICE_TYPES,
} from '../src/device.js';
import { LANGUAGES } from '../src/i18n.js';
import { fakeGladys, NOW, TZ, passage } from './helpers/fixtures.js';

const SAINT_LEON_T1 = {
  stop: { code: 'gare-saint-leon', name: 'Gare - Saint-Léon' },
  line: { id: '1', name: 'T1', mode: 'bus' },
  direction: 'Essey Mouzimpré',
};
SAINT_LEON_T1.key = stopKey(SAINT_LEON_T1.stop, SAINT_LEON_T1.line, SAINT_LEON_T1.direction);
SAINT_LEON_T1.name = followedName(SAINT_LEON_T1);
const STANISLAS = {
  stop: { code: 'place-stanislas-dom-calmet', name: 'Place Stanislas - Dom Calmet' },
  line: null,
  direction: '',
};
STANISLAS.key = stopKey(STANISLAS.stop, null, '');
STANISLAS.name = followedName(STANISLAS);
// The line Corol is the route "7": the device uses its name.
const CENTRAL_COROL = {
  stop: { code: 'place-charles-iii-point-central', name: 'Place Charles III - Point Central' },
  line: { id: '7', name: 'Corol', mode: 'bus' },
  direction: '',
};
CENTRAL_COROL.key = stopKey(CENTRAL_COROL.stop, CENTRAL_COROL.line, '');
CENTRAL_COROL.name = followedName(CENTRAL_COROL);
const PASSAGES = [
  passage({ time: '19:59', delay: 1 }),
  passage({ time: '20:14', delay: 0 }),
  passage({ time: '19:55', line: 'Corol', destination: 'Laxou Plateau de Haye' }),
];
const forStop = (list) => list.filter((entry) => entry.lineId === '1').sort((a, b) => a.at - b.at);

const devices = (language) => [
  buildStopDevice(fakeGladys, SAINT_LEON_T1, language),
  buildStopDevice(fakeGladys, STANISLAS, language),
  buildStopDevice(fakeGladys, CENTRAL_COROL, language),
];

// Pairs with an icon and a label in the Gladys front (front/src/utils/consts.js).
const PAIRS = [
  [DEVICE_FEATURE_CATEGORIES.TEXT, DEVICE_FEATURE_TYPES.TEXT.TEXT, undefined],
  [
    DEVICE_FEATURE_CATEGORIES.DURATION,
    DEVICE_FEATURE_TYPES.DURATION.INTEGER,
    DEVICE_FEATURE_UNITS.MINUTES,
  ],
];
test('devices are never polled by Gladys: the integration has its own timer', () => {
  for (const device of devices('en')) {
    assert.equal(device.should_poll, false, device.external_id);
    assert.equal(device.poll_frequency, undefined);
  }
});

test('every feature carries min, max, read_only and has_feedback, in every language', () => {
  for (const language of LANGUAGES) {
    for (const device of devices(language)) {
      for (const feature of device.features) {
        for (const key of ['min', 'max']) {
          assert.equal(typeof feature[key], 'number', `${feature.external_id}.${key}`);
        }
        assert.ok(feature.min <= feature.max, feature.external_id);
        assert.equal(feature.read_only, true, feature.external_id);
        assert.equal(feature.has_feedback, false, feature.external_id);
        assert.ok(feature.name.length > 0 && feature.name.length <= 255);
      }
      const names = new Set(device.features.map((feature) => feature.name));
      assert.equal(names.size, device.features.length, 'every feature has its own name');
    }
  }
});

test('category / type / unit pairs known to the Gladys front, from the SDK constants', () => {
  for (const feature of devices('en').flatMap((device) => device.features)) {
    assert.ok(
      PAIRS.some(
        ([category, type, unit]) =>
          feature.category === category && feature.type === type && feature.unit === unit,
      ),
      `${feature.external_id}: ${feature.category}/${feature.type}/${feature.unit}`,
    );
  }
});

test('ids from the code of the stop, the line name and the direction; read back', () => {
  const [saintLeon, stanislas, central] = devices('fr');
  assert.equal(saintLeon.external_id, 'ext:stan-nancy:stop:gare-saint-leon_t1_essey-mouzimpre');
  assert.equal(saintLeon.name, 'Stan Gare - Saint-Léon (T1 → Essey Mouzimpré)');
  assert.equal(saintLeon.model, 'Stan');
  assert.equal(stanislas.external_id, 'ext:stan-nancy:stop:place-stanislas-dom-calmet');
  assert.equal(stanislas.name, 'Stan Place Stanislas - Dom Calmet');
  // The line name ("Corol"), never the route id ("7").
  assert.deepEqual(
    [central.external_id, central.name],
    [
      'ext:stan-nancy:stop:place-charles-iii-point-central_corol',
      'Stan Place Charles III - Point Central (Corol)',
    ],
  );
  assert.deepEqual(parseExternalId('ext:stan-nancy:stop:place-stanislas-dom-calmet:wait'), {
    type: 'stop',
    key: 'place-stanislas-dom-calmet',
  });
  assert.deepEqual(parseExternalId('ext:stan-nancy:stop:place-charles-iii-point-central_corol'), {
    type: 'stop',
    key: 'place-charles-iii-point-central_corol',
  });
  // No line device: a line id is not ours.
  assert.equal(parseExternalId('ext:stan-nancy:line:t1'), null);
  assert.equal(parseExternalId('something'), null);
  // Other accents or case in the direction: the same device.
  assert.equal(
    stopKey(SAINT_LEON_T1.stop, SAINT_LEON_T1.line, 'ESSEY MOUZIMPRE'),
    SAINT_LEON_T1.key,
  );
  assert.deepEqual(
    saintLeon.params.map((param) => [param.name, param.value]),
    [
      ['STAN_STOP', 'Gare - Saint-Léon'],
      ['STAN_LINE', 'T1'],
      ['STAN_DIRECTION', 'Essey Mouzimpré'],
    ],
  );
  assert.deepEqual(
    stanislas.params.map((param) => param.name),
    ['STAN_STOP'],
  );
});

test('stop states: the next passage, the two waits and the delay', () => {
  const states = buildStopStates(fakeGladys, SAINT_LEON_T1, forStop(PASSAGES), {
    language: 'fr',
    now: NOW,
    timeZone: TZ,
  });
  const byKey = Object.fromEntries(
    states.map((s) => [s.device_feature_external_id.split(':').pop(), s.state ?? s.text]),
  );
  // 19:46:45: the bus of 19:59, 1 min late (20:00), then the one of 20:14.
  assert.equal(byKey.wait, 13);
  assert.equal(byKey.following, 27);
  assert.equal(byKey.delay, 1);
  assert.equal(byKey.next, 'T1 → Essey Mouzimpré · 13 min (+1 min de retard)');
  // An early one counts 0.
  const early = buildStopStates(
    fakeGladys,
    SAINT_LEON_T1,
    [passage({ time: '20:09', delay: -10 })],
    {
      language: 'fr',
      now: NOW,
      timeZone: TZ,
    },
  );
  assert.equal(early.find((s) => s.device_feature_external_id.endsWith(':delay')).state, 0);
  // The timetable only: no delay published, the text says it.
  const scheduled = buildStopStates(
    fakeGladys,
    SAINT_LEON_T1,
    [passage({ time: '19:52', realtime: false })],
    { language: 'en', now: NOW, timeZone: TZ },
  );
  assert.deepEqual(
    scheduled.map((s) => s.device_feature_external_id.split(':').pop()),
    ['next', 'wait'],
  );
  assert.equal(scheduled[0].text, 'T1 → Essey Mouzimpré · 5 min (timetable)');
  // At 19:46, the first trip of the next service day (05:15 on the 8th) is
  // tomorrow on the clock.
  const morning = buildStopStates(
    fakeGladys,
    SAINT_LEON_T1,
    [passage({ time: '29:15', realtime: false })],
    { language: 'fr', now: NOW, timeZone: TZ },
  );
  assert.equal(morning[0].text, 'T1 → Essey Mouzimpré · demain 05:15 (théorique)');
  // Nothing announced: the waits are left untouched.
  const empty = buildStopStates(fakeGladys, STANISLAS, [], { language: 'es', now: NOW });
  assert.deepEqual(
    empty.map((s) => s.text),
    ['Ningún paso anunciado'],
  );
});

test('the discovery batch and the states pass the checks of the fake host API', async (t) => {
  const gladys = createFakeGladys({});
  t.after(() => gladys.fake.shutdown());
  await gladys.connect();
  for (const language of LANGUAGES) {
    await gladys.publishDiscoveredDevices([
      buildStopDevice(gladys, SAINT_LEON_T1, language),
      buildStopDevice(gladys, CENTRAL_COROL, language),
    ]);
  }
  const [stop, other] = gladys.fake.discoveredDevices;
  await gladys.fake.deviceCreated(stop);
  await gladys.fake.deviceCreated(other);
  await gladys.publishStates(
    buildStopStates(gladys, SAINT_LEON_T1, forStop(PASSAGES), { language: 'en', now: NOW }),
  );
  assert.equal(idsOf(gladys, DEVICE_TYPES.STOP, SAINT_LEON_T1.key).device, stop.external_id);
  assert.equal(idsOf(gladys, DEVICE_TYPES.STOP, CENTRAL_COROL.key).device, other.external_id);
  assert.equal(gladys.fake.lastState(`${stop.external_id}:wait`), 13);
});
