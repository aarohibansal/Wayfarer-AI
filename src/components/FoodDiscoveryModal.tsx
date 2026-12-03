import React, { useMemo, useState } from 'react';
import {
  AvailableTimeSlot,
  DaySchedule,
  Place,
  RecommendationContextMode,
  RestaurantCandidate,
  SavedRestaurantItem,
  ScoredRestaurantRecommendation,
  TripConfig,
} from '../types/itinerary';
import { clusterDiningCandidates } from '../utils/clustering';
import { resolveEffectiveFoodPreferences } from '../utils/dietaryFilter';
import { computeLegAlternatives, formatTime12, haversineDistance, isValidCoordinate } from '../utils/geo';
import { formatOperatingHoursLabel } from '../utils/operatingHours';
import { scoreAndRankRestaurants } from '../utils/restaurantScoring';
import { fetchNearbyRestaurants, searchSpecificRestaurant } from '../utils/restaurantSearch';
import { candidateToPlace } from './AvailableSlotDiningPanel';
import { RestaurantDetailModal } from './RestaurantDetailModal';
import {
  AlertTriangle,
  Bookmark,
  Check,
  Clock,
  Compass,
  Eye,
  Footprints,
  Loader2,
  MapPin,
  Plus,
  Search,
  SlidersHorizontal,
  Star,
  Trash2,
  Utensils,
} from 'lucide-react';

interface FoodDiscoveryModalProps {
  daySchedule: DaySchedule;
  allDaysSchedules?: DaySchedule[];
  tripConfig: TripConfig;
  initialSlot?: AvailableTimeSlot | null;
  initialMealType?: 'breakfast' | 'lunch' | 'dinner' | 'cafe';
  savedRestaurants?: SavedRestaurantItem[];
  onAddFoodStop: (place: Place, dayNumber: number, slot?: AvailableTimeSlot) => void;
  onSaveRestaurantForLater?: (
    candidate: RestaurantCandidate,
    options?: { isMustVisit?: boolean; discoveredFrom?: string; assignedDay?: number | null }
  ) => void;
  onRemoveSavedRestaurant?: (id: string) => void;
  onOpenFoodPreferences?: () => void;
  onClose: () => void;
}

const CONTEXT_OPTIONS: Array<{ id: RecommendationContextMode; label: string }> = [
  { id: 'along_route', label: 'Along Current Route' },
  { id: 'near_current_stop', label: 'Near Itinerary Stop' },
  { id: 'near_next_attraction', label: 'Near Next Attraction' },
  { id: 'near_hotel', label: 'Near Hotel' },
  { id: 'available_time', label: 'During Available Free Time' },
  { id: 'anywhere_in_city', label: 'Anywhere in City' },
];

export const FoodDiscoveryModal: React.FC<FoodDiscoveryModalProps> = ({
  daySchedule,
  allDaysSchedules = [],
  tripConfig,
  initialSlot = null,
  initialMealType = 'lunch',
  savedRestaurants = [],
  onAddFoodStop,
  onSaveRestaurantForLater,
  onRemoveSavedRestaurant,
  onOpenFoodPreferences,
  onClose,
}) => {
  const [activeModeTab, setActiveModeTab] = useState<'discover' | 'specific' | 'saved'>('discover');
  const [mealType, setMealType] = useState<'breakfast' | 'lunch' | 'dinner' | 'cafe'>(initialMealType);
  const [contextMode, setContextMode] = useState<RecommendationContextMode>(
    initialSlot ? 'available_time' : 'along_route'
  );
  const [radiusKm, setRadiusKm] = useState<number>(0.85);
  const [customQuery, setCustomQuery] = useState('');

  const validDayStops = useMemo(
    () =>
      daySchedule.stops.filter(
        (s) =>
          s.kind !== 'available_time' &&
          isValidCoordinate(s.lat, s.lng)
      ),
    [daySchedule.stops]
  );

  const [selectedStopAnchorId, setSelectedStopAnchorId] = useState<string>(
    validDayStops[0]?.id || ''
  );

  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [usedRadiusMeters, setUsedRadiusMeters] = useState<number>(850);
  const [expandedRadius, setExpandedRadius] = useState(false);
  const [clusterSummary, setClusterSummary] = useState<{ clusterCount: number; noiseCount: number } | null>(
    null
  );
  const [recommendations, setRecommendations] = useState<ScoredRestaurantRecommendation[]>([]);
  const [addedKeys, setAddedKeys] = useState<Set<string>>(new Set());
  const [selectedDurations, setSelectedDurations] = useState<Record<string, number>>({});
  const [detailTarget, setDetailTarget] = useState<ScoredRestaurantRecommendation | null>(null);

  // User-Discovered / Paste Restaurant State
  const [specificName, setSpecificName] = useState('');
  const [specificAddress, setSpecificAddress] = useState('');
  const [specificSource, setSpecificSource] = useState('Traveler Discovered');
  const [isLookingUpSpecific, setIsLookingUpSpecific] = useState(false);
  const [specificError, setSpecificError] = useState<string | null>(null);
  const [specificMatches, setSpecificMatches] = useState<ScoredRestaurantRecommendation[]>([]);
  const [moveDayTargets, setMoveDayTargets] = useState<Record<string, number>>({});

  // Manual entry fallback
  const [showManualForm, setShowManualForm] = useState(false);
  const [manualName, setManualName] = useState('');
  const [manualAddress, setManualAddress] = useState('');
  const [manualCuisine, setManualCuisine] = useState('');
  const [manualDuration, setManualDuration] = useState(60);

  const foodPrefs = useMemo(
    () =>
      resolveEffectiveFoodPreferences(
        tripConfig.preferences.dietaryPreferences,
        tripConfig.preferences.foodPreferences
      ),
    [tripConfig.preferences.dietaryPreferences, tripConfig.preferences.foodPreferences]
  );

  const alreadyScheduledFoodNames = useMemo(() => {
    const names = new Set<string>();
    const allStops =
      allDaysSchedules.length > 0
        ? allDaysSchedules.flatMap((d) => d.stops)
        : daySchedule.stops;
    for (const s of allStops) {
      if (s.kind === 'place' && s.place) {
        const cat = (s.place.category || '').toLowerCase();
        if (s.place.isAddedFoodStop || cat === 'restaurant' || cat === 'cafe') {
          names.add(s.place.name.trim().toLowerCase());
        }
      }
    }
    return names;
  }, [allDaysSchedules, daySchedule.stops]);

  const savedIdsSet = useMemo(
    () => new Set(savedRestaurants.map((s) => s.candidate.id || s.candidate.name.toLowerCase())),
    [savedRestaurants]
  );

  const resolveAnchorsForContext = (): {
    anchors: Array<{ name: string; lat: number; lng: number }>;
    prevAnchor: { name: string; lat: number; lng: number };
    nextAnchor?: { name: string; lat: number; lng: number };
    radiusOverrideMeters?: number;
  } => {
    const hotelAnchor = isValidCoordinate(tripConfig.hotel.lat, tripConfig.hotel.lng)
      ? {
          name: tripConfig.hotel.name || 'Hotel',
          lat: tripConfig.hotel.lat,
          lng: tripConfig.hotel.lng,
        }
      : null;

    if (contextMode === 'available_time' && initialSlot) {
      const a: Array<{ name: string; lat: number; lng: number }> = [];
      if (isValidCoordinate(initialSlot.previousLat, initialSlot.previousLng)) {
        a.push({
          name: initialSlot.previousStopName,
          lat: initialSlot.previousLat,
          lng: initialSlot.previousLng,
        });
      }
      if (isValidCoordinate(initialSlot.nextFixedLat, initialSlot.nextFixedLng)) {
        a.push({
          name: initialSlot.nextFixedStopTitle,
          lat: initialSlot.nextFixedLat,
          lng: initialSlot.nextFixedLng,
        });
      }
      if (a.length === 0 && hotelAnchor) a.push(hotelAnchor);
      return {
        anchors: a,
        prevAnchor: a[0] || { name: 'Anchor', lat: 0, lng: 0 },
        nextAnchor: a[1],
      };
    }

    if (contextMode === 'near_hotel' && hotelAnchor) {
      return {
        anchors: [hotelAnchor],
        prevAnchor: hotelAnchor,
      };
    }

    if (
      (contextMode === 'near_current_stop' || contextMode === 'near_next_attraction') &&
      validDayStops.length > 0
    ) {
      const chosenIdx = validDayStops.findIndex((s) => s.id === selectedStopAnchorId);
      const baseIdx = chosenIdx >= 0 ? chosenIdx : 0;
      const targetStop =
        contextMode === 'near_next_attraction'
          ? validDayStops[Math.min(validDayStops.length - 1, baseIdx + 1)]
          : validDayStops[baseIdx];
      const anchor = {
        name: targetStop.title,
        lat: targetStop.lat,
        lng: targetStop.lng,
      };
      const nextStop =
        contextMode === 'near_current_stop' && baseIdx + 1 < validDayStops.length
          ? {
              name: validDayStops[baseIdx + 1].title,
              lat: validDayStops[baseIdx + 1].lat,
              lng: validDayStops[baseIdx + 1].lng,
            }
          : undefined;
      return {
        anchors: nextStop ? [anchor, nextStop] : [anchor],
        prevAnchor: anchor,
        nextAnchor: nextStop,
      };
    }

    // along_route or anywhere_in_city
    const routeAnchors = validDayStops.map((s) => ({
      name: s.title,
      lat: s.lat,
      lng: s.lng,
    }));
    if (routeAnchors.length === 0 && hotelAnchor) {
      routeAnchors.push(hotelAnchor);
    }

    return {
      anchors: routeAnchors,
      prevAnchor: routeAnchors[0] || hotelAnchor || { name: tripConfig.destination, lat: 0, lng: 0 },
      nextAnchor: routeAnchors[1],
      radiusOverrideMeters: contextMode === 'anywhere_in_city' ? 2800 : undefined,
    };
  };

  const handleSearchNearby = async (overrideRadiusKm?: number) => {
    setIsSearching(true);
    setSearchError(null);
    setRecommendations([]);

    const { anchors, prevAnchor, nextAnchor, radiusOverrideMeters } = resolveAnchorsForContext();
    const targetMeters =
      radiusOverrideMeters || Math.round((overrideRadiusKm || radiusKm) * 1000);

    const res = await fetchNearbyRestaurants({
      anchors,
      radiusMeters: targetMeters,
      destination: tripConfig.destination,
      query: customQuery.trim() || undefined,
      mealType,
    });

    if (!res.ok) {
      setIsSearching(false);
      setSearchError(
        res.error ||
          'Places service could not be reached. Please retry or enter a restaurant manually.'
      );
      return;
    }

    setUsedRadiusMeters(res.usedRadiusMeters);
    setExpandedRadius(res.expandedRadius);

    const clusterResult = clusterDiningCandidates(res.candidates, {
      epsKm: res.usedRadiusMeters / 1000,
      minPts: 3,
    });
    setClusterSummary({
      clusterCount: clusterResult.clusters.length,
      noiseCount: clusterResult.noise.length,
    });

    const alreadyRecSet = new Set(recommendations.map((r) => r.candidate.name.toLowerCase()));
    const scored = scoreAndRankRestaurants({
      candidates: res.candidates,
      clusterResult,
      prevAnchor,
      nextAnchor,
      windowStart: initialSlot?.startTime,
      windowEnd: initialSlot?.endTime,
      mealType,
      preferredTransportMode: tripConfig.preferences.defaultTransportMode || 'walking',
      foodPreferences: foodPrefs,
      alreadyScheduledNames: alreadyScheduledFoodNames,
      alreadyRecommendedNames: alreadyRecSet,
      savedRestaurantIds: savedIdsSet,
      visitDateISO: daySchedule.dateISO,
      timeZone: daySchedule.timezone,
    });

    setRecommendations(scored);
    setIsSearching(false);
  };

  const handleSearchSpecificRestaurant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!specificName.trim()) return;
    setIsLookingUpSpecific(true);
    setSpecificError(null);
    setSpecificMatches([]);

    const res = await searchSpecificRestaurant({
      query: specificName.trim(),
      address: specificAddress.trim() || undefined,
      destination: tripConfig.destination,
    });

    if (!res.found || res.candidates.length === 0) {
      setIsLookingUpSpecific(false);
      setSpecificError(
        res.error ||
          'Restaurant could not be found in OpenStreetMap. Check the name or enter it manually.'
      );
      return;
    }

    const { prevAnchor, nextAnchor } = resolveAnchorsForContext();
    const clusterResult = clusterDiningCandidates(res.candidates, {
      epsKm: 1.0,
      minPts: 2,
    });

    const scored = scoreAndRankRestaurants({
      candidates: res.candidates,
      clusterResult,
      prevAnchor,
      nextAnchor,
      mealType,
      preferredTransportMode: tripConfig.preferences.defaultTransportMode || 'walking',
      foodPreferences: foodPrefs,
      savedRestaurantIds: savedIdsSet,
      visitDateISO: daySchedule.dateISO,
      timeZone: daySchedule.timezone,
    });

    setSpecificMatches(scored);
    setIsLookingUpSpecific(false);
  };

  const handleAddRecommendation = (
    rec: ScoredRestaurantRecommendation,
    dayOverride?: number
  ) => {
    const dur = selectedDurations[rec.candidate.id] || rec.suggestedDurationMin || 60;
    const targetDay = dayOverride || daySchedule.dayNumber;
    const slotToUse =
      dayOverride && dayOverride !== daySchedule.dayNumber ? undefined : initialSlot || undefined;
    const place = candidateToPlace(rec.candidate, targetDay, dur, mealType, slotToUse);
    onAddFoodStop(place, targetDay, slotToUse);
    setAddedKeys((prev) => new Set([...prev, rec.candidate.id]));
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualName.trim()) return;
    const { prevAnchor } = resolveAnchorsForContext();
    const hasCoords = isValidCoordinate(prevAnchor.lat, prevAnchor.lng);
    const candidate: RestaurantCandidate = {
      id: `manual-${Date.now()}`,
      name: manualName.trim(),
      category: mealType === 'cafe' ? 'cafe' : 'restaurant',
      address: manualAddress.trim() || `${manualName.trim()}, ${tripConfig.destination}`,
      lat: hasCoords ? prevAnchor.lat : 0,
      lng: hasCoords ? prevAnchor.lng : 0,
      cuisines: manualCuisine.trim() ? [manualCuisine.trim()] : [],
      cuisineLabel: manualCuisine.trim() || 'User-entered venue',
      source: 'User Entered',
      dietarySignals: {
        vegetarian: 'unknown',
        vegan: 'unknown',
        eggetarian: 'unknown',
        pescatarian: 'unknown',
        halal: 'unknown',
        kosher: 'unknown',
        jain: 'unknown',
        glutenFree: 'unknown',
        dairyFree: 'unknown',
        allergenInfoAvailable: false,
        explicitAllergenTags: [],
      },
    };
    const place = candidateToPlace(
      candidate,
      daySchedule.dayNumber,
      manualDuration,
      mealType,
      initialSlot || undefined
    );
    if (!hasCoords) place.verification = 'unverified';
    onAddFoodStop(place, daySchedule.dayNumber, initialSlot || undefined);
    setManualName('');
    setManualAddress('');
    setManualCuisine('');
    setShowManualForm(false);
  };

  const evaluateBestDayForSavedItem = (cand: RestaurantCandidate): { dayNumber: number; detourMin: number } | null => {
    if (!isValidCoordinate(cand.lat, cand.lng) || allDaysSchedules.length === 0) return null;
    let best: { dayNumber: number; detourMin: number } | null = null;
    for (const day of allDaysSchedules) {
      const valid = day.stops.filter((s) => isValidCoordinate(s.lat, s.lng));
      if (valid.length === 0) continue;
      let minDist = Infinity;
      let closestAnchor = valid[0];
      for (const st of valid) {
        const d = haversineDistance(st.lat, st.lng, cand.lat, cand.lng);
        if (d < minDist) {
          minDist = d;
          closestAnchor = st;
        }
      }
      const mode = tripConfig.preferences.defaultTransportMode || 'walking';
      const leg = computeLegAlternatives(minDist);
      const mins = (leg[mode] || leg.walking).durationMinutes * 2;
      if (!best || mins < best.detourMin) {
        best = { dayNumber: day.dayNumber, detourMin: mins };
      }
    }
    return best;
  };

  const activeRestrictionsSummary = [
    ...(foodPrefs.strictDietaryRestrictions || []).map((x) => `${x} (strict)`),
    ...(foodPrefs.generalDietaryPreferences || []),
    ...(foodPrefs.allergies || []).map((a) => `Allergy: ${a}`),
  ];

  return (
    <div className="fixed inset-0 z-50 bg-neutral-900/45 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-neutral-200 shadow-xl max-w-3xl w-full max-h-[90vh] flex flex-col overflow-hidden text-xs">
        {/* Modal Header */}
        <div className="p-4 border-b border-neutral-100 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-neutral-100 border border-neutral-200 flex items-center justify-center text-neutral-800">
              <Utensils className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-bold text-neutral-900 text-sm">
                Dining Discovery &amp; Saved Restaurants — Day {daySchedule.dayNumber}
              </h3>
              <p className="text-[11px] text-neutral-500">
                Real OpenStreetMap venues clustered with DBSCAN · Personalized by dietary rules, route detour, and hours
                {initialSlot
                  ? ` · Filling ${formatTime12(initialSlot.startTime)}–${formatTime12(initialSlot.endTime)} window`
                  : ''}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="text-neutral-400 hover:text-neutral-700 font-semibold p-1 cursor-pointer"
          >
            ✕
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="flex items-center justify-between gap-2 px-4 pt-2.5 border-b border-neutral-200 bg-neutral-50/70">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setActiveModeTab('discover')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-t-lg border-b-2 cursor-pointer ${
                activeModeTab === 'discover'
                  ? 'border-slate-900 text-slate-900 bg-white'
                  : 'border-transparent text-neutral-500 hover:text-neutral-900'
              }`}
            >
              Nearby &amp; Route Discovery
            </button>
            <button
              type="button"
              onClick={() => setActiveModeTab('specific')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-t-lg border-b-2 cursor-pointer ${
                activeModeTab === 'specific'
                  ? 'border-slate-900 text-slate-900 bg-white'
                  : 'border-transparent text-neutral-500 hover:text-neutral-900'
              }`}
            >
              Lookup / Paste Restaurant
            </button>
            <button
              type="button"
              onClick={() => setActiveModeTab('saved')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-t-lg border-b-2 cursor-pointer ${
                activeModeTab === 'saved'
                  ? 'border-slate-900 text-slate-900 bg-white'
                  : 'border-transparent text-neutral-500 hover:text-neutral-900'
              }`}
            >
              Saved &amp; Must-Visit ({savedRestaurants.length})
            </button>
          </div>

          {onOpenFoodPreferences && (
            <button
              type="button"
              onClick={onOpenFoodPreferences}
              className="mb-1.5 px-2.5 py-1 bg-white hover:bg-neutral-100 border border-neutral-300 rounded-md text-[11px] font-semibold text-neutral-700 flex items-center gap-1 cursor-pointer"
            >
              <SlidersHorizontal className="w-3 h-3" />
              <span>Edit Food Preferences</span>
            </button>
          )}
        </div>

        {/* Active Preference Strip */}
        <div className="px-4 py-2 bg-neutral-50 border-b border-neutral-200 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <span className="text-neutral-700">
            <strong>Active profile:</strong>{' '}
            {activeRestrictionsSummary.length > 0
              ? activeRestrictionsSummary.join(' · ')
              : 'No dietary restrictions set'}
            {(foodPrefs.preferredCuisines || []).length > 0
              ? ` · Preferred: ${foodPrefs.preferredCuisines.join(', ')}`
              : ''}
            {(foodPrefs.budgetTiers || []).length > 0
              ? ` · Budget: ${foodPrefs.budgetTiers.join(', ')}`
              : ''}
          </span>
        </div>

        {/* TAB 1: Nearby & Route Discovery */}
        {activeModeTab === 'discover' && (
          <>
            <div className="p-4 bg-white border-b border-neutral-200 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {/* Search Context */}
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-neutral-700 block">
                    Search Location Context
                  </label>
                  <select
                    value={contextMode}
                    onChange={(e) => setContextMode(e.target.value as RecommendationContextMode)}
                    className="w-full px-2.5 py-1.5 border border-neutral-300 rounded-lg bg-white text-xs"
                  >
                    {CONTEXT_OPTIONS.map((opt) => (
                      <option
                        key={opt.id}
                        value={opt.id}
                        disabled={opt.id === 'available_time' && !initialSlot}
                      >
                        {opt.label}
                        {opt.id === 'available_time' && !initialSlot ? ' (open from slot)' : ''}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Meal Focus */}
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-neutral-700 block">
                    Meal / Break Focus
                  </label>
                  <select
                    value={mealType}
                    onChange={(e) =>
                      setMealType(e.target.value as 'breakfast' | 'lunch' | 'dinner' | 'cafe')
                    }
                    className="w-full px-2.5 py-1.5 border border-neutral-300 rounded-lg bg-white text-xs"
                  >
                    <option value="breakfast">Breakfast (morning)</option>
                    <option value="lunch">Lunch</option>
                    <option value="dinner">Dinner</option>
                    <option value="cafe">Coffee / Café / Bakery</option>
                  </select>
                </div>

                {/* Walking Radius */}
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-neutral-700 flex items-center justify-between">
                    <span>Search Radius (DBSCAN ε)</span>
                    <span className="font-mono tabular-nums text-neutral-900">{radiusKm} km</span>
                  </label>
                  <input
                    type="range"
                    min={0.5}
                    max={3.0}
                    step={0.15}
                    value={radiusKm}
                    onChange={(e) => setRadiusKm(parseFloat(e.target.value))}
                    className="w-full accent-slate-900 mt-1"
                  />
                </div>
              </div>

              {/* Stop Anchor Picker if Near Current or Next Stop */}
              {(contextMode === 'near_current_stop' || contextMode === 'near_next_attraction') &&
                validDayStops.length > 0 && (
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-neutral-700 block">
                      Anchor Itinerary Stop
                    </label>
                    <select
                      value={selectedStopAnchorId}
                      onChange={(e) => setSelectedStopAnchorId(e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-neutral-300 rounded-lg bg-white text-xs"
                    >
                      {validDayStops.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.title} ({formatTime12(s.arrivalTime)})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="Optional filter by dish, cuisine, or keyword (e.g. ramen, tapas, espresso)..."
                  value={customQuery}
                  onChange={(e) => setCustomQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleSearchNearby();
                    }
                  }}
                  className="flex-1 px-3 py-1.5 border border-neutral-300 rounded-lg text-xs"
                />
                <button
                  type="button"
                  onClick={() => handleSearchNearby()}
                  disabled={isSearching}
                  className="px-4 py-1.5 bg-slate-900 hover:bg-slate-800 text-white font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0"
                >
                  {isSearching ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Search className="w-3.5 h-3.5" />
                  )}
                  <span>{isSearching ? 'Searching...' : 'Search Real Places'}</span>
                </button>
              </div>
            </div>

            {/* Results List */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {isSearching && (
                <div className="py-10 text-center text-neutral-500 space-y-2">
                  <Loader2 className="w-6 h-6 animate-spin mx-auto text-slate-800" />
                  <p>Querying OpenStreetMap Overpass, clustering with DBSCAN, and scoring matches...</p>
                </div>
              )}

              {!isSearching && searchError && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl space-y-2 text-rose-950">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <div className="space-y-1.5">
                      <p className="font-semibold">{searchError}</p>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => handleSearchNearby()}
                          className="px-3 py-1 bg-white border border-rose-300 rounded-md font-semibold cursor-pointer"
                        >
                          Retry
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowManualForm((p) => !p)}
                          className="px-3 py-1 bg-slate-900 text-white rounded-md font-semibold cursor-pointer"
                        >
                          Enter Manually
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {showManualForm && (
                <form
                  onSubmit={handleManualSubmit}
                  className="p-3 bg-neutral-50 border border-neutral-200 rounded-xl space-y-2"
                >
                  <p className="font-bold text-neutral-900">Enter Restaurant Manually</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      required
                      placeholder="Restaurant name"
                      value={manualName}
                      onChange={(e) => setManualName(e.target.value)}
                      className="px-2.5 py-1.5 border border-neutral-300 rounded-lg bg-white"
                    />
                    <input
                      type="text"
                      placeholder="Address"
                      value={manualAddress}
                      onChange={(e) => setManualAddress(e.target.value)}
                      className="px-2.5 py-1.5 border border-neutral-300 rounded-lg bg-white"
                    />
                    <input
                      type="text"
                      placeholder="Cuisine (optional)"
                      value={manualCuisine}
                      onChange={(e) => setManualCuisine(e.target.value)}
                      className="px-2.5 py-1.5 border border-neutral-300 rounded-lg bg-white"
                    />
                    <input
                      type="number"
                      min={15}
                      max={180}
                      step={5}
                      value={manualDuration}
                      onChange={(e) => setManualDuration(parseInt(e.target.value, 10) || 60)}
                      className="px-2.5 py-1.5 border border-neutral-300 rounded-lg bg-white font-mono tabular-nums"
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowManualForm(false)}
                      className="px-3 py-1 text-neutral-600 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="px-3 py-1 bg-slate-900 text-white rounded-lg font-semibold cursor-pointer"
                    >
                      Add to Day {daySchedule.dayNumber}
                    </button>
                  </div>
                </form>
              )}

              {!isSearching && !searchError && recommendations.length === 0 && (
                <div className="py-10 text-center text-neutral-500 space-y-2">
                  <Compass className="w-7 h-7 text-neutral-300 mx-auto" />
                  <p>
                    Click <strong>Search Real Places</strong> to inspect nearby restaurants and cafés scored for your preferences and itinerary.
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowManualForm(true)}
                    className="text-[11px] font-semibold text-neutral-700 underline cursor-pointer"
                  >
                    Or enter a restaurant manually
                  </button>
                </div>
              )}

              {!isSearching && recommendations.length > 0 && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between text-[11px] text-neutral-500 font-mono tabular-nums">
                    <span>
                      {recommendations.length} eligible venues within {(usedRadiusMeters / 1000).toFixed(2)} km
                      {expandedRadius ? ' (radius auto-expanded)' : ''}
                    </span>
                    {clusterSummary && (
                      <span>
                        DBSCAN: {clusterSummary.clusterCount} clusters · {clusterSummary.noiseCount} standalone preserved
                      </span>
                    )}
                  </div>

                  {recommendations.map((rec) => {
                    const { candidate, dietaryResult } = rec;
                    const chosenDur =
                      selectedDurations[candidate.id] || rec.suggestedDurationMin || 60;
                    const isAdded = addedKeys.has(candidate.id);
                    const isSaved = savedRestaurants.some(
                      (s) => s.candidate.id === candidate.id || s.candidate.name === candidate.name
                    );

                    return (
                      <div
                        key={candidate.id}
                        className="p-3.5 bg-white border border-neutral-200 rounded-xl flex flex-col sm:flex-row sm:items-start justify-between gap-3"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-bold text-neutral-900 text-sm">
                              {candidate.name}
                            </span>
                            <span className="text-neutral-300">·</span>
                            <span className="text-neutral-600 font-medium">
                              {candidate.cuisineLabel}
                              {candidate.priceTier ? ` · ${candidate.priceTier}` : ''}
                              {candidate.rating ? ` · ★ ${candidate.rating.toFixed(1)}` : ''}
                            </span>
                            <span className="text-neutral-300">·</span>
                            <span className="font-mono font-semibold text-neutral-700 tabular-nums">
                              Score {rec.totalScore}/100
                            </span>
                          </div>

                          <p className="text-[11px] text-neutral-500 flex items-center gap-1">
                            <MapPin className="w-3 h-3 text-neutral-400 shrink-0" />
                            <span>{candidate.address}</span>
                          </p>

                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-neutral-700 font-mono tabular-nums">
                            <span className="flex items-center gap-1">
                              <Footprints className="w-3 h-3 text-emerald-700" />
                              <span>
                                {rec.travelToRestaurantMin !== null
                                  ? `${rec.travelToRestaurantMin}m (${rec.distanceFromAnchorKm.toFixed(2)} km)`
                                  : `${rec.distanceFromAnchorKm.toFixed(2)} km`}
                                {rec.detourAdditionalMinutes !== null
                                  ? ` · +${rec.detourAdditionalMinutes}m detour`
                                  : ''}
                              </span>
                            </span>
                            <span className="font-sans text-neutral-600 flex items-center gap-1">
                              <Clock className="w-3 h-3 text-neutral-400" />
                              <span>
                                {candidate.openHours
                                  ? formatOperatingHoursLabel(
                                      candidate.openHours,
                                      candidate.openHours.is24Hours,
                                      daySchedule.dateISO
                                    )
                                  : candidate.openingHoursRaw
                                  ? `Hours: ${candidate.openingHoursRaw}`
                                  : 'Opening hours unverified'}
                              </span>
                            </span>
                          </div>

                          <p
                            className={`text-[11px] ${
                              dietaryResult.allergenCrossContactRisk ||
                              dietaryResult.suitabilityStatus === 'unverified'
                                ? 'text-amber-900'
                                : 'text-emerald-800'
                            }`}
                          >
                            <strong>Dietary:</strong> {dietaryResult.statusLabel}
                          </p>
                          <p className="text-[11px] text-neutral-600">
                            {rec.reasonSummary} · {rec.fitMessage}
                          </p>
                        </div>

                        <div className="flex sm:flex-col items-center sm:items-end gap-1.5 shrink-0">
                          <div className="flex items-center gap-1.5">
                            <select
                              value={chosenDur}
                              onChange={(e) =>
                                setSelectedDurations((prev) => ({
                                  ...prev,
                                  [candidate.id]: parseInt(e.target.value, 10),
                                }))
                              }
                              className="px-2 py-1 border border-neutral-300 rounded-lg bg-white font-mono text-[11px] tabular-nums"
                            >
                              <option value={30}>30m café</option>
                              <option value={45}>45m quick</option>
                              <option value={60}>60m meal</option>
                              <option value={75}>75m meal</option>
                              <option value={90}>90m slow</option>
                            </select>

                            <button
                              type="button"
                              onClick={() => handleAddRecommendation(rec)}
                              className={`px-3 py-1.5 rounded-lg font-semibold flex items-center gap-1 cursor-pointer ${
                                isAdded
                                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-300'
                                  : 'bg-slate-900 hover:bg-slate-800 text-white'
                              }`}
                            >
                              {isAdded ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                              <span>{isAdded ? 'Added' : 'Add to Itinerary'}</span>
                            </button>
                          </div>

                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setDetailTarget(rec)}
                              className="px-2.5 py-1 bg-white hover:bg-neutral-50 border border-neutral-300 rounded-lg text-[11px] font-semibold text-neutral-700 flex items-center gap-1 cursor-pointer"
                            >
                              <Eye className="w-3 h-3" />
                              <span>View Details</span>
                            </button>

                            {onSaveRestaurantForLater && (
                              <button
                                type="button"
                                onClick={() =>
                                  onSaveRestaurantForLater(candidate, { isMustVisit: false })
                                }
                                className={`px-2.5 py-1 border rounded-lg text-[11px] font-semibold flex items-center gap-1 cursor-pointer ${
                                  isSaved
                                    ? 'bg-sky-50 border-sky-300 text-sky-900'
                                    : 'bg-white hover:bg-neutral-50 border-neutral-300 text-neutral-700'
                                }`}
                              >
                                <Bookmark className="w-3 h-3" />
                                <span>{isSaved ? 'Saved' : 'Save for Later'}</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        )}

        {/* TAB 2: User-Discovered / Paste Restaurant */}
        {activeModeTab === 'specific' && (
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            <form
              onSubmit={handleSearchSpecificRestaurant}
              className="p-3.5 bg-neutral-50 border border-neutral-200 rounded-xl space-y-3"
            >
              <div>
                <h4 className="font-bold text-neutral-900">
                  Add a Restaurant You Found (Search or Paste Name &amp; Address)
                </h4>
                <p className="text-[11px] text-neutral-600 mt-0.5">
                  Look up any specific spot from your notes or social media. Wayfarer checks real coordinates, dietary tags, and route detour before scheduling—and never deletes Must-Visit spots.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  required
                  placeholder="Restaurant name (e.g. Botín, Dishoom, Afuri)"
                  value={specificName}
                  onChange={(e) => setSpecificName(e.target.value)}
                  className="px-2.5 py-1.5 border border-neutral-300 rounded-lg bg-white"
                />
                <input
                  type="text"
                  placeholder="Street or neighborhood (optional)"
                  value={specificAddress}
                  onChange={(e) => setSpecificAddress(e.target.value)}
                  className="px-2.5 py-1.5 border border-neutral-300 rounded-lg bg-white"
                />
                <input
                  type="text"
                  placeholder="Source note (e.g. Instagram, Friend)"
                  value={specificSource}
                  onChange={(e) => setSpecificSource(e.target.value)}
                  className="px-2.5 py-1.5 border border-neutral-300 rounded-lg bg-white"
                />
              </div>

              <div className="flex justify-between items-center">
                <button
                  type="button"
                  onClick={() => setShowManualForm((p) => !p)}
                  className="text-[11px] font-semibold text-neutral-600 hover:text-neutral-900 underline cursor-pointer"
                >
                  Or enter restaurant manually
                </button>
                <button
                  type="submit"
                  disabled={isLookingUpSpecific || !specificName.trim()}
                  className="px-4 py-1.5 bg-slate-900 hover:bg-slate-800 text-white font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {isLookingUpSpecific ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Search className="w-3.5 h-3.5" />
                  )}
                  <span>Lookup &amp; Check Route Fit</span>
                </button>
              </div>
            </form>

            {specificError && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-950 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{specificError}</span>
              </div>
            )}

            {specificMatches.map((rec) => {
              const { candidate, dietaryResult } = rec;
              const isSignificantDetour =
                (rec.detourAdditionalMinutes !== null && rec.detourAdditionalMinutes >= 25) ||
                rec.distanceFromAnchorKm >= 2.0;
              const bestDayMatch = evaluateBestDayForSavedItem(candidate);
              const selectedOtherDay =
                moveDayTargets[candidate.id] ||
                bestDayMatch?.dayNumber ||
                Math.min(tripConfig.numDays, daySchedule.dayNumber + 1);

              return (
                <div
                  key={candidate.id}
                  className="p-4 bg-white border border-neutral-200 rounded-xl space-y-3"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                    <div className="space-y-1">
                      <h5 className="font-bold text-neutral-900 text-sm">{candidate.name}</h5>
                      <p className="text-[11px] text-neutral-500">
                        {candidate.cuisineLabel} · {candidate.address}
                      </p>
                      <p className="text-[11px] font-mono text-neutral-700 tabular-nums">
                        Distance from Day {daySchedule.dayNumber} route:{' '}
                        {rec.distanceFromAnchorKm.toFixed(2)} km
                        {rec.detourAdditionalMinutes !== null
                          ? ` (+${rec.detourAdditionalMinutes} min detour)`
                          : ''}
                      </p>
                      <p className="text-[11px] text-neutral-700">
                        <strong>Dietary:</strong> {dietaryResult.statusLabel}
                      </p>
                    </div>

                    <div className="flex flex-wrap gap-1.5 shrink-0">
                      {onSaveRestaurantForLater && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              onSaveRestaurantForLater(candidate, {
                                isMustVisit: true,
                                discoveredFrom: specificSource,
                              })
                            }
                            className="px-2.5 py-1 bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-950 rounded-lg font-semibold flex items-center gap-1 cursor-pointer"
                          >
                            <Star className="w-3.5 h-3.5" />
                            <span>Save as Must-Visit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onSaveRestaurantForLater(candidate, {
                                isMustVisit: false,
                                discoveredFrom: specificSource,
                              })
                            }
                            className="px-2.5 py-1 bg-white hover:bg-neutral-50 border border-neutral-300 text-neutral-700 rounded-lg font-semibold flex items-center gap-1 cursor-pointer"
                          >
                            <Bookmark className="w-3.5 h-3.5" />
                            <span>Save for Later</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Detour Warning Prompt (exact guidance required) */}
                  {isSignificantDetour ? (
                    <div className="p-3 bg-amber-50 border border-amber-300 rounded-xl space-y-2.5">
                      <div className="flex items-start gap-2 text-amber-950">
                        <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                        <div className="space-y-0.5">
                          <p className="font-bold">
                            This restaurant requires a significant detour. Would you like to keep it, move it to another day, or view closer alternatives?
                          </p>
                          {bestDayMatch && bestDayMatch.dayNumber !== daySchedule.dayNumber && (
                            <p className="text-[11px] text-amber-900">
                              Best route fit appears to be <strong>Day {bestDayMatch.dayNumber}</strong> (~
                              {bestDayMatch.detourMin} min round-trip from stops on that day).
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleAddRecommendation(rec, daySchedule.dayNumber)}
                          className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg font-semibold cursor-pointer"
                        >
                          Keep It on Day {daySchedule.dayNumber}
                        </button>

                        {tripConfig.numDays > 1 && (
                          <div className="flex items-center gap-1 bg-white border border-amber-300 rounded-lg p-1">
                            <select
                              value={selectedOtherDay}
                              onChange={(e) =>
                                setMoveDayTargets((prev) => ({
                                  ...prev,
                                  [candidate.id]: parseInt(e.target.value, 10),
                                }))
                              }
                              className="px-1.5 py-0.5 text-[11px] bg-transparent font-semibold"
                            >
                              {Array.from({ length: tripConfig.numDays }, (_, i) => i + 1).map(
                                (d) => (
                                  <option key={d} value={d}>
                                    Day {d}
                                  </option>
                                )
                              )}
                            </select>
                            <button
                              type="button"
                              onClick={() => handleAddRecommendation(rec, selectedOtherDay)}
                              className="px-2.5 py-1 bg-amber-900 text-white rounded font-semibold text-[11px] cursor-pointer"
                            >
                              Move to Day {selectedOtherDay}
                            </button>
                          </div>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            setActiveModeTab('discover');
                            handleSearchNearby();
                          }}
                          className="px-3 py-1.5 bg-white hover:bg-neutral-100 border border-neutral-300 text-neutral-800 rounded-lg font-semibold cursor-pointer"
                        >
                          View Closer Alternatives
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between pt-1 border-t border-neutral-100">
                      <span className="text-[11px] text-emerald-800 font-medium">
                        Fits conveniently near your Day {daySchedule.dayNumber} stops.
                      </span>
                      <button
                        type="button"
                        onClick={() => handleAddRecommendation(rec, daySchedule.dayNumber)}
                        className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add to Day {daySchedule.dayNumber}</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* TAB 3: Saved & Must-Visit Restaurants */}
        {activeModeTab === 'saved' && (
          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {savedRestaurants.length === 0 ? (
              <div className="py-12 text-center text-neutral-500 space-y-2">
                <Bookmark className="w-7 h-7 text-neutral-300 mx-auto" />
                <p>No restaurants saved to this trip yet.</p>
                <p className="text-[11px]">
                  Use <strong>Save for Later</strong> on recommendations or <strong>Lookup / Paste Restaurant</strong> to collect spots you want to visit.
                </p>
              </div>
            ) : (
              savedRestaurants.map((item) => {
                const bestDay = evaluateBestDayForSavedItem(item.candidate);
                return (
                  <div
                    key={item.id}
                    className="p-3.5 bg-white border border-neutral-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-neutral-900 text-sm">
                          {item.candidate.name}
                        </span>
                        {item.isMustVisit && (
                          <span className="text-[11px] font-semibold text-amber-800">
                            · ★ Must-Visit
                          </span>
                        )}
                        <span className="text-[11px] text-neutral-500">
                          · {item.candidate.cuisineLabel}
                        </span>
                      </div>
                      <p className="text-[11px] text-neutral-500">{item.candidate.address}</p>
                      {bestDay && (
                        <p className="text-[11px] text-emerald-800 font-medium">
                          Closest route fit: Day {bestDay.dayNumber} (~{bestDay.detourMin} min detour)
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          const targetDay = bestDay?.dayNumber || daySchedule.dayNumber;
                          const place = candidateToPlace(
                            item.candidate,
                            targetDay,
                            item.candidate.category === 'cafe' ? 35 : 60,
                            item.candidate.category === 'cafe' ? 'cafe' : mealType
                          );
                          if (item.isMustVisit) place.priority = 'must_visit';
                          onAddFoodStop(place, targetDay);
                        }}
                        className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add to Day {bestDay?.dayNumber || daySchedule.dayNumber}</span>
                      </button>

                      {onSaveRestaurantForLater && (
                        <button
                          type="button"
                          onClick={() =>
                            onSaveRestaurantForLater(item.candidate, {
                              isMustVisit: !item.isMustVisit,
                            })
                          }
                          className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                            item.isMustVisit
                              ? 'bg-amber-100 border-amber-300 text-amber-950'
                              : 'bg-white border-neutral-300 text-neutral-700'
                          }`}
                          title="Toggle Must-Visit protection"
                        >
                          <Star className="w-3.5 h-3.5" />
                        </button>
                      )}

                      {onRemoveSavedRestaurant && (
                        <button
                          type="button"
                          onClick={() => onRemoveSavedRestaurant(item.id)}
                          className="p-1.5 text-neutral-400 hover:text-rose-600 cursor-pointer"
                          title="Remove from saved"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>

      {/* Detail Modal */}
      {detailTarget && (
        <RestaurantDetailModal
          recommendation={detailTarget}
          defaultDurationMin={
            selectedDurations[detailTarget.candidate.id] || detailTarget.suggestedDurationMin
          }
          isSaved={savedRestaurants.some(
            (s) =>
              s.candidate.id === detailTarget.candidate.id ||
              s.candidate.name === detailTarget.candidate.name
          )}
          isMustVisit={savedRestaurants.some(
            (s) =>
              (s.candidate.id === detailTarget.candidate.id ||
                s.candidate.name === detailTarget.candidate.name) &&
              s.isMustVisit
          )}
          onAddToItinerary={(cand, dur) => {
            const place = candidateToPlace(
              cand,
              daySchedule.dayNumber,
              dur,
              mealType,
              initialSlot || undefined
            );
            onAddFoodStop(place, daySchedule.dayNumber, initialSlot || undefined);
          }}
          onSaveForLater={(cand, mustVisit) =>
            onSaveRestaurantForLater?.(cand, { isMustVisit: Boolean(mustVisit) })
          }
          onClose={() => setDetailTarget(null)}
        />
      )}
    </div>
  );
};
