import { BlockedPeriod, Place, TransportMode } from '../types/itinerary';
import type { TripItem } from '../components/HomePage';

export interface DeletedPlaceSnapshot {
  tripId: string;
  place: Place;
  originalIndex: number;
  removedOverrides: Record<string, TransportMode>;
}

export interface DeletedBlockedSnapshot {
  tripId: string;
  blockedPeriod: BlockedPeriod;
  originalIndex: number;
}

const LOGISTICS_BLOCKED_TYPES = new Set<BlockedPeriod['type']>([
  'flight',
  'train',
  'check_in',
  'check_out',
]);

/**
 * Returns true if a blocked period represents a core transport or hotel check-in/checkout
 * constraint that should be edited in Hotel / Logistics rather than silently deleted.
 */
export function isProtectedLogisticsBlockedPeriod(bp: BlockedPeriod | undefined | null): boolean {
  if (!bp) return false;
  return LOGISTICS_BLOCKED_TYPES.has(bp.type);
}

/**
 * Removes any transport mode override keys that originate from or terminate at a removed stop ID.
 */
export function partitionLegModeOverridesForStop(
  overrides: Record<string, TransportMode> | undefined,
  stopId: string
): {
  remainingOverrides: Record<string, TransportMode>;
  removedOverrides: Record<string, TransportMode>;
} {
  const source = overrides || {};
  const remainingOverrides: Record<string, TransportMode> = {};
  const removedOverrides: Record<string, TransportMode> = {};

  for (const [key, mode] of Object.entries(source)) {
    const arrowIdx = key.indexOf('->');
    if (arrowIdx === -1) {
      remainingOverrides[key] = mode;
      continue;
    }
    const fromId = key.slice(0, arrowIdx);
    const toId = key.slice(arrowIdx + 2);
    if (fromId === stopId || toId === stopId) {
      removedOverrides[key] = mode;
    } else {
      remainingOverrides[key] = mode;
    }
  }

  return { remainingOverrides, removedOverrides };
}

/**
 * Immutably removes a single Place by exact unique ID from a TripItem,
 * cleans obsolete legModeOverrides referencing that ID, and captures an Undo snapshot.
 */
export function removePlaceFromTrip(
  trip: TripItem,
  placeId: string
): { nextTrip: TripItem; snapshot: DeletedPlaceSnapshot | null } {
  const originalIndex = trip.places.findIndex((p) => p.id === placeId);
  if (originalIndex === -1) {
    return { nextTrip: trip, snapshot: null };
  }

  const placeToRemove = trip.places[originalIndex];
  const nextPlaces = trip.places.filter((p) => p.id !== placeId);
  const { remainingOverrides, removedOverrides } = partitionLegModeOverridesForStop(
    trip.legModeOverrides,
    placeId
  );

  return {
    nextTrip: {
      ...trip,
      places: nextPlaces,
      legModeOverrides: remainingOverrides,
    },
    snapshot: {
      tripId: trip.id,
      place: placeToRemove,
      originalIndex,
      removedOverrides,
    },
  };
}

/**
 * Immutably restores a previously deleted Place back to its original day & exact index,
 * along with any associated legModeOverrides.
 */
export function restorePlaceToTrip(
  trip: TripItem,
  snapshot: DeletedPlaceSnapshot
): TripItem {
  if (trip.id !== snapshot.tripId) return trip;
  if (trip.places.some((p) => p.id === snapshot.place.id)) {
    return trip;
  }

  const safeIndex = Math.max(0, Math.min(snapshot.originalIndex, trip.places.length));
  const nextPlaces = [...trip.places];
  nextPlaces.splice(safeIndex, 0, snapshot.place);

  return {
    ...trip,
    places: nextPlaces,
    legModeOverrides: {
      ...(trip.legModeOverrides || {}),
      ...snapshot.removedOverrides,
    },
  };
}

/**
 * Immutably removes a custom blocked period / hotel break by exact unique ID.
 */
export function removeBlockedPeriodFromTrip(
  trip: TripItem,
  blockedId: string
): { nextTrip: TripItem; snapshot: DeletedBlockedSnapshot | null } {
  const originalIndex = trip.blockedPeriods.findIndex((b) => b.id === blockedId);
  if (originalIndex === -1) {
    return { nextTrip: trip, snapshot: null };
  }

  const blockedPeriod = trip.blockedPeriods[originalIndex];
  const nextBlocked = trip.blockedPeriods.filter((b) => b.id !== blockedId);
  const { remainingOverrides } = partitionLegModeOverridesForStop(
    trip.legModeOverrides,
    blockedId
  );

  return {
    nextTrip: {
      ...trip,
      blockedPeriods: nextBlocked,
      legModeOverrides: remainingOverrides,
    },
    snapshot: {
      tripId: trip.id,
      blockedPeriod,
      originalIndex,
    },
  };
}
