import {
  DietaryEligibilityResult,
  FoodPreferences,
  OsmTagStatus,
  RestaurantCandidate,
} from '../types/itinerary';

export const DIETARY_OPTIONS = [
  'Vegetarian',
  'Vegan',
  'Eggetarian',
  'Pescatarian',
  'Non-vegetarian',
  'Halal',
  'Kosher',
  'Jain',
  'Gluten-free',
  'Dairy-free',
];

export const ALLERGY_OPTIONS = [
  'Nuts',
  'Peanuts',
  'Dairy',
  'Eggs',
  'Soy',
  'Shellfish',
  'Wheat / Gluten',
  'Sesame',
];

export const CUISINE_OPTIONS = [
  'Indian',
  'Italian',
  'Spanish',
  'Mediterranean',
  'Mexican',
  'Japanese',
  'Chinese',
  'Thai',
  'Middle Eastern',
  'American',
  'Other',
];

const MEAT_HEAVY_CUISINE_KEYWORDS = [
  'steak',
  'steakhouse',
  'churrasco',
  'barbecue',
  'bbq',
  'burger',
  'kebab',
  'meat',
  'butcher',
  'ribs',
  'fried chicken',
];

const PORK_PUB_KEYWORDS = ['pork', 'jamon', 'jamón', 'bacon', 'ham', 'charcuterie', 'brewery'];
const SEAFOOD_KEYWORDS = ['seafood', 'marisco', 'sushi', 'fish', 'oyster', 'poké', 'poke'];

/**
 * Helper to normalize legacy string dietaryPreferences array into structured FoodPreferences.
 */
export function resolveEffectiveFoodPreferences(
  legacyDietaryPrefs: string[] = [],
  structured?: FoodPreferences
): FoodPreferences {
  if (structured) return structured;

  const strict: string[] = [];
  const general: string[] = [];
  for (const item of legacyDietaryPrefs) {
    const low = item.toLowerCase();
    if (low.includes('vegan')) strict.push('Vegan');
    else if (low.includes('halal')) strict.push('Halal');
    else if (low.includes('kosher')) strict.push('Kosher');
    else if (low.includes('jain')) strict.push('Jain');
    else if (low.includes('gluten')) general.push('Gluten-free');
    else if (low.includes('vegetarian')) general.push('Vegetarian');
    else if (item.trim()) general.push(item.trim());
  }

  return {
    strictDietaryRestrictions: Array.from(new Set(strict)),
    generalDietaryPreferences: Array.from(new Set(general)),
    allergies: [],
    preferredCuisines: [],
    excludedCuisines: [],
    budgetTiers: [],
    diningStyles: [],
  };
}

function checkDietarySignal(
  tagStatus: OsmTagStatus,
  restrictionLabel: string,
  matchedTags: string[]
): 'confirmed' | 'limited' | 'incompatible' | 'unknown' {
  if (tagStatus === 'only' || tagStatus === 'yes') {
    matchedTags.push(`${restrictionLabel} (${tagStatus === 'only' ? '100% dedicated' : 'verified option'})`);
    return 'confirmed';
  }
  if (tagStatus === 'limited') {
    matchedTags.push(`${restrictionLabel} (limited options noted)`);
    return 'limited';
  }
  if (tagStatus === 'no') {
    return 'incompatible';
  }
  return 'unknown';
}

/**
 * Evaluates dietary and allergy compatibility without making unsafe assumptions.
 * - Never equates Vegetarian with Vegan or egg-free.
 * - Never labels an unverified venue safe for food allergies.
 * - Treats excluded cuisines and explicit OSM incompatibilities ("no") as ineligible.
 */
export function evaluateDietaryAndAllergyCompatibility(
  candidate: RestaurantCandidate,
  foodPrefs: FoodPreferences
): DietaryEligibilityResult {
  const strictList = foodPrefs.strictDietaryRestrictions || [];
  const generalList = foodPrefs.generalDietaryPreferences || [];
  const allergies = foodPrefs.allergies || [];
  const excludedCuisines = (foodPrefs.excludedCuisines || []).map((c) => c.toLowerCase().trim());

  const warnings: string[] = [];
  const matchedTags: string[] = [];
  const signals = candidate.dietarySignals;
  const cuisineBlob = `${candidate.name} ${candidate.cuisineLabel} ${candidate.cuisines.join(' ')}`.toLowerCase();

  // 1. Check excluded cuisines
  for (const ex of excludedCuisines) {
    if (!ex) continue;
    if (cuisineBlob.includes(ex)) {
      return {
        eligible: false,
        suitabilityStatus: 'incompatible',
        statusLabel: `Excluded cuisine (${ex})`,
        warnings: [`Matches your excluded cuisine preference (${ex}).`],
        matchedTags: [],
        compatibilityScore: 0,
        allergenCrossContactRisk: allergies.length > 0,
      };
    }
  }

  // 2. Evaluate Strict Dietary Restrictions
  let confirmedStrictCount = 0;
  let limitedStrictCount = 0;
  let unknownStrictCount = 0;

  for (const rawReq of strictList) {
    const req = rawReq.toLowerCase().trim();
    if (!req || req === 'non-vegetarian') {
      confirmedStrictCount++;
      continue;
    }

    if (req === 'vegan') {
      // NEVER treat diet:vegetarian=yes as vegan!
      const res = checkDietarySignal(signals.vegan, 'Vegan', matchedTags);
      if (res === 'incompatible') {
        return {
          eligible: false,
          suitabilityStatus: 'incompatible',
          statusLabel: 'Not Vegan (source explicitly marked no vegan options)',
          warnings: ['Source data indicates no vegan options available.'],
          matchedTags,
          compatibilityScore: 0,
          allergenCrossContactRisk: allergies.length > 0,
        };
      }
      if (MEAT_HEAVY_CUISINE_KEYWORDS.some((kw) => cuisineBlob.includes(kw)) && res === 'unknown') {
        return {
          eligible: false,
          suitabilityStatus: 'incompatible',
          statusLabel: 'Likely incompatible for strict Vegan (meat-focused venue)',
          warnings: ['Venue category appears meat-focused with no vegan options confirmed.'],
          matchedTags,
          compatibilityScore: 0,
          allergenCrossContactRisk: allergies.length > 0,
        };
      }
      if (res === 'confirmed') confirmedStrictCount++;
      else if (res === 'limited') limitedStrictCount++;
      else unknownStrictCount++;
    } else if (req === 'vegetarian') {
      // Vegan venues also satisfy vegetarian dietary rules (eggless/meatless), but note distinction cleanly
      const vegRes = checkDietarySignal(signals.vegetarian, 'Vegetarian', matchedTags);
      if (vegRes === 'incompatible') {
        return {
          eligible: false,
          suitabilityStatus: 'incompatible',
          statusLabel: 'Not Vegetarian (source marked no vegetarian options)',
          warnings: ['Source data indicates no vegetarian options available.'],
          matchedTags,
          compatibilityScore: 0,
          allergenCrossContactRisk: allergies.length > 0,
        };
      }
      if (MEAT_HEAVY_CUISINE_KEYWORDS.some((kw) => cuisineBlob.includes(kw)) && vegRes === 'unknown') {
        return {
          eligible: false,
          suitabilityStatus: 'incompatible',
          statusLabel: 'Unlikely suitable for strict Vegetarian (meat-focused venue)',
          warnings: ['Meat-focused venue without verified vegetarian tags.'],
          matchedTags,
          compatibilityScore: 0,
          allergenCrossContactRisk: allergies.length > 0,
        };
      }
      if (vegRes === 'confirmed') confirmedStrictCount++;
      else if (vegRes === 'limited') limitedStrictCount++;
      else if (signals.vegan === 'only' || signals.vegan === 'yes') {
        matchedTags.push('Plant-based / Vegan (vegetarian-compatible)');
        confirmedStrictCount++;
      } else {
        unknownStrictCount++;
      }
    } else if (req === 'eggetarian') {
      // Never assume vegetarian contains eggs or vice versa
      if (signals.eggetarian === 'yes' || signals.eggetarian === 'only') {
        matchedTags.push('Eggetarian options noted');
        confirmedStrictCount++;
      } else if (signals.vegetarian === 'no') {
        return {
          eligible: false,
          suitabilityStatus: 'incompatible',
          statusLabel: 'Not Vegetarian/Eggetarian',
          warnings: ['Source data indicates no vegetarian/eggetarian dishes.'],
          matchedTags,
          compatibilityScore: 0,
          allergenCrossContactRisk: allergies.length > 0,
        };
      } else {
        unknownStrictCount++;
        warnings.push('Egg-containing vegetarian dishes are not explicitly tagged in source data.');
      }
    } else if (req === 'pescatarian') {
      if (signals.pescatarian === 'yes' || signals.pescatarian === 'only') {
        matchedTags.push('Pescatarian verified');
        confirmedStrictCount++;
      } else if (SEAFOOD_KEYWORDS.some((kw) => cuisineBlob.includes(kw))) {
        matchedTags.push('Seafood / Vegetarian friendly likely');
        limitedStrictCount++;
        warnings.push('Verify shellfish/cross-preparation and vegetarian sides on menu.');
      } else if (signals.vegetarian === 'yes' || signals.vegetarian === 'only') {
        matchedTags.push('Vegetarian options verified (pescatarian compatible)');
        confirmedStrictCount++;
      } else {
        unknownStrictCount++;
      }
    } else if (req === 'halal') {
      const hRes = checkDietarySignal(signals.halal, 'Halal', matchedTags);
      if (hRes === 'incompatible') {
        return {
          eligible: false,
          suitabilityStatus: 'incompatible',
          statusLabel: 'Not Halal (marked no halal)',
          warnings: ['Source explicitly indicates non-Halal.'],
          matchedTags,
          compatibilityScore: 0,
          allergenCrossContactRisk: allergies.length > 0,
        };
      }
      if (PORK_PUB_KEYWORDS.some((kw) => cuisineBlob.includes(kw)) && hRes === 'unknown') {
        return {
          eligible: false,
          suitabilityStatus: 'incompatible',
          statusLabel: 'Likely incompatible for strict Halal (pork/alcohol-centric)',
          warnings: ['Venue appears pork/brewery focused without Halal verification.'],
          matchedTags,
          compatibilityScore: 0,
          allergenCrossContactRisk: allergies.length > 0,
        };
      }
      if (hRes === 'confirmed') confirmedStrictCount++;
      else if (hRes === 'limited') limitedStrictCount++;
      else unknownStrictCount++;
    } else if (req === 'kosher') {
      const kRes = checkDietarySignal(signals.kosher, 'Kosher', matchedTags);
      if (kRes === 'incompatible') {
        return {
          eligible: false,
          suitabilityStatus: 'incompatible',
          statusLabel: 'Not Kosher',
          warnings: ['Source explicitly indicates not Kosher.'],
          matchedTags,
          compatibilityScore: 0,
          allergenCrossContactRisk: allergies.length > 0,
        };
      }
      if (PORK_PUB_KEYWORDS.some((kw) => cuisineBlob.includes(kw)) && kRes === 'unknown') {
        return {
          eligible: false,
          suitabilityStatus: 'incompatible',
          statusLabel: 'Likely incompatible for strict Kosher',
          warnings: ['Venue serves non-Kosher specialties without Kosher certification.'],
          matchedTags,
          compatibilityScore: 0,
          allergenCrossContactRisk: allergies.length > 0,
        };
      }
      if (kRes === 'confirmed') confirmedStrictCount++;
      else if (kRes === 'limited') limitedStrictCount++;
      else unknownStrictCount++;
    } else if (req === 'jain') {
      const jRes = checkDietarySignal(signals.jain, 'Jain', matchedTags);
      if (jRes === 'incompatible' || MEAT_HEAVY_CUISINE_KEYWORDS.some((kw) => cuisineBlob.includes(kw))) {
        return {
          eligible: false,
          suitabilityStatus: 'incompatible',
          statusLabel: 'Incompatible with strict Jain diet',
          warnings: ['Jain dietary preparation (no root vegetables/meat/eggs) not supported here.'],
          matchedTags,
          compatibilityScore: 0,
          allergenCrossContactRisk: allergies.length > 0,
        };
      }
      if (jRes === 'confirmed') confirmedStrictCount++;
      else {
        unknownStrictCount++;
        warnings.push('Jain suitability (no onion, garlic, or root vegetables) is not confirmed.');
      }
    } else if (req === 'gluten-free' || req === 'gluten_free') {
      const gfRes = checkDietarySignal(signals.glutenFree, 'Gluten-Free', matchedTags);
      if (gfRes === 'incompatible') {
        return {
          eligible: false,
          suitabilityStatus: 'incompatible',
          statusLabel: 'No Gluten-Free options indicated',
          warnings: ['Source indicates no gluten-free options.'],
          matchedTags,
          compatibilityScore: 0,
          allergenCrossContactRisk: true,
        };
      }
      if (gfRes === 'confirmed') confirmedStrictCount++;
      else if (gfRes === 'limited') limitedStrictCount++;
      else unknownStrictCount++;
    } else if (req === 'dairy-free' || req === 'dairy_free') {
      const dfRes = checkDietarySignal(signals.dairyFree, 'Dairy-Free', matchedTags);
      if (dfRes === 'incompatible') {
        return {
          eligible: false,
          suitabilityStatus: 'incompatible',
          statusLabel: 'No Dairy-Free options indicated',
          warnings: ['Source indicates no dairy-free options.'],
          matchedTags,
          compatibilityScore: 0,
          allergenCrossContactRisk: true,
        };
      }
      if (dfRes === 'confirmed') confirmedStrictCount++;
      else if (signals.vegan === 'only' || signals.vegan === 'yes') {
        matchedTags.push('Vegan tagged (typically dairy-free, verify cross-contact)');
        limitedStrictCount++;
      } else {
        unknownStrictCount++;
      }
    } else {
      unknownStrictCount++;
    }
  }

  // 3. Evaluate General Preferences (non-blocking soft matching)
  let generalConfirmed = 0;
  for (const rawGen of generalList) {
    const g = rawGen.toLowerCase().trim();
    if (g === 'vegetarian' && (signals.vegetarian === 'yes' || signals.vegetarian === 'only')) {
      matchedTags.push('Vegetarian options');
      generalConfirmed++;
    } else if (g === 'vegan' && (signals.vegan === 'yes' || signals.vegan === 'only')) {
      matchedTags.push('Vegan options');
      generalConfirmed++;
    } else if (g === 'halal' && (signals.halal === 'yes' || signals.halal === 'only')) {
      matchedTags.push('Halal options');
      generalConfirmed++;
    } else if (g === 'gluten-free' && (signals.glutenFree === 'yes' || signals.glutenFree === 'only')) {
      matchedTags.push('Gluten-free options');
      generalConfirmed++;
    } else if (g === 'dairy-free' && (signals.dairyFree === 'yes' || signals.dairyFree === 'only')) {
      matchedTags.push('Dairy-free options');
      generalConfirmed++;
    }
  }

  // 4. Evaluate Food Allergies (NEVER label safe without verified allergen-free data!)
  let allergenCrossContactRisk = false;
  if (allergies.length > 0) {
    allergenCrossContactRisk = true;
    const allergyLowerList = allergies.map((a) => a.toLowerCase());
    if (allergyLowerList.includes('peanuts') && cuisineBlob.includes('thai')) {
      warnings.push(
        'Caution: Cuisine frequently uses peanuts/peanut oil; verify kitchen prep directly before ordering.'
      );
    }
    if (allergyLowerList.includes('shellfish') && SEAFOOD_KEYWORDS.some((kw) => cuisineBlob.includes(kw))) {
      warnings.push(
        'High shellfish cross-contact risk: Seafood-focused kitchen.'
      );
    }
    if (
      (allergyLowerList.includes('wheat / gluten') || allergyLowerList.includes('wheat')) &&
      (candidate.category === 'bakery' || cuisineBlob.includes('pizza') || cuisineBlob.includes('pasta'))
    ) {
      if (signals.glutenFree !== 'only') {
        warnings.push(
          'High airborne wheat/gluten cross-contact risk in flour-based kitchen.'
        );
      }
    }
    warnings.push(
      `Allergy precaution (${allergies.join(', ')}): Verified allergen-free kitchen certification is unavailable from map data — confirm cross-contact controls with staff.`
    );
  }

  // 5. Compute suitabilityStatus & compatibilityScore
  const totalPrefs = strictList.length + generalList.length + allergies.length;
  if (totalPrefs === 0) {
    return {
      eligible: true,
      suitabilityStatus: matchedTags.length > 0 ? 'verified_match' : 'unverified',
      statusLabel:
        matchedTags.length > 0
          ? matchedTags.join(' · ')
          : 'Dietary info not tagged (no restrictions set)',
      warnings,
      matchedTags,
      compatibilityScore: 0.85,
      allergenCrossContactRisk: false,
    };
  }

  const hasAnyConfirmed = confirmedStrictCount > 0 || generalConfirmed > 0;
  const hasStrict = strictList.length > 0;

  let suitabilityStatus: DietaryEligibilityResult['suitabilityStatus'] = 'unverified';
  let statusLabel = 'Dietary suitability not confirmed';
  let compatibilityScore = 0.45;

  if (hasStrict && confirmedStrictCount === strictList.length && allergies.length === 0) {
    suitabilityStatus = 'verified_match';
    statusLabel = `Confirmed match: ${matchedTags.join(' · ')}`;
    compatibilityScore = 1.0;
  } else if (hasAnyConfirmed || limitedStrictCount > 0) {
    suitabilityStatus = 'partial_or_unconfirmed';
    statusLabel =
      allergies.length > 0
        ? `${matchedTags.length > 0 ? matchedTags.join(' · ') + ' — ' : ''}Allergy safety unverified (cross-contact risk possible)`
        : matchedTags.length > 0
        ? `${matchedTags.join(' · ')} (additional restrictions unverified)`
        : 'Dietary suitability not confirmed';
    compatibilityScore = allergies.length > 0 ? 0.55 : 0.72;
  } else {
    suitabilityStatus = 'unverified';
    statusLabel =
      allergies.length > 0
        ? 'Dietary suitability not confirmed — allergy cross-contact risk unverified'
        : 'Dietary suitability not confirmed';
    compatibilityScore = allergies.length > 0 ? 0.35 : 0.45;
  }

  return {
    eligible: true,
    suitabilityStatus,
    statusLabel,
    warnings,
    matchedTags,
    compatibilityScore,
    allergenCrossContactRisk,
  };
}
