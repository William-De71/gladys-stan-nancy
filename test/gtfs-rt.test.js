import { test } from 'node:test';
import assert from 'node:assert/strict';

import { decodeFeed, readVarint } from '../src/gtfs-rt.js';
import { TRIP_UPDATES, NOW, encodeFeed, varint } from './helpers/fixtures.js';

test('varints, negative ones on 64 bits', () => {
  assert.deepEqual(readVarint(varint(300), 0), [300n, 2]);
  assert.equal(BigInt.asIntN(64, readVarint(varint(-44), 0)[0]), -44n);
  assert.throws(() => readVarint(Buffer.from([0x80]), 0), { kind: 'invalid' });
});

test('the real trip updates of Stan', () => {
  const feed = decodeFeed(TRIP_UPDATES);
  // The trip updates and the time of the fixture are one reading.
  assert.equal(feed.timestamp, NOW / 1000);
  assert.equal(feed.tripUpdates.length, 63);
  assert.deepEqual(feed.alerts, []);
  const [first] = feed.tripUpdates;
  // The trip and its route (a route id, "5" for T5); no service day.
  assert.deepEqual([first.tripId, first.routeId, first.startDate], ['STAN-S1-3_13599287', '5', '']);
  assert.ok(feed.tripUpdates.every((update) => update.startDate === ''));
  // A time on every event, a delay on most: an event without a delay
  // carries its timetable. No trip cancelled, no platform skipped.
  const events = feed.tripUpdates.flatMap((update) =>
    update.stops.flatMap((stop) => [stop.arrival, stop.departure].filter(Boolean)),
  );
  assert.equal(events.length, 3697);
  assert.ok(events.every((event) => Number.isFinite(event.time)));
  assert.equal(events.filter((event) => event.delay === null).length, 106);
  assert.ok(feed.tripUpdates.every((update) => !update.cancelled));
  assert.ok(feed.tripUpdates.every((update) => update.stops.every((stop) => !stop.skipped)));
  // The runs under way from a platform near the vehicle: the T5 from its
  // second platform (Maxéville Meurthe-Canal, left at 19:30, dropped).
  assert.equal(feed.tripUpdates.filter((update) => update.stops[0].sequence === 1).length, 35);
  assert.deepEqual(first.stops.slice(0, 2), [
    {
      sequence: 2,
      stopId: 'MXPON1',
      arrival: { delay: -24, time: 1796668350 },
      departure: { delay: -24, time: 1796668356 },
      skipped: false,
      noData: false,
    },
    {
      sequence: 3,
      stopId: 'MXCRB2',
      arrival: { delay: 48, time: 1796668415 },
      departure: { delay: 48, time: 1796668428 },
      skipped: false,
      noData: false,
    },
  ]);
});

test('cancelled trips, skipped stops, effects; garbage refused', () => {
  const feed = decodeFeed(
    encodeFeed({
      tripUpdates: [
        { tripId: '1', routeId: 'T1', cancelled: true },
        {
          tripId: '2',
          routeId: 'C4',
          directionId: 1,
          startDate: '20261206',
          stops: [
            { stopId: '596', time: 1796557000, delay: -30 },
            { stopId: '597', skipped: true },
          ],
        },
      ],
      alerts: [
        {
          id: 'a',
          routeIds: ['C'],
          stopIds: ['596'],
          effect: 1,
          url: 'https://x.fr',
        },
      ],
    }),
  );
  assert.equal(feed.tripUpdates[0].cancelled, true);
  const [arrival, skipped] = feed.tripUpdates[1].stops;
  assert.deepEqual(arrival.departure, { delay: -30, time: 1796557000 });
  assert.equal(feed.tripUpdates[1].startDate, '20261206');
  assert.equal(skipped.skipped, true);
  assert.equal(feed.tripUpdates[1].directionId, 1);
  assert.deepEqual(
    [feed.alerts[0].effect, feed.alerts[0].stopIds, feed.alerts[0].url],
    [1, ['596'], 'https://x.fr'],
  );
  assert.throws(() => decodeFeed(Buffer.from('<html>Bad Gateway</html>')), { kind: 'invalid' });
  assert.throws(() => decodeFeed(Buffer.alloc(0)), { kind: 'invalid' });
});
