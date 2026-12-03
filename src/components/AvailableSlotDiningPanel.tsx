import React, { useEffect, useState } from 'react';
import {
  AvailableTimeSlot,
  MealOpportunity,
  Place,
  RestaurantCandidate,
  SavedRestaurantItem,
  ScoredRestaurantRecommendation,
  TripConfig,
} from '../types/itinerary';
import { clusterDiningCandidates } from '../utils/clustering';
import { resolveEffectiveFoodPreferences } from '../utils/dietaryFilter';
import { isValidCoordinate } from '../utils/geo';
import { formatOperatingHoursLabel } from '../utils/operatingHours';
import { scoreAndRankRestaurants } from '../utils/restaurantScoring';
import { fetchNearbyRestaurants } from '../utils/restaurantSearch';
import { RestaurantDetailModal } from './RestaurantDetailModal';
import {
  AlertTriangle,
  Bookmark,
  ChevronDown,
  ChevronUp,
  Clock,
  Coffee,
  Eye,
  Footprints,
  Loader2,
  MapPin,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Utensils,
} from 'lucide-react';

interface AvailableSlotDiningPanelProps {
  slot: AvailableTimeSlot;
  mealOpportunity?: MealOpportunity;
  tripConfig?: TripConfig;
  dateISO?: string;
  timeZone?: string;
  alreadyScheduledNames: Set<string>;
  savedRestaurants?: SavedRestaurantItem[];
  onAddRestaurantToSlot: (place: Place, slot: AvailableTimeSlot) => void;
  onSaveRestaurantForLater?: (candidate: RestaurantCandidate, markMustVisit?: boolean) => void;
  onOpenFoodPreferences?: () => void;
  onOpenFullDiningModal?: (
    slot: AvailableTimeSlot,
    mealType: 'breakfast' | 'lunch' | 'dinner' | 'cafe'
  ) => void;
}

export function candidateToPlace(
  candidate: RestaurantCandidate,
  dayNumber: number,
  durationMin: number,
  mealType: 'breakfast' | 'lunch' | 'dinner' | 'cafe',
  slot?: AvailableTimeSlot
): Place {
  return {
    id: `food-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: candidate.name,
    category: candidate.category === 'bakery' ? 'cafe' : candidate.category,
    address: candidate.address,
    lat: candidate.lat,
    lng: candidate.lng,
    expectedDurationMin: durationMin,
    openHours: candidate.openHours,
    isOpen24Hours: candidate.openHours?.is24Hours,
    preferredTimeOfDay:
      mealType === 'breakfast'
        ? 'morning'
        : mealType === 'dinner'
        ? 'evening'
        : 'afternoon',
    priority: 'preferred',
    source: candidate.source,
    verification: isValidCoordinate(candidate.lat, candidate.lng) ? 'verified' : 'unverified',
    verificationNotes: candidate.openingHoursRaw
      ? `Source: ${candidate.source} · Hours: ${candidate.openingHoursRaw}`
      : `Source: ${candidate.source}`,
    placeId: candidate.placeId || candidate.osmId,
    assignedDay: dayNumber,
    beforeCheckIn: slot ? slot.isBeforeCheckIn : undefined,
    afterCheckOut: slot?.isBeforeDeparture ? true : undefined,
    isAddedFoodStop: true,
    dietaryTags: candidate.dietarySignals.explicitAllergenTags,
    cuisine: candidate.cuisineLabel,
    priceTier: candidate.priceTier,
    website: candidate.website || candidate.menuUrl,
  };
}

export const AvailableSlotDiningPanel: React.FC<AvailableSlotDiningPanelProps> = ({
  slot,
  mealOpportunity,
  tripConfig,
  dateISO,
  timeZone,
  alreadyScheduledNames,
  savedRestaurants = [],
  onAddRestaurantToSlot,
  onSaveRestaurantForLater,
  onOpenFoodPreferences,
  onOpenFullDiningModal,
}) => {
  const [isExpanded, setIsExpanded] = useState(false);
  const [radiusKm, setRadiusKm] = useState<number>(0.8);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [usedRadiusMeters, setUsedRadiusMeters] = useState<number>(800);
  const [expandedRadiusNote, setExpandedRadiusNote] = useState(false);
  const [recommendations, setRecommendations] = useState<ScoredRestaurantRecommendation[]>([]);
  const [clusterStats, setClusterStats] = useState<{ clusterCount: number; noiseCount: number } | null>(
    null
  );
  const [showAll, setShowAll] = useState(false);
  const [detailTarget, setDetailTarget] = useState<ScoredRestaurantRecommendation | null>(null);
  const [selectedDurations, setSelectedDurations] = useState<Record<string, number>>({});

  // Manual entry fallback if Overpass fails or returns empty
  const [showManualForm, setShowManualForm] = useState(false);
  const [manualName, setManualName] = useState('');
  const [manualAddress, setManualAddress] = useState('');
  const [manualCuisine, setManualCuisine] = useState('');
  const [manualDuration, setManualDuration] = useState(60);

  const inferredMealType: 'breakfast' | 'lunch' | 'dinner' | 'cafe' =
    mealOpportunity?.mealType || (slot.durationMinutes < 55 ? 'cafe' : 'lunch');

  const savedIdsSet = new Set(
    savedRestaurants.map((s) => s.candidate.id || s.candidate.name.toLowerCase())
  );

  const runSearch = async (targetRadiusKm: number) => {
    if (!tripConfig) return;
    setIsLoading(true);
    setErrorMsg(null);

    const anchors: Array<{ name: string; lat: number; lng: number }> = [];
    if (isValidCoordinate(slot.previousLat, slot.previousLng)) {
      anchors.push({
        name: slot.previousStopName,
        lat: slot.previousLat,
        lng: slot.previousLng,
      });
    }
    if (isValidCoordinate(slot.nextFixedLat, slot.nextFixedLng)) {
      anchors.push({
        name: slot.nextFixedStopTitle,
        lat: slot.nextFixedLat,
        lng: slot.nextFixedLng,
      });
    }

    if (anchors.length === 0 && isValidCoordinate(tripConfig.hotel.lat, tripConfig.hotel.lng)) {
      anchors.push({
        name: tripConfig.hotel.name,
        lat: tripConfig.hotel.lat,
        lng: tripConfig.hotel.lng,
      });
    }

    const res = await fetchNearbyRestaurants({
      anchors,
      radiusMeters: Math.round(targetRadiusKm * 1000),
      destination: tripConfig.destination,
      mealType: inferredMealType,
    });

    if (!res.ok) {
      setIsLoading(false);
      setRecommendations([]);
      setErrorMsg(
        res.error ||
          'Places service temporarily unavailable. Please retry or add a restaurant manually.'
      );
      return;
    }

    const effectiveRadiusKm = res.usedRadiusMeters / 1000;
    setUsedRadiusMeters(res.usedRadiusMeters);
    setExpandedRadiusNote(res.expandedRadius);

    // Step 1: Decoupled DBSCAN spatial clustering in radian space
    const clusterResult = clusterDiningCandidates(res.candidates, {
      epsKm: effectiveRadiusKm,
      minPts: 3,
    });
    setClusterStats({
      clusterCount: clusterResult.clusters.length,
      noiseCount: clusterResult.noise.length,
    });

    // Step 2: Dietary filter + Personalized scoring + Route detour ranking
    const foodPrefs = resolveEffectiveFoodPreferences(
      tripConfig.preferences.dietaryPreferences,
      tripConfig.preferences.foodPreferences
    );

    const prevAnchor = anchors[0] || {
      name: slot.previousStopName,
      lat: slot.previousLat,
      lng: slot.previousLng,
    };
    const nextAnchor = isValidCoordinate(slot.nextFixedLat, slot.nextFixedLng)
      ? {
          name: slot.nextFixedStopTitle,
          lat: slot.nextFixedLat,
          lng: slot.nextFixedLng,
        }
      : undefined;

    const scored = scoreAndRankRestaurants({
      candidates: res.candidates,
      clusterResult,
      prevAnchor,
      nextAnchor,
      windowStart: slot.startTime,
      windowEnd: slot.endTime,
      mealType: inferredMealType,
      preferredTransportMode: tripConfig.preferences.defaultTransportMode || 'walking',
      foodPreferences: foodPrefs,
      alreadyScheduledNames,
      savedRestaurantIds: savedIdsSet,
      visitDateISO: dateISO,
      timeZone,
    });

    setRecommendations(scored);
    setIsLoading(false);
  };

  useEffect(() => {
    if (isExpanded && recommendations.length === 0 && !isLoading && !errorMsg) {
      runSearch(radiusKm);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isExpanded]);

  const handleManualAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualName.trim()) return;
    const anchorLat = isValidCoordinate(slot.previousLat, slot.previousLng)
      ? slot.previousLat
      : tripConfig?.hotel.lat || 0;
    const anchorLng = isValidCoordinate(slot.previousLat, slot.previousLng)
      ? slot.previousLng
      : tripConfig?.hotel.lng || 0;

    const candidate: RestaurantCandidate = {
      id: `manual-food-${Date.now()}`,
      name: manualName.trim(),
      category: inferredMealType === 'cafe' ? 'cafe' : 'restaurant',
      address: manualAddress.trim() || `${manualName.trim()}, ${tripConfig?.destination || ''}`,
      lat: anchorLat,
      lng: anchorLng,
      cuisines: manualCuisine.trim() ? [manualCuisine.trim()] : [],
      cuisineLabel: manualCuisine.trim() || 'User-entered spot',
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
    const place = candidateToPlace(candidate, slot.day, manualDuration, inferredMealType, slot);
    if (!manualAddress.trim() && !isValidCoordinate(slot.previousLat, slot.previousLng)) {
      place.verification = 'unverified';
    }
    onAddRestaurantToSlot(place, slot);
    setManualName('');
    setManualAddress('');
    setManualCuisine('');
    setShowManualForm(false);
  };

  const visibleList = showAll ? recommendations : recommendations.slice(0, 4);

  return (
    <div
      className="mt-2 pt-2 border-t border-emerald-200/80 space-y-2"
      onClick={(e) => e.stopPropagation()}
    >
      {/* Gentle meal prompt / expand bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[11px] text-emerald-950 min-w-0">
          {inferredMealType === 'cafe' ? (
            <Coffee className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
          ) : (
            <Utensils className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
          )}
          <span className="font-semibold truncate">
            {mealOpportunity
              ? mealOpportunity.promptText
              : `Check real cafés & dining near ${slot.previousStopName}`}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setIsExpanded((prev) => !prev)}
            className="px-2.5 py-1 bg-white hover:bg-emerald-50 border border-emerald-300 text-emerald-900 rounded-md text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-colors"
          >
            <span>{isExpanded ? 'Hide Nearby Dining' : 'Show Nearby Restaurants & Cafés'}</span>
            {isExpanded ? (
              <ChevronUp className="w-3 h-3" />
            ) : (
              <ChevronDown className="w-3 h-3" />
            )}
          </button>

          {onOpenFullDiningModal && (
            <button
              type="button"
              onClick={() => onOpenFullDiningModal(slot, inferredMealType)}
              className="px-2 py-1 bg-white hover:bg-neutral-50 border border-neutral-300 text-neutral-700 rounded-md text-[11px] font-semibold cursor-pointer"
              title="Open full restaurant discovery, saved spots, or paste a restaurant"
            >
              Search / Saved
            </button>
          )}
        </div>
      </div>

      {/* Expandable Recommendations Drawer */}
      {isExpanded && (
        <div className="p-3 bg-white border border-neutral-200 rounded-xl space-y-2.5 text-xs">
          {/* Header & Radius Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-neutral-100">
            <div>
              <h5 className="font-bold text-neutral-900">
                Recommended Nearby Restaurants &amp; Cafés
              </h5>
              <p className="text-[11px] text-neutral-500 font-mono tabular-nums">
                Radius {(usedRadiusMeters / 1000).toFixed(2)} km
                {expandedRadiusNote ? ' (auto-expanded for options)' : ''}
                {clusterStats
                  ? ` · DBSCAN: ${clusterStats.clusterCount} clusters, ${clusterStats.noiseCount} standalone kept`
                  : ''}
              </p>
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              {[0.65, 1.0, 1.5].map((rKm) => (
                <button
                  key={rKm}
                  type="button"
                  onClick={() => {
                    setRadiusKm(rKm);
                    runSearch(rKm);
                  }}
                  className={`px-2 py-0.5 rounded border text-[10px] font-mono font-semibold cursor-pointer tabular-nums ${
                    radiusKm === rKm
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-neutral-50 text-neutral-700 border-neutral-300 hover:bg-neutral-100'
                  }`}
                >
                  {rKm}km
                </button>
              ))}

              <button
                type="button"
                onClick={() => runSearch(radiusKm)}
                className="p-1 text-neutral-500 hover:text-neutral-900 border border-neutral-200 rounded bg-neutral-50 cursor-pointer"
                title="Refresh nearby restaurants"
              >
                <RefreshCw className={`w-3 h-3 ${isLoading ? 'animate-spin' : ''}`} />
              </button>

              {onOpenFoodPreferences && (
                <button
                  type="button"
                  onClick={onOpenFoodPreferences}
                  className="px-2 py-0.5 bg-neutral-50 hover:bg-neutral-100 border border-neutral-300 rounded text-[11px] font-semibold text-neutral-700 flex items-center gap-1 cursor-pointer"
                >
                  <SlidersHorizontal className="w-3 h-3" />
                  <span>Food Preferences</span>
                </button>
              )}
            </div>
          </div>

          {/* Loading State */}
          {isLoading && (
            <div className="py-5 flex items-center justify-center gap-2 text-neutral-600 text-[11px]">
              <Loader2 className="w-4 h-4 animate-spin text-slate-700" />
              <span>Querying OpenStreetMap places &amp; running DBSCAN spatial clustering...</span>
            </div>
          )}

          {/* Error & Manual Entry Fallback */}
          {!isLoading && errorMsg && (
            <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-lg space-y-2 text-[11px] text-rose-950">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-semibold">{errorMsg}</p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => runSearch(radiusKm)}
                      className="px-2.5 py-1 bg-white border border-rose-300 rounded font-semibold text-rose-900 cursor-pointer"
                    >
                      Retry Search
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowManualForm((prev) => !prev)}
                      className="px-2.5 py-1 bg-slate-900 text-white rounded font-semibold cursor-pointer"
                    >
                      {showManualForm ? 'Hide Manual Entry' : 'Enter Restaurant Manually'}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Empty state if API succeeded with 0 matching candidates */}
          {!isLoading && !errorMsg && recommendations.length === 0 && (
            <div className="py-4 text-center space-y-2 text-[11px] text-neutral-600">
              <p>
                No eligible restaurants matched your strict dietary/hours criteria within {(usedRadiusMeters / 1000).toFixed(2)} km.
              </p>
              <div className="flex justify-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setRadiusKm(2.0);
                    runSearch(2.0);
                  }}
                  className="px-2.5 py-1 bg-neutral-100 border border-neutral-300 rounded font-semibold text-neutral-800 cursor-pointer"
                >
                  Expand Radius to 2.0 km
                </button>
                <button
                  type="button"
                  onClick={() => setShowManualForm(true)}
                  className="px-2.5 py-1 bg-slate-900 text-white rounded font-semibold cursor-pointer"
                >
                  Enter Manually
                </button>
              </div>
            </div>
          )}

          {/* Optional Manual Entry Form */}
          {showManualForm && (
            <form
              onSubmit={handleManualAdd}
              className="p-2.5 bg-neutral-50 border border-neutral-200 rounded-lg space-y-2 text-[11px]"
            >
              <p className="font-bold text-neutral-800">Enter Restaurant Manually (User-Entered)</p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  required
                  placeholder="Restaurant name"
                  value={manualName}
                  onChange={(e) => setManualName(e.target.value)}
                  className="px-2 py-1 border border-neutral-300 rounded bg-white"
                />
                <input
                  type="text"
                  placeholder="Street address (optional)"
                  value={manualAddress}
                  onChange={(e) => setManualAddress(e.target.value)}
                  className="px-2 py-1 border border-neutral-300 rounded bg-white"
                />
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    placeholder="Cuisine"
                    value={manualCuisine}
                    onChange={(e) => setManualCuisine(e.target.value)}
                    className="flex-1 px-2 py-1 border border-neutral-300 rounded bg-white"
                  />
                  <input
                    type="number"
                    min={15}
                    max={180}
                    step={5}
                    value={manualDuration}
                    onChange={(e) => setManualDuration(parseInt(e.target.value, 10) || 60)}
                    className="w-14 px-1.5 py-1 border border-neutral-300 rounded bg-white font-mono tabular-nums"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowManualForm(false)}
                  className="px-2.5 py-1 text-neutral-600 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-3 py-1 bg-slate-900 text-white rounded font-semibold cursor-pointer"
                >
                  Add to Itinerary
                </button>
              </div>
            </form>
          )}

          {/* Recommendation Cards */}
          {!isLoading && visibleList.length > 0 && (
            <div className="space-y-2">
              {visibleList.map((rec) => {
                const { candidate, dietaryResult } = rec;
                const chosenDur =
                  selectedDurations[candidate.id] || rec.suggestedDurationMin || 60;
                const existingSaved = savedRestaurants.find(
                  (s) => s.candidate.id === candidate.id || s.candidate.name === candidate.name
                );

                return (
                  <div
                    key={candidate.id}
                    className="p-3 bg-neutral-50/50 border border-neutral-200 rounded-xl flex flex-col gap-2"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-bold text-neutral-900 text-xs">
                            {candidate.name}
                          </span>
                          <span className="text-neutral-300">·</span>
                          <span className="text-[11px] text-neutral-600 font-medium">
                            {candidate.cuisineLabel}
                            {candidate.priceTier ? ` · ${candidate.priceTier}` : ''}
                            {candidate.rating ? ` · ★ ${candidate.rating.toFixed(1)}` : ''}
                          </span>
                          <span className="text-neutral-300">·</span>
                          <span className="font-mono text-[11px] font-semibold text-neutral-700 tabular-nums">
                            Score {rec.totalScore}
                          </span>
                        </div>

                        <p className="text-[11px] text-neutral-500 flex items-center gap-1">
                          <MapPin className="w-3 h-3 shrink-0 text-neutral-400" />
                          <span className="truncate">{candidate.address}</span>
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
                          <span className="flex items-center gap-1 text-neutral-600 font-sans">
                            <Clock className="w-3 h-3 text-neutral-400" />
                            <span>
                              {candidate.openHours
                                ? formatOperatingHoursLabel(
                                    candidate.openHours,
                                    candidate.openHours.is24Hours,
                                    dateISO
                                  )
                                : candidate.openingHoursRaw
                                ? `Hours: ${candidate.openingHoursRaw}`
                                : 'Opening hours unverified'}
                            </span>
                          </span>
                        </div>

                        {/* Dietary status + factual reason (unboxed clean text per SaaS guidelines) */}
                        <p
                          className={`text-[11px] leading-snug ${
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

                      {/* Right Column: Duration & Actions */}
                      <div className="flex sm:flex-col items-center sm:items-end gap-1.5 shrink-0">
                        <div className="flex items-center gap-1">
                          <select
                            value={chosenDur}
                            onChange={(e) =>
                              setSelectedDurations((prev) => ({
                                ...prev,
                                [candidate.id]: parseInt(e.target.value, 10),
                              }))
                            }
                            aria-label="Meal duration"
                            className="px-1.5 py-1 border border-neutral-300 rounded-md bg-white font-mono text-[11px] tabular-nums"
                          >
                            <option value={30}>30m café</option>
                            <option value={45}>45m quick</option>
                            <option value={60}>60m meal</option>
                            <option value={75}>75m meal</option>
                            <option value={90}>90m slow</option>
                          </select>

                          <button
                            type="button"
                            onClick={() => {
                              const place = candidateToPlace(
                                candidate,
                                slot.day,
                                chosenDur,
                                inferredMealType,
                                slot
                              );
                              onAddRestaurantToSlot(place, slot);
                            }}
                            className="px-2.5 py-1 bg-slate-900 hover:bg-slate-800 text-white rounded-md font-semibold text-[11px] flex items-center gap-1 cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                            <span>Add to Itinerary</span>
                          </button>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setDetailTarget(rec)}
                            className="px-2 py-1 bg-white hover:bg-neutral-100 border border-neutral-300 rounded-md text-[11px] font-semibold text-neutral-700 flex items-center gap-1 cursor-pointer"
                          >
                            <Eye className="w-3 h-3" />
                            <span>View Details</span>
                          </button>

                          {onSaveRestaurantForLater && (
                            <button
                              type="button"
                              onClick={() => onSaveRestaurantForLater(candidate, false)}
                              className={`px-2 py-1 border rounded-md text-[11px] font-semibold flex items-center gap-1 cursor-pointer ${
                                existingSaved
                                  ? 'bg-sky-50 border-sky-300 text-sky-900'
                                  : 'bg-white hover:bg-neutral-100 border-neutral-300 text-neutral-700'
                              }`}
                            >
                              <Bookmark className="w-3 h-3" />
                              <span>{existingSaved ? 'Saved' : 'Save'}</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}

              {recommendations.length > 4 && (
                <div className="flex items-center justify-between pt-1">
                  <button
                    type="button"
                    onClick={() => setShowAll((prev) => !prev)}
                    className="text-[11px] font-semibold text-slate-800 hover:underline cursor-pointer"
                  >
                    {showAll
                      ? 'Show fewer options'
                      : `Show all ${recommendations.length} eligible recommendations`}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowManualForm((prev) => !prev)}
                    className="text-[11px] text-neutral-600 hover:text-neutral-900 cursor-pointer"
                  >
                    + Enter restaurant manually
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Details Modal */}
      {detailTarget && (
        <RestaurantDetailModal
          recommendation={detailTarget}
          defaultDurationMin={
            selectedDurations[detailTarget.candidate.id] ||
            detailTarget.suggestedDurationMin
          }
          isSaved={Boolean(
            savedRestaurants.find(
              (s) =>
                s.candidate.id === detailTarget.candidate.id ||
                s.candidate.name === detailTarget.candidate.name
            )
          )}
          isMustVisit={Boolean(
            savedRestaurants.find(
              (s) =>
                (s.candidate.id === detailTarget.candidate.id ||
                  s.candidate.name === detailTarget.candidate.name) &&
                s.isMustVisit
            )
          )}
          onAddToItinerary={(cand, dur) => {
            const place = candidateToPlace(cand, slot.day, dur, inferredMealType, slot);
            onAddRestaurantToSlot(place, slot);
          }}
          onSaveForLater={onSaveRestaurantForLater}
          onClose={() => setDetailTarget(null)}
        />
      )}
    </div>
  );
};
