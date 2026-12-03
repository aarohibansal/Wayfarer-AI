import {
  AvailableTimeSlot,
  BlockedPeriod,
  CheckInMetadata,
  CheckoutMetadata,
  Conflict,
  ConstraintType,
  DayLogistics,
  DaySchedule,
  DepartureMode,
  HotelStay,
  LocationPoint,
  LuggageStorageState,
  Place,
  ScheduledLeg,
  ScheduledStop,
  TransportMode,
  TripConfig,
} from '../types/itinerary';
import { runDBSCAN, calculateOutlierDetour } from './clustering';
import {
  computeLegAlternatives,
  formatDuration,
  formatTime12,
  getISODateForDay,
  haversineDistance,
  inferTimezoneFromDestination,
  isAfterDark,
  isValidCoordinate,
  minutesToTime,
  pickRecommendedMode,
  timeToMinutes,
  toZonedDateTimeISO,
} from './geo';
import {
  addDaysToISODate,
  evaluateOperatingHours,
  findBestAlternativeOpenDay,
  formatClosingTimeLabel,
} from './operatingHours';

interface ResolvedDayHotelContext {
  morningHotel: LocationPoint | null;
  tonightHotel: LocationPoint;
  checkInHotel: LocationPoint | null;
  hasCheckInToday: boolean;
  earliestCheckInMin: number;
  earliestCheckInStr: string;
  latestCheckInMin?: number;
  latestCheckInStr?: string;
  plannedCheckInMin: number;
  plannedCheckInStr: string;
  hasExplicitPlannedCheckIn: boolean;
  checkInDurationMin: number;
  checkInIsUserLocked: boolean;
  isExactCheckInAppointment: boolean;
  earlyCheckInConfirmed: boolean;
  acceptsEarlyLuggageStorage: boolean;
  freshenUpDurationMin: number;
  exploreBeforeCheckIn: boolean;
  checkOutHotel: LocationPoint | null;
  checkOutTimeStr?: string;
  hasCheckOutToday: boolean;
  isFinalDay: boolean;
}

export type DayLogisticsRole = 'single_day' | 'arrival' | 'middle' | 'departure';

export interface ResolvedDayLogisticsRole {
  role: DayLogisticsRole;
  isFirstDay: boolean;
  isMiddleDay: boolean;
  isFinalDay: boolean;
  isSingleDayTrip: boolean;
  hasExplicitArrival: boolean;
  hasExplicitDeparture: boolean;
  hasHotelCheckIn: boolean;
  hasHotelCheckOut: boolean;
  hasHotelChange: boolean;
  showArrivalByDefault: boolean;
  showDepartureByDefault: boolean;
}

/**
 * Determines day-specific arrival/departure logistics role from trip structure,
 * hotel stay transitions, and any already-entered logistics.
 */
export function resolveDayLogisticsRole(
  dayNumber: number,
  tripConfig: Pick<
    TripConfig,
    'numDays' | 'hotelStays' | 'dayLogistics' | 'hasCheckInOnDay1' | 'checkOutTime'
  >
): ResolvedDayLogisticsRole {
  const numDays = Math.max(1, tripConfig.numDays || 1);
  const isSingleDayTrip = numDays === 1;
  const isFirstDay = dayNumber === 1;
  const isFinalDay = dayNumber === numDays;
  const isMiddleDay = dayNumber > 1 && dayNumber < numDays;

  const logistics = tripConfig.dayLogistics?.[dayNumber];
  const stays =
    tripConfig.hotelStays && tripConfig.hotelStays.length > 0 ? tripConfig.hotelStays : null;

  const hasHotelChange = Boolean(
    dayNumber > 1 && stays?.some((s) => s.checkInDay === dayNumber)
  );
  const hasHotelCheckIn = stays
    ? stays.some((s) => s.checkInDay === dayNumber)
    : isFirstDay && tripConfig.hasCheckInOnDay1 !== false;
  const hasHotelCheckOut = stays
    ? stays.some((s) => s.checkOutDay === dayNumber || (isFinalDay && s.checkOutDay >= numDays))
    : isFinalDay &&
      tripConfig.hasCheckInOnDay1 !== false &&
      (numDays > 1 || Boolean(tripConfig.checkOutTime));

  const hasExplicitArrival = Boolean(
    logistics?.arrivalMode && logistics.arrivalMode !== 'already_here'
  );
  const hasExplicitDeparture = Boolean(
    logistics?.departureMode &&
      logistics.departureMode !== 'none' &&
      logistics.departureMode !== 'already_here'
  );

  const role: DayLogisticsRole = isSingleDayTrip
    ? 'single_day'
    : isFirstDay
    ? 'arrival'
    : isFinalDay
    ? 'departure'
    : 'middle';

  return {
    role,
    isFirstDay,
    isMiddleDay,
    isFinalDay,
    isSingleDayTrip,
    hasExplicitArrival,
    hasExplicitDeparture,
    hasHotelCheckIn,
    hasHotelCheckOut,
    hasHotelChange,
    showArrivalByDefault: isFirstDay || isSingleDayTrip || hasExplicitArrival,
    showDepartureByDefault:
      isFinalDay || isSingleDayTrip || hasExplicitDeparture || (hasHotelCheckOut && !isFirstDay),
  };
}

/**
 * Resolves multi-hotel stays, check-in constraints, and checkout details for a specific day.
 */
function resolveHotelContextForDay(
  dayNumber: number,
  tripConfig: TripConfig
): ResolvedDayHotelContext {
  const stays = tripConfig.hotelStays && tripConfig.hotelStays.length > 0 ? tripConfig.hotelStays : null;
  const isFinalDay = dayNumber === tripConfig.numDays;

  if (stays) {
    const checkInStay = stays.find((s) => s.checkInDay === dayNumber) || null;
    const checkOutStay =
      stays.find((s) => s.checkOutDay === dayNumber) ||
      (isFinalDay ? stays[stays.length - 1] : null);
    const activeNightStay =
      stays.find((s) => s.checkInDay <= dayNumber && s.checkOutDay > dayNumber) ||
      checkInStay ||
      stays[stays.length - 1];
    const prevNightStay =
      dayNumber > 1
        ? stays.find((s) => s.checkInDay <= dayNumber - 1 && s.checkOutDay >= dayNumber) ||
          checkOutStay ||
          activeNightStay
        : null;

    const earliestStr = checkInStay?.earliestCheckInTime || tripConfig.earliestCheckInTime || tripConfig.checkInTime || '15:00';
    const latestStr = checkInStay?.latestCheckInTime?.trim() || tripConfig.latestCheckInTime?.trim() || undefined;
    const explicitPlannedStr = checkInStay?.plannedCheckInTime?.trim() || undefined;
    const plannedStr = explicitPlannedStr || earliestStr;
    const isLocked = Boolean(
      checkInStay?.checkInIsUserLocked ?? checkInStay?.isExactCheckInAppointment
    );
    const checkInDurationMin = Math.max(
      5,
      checkInStay?.checkInDurationMin ?? tripConfig.checkInDurationMin ?? 15
    );
    const hasCheckOutToday = Boolean(
      checkOutStay && (checkOutStay.checkOutDay === dayNumber || isFinalDay)
    );
    const checkOutTimeStr = hasCheckOutToday
      ? checkOutStay?.checkOutTime || tripConfig.checkOutDeadline || tripConfig.checkOutTime
      : undefined;

    return {
      morningHotel: prevNightStay ? prevNightStay.hotel : null,
      tonightHotel: activeNightStay.hotel,
      checkInHotel: checkInStay ? checkInStay.hotel : null,
      hasCheckInToday: Boolean(checkInStay),
      earliestCheckInMin: timeToMinutes(earliestStr),
      earliestCheckInStr: earliestStr,
      latestCheckInMin: latestStr ? timeToMinutes(latestStr) : undefined,
      latestCheckInStr: latestStr,
      plannedCheckInMin: timeToMinutes(plannedStr),
      plannedCheckInStr: plannedStr,
      hasExplicitPlannedCheckIn: Boolean(explicitPlannedStr),
      checkInDurationMin,
      checkInIsUserLocked: isLocked,
      isExactCheckInAppointment: isLocked,
      earlyCheckInConfirmed: Boolean(checkInStay?.earlyCheckInConfirmed),
      acceptsEarlyLuggageStorage: Boolean(checkInStay?.acceptsEarlyLuggageStorage),
      freshenUpDurationMin: checkInStay?.freshenUpDurationMin ?? tripConfig.freshenUpDurationMin ?? 120,
      exploreBeforeCheckIn: Boolean(checkInStay?.exploreBeforeCheckIn),
      checkOutHotel: hasCheckOutToday && checkOutTimeStr ? checkOutStay!.hotel : null,
      checkOutTimeStr,
      hasCheckOutToday: Boolean(hasCheckOutToday && checkOutTimeStr),
      isFinalDay,
    };
  }

  // Single-hotel trip config
  const hasCheckInDay1 = dayNumber === 1 && tripConfig.hasCheckInOnDay1 !== false;
  const earliestStr = tripConfig.earliestCheckInTime || tripConfig.checkInTime || '15:00';
  const latestStr = tripConfig.latestCheckInTime?.trim() || undefined;
  const explicitPlannedStr = tripConfig.plannedCheckInTime?.trim() || undefined;
  const plannedStr = explicitPlannedStr || tripConfig.checkInTime || earliestStr;
  const isLocked = Boolean(
    tripConfig.checkInIsUserLocked ?? tripConfig.isExactCheckInAppointment
  );
  const checkInDurationMin = Math.max(5, tripConfig.checkInDurationMin ?? 15);
  const effectiveCheckOutStr =
    tripConfig.checkOutDeadline ||
    tripConfig.checkOutTime ||
    (isFinalDay && tripConfig.numDays > 1 && tripConfig.hasCheckInOnDay1 !== false
      ? '11:00'
      : undefined);
  const isCheckoutLastDay = isFinalDay && Boolean(effectiveCheckOutStr);

  return {
    morningHotel:
      dayNumber === 1 && tripConfig.dailyStartLocation && !tripConfig.dailyStartLocation.useHotel
        ? tripConfig.dailyStartLocation
        : tripConfig.hotel,
    tonightHotel:
      tripConfig.dailyEndLocation && !tripConfig.dailyEndLocation.useHotel
        ? tripConfig.dailyEndLocation
        : tripConfig.hotel,
    checkInHotel: hasCheckInDay1 ? tripConfig.hotel : null,
    hasCheckInToday: hasCheckInDay1,
    earliestCheckInMin: timeToMinutes(earliestStr),
    earliestCheckInStr: earliestStr,
    latestCheckInMin: latestStr ? timeToMinutes(latestStr) : undefined,
    latestCheckInStr: latestStr,
    plannedCheckInMin: timeToMinutes(plannedStr),
    plannedCheckInStr: plannedStr,
    hasExplicitPlannedCheckIn: Boolean(explicitPlannedStr),
    checkInDurationMin,
    checkInIsUserLocked: isLocked,
    isExactCheckInAppointment: isLocked,
    earlyCheckInConfirmed: Boolean(tripConfig.earlyCheckInConfirmed),
    acceptsEarlyLuggageStorage: Boolean(tripConfig.acceptsEarlyLuggageStorage),
    freshenUpDurationMin: tripConfig.freshenUpDurationMin ?? 120,
    exploreBeforeCheckIn: tripConfig.day1ExplorePreference === 'explore_before_checkin',
    checkOutHotel: isCheckoutLastDay ? tripConfig.hotel : null,
    checkOutTimeStr: isCheckoutLastDay ? effectiveCheckOutStr : undefined,
    hasCheckOutToday: isCheckoutLastDay,
    isFinalDay,
  };
}

export interface SmartCheckoutPlan {
  hasCheckOutToday: boolean;
  checkOutHotelPoint: LocationPoint | null;
  checkoutDeadlineStr: string;
  checkoutDeadlineMin: number;
  checkoutDurationMin: number;
  standardLatestCheckoutStartMin: number;
  plannedCheckoutStartMin: number;
  plannedCheckoutEndMin: number;
  plannedCheckoutStartStr: string;
  plannedCheckoutEndStr: string;
  suggestedEarlyStartMin?: number;
  suggestedEarlyStartStr?: string;
  suggestedEarlyEndStr?: string;
  isAutoAdjustedEarly: boolean;
  isEarlyReasonPostCheckoutPlaces: boolean;
  isUserLocked: boolean;
  isConfirmed: boolean;
  exceedsDeadline: boolean;
  missesDepartureBecauseLocked: boolean;
  impossibleEvenAtMidnight: boolean;
  hasConfirmedDeparture: boolean;
  departureMode?: DepartureMode;
  departureTimeStr?: string;
  deptMin: number;
  deptLoc: LocationPoint;
  arrivalBufferMin: number;
  proceduralBufferMin: number;
  safetyBufferMin: number;
  totalTerminalBufferMin: number;
  requiredTerminalArrivalMin: number;
  travelHotelToTerminalMin: number;
  hasPostCheckoutGap: boolean;
  statusLabel: string;
  checkoutMeta?: CheckoutMetadata;
}

/**
 * Single backward/forward smart checkout planner used by both DayLogisticsModal and buildDaySchedule.
 * Treats hotel checkout time (e.g. 11:00 AM) as a DEADLINE so checkout completes by deadline (10:45–11:00 AM),
 * and works backward from confirmed departure times when an earlier checkout is required.
 */
export function computeSmartCheckoutPlan(
  dayNumber: number,
  tripConfig: TripConfig,
  assignedPlaces: Place[] = [],
  allBlockedPeriods: BlockedPeriod[] = [],
  customLegModeOverrides: Record<string, TransportMode> = {}
): SmartCheckoutPlan {
  const hotelCtx = resolveHotelContextForDay(dayNumber, tripConfig);
  const logistics: DayLogistics | undefined = tripConfig.dayLogistics?.[dayNumber];
  const dateISO = getISODateForDay(tripConfig.startDate, dayNumber);
  const timezone =
    tripConfig.timezone ||
    inferTimezoneFromDestination(
      tripConfig.destination,
      tripConfig.hotel.lat,
      tripConfig.hotel.lng
    );

  const dayBlocked = allBlockedPeriods.filter((bp) => bp.day === dayNumber);
  const manualCheckOutBlock = dayBlocked.find((bp) => bp.type === 'check_out');

  const checkoutDeadlineStr =
    logistics?.checkoutDeadline ||
    hotelCtx.checkOutTimeStr ||
    tripConfig.checkOutDeadline ||
    tripConfig.checkOutTime ||
    '11:00';
  const checkoutDeadlineMin = timeToMinutes(checkoutDeadlineStr);
  const checkoutDurationMin = manualCheckOutBlock
    ? Math.max(
        5,
        timeToMinutes(manualCheckOutBlock.endTime) - timeToMinutes(manualCheckOutBlock.startTime)
      )
    : Math.max(5, logistics?.checkoutDurationMin ?? tripConfig.checkOutDurationMin ?? 15);
  const standardLatestCheckoutStartMin = Math.max(0, checkoutDeadlineMin - checkoutDurationMin);

  const hasCheckOutToday = Boolean(
    hotelCtx.checkOutHotel ||
      manualCheckOutBlock ||
      (logistics?.departureMode &&
        logistics.departureMode !== 'none' &&
        logistics.departureMode !== 'already_here' &&
        logistics.checkoutDeadline)
  );
  const checkOutHotelPoint: LocationPoint | null = hasCheckOutToday
    ? hotelCtx.checkOutHotel || hotelCtx.tonightHotel || tripConfig.hotel
    : null;

  const hasConfirmedDeparture = Boolean(
    logistics?.departureMode &&
      logistics.departureMode !== 'none' &&
      logistics.departureMode !== 'already_here' &&
      logistics.departureTime
  );
  const deptLoc: LocationPoint = logistics?.departureLocation || {
    name:
      logistics?.departureMode === 'flight'
        ? `${tripConfig.destination.split(',')[0]} Airport`
        : logistics?.departureMode === 'train'
        ? `${tripConfig.destination.split(',')[0]} Train Station`
        : logistics?.departureMode === 'bus'
        ? `${tripConfig.destination.split(',')[0]} Bus Terminal`
        : 'Departure Location',
    address: tripConfig.destination,
    lat: 0,
    lng: 0,
  };

  const deptMin = hasConfirmedDeparture ? timeToMinutes(logistics!.departureTime!) : 0;
  const arrivalBufferMin = hasConfirmedDeparture
    ? logistics!.departureBufferMin ??
      (logistics!.departureMode === 'flight'
        ? 120
        : logistics!.departureMode === 'train'
        ? 30
        : logistics!.departureMode === 'bus'
        ? 20
        : 15)
    : 0;
  const proceduralBufferMin = hasConfirmedDeparture
    ? logistics!.departureProceduralBufferMin ?? 0
    : 0;
  const safetyBufferMin = hasConfirmedDeparture ? logistics!.departureSafetyBufferMin ?? 0 : 0;
  const totalTerminalBufferMin = arrivalBufferMin + proceduralBufferMin + safetyBufferMin;
  const requiredTerminalArrivalMin = hasConfirmedDeparture
    ? Math.max(0, deptMin - totalTerminalBufferMin)
    : 0;

  let travelHotelToTerminalMin = 0;
  if (
    hasConfirmedDeparture &&
    checkOutHotelPoint &&
    isValidCoordinate(checkOutHotelPoint.lat, checkOutHotelPoint.lng) &&
    isValidCoordinate(deptLoc.lat, deptLoc.lng)
  ) {
    const dist = haversineDistance(
      checkOutHotelPoint.lat,
      checkOutHotelPoint.lng,
      deptLoc.lat,
      deptLoc.lng
    );
    if (dist >= 0.05) {
      const alts = computeLegAlternatives(dist);
      const overrideKeyA = `check-out-day-${dayNumber}->departure-transit-day-${dayNumber}`;
      const overrideKeyB = `luggage-pickup-post-checkout-day-${dayNumber}->departure-transit-day-${dayNumber}`;
      const chosenOverride =
        customLegModeOverrides[overrideKeyB] || customLegModeOverrides[overrideKeyA];
      const rec = pickRecommendedMode(
        dist,
        minutesToTime(Math.max(0, requiredTerminalArrivalMin - 30)),
        tripConfig.preferences
      );
      const prefMode =
        chosenOverride ||
        logistics?.departureTransportMode ||
        tripConfig.preferences.defaultTransportMode ||
        'taxi';
      const effectiveMode =
        !chosenOverride &&
        !logistics?.departureTransportMode &&
        prefMode === 'walking' &&
        alts.walking.durationMinutes > 45
          ? rec.mode
          : prefMode;
      travelHotelToTerminalMin = alts[effectiveMode]?.durationMinutes ?? alts.taxi.durationMinutes;
    }
  }

  // Direct backward calculation: latest_checkout_end = departure_time - buffers - travel_time
  const directLatestCheckoutEndMin = hasConfirmedDeparture
    ? requiredTerminalArrivalMin - travelHotelToTerminalMin
    : checkoutDeadlineMin;
  const directLatestCheckoutStartMin = directLatestCheckoutEndMin - checkoutDurationMin;
  const impossibleEvenAtMidnight =
    hasConfirmedDeparture && hasCheckOutToday && directLatestCheckoutStartMin < 0;

  const isUserLocked = Boolean(
    manualCheckOutBlock || (logistics?.checkoutIsUserLocked && logistics?.plannedCheckoutStart)
  );
  const isConfirmed = Boolean(logistics?.checkoutIsConfirmed);

  let plannedCheckoutStartMin = standardLatestCheckoutStartMin;
  let isAutoAdjustedEarly = false;
  let isEarlyReasonPostCheckoutPlaces = false;
  let suggestedEarlyStartMin: number | undefined;

  if (hasConfirmedDeparture && directLatestCheckoutStartMin < standardLatestCheckoutStartMin) {
    suggestedEarlyStartMin = Math.max(0, directLatestCheckoutStartMin);
  }

  if (isUserLocked) {
    plannedCheckoutStartMin = manualCheckOutBlock
      ? timeToMinutes(manualCheckOutBlock.startTime)
      : timeToMinutes(logistics!.plannedCheckoutStart!);
  } else {
    // Baseline: never auto-exceed hotel checkout deadline; adjust earlier if departure requires it
    let candidateStart = standardLatestCheckoutStartMin;
    if (hasConfirmedDeparture && directLatestCheckoutStartMin < candidateStart) {
      candidateStart = Math.max(0, directLatestCheckoutStartMin);
      isAutoAdjustedEarly = true;
    }

    // Respect voluntary earlier user selection (Scenario C), still obeying deadline and departure constraint
    if (logistics?.plannedCheckoutStart) {
      const userChosenMin = Math.min(
        standardLatestCheckoutStartMin,
        timeToMinutes(logistics.plannedCheckoutStart)
      );
      if (!hasConfirmedDeparture || userChosenMin <= directLatestCheckoutStartMin) {
        candidateStart = userChosenMin;
        // Preserve isAutoAdjustedEarly if this matches suggested early time awaiting/with confirmation
        isAutoAdjustedEarly = Boolean(
          hasConfirmedDeparture &&
            directLatestCheckoutStartMin < standardLatestCheckoutStartMin &&
            candidateStart === Math.max(0, directLatestCheckoutStartMin)
        );
      } else {
        // Unlocked manual time became too late because departure or transport changed -> recalculate backward!
        candidateStart = Math.max(0, directLatestCheckoutStartMin);
        isAutoAdjustedEarly = candidateStart < standardLatestCheckoutStartMin;
      }
    }

    // Check Section 10: if post-checkout flexible activities would overrun departure at candidateStart,
    // check whether shifting unlocked checkout earlier cleanly resolves the overrun.
    if (
      hasCheckOutToday &&
      hasConfirmedDeparture &&
      !hotelCtx.hasCheckInToday &&
      !logistics?.plannedCheckoutStart &&
      checkOutHotelPoint
    ) {
      const postCandidatePlaces = assignedPlaces.filter((p) => {
        if (p.afterCheckOut === false) return false;
        if (p.afterCheckOut === true) return true;
        const t = p.desiredStartTime || (p.timedEntryTicket ? p.ticketTime : undefined);
        if (t) return timeToMinutes(t) >= candidateStart;
        return p.preferredTimeOfDay !== 'morning' || candidateStart <= 9 * 60 + 30;
      });
      const hasFlexiblePostPlace = postCandidatePlaces.some(
        (p) => !p.desiredStartTime && !p.timedEntryTicket
      );
      if (postCandidatePlaces.length > 0 && hasFlexiblePostPlace) {
        const postLugOpt = logistics?.postCheckoutLuggageHandling;
        const dropDur =
          postLugOpt === 'hotel_storage' || postLugOpt === 'external_storage'
            ? logistics?.postCheckoutDropOffDurationMin ?? 10
            : 0;
        const pickupNeeded =
          postLugOpt === 'hotel_storage' || postLugOpt === 'external_storage';
        const pickupDur = pickupNeeded ? logistics?.postCheckoutPickupDurationMin ?? 10 : 0;

        let simMin = candidateStart + checkoutDurationMin + dropDur;
        let curLat = checkOutHotelPoint.lat;
        let curLng = checkOutHotelPoint.lng;
        const modePref = tripConfig.preferences.defaultTransportMode || 'walking';

        for (const p of postCandidatePlaces) {
          let legDur = 0;
          if (isValidCoordinate(curLat, curLng) && isValidCoordinate(p.lat, p.lng)) {
            const d = haversineDistance(curLat, curLng, p.lat, p.lng);
            if (d >= 0.05) {
              const alts = computeLegAlternatives(d);
              legDur = alts[modePref]?.durationMinutes ?? alts.walking.durationMinutes;
            }
          }
          const tStr = p.desiredStartTime || (p.timedEntryTicket ? p.ticketTime : undefined);
          const pStart = tStr
            ? Math.max(simMin + legDur, timeToMinutes(tStr))
            : simMin + legDur;
          simMin = pStart + (p.expectedDurationMin || 60);
          curLat = p.lat;
          curLng = p.lng;
        }

        let returnToPickupMin = 0;
        let pickupToTerminalMin = travelHotelToTerminalMin;
        if (pickupNeeded) {
          const pickupLoc =
            postLugOpt === 'external_storage' && logistics?.postCheckoutStorageLocation
              ? logistics.postCheckoutStorageLocation
              : checkOutHotelPoint;
          if (isValidCoordinate(curLat, curLng) && isValidCoordinate(pickupLoc.lat, pickupLoc.lng)) {
            const d = haversineDistance(curLat, curLng, pickupLoc.lat, pickupLoc.lng);
            if (d >= 0.05) {
              const alts = computeLegAlternatives(d);
              returnToPickupMin = alts[modePref]?.durationMinutes ?? alts.walking.durationMinutes;
            }
          }
          if (
            postLugOpt === 'external_storage' &&
            logistics?.postCheckoutStorageLocation &&
            isValidCoordinate(pickupLoc.lat, pickupLoc.lng) &&
            isValidCoordinate(deptLoc.lat, deptLoc.lng)
          ) {
            const d2 = haversineDistance(pickupLoc.lat, pickupLoc.lng, deptLoc.lat, deptLoc.lng);
            if (d2 >= 0.05) {
              const alts = computeLegAlternatives(d2);
              const depMode = logistics?.departureTransportMode || 'taxi';
              pickupToTerminalMin = alts[depMode]?.durationMinutes ?? alts.taxi.durationMinutes;
            }
          }
        } else if (
          isValidCoordinate(curLat, curLng) &&
          isValidCoordinate(deptLoc.lat, deptLoc.lng)
        ) {
          const d = haversineDistance(curLat, curLng, deptLoc.lat, deptLoc.lng);
          if (d >= 0.05) {
            const alts = computeLegAlternatives(d);
            const depMode = logistics?.departureTransportMode || modePref;
            pickupToTerminalMin = alts[depMode]?.durationMinutes ?? alts.taxi.durationMinutes;
          }
        }

        const projectedTerminalArrMin =
          simMin + returnToPickupMin + pickupDur + pickupToTerminalMin;
        const overrunMin = projectedTerminalArrMin - requiredTerminalArrivalMin;
        const earliestAllowableMin = Math.max(
          5 * 60,
          timeToMinutes(tripConfig.dayStartTimes?.[dayNumber] || '06:00')
        );
        if (overrunMin > 0 && candidateStart - overrunMin >= earliestAllowableMin) {
          candidateStart = candidateStart - overrunMin;
          suggestedEarlyStartMin = candidateStart;
          isAutoAdjustedEarly = true;
          isEarlyReasonPostCheckoutPlaces = true;
        }
      }
    }

    plannedCheckoutStartMin = candidateStart;
  }

  const plannedCheckoutEndMin = plannedCheckoutStartMin + checkoutDurationMin;
  const plannedCheckoutStartStr = minutesToTime(plannedCheckoutStartMin);
  const plannedCheckoutEndStr = minutesToTime(plannedCheckoutEndMin);

  const exceedsDeadline =
    hasCheckOutToday && plannedCheckoutEndMin > checkoutDeadlineMin;
  const missesDepartureBecauseLocked = Boolean(
    hasCheckOutToday &&
      isUserLocked &&
      hasConfirmedDeparture &&
      plannedCheckoutEndMin + travelHotelToTerminalMin > requiredTerminalArrivalMin
  );

  const directGapMin = hasConfirmedDeparture
    ? requiredTerminalArrivalMin - travelHotelToTerminalMin - plannedCheckoutEndMin
    : Infinity;
  const hasPostCheckoutGap = !hasConfirmedDeparture || directGapMin >= 20;

  const modeWord =
    logistics?.departureMode === 'flight'
      ? 'flight'
      : logistics?.departureMode === 'train'
      ? 'train'
      : logistics?.departureMode === 'bus'
      ? 'bus'
      : logistics?.departureMode === 'car'
      ? 'drive'
      : 'departure';

  let statusLabel = `Checkout completes by ${formatTime12(checkoutDeadlineStr)} deadline`;
  if (impossibleEvenAtMidnight && hasConfirmedDeparture) {
    statusLabel = `Departure ${formatTime12(logistics!.departureTime!)} conflict — adjust buffer or mode`;
  } else if (missesDepartureBecauseLocked && hasConfirmedDeparture) {
    statusLabel = `Locked checkout misses ${formatTime12(logistics!.departureTime!)} ${modeWord}`;
  } else if (exceedsDeadline) {
    statusLabel = `Exceeds ${formatTime12(checkoutDeadlineStr)} hotel deadline`;
  } else if (isAutoAdjustedEarly && isConfirmed && hasConfirmedDeparture) {
    statusLabel = `Confirmed early checkout for ${formatTime12(logistics!.departureTime!)} ${modeWord}`;
  } else if (isAutoAdjustedEarly && hasConfirmedDeparture) {
    statusLabel = isEarlyReasonPostCheckoutPlaces
      ? `Earlier checkout suggested to fit activities & ${formatTime12(logistics!.departureTime!)} ${modeWord}`
      : `Earlier checkout suggested for ${formatTime12(logistics!.departureTime!)} ${modeWord}`;
  } else if (plannedCheckoutStartMin < standardLatestCheckoutStartMin) {
    statusLabel = `Voluntary early checkout · Extra post-checkout exploration time`;
  } else if (hasPostCheckoutGap) {
    statusLabel = `Post-checkout exploration available`;
  }

  const suggestedEarlyStartStr =
    suggestedEarlyStartMin !== undefined ? minutesToTime(suggestedEarlyStartMin) : undefined;
  const suggestedEarlyEndStr =
    suggestedEarlyStartMin !== undefined
      ? minutesToTime(suggestedEarlyStartMin + checkoutDurationMin)
      : undefined;

  const checkoutMeta: CheckoutMetadata | undefined = hasCheckOutToday
    ? {
        checkoutDeadline: checkoutDeadlineStr,
        plannedCheckoutStart: plannedCheckoutStartStr,
        plannedCheckoutEnd: plannedCheckoutEndStr,
        checkoutDurationMin,
        isUserLocked,
        isConfirmed,
        isAutoAdjustedEarly,
        suggestedCheckoutStart: suggestedEarlyStartStr,
        suggestedCheckoutEnd: suggestedEarlyEndStr,
        hasPostCheckoutGap,
        exceedsDeadline,
        departureMode: logistics?.departureMode,
        departureTime: logistics?.departureTime,
        deadlineDateTimeISO: toZonedDateTimeISO(dateISO, checkoutDeadlineStr, timezone),
        plannedStartDateTimeISO: toZonedDateTimeISO(dateISO, plannedCheckoutStartStr, timezone),
        statusLabel,
      }
    : undefined;

  return {
    hasCheckOutToday,
    checkOutHotelPoint,
    checkoutDeadlineStr,
    checkoutDeadlineMin,
    checkoutDurationMin,
    standardLatestCheckoutStartMin,
    plannedCheckoutStartMin,
    plannedCheckoutEndMin,
    plannedCheckoutStartStr,
    plannedCheckoutEndStr,
    suggestedEarlyStartMin,
    suggestedEarlyStartStr,
    suggestedEarlyEndStr,
    isAutoAdjustedEarly,
    isEarlyReasonPostCheckoutPlaces,
    isUserLocked,
    isConfirmed,
    exceedsDeadline,
    missesDepartureBecauseLocked,
    impossibleEvenAtMidnight,
    hasConfirmedDeparture,
    departureMode: logistics?.departureMode,
    departureTimeStr: logistics?.departureTime,
    deptMin,
    deptLoc,
    arrivalBufferMin,
    proceduralBufferMin,
    safetyBufferMin,
    totalTerminalBufferMin,
    requiredTerminalArrivalMin,
    travelHotelToTerminalMin,
    hasPostCheckoutGap,
    statusLabel,
    checkoutMeta,
  };
}

/**
 * Optimizes flexible portions of a day's itinerary while rigidly preserving:
 * - Flights & arrival processing windows
 * - Hotel earliest permitted check-in times & planned check-in appointments
 * - Luggage storage / drop-off / retrieval logistics
 * - Hard-fixed events, timed tickets, and confirmed user decisions
 */
export function buildDaySchedule(
  dayNumber: number,
  tripConfig: TripConfig,
  assignedPlaces: Place[],
  allBlockedPeriods: BlockedPeriod[],
  customLegModeOverrides: Record<string, TransportMode> = {},
  autoOptimizeSequence: boolean = false
): DaySchedule {
  const timezone =
    tripConfig.timezone ||
    inferTimezoneFromDestination(
      tripConfig.destination,
      tripConfig.hotel.lat,
      tripConfig.hotel.lng
    );
  const dateISO = getISODateForDay(tripConfig.startDate, dayNumber);
  const dateStr = getDateForDay(tripConfig.startDate, dayNumber);

  const hotelCtx = resolveHotelContextForDay(dayNumber, tripConfig);
  const logistics: DayLogistics | undefined = tripConfig.dayLogistics?.[dayNumber];

  // Raw user-defined blocked periods for this day (excluding auto check-in duplicates if we manage check-in directly)
  const rawDayBlocked = allBlockedPeriods.filter((bp) => bp.day === dayNumber);
  // Check if user manually deleted the Day 1 check-in blockedPeriod or edited it
  const manualCheckInBlock = rawDayBlocked.find((bp) => bp.type === 'check_in');

  // Filter out check_in block from queue since the Day Check-In Engine schedules Check-In + Freshen Up accurately
  const dayBlockedPeriods = rawDayBlocked.filter((bp) => bp.type !== 'check_in');

  // Determine valid earliest check-in time & traveler's planned check-in time (lower-bound unless user-locked)
  const checkInConflicts: Conflict[] = [];
  let effectiveCheckInMin = hotelCtx.checkInIsUserLocked
    ? hotelCtx.plannedCheckInMin
    : Math.max(hotelCtx.earliestCheckInMin, hotelCtx.plannedCheckInMin);
  let beforeEarliestViolation = false;

  if (hotelCtx.hasCheckInToday) {
    // Check manual check-in block override ONLY if it obeys earliest check-in unless confirmed
    if (manualCheckInBlock) {
      const mStart = timeToMinutes(manualCheckInBlock.startTime);
      if (mStart < hotelCtx.earliestCheckInMin && !hotelCtx.earlyCheckInConfirmed) {
        beforeEarliestViolation = true;
        checkInConflicts.push({
          id: `checkin-early-violation-${dayNumber}`,
          severity: 'warning',
          type: 'check_in_constraint',
          title: `Check-In Cannot Occur Before ${formatTime12(hotelCtx.earliestCheckInStr)}`,
          description: `${hotelCtx.checkInHotel?.name || 'Hotel'} earliest permitted check-in is ${formatTime12(
            hotelCtx.earliestCheckInStr
          )}. Early check-in has not been confirmed, so check-in is held at ${formatTime12(
            hotelCtx.earliestCheckInStr
          )} or later.`,
          relatedPlaceIds: [],
        });
        effectiveCheckInMin = hotelCtx.earliestCheckInMin;
      } else {
        effectiveCheckInMin = mStart;
      }
    } else if (
      hotelCtx.plannedCheckInMin < hotelCtx.earliestCheckInMin &&
      !hotelCtx.earlyCheckInConfirmed
    ) {
      beforeEarliestViolation = true;
      checkInConflicts.push({
        id: `checkin-constraint-${dayNumber}`,
        severity: 'warning',
        type: 'check_in_constraint',
        title: `Earliest Check-In Is ${formatTime12(hotelCtx.earliestCheckInStr)}`,
        description: `Planned check-in (${formatTime12(
          hotelCtx.plannedCheckInStr
        )}) is earlier than the hotel's permitted check-in (${formatTime12(
          hotelCtx.earliestCheckInStr
        )}). Confirm an early check-in arrangement or keep check-in at ${formatTime12(
          hotelCtx.earliestCheckInStr
        )} or later.`,
        relatedPlaceIds: [],
      });
      effectiveCheckInMin = hotelCtx.earliestCheckInMin;
    } else if (hotelCtx.earlyCheckInConfirmed && hotelCtx.hasExplicitPlannedCheckIn) {
      effectiveCheckInMin = hotelCtx.plannedCheckInMin;
    }
  }

  // Detect smart checkout plan (distinguishing deadline vs planned checkout + backward departure adjustment)
  const smartCheckout = computeSmartCheckoutPlan(
    dayNumber,
    tripConfig,
    assignedPlaces,
    allBlockedPeriods,
    customLegModeOverrides
  );
  const manualCheckOutBlock = dayBlockedPeriods.find((bp) => bp.type === 'check_out');
  const effectiveCheckOutTimeStr = smartCheckout.hasCheckOutToday
    ? smartCheckout.plannedCheckoutStartStr
    : undefined;
  const hasCheckOutToday = smartCheckout.hasCheckOutToday;
  const checkOutHotelPoint: LocationPoint | null = smartCheckout.checkOutHotelPoint;
  const checkOutStartMin = smartCheckout.plannedCheckoutStartMin;
  const checkOutEndMin = smartCheckout.plannedCheckoutEndMin;

  // On checkout-only days (no same-day check-in), handle checkout via the dedicated Checkout -> Post-Checkout engine
  // rather than duplicating it in the generic blocked queue.
  const baseDayBlocked =
    hasCheckOutToday && !hotelCtx.hasCheckInToday
      ? dayBlockedPeriods.filter((bp) => bp.type !== 'check_out')
      : [...dayBlockedPeriods];

  if (hotelCtx.checkOutHotel && effectiveCheckOutTimeStr && hotelCtx.hasCheckInToday) {
    const hasExistingCheckOut = baseDayBlocked.some((bp) => bp.type === 'check_out');
    if (!hasExistingCheckOut) {
      baseDayBlocked.push({
        id: `check-out-day-${dayNumber}`,
        title: `Hotel Checkout: ${hotelCtx.checkOutHotel.name}`,
        type: 'check_out',
        constraintType:
          smartCheckout.isUserLocked || smartCheckout.isConfirmed ? 'hard_fixed' : 'user_planned',
        day: dayNumber,
        startTime: smartCheckout.plannedCheckoutStartStr,
        endTime: smartCheckout.plannedCheckoutEndStr,
        location: hotelCtx.checkOutHotel.name,
        lat: hotelCtx.checkOutHotel.lat,
        lng: hotelCtx.checkOutHotel.lng,
        bufferMinBefore: 10,
        bufferMinAfter: 0,
        notes: `Planned checkout ${formatTime12(smartCheckout.plannedCheckoutStartStr)} – ${formatTime12(
          smartCheckout.plannedCheckoutEndStr
        )} (Hotel deadline: ${formatTime12(smartCheckout.checkoutDeadlineStr)}).`,
      });
    }
  }

  // Determine Arrival Details (Flight / Train / Car) on Day 1 or explicit Intercity Travel Days
  const hasArrivalLogistics = Boolean(
    logistics?.arrivalMode && logistics.arrivalMode !== 'already_here' && logistics.arrivalTime
  );
  // Also recognize a manually added 'flight' or 'train' blockedPeriod only when arrival isn't explicitly set to 'already_here'
  const flightOrTrainBlock =
    !hasArrivalLogistics && logistics?.arrivalMode !== 'already_here'
      ? baseDayBlocked.find((bp) => bp.type === 'flight' || bp.type === 'train')
      : undefined;

  const arrivalMode =
    logistics?.arrivalMode ||
    (flightOrTrainBlock?.type === 'train'
      ? 'train'
      : flightOrTrainBlock
      ? 'flight'
      : undefined);
  const arrivalTimeStr =
    logistics?.arrivalMode === 'already_here'
      ? undefined
      : logistics?.arrivalTime || flightOrTrainBlock?.startTime;
  const defaultProcMin = arrivalMode === 'flight' ? 60 : arrivalMode === 'train' ? 15 : 0;
  const arrivalProcMin =
    logistics?.arrivalProcessingDurationMin ??
    (flightOrTrainBlock
      ? Math.max(
          0,
          timeToMinutes(flightOrTrainBlock.endTime) - timeToMinutes(flightOrTrainBlock.startTime)
        )
      : defaultProcMin);

  const hasArrivalToday = Boolean(
    arrivalMode && arrivalMode !== 'already_here' && arrivalTimeStr
  );
  const arrivalMin = arrivalTimeStr ? timeToMinutes(arrivalTimeStr) : 0;
  const readyAfterArrivalMin = hasArrivalToday ? arrivalMin + arrivalProcMin : 0;

  // Remove the flightOrTrainBlock from generic blocked queue if we render explicit arrival & processing cards
  const filteredDayBlocked = flightOrTrainBlock
    ? baseDayBlocked.filter((bp) => bp.id !== flightOrTrainBlock.id)
    : baseDayBlocked;

  const arrivalLocation: LocationPoint | null = hasArrivalToday
    ? logistics?.arrivalLocation && (logistics.arrivalLocation.name || isValidCoordinate(logistics.arrivalLocation.lat, logistics.arrivalLocation.lng))
      ? logistics.arrivalLocation
      : {
          name:
            flightOrTrainBlock?.location ||
            (arrivalMode === 'flight'
              ? `${tripConfig.destination.split(',')[0]} Airport`
              : arrivalMode === 'train'
              ? `${tripConfig.destination.split(',')[0]} Central Station`
              : `${tripConfig.destination.split(',')[0]} Arrival Point`),
          address: flightOrTrainBlock?.location || tripConfig.destination,
          lat: flightOrTrainBlock?.lat || 0,
          lng: flightOrTrainBlock?.lng || 0,
        }
    : null;

  // DBSCAN clustering on assigned places
  const dbscan = runDBSCAN(assignedPlaces, 3.8, 2);
  const outlierSet = new Set(dbscan.outliers.map((o) => o.id));

  // Starting location reference for TSP optimization
  const startLocationRef: LocationPoint =
    arrivalLocation || hotelCtx.morningHotel || tripConfig.hotel;
  const endLocationRef: LocationPoint =
    logistics?.departureMode && logistics.departureLocation
      ? logistics.departureLocation
      : hotelCtx.tonightHotel;

  // Preserve manual order unless autoOptimizeSequence is explicitly requested;
  // when autoOptimizeSequence is true, optimize only flexible places while respecting fixed items.
  const orderedPlaces = autoOptimizeSequence
    ? optimizeFlexibleOrder(startLocationRef, assignedPlaces, endLocationRef)
    : [...assignedPlaces];

  const scheduledStops: ScheduledStop[] = [];
  const conflicts: Conflict[] = [...checkInConflicts];

  // Helper to attach timezone-aware ISO date-time strings
  const stampStopISO = (
    stop: ScheduledStop,
    absArrivalMin?: number,
    absDepartureMin?: number
  ): ScheduledStop => {
    const startDate =
      typeof absArrivalMin === 'number' && absArrivalMin >= 1440
        ? addDaysToISODate(dateISO, Math.floor(absArrivalMin / 1440))
        : dateISO;
    const endDate =
      typeof absDepartureMin === 'number' && absDepartureMin >= 1440
        ? addDaysToISODate(dateISO, Math.floor(absDepartureMin / 1440))
        : typeof absArrivalMin === 'number' &&
          timeToMinutes(stop.departureTime) < timeToMinutes(stop.arrivalTime)
        ? addDaysToISODate(startDate, 1)
        : startDate;
    return {
      ...stop,
      startDateTimeISO: toZonedDateTimeISO(startDate, stop.arrivalTime, timezone),
      endDateTimeISO: toZonedDateTimeISO(endDate, stop.departureTime, timezone),
    };
  };

  // Helper to check if two coordinates represent the same physical location (< 50m)
  const isSameLocationCoords = (
    aLat?: number,
    aLng?: number,
    bLat?: number,
    bLng?: number
  ): boolean => {
    if (!isValidCoordinate(aLat, aLng) || !isValidCoordinate(bLat, bLng)) return false;
    const d = haversineDistance(aLat!, aLng!, bLat!, bLng!);
    return d >= 0 && d < 0.05;
  };

  // Helper to compute leg between two points strictly validating coordinates
  const buildLeg = (
    fromId: string,
    fromName: string,
    fromLat: number,
    fromLng: number,
    toId: string,
    toName: string,
    toLat: number,
    toLng: number,
    deptMinutes: number,
    explicitPreferredMode?: TransportMode
  ): ScheduledLeg => {
    const hasValidCoords =
      isValidCoordinate(fromLat, fromLng) && isValidCoordinate(toLat, toLng);

    const effectivePrefMode: TransportMode =
      explicitPreferredMode || tripConfig.preferences.defaultTransportMode || 'walking';

    if (!hasValidCoords) {
      const emptyAlts = {
        walking: { durationMinutes: 0, distanceKm: 0, estimatedCost: '—', effort: 'Low' as const },
        transit: { durationMinutes: 0, distanceKm: 0, estimatedCost: '—', effort: 'Low' as const },
        taxi: { durationMinutes: 0, distanceKm: 0, estimatedCost: '—', effort: 'Low' as const },
        driving: { durationMinutes: 0, distanceKm: 0, estimatedCost: '—', effort: 'Low' as const },
      };
      return {
        fromId,
        fromName,
        toId,
        toName,
        distanceKm: 0,
        chosenMode: explicitPreferredMode || 'walking',
        preferredMode: effectivePrefMode,
        recommendedMode: 'walking',
        durationMinutes: 0,
        isNight: false,
        alternatives: emptyAlts,
        isOverWalkingPreference: false,
        hasValidCoordinates: false,
      };
    }

    const dist = haversineDistance(fromLat, fromLng, toLat, toLng);
    const safeDist = Math.max(0.05, dist);
    const timeStr = minutesToTime(deptMinutes);
    const alts = computeLegAlternatives(safeDist);

    const legKey = `${fromId}->${toId}`;
    const overriddenMode = customLegModeOverrides[legKey];
    const preferredMode: TransportMode = effectivePrefMode;
    const rec = pickRecommendedMode(safeDist, timeStr, tripConfig.preferences);
    const recommendedMode: TransportMode = rec.mode;

    // Strictly respect traveler's selected or preferred transport mode.
    // Only use faster transfer for long airport/station arrivals/departures (> 45 min walk) when no explicit override or departure mode preference exists.
    const isLongTerminalTransfer =
      (fromId.startsWith('arrival') || toId.startsWith('departure-transit')) &&
      alts.walking.durationMinutes > 45;

    const chosenMode: TransportMode =
      overriddenMode ||
      explicitPreferredMode ||
      (isLongTerminalTransfer && preferredMode === 'walking' ? recommendedMode : preferredMode);

    const durationMinutes = alts[chosenMode].durationMinutes;
    const isNight = isAfterDark(timeStr, tripConfig.preferences.nightStartTime);
    const isOverWalk =
      chosenMode === 'walking' && durationMinutes > tripConfig.preferences.maxWalkingMinutesPerLeg;

    return {
      fromId,
      fromName,
      toId,
      toName,
      distanceKm: dist,
      chosenMode,
      preferredMode,
      recommendedMode,
      durationMinutes,
      isNight,
      alternatives: alts,
      isOverWalkingPreference: isOverWalk,
      hasValidCoordinates: true,
    };
  };

  // Helper to dynamically emit an Available Time card whenever a real gap (> 0 min) exists
  const maybePushAvailableTime = (opts: {
    slotKey: string;
    prevStopId: string;
    prevName: string;
    prevLat: number;
    prevLng: number;
    prevEndMin: number;
    nextStopId: string;
    nextTitle: string;
    nextLat: number;
    nextLng: number;
    nextStartMin: number;
    isBeforeCheckIn: boolean;
    isBeforeDeparture?: boolean;
    precomputedLegToNext?: ScheduledLeg;
    overrideEndMin?: number;
    overrideTravelToNextMin?: number;
    overrideTravelValidated?: boolean;
    latestSafeLeaveTime?: string;
    requiredTerminalArrivalTime?: string;
    luggagePickupRequired?: boolean;
    luggagePickupDurationMin?: number;
    luggagePickupLocationName?: string;
    travelToPickupMin?: number;
    travelToTerminalMin?: number;
    customSubtitle?: string;
  }) => {
    const {
      slotKey,
      prevStopId,
      prevName,
      prevLat,
      prevLng,
      prevEndMin,
      nextStopId,
      nextTitle,
      nextLat,
      nextLng,
      nextStartMin,
      isBeforeCheckIn,
      isBeforeDeparture,
      precomputedLegToNext,
      overrideEndMin,
      overrideTravelToNextMin,
      overrideTravelValidated,
      latestSafeLeaveTime,
      requiredTerminalArrivalTime,
      luggagePickupRequired,
      luggagePickupDurationMin,
      luggagePickupLocationName,
      travelToPickupMin,
      travelToTerminalMin,
      customSubtitle,
    } = opts;

    const isSameCoord =
      isValidCoordinate(prevLat, prevLng) &&
      isValidCoordinate(nextLat, nextLng) &&
      haversineDistance(prevLat, prevLng, nextLat, nextLng) < 0.05;

    const legToNext =
      precomputedLegToNext ??
      (isSameCoord
        ? undefined
        : buildLeg(
            prevStopId,
            prevName,
            prevLat,
            prevLng,
            nextStopId,
            nextTitle,
            nextLat,
            nextLng,
            prevEndMin
          ));

    const travelValidated =
      overrideTravelValidated !== undefined
        ? overrideTravelValidated
        : legToNext
        ? legToNext.hasValidCoordinates !== false
        : true;
    const travelToNextMin =
      overrideTravelToNextMin !== undefined
        ? overrideTravelToNextMin
        : legToNext && legToNext.hasValidCoordinates !== false
        ? legToNext.durationMinutes
        : 0;

    const availEndMin =
      overrideEndMin !== undefined ? overrideEndMin : nextStartMin - travelToNextMin;
    const gapMin = availEndMin - prevEndMin;

    // Never create zero-duration or negative available-time blocks
    if (gapMin <= 0) return;

    const startStr = minutesToTime(prevEndMin);
    const endStr = minutesToTime(availEndMin);
    const pref = logistics?.freeTimePreferences?.[slotKey] || 'open';

    const slotData: AvailableTimeSlot = {
      slotKey,
      day: dayNumber,
      startTime: startStr,
      endTime: endStr,
      durationMinutes: gapMin,
      previousStopId: prevStopId,
      previousStopName: prevName,
      previousLat: prevLat,
      previousLng: prevLng,
      nextFixedStopId: nextStopId,
      nextFixedStopTitle: nextTitle,
      nextFixedStartTime: minutesToTime(nextStartMin),
      nextFixedLat: nextLat,
      nextFixedLng: nextLng,
      travelToNextMin,
      isBeforeCheckIn,
      isBeforeDeparture,
      latestSafeLeaveTime,
      requiredTerminalArrivalTime,
      luggagePickupRequired,
      luggagePickupDurationMin,
      luggagePickupLocationName,
      travelToPickupMin,
      travelToTerminalMin,
      preference: pref,
      travelValidated,
    };

    let title = isBeforeDeparture
      ? `Available Time Before Departure (${formatDuration(gapMin)})`
      : `Available Time (${formatDuration(gapMin)})`;
    let subtitle = customSubtitle
      ? customSubtitle
      : isBeforeCheckIn
      ? travelToNextMin > 0
        ? `Free window before ${formatDuration(travelToNextMin)} travel back to ${nextTitle} for ${formatTime12(
            minutesToTime(nextStartMin)
          )}`
        : `Free window before ${nextTitle} at ${formatTime12(minutesToTime(nextStartMin))}`
      : isBeforeDeparture
      ? `Explore until ${formatTime12(endStr)} · Latest safe departure before ${nextTitle}`
      : `Open schedule window before ${nextTitle} at ${formatTime12(minutesToTime(nextStartMin))}`;

    if (pref === 'left_empty') {
      title = isBeforeDeparture
        ? `Free Time Before Departure Left Open (${formatDuration(gapMin)})`
        : `Free Time Left Open (${formatDuration(gapMin)})`;
      subtitle = `Unscheduled buffer before ${nextTitle} at ${formatTime12(minutesToTime(nextStartMin))}`;
    } else if (pref === 'rest_at_hotel') {
      title = isBeforeDeparture
        ? `Rest / Wait in Lobby (${formatDuration(gapMin)})`
        : `Rest / Wait at Hotel (${formatDuration(gapMin)})`;
      subtitle = `Planned rest/wait before ${nextTitle} at ${formatTime12(minutesToTime(nextStartMin))}`;
    }

    if (!travelValidated) {
      subtitle += ' · Missing verified coordinates for travel estimate';
    }

    scheduledStops.push(
      stampStopISO({
        id: `avail-${slotKey}-day-${dayNumber}`,
        kind: 'available_time',
        entityRole: 'AVAILABLE_TIME',
        constraintType: 'availability',
        title,
        subtitle,
        category: 'available_time',
        lat: prevLat,
        lng: prevLng,
        arrivalTime: startStr,
        departureTime: endStr,
        durationMinutes: gapMin,
        availableSlot: slotData,
        conflicts: [],
        routeValid: travelValidated,
        scheduleFeasible: true,
      })
    );
  };

  // Helper: determine if a place has a hard-fixed or requested start time
  const getTargetStartTime = (p: Place): string | undefined =>
    p.desiredStartTime || (p.timedEntryTicket ? p.ticketTime : undefined);

  const isHardFixedPlace = (p: Place): boolean =>
    p.constraintType === 'hard_fixed' || Boolean(p.timedEntryTicket);

  // Classify places relative to hotel check-in (and checkout on checkout days)
  const preCheckInPlaces: Place[] = [];
  const postCheckInPlaces: Place[] = [];

  if (hotelCtx.hasCheckInToday) {
    const decision = logistics?.preCheckInDecision;
    const travelToHotelFirst =
      decision === 'check_in_first' ||
      (decision !== 'attend_before_checkin' &&
        !hotelCtx.exploreBeforeCheckIn &&
        logistics?.travelToHotelBeforeActivities === true);

    orderedPlaces.forEach((p) => {
      if (p.beforeCheckIn === true) {
        // Explicitly placed in a pre-check-in free-time window
        preCheckInPlaces.push(p);
        return;
      }
      if (p.beforeCheckIn === false || p.afterCheckOut === true) {
        postCheckInPlaces.push(p);
        return;
      }

      const targetStart = getTargetStartTime(p);
      const targetMin = targetStart ? timeToMinutes(targetStart) : null;

      if (targetMin !== null && targetMin < effectiveCheckInMin) {
        // Explicit time before hotel check-in (e.g. 9:00 AM event when check-in is 2:00 PM)
        preCheckInPlaces.push(p);
      } else if (
        !travelToHotelFirst &&
        (decision === 'attend_before_checkin' || hotelCtx.exploreBeforeCheckIn) &&
        targetMin === null &&
        p.preferredTimeOfDay === 'morning'
      ) {
        preCheckInPlaces.push(p);
      } else if (
        !travelToHotelFirst &&
        !hasArrivalToday &&
        targetMin === null &&
        p.preferredTimeOfDay === 'morning'
      ) {
        preCheckInPlaces.push(p);
      } else {
        postCheckInPlaces.push(p);
      }
    });
  } else {
    postCheckInPlaces.push(...orderedPlaces);
  }

  // Also check if there are fixed blocked periods before check-in
  const preCheckInBlocked = hotelCtx.hasCheckInToday
    ? filteredDayBlocked.filter(
        (bp) =>
          bp.type !== 'hotel_break' &&
          timeToMinutes(bp.startTime) < effectiveCheckInMin
      )
    : [];
  const postCheckInBlocked = hotelCtx.hasCheckInToday
    ? filteredDayBlocked.filter(
        (bp) =>
          bp.type === 'hotel_break' ||
          timeToMinutes(bp.startTime) >= effectiveCheckInMin
      )
    : [...filteredDayBlocked];

  // If checking out today without a same-day check-in, partition morning pre-checkout vs post-checkout activities
  const preCheckOutPlaces: Place[] = [];
  const postCheckOutPlaces: Place[] = [];
  const preCheckOutBlocked: BlockedPeriod[] = [];
  const postCheckOutBlocked: BlockedPeriod[] = [];

  if (hasCheckOutToday && !hotelCtx.hasCheckInToday) {
    postCheckInPlaces.forEach((p) => {
      if (p.afterCheckOut === true) {
        postCheckOutPlaces.push(p);
        return;
      }
      if (p.afterCheckOut === false) {
        preCheckOutPlaces.push(p);
        return;
      }
      const t = getTargetStartTime(p);
      const tMin = t ? timeToMinutes(t) : null;
      if (tMin !== null) {
        if (tMin < checkOutStartMin) preCheckOutPlaces.push(p);
        else postCheckOutPlaces.push(p);
      } else if (p.preferredTimeOfDay === 'morning' && checkOutStartMin > 9 * 60 + 30) {
        preCheckOutPlaces.push(p);
      } else {
        postCheckOutPlaces.push(p);
      }
    });

    postCheckInBlocked.forEach((bp) => {
      if (bp.type === 'hotel_break') return; // Never schedule a midday hotel room break after checking out
      if (timeToMinutes(bp.startTime) < checkOutStartMin) preCheckOutBlocked.push(bp);
      else postCheckOutBlocked.push(bp);
    });
  }

  // Check if there are ambiguous flexible events before check-in that need a user decision.
  // Timed tickets / hard-fixed / specific-start events before an UNLOCKED check-in are prioritized automatically
  // (check-in is treated as a lower-bound constraint and adjusts afterward without a false conflict prompt).
  const nonCheckOutPreBlocked = preCheckInBlocked.filter((bp) => bp.type !== 'check_out');
  const decisionPrePlaces = preCheckInPlaces.filter((p) => !p.beforeCheckIn);
  const hasEventsBeforeCheckIn =
    hotelCtx.hasCheckInToday && (decisionPrePlaces.length > 0 || nonCheckOutPreBlocked.length > 0);
  const hasAmbiguousFlexiblePreEvent = decisionPrePlaces.some(
    (p) => !isHardFixedPlace(p) && !p.hasSpecificStartTime
  );
  const needsPreCheckInDecisionPrompt =
    hasEventsBeforeCheckIn &&
    !logistics?.preCheckInDecision &&
    (hotelCtx.checkInIsUserLocked || (!hotelCtx.exploreBeforeCheckIn && hasAmbiguousFlexiblePreEvent));

  if (needsPreCheckInDecisionPrompt) {
    const firstPrePlace = decisionPrePlaces[0];
    const firstPreBlocked = nonCheckOutPreBlocked[0];
    const evName = firstPrePlace?.name || firstPreBlocked?.title || 'Event';
    const evTime =
      (firstPrePlace && getTargetStartTime(firstPrePlace)) ||
      firstPreBlocked?.startTime ||
      'Morning';
    const isFixed = Boolean(
      (firstPrePlace && (isHardFixedPlace(firstPrePlace) || firstPrePlace.hasSpecificStartTime)) ||
        firstPreBlocked
    );

    conflicts.push({
      id: `pre-checkin-decision-day-${dayNumber}`,
      severity: 'warning',
      type: 'before_checkin',
      title: 'Your event starts before your hotel check-in time. How would you like to plan your day?',
      description: `"${evName}" (${
        evTime === 'Morning' ? 'Morning' : formatTime12(evTime)
      }) is before ${hotelCtx.checkInHotel?.name || 'hotel'} check-in at ${formatTime12(
        hotelCtx.earliestCheckInStr
      )}. Wayfarer will not silently move your check-in earlier. Choose Option A (attend before check-in with luggage), Option B (check into hotel first), or Option C (reschedule/remove).`,
      relatedPlaceIds: firstPrePlace ? [firstPrePlace.id] : [],
      requiresUserDecision: true,
      decisionPrompt: {
        question: 'Your event starts before your hotel check-in time. How would you like to plan your day?',
        promptKind: 'pre_checkin_event',
        eventTime: evTime,
        checkInTime: hotelCtx.earliestCheckInStr,
        isFixedEvent: isFixed,
      },
    });
  }

  // If user selected Option B (Check into hotel first), move flexible pre-check-in places after check-in,
  // and flag fixed events before check-in as impossible after check-in!
  const effectivePrePlaces: Place[] = [];
  const effectivePostPlaces: Place[] = [...postCheckInPlaces];

  if (hotelCtx.hasCheckInToday && logistics?.preCheckInDecision === 'check_in_first') {
    for (const p of preCheckInPlaces) {
      const targetStart = getTargetStartTime(p);
      if (targetStart && (isHardFixedPlace(p) || p.hasSpecificStartTime)) {
        // Keep a warning stop or conflict: cannot attend fixed 9:00 AM event after 2:00 PM check-in!
        conflicts.push({
          id: `after-checkin-impossible-${p.id}`,
          severity: 'critical',
          type: 'before_checkin',
          title: `Cannot Attend "${p.name}" After ${formatTime12(hotelCtx.earliestCheckInStr)} Check-In`,
          description: `"${p.name}" has a fixed start at ${formatTime12(
            targetStart
          )}, which occurs before your hotel check-in at ${formatTime12(
            hotelCtx.earliestCheckInStr
          )}. It cannot be attended afterward unless another session is available. Reschedule or move it to another day.`,
          relatedPlaceIds: [p.id],
          suggestedAction: {
            label: `Move to Day ${dayNumber < tripConfig.numDays ? dayNumber + 1 : 2}`,
            actionType: 'move_day',
            targetPlaceId: p.id,
            targetDay: dayNumber < tripConfig.numDays ? dayNumber + 1 : 2,
          },
        });
      } else {
        // Flexible place moves cleanly after check-in & freshen-up!
        effectivePostPlaces.unshift(p);
      }
    }
  } else {
    effectivePrePlaces.push(...preCheckInPlaces);
  }

  // Establish Starting Point & Start Time for Day N
  let currentMinutes = 0;
  let currentLat = 0;
  let currentLng = 0;
  let currentName = '';
  let currentStopId = '';

  if (hasArrivalToday && arrivalLocation) {
    // 1. Arrival / Flight Stop
    scheduledStops.push(
      stampStopISO({
        id: `arrival-day-${dayNumber}`,
        kind: 'arrival',
        constraintType: 'hard_fixed',
        title:
          arrivalMode === 'flight'
            ? `Flight Arrival: ${arrivalLocation.name}`
            : arrivalMode === 'train'
            ? `Train Arrival: ${arrivalLocation.name}`
            : `Arrival: ${arrivalLocation.name}`,
        subtitle: `${arrivalMode?.toUpperCase()} arrival · Hard-fixed`,
        category: arrivalMode,
        lat: arrivalLocation.lat,
        lng: arrivalLocation.lng,
        arrivalTime: arrivalTimeStr!,
        departureTime: arrivalTimeStr!,
        durationMinutes: 0,
        conflicts: [],
        routeValid: true,
        scheduleFeasible: true,
      })
    );

    // 2. Arrival Processing & Baggage Claim Stop (blocked from attractions)
    if (arrivalProcMin > 0) {
      scheduledStops.push(
        stampStopISO({
          id: `arrival-proc-day-${dayNumber}`,
          kind: 'arrival_processing',
          constraintType: 'hard_fixed',
          title:
            arrivalMode === 'flight'
              ? 'Airport Procedures, Immigration & Baggage Collection'
              : 'Station Exit & Baggage Collection',
          subtitle: `Protected ${formatDuration(arrivalProcMin)} arrival buffer`,
          category: 'arrival_processing',
          lat: arrivalLocation.lat,
          lng: arrivalLocation.lng,
          arrivalTime: arrivalTimeStr!,
          departureTime: minutesToTime(readyAfterArrivalMin),
          durationMinutes: arrivalProcMin,
          conflicts: [],
          routeValid: true,
          scheduleFeasible: true,
        })
      );
    }

    currentMinutes = readyAfterArrivalMin;
    currentLat = arrivalLocation.lat;
    currentLng = arrivalLocation.lng;
    currentName = arrivalLocation.name;
    currentStopId = arrivalProcMin > 0 ? `arrival-proc-day-${dayNumber}` : `arrival-day-${dayNumber}`;
  } else {
    // Normal Day Start (no arrival flight/train today)
    const configuredDayStart =
      tripConfig.dayStartTimes?.[dayNumber] || tripConfig.dailyStartTime || '09:00';
    let startMinutes = timeToMinutes(configuredDayStart);

    // Check if an early activity needs an earlier departure from starting point
    // (Note: NEVER adjusts hotel check-in time!)
    const allTodayPlaces = [...effectivePrePlaces, ...effectivePostPlaces];
    const firstPreWithTarget = effectivePrePlaces.find((p) => Boolean(getTargetStartTime(p)));
    const firstWithTarget = firstPreWithTarget || allTodayPlaces.find((p) => Boolean(getTargetStartTime(p)));
    const startPoint =
      hotelCtx.hasCheckInToday && logistics?.arrivalLocation
        ? logistics.arrivalLocation
        : tripConfig.dailyStartLocation && !tripConfig.dailyStartLocation.useHotel
        ? tripConfig.dailyStartLocation
        : hotelCtx.morningHotel || tripConfig.hotel;

    if (firstWithTarget && (!hotelCtx.hasCheckInToday || firstPreWithTarget)) {
      const targetStartTime = getTargetStartTime(firstWithTarget)!;
      const targetStartMin = timeToMinutes(targetStartTime);
      const pIdx = allTodayPlaces.indexOf(firstWithTarget);
      if (pIdx > 0 && targetStartMin <= 9 * 60 && effectivePrePlaces.length === 0) {
        effectivePostPlaces.splice(effectivePostPlaces.indexOf(firstWithTarget), 1);
        effectivePostPlaces.unshift(firstWithTarget);
      }

      const firstDest =
        effectivePrePlaces[0] || effectivePostPlaces[0] || firstWithTarget;
      let extraLuggageChainMin = 0;
      const lugOpt = logistics?.hasLuggage !== false ? logistics?.luggageHandling : undefined;
      let chainFromPoint = startPoint;

      const prefMode: TransportMode = tripConfig.preferences.defaultTransportMode || 'walking';

      if (lugOpt === 'hotel_drop' && hotelCtx.checkInHotel) {
        const dropDur = logistics?.luggageDropOffDurationMin ?? 15;
        let toHotelMin = 0;
        if (isValidCoordinate(startPoint.lat, startPoint.lng) && isValidCoordinate(hotelCtx.checkInHotel.lat, hotelCtx.checkInHotel.lng)) {
          const d = haversineDistance(startPoint.lat, startPoint.lng, hotelCtx.checkInHotel.lat, hotelCtx.checkInHotel.lng);
          if (d >= 0.05) {
            const alts = computeLegAlternatives(d);
            toHotelMin = alts[prefMode]?.durationMinutes ?? alts.walking.durationMinutes;
          }
        }
        extraLuggageChainMin = toHotelMin + dropDur;
        chainFromPoint = hotelCtx.checkInHotel;
      } else if (lugOpt === 'storage_service') {
        const dropDur = logistics?.luggageDropOffDurationMin ?? 15;
        const stLoc = logistics?.luggageStorageLocation;
        let toStorageMin = 0;
        if (stLoc && isValidCoordinate(startPoint.lat, startPoint.lng) && isValidCoordinate(stLoc.lat, stLoc.lng)) {
          const d = haversineDistance(startPoint.lat, startPoint.lng, stLoc.lat, stLoc.lng);
          if (d >= 0.05) {
            const alts = computeLegAlternatives(d);
            toStorageMin = alts[prefMode]?.durationMinutes ?? alts.walking.durationMinutes;
          }
          chainFromPoint = stLoc;
        }
        extraLuggageChainMin = toStorageMin + dropDur;
      }

      const hasValidCoords =
        isValidCoordinate(chainFromPoint.lat, chainFromPoint.lng) &&
        isValidCoordinate(firstDest.lat, firstDest.lng);

      let transportMin = 0;
      if (hasValidCoords) {
        const rawDist = haversineDistance(
          chainFromPoint.lat,
          chainFromPoint.lng,
          firstDest.lat,
          firstDest.lng
        );
        if (rawDist >= 0.05) {
          const alts = computeLegAlternatives(rawDist);
          const legKey = `hotel-start-day-${dayNumber}->${firstDest.id}`;
          const mode = customLegModeOverrides[legKey] || prefMode;
          transportMin = alts[mode]?.durationMinutes || 10;
        }
      }

      const neededDeptMin = Math.max(0, targetStartMin - transportMin - extraLuggageChainMin);
      if (neededDeptMin < startMinutes || firstWithTarget.hasSpecificStartTime) {
        startMinutes = neededDeptMin;
      }
    }

    // Check if Day 1 starts directly with Check-In (no pre-check-in places, no arrival flight)
    const startsDirectlyWithCheckIn = Boolean(
      hotelCtx.hasCheckInToday &&
        effectivePrePlaces.length === 0 &&
        preCheckInBlocked.length === 0
    );

    // Check if Checkout Day starts directly with Hotel Checkout (no morning pre-checkout activities)
    const startsDirectlyWithCheckOut = Boolean(
      !hotelCtx.hasCheckInToday &&
        hasCheckOutToday &&
        checkOutHotelPoint &&
        preCheckOutPlaces.length === 0 &&
        preCheckOutBlocked.length === 0
    );

    if (startsDirectlyWithCheckIn) {
      startMinutes = effectiveCheckInMin;
    } else if (startsDirectlyWithCheckOut && checkOutHotelPoint) {
      startMinutes = checkOutStartMin;
      currentMinutes = checkOutStartMin;
      currentLat = checkOutHotelPoint.lat;
      currentLng = checkOutHotelPoint.lng;
      currentName = checkOutHotelPoint.name;
      currentStopId = `check-out-day-${dayNumber}`;
    } else {
      const startLabel = hotelCtx.hasCheckInToday
        ? `Start Day (Before Check-In): ${startPoint.name}`
        : `Depart: ${startPoint.name}`;
      scheduledStops.push(
        stampStopISO({
          id: `hotel-start-day-${dayNumber}`,
          kind: 'hotel_start',
          constraintType: 'user_planned',
          title: startLabel,
          lat: startPoint.lat,
          lng: startPoint.lng,
          arrivalTime: minutesToTime(startMinutes),
          departureTime: minutesToTime(startMinutes),
          durationMinutes: 0,
          conflicts: [],
          routeValid: isValidCoordinate(startPoint.lat, startPoint.lng),
          scheduleFeasible: true,
        })
      );
      currentMinutes = startMinutes;
      currentLat = startPoint.lat;
      currentLng = startPoint.lng;
      currentName = startPoint.name;
      currentStopId = `hotel-start-day-${dayNumber}`;
    }
  }

  // Helper to schedule a Place (used for both pre-check-in and post-check-in)
  const schedulePlaceStop = (place: Place, allowBeforeCheckIn: boolean) => {
    const isSameAsPrev = isSameLocationCoords(currentLat, currentLng, place.lat, place.lng);
    const leg = isSameAsPrev
      ? undefined
      : buildLeg(
          currentStopId,
          currentName,
          currentLat,
          currentLng,
          place.id,
          place.name,
          place.lat,
          place.lng,
          currentMinutes
        );
    const legDur = leg && leg.hasValidCoordinates !== false ? leg.durationMinutes : 0;
    const legValid = leg ? leg.hasValidCoordinates !== false : true;

    let arrivalAtPlace = currentMinutes + legDur;
    const stopConflicts: Conflict[] = [];
    let stopFeasible = true;
    let skipFromChain = false;
    const targetStartTime = getTargetStartTime(place);

    if (targetStartTime) {
      const targetStartMin = timeToMinutes(targetStartTime);

      // 1. Check Arrival / Flight Impossibility! (Requirement #3 & #6)
      if (hasArrivalToday && targetStartMin < readyAfterArrivalMin + legDur) {
        const msg = `Scheduling conflict: Your ${arrivalMode} arrives at ${formatTime12(
          arrivalTimeStr!
        )}${
          arrivalProcMin > 0
            ? ` (ready to exit at ${formatTime12(minutesToTime(readyAfterArrivalMin))})`
            : ''
        }, but "${place.name}" starts at ${formatTime12(
          targetStartTime
        )}. Choose another event time or move the event to another day.`;

        const conflict: Conflict = {
          id: `before-arrival-${place.id}`,
          severity: 'critical',
          type: 'before_arrival',
          title: `Impossible Timing: "${place.name}" Starts Before ${arrivalMode === 'flight' ? 'Flight' : 'Arrival'}`,
          description: msg,
          relatedPlaceIds: [place.id],
          requiresUserDecision: true,
          decisionPrompt: {
            question: msg,
            promptKind: 'arrival_impossible',
            eventTime: targetStartTime,
            arrivalTime: arrivalTimeStr,
            isFixedEvent: isHardFixedPlace(place) || Boolean(place.hasSpecificStartTime),
          },
          suggestedAction: {
            label: `Move to Day ${dayNumber < tripConfig.numDays ? dayNumber + 1 : 2}`,
            actionType: 'move_day',
            targetPlaceId: place.id,
            targetDay: dayNumber < tripConfig.numDays ? dayNumber + 1 : 2,
          },
        };
        stopConflicts.push(conflict);
        conflicts.push(conflict);
        stopFeasible = false;
        skipFromChain = true;
        // Preserve the user's fixed time on the card so we never silently shift it,
        // while flagging it impossible / unfeasible.
        arrivalAtPlace = targetStartMin;
      } else {
        // Regular day departure precedence check (only when starting from hotel, not pre-check-in)
        const dayBaselineStart =
          tripConfig.dayStartTimes?.[dayNumber] || tripConfig.dailyStartTime || '09:00';
        const baselineMin = timeToMinutes(dayBaselineStart);

        if (!hotelCtx.hasCheckInToday && !hasArrivalToday && targetStartMin < baselineMin) {
          const neededDeptMin = Math.max(0, targetStartMin - legDur);
          const neededDeptTime = minutesToTime(neededDeptMin);
          const earliestPossibleStart = minutesToTime(baselineMin + legDur);

          const conflict: Conflict = {
            id: `precedence-${place.id}`,
            severity: 'critical',
            type: 'departure_precedence',
            title: `Timing Conflict: ${place.name} cannot start at ${formatTime12(targetStartTime)}`,
            description: `${place.name} is scheduled to start at ${formatTime12(
              targetStartTime
            )}, but hotel departure for Day ${dayNumber} is at ${formatTime12(
              dayBaselineStart
            )}. Either advance hotel departure to ${formatTime12(
              neededDeptTime
            )} or start after ${formatTime12(earliestPossibleStart)}.`,
            relatedPlaceIds: [place.id],
            suggestedAction: {
              label: `Depart Hotel at ${formatTime12(neededDeptTime)} (Timing Logical)`,
              actionType: 'adjust_hotel_departure',
              targetPlaceId: place.id,
              targetDay: dayNumber,
              newDepartureTime: neededDeptTime,
              newPlaceStartTime: earliestPossibleStart,
            },
          };
          stopConflicts.push(conflict);
          conflicts.push(conflict);
        }

        if (arrivalAtPlace < targetStartMin) {
          // Expose any open free-time gap before needing to travel to this target-start place
          maybePushAvailableTime({
            slotKey: `before-place-${place.id}`,
            prevStopId: currentStopId,
            prevName: currentName,
            prevLat: currentLat,
            prevLng: currentLng,
            prevEndMin: currentMinutes,
            nextStopId: place.id,
            nextTitle: place.name,
            nextLat: place.lat,
            nextLng: place.lng,
            nextStartMin: targetStartMin,
            isBeforeCheckIn: allowBeforeCheckIn,
            precomputedLegToNext: leg,
          });
          arrivalAtPlace = targetStartMin;
        } else if (
          arrivalAtPlace >
          (isHardFixedPlace(place) ? targetStartMin : targetStartMin + 15)
        ) {
          const deficit = arrivalAtPlace - targetStartMin;
          const conflict: Conflict = {
            id: `deficit-ticket-${place.id}`,
            severity: 'critical',
            type: 'travel_deficit',
            title: `Late for Fixed/Target Start: ${place.name}`,
            description: `Estimated arrival at ${formatTime12(
              minutesToTime(arrivalAtPlace)
            )} is ${deficit} mins after your ${formatTime12(targetStartTime)} start time.`,
            relatedPlaceIds: [place.id],
            suggestedAction: {
              label: 'Switch transport mode to Taxi',
              actionType: 'switch_mode',
              targetPlaceId: currentStopId,
              targetMode: 'taxi',
            },
          };
          stopConflicts.push(conflict);
          conflicts.push(conflict);
          stopFeasible = false;
        }
      }
    }

    const departAtPlace = arrivalAtPlace + place.expectedDurationMin;

    // Check if pre-check-in activity (plus required travel back to hotel) violates either:
    // 1) a user-locked check-in time, OR
    // 2) an explicit hotel latest check-in deadline (if specified).
    // When check-in is unlocked and within latest deadline, earliestCheckInTime is a lower bound so check-in automatically shifts afterward without conflict.
    if (allowBeforeCheckIn && hotelCtx.hasCheckInToday && hotelCtx.checkInHotel && !skipFromChain) {
      const ch = hotelCtx.checkInHotel;
      const isPlaceAtHotel =
        isValidCoordinate(place.lat, place.lng) &&
        isValidCoordinate(ch.lat, ch.lng) &&
        haversineDistance(place.lat, place.lng, ch.lat, ch.lng) < 0.05;
      const returnLegFromPlace = isPlaceAtHotel
        ? undefined
        : buildLeg(
            place.id,
            place.name,
            place.lat,
            place.lng,
            `hotel-checkin-day-${dayNumber}`,
            ch.name,
            ch.lat,
            ch.lng,
            departAtPlace
          );
      const returnDriveMin =
        returnLegFromPlace && returnLegFromPlace.hasValidCoordinates !== false
          ? returnLegFromPlace.durationMinutes
          : 0;
      const backAtHotelMin = departAtPlace + returnDriveMin;

      if (hotelCtx.checkInIsUserLocked && backAtHotelMin > effectiveCheckInMin) {
        const overrunMin = backAtHotelMin - effectiveCheckInMin;
        const shortenedDur = place.expectedDurationMin - overrunMin;
        const checkInFormatted = formatTime12(minutesToTime(effectiveCheckInMin));
        const conflict: Conflict = {
          id: `overlap-checkin-${place.id}`,
          severity: 'critical',
          type: 'overlap_fixed',
          title: `Scheduling conflict: This activity misses your locked ${checkInFormatted} hotel check-in.`,
          description: `"${place.name}" ends at ${formatTime12(minutesToTime(departAtPlace))}${
            returnDriveMin > 0 ? ` (+ ${formatDuration(returnDriveMin)} travel back to ${ch.name})` : ''
          }, missing your user-locked ${checkInFormatted} hotel check-in by ${overrunMin} mins. Unlock check-in auto-adjustment, shorten the activity, move it after check-in, or move it to another day.`,
          relatedPlaceIds: [place.id],
          suggestedAction: isHardFixedPlace(place)
            ? {
                label: `Allow Auto-Adjusted Check-In (${formatTime12(minutesToTime(backAtHotelMin))})`,
                actionType: 'unlock_auto_checkin',
                targetDay: dayNumber,
              }
            : shortenedDur >= 15
            ? {
                label: `Shorten Activity to ${formatDuration(shortenedDur)}`,
                actionType: 'shorten_place_duration',
                targetPlaceId: place.id,
                newDurationMin: shortenedDur,
              }
            : {
                label: 'Move Activity After Check-In',
                actionType: 'move_after_checkin',
                targetPlaceId: place.id,
              },
        };
        stopConflicts.push(conflict);
        conflicts.push(conflict);
        stopFeasible = false;
      } else if (
        hotelCtx.latestCheckInMin !== undefined &&
        backAtHotelMin > hotelCtx.latestCheckInMin
      ) {
        const overrunMin = backAtHotelMin - hotelCtx.latestCheckInMin;
        const deadlineFormatted = formatTime12(hotelCtx.latestCheckInStr!);
        const shortenedDur = place.expectedDurationMin - overrunMin;
        const conflict: Conflict = {
          id: `overlap-checkin-deadline-${place.id}`,
          severity: 'critical',
          type: 'check_in_constraint',
          title: `Exceeds Hotel's ${deadlineFormatted} Latest Check-In Deadline`,
          description: `"${place.name}" ends at ${formatTime12(minutesToTime(departAtPlace))}${
            returnDriveMin > 0 ? ` (+ ${formatDuration(returnDriveMin)} travel to ${ch.name})` : ''
          }, arriving ${overrunMin} mins after the hotel's latest permitted check-in (${deadlineFormatted}).`,
          relatedPlaceIds: [place.id],
          suggestedAction:
            shortenedDur >= 15
              ? {
                  label: `Shorten Activity to ${formatDuration(shortenedDur)}`,
                  actionType: 'shorten_place_duration',
                  targetPlaceId: place.id,
                  newDurationMin: shortenedDur,
                }
              : {
                  label: `Move to Day ${dayNumber < tripConfig.numDays ? dayNumber + 1 : 2}`,
                  actionType: 'move_day',
                  targetPlaceId: place.id,
                  targetDay: dayNumber < tripConfig.numDays ? dayNumber + 1 : 2,
                },
        };
        stopConflicts.push(conflict);
        conflicts.push(conflict);
        stopFeasible = false;
      }
    }

    // Operating hours check (full calendar date-time comparison, overnight intervals, closed weekdays & weekly schedules)
    const hoursEval = evaluateOperatingHours({
      openHours: place.openHours,
      isOpen24Hours: place.isOpen24Hours,
      visitDateISO: dateISO,
      visitStartMin: arrivalAtPlace,
      visitEndMin: departAtPlace,
      timeZone: timezone,
    });

    if (!hoursEval.isValid && hoursEval.status !== 'unverified') {
      if (hoursEval.status === 'before_opening' && hoursEval.relevantSession) {
        const waitMin = hoursEval.waitMinutes ?? 1;
        const conflict: Conflict = {
          id: `early-${place.id}`,
          severity: 'warning',
          type: 'operating_hours',
          title: `Arriving Before Opening: ${place.name}`,
          description: `Opens at ${formatTime12(hoursEval.relevantSession.openTime)}. Arrival is ${waitMin} mins early (${formatTime12(minutesToTime(arrivalAtPlace))}).`,
          relatedPlaceIds: [place.id],
        };
        stopConflicts.push(conflict);
        conflicts.push(conflict);
      } else if (hoursEval.status === 'closed_day') {
        const recommendedDay = findBestAlternativeOpenDay(
          place,
          dayNumber,
          tripConfig,
          arrivalAtPlace,
          departAtPlace,
          timezone
        );
        const weekdayLabel = hoursEval.closedWeekdayName || 'this day';
        const conflict: Conflict = {
          id: `close-${place.id}`,
          severity: 'critical',
          type: 'operating_hours',
          title: `Closed on ${weekdayLabel}: ${place.name}`,
          description: recommendedDay
            ? `${place.name} is closed on ${weekdayLabel}. Consider moving it to Day ${recommendedDay}.`
            : `${place.name} is closed on ${weekdayLabel} during your trip schedule.`,
          relatedPlaceIds: [place.id],
          suggestedAction: recommendedDay
            ? {
                label: `Move to Day ${recommendedDay} (Open)`,
                actionType: 'move_day',
                targetPlaceId: place.id,
                targetDay: recommendedDay,
              }
            : undefined,
        };
        stopConflicts.push(conflict);
        conflicts.push(conflict);
      } else if (
        (hoursEval.status === 'closes_before_visit_ends' || hoursEval.status === 'after_closing') &&
        hoursEval.relevantSession
      ) {
        const session = hoursEval.relevantSession;
        const closingLabel = formatClosingTimeLabel(session.closeTime, session.isOvernight);
        const recommendedDay = findBestAlternativeOpenDay(
          place,
          dayNumber,
          tripConfig,
          arrivalAtPlace,
          departAtPlace,
          timezone
        );
        const overtimeMin = hoursEval.overtimeMinutes ?? 1;
        const isArrivingAfter = hoursEval.status === 'after_closing';

        const desc = isArrivingAfter
          ? `${place.name} closes at ${closingLabel}, but current schedule arrives at ${formatTime12(
              minutesToTime(arrivalAtPlace)
            )}.${recommendedDay ? ` Consider moving to Day ${recommendedDay}.` : ''}`
          : `${place.name} closes at ${closingLabel}, but your ${formatDuration(
              place.expectedDurationMin
            )} visit ends at ${formatTime12(
              minutesToTime(departAtPlace)
            )} (${overtimeMin} mins past closing).`;

        const conflict: Conflict = {
          id: `close-${place.id}`,
          severity: 'critical',
          type: 'operating_hours',
          title: `Closing Time Conflict: ${place.name} closes at ${closingLabel}`,
          description: desc,
          relatedPlaceIds: [place.id],
          suggestedAction: recommendedDay
            ? {
                label: `Move to Day ${recommendedDay} (Fits before closing)`,
                actionType: 'move_day',
                targetPlaceId: place.id,
                targetDay: recommendedDay,
              }
            : undefined,
        };
        stopConflicts.push(conflict);
        conflicts.push(conflict);
      }
    }

    // Outlier check
    const isOutlier = outlierSet.has(place.id);
    let outlierDetourKm = 0;
    let outlierDetourMin = 0;
    if (isOutlier) {
      const corePlaces = assignedPlaces.filter((p) => !outlierSet.has(p.id));
      const detourInfo = calculateOutlierDetour(place, corePlaces, hotelCtx.tonightHotel);
      outlierDetourKm = detourInfo.detourKm;
      outlierDetourMin = detourInfo.detourMin;

      const conflict: Conflict = {
        id: `outlier-${place.id}`,
        severity: place.priority === 'optional' ? 'warning' : 'info',
        type: 'outlier_detour',
        title: `Isolated Detour: ${place.name}`,
        description: detourInfo.explanation,
        relatedPlaceIds: [place.id],
        suggestedAction:
          place.priority === 'optional'
            ? {
                label: 'Remove optional stop or move to dedicated day',
                actionType: 'remove_stop',
                targetPlaceId: place.id,
              }
            : {
                label: 'Treat as separate half-day excursion',
                actionType: 'separate_excursion',
                targetPlaceId: place.id,
              },
      };
      stopConflicts.push(conflict);
      conflicts.push(conflict);
    }

    const constraintType: ConstraintType = isHardFixedPlace(place)
      ? 'hard_fixed'
      : 'user_planned';

    scheduledStops.push(
      stampStopISO(
        {
          id: place.id,
          kind: 'place',
          constraintType,
          title: place.name,
          category: place.category,
          place,
          lat: place.lat,
          lng: place.lng,
          arrivalTime: minutesToTime(arrivalAtPlace),
          departureTime: minutesToTime(departAtPlace),
          durationMinutes: place.expectedDurationMin,
          legBefore: leg,
          conflicts: stopConflicts,
          routeValid: legValid,
          scheduleFeasible: stopFeasible,
          isOutlier,
          outlierDetourKm,
          outlierDetourMin,
        },
        arrivalAtPlace,
        departAtPlace
      )
    );

    if (!skipFromChain) {
      currentMinutes = departAtPlace;
      currentLat = place.lat;
      currentLng = place.lng;
      currentName = place.name;
      currentStopId = place.id;
    }
  };

  // =========================================================================
  // PRE-CHECK-IN PHASE (Luggage Drop-Off, Free Time, & Events BEFORE Check-In)
  // =========================================================================
  const hasAnyPreCheckInActivity =
    effectivePrePlaces.length > 0 || preCheckInBlocked.length > 0;
  const hasNonCheckOutPreActivity =
    effectivePrePlaces.length > 0 || nonCheckOutPreBlocked.length > 0;

  let hotelOrStorageDropDone = false;
  let storageRetrievalNeeded = false;
  const lugOption = logistics?.luggageHandling;
  const hasLuggage =
    logistics?.hasLuggage !== undefined ? logistics.hasLuggage : hasArrivalToday;

  // Step 1: If traveler arrives today and goes to the hotel before activities (or waits for check-in),
  // schedule ONLY a short standalone luggage drop-off (never stretched until check-in!)
  if (
    hotelCtx.hasCheckInToday &&
    hotelCtx.checkInHotel &&
    hasArrivalToday &&
    logistics?.travelToHotelBeforeActivities !== false
  ) {
    const ch = hotelCtx.checkInHotel;
    const isSameArrivalToHotel = isSameLocationCoords(currentLat, currentLng, ch.lat, ch.lng);
    const legToHotelArrival = isSameArrivalToHotel
      ? undefined
      : buildLeg(
          currentStopId,
          currentName,
          currentLat,
          currentLng,
          `luggage-drop-day-${dayNumber}`,
          `${ch.name} (Bag Drop)`,
          ch.lat,
          ch.lng,
          currentMinutes
        );
    const hotelArrMin =
      currentMinutes +
      (legToHotelArrival && legToHotelArrival.hasValidCoordinates !== false
        ? legToHotelArrival.durationMinutes
        : 0);

    // Only do early luggage drop-off if arriving BEFORE earliest permitted check-in
    // AND traveler actually has luggage that needs dropping off
    if (hotelArrMin < effectiveCheckInMin) {
      if (hasLuggage && lugOption === 'storage_service') {
        const storageLoc = logistics?.luggageStorageLocation || {
          name: 'Luggage Storage Service',
          address: tripConfig.destination,
          lat: 0,
          lng: 0,
        };
        const dropDur = logistics?.luggageDropOffDurationMin ?? 15;
        const legToStorage = buildLeg(
          currentStopId,
          currentName,
          currentLat,
          currentLng,
          `luggage-drop-day-${dayNumber}`,
          storageLoc.name || 'Luggage Storage Service',
          storageLoc.lat,
          storageLoc.lng,
          currentMinutes
        );
        const dropStart = currentMinutes + legToStorage.durationMinutes;
        const dropEnd = Math.min(effectiveCheckInMin, dropStart + dropDur);

        scheduledStops.push(
          stampStopISO({
            id: `luggage-drop-day-${dayNumber}`,
            kind: 'luggage_drop',
            constraintType: 'user_planned',
            title: `Luggage Drop-Off: ${storageLoc.name || 'Luggage Storage'}`,
            subtitle: storageLoc.address || `Short ${formatDuration(dropEnd - dropStart)} drop-off before exploring`,
            category: 'luggage',
            lat: storageLoc.lat,
            lng: storageLoc.lng,
            arrivalTime: minutesToTime(dropStart),
            departureTime: minutesToTime(dropEnd),
            durationMinutes: Math.max(1, dropEnd - dropStart),
            legBefore: legToStorage,
            conflicts: [],
            routeValid: legToStorage.hasValidCoordinates !== false,
            scheduleFeasible: true,
          })
        );

        currentMinutes = dropEnd;
        currentLat = storageLoc.lat;
        currentLng = storageLoc.lng;
        currentName = storageLoc.name || 'Luggage Storage';
        currentStopId = `luggage-drop-day-${dayNumber}`;
        hotelOrStorageDropDone = true;
        storageRetrievalNeeded = true;
      } else if (
        hasLuggage &&
        lugOption !== 'no_luggage' &&
        lugOption !== 'carry_along'
      ) {
        const dropDur = logistics?.luggageDropOffDurationMin ?? 15;
        const dropStart = hotelArrMin;
        const dropEnd = Math.min(effectiveCheckInMin, dropStart + dropDur);
        const actualDropDur = Math.max(0, dropEnd - dropStart);

        if (actualDropDur > 0) {
          const dropConflicts: Conflict[] = [];
          if (lugOption === 'hotel_drop' && !hotelCtx.acceptsEarlyLuggageStorage) {
            const c: Conflict = {
              id: `early-bag-unconfirmed-${dayNumber}`,
              severity: 'warning',
              type: 'luggage_required',
              title: `Confirm Early Luggage Storage at ${ch.name}`,
              description: `Do not assume ${ch.name} accepts early luggage storage before ${formatTime12(
                hotelCtx.earliestCheckInStr
              )}. Confirm with the front desk or choose a luggage storage service.`,
              relatedPlaceIds: [],
            };
            dropConflicts.push(c);
            conflicts.push(c);
          }

          scheduledStops.push(
            stampStopISO({
              id: `luggage-drop-day-${dayNumber}`,
              kind: 'luggage_drop',
              constraintType: 'user_planned',
              title: `Luggage Drop-Off (${ch.name})`,
              subtitle: hotelCtx.acceptsEarlyLuggageStorage
                ? `Short ${formatDuration(actualDropDur)} bag drop · Early storage confirmed`
                : `Short ${formatDuration(actualDropDur)} bag drop · Check-in opens ${formatTime12(
                    hotelCtx.earliestCheckInStr
                  )}`,
              category: 'luggage',
              lat: ch.lat,
              lng: ch.lng,
              arrivalTime: minutesToTime(dropStart),
              departureTime: minutesToTime(dropEnd),
              durationMinutes: actualDropDur,
              legBefore: legToHotelArrival,
              conflicts: dropConflicts,
              routeValid: legToHotelArrival ? legToHotelArrival.hasValidCoordinates !== false : true,
              scheduleFeasible: true,
            })
          );

          currentMinutes = dropEnd;
          currentLat = ch.lat;
          currentLng = ch.lng;
          currentName = ch.name;
          currentStopId = `luggage-drop-day-${dayNumber}`;
          hotelOrStorageDropDone = true;
        }
      }
    }
  }

  if (hotelCtx.hasCheckInToday && hasAnyPreCheckInActivity) {
    // 1. Validate / Schedule Luggage Handling if not already handled at hotel arrival
    if (
      !hotelOrStorageDropDone &&
      hasNonCheckOutPreActivity &&
      hasLuggage &&
      !lugOption &&
      !effectivePrePlaces.every((p) => p.beforeCheckIn)
    ) {
      conflicts.push({
        id: `luggage-required-day-${dayNumber}`,
        severity: 'warning',
        type: 'luggage_required',
        title: 'What would you like to do with your luggage?',
        description: `You have activities before your ${formatTime12(
          hotelCtx.earliestCheckInStr
        )} hotel check-in. Choose whether to bring luggage along, drop it at the hotel before check-in, use a luggage storage service, or confirm no luggage.`,
        relatedPlaceIds: [],
        requiresUserDecision: true,
        decisionPrompt: {
          question: 'What would you like to do with your luggage?',
          promptKind: 'luggage_handling',
        },
      });
    } else if (!hotelOrStorageDropDone && hasLuggage && lugOption === 'hotel_drop' && hotelCtx.checkInHotel) {
      const dropDur = logistics?.luggageDropOffDurationMin ?? 15;
      const isSameHotelDrop = isSameLocationCoords(
        currentLat,
        currentLng,
        hotelCtx.checkInHotel.lat,
        hotelCtx.checkInHotel.lng
      );
      const legToHotelDrop = isSameHotelDrop
        ? undefined
        : buildLeg(
            currentStopId,
            currentName,
            currentLat,
            currentLng,
            `luggage-drop-day-${dayNumber}`,
            `${hotelCtx.checkInHotel.name} (Bag Drop)`,
            hotelCtx.checkInHotel.lat,
            hotelCtx.checkInHotel.lng,
            currentMinutes
          );
      const dropStart =
        currentMinutes +
        (legToHotelDrop && legToHotelDrop.hasValidCoordinates !== false
          ? legToHotelDrop.durationMinutes
          : 0);
      if (dropStart < effectiveCheckInMin) {
        const dropEnd = Math.min(effectiveCheckInMin, dropStart + dropDur);
        const dropConflicts: Conflict[] = [];
        if (!hotelCtx.acceptsEarlyLuggageStorage) {
          const c: Conflict = {
            id: `early-bag-unconfirmed-${dayNumber}`,
            severity: 'warning',
            type: 'luggage_required',
            title: `Confirm Early Luggage Storage at ${hotelCtx.checkInHotel.name}`,
            description: `Do not assume ${hotelCtx.checkInHotel.name} accepts early luggage storage before ${formatTime12(
              hotelCtx.earliestCheckInStr
            )}. Please confirm with the front desk or select a luggage storage service.`,
            relatedPlaceIds: [],
          };
          dropConflicts.push(c);
          conflicts.push(c);
        }

        scheduledStops.push(
          stampStopISO({
            id: `luggage-drop-day-${dayNumber}`,
            kind: 'luggage_drop',
            constraintType: 'user_planned',
            title: `Luggage Drop-Off (${hotelCtx.checkInHotel.name})`,
            subtitle: hotelCtx.acceptsEarlyLuggageStorage
              ? `Short ${formatDuration(dropEnd - dropStart)} bag drop · Early storage confirmed`
              : `Short ${formatDuration(dropEnd - dropStart)} bag drop · Verify early storage with hotel`,
            category: 'luggage',
            lat: hotelCtx.checkInHotel.lat,
            lng: hotelCtx.checkInHotel.lng,
            arrivalTime: minutesToTime(dropStart),
            departureTime: minutesToTime(dropEnd),
            durationMinutes: Math.max(1, dropEnd - dropStart),
            legBefore: legToHotelDrop,
            conflicts: dropConflicts,
            routeValid: legToHotelDrop ? legToHotelDrop.hasValidCoordinates !== false : true,
            scheduleFeasible: true,
          })
        );

        currentMinutes = dropEnd;
        currentLat = hotelCtx.checkInHotel.lat;
        currentLng = hotelCtx.checkInHotel.lng;
        currentName = hotelCtx.checkInHotel.name;
        currentStopId = `luggage-drop-day-${dayNumber}`;
        hotelOrStorageDropDone = true;
      }
    } else if (!hotelOrStorageDropDone && hasLuggage && lugOption === 'storage_service') {
      const storageLoc = logistics?.luggageStorageLocation || {
        name: 'Luggage Storage Service',
        address: tripConfig.destination,
        lat: 0,
        lng: 0,
      };
      const dropDur = logistics?.luggageDropOffDurationMin ?? 15;
      const legToStorage = buildLeg(
        currentStopId,
        currentName,
        currentLat,
        currentLng,
        `luggage-drop-day-${dayNumber}`,
        storageLoc.name || 'Luggage Storage Service',
        storageLoc.lat,
        storageLoc.lng,
        currentMinutes
      );
      const dropStart = currentMinutes + legToStorage.durationMinutes;
      const dropEnd = dropStart + dropDur;

      scheduledStops.push(
        stampStopISO({
          id: `luggage-drop-day-${dayNumber}`,
          kind: 'luggage_drop',
          constraintType: 'user_planned',
          title: `Luggage Drop-Off: ${storageLoc.name || 'Luggage Storage'}`,
          subtitle: storageLoc.address || 'Luggage storage drop-off',
          category: 'luggage',
          lat: storageLoc.lat,
          lng: storageLoc.lng,
          arrivalTime: minutesToTime(dropStart),
          departureTime: minutesToTime(dropEnd),
          durationMinutes: dropDur,
          legBefore: legToStorage,
          conflicts: [],
          routeValid: legToStorage.hasValidCoordinates !== false,
          scheduleFeasible: true,
        })
      );

      currentMinutes = dropEnd;
      currentLat = storageLoc.lat;
      currentLng = storageLoc.lng;
      currentName = storageLoc.name || 'Luggage Storage';
      currentStopId = `luggage-drop-day-${dayNumber}`;
      hotelOrStorageDropDone = true;
      storageRetrievalNeeded = true;
    } else if (hasLuggage && lugOption === 'carry_along' && !logistics?.luggagePermittedAtDestination) {
      conflicts.push({
        id: `carry-luggage-warning-${dayNumber}`,
        severity: 'info',
        type: 'luggage_required',
        title: 'Confirm Large Bags Permitted at Pre-Check-In Stops',
        description:
          'You chose to carry luggage before check-in. Confirm that attractions/events allow large bags before arrival.',
        relatedPlaceIds: effectivePrePlaces.map((p) => p.id),
      });
    }

    // 2. Schedule Pre-Check-In Fixed Blocked Periods & Pre-Check-In Places
    const sortedPreBlocked = [...preCheckInBlocked].sort(
      (a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime)
    );
    const pendingPrePlaces = [...effectivePrePlaces];

    while (pendingPrePlaces.length > 0 || sortedPreBlocked.length > 0) {
      const nextB = sortedPreBlocked[0];
      const nextPrePlaceTarget = pendingPrePlaces[0] ? getTargetStartTime(pendingPrePlaces[0]) : undefined;
      const nextPrePlaceMin = nextPrePlaceTarget ? timeToMinutes(nextPrePlaceTarget) : null;
      const shouldScheduleBlockedFirst = Boolean(
        nextB &&
          (pendingPrePlaces.length === 0 ||
            timeToMinutes(nextB.startTime) <= currentMinutes + 15 ||
            (nextPrePlaceMin !== null && nextPrePlaceMin >= timeToMinutes(nextB.startTime)))
      );

      if (nextB && shouldScheduleBlockedFirst) {
        const bStart = timeToMinutes(nextB.startTime);
        const bEnd = timeToMinutes(nextB.endTime);
        const bLat = nextB.lat || 0;
        const bLng = nextB.lng || 0;
        const isCheckOutStop = nextB.type === 'check_out';
        const isSameAsStart =
          isCheckOutStop &&
          (currentStopId.includes('hotel-start') ||
            (isValidCoordinate(currentLat, currentLng) &&
              isValidCoordinate(bLat, bLng) &&
              haversineDistance(currentLat, currentLng, bLat, bLng) < 0.05));
        const leg = isSameAsStart
          ? undefined
          : buildLeg(
              currentStopId,
              currentName,
              currentLat,
              currentLng,
              nextB.id,
              nextB.title,
              bLat,
              bLng,
              currentMinutes
            );
        const bufBefore = nextB.bufferMinBefore ?? 15;
        const arrMin = currentMinutes + (leg ? leg.durationMinutes : 0);
        const bConflicts: Conflict[] = [];
        let feasible = true;

        if (hasArrivalToday && bStart < readyAfterArrivalMin + (leg ? leg.durationMinutes : 0)) {
          const msg = `Scheduling conflict: Your ${arrivalMode} arrives at ${formatTime12(
            arrivalTimeStr!
          )}, but "${nextB.title}" starts at ${formatTime12(
            nextB.startTime
          )}. Choose another event time or move the event to another day.`;
          const c: Conflict = {
            id: `before-arrival-${nextB.id}`,
            severity: 'critical',
            type: 'before_arrival',
            title: `Impossible Timing: "${nextB.title}" Starts Before Arrival`,
            description: msg,
            relatedPlaceIds: [nextB.id],
          };
          bConflicts.push(c);
          conflicts.push(c);
          feasible = false;
        } else {
          if (bStart > currentMinutes + (leg ? leg.durationMinutes : 0)) {
            maybePushAvailableTime({
              slotKey: `before-blocked-${nextB.id}`,
              prevStopId: currentStopId,
              prevName: currentName,
              prevLat: currentLat,
              prevLng: currentLng,
              prevEndMin: currentMinutes,
              nextStopId: nextB.id,
              nextTitle: nextB.title,
              nextLat: bLat,
              nextLng: bLng,
              nextStartMin: bStart,
              isBeforeCheckIn: true,
              precomputedLegToNext: leg,
            });
          }
          if (leg && leg.hasValidCoordinates !== false && arrMin > bStart - bufBefore) {
            const deficitMin = arrMin - (bStart - bufBefore);
            const c: Conflict = {
              id: `deficit-${nextB.id}`,
              severity: 'critical',
              type: 'travel_deficit',
              title: `Transit Deficit to "${nextB.title}"`,
              description: `Arriving at ${formatTime12(minutesToTime(arrMin))}, short by ~${deficitMin} mins for ${bufBefore}m pre-entry buffer.`,
              relatedPlaceIds: [nextB.id, currentStopId],
            };
            bConflicts.push(c);
            conflicts.push(c);
          }
        }

        scheduledStops.push(
          stampStopISO({
            id: nextB.id,
            kind: isCheckOutStop ? 'hotel_check_out' : 'blocked_period',
            constraintType: nextB.constraintType || 'hard_fixed',
            title: nextB.title,
            category: nextB.type,
            blockedPeriod: nextB,
            lat: bLat,
            lng: bLng,
            arrivalTime: minutesToTime(bStart),
            departureTime: minutesToTime(bEnd),
            durationMinutes: bEnd - bStart,
            legBefore: leg,
            conflicts: bConflicts,
            routeValid: leg ? leg.hasValidCoordinates !== false : true,
            scheduleFeasible: feasible,
          })
        );

        if (feasible) {
          currentMinutes = Math.max(currentMinutes, bEnd + (nextB.bufferMinAfter ?? 10));
          currentLat = bLat;
          currentLng = bLng;
          currentName = nextB.title;
          currentStopId = nextB.id;
        }
        sortedPreBlocked.shift();
        continue;
      }

      if (pendingPrePlaces.length > 0) {
        schedulePlaceStop(pendingPrePlaces.shift()!, true);
      }
    }

    // 3. If Luggage Storage Service was used, schedule retrieval before heading to Hotel Check-In!
    if (storageRetrievalNeeded) {
      const storageLoc = logistics?.luggageStorageLocation || {
        name: 'Luggage Storage Service',
        address: tripConfig.destination,
        lat: 0,
        lng: 0,
      };
      const pickupDur = logistics?.luggageRetrievalDurationMin ?? 15;
      const legToPickup = buildLeg(
        currentStopId,
        currentName,
        currentLat,
        currentLng,
        `luggage-pickup-day-${dayNumber}`,
        storageLoc.name || 'Luggage Storage Service',
        storageLoc.lat,
        storageLoc.lng,
        currentMinutes
      );
      const pickupStart = currentMinutes + legToPickup.durationMinutes;
      const pickupEnd = pickupStart + pickupDur;

      scheduledStops.push(
        stampStopISO({
          id: `luggage-pickup-day-${dayNumber}`,
          kind: 'luggage_retrieval',
          constraintType: 'user_planned',
          title: `Retrieve Luggage from ${storageLoc.name || 'Luggage Storage'}`,
          subtitle: 'Pick up bags before hotel check-in',
          category: 'luggage',
          lat: storageLoc.lat,
          lng: storageLoc.lng,
          arrivalTime: minutesToTime(pickupStart),
          departureTime: minutesToTime(pickupEnd),
          durationMinutes: pickupDur,
          legBefore: legToPickup,
          conflicts: [],
          routeValid: legToPickup.hasValidCoordinates !== false,
          scheduleFeasible: true,
        })
      );

      currentMinutes = pickupEnd;
      currentLat = storageLoc.lat;
      currentLng = storageLoc.lng;
      currentName = storageLoc.name || 'Luggage Storage';
      currentStopId = `luggage-pickup-day-${dayNumber}`;
    }
  }

  // =========================================================================
  // HOTEL CHECK-IN & FRESHEN-UP PHASE (on Check-In Days)
  // Earliest permitted check-in is a LOWER-BOUND constraint unless user-locked.
  // =========================================================================
  if (hotelCtx.hasCheckInToday && hotelCtx.checkInHotel) {
    const ch = hotelCtx.checkInHotel;
    const isAlreadyAtHotel =
      isSameLocationCoords(currentLat, currentLng, ch.lat, ch.lng) ||
      (currentStopId === `luggage-drop-day-${dayNumber}` && lugOption !== 'storage_service') ||
      (!hasArrivalToday && !hasAnyPreCheckInActivity);

    const legToCheckIn = isAlreadyAtHotel
      ? undefined
      : buildLeg(
          currentStopId,
          currentName,
          currentLat,
          currentLng,
          `hotel-checkin-day-${dayNumber}`,
          ch.name,
          ch.lat,
          ch.lng,
          currentMinutes
        );

    const legToCheckInDur =
      legToCheckIn && legToCheckIn.hasValidCoordinates !== false
        ? legToCheckIn.durationMinutes
        : 0;
    const legToCheckInValid = legToCheckIn ? legToCheckIn.hasValidCoordinates !== false : true;
    const arrAtHotelMin = currentMinutes + legToCheckInDur;

    // Earliest permitted check-in is a lower bound; unlocked check-in dynamically adjusts later
    // after any pre-check-in activities + travel to the hotel. User-locked check-in stays fixed.
    const actualCheckInStart = hotelCtx.checkInIsUserLocked
      ? effectiveCheckInMin
      : Math.max(effectiveCheckInMin, arrAtHotelMin);

    // Dynamically emit an Available Time card for any remaining gap before Hotel Check-In
    // (after accounting for travel back to the hotel!)
    if (actualCheckInStart > currentMinutes) {
      maybePushAvailableTime({
        slotKey: 'before-checkin',
        prevStopId: currentStopId,
        prevName: currentName,
        prevLat: currentLat,
        prevLng: currentLng,
        prevEndMin: currentMinutes,
        nextStopId: `hotel-checkin-day-${dayNumber}`,
        nextTitle: ch.name,
        nextLat: ch.lat,
        nextLng: ch.lng,
        nextStartMin: actualCheckInStart,
        isBeforeCheckIn: true,
        precomputedLegToNext: legToCheckIn,
      });
    }

    const totalResMin = hotelCtx.freshenUpDurationMin; // e.g. 60 to 300 mins
    const checkInBlockDur = Math.max(5, hotelCtx.checkInDurationMin || 15);
    const freshenDur = totalResMin > checkInBlockDur ? totalResMin - checkInBlockDur : 0;
    const checkInBlockEnd = actualCheckInStart + checkInBlockDur;
    const freshenEnd = checkInBlockEnd + freshenDur;

    const plannedStartStr = minutesToTime(actualCheckInStart);
    const plannedEndStr = minutesToTime(checkInBlockEnd);
    const isAutoAdjustedLater =
      !hotelCtx.checkInIsUserLocked && actualCheckInStart > hotelCtx.earliestCheckInMin;
    const exceedsLatestDeadline = Boolean(
      hotelCtx.latestCheckInMin !== undefined && actualCheckInStart > hotelCtx.latestCheckInMin
    );
    const missesLockedAppointment = Boolean(
      hotelCtx.checkInIsUserLocked && arrAtHotelMin > actualCheckInStart
    );

    const checkInStopConflicts: Conflict[] = [];

    if (!legToCheckInValid) {
      const c: Conflict = {
        id: `unverified-checkin-route-${dayNumber}`,
        severity: 'warning',
        type: 'unverified_route',
        title: `Missing Valid Coordinates for Check-In Route`,
        description: `Look up and select verified locations for ${ch.name} and preceding stops to compute exact travel time to check-in.`,
        relatedPlaceIds: [],
      };
      checkInStopConflicts.push(c);
      conflicts.push(c);
    }

    if (exceedsLatestDeadline && hotelCtx.latestCheckInStr) {
      const alreadyFlaggedDl = conflicts.some((c) => c.id.startsWith('overlap-checkin-deadline-'));
      const c: Conflict = {
        id: `checkin-latest-deadline-day-${dayNumber}`,
        severity: 'critical',
        type: 'check_in_constraint',
        title: `Check-In Exceeds Hotel Latest Deadline (${formatTime12(hotelCtx.latestCheckInStr)})`,
        description: `Route arrives at ${ch.name} at ${formatTime12(
          plannedStartStr
        )}, which is past the hotel's latest permitted check-in deadline (${formatTime12(
          hotelCtx.latestCheckInStr
        )}).`,
        relatedPlaceIds: [],
      };
      checkInStopConflicts.push(c);
      if (!alreadyFlaggedDl) {
        conflicts.push(c);
      }
    }

    if (missesLockedAppointment) {
      const alreadyHasOverlapConflict = conflicts.some((c) => c.id.startsWith('overlap-checkin-'));
      const lastPrePlace = effectivePrePlaces[effectivePrePlaces.length - 1];
      const overrunMin = arrAtHotelMin - actualCheckInStart;
      const c: Conflict = {
        id: `late-checkin-planned-${dayNumber}`,
        severity: 'critical',
        type: 'overlap_fixed',
        title: `Scheduling conflict: Route misses your locked ${formatTime12(
          plannedStartStr
        )} hotel check-in.`,
        description: `Return arrival at ${ch.name} is estimated at ${formatTime12(
          minutesToTime(arrAtHotelMin)
        )}, missing your user-locked ${formatTime12(
          plannedStartStr
        )} check-in by ${overrunMin} mins. Allow auto-adjusted check-in or adjust the preceding activity.`,
        relatedPlaceIds: lastPrePlace ? [lastPrePlace.id] : [],
        suggestedAction: {
          label: `Allow Auto-Adjusted Check-In (${formatTime12(minutesToTime(arrAtHotelMin))})`,
          actionType: 'unlock_auto_checkin',
          targetDay: dayNumber,
        },
      };
      checkInStopConflicts.push(c);
      if (!alreadyHasOverlapConflict) {
        conflicts.push(c);
      } else if (!conflicts.some((ex) => ex.suggestedAction?.actionType === 'unlock_auto_checkin')) {
        conflicts.push({
          ...c,
          id: `late-checkin-unlock-${dayNumber}`,
        });
      }
    }

    const adjustmentMessage = isAutoAdjustedLater
      ? `Your hotel allows check-in from ${formatTime12(
          hotelCtx.earliestCheckInStr
        )}. Based on your itinerary, your planned check-in has been adjusted to ${formatTime12(
          plannedStartStr
        )}.`
      : undefined;

    if (adjustmentMessage && !exceedsLatestDeadline && !missesLockedAppointment) {
      conflicts.push({
        id: `checkin-auto-adjusted-day-${dayNumber}`,
        severity: 'info',
        type: 'check_in_constraint',
        title: `Planned Check-In Adjusted to ${formatTime12(plannedStartStr)} – ${formatTime12(
          plannedEndStr
        )}`,
        description: adjustmentMessage,
        relatedPlaceIds: [],
      });
    }

    const statusLabel = exceedsLatestDeadline
      ? `Exceeds hotel's ${formatTime12(hotelCtx.latestCheckInStr!)} latest check-in deadline`
      : missesLockedAppointment
      ? `Misses user-locked ${formatTime12(plannedStartStr)} check-in time`
      : beforeEarliestViolation
      ? `Adjusted to earliest permitted ${formatTime12(hotelCtx.earliestCheckInStr)}`
      : isAutoAdjustedLater
      ? 'Valid — Check-in scheduled after the earliest permitted time'
      : 'Valid — Scheduled at earliest permitted check-in';

    const checkInMeta: CheckInMetadata = {
      hotelName: ch.name,
      earliestCheckInTime: hotelCtx.earliestCheckInStr,
      latestCheckInTime: hotelCtx.latestCheckInStr,
      plannedCheckInStart: plannedStartStr,
      plannedCheckInEnd: plannedEndStr,
      checkInDurationMin: checkInBlockDur,
      freshenUpDurationMin: freshenDur,
      isUserLocked: hotelCtx.checkInIsUserLocked,
      earlyCheckInConfirmed: hotelCtx.earlyCheckInConfirmed,
      isAutoAdjustedLater,
      adjustmentMessage,
      exceedsLatestDeadline,
      beforeEarliestViolation,
      missesLockedAppointment,
      earliestDateTimeISO: toZonedDateTimeISO(dateISO, hotelCtx.earliestCheckInStr, timezone),
      plannedStartDateTimeISO: toZonedDateTimeISO(dateISO, plannedStartStr, timezone),
      plannedEndDateTimeISO: toZonedDateTimeISO(dateISO, plannedEndStr, timezone),
      latestDateTimeISO: hotelCtx.latestCheckInStr
        ? toZonedDateTimeISO(dateISO, hotelCtx.latestCheckInStr, timezone)
        : undefined,
      statusLabel,
    };

    const stopSubtitle = [
      `Earliest permitted: ${formatTime12(hotelCtx.earliestCheckInStr)}`,
      `Planned: ${formatTime12(plannedStartStr)} – ${formatTime12(plannedEndStr)}`,
      hotelCtx.latestCheckInStr ? `Latest deadline: ${formatTime12(hotelCtx.latestCheckInStr)}` : null,
    ]
      .filter(Boolean)
      .join(' · ');

    scheduledStops.push(
      stampStopISO({
        id: `hotel-checkin-day-${dayNumber}`,
        kind: 'hotel_check_in',
        constraintType: hotelCtx.checkInIsUserLocked ? 'hard_fixed' : 'user_planned',
        title: `Hotel Check-In — ${ch.name}`,
        subtitle: stopSubtitle,
        checkInMeta,
        category: 'check_in',
        lat: ch.lat,
        lng: ch.lng,
        arrivalTime: plannedStartStr,
        departureTime: plannedEndStr,
        durationMinutes: checkInBlockDur,
        legBefore: legToCheckIn,
        conflicts: checkInStopConflicts,
        routeValid: legToCheckInValid,
        scheduleFeasible: !exceedsLatestDeadline && !missesLockedAppointment,
      })
    );

    if (freshenDur > 0) {
      scheduledStops.push(
        stampStopISO({
          id: `freshen-up-day-${dayNumber}`,
          kind: 'freshen_up',
          constraintType: 'user_planned',
          title: `Freshen Up, Unpack & Rest (${formatDuration(freshenDur)})`,
          subtitle: `Protected rest & shower block at ${ch.name}`,
          category: 'freshen_up',
          lat: ch.lat,
          lng: ch.lng,
          arrivalTime: plannedEndStr,
          departureTime: minutesToTime(freshenEnd),
          durationMinutes: freshenDur,
          conflicts: [],
          routeValid: true,
          scheduleFeasible: true,
        })
      );
    }

    currentMinutes = freshenEnd;
    currentLat = ch.lat;
    currentLng = ch.lng;
    currentName = ch.name;
    currentStopId = freshenDur > 0 ? `freshen-up-day-${dayNumber}` : `hotel-checkin-day-${dayNumber}`;
  }

  // =========================================================================
  // FINAL-DAY & POST-CHECKOUT / DEPARTURE CONFIGURATION HELPERS
  // =========================================================================
  const hasConfirmedOrConfiguredDeparture = smartCheckout.hasConfirmedDeparture;
  const isNoFixedDeparture =
    logistics?.departureMode === 'none' || logistics?.departureMode === 'already_here';

  const deptLoc: LocationPoint = smartCheckout.deptLoc;
  const deptMin = smartCheckout.deptMin;
  const arrivalBufferMin = smartCheckout.arrivalBufferMin;
  const proceduralBufferMin = smartCheckout.proceduralBufferMin;
  const totalTerminalBufferMin = smartCheckout.totalTerminalBufferMin;
  const requiredTerminalArrivalMin = smartCheckout.requiredTerminalArrivalMin;

  let activeLuggageState: LuggageStorageState = logistics?.luggageStorageState || 'not_stored';
  let postCheckoutPickupLoc: LocationPoint | null = null;
  let postCheckoutPickupDur = logistics?.postCheckoutPickupDurationMin ?? 10;
  let leaveImmediatelyAfterCheckout = false;

  // Helper to compute backward departure chain (from any stop -> optional luggage pickup -> departure terminal)
  const computeDepartureChainFrom = (
    fromId: string,
    fromName: string,
    fromLat: number,
    fromLng: number,
    atMin: number,
    stateOverride?: LuggageStorageState,
    pickupLocOverride?: LocationPoint | null
  ) => {
    const effState = stateOverride ?? activeLuggageState;
    const pickupNeeded =
      (effState === 'stored_at_hotel' || effState === 'stored_at_external_facility') &&
      !logistics?.luggageCollectedConfirmed;
    const pickupLoc =
      pickupLocOverride ??
      postCheckoutPickupLoc ??
      (effState === 'stored_at_hotel'
        ? checkOutHotelPoint || hotelCtx.tonightHotel
        : logistics?.postCheckoutStorageLocation || logistics?.luggageStorageLocation || null);

    let legToPickup: ScheduledLeg | undefined;
    let travelToPickupMin = 0;
    let pickupStartMin = atMin;
    let pickupEndMin = atMin;

    if (pickupNeeded && pickupLoc) {
      const sameAsPickup =
        isSameLocationCoords(fromLat, fromLng, pickupLoc.lat, pickupLoc.lng) ||
        fromId === `post-checkout-luggage-drop-day-${dayNumber}` ||
        (fromId === `check-out-day-${dayNumber}` && effState === 'stored_at_hotel');
      if (!sameAsPickup) {
        legToPickup = buildLeg(
          fromId,
          fromName,
          fromLat,
          fromLng,
          `luggage-pickup-post-checkout-day-${dayNumber}`,
          `${pickupLoc.name} (Luggage Pickup)`,
          pickupLoc.lat,
          pickupLoc.lng,
          atMin
        );
        travelToPickupMin =
          legToPickup.hasValidCoordinates !== false ? legToPickup.durationMinutes : 0;
      }
      pickupStartMin = atMin + travelToPickupMin;
      pickupEndMin = pickupStartMin + postCheckoutPickupDur;
    }

    const terminalOriginId =
      pickupNeeded && pickupLoc ? `luggage-pickup-post-checkout-day-${dayNumber}` : fromId;
    const terminalOriginName =
      pickupNeeded && pickupLoc ? `${pickupLoc.name} (Luggage Pickup)` : fromName;
    const terminalOriginLat = pickupNeeded && pickupLoc ? pickupLoc.lat : fromLat;
    const terminalOriginLng = pickupNeeded && pickupLoc ? pickupLoc.lng : fromLng;

    const sameAsTerminal = isSameLocationCoords(
      terminalOriginLat,
      terminalOriginLng,
      deptLoc.lat,
      deptLoc.lng
    );

    const legToTerminal =
      hasConfirmedOrConfiguredDeparture && !sameAsTerminal
        ? buildLeg(
            terminalOriginId,
            terminalOriginName,
            terminalOriginLat,
            terminalOriginLng,
            `departure-transit-day-${dayNumber}`,
            deptLoc.name,
            deptLoc.lat,
            deptLoc.lng,
            pickupEndMin,
            logistics?.departureTransportMode
          )
        : undefined;

    const travelToTerminalMin =
      legToTerminal && legToTerminal.hasValidCoordinates !== false
        ? legToTerminal.durationMinutes
        : 0;
    const arrAtTerminalMin = pickupEndMin + travelToTerminalMin;

    const terminalChainValidated =
      (!legToPickup || legToPickup.hasValidCoordinates !== false) &&
      (!legToTerminal || legToTerminal.hasValidCoordinates !== false);

    // Backward calculation from requiredTerminalArrivalMin (and optional storage pickup deadline)
    const latestLeavePickupMin = requiredTerminalArrivalMin - travelToTerminalMin;
    const latestStartPickupByFlightMin =
      latestLeavePickupMin - (pickupNeeded ? postCheckoutPickupDur : 0);
    const deadlineCapMin =
      pickupNeeded && logistics?.postCheckoutStorageDeadline
        ? timeToMinutes(logistics.postCheckoutStorageDeadline) - postCheckoutPickupDur
        : Infinity;
    const latestStartPickupMin = Math.min(latestStartPickupByFlightMin, deadlineCapMin);
    const latestSafeLeaveCurrentMin = latestStartPickupMin - travelToPickupMin;

    return {
      pickupNeeded,
      pickupLoc,
      legToPickup,
      travelToPickupMin,
      pickupStartMin,
      pickupEndMin,
      legToTerminal,
      travelToTerminalMin,
      arrAtTerminalMin,
      terminalChainValidated,
      latestStartPickupMin,
      latestSafeLeaveCurrentMin,
    };
  };

  // Helper: schedule a list of blocked periods + places for a phase (e.g. pre-checkout or post-checkout)
  const runBlockedAndPlacesLoop = (
    placesQueue: Place[],
    blockedQueue: BlockedPeriod[],
    opts: {
      isCheckOutPhase: boolean;
      allowMiddayHotelBreak: boolean;
    }
  ) => {
    const sortedBlocked = [...blockedQueue].sort(
      (a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime)
    );
    const pendingPlaces = [...placesQueue];

    let hotelBreakAdded = false;
    const breakStartMin = tripConfig.hotelBreakStartTime
      ? timeToMinutes(tripConfig.hotelBreakStartTime)
      : 14 * 60;
    const breakDur = tripConfig.hotelBreakDurationMin || 60;

    while (pendingPlaces.length > 0 || sortedBlocked.length > 0) {
      const nextBlocked = sortedBlocked[0];
      const nextPlaceTarget = pendingPlaces[0] ? getTargetStartTime(pendingPlaces[0]) : undefined;
      const nextPlaceMin = nextPlaceTarget ? timeToMinutes(nextPlaceTarget) : null;

      if (
        opts.allowMiddayHotelBreak &&
        tripConfig.enableHotelBreak &&
        !hotelBreakAdded &&
        !hotelCtx.hasCheckInToday &&
        !hasCheckOutToday &&
        (currentMinutes >= breakStartMin ||
          (pendingPlaces.length === 0 &&
            (!nextBlocked || breakStartMin < timeToMinutes(nextBlocked.startTime))) ||
          (nextPlaceMin !== null && nextPlaceMin >= breakStartMin + breakDur))
      ) {
        const isAtBreakHotel = isSameLocationCoords(
          currentLat,
          currentLng,
          hotelCtx.tonightHotel.lat,
          hotelCtx.tonightHotel.lng
        );
        const legToHotel = isAtBreakHotel
          ? undefined
          : buildLeg(
              currentStopId,
              currentName,
              currentLat,
              currentLng,
              `hotel-break-day-${dayNumber}`,
              hotelCtx.tonightHotel.name,
              hotelCtx.tonightHotel.lat,
              hotelCtx.tonightHotel.lng,
              currentMinutes
            );
        const legToHotelDur =
          legToHotel && legToHotel.hasValidCoordinates !== false ? legToHotel.durationMinutes : 0;

        if (breakStartMin > currentMinutes + legToHotelDur) {
          maybePushAvailableTime({
            slotKey: `before-hotel-break`,
            prevStopId: currentStopId,
            prevName: currentName,
            prevLat: currentLat,
            prevLng: currentLng,
            prevEndMin: currentMinutes,
            nextStopId: `hotel-break-day-${dayNumber}`,
            nextTitle: `Hotel Refresh Break`,
            nextLat: hotelCtx.tonightHotel.lat,
            nextLng: hotelCtx.tonightHotel.lng,
            nextStartMin: breakStartMin,
            isBeforeCheckIn: false,
            precomputedLegToNext: legToHotel,
          });
        }

        const breakArrival = Math.max(breakStartMin, currentMinutes + legToHotelDur);
        const breakDeparture = breakArrival + breakDur;

        scheduledStops.push(
          stampStopISO({
            id: `hotel-break-day-${dayNumber}`,
            kind: 'hotel_break',
            constraintType: 'user_planned',
            title: `Hotel Refresh Break (${formatDuration(breakDur)})`,
            lat: hotelCtx.tonightHotel.lat,
            lng: hotelCtx.tonightHotel.lng,
            arrivalTime: minutesToTime(breakArrival),
            departureTime: minutesToTime(breakDeparture),
            durationMinutes: breakDur,
            legBefore: legToHotel,
            conflicts: [],
            routeValid: legToHotel ? legToHotel.hasValidCoordinates !== false : true,
            scheduleFeasible: true,
          })
        );

        currentMinutes = breakDeparture;
        currentLat = hotelCtx.tonightHotel.lat;
        currentLng = hotelCtx.tonightHotel.lng;
        currentName = hotelCtx.tonightHotel.name;
        currentStopId = `hotel-break-day-${dayNumber}`;
        hotelBreakAdded = true;
        continue;
      }

      const shouldPickBlockedFirst = Boolean(
        nextBlocked &&
          (pendingPlaces.length === 0 ||
            (nextBlocked.type === 'check_out' && pendingPlaces[0]?.afterCheckOut === true) ||
            timeToMinutes(nextBlocked.startTime) <= currentMinutes + 15 ||
            (nextPlaceMin !== null && nextPlaceMin >= timeToMinutes(nextBlocked.startTime)))
      );

      if (nextBlocked && shouldPickBlockedFirst) {
        const bStart = timeToMinutes(nextBlocked.startTime);
        const bEnd = timeToMinutes(nextBlocked.endTime);
        const isHotelEvent =
          nextBlocked.type === 'hotel_break' ||
          nextBlocked.type === 'check_in' ||
          nextBlocked.type === 'check_out';
        const targetHotel =
          nextBlocked.type === 'check_out' && hotelCtx.checkOutHotel
            ? hotelCtx.checkOutHotel
            : hotelCtx.tonightHotel;
        const bufferBefore = nextBlocked.bufferMinBefore ?? (isHotelEvent ? 10 : 15);
        const bLat = isHotelEvent ? targetHotel.lat : nextBlocked.lat || 0;
        const bLng = isHotelEvent ? targetHotel.lng : nextBlocked.lng || 0;
        const bLocationName = isHotelEvent ? targetHotel.name : nextBlocked.title;

        const dist = haversineDistance(currentLat, currentLng, bLat, bLng);
        const isSamePlace =
          (dist >= 0 && dist < 0.05) ||
          (currentStopId.includes('hotel') && isHotelEvent);

        const leg = isSamePlace
          ? undefined
          : buildLeg(
              currentStopId,
              currentName,
              currentLat,
              currentLng,
              nextBlocked.id,
              nextBlocked.title,
              bLat,
              bLng,
              currentMinutes
            );

        const travelMin = leg && leg.hasValidCoordinates !== false ? leg.durationMinutes : 0;
        if (bStart - bufferBefore - travelMin > currentMinutes) {
          maybePushAvailableTime({
            slotKey: `before-blocked-${nextBlocked.id}`,
            prevStopId: currentStopId,
            prevName: currentName,
            prevLat: currentLat,
            prevLng: currentLng,
            prevEndMin: currentMinutes,
            nextStopId: nextBlocked.id,
            nextTitle: nextBlocked.title,
            nextLat: bLat,
            nextLng: bLng,
            nextStartMin: bStart,
            isBeforeCheckIn: false,
            precomputedLegToNext: leg,
          });
        }

        const rawArrivalAtFixed =
          currentMinutes + (leg && leg.hasValidCoordinates !== false ? leg.durationMinutes : 0);
        const arrivalAtFixed = Math.max(bStart, rawArrivalAtFixed);
        const stopConflicts: Conflict[] = [];
        let feasible = true;

        if (rawArrivalAtFixed > bStart - bufferBefore) {
          const deficitMin = rawArrivalAtFixed - (bStart - bufferBefore);
          const c: Conflict = {
            id: `deficit-${nextBlocked.id}`,
            severity: 'critical',
            type: 'travel_deficit',
            title: `Transit Deficit to Fixed Booking "${nextBlocked.title}"`,
            description: `Available/arrival time is ${formatTime12(minutesToTime(rawArrivalAtFixed))}, violating required ${bufferBefore > 0 ? `${bufferBefore}m buffer before ` : ''}${nextBlocked.title} (${formatTime12(nextBlocked.startTime)}). Need ~${deficitMin} more mins.`,
            relatedPlaceIds: [nextBlocked.id, currentStopId],
            suggestedAction: leg
              ? {
                  label: 'Switch prior leg to Taxi / Uber',
                  actionType: 'switch_mode',
                  targetPlaceId: currentStopId,
                  targetMode: 'taxi',
                }
              : undefined,
          };
          stopConflicts.push(c);
          conflicts.push(c);
          feasible = false;
        }

        const stopKind =
          nextBlocked.type === 'hotel_break'
            ? 'hotel_break'
            : nextBlocked.type === 'check_out'
            ? 'hotel_check_out'
            : 'blocked_period';

        scheduledStops.push(
          stampStopISO({
            id: nextBlocked.id,
            kind: stopKind,
            entityRole: stopKind === 'hotel_check_out' ? 'HOTEL_CHECKOUT' : undefined,
            constraintType:
              nextBlocked.constraintType ||
              (nextBlocked.type === 'hotel_break' ? 'user_planned' : 'hard_fixed'),
            title: nextBlocked.title,
            category: nextBlocked.type,
            blockedPeriod: nextBlocked,
            lat: bLat,
            lng: bLng,
            arrivalTime: minutesToTime(bStart),
            departureTime: minutesToTime(bEnd),
            durationMinutes: bEnd - bStart,
            legBefore: leg,
            conflicts: stopConflicts,
            routeValid: leg ? leg.hasValidCoordinates !== false : true,
            scheduleFeasible: feasible,
          })
        );

        currentMinutes = Math.max(currentMinutes, bEnd + (nextBlocked.bufferMinAfter ?? (isHotelEvent ? 0 : 10)));
        currentLat = bLat;
        currentLng = bLng;
        currentName = bLocationName;
        currentStopId = nextBlocked.id;
        sortedBlocked.shift();
        continue;
      }

      if (pendingPlaces.length > 0) {
        const nextPlace = pendingPlaces.shift()!;
        schedulePlaceStop(nextPlace, false);

        // If we are in post-checkout phase and a departure is configured, immediately check backward departure feasibility & storage deadline!
        if (opts.isCheckOutPhase && hasConfirmedOrConfiguredDeparture) {
          const placedStop = scheduledStops[scheduledStops.length - 1];
          if (placedStop && placedStop.kind === 'place' && placedStop.place?.id === nextPlace.id) {
            const chain = computeDepartureChainFrom(
              nextPlace.id,
              nextPlace.name,
              nextPlace.lat,
              nextPlace.lng,
              currentMinutes
            );
            if (
              chain.pickupNeeded &&
              logistics?.postCheckoutStorageDeadline &&
              chain.pickupEndMin > timeToMinutes(logistics.postCheckoutStorageDeadline)
            ) {
              const dlMin = timeToMinutes(logistics.postCheckoutStorageDeadline);
              const overDlMin = chain.pickupEndMin - dlMin;
              const dlConf: Conflict = {
                id: `storage-deadline-${nextPlace.id}`,
                severity: 'critical',
                type: 'storage_deadline',
                title: `Scheduling conflict: Luggage pickup misses your ${formatTime12(
                  logistics.postCheckoutStorageDeadline
                )} storage deadline.`,
                description: `"${nextPlace.name}" finishes at ${formatTime12(
                  minutesToTime(currentMinutes)
                )}, pushing luggage collection at ${chain.pickupLoc?.name || 'storage'} to ${formatTime12(
                  minutesToTime(chain.pickupEndMin)
                )} (${overDlMin} mins past your ${formatTime12(
                  logistics.postCheckoutStorageDeadline
                )} pickup deadline).`,
                relatedPlaceIds: [nextPlace.id],
                decisionPrompt: {
                  question: 'Luggage storage pickup deadline exceeded.',
                  promptKind: 'storage_deadline',
                  departureTime: logistics.departureTime,
                },
              };
              placedStop.conflicts.push(dlConf);
              conflicts.push(dlConf);
              placedStop.scheduleFeasible = false;
            } else if (
              chain.terminalChainValidated &&
              chain.arrAtTerminalMin > requiredTerminalArrivalMin
            ) {
              const overrunMin = chain.arrAtTerminalMin - requiredTerminalArrivalMin;
              const shortenedDur = nextPlace.expectedDurationMin - overrunMin;
              const recDay = dayNumber > 1 ? dayNumber - 1 : null;
              const depConf: Conflict = {
                id: `departure-late-${nextPlace.id}`,
                severity: 'critical',
                type: 'departure_overflow',
                title: `Scheduling conflict: This activity would make you late for your departure.`,
                description: `"${nextPlace.name}" finishes at ${formatTime12(
                  minutesToTime(currentMinutes)
                )}${
                  chain.pickupNeeded
                    ? `, plus ${formatDuration(chain.travelToPickupMin)} to ${
                        chain.pickupLoc?.name || 'luggage pickup'
                      } + ${formatDuration(postCheckoutPickupDur)} pickup + ${formatDuration(
                        chain.travelToTerminalMin
                      )} to ${deptLoc.name}`
                    : `, plus ${formatDuration(chain.travelToTerminalMin)} travel to ${deptLoc.name}`
                } arrives at ${formatTime12(
                  minutesToTime(chain.arrAtTerminalMin)
                )}, missing your ${formatTime12(
                  minutesToTime(requiredTerminalArrivalMin)
                )} required arrival (${formatDuration(
                  totalTerminalBufferMin
                )} before ${formatTime12(logistics!.departureTime!)}) by ${overrunMin} mins.`,
                relatedPlaceIds: [nextPlace.id],
                decisionPrompt: {
                  question:
                    'Scheduling conflict: This activity would make you late for your departure.',
                  promptKind: 'departure_overflow',
                  departureTime: logistics!.departureTime,
                },
                suggestedAction:
                  shortenedDur >= 15
                    ? {
                        label: `Shorten Activity to ${formatDuration(
                          Math.floor(shortenedDur / 5) * 5
                        )}`,
                        actionType: 'shorten_place_duration',
                        targetPlaceId: nextPlace.id,
                        newDurationMin: Math.floor(shortenedDur / 5) * 5,
                      }
                    : recDay
                    ? {
                        label: `Move to Day ${recDay}`,
                        actionType: 'move_day',
                        targetPlaceId: nextPlace.id,
                        targetDay: recDay,
                      }
                    : undefined,
              };
              placedStop.conflicts.push(depConf);
              conflicts.push(depConf);
              placedStop.scheduleFeasible = false;
            }
          }
        }
      }
    }
  };

  // =========================================================================
  // CHECKOUT + POST-CHECKOUT EXPLORATION PHASE (or Normal Post-Check-In Phase)
  // =========================================================================
  if (hasCheckOutToday && !hotelCtx.hasCheckInToday && checkOutHotelPoint) {
    // 1. Morning pre-checkout activities (only when morning activities or pre-checkout bookings exist)
    if (preCheckOutPlaces.length > 0 || preCheckOutBlocked.length > 0) {
      runBlockedAndPlacesLoop(preCheckOutPlaces, preCheckOutBlocked, {
        isCheckOutPhase: false,
        allowMiddayHotelBreak: false,
      });
    }

    // 2. HOTEL_CHECKOUT Stop
    const startedAtCheckOut = currentStopId === `check-out-day-${dayNumber}` && scheduledStops.length === 0;
    const isAlreadyAtCheckOutHotel =
      startedAtCheckOut ||
      isSameLocationCoords(currentLat, currentLng, checkOutHotelPoint.lat, checkOutHotelPoint.lng);

    const legToCheckOut = isAlreadyAtCheckOutHotel
      ? undefined
      : buildLeg(
          currentStopId,
          currentName,
          currentLat,
          currentLng,
          `check-out-day-${dayNumber}`,
          checkOutHotelPoint.name,
          checkOutHotelPoint.lat,
          checkOutHotelPoint.lng,
          currentMinutes
        );
    const travelToCheckOutMin =
      legToCheckOut && legToCheckOut.hasValidCoordinates !== false
        ? legToCheckOut.durationMinutes
        : 0;

    if (!startedAtCheckOut && checkOutStartMin > currentMinutes + travelToCheckOutMin) {
      maybePushAvailableTime({
        slotKey: 'before-checkout',
        prevStopId: currentStopId,
        prevName: currentName,
        prevLat: currentLat,
        prevLng: currentLng,
        prevEndMin: currentMinutes,
        nextStopId: `check-out-day-${dayNumber}`,
        nextTitle: `Hotel Checkout (${checkOutHotelPoint.name})`,
        nextLat: checkOutHotelPoint.lat,
        nextLng: checkOutHotelPoint.lng,
        nextStartMin: checkOutStartMin,
        isBeforeCheckIn: false,
        precomputedLegToNext: legToCheckOut,
      });
    }

    const arrAtCheckOutMin = startedAtCheckOut
      ? checkOutStartMin
      : currentMinutes + travelToCheckOutMin;
    const checkOutConflicts: Conflict[] = [];
    let checkOutFeasible = true;

    if (!startedAtCheckOut && arrAtCheckOutMin > checkOutStartMin) {
      const lateCoMin = arrAtCheckOutMin - checkOutStartMin;
      const c: Conflict = {
        id: `late-checkout-day-${dayNumber}`,
        severity: 'critical',
        type: 'travel_deficit',
        title: `Late for Planned Hotel Checkout (${formatTime12(effectiveCheckOutTimeStr!)})`,
        description: `Morning schedule arrives at ${checkOutHotelPoint.name} at ${formatTime12(
          minutesToTime(arrAtCheckOutMin)
        )}, missing your ${formatTime12(effectiveCheckOutTimeStr!)} hotel checkout by ${lateCoMin} mins.`,
        relatedPlaceIds: [],
      };
      checkOutConflicts.push(c);
      conflicts.push(c);
      checkOutFeasible = false;
    }

    if (smartCheckout.exceedsDeadline) {
      const c: Conflict = {
        id: `checkout-exceeds-deadline-day-${dayNumber}`,
        severity: 'critical',
        type: 'checkout_constraint',
        title: `Planned Checkout Exceeds Hotel Deadline (${formatTime12(
          smartCheckout.checkoutDeadlineStr
        )})`,
        description: `Locked checkout (${formatTime12(
          smartCheckout.plannedCheckoutStartStr
        )} – ${formatTime12(smartCheckout.plannedCheckoutEndStr)}) finishes past ${
          checkOutHotelPoint.name
        }'s ${formatTime12(smartCheckout.checkoutDeadlineStr)} checkout deadline.`,
        relatedPlaceIds: [],
        suggestedAction: {
          label: `Complete Checkout by ${formatTime12(smartCheckout.checkoutDeadlineStr)}`,
          actionType: 'unlock_auto_checkout',
          targetDay: dayNumber,
          newCheckoutTime: minutesToTime(smartCheckout.standardLatestCheckoutStartMin),
        },
      };
      checkOutConflicts.push(c);
      conflicts.push(c);
      checkOutFeasible = false;
    }

    if (smartCheckout.impossibleEvenAtMidnight && hasConfirmedOrConfiguredDeparture) {
      const c: Conflict = {
        id: `checkout-impossible-day-${dayNumber}`,
        severity: 'critical',
        type: 'checkout_constraint',
        title: `No Feasible Checkout Time Before ${formatTime12(
          logistics!.departureTime!
        )} Departure`,
        description: `Reaching ${deptLoc.name} by ${formatTime12(
          minutesToTime(requiredTerminalArrivalMin)
        )} (${formatDuration(totalTerminalBufferMin)} buffer + ${formatDuration(
          smartCheckout.travelHotelToTerminalMin
        )} transit) leaves insufficient time for a ${formatDuration(
          smartCheckout.checkoutDurationMin
        )} checkout on Day ${dayNumber}. Adjust transport mode or departure buffer.`,
        relatedPlaceIds: [],
        suggestedAction: {
          label: 'Adjust Departure Buffer / Mode',
          actionType: 'open_day_logistics',
          targetDay: dayNumber,
        },
      };
      checkOutConflicts.push(c);
      conflicts.push(c);
      checkOutFeasible = false;
    } else if (smartCheckout.missesDepartureBecauseLocked && hasConfirmedOrConfiguredDeparture) {
      const modeWord =
        logistics?.departureMode === 'flight'
          ? 'flight'
          : logistics?.departureMode === 'train'
          ? 'train'
          : logistics?.departureMode === 'bus'
          ? 'bus'
          : 'departure';
      const c: Conflict = {
        id: `locked-checkout-misses-departure-day-${dayNumber}`,
        severity: 'critical',
        type: 'checkout_constraint',
        title: `Locked Hotel Checkout (${formatTime12(
          smartCheckout.plannedCheckoutStartStr
        )}) Misses ${formatTime12(logistics!.departureTime!)} ${modeWord}`,
        description: `Your locked checkout finishes at ${formatTime12(
          smartCheckout.plannedCheckoutEndStr
        )}, which with ${formatDuration(smartCheckout.travelHotelToTerminalMin)} travel to ${
          deptLoc.name
        } arrives after your required ${formatTime12(
          minutesToTime(requiredTerminalArrivalMin)
        )} terminal arrival. Unlock auto-adjustment to schedule ${formatTime12(
          smartCheckout.suggestedEarlyStartStr || minutesToTime(smartCheckout.standardLatestCheckoutStartMin)
        )} checkout.`,
        relatedPlaceIds: [],
        decisionPrompt: {
          question: 'Your locked checkout time leaves too little time to reach your departure.',
          promptKind: 'locked_checkout_conflict',
          departureTime: logistics?.departureTime,
        },
        suggestedAction: smartCheckout.suggestedEarlyStartStr
          ? {
              label: `Use Suggested ${formatTime12(smartCheckout.suggestedEarlyStartStr)} Checkout`,
              actionType: 'unlock_auto_checkout',
              targetDay: dayNumber,
              newCheckoutTime: smartCheckout.suggestedEarlyStartStr,
            }
          : {
              label: 'Change Checkout Time',
              actionType: 'open_day_logistics',
              targetDay: dayNumber,
            },
      };
      checkOutConflicts.push(c);
      conflicts.push(c);
      checkOutFeasible = false;
    } else if (
      smartCheckout.isAutoAdjustedEarly &&
      !smartCheckout.isConfirmed &&
      !smartCheckout.isUserLocked &&
      hasConfirmedOrConfiguredDeparture
    ) {
      const modeWord =
        logistics?.departureMode === 'flight'
          ? 'flight'
          : logistics?.departureMode === 'train'
          ? 'train'
          : logistics?.departureMode === 'bus'
          ? 'bus'
          : 'departure';
      const terminalNoun =
        logistics?.departureMode === 'flight'
          ? 'airport'
          : logistics?.departureMode === 'train'
          ? 'station'
          : 'departure location';
      // Informational suggested-adjustment banner (keeps schedule.isFeasible === true!)
      conflicts.push({
        id: `early-checkout-suggestion-day-${dayNumber}`,
        severity: 'info',
        type: 'checkout_constraint',
        title: `Early Checkout Suggested (${formatTime12(
          smartCheckout.plannedCheckoutStartStr
        )} – ${formatTime12(smartCheckout.plannedCheckoutEndStr)})`,
        description: `Your ${modeWord} departs before the hotel's standard ${formatTime12(
          smartCheckout.checkoutDeadlineStr
        )} checkout deadline. We've suggested an earlier checkout so you can reach the ${terminalNoun} on time.`,
        relatedPlaceIds: [],
        decisionPrompt: {
          question: `Confirm ${formatTime12(
            smartCheckout.plannedCheckoutStartStr
          )} early checkout?`,
          promptKind: 'early_checkout_suggestion',
          departureTime: logistics?.departureTime,
        },
        suggestedAction: {
          label: `Confirm Early Checkout (${formatTime12(
            smartCheckout.plannedCheckoutStartStr
          )})`,
          actionType: 'confirm_early_checkout',
          targetDay: dayNumber,
          newCheckoutTime: smartCheckout.plannedCheckoutStartStr,
        },
      });
    }

    scheduledStops.push(
      stampStopISO({
        id: `check-out-day-${dayNumber}`,
        kind: 'hotel_check_out',
        entityRole: 'HOTEL_CHECKOUT',
        constraintType:
          smartCheckout.isUserLocked || smartCheckout.isConfirmed ? 'hard_fixed' : 'user_planned',
        title: `Hotel Checkout — ${checkOutHotelPoint.name}`,
        subtitle: `Hotel deadline: ${formatTime12(smartCheckout.checkoutDeadlineStr)} · ${
          smartCheckout.statusLabel
        }`,
        checkoutMeta: smartCheckout.checkoutMeta,
        category: 'check_out',
        lat: checkOutHotelPoint.lat,
        lng: checkOutHotelPoint.lng,
        arrivalTime: minutesToTime(checkOutStartMin),
        departureTime: minutesToTime(checkOutEndMin),
        durationMinutes: Math.max(5, checkOutEndMin - checkOutStartMin),
        legBefore: legToCheckOut,
        conflicts: checkOutConflicts,
        routeValid: legToCheckOut ? legToCheckOut.hasValidCoordinates !== false : true,
        scheduleFeasible: checkOutFeasible,
      })
    );

    currentMinutes = Math.max(currentMinutes, checkOutEndMin);
    currentLat = checkOutHotelPoint.lat;
    currentLng = checkOutHotelPoint.lng;
    currentName = checkOutHotelPoint.name;
    currentStopId = `check-out-day-${dayNumber}`;

    // 3. Post-Checkout Luggage Decision & LUGGAGE_STORAGE_DROPOFF
    // Only prompt about storing luggage when there IS an exploration gap (or post-checkout activities),
    // never when departing straight from an early morning checkout to the terminal.
    const postLugOpt = logistics?.postCheckoutLuggageHandling;
    if (!postLugOpt && (smartCheckout.hasPostCheckoutGap || postCheckOutPlaces.length > 0)) {
      conflicts.push({
        id: `post-checkout-luggage-prompt-day-${dayNumber}`,
        severity: 'warning',
        type: 'post_checkout_luggage',
        title: 'Would you like to store your luggage after checkout?',
        description: `Choose whether to leave luggage at ${checkOutHotelPoint.name} reception (requires hotel confirmation), use an external storage facility, carry luggage while exploring, depart directly after checkout, or other arrangements.`,
        relatedPlaceIds: [],
        requiresUserDecision: true,
        decisionPrompt: {
          question: 'Would you like to store your luggage after checkout?',
          promptKind: 'post_checkout_luggage',
          departureTime: logistics?.departureTime,
        },
      });
    } else if (postLugOpt === 'hotel_storage') {
      const dropDur = logistics?.postCheckoutDropOffDurationMin ?? 10;
      const dropStart = currentMinutes;
      const dropEnd = dropStart + dropDur;
      const dropConflicts: Conflict[] = [];

      if (!logistics?.hotelPostCheckoutStorageConfirmed) {
        const c: Conflict = {
          id: `confirm-post-checkout-storage-day-${dayNumber}`,
          severity: 'warning',
          type: 'post_checkout_luggage',
          title: `Confirm Post-Checkout Luggage Storage at ${checkOutHotelPoint.name}`,
          description: `Do not assume ${checkOutHotelPoint.name} offers free or guaranteed luggage storage after checkout. Confirm reception storage and any pickup deadline.`,
          relatedPlaceIds: [],
        };
        dropConflicts.push(c);
        conflicts.push(c);
      }

      activeLuggageState = logistics?.luggageCollectedConfirmed ? 'collected' : 'stored_at_hotel';
      postCheckoutPickupLoc = checkOutHotelPoint;

      scheduledStops.push(
        stampStopISO({
          id: `post-checkout-luggage-drop-day-${dayNumber}`,
          kind: 'luggage_drop',
          entityRole: 'LUGGAGE_STORAGE_DROPOFF',
          luggageState: activeLuggageState,
          constraintType: 'user_planned',
          title: `Leave Luggage at Reception (${checkOutHotelPoint.name})`,
          subtitle: logistics?.postCheckoutStorageDeadline
            ? `Short ${formatDuration(dropDur)} drop-off · Must retrieve by ${formatTime12(
                logistics.postCheckoutStorageDeadline
              )}`
            : `Short ${formatDuration(dropDur)} reception drop-off · Ready to explore`,
          category: 'luggage',
          lat: checkOutHotelPoint.lat,
          lng: checkOutHotelPoint.lng,
          arrivalTime: minutesToTime(dropStart),
          departureTime: minutesToTime(dropEnd),
          durationMinutes: dropDur,
          legBefore: undefined, // Same hotel — never show unnecessary pink transport bar
          conflicts: dropConflicts,
          routeValid: true,
          scheduleFeasible: true,
        })
      );

      currentMinutes = dropEnd;
      currentStopId = `post-checkout-luggage-drop-day-${dayNumber}`;
    } else if (postLugOpt === 'external_storage') {
      const extLoc = logistics?.postCheckoutStorageLocation ||
        logistics?.luggageStorageLocation || {
          name: 'External Luggage Storage',
          address: tripConfig.destination,
          lat: 0,
          lng: 0,
        };
      const dropDur = logistics?.postCheckoutDropOffDurationMin ?? 10;
      const isSameAsHotel = isSameLocationCoords(currentLat, currentLng, extLoc.lat, extLoc.lng);
      const legToExt = isSameAsHotel
        ? undefined
        : buildLeg(
            currentStopId,
            currentName,
            currentLat,
            currentLng,
            `post-checkout-luggage-drop-day-${dayNumber}`,
            extLoc.name,
            extLoc.lat,
            extLoc.lng,
            currentMinutes
          );
      const travelExtMin =
        legToExt && legToExt.hasValidCoordinates !== false ? legToExt.durationMinutes : 0;
      const dropStart = currentMinutes + travelExtMin;
      const dropEnd = dropStart + dropDur;

      activeLuggageState = logistics?.luggageCollectedConfirmed
        ? 'collected'
        : 'stored_at_external_facility';
      postCheckoutPickupLoc = extLoc;

      scheduledStops.push(
        stampStopISO({
          id: `post-checkout-luggage-drop-day-${dayNumber}`,
          kind: 'luggage_drop',
          entityRole: 'LUGGAGE_STORAGE_DROPOFF',
          luggageState: activeLuggageState,
          constraintType: 'user_planned',
          title: `Store Luggage: ${extLoc.name}`,
          subtitle: logistics?.postCheckoutStorageDeadline
            ? `Closes / Pickup deadline: ${formatTime12(logistics.postCheckoutStorageDeadline)}`
            : extLoc.address || `Short ${formatDuration(dropDur)} storage drop-off`,
          category: 'luggage',
          lat: extLoc.lat,
          lng: extLoc.lng,
          arrivalTime: minutesToTime(dropStart),
          departureTime: minutesToTime(dropEnd),
          durationMinutes: dropDur,
          legBefore: legToExt,
          conflicts: [],
          routeValid: legToExt ? legToExt.hasValidCoordinates !== false : true,
          scheduleFeasible: true,
        })
      );

      currentMinutes = dropEnd;
      currentLat = extLoc.lat;
      currentLng = extLoc.lng;
      currentName = extLoc.name;
      currentStopId = `post-checkout-luggage-drop-day-${dayNumber}`;
    } else if (postLugOpt === 'carry_along') {
      activeLuggageState = 'not_stored';
      const hasRestrictedAttraction = postCheckOutPlaces.some(
        (p) => p.luggagePermitted === false
      );
      if (hasRestrictedAttraction || (!logistics?.luggagePermittedAtDestination && postCheckOutPlaces.length > 0)) {
        conflicts.push({
          id: `carry-luggage-postcheckout-${dayNumber}`,
          severity: 'warning',
          type: 'luggage_required',
          title: 'Verify Large Bags Permitted During Post-Checkout Exploration',
          description:
            'You selected carrying luggage after checkout. Some museums or attractions restrict large suitcases — confirm bag policies or switch to hotel/external storage.',
          relatedPlaceIds: postCheckOutPlaces
            .filter((p) => p.luggagePermitted === false)
            .map((p) => p.id),
        });
      }
    } else if (postLugOpt === 'leave_immediately') {
      activeLuggageState = 'not_stored';
      leaveImmediatelyAfterCheckout = true;
      if (postCheckOutPlaces.length > 0) {
        conflicts.push({
          id: `leave-immediately-places-conflict-${dayNumber}`,
          severity: 'warning',
          type: 'post_checkout_luggage',
          title: 'Post-Checkout Sightseeing Assigned While Set to Leave Immediately',
          description: `You chose "Leave immediately after checkout", so post-checkout exploration is bypassed. Change your post-checkout luggage plan to explore or move those activities to another day.`,
          relatedPlaceIds: postCheckOutPlaces.map((p) => p.id),
        });
      }
    } else if (postLugOpt === 'no_luggage') {
      activeLuggageState = 'not_stored';
    }

    // 4. Post-Checkout Attractions & Fixed Commitments (unless leaving immediately)
    if (!leaveImmediatelyAfterCheckout) {
      runBlockedAndPlacesLoop(postCheckOutPlaces, postCheckOutBlocked, {
        isCheckOutPhase: true,
        allowMiddayHotelBreak: false,
      });
    }
  } else {
    // Standard Day / Post-Check-In Day Phase
    runBlockedAndPlacesLoop(effectivePostPlaces, postCheckInBlocked, {
      isCheckOutPhase: false,
      allowMiddayHotelBreak: !hotelCtx.isFinalDay,
    });
  }

  // =========================================================================
  // FINAL DEPARTURE, LUGGAGE PICKUP & END-OF-DAY RESOLUTION
  // =========================================================================
  if (hasConfirmedOrConfiguredDeparture) {
    const chain = computeDepartureChainFrom(
      currentStopId,
      currentName,
      currentLat,
      currentLng,
      currentMinutes
    );

    // Emit dynamic "Available Time Before Departure" backward-calculated from confirmed departure
    // (Never emitted when traveler chose "Leave immediately after checkout")
    if (!leaveImmediatelyAfterCheckout && chain.latestSafeLeaveCurrentMin > currentMinutes) {
      const breakdownParts: string[] = [];
      if (chain.pickupNeeded && chain.pickupLoc) {
        if (chain.travelToPickupMin > 0) {
          breakdownParts.push(`${formatDuration(chain.travelToPickupMin)} to ${chain.pickupLoc.name}`);
        }
        breakdownParts.push(`${formatDuration(postCheckoutPickupDur)} luggage pickup`);
      }
      if (chain.travelToTerminalMin > 0) {
        breakdownParts.push(`${formatDuration(chain.travelToTerminalMin)} to ${deptLoc.name}`);
      }
      const modeWord =
        logistics!.departureMode === 'flight'
          ? 'flight'
          : logistics!.departureMode === 'train'
          ? 'train'
          : logistics!.departureMode === 'bus'
          ? 'bus'
          : 'departure';

      const customSub = `Latest safe leave: ${formatTime12(
        minutesToTime(chain.latestSafeLeaveCurrentMin)
      )}${breakdownParts.length > 0 ? ` (allows ${breakdownParts.join(' + ')})` : ''} · Arrive by ${formatTime12(
        minutesToTime(requiredTerminalArrivalMin)
      )} (${formatDuration(totalTerminalBufferMin)} before ${formatTime12(
        logistics!.departureTime!
      )} ${modeWord})`;

      maybePushAvailableTime({
        slotKey: 'before-departure',
        prevStopId: currentStopId,
        prevName: currentName,
        prevLat: currentLat,
        prevLng: currentLng,
        prevEndMin: currentMinutes,
        nextStopId:
          chain.pickupNeeded && chain.pickupLoc
            ? `luggage-pickup-post-checkout-day-${dayNumber}`
            : `departure-transit-day-${dayNumber}`,
        nextTitle:
          chain.pickupNeeded && chain.pickupLoc
            ? `${chain.pickupLoc.name} Pickup & ${deptLoc.name}`
            : deptLoc.name,
        nextLat: chain.pickupNeeded && chain.pickupLoc ? chain.pickupLoc.lat : deptLoc.lat,
        nextLng: chain.pickupNeeded && chain.pickupLoc ? chain.pickupLoc.lng : deptLoc.lng,
        nextStartMin: requiredTerminalArrivalMin,
        isBeforeCheckIn: false,
        isBeforeDeparture: true,
        overrideEndMin: chain.latestSafeLeaveCurrentMin,
        overrideTravelToNextMin:
          chain.travelToPickupMin +
          (chain.pickupNeeded ? postCheckoutPickupDur : 0) +
          chain.travelToTerminalMin,
        overrideTravelValidated: chain.terminalChainValidated,
        latestSafeLeaveTime: minutesToTime(chain.latestSafeLeaveCurrentMin),
        requiredTerminalArrivalTime: minutesToTime(requiredTerminalArrivalMin),
        luggagePickupRequired: chain.pickupNeeded,
        luggagePickupDurationMin: chain.pickupNeeded ? postCheckoutPickupDur : 0,
        luggagePickupLocationName: chain.pickupLoc?.name,
        travelToPickupMin: chain.travelToPickupMin,
        travelToTerminalMin: chain.travelToTerminalMin,
        customSubtitle: customSub,
      });
    }

    const hasAvailBeforeDeparture = Boolean(
      !leaveImmediatelyAfterCheckout && chain.latestSafeLeaveCurrentMin > currentMinutes
    );
    const postExploreChain = hasAvailBeforeDeparture
      ? computeDepartureChainFrom(
          currentStopId,
          currentName,
          currentLat,
          currentLng,
          chain.latestSafeLeaveCurrentMin
        )
      : chain;

    // Schedule LUGGAGE_PICKUP block if luggage was stored at hotel or external facility
    const pickupConflicts: Conflict[] = [];
    if (postExploreChain.pickupNeeded && postExploreChain.pickupLoc) {
      if (
        logistics?.postCheckoutStorageDeadline &&
        postExploreChain.pickupEndMin > timeToMinutes(logistics.postCheckoutStorageDeadline)
      ) {
        const dlConf: Conflict = {
          id: `storage-deadline-pickup-${dayNumber}`,
          severity: 'critical',
          type: 'storage_deadline',
          title: `Luggage Pickup Exceeds ${formatTime12(
            logistics.postCheckoutStorageDeadline
          )} Storage Deadline`,
          description: `Pickup at ${postExploreChain.pickupLoc.name} ends at ${formatTime12(
            minutesToTime(postExploreChain.pickupEndMin)
          )}, after your ${formatTime12(logistics.postCheckoutStorageDeadline)} deadline.`,
          relatedPlaceIds: [],
        };
        pickupConflicts.push(dlConf);
        if (!conflicts.some((c) => c.type === 'storage_deadline')) {
          conflicts.push(dlConf);
        }
      }

      scheduledStops.push(
        stampStopISO({
          id: `luggage-pickup-post-checkout-day-${dayNumber}`,
          kind: 'luggage_retrieval',
          entityRole: 'LUGGAGE_PICKUP',
          luggageState: 'collected',
          constraintType: 'hard_fixed',
          title: `Luggage Pickup: ${postExploreChain.pickupLoc.name}`,
          subtitle: `Collect stored luggage (${formatDuration(
            postCheckoutPickupDur
          )}) before ${deptLoc.name} transfer`,
          category: 'luggage',
          lat: postExploreChain.pickupLoc.lat,
          lng: postExploreChain.pickupLoc.lng,
          arrivalTime: minutesToTime(postExploreChain.pickupStartMin),
          departureTime: minutesToTime(postExploreChain.pickupEndMin),
          durationMinutes: postCheckoutPickupDur,
          legBefore: postExploreChain.legToPickup,
          conflicts: pickupConflicts,
          routeValid: postExploreChain.legToPickup
            ? postExploreChain.legToPickup.hasValidCoordinates !== false
            : true,
          scheduleFeasible: pickupConflicts.length === 0,
        })
      );

      activeLuggageState = 'collected';
      currentMinutes = postExploreChain.pickupEndMin;
      currentLat = postExploreChain.pickupLoc.lat;
      currentLng = postExploreChain.pickupLoc.lng;
      currentName = `${postExploreChain.pickupLoc.name} (Luggage Pickup)`;
      currentStopId = `luggage-pickup-post-checkout-day-${dayNumber}`;
    }

    const deptLeg = postExploreChain.legToTerminal;
    const arrAtTerminalMin = postExploreChain.arrAtTerminalMin;
    const deptConflicts: Conflict[] = [];
    let feasible = true;

    if (hasCheckOutToday && !logistics?.departureLocation?.name && (logistics?.departureMode === 'flight' || logistics?.departureMode === 'train' || logistics?.departureMode === 'bus')) {
      const missingLocConf: Conflict = {
        id: `departure-loc-missing-${dayNumber}`,
        severity: 'warning',
        type: 'unverified_route',
        title: `Select Departure Airport / Station Location`,
        description: `Look up and select your departure terminal in Departure & Checkout Logistics to calculate exact travel time.`,
        relatedPlaceIds: [],
      };
      deptConflicts.push(missingLocConf);
      conflicts.push(missingLocConf);
    }

    if (chain.terminalChainValidated && arrAtTerminalMin > requiredTerminalArrivalMin) {
      const lateMin = arrAtTerminalMin - requiredTerminalArrivalMin;
      const alreadyFlaggedPlace = conflicts.some(
        (c) => c.id.startsWith('departure-late-') || (c.type === 'checkout_constraint' && c.severity === 'critical')
      );
      const c: Conflict = {
        id: `departure-late-day-${dayNumber}`,
        severity: 'critical',
        type: 'departure_overflow',
        title: `Scheduling conflict: This activity would make you late for your departure.`,
        description: `Current route reaches ${deptLoc.name} at ${formatTime12(
          minutesToTime(arrAtTerminalMin)
        )}, missing your ${formatDuration(totalTerminalBufferMin)} pre-departure buffer (${formatTime12(
          minutesToTime(requiredTerminalArrivalMin)
        )}) by ${lateMin} mins. Confirmed ${formatTime12(logistics!.departureTime!)} departure remains fixed.`,
        relatedPlaceIds: [],
      };
      deptConflicts.push(c);
      if (!alreadyFlaggedPlace) {
        conflicts.push(c);
      }
      feasible = false;
    }

    const modeTitle =
      logistics!.departureMode === 'flight'
        ? `Departure Flight: ${deptLoc.name}`
        : logistics!.departureMode === 'train'
        ? `Departure Train: ${deptLoc.name}`
        : logistics!.departureMode === 'bus'
        ? `Departure Bus: ${deptLoc.name}`
        : logistics!.departureMode === 'car'
        ? `Car Departure: ${deptLoc.name}`
        : `Final Departure: ${deptLoc.name}`;

    scheduledStops.push(
      stampStopISO({
        id: `departure-transit-day-${dayNumber}`,
        kind: 'departure_transit',
        entityRole: 'FINAL_DEPARTURE',
        luggageState: activeLuggageState,
        constraintType: 'hard_fixed',
        title: modeTitle,
        subtitle: `Required arrival: ${formatTime12(
          minutesToTime(requiredTerminalArrivalMin)
        )} (${formatDuration(arrivalBufferMin)} buffer${
          proceduralBufferMin > 0 ? ` + ${formatDuration(proceduralBufferMin)} security/check-in` : ''
        }${
          smartCheckout.safetyBufferMin > 0
            ? ` + ${formatDuration(smartCheckout.safetyBufferMin)} safety buffer`
            : ''
        } before ${formatTime12(logistics!.departureTime!)})`,
        category: logistics!.departureMode,
        lat: deptLoc.lat,
        lng: deptLoc.lng,
        arrivalTime: minutesToTime(arrAtTerminalMin),
        departureTime: logistics!.departureTime!,
        durationMinutes: Math.max(0, deptMin - arrAtTerminalMin),
        legBefore: deptLeg,
        conflicts: deptConflicts,
        routeValid: deptLeg ? deptLeg.hasValidCoordinates !== false : true,
        scheduleFeasible: feasible,
      })
    );
  } else if (hotelCtx.isFinalDay) {
    // FINAL DAY WITHOUT CONFIRMED FIXED DEPARTURE:
    // NEVER automatically emit "Return to Hotel" (hotel_end) or invent a fake flight/deadline!
    if (!isNoFixedDeparture) {
      conflicts.push({
        id: `departure-missing-day-${dayNumber}`,
        severity: 'warning',
        type: 'departure_missing',
        title: 'Final-Day Departure & Checkout Logistics Needed',
        description:
          'Tell Wayfarer how and when you are leaving your destination (Flight, Train, Bus, Car, or No Fixed Departure) and your hotel checkout details so travel and luggage pickup times are scheduled accurately.',
        relatedPlaceIds: [],
        requiresUserDecision: true,
        decisionPrompt: {
          question: 'How will you be leaving your destination on your final day?',
          promptKind: 'departure_missing',
        },
      });
    }

    // If luggage was stored during Scenario E ("No fixed departure time"), remind/schedule flexible luggage pickup
    const pickupNeededNoFixed =
      (activeLuggageState === 'stored_at_hotel' ||
        activeLuggageState === 'stored_at_external_facility') &&
      !logistics?.luggageCollectedConfirmed;

    if (pickupNeededNoFixed) {
      const pLoc =
        postCheckoutPickupLoc ||
        (activeLuggageState === 'stored_at_hotel'
          ? checkOutHotelPoint || hotelCtx.tonightHotel
          : logistics?.postCheckoutStorageLocation ||
            logistics?.luggageStorageLocation ||
            hotelCtx.tonightHotel);
      const isAtPickup = isSameLocationCoords(currentLat, currentLng, pLoc.lat, pLoc.lng);
      const legToPickup = isAtPickup
        ? undefined
        : buildLeg(
            currentStopId,
            currentName,
            currentLat,
            currentLng,
            `luggage-pickup-post-checkout-day-${dayNumber}`,
            `${pLoc.name} (Luggage Pickup)`,
            pLoc.lat,
            pLoc.lng,
            currentMinutes
          );
      const travelPickupMin =
        legToPickup && legToPickup.hasValidCoordinates !== false ? legToPickup.durationMinutes : 0;

      if (logistics?.postCheckoutStorageDeadline) {
        const dlMin = timeToMinutes(logistics.postCheckoutStorageDeadline);
        const latestBeforeDl = dlMin - postCheckoutPickupDur - travelPickupMin;
        if (latestBeforeDl > currentMinutes) {
          maybePushAvailableTime({
            slotKey: 'before-departure',
            prevStopId: currentStopId,
            prevName: currentName,
            prevLat: currentLat,
            prevLng: currentLng,
            prevEndMin: currentMinutes,
            nextStopId: `luggage-pickup-post-checkout-day-${dayNumber}`,
            nextTitle: `${pLoc.name} Luggage Pickup`,
            nextLat: pLoc.lat,
            nextLng: pLoc.lng,
            nextStartMin: dlMin,
            isBeforeCheckIn: false,
            isBeforeDeparture: true,
            overrideEndMin: latestBeforeDl,
            overrideTravelToNextMin: travelPickupMin + postCheckoutPickupDur,
            latestSafeLeaveTime: minutesToTime(latestBeforeDl),
            luggagePickupRequired: true,
            luggagePickupDurationMin: postCheckoutPickupDur,
            luggagePickupLocationName: pLoc.name,
            travelToPickupMin: travelPickupMin,
            customSubtitle: `No fixed departure · Collect stored luggage by ${formatTime12(
              logistics.postCheckoutStorageDeadline
            )}`,
          });
        }
      } else if (!leaveImmediatelyAfterCheckout && 21 * 60 > currentMinutes) {
        maybePushAvailableTime({
          slotKey: 'before-departure',
          prevStopId: currentStopId,
          prevName: currentName,
          prevLat: currentLat,
          prevLng: currentLng,
          prevEndMin: currentMinutes,
          nextStopId: `luggage-pickup-post-checkout-day-${dayNumber}`,
          nextTitle: `${pLoc.name} Luggage Pickup`,
          nextLat: pLoc.lat,
          nextLng: pLoc.lng,
          nextStartMin: 21 * 60,
          isBeforeCheckIn: false,
          isBeforeDeparture: true,
          overrideEndMin: 21 * 60 - postCheckoutPickupDur - travelPickupMin,
          luggagePickupRequired: true,
          luggagePickupDurationMin: postCheckoutPickupDur,
          luggagePickupLocationName: pLoc.name,
          travelToPickupMin: travelPickupMin,
          customSubtitle: `Open exploration (no fixed departure) · Pick up luggage from ${pLoc.name} when ready to wrap up`,
        });
      }

      const pickupStart = logistics?.postCheckoutStorageDeadline
        ? Math.max(
            currentMinutes + travelPickupMin,
            timeToMinutes(logistics.postCheckoutStorageDeadline) - postCheckoutPickupDur
          )
        : currentMinutes + travelPickupMin;
      const pickupEnd = pickupStart + postCheckoutPickupDur;

      scheduledStops.push(
        stampStopISO({
          id: `luggage-pickup-post-checkout-day-${dayNumber}`,
          kind: 'luggage_retrieval',
          entityRole: 'LUGGAGE_PICKUP',
          luggageState: 'collected',
          constraintType: 'user_planned',
          title: `Luggage Pickup: ${pLoc.name}`,
          subtitle: logistics?.postCheckoutStorageDeadline
            ? `Must collect before ${formatTime12(logistics.postCheckoutStorageDeadline)}`
            : 'Flexible luggage collection whenever you choose to finish exploring',
          category: 'luggage',
          lat: pLoc.lat,
          lng: pLoc.lng,
          arrivalTime: minutesToTime(pickupStart),
          departureTime: minutesToTime(pickupEnd),
          durationMinutes: postCheckoutPickupDur,
          legBefore: legToPickup,
          conflicts: [],
          routeValid: legToPickup ? legToPickup.hasValidCoordinates !== false : true,
          scheduleFeasible: true,
        })
      );
    } else if (!leaveImmediatelyAfterCheckout && 21 * 60 > currentMinutes) {
      // Scenario E free exploration with no luggage pickup needed — expose open Available Time without fake hotel return
      maybePushAvailableTime({
        slotKey: 'before-departure',
        prevStopId: currentStopId,
        prevName: currentName,
        prevLat: currentLat,
        prevLng: currentLng,
        prevEndMin: currentMinutes,
        nextStopId: `open-end-day-${dayNumber}`,
        nextTitle: 'End of Day (Your Choice)',
        nextLat: currentLat,
        nextLng: currentLng,
        nextStartMin: 21 * 60,
        isBeforeCheckIn: false,
        isBeforeDeparture: true,
        overrideEndMin: 21 * 60,
        overrideTravelToNextMin: 0,
        overrideTravelValidated: true,
        customSubtitle:
          'No fixed departure set · Explore freely and choose when to finish your day',
      });
    }
  } else {
    // Non-final day without departure: Return to tonight's hotel (skip fabricated leg if already at the hotel)
    const isAlreadyAtTonightHotel =
      (isValidCoordinate(currentLat, currentLng) &&
        isValidCoordinate(hotelCtx.tonightHotel.lat, hotelCtx.tonightHotel.lng) &&
        haversineDistance(
          currentLat,
          currentLng,
          hotelCtx.tonightHotel.lat,
          hotelCtx.tonightHotel.lng
        ) < 0.05) ||
      currentStopId.includes('hotel-checkin') ||
      currentStopId.includes('freshen-up') ||
      currentStopId.includes('hotel-break');

    const returnLeg = isAlreadyAtTonightHotel
      ? undefined
      : buildLeg(
          currentStopId,
          currentName,
          currentLat,
          currentLng,
          `hotel-end-day-${dayNumber}`,
          `Return: ${hotelCtx.tonightHotel.name}`,
          hotelCtx.tonightHotel.lat,
          hotelCtx.tonightHotel.lng,
          currentMinutes
        );

    const finalArrivalMin =
      currentMinutes + (returnLeg && returnLeg.hasValidCoordinates !== false ? returnLeg.durationMinutes : 0);

    scheduledStops.push(
      stampStopISO({
        id: `hotel-end-day-${dayNumber}`,
        kind: 'hotel_end',
        constraintType: 'user_planned',
        title: `Return: ${hotelCtx.tonightHotel.name}`,
        lat: hotelCtx.tonightHotel.lat,
        lng: hotelCtx.tonightHotel.lng,
        arrivalTime: minutesToTime(finalArrivalMin),
        departureTime: minutesToTime(finalArrivalMin),
        durationMinutes: 0,
        legBefore: returnLeg,
        conflicts: [],
        routeValid: returnLeg ? returnLeg.hasValidCoordinates !== false : true,
        scheduleFeasible: true,
      })
    );
  }

  // Calculate totals (only counting verified legs)
  let totalTravelMinutes = 0;
  let totalDistanceKm = 0;
  let totalVisitMinutes = 0;

  for (const s of scheduledStops) {
    if (s.legBefore && s.legBefore.hasValidCoordinates !== false) {
      totalTravelMinutes += s.legBefore.durationMinutes;
      totalDistanceKm += s.legBefore.distanceKm;
    }
    if (
      s.kind === 'place' ||
      s.kind === 'hotel_break' ||
      s.kind === 'blocked_period' ||
      s.kind === 'hotel_check_in' ||
      s.kind === 'freshen_up'
    ) {
      totalVisitMinutes += s.durationMinutes;
    }
  }

  const criticalConflicts = conflicts.filter((c) => c.severity === 'critical');
  const isFeasible = criticalConflicts.length === 0;

  let pacing: 'Relaxed' | 'Comfortable' | 'Brisk' | 'Overloaded' = 'Comfortable';
  const totalActiveMinutes = totalTravelMinutes + totalVisitMinutes;
  if (totalActiveMinutes > 660) {
    pacing = 'Overloaded';
  } else if (totalActiveMinutes > 480) {
    pacing = 'Brisk';
  } else if (totalActiveMinutes < 240) {
    pacing = 'Relaxed';
  }

  return {
    dayNumber,
    dateStr,
    dateISO,
    timezone,
    stops: scheduledStops,
    totalTravelMinutes,
    totalVisitMinutes,
    totalDistanceKm: Math.round(totalDistanceKm * 10) / 10,
    conflicts,
    outliers: dbscan.outliers,
    isFeasible,
    pacing,
  };
}

/**
 * Optimizes ONLY flexible visit sequences using Nearest Neighbor + 2-Opt heuristic,
 * respecting morning/afternoon/evening preferences and never modifying hard-fixed places.
 */
export function optimizeFlexibleOrder(
  startLoc: { lat: number; lng: number },
  places: Place[],
  endLoc: { lat: number; lng: number }
): Place[] {
  if (places.length <= 1) return [...places];

  // Keep hard-fixed / timed-entry places anchored in relative chronological slots
  const flexible = places.filter(
    (p) => p.constraintType !== 'hard_fixed' && !p.timedEntryTicket && !p.desiredStartTime
  );
  const fixed = places
    .filter((p) => p.constraintType === 'hard_fixed' || p.timedEntryTicket || p.desiredStartTime)
    .sort((a, b) => {
      const ta = a.desiredStartTime || a.ticketTime || '12:00';
      const tb = b.desiredStartTime || b.ticketTime || '12:00';
      return timeToMinutes(ta) - timeToMinutes(tb);
    });

  if (flexible.length <= 1) {
    // Interleave fixed chronologically with single flexible
    if (flexible.length === 0) return fixed;
    return [...fixed, ...flexible];
  }

  const morningPlaces = flexible.filter((p) => p.preferredTimeOfDay === 'morning');
  const eveningPlaces = flexible.filter((p) => p.preferredTimeOfDay === 'evening');
  const anytimePlaces = flexible.filter(
    (p) => !p.preferredTimeOfDay || p.preferredTimeOfDay === 'anytime' || p.preferredTimeOfDay === 'afternoon'
  );

  let orderedFlexible: Place[];
  if (morningPlaces.length > 0 || eveningPlaces.length > 0) {
    const orderedMorning = solveTSP(startLoc, morningPlaces, endLoc);
    const lastMorning = orderedMorning[orderedMorning.length - 1] || startLoc;
    const orderedAnytime = solveTSP(lastMorning, anytimePlaces, endLoc);
    const lastAnytime = orderedAnytime[orderedAnytime.length - 1] || lastMorning;
    const orderedEvening = solveTSP(lastAnytime, eveningPlaces, endLoc);
    orderedFlexible = [...orderedMorning, ...orderedAnytime, ...orderedEvening];
  } else {
    orderedFlexible = solveTSP(startLoc, flexible, endLoc);
  }

  // Merge fixed places chronologically without changing their times
  if (fixed.length === 0) return orderedFlexible;

  const result: Place[] = [];
  const remainingFlex = [...orderedFlexible];
  for (const fx of fixed) {
    const fxMin = timeToMinutes(fx.desiredStartTime || fx.ticketTime || '12:00');
    // Morning fixed goes early, evening fixed goes late
    if (fxMin < 11 * 60) {
      result.push(fx);
    } else {
      while (remainingFlex.length > 0 && remainingFlex[0].preferredTimeOfDay === 'morning') {
        result.push(remainingFlex.shift()!);
      }
      if (fxMin >= 17 * 60) {
        while (remainingFlex.length > 0 && remainingFlex[0].preferredTimeOfDay !== 'evening') {
          result.push(remainingFlex.shift()!);
        }
      }
      result.push(fx);
    }
  }
  result.push(...remainingFlex);
  return result;
}

function solveTSP(
  startLoc: { lat: number; lng: number },
  places: Place[],
  endLoc: { lat: number; lng: number }
): Place[] {
  if (places.length <= 1) return [...places];

  const unvisited = [...places];
  const route: Place[] = [];
  let currentLat = startLoc.lat;
  let currentLng = startLoc.lng;

  while (unvisited.length > 0) {
    let bestIdx = 0;
    let bestDist = Infinity;

    for (let i = 0; i < unvisited.length; i++) {
      const p = unvisited[i];
      const dist = haversineDistance(currentLat, currentLng, p.lat, p.lng);
      const effective = dist >= 0 ? dist : 99999;
      if (effective < bestDist) {
        bestDist = effective;
        bestIdx = i;
      }
    }

    const nextPlace = unvisited.splice(bestIdx, 1)[0];
    route.push(nextPlace);
    currentLat = nextPlace.lat;
    currentLng = nextPlace.lng;
  }

  if (route.length >= 3) {
    let improved = true;
    let iterations = 0;

    const calcTotalDistance = (r: Place[]): number => {
      const legDist = (aLat: number, aLng: number, bLat: number, bLng: number) => {
        const d = haversineDistance(aLat, aLng, bLat, bLng);
        return d >= 0 ? d : 50;
      };
      let d = legDist(startLoc.lat, startLoc.lng, r[0].lat, r[0].lng);
      for (let i = 0; i < r.length - 1; i++) {
        d += legDist(r[i].lat, r[i].lng, r[i + 1].lat, r[i + 1].lng);
      }
      d += legDist(r[r.length - 1].lat, r[r.length - 1].lng, endLoc.lat, endLoc.lng);
      return d;
    };

    let bestDist = calcTotalDistance(route);

    while (improved && iterations < 50) {
      improved = false;
      iterations++;

      for (let i = 0; i < route.length - 1; i++) {
        for (let k = i + 1; k < route.length; k++) {
          const newRoute = twoOptSwap(route, i, k);
          const newDist = calcTotalDistance(newRoute);
          if (newDist < bestDist - 0.05) {
            route.splice(0, route.length, ...newRoute);
            bestDist = newDist;
            improved = true;
            break;
          }
        }
        if (improved) break;
      }
    }
  }

  return route;
}

function twoOptSwap(route: Place[], i: number, k: number): Place[] {
  const newRoute: Place[] = [];
  for (let c = 0; c < i; c++) newRoute.push(route[c]);
  for (let c = k; c >= i; c--) newRoute.push(route[c]);
  for (let c = k + 1; c < route.length; c++) newRoute.push(route[c]);
  return newRoute;
}

export function getDateForDay(startDateStr: string, dayNumber: number): string {
  try {
    const parts = (startDateStr || '').split('-').map(Number);
    if (parts.length === 3 && !parts.some(isNaN)) {
      const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + (dayNumber - 1)));
      return d.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        weekday: 'short',
        timeZone: 'UTC',
      });
    }
    const d = new Date(startDateStr);
    d.setDate(d.getDate() + (dayNumber - 1));
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', weekday: 'short' });
  } catch {
    return `Day ${dayNumber}`;
  }
}
