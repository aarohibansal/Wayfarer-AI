import { ModeAlternative, TransportMode } from '../types/itinerary';

/**
 * Validates that latitude and longitude are valid numeric geographic coordinates.
 * Rejects (0, 0), out-of-range bounds, and fabricated fallback coordinates (e.g. NYC 40.7128, -74.0060).
 */
export function isValidCoordinate(lat?: number, lng?: number): boolean {
  if (typeof lat !== 'number' || typeof lng !== 'number') return false;
  if (isNaN(lat) || isNaN(lng)) return false;
  if (lat === 0 && lng === 0) return false;
  if (lat < -90 || lat > 90) return false;
  if (lng < -180 || lng > 180) return false;
  // Strictly reject NYC fallback coordinates (40.7128, -74.0060)
  if (Math.abs(lat - 40.7128) < 0.001 && Math.abs(lng - -74.0060) < 0.001) return false;
  return true;
}

/**
 * Calculate Haversine distance in kilometers.
 * Validates both start and destination coordinates before calculating.
 * Uses strict coordinate order: lat1 (number), lon1 (number), lat2 (number), lon2 (number).
 * Returns -1 if either coordinate pair is invalid.
 */
export function haversineDistance(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  if (!isValidCoordinate(lat1, lon1) || !isValidCoordinate(lat2, lon2)) {
    return -1;
  }
  if (lat1 === lat2 && lon1 === lon2) return 0;
  const R = 6371; // Radius of the Earth in km
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 100) / 100;
}

// Convert "HH:mm" to minutes from midnight
export function timeToMinutes(timeStr: string): number {
  if (!timeStr) return 0;
  const parts = timeStr.split(':');
  const h = parseInt(parts[0], 10) || 0;
  const m = parseInt(parts[1], 10) || 0;
  return h * 60 + m;
}

// Convert minutes from midnight to "HH:mm" (24-hour)
export function minutesToTime(totalMinutes: number): string {
  const norm = ((totalMinutes % 1440) + 1440) % 1440;
  const h = Math.floor(norm / 60);
  const m = norm % 60;
  return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`;
}

// Format "HH:mm" to "9:30 AM" or "10:15 PM" for clear traveler display
export function formatTime12(timeStr: string): string {
  if (!timeStr) return '';
  const [hStr, mStr] = timeStr.split(':');
  let h = parseInt(hStr, 10);
  const m = parseInt(mStr, 10);
  const ampm = h >= 12 ? 'PM' : 'AM';
  h = h % 12;
  if (h === 0) h = 12;
  return `${h}:${m.toString().padStart(2, '0')} ${ampm}`;
}

// Format duration minutes to "1h 20m" or "45m"
export function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes}m`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

// Format duration with friendly label for half day / full day / all day
export function formatDurationWithLabel(minutes: number): string {
  if (minutes === 240) return '4 hrs (Half Day)';
  if (minutes === 300) return '5 hrs (Half Day)';
  if (minutes === 480) return '8 hrs (Full Day)';
  if (minutes === 600) return '10 hrs (Full Day)';
  if (minutes >= 660) return '11 hrs (All Day Excursion)';
  if (minutes < 60) return `${minutes} mins`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h} hrs` : `${h}h ${m}m`;
}

// Check if a given "HH:mm" is considered "after dark" based on nightStartTime (e.g. "19:00")
export function isAfterDark(timeStr: string, nightStartTime: string = '19:00'): boolean {
  return timeToMinutes(timeStr) >= timeToMinutes(nightStartTime);
}

// Compute multi-mode route options between two points
export function computeLegAlternatives(
  distanceKm: number,
  currencySymbol: string = '$'
): Record<TransportMode, ModeAlternative> {
  const dist = Math.max(0.1, distanceKm);

  // Walking: ~4.8 km/h + 2 min buffer
  const walkMin = Math.max(3, Math.round((dist / 4.8) * 60 + 2));
  // Transit: ~22 km/h + 6 min station walk & wait
  const transitMin = Math.max(8, Math.round((dist / 22) * 60 + 6));
  // Taxi: ~28 km/h + 4 min hail/pickup
  const taxiMin = Math.max(5, Math.round((dist / 28) * 60 + 4));
  // Driving: ~32 km/h + 6 min parking
  const driveMin = Math.max(7, Math.round((dist / 32) * 60 + 6));

  const taxiCost = Math.round(5 + dist * 2.8);
  const transitCost = dist > 15 ? '3.50' : '2.20';

  return {
    walking: {
      durationMinutes: walkMin,
      distanceKm: Math.round(dist * 10) / 10,
      estimatedCost: 'Free',
      effort: walkMin > 20 ? 'High' : walkMin > 10 ? 'Moderate' : 'Low',
      note: walkMin > 25 ? 'Long walk - consider transit or taxi' : undefined,
    },
    transit: {
      durationMinutes: transitMin,
      distanceKm: Math.round(dist * 10) / 10,
      estimatedCost: `${currencySymbol}${transitCost}`,
      effort: 'Moderate',
      note: 'Subway / Metro with estimated transfers',
    },
    taxi: {
      durationMinutes: taxiMin,
      distanceKm: Math.round(dist * 10) / 10,
      estimatedCost: `${currencySymbol}${taxiCost}`,
      effort: 'Low',
      note: 'Fastest door-to-door comfort',
    },
    driving: {
      durationMinutes: driveMin,
      distanceKm: Math.round(dist * 10) / 10,
      estimatedCost: `${currencySymbol}${Math.round(dist * 0.8 + 4)}`,
      effort: 'Moderate',
      note: 'Includes estimated parking walk',
    },
  };
}

// Recommend a default mode based on distance, time of day, and traveler preferences
export function pickRecommendedMode(
  distanceKm: number,
  timeOfDay: string,
  preferences: {
    maxWalkingMinutesPerLeg: number;
    defaultTransportMode: TransportMode;
    nightModePreference: TransportMode;
    nightStartTime: string;
  }
): { mode: TransportMode; reason: string } {
  const isNight = isAfterDark(timeOfDay, preferences.nightStartTime);
  const alts = computeLegAlternatives(distanceKm);

  // If night preference applies
  if (isNight && preferences.nightModePreference && distanceKm > 0.8) {
    return {
      mode: preferences.nightModePreference,
      reason: `Traveler preference for ${preferences.nightModePreference} after dark (${preferences.nightStartTime})`,
    };
  }

  // If walking duration is within traveler's preferred limit
  if (alts.walking.durationMinutes <= preferences.maxWalkingMinutesPerLeg) {
    return {
      mode: 'walking',
      reason: `Comfortable walking distance (${alts.walking.durationMinutes} min <= ${preferences.maxWalkingMinutesPerLeg} min limit)`,
    };
  }

  // If distance is long regional, prefer transit
  if (distanceKm > 10) {
    return {
      mode: 'transit',
      reason: 'Regional distance best served by train or metro to avoid heavy city traffic',
    };
  }

  const fallbackFasterMode: TransportMode =
    preferences.defaultTransportMode === 'walking'
      ? 'taxi'
      : preferences.defaultTransportMode || 'taxi';

  return {
    mode: fallbackFasterMode,
    reason: `Walking would take ${alts.walking.durationMinutes} min (exceeds preferred ${preferences.maxWalkingMinutesPerLeg} min limit)`,
  };
}

/**
 * Infers an IANA timezone from destination text and optional coordinates.
 */
export function inferTimezoneFromDestination(
  destination: string = '',
  lat?: number,
  lng?: number
): string {
  const lower = destination.toLowerCase();
  if (lower.includes('maui') || lower.includes('hawaii') || lower.includes('honolulu') || lower.includes('oahu') || lower.includes('kauai') || lower.includes('kona')) {
    return 'Pacific/Honolulu';
  }
  if (lower.includes('tokyo') || lower.includes('kyoto') || lower.includes('osaka') || lower.includes('japan')) {
    return 'Asia/Tokyo';
  }
  if (lower.includes('barcelona') || lower.includes('madrid') || lower.includes('spain')) {
    return 'Europe/Madrid';
  }
  if (lower.includes('paris') || lower.includes('france') || lower.includes('nice') || lower.includes('lyon')) {
    return 'Europe/Paris';
  }
  if (lower.includes('rome') || lower.includes('italy') || lower.includes('milan') || lower.includes('florence') || lower.includes('venice')) {
    return 'Europe/Rome';
  }
  if (lower.includes('london') || lower.includes('uk') || lower.includes('united kingdom') || lower.includes('edinburgh')) {
    return 'Europe/London';
  }
  if (lower.includes('new york') || lower.includes('nyc') || lower.includes('boston') || lower.includes('miami') || lower.includes('washington')) {
    return 'America/New_York';
  }
  if (lower.includes('chicago') || lower.includes('austin') || lower.includes('dallas')) {
    return 'America/Chicago';
  }
  if (lower.includes('denver') || lower.includes('phoenix') || lower.includes('salt lake')) {
    return 'America/Denver';
  }
  if (lower.includes('los angeles') || lower.includes('san francisco') || lower.includes('seattle') || lower.includes('california')) {
    return 'America/Los_Angeles';
  }
  if (lower.includes('sydney') || lower.includes('melbourne') || lower.includes('australia')) {
    return 'Australia/Sydney';
  }
  if (lower.includes('singapore')) return 'Asia/Singapore';
  if (lower.includes('bangkok') || lower.includes('thailand')) return 'Asia/Bangkok';
  if (lower.includes('dubai')) return 'Asia/Dubai';
  if (lower.includes('seoul') || lower.includes('korea')) return 'Asia/Seoul';

  // Longitude-based fallback using Intl Etc/GMT when coordinates are valid
  if (isValidCoordinate(lat, lng) && typeof lng === 'number') {
    const offsetHours = Math.round(lng / 15);
    if (offsetHours === 0) return 'UTC';
    // Note: Etc/GMT sign is inverted relative to UTC offset
    const sign = offsetHours > 0 ? '-' : '+';
    return `Etc/GMT${sign}${Math.abs(offsetHours)}`;
  }

  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

/**
 * Computes YYYY-MM-DD date string for a trip day index (1-based).
 */
export function getISODateForDay(startDateStr: string, dayNumber: number): string {
  try {
    const parts = (startDateStr || '').split('-').map(Number);
    if (parts.length === 3 && !parts.some(isNaN)) {
      const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + (dayNumber - 1)));
      return d.toISOString().split('T')[0];
    }
  } catch {
    // fallback below
  }
  const d = new Date(Date.now() + (dayNumber - 1) * 86400000);
  return d.toISOString().split('T')[0];
}

/**
 * Returns local UTC offset string like "-10:00", "+09:00", "+02:00", or "Z" for an IANA timezone & date.
 */
export function getTimezoneOffsetString(timeZone: string, dateStr: string): string {
  try {
    const refDate = new Date(`${dateStr}T12:00:00Z`);
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      timeZoneName: 'longOffset',
    }).formatToParts(refDate);
    const tzPart = parts.find((p) => p.type === 'timeZoneName')?.value || '';
    // Format is typically "GMT-10:00" or "GMT+09:00" or "GMT"
    const match = tzPart.match(/GMT([+-]\d{2}:\d{2})/);
    if (match && match[1]) return match[1];
    if (tzPart === 'GMT') return '+00:00';
  } catch {
    // Fallback
  }
  return 'Z';
}

/**
 * Builds a timezone-aware ISO-8601 date-time string in the destination's local timezone.
 * Example: ("2026-10-15", "14:00", "Pacific/Honolulu") -> "2026-10-15T14:00:00-10:00"
 */
export function toZonedDateTimeISO(
  dateStr: string,
  timeHHmm: string,
  timeZone: string
): string {
  const safeDate = dateStr || getISODateForDay('', 1);
  const cleanTime = (timeHHmm || '00:00').slice(0, 5);
  const offset = getTimezoneOffsetString(timeZone, safeDate);
  return `${safeDate}T${cleanTime}:00${offset}`;
}

