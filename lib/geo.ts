/**
 * Calculates the exact great-circle distance between two GPS coordinates in meters
 * using the Haversine formula.
 */
export function calculateHaversineDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const EARTH_RADIUS_M = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;

  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);

  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);

  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(EARTH_RADIUS_M * c);
}

export interface GeoPosition {
  latitude: number;
  longitude: number;
  accuracy: number;
}

export interface GpsSample {
  latitude: number;
  longitude: number;
  rawLatitude: number;
  rawLongitude: number;
  accuracy: number;
  altitude: number | null;
  speed: number | null;
  heading: number | null;
  timestamp: number;
}

export interface VerifiedGeoPosition extends GeoPosition {
  samplesCount: number;
  isSuspicious: boolean;
  suspiciousReasons: string[];
  sampledAt: number;
}

export interface StoredLocationCheckpoint {
  latitude: number;
  longitude: number;
  accuracy?: number | null;
  timestampMs: number;
  label?: string;
}

export const FAKE_GPS_BLOCK_MESSAGE =
  'Fake GPS / Mock Location detected. Please disable any location spoofing app and try again.';

export class FakeGpsError extends Error {
  public readonly code: 'SYNTHETIC_ACCURACY' | 'FROZEN_COORDS' | 'POOR_SIGNAL';

  constructor(code: 'SYNTHETIC_ACCURACY' | 'FROZEN_COORDS' | 'POOR_SIGNAL', message = FAKE_GPS_BLOCK_MESSAGE) {
    super(message);
    this.name = 'FakeGpsError';
    this.code = code;
  }
}

function mapGeolocationError(error: GeolocationPositionError): Error {
  switch (error.code) {
    case error.PERMISSION_DENIED:
      return new Error(
        'Location permission denied. Please enable GPS access in your browser settings.'
      );
    case error.POSITION_UNAVAILABLE:
      return new Error('Unable to acquire GPS signal. Please try again.');
    case error.TIMEOUT:
      return new Error('GPS request timed out. Move to an area with clearer signal.');
    default:
      return new Error('Failed to fetch live GPS coordinates.');
  }
}

function toSample(position: GeolocationPosition): GpsSample {
  return {
    latitude: Number(position.coords.latitude.toFixed(6)),
    longitude: Number(position.coords.longitude.toFixed(6)),
    rawLatitude: position.coords.latitude,
    rawLongitude: position.coords.longitude,
    accuracy: Number.isFinite(position.coords.accuracy)
      ? Math.round(position.coords.accuracy * 10) / 10
      : 0,
    altitude:
      typeof position.coords.altitude === 'number' && Number.isFinite(position.coords.altitude)
        ? position.coords.altitude
        : null,
    speed:
      typeof position.coords.speed === 'number' && Number.isFinite(position.coords.speed)
        ? position.coords.speed
        : null,
    heading:
      typeof position.coords.heading === 'number' && Number.isFinite(position.coords.heading)
        ? position.coords.heading
        : null,
    timestamp: Date.now(),
  };
}

/**
 * Validates collected multi-sample GPS readings against synthetic/mock-location patterns.
 */
export function evaluateGpsSamples(samples: GpsSample[]): VerifiedGeoPosition {
  if (samples.length === 0) {
    throw new Error('Unable to acquire GPS signal. Please try again.');
  }

  // 1. Unrealistic synthetic accuracy (<= 1m or 0m on any reading) -> hard block
  const hasSyntheticAccuracy = samples.some(
    (s) => !Number.isFinite(s.accuracy) || s.accuracy <= 1 || s.accuracy === 0
  );
  if (hasSyntheticAccuracy) {
    throw new FakeGpsError('SYNTHETIC_ACCURACY', FAKE_GPS_BLOCK_MESSAGE);
  }

  // Pick the latest reading (after GPS warm-up) and best reading across the sample window
  const latest = samples[samples.length - 1];
  const bestAccuracy = Math.min(...samples.map((s) => s.accuracy));

  // 2. Poor GPS signal (> 150m accuracy) -> hard block
  if (latest.accuracy > 150 || bestAccuracy > 150) {
    throw new FakeGpsError('POOR_SIGNAL', FAKE_GPS_BLOCK_MESSAGE);
  }

  // 3. Completely frozen coordinates across 3 readings AND missing altitude/speed/heading -> hard block
  const missingTelemetryAll = samples.every(
    (s) => s.altitude === null && s.speed === null && s.heading === null
  );
  const hasThreeOrMore = samples.length >= 3;
  const firstThree = samples.slice(0, 3);
  const isCompletelyFrozen =
    hasThreeOrMore &&
    firstThree[0].rawLatitude === firstThree[1].rawLatitude &&
    firstThree[1].rawLatitude === firstThree[2].rawLatitude &&
    firstThree[0].rawLongitude === firstThree[1].rawLongitude &&
    firstThree[1].rawLongitude === firstThree[2].rawLongitude;

  if (isCompletelyFrozen && missingTelemetryAll) {
    throw new FakeGpsError('FROZEN_COORDS', FAKE_GPS_BLOCK_MESSAGE);
  }

  // Soft / minor GPS anomaly checks -> allow punch but flag for Admin inspection
  const suspiciousReasons: string[] = [];

  if (isCompletelyFrozen && !missingTelemetryAll) {
    suspiciousReasons.push('Zero GPS drift across 3 consecutive readings');
  }

  // Check for sudden teleportation/oscillation (> 100m jump within the 2.5s sample window)
  let maxJumpMeters = 0;
  for (let i = 1; i < samples.length; i += 1) {
    const dist = calculateHaversineDistanceMeters(
      samples[i - 1].latitude,
      samples[i - 1].longitude,
      samples[i].latitude,
      samples[i].longitude
    );
    if (dist > maxJumpMeters) {
      maxJumpMeters = dist;
    }
  }
  if (maxJumpMeters > 100) {
    suspiciousReasons.push(`GPS position jumped ${maxJumpMeters}m during 2.5s verification`);
  }

  // Check for weak/degraded accuracy (80m - 150m)
  if (latest.accuracy > 80) {
    suspiciousReasons.push(`Low GPS precision (±${Math.round(latest.accuracy)}m)`);
  }

  // Check for exact-integer ultra-low accuracy paired with missing sensor telemetry
  if (
    missingTelemetryAll &&
    samples.every((s) => Number.isInteger(s.accuracy) && s.accuracy <= 5)
  ) {
    suspiciousReasons.push('Uniform integer accuracy with no altitude/speed/heading telemetry');
  }

  return {
    latitude: latest.latitude,
    longitude: latest.longitude,
    accuracy: Math.round(latest.accuracy),
    samplesCount: samples.length,
    isSuspicious: suspiciousReasons.length > 0,
    suspiciousReasons,
    sampledAt: latest.timestamp,
  };
}

/**
 * Samples navigator.geolocation.watchPosition 3 times over ~2.5 seconds with
 * enableHighAccuracy: true and maximumAge: 0, blocking mock/spoofed GPS readings.
 */
export function sampleVerifiedGpsPosition(options?: {
  targetSamples?: number;
  windowMs?: number;
  timeoutMs?: number;
  onSampleProgress?: (collected: number, total: number) => void;
}): Promise<VerifiedGeoPosition> {
  const targetSamples = options?.targetSamples ?? 3;
  const windowMs = options?.windowMs ?? 2500;
  const timeoutMs = options?.timeoutMs ?? 12000;
  const minSpacingMs = Math.max(600, Math.floor((windowMs - 300) / Math.max(1, targetSamples - 1)));

  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !('geolocation' in navigator)) {
      reject(new Error('Geolocation is not supported by your browser.'));
      return;
    }

    const samples: GpsSample[] = [];
    let lastAcceptedAt = 0;
    let settled = false;
    let watchId: number | null = null;
    const pollTimers: Array<ReturnType<typeof setTimeout>> = [];
    let hardTimeoutId: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      if (watchId !== null) {
        try {
          navigator.geolocation.clearWatch(watchId);
        } catch {
          // Ignore clearWatch errors
        }
        watchId = null;
      }
      pollTimers.forEach((t) => clearTimeout(t));
      pollTimers.length = 0;
      if (hardTimeoutId !== null) {
        clearTimeout(hardTimeoutId);
        hardTimeoutId = null;
      }
    };

    const finishWithSamples = () => {
      if (settled) return;
      settled = true;
      cleanup();
      try {
        const result = evaluateGpsSamples(samples);
        resolve(result);
      } catch (err) {
        reject(err);
      }
    };

    const failWithError = (err: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    const recordPosition = (position: GeolocationPosition, forceAccept = false) => {
      if (settled) return;
      const now = Date.now();
      if (!forceAccept && samples.length > 0 && now - lastAcceptedAt < minSpacingMs) {
        return;
      }

      samples.push(toSample(position));
      lastAcceptedAt = now;
      options?.onSampleProgress?.(samples.length, targetSamples);

      if (samples.length >= targetSamples) {
        finishWithSamples();
      }
    };

    const triggerSupplementalFix = (expectedCount: number) => {
      if (settled || samples.length >= expectedCount) return;
      navigator.geolocation.getCurrentPosition(
        (pos) => recordPosition(pos, true),
        () => {
          // Wait for watchPosition or hard timeout if supplemental poll fails
        },
        {
          enableHighAccuracy: true,
          maximumAge: 0,
          timeout: 5000,
        }
      );
    };

    watchId = navigator.geolocation.watchPosition(
      (position) => recordPosition(position, false),
      (error) => {
        if (error.code === error.PERMISSION_DENIED) {
          failWithError(mapGeolocationError(error));
          return;
        }
        if (samples.length === 0 && error.code === error.POSITION_UNAVAILABLE) {
          failWithError(mapGeolocationError(error));
        }
      },
      {
        enableHighAccuracy: true,
        maximumAge: 0,
        timeout: timeoutMs,
      }
    );

    // Space supplemental polls across ~2.5s so stationary phones still produce 3 fresh readings
    pollTimers.push(setTimeout(() => triggerSupplementalFix(2), Math.round(windowMs * 0.42)));
    pollTimers.push(setTimeout(() => triggerSupplementalFix(3), Math.round(windowMs * 0.92)));

    // After ~3.6s if at least 2 readings arrived, finalize instead of hanging until hard timeout
    pollTimers.push(
      setTimeout(() => {
        if (!settled && samples.length >= 2) {
          finishWithSamples();
        }
      }, windowMs + 1400)
    );

    hardTimeoutId = setTimeout(() => {
      if (settled) return;
      if (samples.length > 0) {
        finishWithSamples();
      } else {
        failWithError(new Error('GPS request timed out. Move to an area with clearer signal.'));
      }
    }, timeoutMs);
  });
}

const LAST_GEO_STORAGE_PREFIX = 'tg_last_geo_check_';

export function recordLastLocationCheckpoint(
  userId: string,
  checkpoint: StoredLocationCheckpoint
): void {
  if (typeof window === 'undefined' || !userId) return;
  try {
    window.localStorage.setItem(
      `${LAST_GEO_STORAGE_PREFIX}${userId}`,
      JSON.stringify(checkpoint)
    );
  } catch {
    // Ignore storage quota / private mode errors
  }
}

export function getLastLocationCheckpoint(userId: string): StoredLocationCheckpoint | null {
  if (typeof window === 'undefined' || !userId) return null;
  try {
    const raw = window.localStorage.getItem(`${LAST_GEO_STORAGE_PREFIX}${userId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredLocationCheckpoint>;
    if (
      typeof parsed.latitude === 'number' &&
      typeof parsed.longitude === 'number' &&
      typeof parsed.timestampMs === 'number'
    ) {
      return {
        latitude: parsed.latitude,
        longitude: parsed.longitude,
        accuracy: typeof parsed.accuracy === 'number' ? parsed.accuracy : null,
        timestampMs: parsed.timestampMs,
        label: typeof parsed.label === 'string' ? parsed.label : undefined,
      };
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Flags impossible travel if any prior punch or location checkpoint occurred within
 * < 5 minutes and > 2 km away from the current coordinates.
 */
export function detectImpossibleTravel(
  current: { latitude: number; longitude: number; timestampMs: number },
  checkpoints: StoredLocationCheckpoint[]
): { suspicious: boolean; reason: string | null } {
  const MAX_WINDOW_MS = 5 * 60 * 1000; // 5 minutes
  const MIN_DISTANCE_M = 2000; // 2 km

  for (const prev of checkpoints) {
    if (!Number.isFinite(prev.latitude) || !Number.isFinite(prev.longitude)) continue;
    const elapsedMs = current.timestampMs - prev.timestampMs;
    if (elapsedMs < 0 || elapsedMs >= MAX_WINDOW_MS) continue;

    const distanceMeters = calculateHaversineDistanceMeters(
      prev.latitude,
      prev.longitude,
      current.latitude,
      current.longitude
    );

    if (distanceMeters > MIN_DISTANCE_M) {
      const km = (distanceMeters / 1000).toFixed(2);
      const mins = Math.max(0.1, elapsedMs / 60000).toFixed(1);
      return {
        suspicious: true,
        reason: `Impossible travel: moved ${km} km in ${mins} min since last ${prev.label || 'location check'}`,
      };
    }
  }

  return { suspicious: false, reason: null };
}

export function getCurrentBrowserPosition(): Promise<GeoPosition> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !('geolocation' in navigator)) {
      reject(new Error('Geolocation is not supported by your browser.'));
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (position) => {
        resolve({
          latitude: Number(position.coords.latitude.toFixed(6)),
          longitude: Number(position.coords.longitude.toFixed(6)),
          accuracy: Math.round(position.coords.accuracy),
        });
      },
      (error) => {
        reject(mapGeolocationError(error));
      },
      {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 0,
      }
    );
  });
}

export function getGoogleMapsUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps?q=${encodeURIComponent(lat)},${encodeURIComponent(lng)}`;
}
