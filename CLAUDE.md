# CLAUDE.md

Project rules for coding assistants (Claude Code reads this file) and for human
contributors.

## What this is

A Gladys Assistant **external integration** for Stan, the buses of the
Métropole du Grand Nancy (the Tempo lines T1 to T5, the numbered lines,
Corol, the Citadines; run by Keolis Grand Nancy): a Node.js service (Node
22+, ESM, no build step) that runs in its own sandboxed Docker container and
talks to Gladys through
[`@gladysassistant/integration-sdk`](https://github.com/GladysAssistant/integration-sdk-js),
its only runtime dependency. It reads the official open data of Stan (no key,
Licence Ouverte 2.0), published by Fluo Grand Est: the timetable (GTFS zip of
the Grand Est platform `api.grandest2.cityway.fr`, public key `OPENDATA`,
operator `STAN`, 6.2 MB, kept in /data, asked again daily with
If-Modified-Since: 304 when unchanged; the platform sends `ETag: *`, useless)
and the GTFS-RT trip updates of the whole network
(`proxy.transport.data.gouv.fr/resource/fluo-stan-nancy-gtfs-rt-trip-update`,
about 180 KB, one request for every followed stop). Stan publishes no service
alerts: the integration has no traffic part. The passages of the followed
stops — three in the form, up to 10 more added with the "Add a stop" button —
come from the timetable corrected by the real time.
Transport: cloud only.
Dataset: https://transport.data.gouv.fr/datasets/fr-200052264-t0034-0000-1

## Commands

```bash
npm install
npm test                                  # node --test, the built-in runner
node --test test/widgets.test.js          # one file
DEBUG=gladys-integration-sdk npm test     # with the SDK debug logs
npm run lint                              # ESLint
npm run format:check                      # Prettier, as the CI runs it
npm run format                            # Prettier, fix in place
npx github:GladysAssistant/integration-store . --skip-image-check   # store checks
scripts/build-cover.sh                    # cover.jpg from docs/assets/cover.svg
docs/illustrations/render.sh              # docs/assets/widgets.<lang>.png
node .github/scripts/release.mjs next     # the version the next release would get
```

## Architecture

```
index.js                SDK wiring only (new GladysIntegration + createApp)
src/app.js              every handler, registered before connect(); the timers
src/stan-api.js         HTTP client of the open data of Stan: GTFS (If-Modified-Since), trip updates, errors
src/gtfs.js             the GTFS zip (central directory + zlib, stop_times streamed) and its CSV
src/gtfs-rt.js          a GTFS Realtime (Protocol Buffers) decoder, without dependency
src/network.js          lines (Tempo, buses), stops (platforms of one name in one place), the timetable
src/departures.js       timetable + trip updates -> passages (real time, delay, cancelled)
src/events.js           scene trigger transitions, payloads, scene action outputs
src/device.js           the stop devices and their states
src/widgets.js          the departures dashboard widget
src/store.js            /data/stan-nancy.json: network, `seen` (the zip: /data/stan-nancy-gtfs.zip)
src/time.js             Paris wall-clock times, times of day (TZ), the service day
src/config.js           configuration (three stops + `added_stops`, interval, language)
src/i18n.js             runtime texts, en / fr / de / es
gladys-assistant-integration.json   manifest
docs/{en,fr,de,es}.md   user documentation, re-hosted by the store
docs/illustrations/     generated widget images (render.sh, gen.mjs, render.js)
test/fixtures/          real open data of Stan, reduced (Licence Ouverte 2.0): GTFS files, one feed
test/helpers/           the fake Stan: a zip writer, a GTFS-RT encoder, fetch
.github/scripts/release.mjs         version, changelog, bump (tested in test/)
```

## Rules

- **External ids are forever**, and so is every key users store: device and
  feature external ids (`stop:<stop code>_<line name>_<direction>`, e.g.
  `stop:gare-saint-leon_t1_essey-mouzimpre`; the stop code is the slug of the
  stop name, another place of the same slug gets "-2", "-3"… in the order of
  its smallest platform id — Gambetta (Maxéville / Nancy) and Emile Gallé
  (Essey / Heillecourt) today), feature `category` / `type` / `unit` / `min` /
  `max` / `step`, the keys of `config_schema`, `actions`, the widget and its
  settings, scene triggers (fields, options, variables) and scene actions
  (fields, outputs), and the internal config keys `added_stops` (`[{ stop,
line, direction }]`, stored as stop codes and route ids, read back by
  route id first: `resolveLineById`) and
  `last_language`. `test/structure.test.js` compares them to
  `test/fixtures/discovery.baseline.json`: never update the baseline to make
  a test pass without a documented migration.
- **Category / type pairs.** The next passage is `text` / `text`, the waits
  and the delay `duration` / `integer` in minutes (0-180, 0-120). Without a
  passage the waits are not published (a 0 would announce a bus now); without
  real time the delay is not published.
- **`should_poll` stays false**: the integration reads on its own timer — the
  trip updates of the network in ONE request for every followed stop every
  `interval` (30 s to 5 min, 1 min by default; 10 min while no stop announces
  anything in the next half hour); the timetable daily after 04:00
  (If-Modified-Since: the 6.2 MB zip only when it changed; a version kept as
  a SHA-1 — a server without Last-Modified — is compared after the
  download). A widget or a scene action reuses a reading of less than 90 s.
- **Memory.** The container has 256 MB: stop_times.txt (53 MB and 924 000
  rows inflated, from a 6.2 MB zip) is inflated as a stream and scanned line
  by line, never held whole, and only the rows of the followed platforms are
  kept; the heap is bounded in the Dockerfile (measure a real reading:
  `docker run -m 256m`). The timetable of the stops lives in memory only
  (eight service days), rebuilt from the zip each day and when a stop is
  added.
- **Times.** GTFS times count from the noon of the service day in Paris minus
  12 hours (`serviceStart()`), beyond 24:00 after midnight; GTFS-RT times are
  Unix seconds. Never parse a GTFS time as a wall-clock time.
- **Real time.** A trip update is matched by trip id (the GTFS and the
  GTFS-RT share them, e.g. `STAN-S1-3_13685544`) and its `start_date` when
  sent (Stan sends none: the service day is the one whose timetable is
  closest within `MATCH_MS`), a platform by its id and the estimate closest
  to the timetable (a loop calls twice at a platform). Stan sends the runs
  under way or due within about two hours: those under way from a platform
  near the bus (the platforms left long ago are dropped), those not started
  yet with their first platform only. **A platform sent without a `delay`
  carries its timetable, never a reading** (checked on every such platform of
  the feed of 2026-12-07: time = timetable to the second): `indexTripUpdates`
  gives it no estimate (`at: null`), so a run not started yet keeps its
  timetable and the platforms after it are not passed. A platform without an
  estimate takes the delay of the last platform before it that has one. A
  platform missing from a run under way, with no delay before it, is
  `passed` when due within `PASSED_MS` (30 min), else keeps its timetable. A
  cancelled trip or a skipped platform (none seen yet) is a cancelled passage
  (left out of the waits, shown in the widget, fired once by
  `departure_cancelled`). Without a trip update, the timetable only (say it:
  "(timetable)"). Never invent a delay.
- **No traffic.** The open data of Stan hold no service alerts (the dataset
  has one GTFS-RT, trip updates only): no line device, no traffic widget, no
  line trigger. Do not add one from the website reseau-stan.com without the
  maintainer's decision.
- **Lines and headsigns.** Every route is route_type 3 (the Tempo lines T1
  to T5 are buses; Nancy has had no tram since 2023): "tram" alone names
  none. Stan sends no `route_sort_order`: the Tempo lines, then the numbered
  lines (14exp among them), then the others by name (Citadine 1 and 2,
  Corol, Pleine Lune) (`busRank()`). The route ids are numbers that differ
  from the names ("1" is T1, "14" is 14exp, "41" is CITADINE 1, "7" is
  Corol): a typed line is looked for by name first, then a number alone
  names the Tempo line of that number ("1" → T1), then by route id (the added
  stops store route ids; "bus 14" finds 14exp). The names in capitals
  ("CITADINE 1", "PLEINE LUNE") are written in title case (`lineName()`).
  Devices use the line name ("t1", "corol"), never the route id. The evening
  line **FLEXO** (on demand from République, a loop through the made-up
  platform "FLEXO SOIREE") is left out with its made-up platform (`gtfs.js`).
  A call with pickup_type 2 (none today) is never a departure. The stop names
  are written properly (accents, case): kept as they are; the headsigns are
  shortened ("BraboisHopitaux", "Laneuv. Centre"): the destination is always
  the name of the last stop of the trip. The platforms are plain ids
  ("NYCOU0"); the stations (location_type 1) are skipped; platforms are
  grouped by name within 500 m (about 510 stops). "Point Central" (the T1)
  and "Place Charles III - Point Central" (the other lines) are two stops.
- **Events once.** `seen` (in /data) remembers the reminders fired and the
  cancellations reported per stop. The first reading of a stop is a
  baseline: nothing fires. A scene action or a widget never fires an event.
- **Data licence.** Licence Ouverte 2.0: keep "Stan" and the time of the
  reading visible in the widget, and the credit (Stan, Métropole du Grand
  Nancy, Fluo Grand Est) in the README, the docs and NOTICE.
- **The container rootfs is read-only.** Write only under `/data`.
- **Four languages.** Every user-facing text (manifest, runtime messages in
  `src/i18n.js`, `docs/*.md`, README) exists in English, French, German and
  Spanish. `test/i18n.test.js` checks it. Names of stops and destinations stay
  in French.
- **Widget images.** After any change to the content of a widget, run
  `docs/illustrations/render.sh` again and look at the four PNG files.
- **Versions belong to the Release workflow**: never edit `version` in
  `package.json`, the lockfile or the manifest, nor the `docker_image` tag.
  The version stays below 1.0.0 until the maintainer runs the Release workflow
  with `release-as: 1.0.0`.
- **Changelog.** Never edit CHANGELOG.md by hand, it is generated at the
  release. Write the PR title as the line the user will read.
- **Commits and PR titles** follow Conventional Commits, in English: `feat` ->
  minor, `fix` / `perf` -> patch, `!` or `BREAKING CHANGE:` -> major (minor
  below 1.0.0); `docs`, `chore`, `ci`, `test`, `style`, `refactor`, `build`
  release nothing.
- **Manifest.** Texts are objects `{ "en", "fr", "de", "es" }`; the catalog
  `description` holds 10 to 100 characters per language; the file stays under
  100 KB. `gladys_version` is `>=5.3.0` (widgets, scene triggers, catalog
  `keywords` and `countries`). Transport: `["cloud"]`. No permission, no
  secret.
- **Forum drafts** (`.github/forum-*.md`) are never committed.
- **Style.** Prettier formats, ESLint catches mistakes. Comments explain why,
  in English. Tests never touch the network (the fake API of
  `test/helpers/fixtures.js`).
