// -----------------------------------------------------------------------------
// HTTP client of the open data of Stan, the buses of Nancy (Métropole du
// Grand Nancy, run by Keolis Grand Nancy), published by Fluo Grand Est:
// https://transport.data.gouv.fr/datasets/fr-200052264-t0034-0000-1
// No key, Licence Ouverte 2.0 (Etalab). Two sources:
//   GTFS_URL          the timetable (6.2 MB zip, stop_times.txt 53 MB once
//                     inflated), from the open data platform of the Grand Est
//                     region (Cityway, public key "OPENDATA", operator
//                     "STAN", the same platform as Stan):
//                     asked at most daily with If-Modified-Since, 304 when
//                     unchanged, nothing downloaded (the platform sends
//                     "ETag: *", useless: the Last-Modified is kept);
//   TRIP_UPDATES_URL  GTFS-RT trip updates of the whole network (about
//                     180 KB: the trips of the next two hours), through the
//                     proxy of transport.data.gouv.fr: ONE request for every
//                     followed stop.
// Stan publishes no service alerts in its open data.
// -----------------------------------------------------------------------------

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { decodeFeed } from './gtfs-rt.js';

const GTFS_URL =
  process.env.STAN_GTFS_URL ||
  'https://api.grandest2.cityway.fr/exs/GTFS?Key=OPENDATA&OperatorCode=STAN';
const TRIP_UPDATES_URL =
  process.env.STAN_TRIP_UPDATES_URL ||
  'https://proxy.transport.data.gouv.fr/resource/fluo-stan-nancy-gtfs-rt-trip-update';
const TIMEOUT_MS = 20000;
const GTFS_TIMEOUT_MS = 120000;
// The zip is about 6.2 MB: anything far bigger is not the timetable.
const GTFS_MAX_BYTES = 64 * 1024 * 1024;
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const USER_AGENT = `gladys-stan-nancy/${version} (+https://github.com/William-De71/gladys-stan-nancy)`;

const ENDPOINTS = {
  GTFS: 'gtfs',
  TRIP_UPDATES: 'trip_updates',
};

class StanError extends Error {
  /**
   * @param {string} kind - `busy`, `unreachable` or `invalid`.
   * @param {string} message - The detail.
   * @param {object} [extra] - `{ status }`.
   */
  constructor(kind, message, { status = null } = {}) {
    super(message);
    this.name = 'StanError';
    this.kind = kind;
    this.status = status;
  }
}

/**
 * @description The fingerprint of a zip.
 * @param {Buffer} bytes - The archive.
 * @returns {string} Its SHA-1, in hex.
 */
const fingerprint = (bytes) => createHash('sha1').update(bytes).digest('hex');

/**
 * @description A client of the open data of Stan.
 * @param {object} [options] - Options.
 * @param {Function} [options.fetch] - The fetch function (tests).
 * @param {Function} [options.now] - `() => number` in ms.
 * @param {string} [options.gtfsUrl] - The timetable (tests, end-to-end runs).
 * @param {string} [options.tripUpdatesUrl] - The trip updates (same).
 * @returns {object} The methods, and `requests` for the diagnostic.
 */
function createStanClient({
  fetch: fetchFn = globalThis.fetch,
  now = () => Date.now(),
  gtfsUrl = GTFS_URL,
  tripUpdatesUrl = TRIP_UPDATES_URL,
} = {}) {
  // Requests made, per endpoint, for the diagnostic.
  const requests = { total: 0, byEndpoint: {}, failed: 0, notModified: 0, last: null };

  /**
   * @description Get a file of the open data.
   * @param {string} endpoint - ENDPOINTS, for the counters.
   * @param {string} url - The URL.
   * @param {object} [options] - `{ timeout, headers }`.
   * @returns {Promise<Response>} The answer (200, or 304 to a conditional
   * request).
   */
  async function call(endpoint, url, { timeout = TIMEOUT_MS, headers = {} } = {}) {
    requests.total += 1;
    requests.byEndpoint[endpoint] = (requests.byEndpoint[endpoint] ?? 0) + 1;
    requests.last = now();
    let response;
    try {
      response = await fetchFn(url, {
        headers: { 'user-agent': USER_AGENT, ...headers },
        signal: AbortSignal.timeout(timeout),
      });
    } catch (err) {
      requests.failed += 1;
      throw new StanError('unreachable', err.cause?.code ?? err.message);
    }
    if (response.status === 304) {
      requests.notModified += 1;
      return response;
    }
    if (!response.ok) {
      requests.failed += 1;
      let kind = 'unreachable';
      if (response.status === 429 || response.status === 503) {
        kind = 'busy';
      } else if (response.status >= 400 && response.status < 500) {
        kind = 'invalid';
      }
      throw new StanError(kind, `${endpoint}: HTTP ${response.status}`, {
        status: response.status,
      });
    }
    return response;
  }

  /**
   * @description The bytes of an answer.
   * @param {string} endpoint - ENDPOINTS.
   * @param {Response} response - The answer.
   * @param {number} [max] - The largest accepted size.
   * @returns {Promise<Buffer>} The bytes.
   */
  async function bytesOf(endpoint, response, max = GTFS_MAX_BYTES) {
    let body;
    try {
      body = Buffer.from(await response.arrayBuffer());
    } catch (err) {
      requests.failed += 1;
      throw new StanError('unreachable', `${endpoint}: ${err.message}`);
    }
    if (body.length > max) {
      requests.failed += 1;
      throw new StanError('invalid', `${endpoint}: ${body.length} bytes`);
    }
    return body;
  }

  return {
    requests,
    /**
     * @description The timetable, when it changed.
     * @param {string} [known] - The version of the copy kept: its
     * Last-Modified (or, from a server without it, its SHA-1).
     * @returns {Promise<{ zip: Buffer, version: string }|null>} The archive
     * and its version, null when it is the copy kept.
     */
    gtfs: async (known = '') => {
      const conditional = known && !/^[0-9a-f]{40}$/.test(known);
      const response = await call(ENDPOINTS.GTFS, gtfsUrl, {
        timeout: GTFS_TIMEOUT_MS,
        headers: conditional ? { 'if-modified-since': known } : {},
      });
      if (response.status === 304) {
        return null;
      }
      const zip = await bytesOf(ENDPOINTS.GTFS, response);
      const version = response.headers.get('last-modified') || fingerprint(zip);
      if (known && version === known) {
        requests.notModified += 1;
        return null;
      }
      return { zip, version };
    },
    /**
     * @description The trip updates of the whole network.
     * @returns {Promise<object>} `{ timestamp, tripUpdates }`.
     */
    tripUpdates: async () => {
      const response = await call(ENDPOINTS.TRIP_UPDATES, tripUpdatesUrl);
      const body = await bytesOf(ENDPOINTS.TRIP_UPDATES, response, 8 * 1024 * 1024);
      try {
        return decodeFeed(body);
      } catch (err) {
        requests.failed += 1;
        throw new StanError('invalid', `${ENDPOINTS.TRIP_UPDATES}: ${err.message}`);
      }
    },
  };
}

export {
  GTFS_URL,
  TRIP_UPDATES_URL,
  USER_AGENT,
  ENDPOINTS,
  StanError,
  fingerprint,
  createStanClient,
};
