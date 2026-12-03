import {
  BudgetTier,
  FoodPreferences,
  RecommendationWeights,
  RestaurantCandidate,
  ScoredRestaurantRecommendation,
  TransportMode,
} from '../types/itinerary';
import {
  computeLegAlternatives,
  formatDuration,
  haversineDistance,
  isValidCoordinate,
  timeToMinutes,
} from './geo';
import { GenericDBSCANResult } from './clustering';
import { evaluateDietaryAndAllergyCompatibility } from './dietaryFilter';
import { evaluateOperatingHours, formatOperatingHoursLabel } from './operatingHours';

export const DEFAULT_RECOMMENDATION_WEIGHTS: RecommendationWeights = {
  dietary: 0.30,
  travelConvenience: 0.25,
  cuisine: 0.15,
  openingHours: 0.15,
  budget: 0.10,
  rating: 0.05,
};

export interface AnchorCoordinate {
  name: string;
  lat: number;
  lng: number;
}

export interface ScoreRestaurantsInput {
  candidates: RestaurantCandidate[];
  clusterResult: GenericDBSCANResult<RestaurantCandidate>;
  prevAnchor: AnchorCoordinate;
  nextAnchor?: AnchorCoordinate;
  windowStart?: string; // "13:00"
  windowEnd?: string; // "15:00"
  mealType?: 'breakfast' | 'lunch' | 'dinner' | 'cafe';
  preferredTransportMode: TransportMode;
  foodPreferences: FoodPreferences;
  alreadyScheduledNames?: Set<string>;
  alreadyRecommendedNames?: Set<string>;
  savedRestaurantIds?: Set<string>;
  weights?: RecommendationWeights;
  customDurationMin?: number;
  visitDateISO?: string;
  timeZone?: string;
}

export function getSuggestedMealDuration(
  candidate: RestaurantCandidate,
  foodPrefs: FoodPreferences,
  mealType?: 'breakfast' | 'lunch' | 'dinner' | 'cafe',
  customDurationMin?: number
): number {
  if (customDurationMin && customDurationMin >= 15) return customDurationMin;
  if (candidate.category === 'cafe' || candidate.category === 'bakery' || mealType === 'cafe') {
    return 30;
  }
  if (foodPrefs.diningStyles?.includes('quick_meals')) {
    return 45;
  }
  return mealType === 'dinner' ? 75 : 60;
}

/**
 * Evaluates opening hours status for a proposed visit start & end time.
 * Uses full calendar date-time comparison, handles overnight sessions & previous-day carryover,
 * closed weekdays, and labels missing hours as "unverified".
 */
export function evaluateOpeningHoursForVisit(
  candidate: RestaurantCandidate,
  visitStartMin: number,
  visitEndMin: number,
  visitDateISO?: string,
  timeZone?: string
): {
  status: 'open_during_window' | 'closed_during_window' | 'partially_open' | 'unverified';
  score: number;
  eligible: boolean;
  label: string;
} {
  const effectiveDateISO = visitDateISO || new Date().toISOString().split('T')[0];

  const evalRes = evaluateOperatingHours({
    openHours: candidate.openHours,
    isOpen24Hours: candidate.openHours?.is24Hours,
    visitDateISO: effectiveDateISO,
    visitStartMin,
    visitEndMin,
    timeZone,
  });

  if (evalRes.status === 'unverified') {
    return {
      status: 'unverified',
      score: 0.6,
      eligible: true,
      label: candidate.openingHoursRaw
        ? `Hours (verify format): ${candidate.openingHoursRaw}`
        : 'Opening hours unverified',
    };
  }

  const formattedHours = formatOperatingHoursLabel(
    candidate.openHours,
    candidate.openHours?.is24Hours,
    effectiveDateISO
  );

  if (evalRes.isValid) {
    return {
      status: 'open_during_window',
      score: 1.0,
      eligible: true,
      label: candidate.openHours?.is24Hours
        ? 'Open 24 hours (verified)'
        : `Open ${formattedHours}`,
    };
  }

  if (evalRes.status === 'closes_before_visit_ends') {
    return {
      status: 'partially_open',
      score: 0.45,
      eligible: true,
      label: `Closes near end of meal (${formattedHours})`,
    };
  }

  return {
    status: 'closed_during_window',
    score: 0,
    eligible: false,
    label: `Closed during visit window (${formattedHours})`,
  };
}

function priceTierMatchesBudget(
  priceTier: '$' | '$$' | '$$$' | '$$$$' | undefined,
  budgetTiers: BudgetTier[]
): { score: number; hasData: boolean } {
  if (!priceTier) return { score: 0.65, hasData: false };
  if (!budgetTiers || budgetTiers.length === 0) return { score: 0.85, hasData: true };

  const tierMap: Record<string, BudgetTier[]> = {
    $: ['budget'],
    $$: ['moderate', 'budget'],
    $$$: ['upscale', 'moderate'],
    $$$$: ['fine_dining', 'upscale'],
  };
  const compatible = tierMap[priceTier] || [];
  if (budgetTiers.some((b) => compatible.includes(b) || b === 'custom')) {
    return { score: 1.0, hasData: true };
  }
  return { score: 0.2, hasData: true };
}

function computeCuisineAndStyleScore(
  candidate: RestaurantCandidate,
  foodPrefs: FoodPreferences,
  mealType?: 'breakfast' | 'lunch' | 'dinner' | 'cafe'
): { score: number; matchedCuisines: string[] } {
  const prefCuisines = (foodPrefs.preferredCuisines || []).map((c) => c.toLowerCase().trim());
  const styles = foodPrefs.diningStyles || [];
  const text = `${candidate.name} ${candidate.cuisineLabel} ${candidate.cuisines.join(' ')}`.toLowerCase();

  let cuisinePart = prefCuisines.length === 0 ? 0.75 : 0.45;
  const matchedCuisines: string[] = [];

  for (const c of prefCuisines) {
    if (!c) continue;
    if (text.includes(c)) {
      matchedCuisines.push(c);
    }
  }
  if (matchedCuisines.length > 0) {
    cuisinePart = 1.0;
  }

  let stylePart = 0.7;
  if (styles.length > 0) {
    let styleMatch = false;
    if (styles.includes('cafes') && candidate.category === 'cafe') styleMatch = true;
    if (styles.includes('bakeries') && candidate.category === 'bakery') styleMatch = true;
    if (styles.includes('sit_down') && candidate.category === 'restaurant') styleMatch = true;
    if (styles.includes('quick_meals') && (candidate.category === 'cafe' || candidate.category === 'bakery' || text.includes('tapas') || text.includes('ramen') || text.includes('fast'))) styleMatch = true;
    if (styles.includes('local_specialties') && text.match(/tapas|spanish|local|bistro|traditional|izakaya|ramen|trattoria/)) styleMatch = true;
    if (styles.includes('popular_highly_rated') && (candidate.rating ?? 0) >= 4.4) styleMatch = true;
    stylePart = styleMatch ? 1.0 : 0.55;
  } else if (mealType === 'cafe' && (candidate.category === 'cafe' || candidate.category === 'bakery')) {
    stylePart = 1.0;
  } else if (mealType === 'breakfast' && (candidate.category === 'cafe' || candidate.category === 'bakery' || text.includes('breakfast') || text.includes('brunch'))) {
    stylePart = 1.0;
  }

  return {
    score: Math.round(((cuisinePart * 0.65 + stylePart * 0.35) * 100)) / 100,
    matchedCuisines,
  };
}

/**
 * Scores and ranks real restaurant/café candidates using DBSCAN clusters + actual route convenience + dietary & preference weights.
 */
export function scoreAndRankRestaurants(
  input: ScoreRestaurantsInput
): ScoredRestaurantRecommendation[] {
  const {
    candidates,
    clusterResult,
    prevAnchor,
    nextAnchor,
    windowStart,
    windowEnd,
    mealType,
    preferredTransportMode,
    foodPreferences,
    alreadyScheduledNames = new Set(),
    alreadyRecommendedNames = new Set(),
    savedRestaurantIds = new Set(),
    weights: rawWeights,
    customDurationMin,
    visitDateISO,
    timeZone,
  } = input;

  const baseWeights = rawWeights || foodPreferences.scoringWeights || DEFAULT_RECOMMENDATION_WEIGHTS;

  const hasValidPrev = isValidCoordinate(prevAnchor.lat, prevAnchor.lng);
  const hasValidNext = Boolean(nextAnchor && isValidCoordinate(nextAnchor.lat, nextAnchor.lng));

  let directLegMin = 0;
  let directDistKm = 0;
  if (hasValidPrev && hasValidNext && nextAnchor) {
    const d = haversineDistance(prevAnchor.lat, prevAnchor.lng, nextAnchor.lat, nextAnchor.lng);
    if (d >= 0) {
      directDistKm = d;
      if (d >= 0.05) {
        const alts = computeLegAlternatives(d);
        directLegMin = alts[preferredTransportMode]?.durationMinutes ?? alts.walking.durationMinutes;
      }
    }
  }

  const windowStartMin = windowStart ? timeToMinutes(windowStart) : 12 * 60;
  const rawWindowEndMin = windowEnd ? timeToMinutes(windowEnd) : windowStartMin + 120;
  const windowEndMin =
    rawWindowEndMin < windowStartMin ? rawWindowEndMin + 1440 : rawWindowEndMin;
  const windowDurationMin = Math.max(0, windowEndMin - windowStartMin);

  const scored: ScoredRestaurantRecommendation[] = [];

  for (const candidate of candidates) {
    if (!isValidCoordinate(candidate.lat, candidate.lng)) continue;

    // 1. Strict dietary & allergy eligibility check (separate module)
    const dietaryResult = evaluateDietaryAndAllergyCompatibility(candidate, foodPreferences);
    if (!dietaryResult.eligible) continue;

    // 2. Travel convenience & detour calculation
    let hasValidRouting = false;
    let distanceFromAnchorKm = 0;
    let travelToRestaurantMin: number | null = null;
    let travelToNextMin: number | null = null;
    let detourAdditionalMinutes: number | null = null;
    let detourAdditionalKm: number | null = null;

    if (hasValidPrev) {
      const distToRest = haversineDistance(prevAnchor.lat, prevAnchor.lng, candidate.lat, candidate.lng);
      if (distToRest >= 0) {
        hasValidRouting = true;
        distanceFromAnchorKm = Math.round(distToRest * 100) / 100;
        if (distToRest < 0.05) {
          travelToRestaurantMin = 0;
        } else {
          const alts = computeLegAlternatives(distToRest);
          travelToRestaurantMin = alts[preferredTransportMode]?.durationMinutes ?? alts.walking.durationMinutes;
        }

        if (hasValidNext && nextAnchor) {
          const distToNext = haversineDistance(candidate.lat, candidate.lng, nextAnchor.lat, nextAnchor.lng);
          if (distToNext >= 0) {
            if (distToNext < 0.05) {
              travelToNextMin = 0;
            } else {
              const altsNext = computeLegAlternatives(distToNext);
              travelToNextMin = altsNext[preferredTransportMode]?.durationMinutes ?? altsNext.walking.durationMinutes;
            }
            detourAdditionalMinutes = Math.max(
              0,
              (travelToRestaurantMin || 0) + (travelToNextMin || 0) - directLegMin
            );
            detourAdditionalKm = Math.max(
              0,
              Math.round((distToRest + distToNext - directDistKm) * 100) / 100
            );
          }
        }
      }
    }

    const suggestedDurationMin = getSuggestedMealDuration(
      candidate,
      foodPreferences,
      mealType,
      customDurationMin
    );
    const estVisitStartMin = windowStartMin + (travelToRestaurantMin || 0);
    const estVisitEndMin = estVisitStartMin + suggestedDurationMin;

    // 3. Opening-hours eligibility check (full date-time & overnight aware)
    const hoursEval = evaluateOpeningHoursForVisit(
      candidate,
      estVisitStartMin,
      estVisitEndMin,
      visitDateISO,
      timeZone
    );
    if (!hoursEval.eligible) continue;

    const enrichedCandidate: RestaurantCandidate = {
      ...candidate,
      openingHoursStatus: hoursEval.status,
    };

    // Window fit check
    const totalWindowUsed =
      (travelToRestaurantMin || 0) + suggestedDurationMin + (travelToNextMin || 0);
    const fitsInWindow = windowStart && windowEnd ? totalWindowUsed <= windowDurationMin : true;
    const fitMessage = !hasValidRouting
      ? 'Route distance unverified (missing valid coordinates)'
      : fitsInWindow
      ? `Fits inside window (${formatDuration(suggestedDurationMin)} meal + ${formatDuration(
          (travelToRestaurantMin || 0) + (travelToNextMin || 0)
        )} travel)`
      : `Tight for current window (needs ${formatDuration(totalWindowUsed)}, window has ${formatDuration(
          windowDurationMin
        )})`;

    // 4. Score components (0..1)
    const effectiveDetourMin = detourAdditionalMinutes ?? travelToRestaurantMin ?? 15;
    const travelScore = hasValidRouting
      ? Math.max(0.05, Math.min(1.0, 1 - effectiveDetourMin / 35))
      : 0.4;

    const { score: cuisineScore, matchedCuisines } = computeCuisineAndStyleScore(
      candidate,
      foodPreferences,
      mealType
    );

    const budgetEval = priceTierMatchesBudget(candidate.priceTier, foodPreferences.budgetTiers);

    // Optional rating normalization: do NOT penalize restaurants solely because optional rating/price is missing!
    const hasRating = typeof candidate.rating === 'number' && candidate.rating > 0;
    const ratingScore = hasRating ? Math.max(0.2, Math.min(1, (candidate.rating! - 3) / 2)) : 0.75;

    // Dynamically normalize weights if optional rating or price data is absent
    let wDietary = baseWeights.dietary;
    let wTravel = baseWeights.travelConvenience;
    let wCuisine = baseWeights.cuisine;
    let wHours = baseWeights.openingHours;
    let wBudget = budgetEval.hasData ? baseWeights.budget : 0;
    let wRating = hasRating ? baseWeights.rating : 0;
    const activeWeightSum = wDietary + wTravel + wCuisine + wHours + wBudget + wRating || 1;
    wDietary /= activeWeightSum;
    wTravel /= activeWeightSum;
    wCuisine /= activeWeightSum;
    wHours /= activeWeightSum;
    wBudget /= activeWeightSum;
    wRating /= activeWeightSum;

    let rawScore =
      dietaryResult.compatibilityScore * wDietary +
      travelScore * wTravel +
      cuisineScore * wCuisine +
      hoursEval.score * wHours +
      budgetEval.score * wBudget +
      ratingScore * wRating;

    // Slight bonus if part of a walkable DBSCAN dining hub (more backup options nearby), while NEVER discarding noise (-1)
    const clusterId = clusterResult.clusterMap.get(candidate.id) ?? -1;
    const clusterSize = clusterId >= 0 ? clusterResult.clusterSizeMap.get(clusterId) || 1 : 1;
    if (clusterId >= 0 && clusterSize >= 3) {
      rawScore = Math.min(1.0, rawScore + 0.03);
    }

    // Avoid repeating the same restaurant across meal windows unless explicitly saved/favorited
    const normName = candidate.name.toLowerCase().trim();
    const isSavedFavorite = savedRestaurantIds.has(candidate.id) || savedRestaurantIds.has(normName);
    if (alreadyScheduledNames.has(normName)) {
      // Skip already-scheduled restaurants in the active itinerary
      continue;
    }
    if (alreadyRecommendedNames.has(normName) && !isSavedFavorite) {
      rawScore *= 0.65;
    }
    if (!fitsInWindow && windowStart && windowEnd) {
      rawScore *= 0.85;
    }

    const totalScore = Math.round(rawScore * 1000) / 10;

    // Build honest, factual human-readable reason
    const reasonParts: string[] = [];
    if (dietaryResult.matchedTags.length > 0) {
      reasonParts.push(`offers ${dietaryResult.matchedTags[0].toLowerCase()}`);
    }
    if (hasValidRouting && travelToRestaurantMin !== null) {
      if (detourAdditionalMinutes !== null && hasValidNext) {
        reasonParts.push(
          detourAdditionalMinutes <= 5
            ? `is right along your route from ${prevAnchor.name} (+${detourAdditionalMinutes}m detour)`
            : `is ${travelToRestaurantMin}m away from ${prevAnchor.name} (+${detourAdditionalMinutes}m detour)`
        );
      } else {
        reasonParts.push(`is ~${travelToRestaurantMin}m from ${prevAnchor.name} (${distanceFromAnchorKm.toFixed(2)} km)`);
      }
    }
    if (matchedCuisines.length > 0) {
      reasonParts.push(`matches your ${matchedCuisines.join('/')} cuisine preference`);
    }
    if (hoursEval.status === 'open_during_window') {
      reasonParts.push(`confirmed open during your meal window`);
    }
    if (reasonParts.length === 0) {
      reasonParts.push(`real local ${candidate.category} near ${prevAnchor.name}`);
    }

    const reasonSummary = `Recommended because it ${reasonParts.join(', and ')}.`;

    scored.push({
      candidate: enrichedCandidate,
      clusterId,
      clusterSize,
      anchorName: prevAnchor.name,
      distanceFromAnchorKm,
      hasValidRouting,
      travelToRestaurantMin,
      travelToNextMin,
      detourAdditionalMinutes,
      detourAdditionalKm,
      suggestedDurationMin,
      fitsInWindow,
      fitMessage,
      dietaryResult,
      totalScore,
      scoreBreakdown: {
        dietary: Math.round(dietaryResult.compatibilityScore * 100),
        travelConvenience: Math.round(travelScore * 100),
        cuisine: Math.round(cuisineScore * 100),
        openingHours: Math.round(hoursEval.score * 100),
        budget: Math.round(budgetEval.score * 100),
        rating: Math.round(ratingScore * 100),
      },
      reasonSummary,
      isSavedFavorite,
    });
  }

  // Sort primarily by totalScore descending, then break ties with variety across cuisine/category
  scored.sort((a, b) => b.totalScore - a.totalScore);

  // Enforce light diversity ordering in top results while strictly preserving dietary compatibility tiers
  const diversified: ScoredRestaurantRecommendation[] = [];
  const remaining = [...scored];
  const seenCuisines = new Set<string>();
  const seenCategories = new Map<string, number>();

  while (remaining.length > 0 && diversified.length < 30) {
    let pickedIdx = 0;
    if (diversified.length >= 1) {
      const topScore = remaining[0].totalScore;
      // Within 6 score points of top candidate, prefer an unrepresented cuisine or category
      for (let i = 0; i < Math.min(remaining.length, 6); i++) {
        const cand = remaining[i];
        if (topScore - cand.totalScore > 6) break;
        const primaryCuisine = (cand.candidate.cuisines[0] || cand.candidate.cuisineLabel || '').toLowerCase();
        const catCount = seenCategories.get(cand.candidate.category) || 0;
        if (
          cand.dietaryResult.suitabilityStatus === remaining[0].dietaryResult.suitabilityStatus &&
          (!seenCuisines.has(primaryCuisine) || catCount === 0)
        ) {
          pickedIdx = i;
          break;
        }
      }
    }
    const [chosen] = remaining.splice(pickedIdx, 1);
    const pCuisine = (chosen.candidate.cuisines[0] || chosen.candidate.cuisineLabel || '').toLowerCase();
    if (pCuisine) seenCuisines.add(pCuisine);
    seenCategories.set(chosen.candidate.category, (seenCategories.get(chosen.candidate.category) || 0) + 1);
    diversified.push(chosen);
  }

  return diversified;
}
