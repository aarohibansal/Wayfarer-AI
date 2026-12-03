import { Place, DBSCANClusterResult, RestaurantCandidate } from '../types/itinerary';
import { haversineDistance, isValidCoordinate } from './geo';

export const EARTH_RADIUS_KM = 6371;

export function degreesToRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

/**
 * Haversine central-angle distance in radians using radian coordinates.
 * Multiply by EARTH_RADIUS_KM to obtain kilometers.
 */
export function haversineRadiansDistance(
  lat1Deg: number,
  lon1Deg: number,
  lat2Deg: number,
  lon2Deg: number
): number {
  const lat1 = degreesToRadians(lat1Deg);
  const lon1 = degreesToRadians(lon1Deg);
  const lat2 = degreesToRadians(lat2Deg);
  const lon2 = degreesToRadians(lon2Deg);

  const dLat = lat2 - lat1;
  const dLon = lon2 - lon1;

  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);

  return 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export interface SpatialPoint {
  id: string;
  lat: number;
  lng: number;
}

export interface GenericDBSCANCluster<T extends SpatialPoint> {
  clusterIndex: number;
  items: T[];
  centroidLat: number;
  centroidLng: number;
}

export interface GenericDBSCANResult<T extends SpatialPoint> {
  clusters: GenericDBSCANCluster<T>[];
  noise: T[]; // Preserved isolated points (clusterIndex === -1), never discarded
  clusterMap: Map<string, number>; // id -> clusterIndex (-1 = noise)
  clusterSizeMap: Map<number, number>;
  epsKm: number;
  epsRadians: number;
}

/**
 * Generic DBSCAN (Density-Based Spatial Clustering of Applications with Noise)
 * using Haversine metric in radians (epsRadians = epsKm / EARTH_RADIUS_KM).
 * Purely spatial: does NOT apply dietary filtering or time scheduling.
 */
export function runGenericDBSCAN<T extends SpatialPoint>(
  items: T[],
  epsKm: number = 0.75,
  minPts: number = 2
): GenericDBSCANResult<T> {
  const validItems = items.filter((p) => isValidCoordinate(p.lat, p.lng));
  const n = validItems.length;
  const epsRadians = Math.max(0.01, epsKm) / EARTH_RADIUS_KM;

  if (n === 0) {
    return {
      clusters: [],
      noise: [],
      clusterMap: new Map(),
      clusterSizeMap: new Map(),
      epsKm,
      epsRadians,
    };
  }

  const visited = new Set<string>();
  const clusterMap = new Map<string, number>();
  let currentCluster = 0;

  const getNeighbors = (target: T): T[] => {
    return validItems.filter((p) => {
      const distRad = haversineRadiansDistance(target.lat, target.lng, p.lat, p.lng);
      return distRad <= epsRadians;
    });
  };

  for (const item of validItems) {
    if (visited.has(item.id)) continue;
    visited.add(item.id);

    const neighbors = getNeighbors(item);

    if (neighbors.length < minPts) {
      // Mark as noise/standalone (-1) — never discarded for recommendations
      clusterMap.set(item.id, -1);
    } else {
      clusterMap.set(item.id, currentCluster);
      const queue = [...neighbors];
      let qIdx = 0;

      while (qIdx < queue.length) {
        const neighbor = queue[qIdx++];
        if (!visited.has(neighbor.id)) {
          visited.add(neighbor.id);
          const neighborNeighbors = getNeighbors(neighbor);
          if (neighborNeighbors.length >= minPts) {
            for (const nn of neighborNeighbors) {
              if (!queue.some((q) => q.id === nn.id)) {
                queue.push(nn);
              }
            }
          }
        }

        if (!clusterMap.has(neighbor.id) || clusterMap.get(neighbor.id) === -1) {
          clusterMap.set(neighbor.id, currentCluster);
        }
      }

      currentCluster++;
    }
  }

  const clustersRecord: Record<number, T[]> = {};
  const noise: T[] = [];

  for (const item of validItems) {
    const cIdx = clusterMap.get(item.id) ?? -1;
    if (cIdx === -1) {
      noise.push(item);
    } else {
      if (!clustersRecord[cIdx]) clustersRecord[cIdx] = [];
      clustersRecord[cIdx].push(item);
    }
  }

  const clusterSizeMap = new Map<number, number>();
  const clusters: GenericDBSCANCluster<T>[] = Object.entries(clustersRecord).map(([idx, group]) => {
    const clusterIndex = parseInt(idx, 10);
    clusterSizeMap.set(clusterIndex, group.length);
    const centroidLat = group.reduce((s, g) => s + g.lat, 0) / group.length;
    const centroidLng = group.reduce((s, g) => s + g.lng, 0) / group.length;
    return {
      clusterIndex,
      items: group,
      centroidLat,
      centroidLng,
    };
  });

  return {
    clusters,
    noise,
    clusterMap,
    clusterSizeMap,
    epsKm,
    epsRadians,
  };
}

/**
 * DBSCAN clustering for attractions/places inside the daily itinerary optimizer.
 */
export function runDBSCAN(
  places: Place[],
  epsKm: number = 3.5,
  minPts: number = 2
): {
  clusters: DBSCANClusterResult[];
  outliers: Place[];
  clusterMap: Map<string, number>; // placeId -> clusterIndex (-1 = outlier)
} {
  const validPlaces = places.filter((p) => isValidCoordinate(p.lat, p.lng));
  if (validPlaces.length === 0) {
    return { clusters: [], outliers: [], clusterMap: new Map() };
  }
  if (validPlaces.length <= 2) {
    const clusterMap = new Map<string, number>();
    validPlaces.forEach((p) => clusterMap.set(p.id, 0));
    return {
      clusters: [{ clusterIndex: 0, places: validPlaces }],
      outliers: [],
      clusterMap,
    };
  }

  const generic = runGenericDBSCAN(validPlaces, epsKm, minPts);
  return {
    clusters: generic.clusters.map((c) => ({
      clusterIndex: c.clusterIndex,
      places: c.items,
    })),
    outliers: generic.noise,
    clusterMap: generic.clusterMap,
  };
}

/**
 * Spatial dining clustering using existing Haversine-radian DBSCAN.
 * Starts with a small walking-distance radius (e.g. 0.5–0.8 km) and preserves noise points (-1).
 */
export function clusterDiningCandidates(
  candidates: RestaurantCandidate[],
  options?: {
    epsKm?: number;
    minPts?: number;
  }
): GenericDBSCANResult<RestaurantCandidate> {
  const epsKm = options?.epsKm ?? 0.65;
  const minPts = options?.minPts ?? 2;
  return runGenericDBSCAN(candidates, epsKm, minPts);
}

/**
 * Calculates additional detour cost of an outlier point relative to the day's main cluster
 */
export function calculateOutlierDetour(
  outlier: Place,
  corePlaces: Place[],
  hotelPoint: { lat: number; lng: number }
): {
  detourKm: number;
  detourMin: number;
  explanation: string;
} {
  if (corePlaces.length === 0) {
    const distToHotel = haversineDistance(outlier.lat, outlier.lng, hotelPoint.lat, hotelPoint.lng);
    return {
      detourKm: Math.round(distToHotel * 2 * 10) / 10,
      detourMin: Math.round((distToHotel * 2 / 25) * 60 + 15),
      explanation: `Location is ${Math.round(distToHotel)} km away from base hotel.`,
    };
  }

  // Calculate cluster center
  const centerLat = corePlaces.reduce((sum, p) => sum + p.lat, 0) / corePlaces.length;
  const centerLng = corePlaces.reduce((sum, p) => sum + p.lng, 0) / corePlaces.length;

  const distToClusterCenter = haversineDistance(outlier.lat, outlier.lng, centerLat, centerLng);
  const roundTripDetourKm = Math.round(distToClusterCenter * 2 * 10) / 10;
  // Estimated transit/drive detour time (at ~25 km/h city average + 15 min transfer/boarding overhead)
  const detourMin = Math.max(20, Math.round((roundTripDetourKm / 25) * 60 + 15));

  let explanation = `Geographically isolated: ${Math.round(distToClusterCenter * 10) / 10} km from the day's main activity cluster. Adds ~${detourMin} mins in round-trip transit.`;
  if (outlier.priority === 'optional') {
    explanation += ' Since this is marked Optional, consider moving it to an open day, planning a dedicated excursion, or removing it to ease the schedule.';
  } else if (outlier.priority === 'must_visit') {
    explanation += ' Marked Must Visit: preserved in itinerary, but scheduled with explicit transit travel buffers.';
  }

  return {
    detourKm: roundTripDetourKm,
    detourMin,
    explanation,
  };
}
