import { RestaurantCandidate } from '../types/itinerary';

export interface AnchorSearchPoint {
  name: string;
  lat: number;
  lng: number;
}

export interface NearbyFoodFetchResult {
  ok: boolean;
  candidates: RestaurantCandidate[];
  usedRadiusMeters: number;
  expandedRadius: boolean;
  source: string;
  cached?: boolean;
  error?: string;
}

export async function fetchNearbyRestaurants(params: {
  anchors: AnchorSearchPoint[];
  radiusMeters?: number;
  destination?: string;
  query?: string;
  mealType?: 'breakfast' | 'lunch' | 'dinner' | 'cafe';
}): Promise<NearbyFoodFetchResult> {
  try {
    const res = await fetch('/api/food/nearby', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });

    const data = await res.json();
    if (!res.ok && (!data || !Array.isArray(data.candidates))) {
      return {
        ok: false,
        candidates: [],
        usedRadiusMeters: params.radiusMeters || 800,
        expandedRadius: false,
        source: 'OpenStreetMap Overpass',
        error:
          data?.error ||
          'Unable to reach the restaurant places service. You can retry or enter a restaurant manually.',
      };
    }

    return {
      ok: Boolean(data.ok ?? true),
      candidates: Array.isArray(data.candidates) ? data.candidates : [],
      usedRadiusMeters: data.usedRadiusMeters || params.radiusMeters || 800,
      expandedRadius: Boolean(data.expandedRadius),
      source: data.source || 'OpenStreetMap Overpass',
      cached: Boolean(data.cached),
      error: data.error,
    };
  } catch (err: any) {
    return {
      ok: false,
      candidates: [],
      usedRadiusMeters: params.radiusMeters || 800,
      expandedRadius: false,
      source: 'OpenStreetMap Overpass',
      error:
        'Network error while searching nearby restaurants. Check your connection or add a restaurant manually.',
    };
  }
}

export async function searchSpecificRestaurant(params: {
  query: string;
  address?: string;
  destination?: string;
}): Promise<{
  ok: boolean;
  found: boolean;
  candidates: RestaurantCandidate[];
  error?: string;
}> {
  try {
    const res = await fetch('/api/food/search-specific', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const data = await res.json();
    return {
      ok: res.ok,
      found: Boolean(data.found && Array.isArray(data.candidates) && data.candidates.length > 0),
      candidates: Array.isArray(data.candidates) ? data.candidates : [],
      error: data.error,
    };
  } catch (err) {
    return {
      ok: false,
      found: false,
      candidates: [],
      error: 'Unable to look up restaurant right now. You can still enter its details manually.',
    };
  }
}
