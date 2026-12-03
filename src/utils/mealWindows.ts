import {
  DaySchedule,
  MealOpportunity,
  MealWindowConfig,
  TripConfig,
} from '../types/itinerary';
import { isValidCoordinate, timeToMinutes } from './geo';

export const DEFAULT_MEAL_WINDOWS: MealWindowConfig = {
  breakfast: { start: '07:00', end: '10:30' },
  lunch: { start: '12:00', end: '15:00' },
  dinner: { start: '18:00', end: '21:30' },
};

const MEAL_KEYWORDS = [
  'lunch',
  'dinner',
  'breakfast',
  'brunch',
  'restaurant',
  'bistro',
  'trattoria',
  'osteria',
  'ramen',
  'sushi',
  'tapas',
  'cafe',
  'café',
  'bakery',
  'coffee',
];

function overlapMinutes(aStart: number, aEnd: number, bStart: number, bEnd: number): number {
  return Math.max(0, Math.min(aEnd, bEnd) - Math.max(aStart, bStart));
}

function isMealLikeStop(title: string, category?: string, kind?: string, bpType?: string, isAddedFoodStop?: boolean): boolean {
  if (isAddedFoodStop) return true;
  if (category === 'restaurant' || category === 'cafe' || category === 'bakery') return true;
  if (kind === 'blocked_period' && bpType === 'dinner') return true;
  const low = (title || '').toLowerCase();
  return MEAL_KEYWORDS.some((kw) => low.includes(kw));
}

/**
 * Analyzes an already-built DaySchedule to detect Available Time windows where a meal
 * or café stop can fit cleanly without disturbing fixed commitments or duplicating already-scheduled meals.
 */
export function detectMealOpportunities(
  schedule: DaySchedule,
  tripConfig: TripConfig
): MealOpportunity[] {
  const mealWindows: MealWindowConfig =
    tripConfig.preferences?.foodPreferences?.mealWindows || DEFAULT_MEAL_WINDOWS;

  // Gather already-scheduled meal stops covering time windows on this day
  const scheduledMealIntervals = schedule.stops
    .filter((s) =>
      isMealLikeStop(
        s.title,
        s.category,
        s.kind,
        s.blockedPeriod?.type,
        s.place?.isAddedFoodStop
      )
    )
    .map((s) => ({
      start: timeToMinutes(s.arrivalTime),
      end: timeToMinutes(s.departureTime),
      category: s.category,
    }));

  const windows: Array<{
    type: 'breakfast' | 'lunch' | 'dinner';
    label: string;
    startMin: number;
    endMin: number;
    minGapNeeded: number;
  }> = [
    {
      type: 'breakfast',
      label: 'Breakfast',
      startMin: timeToMinutes(mealWindows.breakfast.start),
      endMin: timeToMinutes(mealWindows.breakfast.end),
      minGapNeeded: 40,
    },
    {
      type: 'lunch',
      label: 'Lunch',
      startMin: timeToMinutes(mealWindows.lunch.start),
      endMin: timeToMinutes(mealWindows.lunch.end),
      minGapNeeded: 45,
    },
    {
      type: 'dinner',
      label: 'Dinner',
      startMin: timeToMinutes(mealWindows.dinner.start),
      endMin: timeToMinutes(mealWindows.dinner.end),
      minGapNeeded: 50,
    },
  ];

  const opportunities: MealOpportunity[] = [];

  for (const stop of schedule.stops) {
    if (stop.kind !== 'available_time' || !stop.availableSlot) continue;
    const slot = stop.availableSlot;
    if (slot.preference === 'left_empty' || slot.preference === 'rest_at_hotel') continue;
    if (slot.durationMinutes < 35) continue;

    // Require valid coordinates on anchor or hotel to anchor spatial search honestly
    const hasAnchorCoords = isValidCoordinate(slot.previousLat, slot.previousLng);
    const anchorLat = hasAnchorCoords ? slot.previousLat : tripConfig.hotel.lat;
    const anchorLng = hasAnchorCoords ? slot.previousLng : tripConfig.hotel.lng;
    if (!isValidCoordinate(anchorLat, anchorLng)) continue;

    const slotStartMin = timeToMinutes(slot.startTime);
    const slotEndMin = timeToMinutes(slot.endTime);

    // Pick best matching main meal window overlapping this Available Time block
    let bestMeal: { type: 'breakfast' | 'lunch' | 'dinner' | 'cafe'; label: string } | null = null;
    let bestOverlap = 0;

    for (const mw of windows) {
      const ov = overlapMinutes(slotStartMin, slotEndMin, mw.startMin, mw.endMin);
      if (ov >= mw.minGapNeeded && ov > bestOverlap) {
        // Check if a meal is ALREADY scheduled covering this meal window!
        const alreadyCovered = scheduledMealIntervals.some(
          (m) => overlapMinutes(m.start, m.end, mw.startMin, mw.endMin) >= 25
        );
        if (!alreadyCovered) {
          bestOverlap = ov;
          bestMeal = { type: mw.type, label: mw.label };
        }
      }
    }

    // If no main meal window overlaps (or main meal is already scheduled), offer a Café / Coffee pause
    // if window is >= 45m and no café was recently scheduled overlapping this slot
    if (!bestMeal && slot.durationMinutes >= 45) {
      const cafeAlreadyInSlot = scheduledMealIntervals.some(
        (m) => overlapMinutes(m.start, m.end, slotStartMin, slotEndMin) >= 20
      );
      if (!cafeAlreadyInSlot) {
        bestMeal = { type: 'cafe', label: 'Café / Refreshment' };
      }
    }

    if (!bestMeal) continue;

    const cleanAnchor = slot.previousStopName
      .replace(/^(Hotel Check-In — |Check-In at |Luggage Drop-Off \(|Return: )/, '')
      .replace(/\)$/, '');

    const promptText =
      bestMeal.type === 'cafe'
        ? `You have ${slot.durationMinutes} mins free near ${cleanAnchor}. Would you like to browse nearby cafés or bakeries?`
        : `You have time for ${bestMeal.label.toLowerCase()} near ${cleanAnchor}. Would you like to see nearby restaurants?`;

    opportunities.push({
      slotKey: slot.slotKey,
      dayNumber: schedule.dayNumber,
      mealType: bestMeal.type,
      mealLabel: bestMeal.label,
      windowStart: slot.startTime,
      windowEnd: slot.endTime,
      availableDurationMin: slot.durationMinutes,
      anchorName: cleanAnchor,
      anchorLat,
      anchorLng,
      nextTitle: slot.nextFixedStopTitle,
      nextLat: slot.nextFixedLat,
      nextLng: slot.nextFixedLng,
      promptText,
      isBeforeCheckIn: slot.isBeforeCheckIn,
      isBeforeDeparture: slot.isBeforeDeparture,
    });
  }

  return opportunities;
}
