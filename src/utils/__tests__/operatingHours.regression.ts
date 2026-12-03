import assert from 'node:assert/strict';
import {
  evaluateOperatingHours,
  findBestAlternativeOpenDay,
  formatOperatingHoursLabel,
  resolveOperatingHoursForDate,
} from '../operatingHours';
import { buildDaySchedule } from '../optimizer';
import { evaluateOpeningHoursForVisit, scoreAndRankRestaurants } from '../restaurantScoring';
import { clusterDiningCandidates } from '../clustering';
import {
  Place,
  RestaurantCandidate,
  TripConfig,
} from '../../types/itinerary';

function createBaseTripConfig(overrides: Partial<TripConfig> = {}): TripConfig {
  const baseHotel = {
    name: 'Hotel Riu Plaza España Base',
    address: 'Plaza de España, Madrid',
    lat: 40.4239,
    lng: -3.7115,
  };
  return {
    id: 'trip-test-1',
    title: 'Madrid Operating Hours Test',
    destination: 'Madrid, Spain',
    timezone: 'Europe/Madrid',
    startDate: '2026-06-01', // Monday
    numDays: 3,
    dailyStartTime: '09:00',
    dailyEndTime: '23:00',
    hotel: baseHotel,
    dailyStartLocation: baseHotel,
    dailyEndLocation: baseHotel,
    checkInTime: '15:00',
    checkOutTime: '11:00',
    enableHotelBreak: false,
    preferences: {
      maxWalkingMinutesPerLeg: 25,
      defaultTransportMode: 'walking',
      nightModePreference: 'taxi',
      nightStartTime: '20:00',
      dietaryPreferences: [],
    },
    ...overrides,
  };
}

function createPlace(overrides: Partial<Place> = {}): Place {
  return {
    id: 'place-1',
    name: 'Test Attraction',
    category: 'attraction',
    address: 'Madrid, Spain',
    lat: 40.4239,
    lng: -3.7115,
    expectedDurationMin: 90,
    priority: 'must_visit',
    verification: 'verified',
    ...overrides,
  };
}

function runTest(name: string, fn: () => void) {
  try {
    fn();
    console.log(`PASS: ${name}`);
  } catch (err) {
    console.error(`FAIL: ${name}`);
    throw err;
  }
}

// 1. Hotel Riu Plaza España: 11:00–01:00, visit 19:25–20:55 -> Valid, no conflict, no Move to Day 2
runTest('Hotel Riu Plaza España (11:00–01:00) visit 19:25–20:55 is valid with zero conflicts', () => {
  const tripConfig = createBaseTripConfig({
    dayLogistics: {
      1: { day: 1, arrivalMode: 'already_here' },
    },
  });

  const hotelRiu = createPlace({
    id: 'riu-plaza-espana',
    name: 'Hotel Riu Plaza España',
    category: 'viewpoint',
    lat: 40.4239,
    lng: -3.7115,
    expectedDurationMin: 90,
    desiredStartTime: '19:25',
    hasSpecificStartTime: true,
    openHours: { open: '11:00', close: '01:00' },
  });

  const directEval = evaluateOperatingHours({
    openHours: hotelRiu.openHours,
    visitDateISO: '2026-06-01',
    visitStartMin: 19 * 60 + 25,
    visitEndMin: 20 * 60 + 55,
    timeZone: 'Europe/Madrid',
  });

  assert.equal(directEval.isValid, true);
  assert.equal(directEval.status, 'open');
  assert.equal(directEval.relevantSession?.isOvernight, true);

  const schedule = buildDaySchedule(1, tripConfig, [hotelRiu], []);
  const riuStop = schedule.stops.find((s) => s.place?.id === 'riu-plaza-espana');
  assert.ok(riuStop, 'Hotel Riu Plaza España should be present in Day 1 schedule');
  assert.equal(riuStop.arrivalTime, '19:25');
  assert.equal(riuStop.departureTime, '20:55');
  assert.equal(
    riuStop.conflicts.filter((c) => c.type === 'operating_hours').length,
    0,
    'Must not report any operating_hours conflict'
  );
  assert.equal(
    schedule.conflicts.filter((c) => c.suggestedAction?.actionType === 'move_day').length,
    0,
    'Must not suggest moving a valid attraction to Day 2'
  );
  assert.equal(
    formatOperatingHoursLabel(hotelRiu.openHours, false, '2026-06-01'),
    '11:00 AM – 1:00 AM (next day)'
  );
});

// 2. Post-midnight visit 00:15–00:45 belonging to previous day's 11:00–01:00 overnight session -> Valid
runTest('11:00–01:00 post-midnight visit 00:15–00:45 is valid on both Day 1 overflow and Day 2 early morning', () => {
  const openHours = { open: '11:00', close: '01:00' };

  // Day 1 overflow (24:15–24:45 relative to Day 1)
  const day1Overflow = evaluateOperatingHours({
    openHours,
    visitDateISO: '2026-06-01',
    visitStartMin: 24 * 60 + 15,
    visitEndMin: 24 * 60 + 45,
    timeZone: 'Europe/Madrid',
  });
  assert.equal(day1Overflow.isValid, true);
  assert.equal(day1Overflow.status, 'open');
  assert.equal(day1Overflow.belongsToPreviousDaySession, true);

  // Day 2 early morning (00:15–00:45 on 2026-06-02 belonging to 2026-06-01's 11:00–01:00 session)
  const day2Early = evaluateOperatingHours({
    openHours,
    visitDateISO: '2026-06-02',
    visitStartMin: 15,
    visitEndMin: 45,
    timeZone: 'Europe/Madrid',
  });
  assert.equal(day2Early.isValid, true);
  assert.equal(day2Early.status, 'open');
  assert.equal(day2Early.belongsToPreviousDaySession, true);

  // Full scheduler on Day 2 starting at 00:00 with timed stop at 00:15–00:45
  const tripConfig = createBaseTripConfig({
    dailyStartTime: '00:00',
  });
  const lateBar = createPlace({
    id: 'late-rooftop',
    name: 'Rooftop Lounge',
    expectedDurationMin: 30,
    desiredStartTime: '00:15',
    hasSpecificStartTime: true,
    openHours,
  });
  const day2Schedule = buildDaySchedule(2, tripConfig, [lateBar], []);
  const stop = day2Schedule.stops.find((s) => s.place?.id === 'late-rooftop');
  assert.ok(stop);
  assert.equal(stop.conflicts.filter((c) => c.type === 'operating_hours').length, 0);
});

// 3. Post-midnight visit 00:30–01:30 exceeds 01:00 close -> Closing conflict
runTest('11:00–01:00 visit 00:30–01:30 next day triggers closing-time conflict', () => {
  const openHours = { open: '11:00', close: '01:00' };

  const evalOverflow = evaluateOperatingHours({
    openHours,
    visitDateISO: '2026-06-01',
    visitStartMin: 24 * 60 + 30,
    visitEndMin: 25 * 60 + 30,
    timeZone: 'Europe/Madrid',
  });
  assert.equal(evalOverflow.isValid, false);
  assert.equal(evalOverflow.status, 'closes_before_visit_ends');
  assert.equal(evalOverflow.overtimeMinutes, 30);

  const evalDay2 = evaluateOperatingHours({
    openHours,
    visitDateISO: '2026-06-02',
    visitStartMin: 30,
    visitEndMin: 90,
    timeZone: 'Europe/Madrid',
  });
  assert.equal(evalDay2.isValid, false);
  assert.equal(evalDay2.status, 'closes_before_visit_ends');
  assert.equal(evalDay2.overtimeMinutes, 30);

  // Scheduler check: should raise closing conflict and NOT blindly suggest Day 2 since 00:30–01:30 also fails on Day 2
  const tripConfig = createBaseTripConfig({ dailyStartTime: '00:00' });
  const lateStop = createPlace({
    id: 'late-overrun',
    name: 'Midnight Skybar',
    expectedDurationMin: 60,
    desiredStartTime: '00:30',
    hasSpecificStartTime: true,
    openHours,
  });
  const sched = buildDaySchedule(2, tripConfig, [lateStop], []);
  const opConflict = sched.conflicts.find(
    (c) => c.id === 'close-late-overrun' && c.type === 'operating_hours'
  );
  assert.ok(opConflict, 'Should trigger closing-time conflict when visit ends at 01:30 vs 01:00 close');
  assert.equal(opConflict.severity, 'critical');
  assert.ok(opConflict.title.includes('1:00 AM (next day)'));
  assert.equal(
    opConflict.suggestedAction,
    undefined,
    'Should not suggest moving fixed 00:30–01:30 visit to another day that also closes at 1:00 AM'
  );
});

// 4. Standard daytime closing conflict: 09:00–17:00, visit 16:30–18:00 -> Closing conflict (60 mins past)
runTest('09:00–17:00 visit 16:30–18:00 triggers 60-minute closing conflict and recommends open Day 2', () => {
  const tripConfig = createBaseTripConfig();
  const museum = createPlace({
    id: 'daytime-museum',
    name: 'Prado Museum',
    expectedDurationMin: 90,
    desiredStartTime: '16:30',
    hasSpecificStartTime: true,
    openHours: { open: '09:00', close: '17:00' },
  });

  const evalRes = evaluateOperatingHours({
    openHours: museum.openHours,
    visitDateISO: '2026-06-01',
    visitStartMin: 16 * 60 + 30,
    visitEndMin: 18 * 60,
    timeZone: 'Europe/Madrid',
  });
  assert.equal(evalRes.isValid, false);
  assert.equal(evalRes.status, 'closes_before_visit_ends');
  assert.equal(evalRes.overtimeMinutes, 60);

  const flexibleMuseum: Place = { ...museum, desiredStartTime: undefined, hasSpecificStartTime: false };
  // Schedule on Day 2 (no check-in/checkout) after a late afternoon anchor so it arrives at 16:30 -> 18:00
  const priorStop = createPlace({
    id: 'prior-stop',
    name: 'Afternoon Tour',
    expectedDurationMin: 60,
    desiredStartTime: '15:30',
    hasSpecificStartTime: true,
  });
  const sched = buildDaySchedule(2, tripConfig, [priorStop, flexibleMuseum], []);
  const opConflict = sched.conflicts.find((c) => c.id === 'close-daytime-museum');
  assert.ok(opConflict, 'Closing conflict should be flagged');
  assert.equal(opConflict.severity, 'critical');
  assert.ok(
    opConflict.description.includes('60 mins past closing'),
    `Unexpected description: ${opConflict.description}`
  );
  assert.equal(opConflict.suggestedAction?.actionType, 'move_day');
  assert.equal(opConflict.suggestedAction?.targetDay, 3);
});

// 5. 24-hour attraction -> No closing conflict at any hour including across midnight
runTest('24-hour attraction produces no closing conflicts across evening or midnight visits', () => {
  const tripConfig = createBaseTripConfig({
    dayLogistics: { 1: { day: 1, arrivalMode: 'already_here' } },
  });

  const plaza = createPlace({
    id: 'plaza-mayor',
    name: 'Plaza Mayor',
    isOpen24Hours: true,
    openHours: { open: '00:00', close: '23:59', is24Hours: true },
    desiredStartTime: '23:30',
    hasSpecificStartTime: true,
    expectedDurationMin: 75, // ends 00:45 next calendar day
  });

  const evalCrossMidnight = evaluateOperatingHours({
    openHours: plaza.openHours,
    isOpen24Hours: true,
    visitDateISO: '2026-06-01',
    visitStartMin: 23 * 60 + 30,
    visitEndMin: 24 * 60 + 45,
    timeZone: 'Europe/Madrid',
  });
  assert.equal(evalCrossMidnight.isValid, true);
  assert.equal(evalCrossMidnight.status, 'open');

  const sched = buildDaySchedule(1, tripConfig, [plaza], []);
  const stop = sched.stops.find((s) => s.place?.id === 'plaza-mayor');
  assert.ok(stop);
  assert.equal(stop.conflicts.filter((c) => c.type === 'operating_hours').length, 0);
  assert.ok(
    stop.startDateTimeISO?.startsWith('2026-06-01T23:30:00'),
    `Expected start on 2026-06-01, got ${stop.startDateTimeISO}`
  );
  assert.ok(
    stop.endDateTimeISO?.startsWith('2026-06-02T00:45:00'),
    `Expected end rolled to 2026-06-02, got ${stop.endDateTimeISO}`
  );
});

// 6. Closed days & weekday-specific schedules
runTest('Closed weekdays and weekday-specific weeklyHours are enforced and never suggested as move targets', () => {
  const tripConfig = createBaseTripConfig(); // Day 1 Mon 2026-06-01, Day 2 Tue 2026-06-02, Day 3 Wed 2026-06-03

  // Closed Mon (1) & Tue (2), open Wed (3)
  const monTueClosedMuseum = createPlace({
    id: 'mon-tue-closed',
    name: 'Royal Palace Wing',
    expectedDurationMin: 90,
    desiredStartTime: '11:00',
    hasSpecificStartTime: true,
    openHours: {
      open: '10:00',
      close: '18:00',
      closedDays: [1, 2],
    },
  });

  const day1Sched = buildDaySchedule(1, tripConfig, [monTueClosedMuseum], []);
  const closedConflict = day1Sched.conflicts.find((c) => c.id === 'close-mon-tue-closed');
  assert.ok(closedConflict, 'Should flag Monday closure');
  assert.ok(closedConflict.title.includes('Closed on Monday'));
  assert.equal(
    closedConflict.suggestedAction?.targetDay,
    3,
    'Must skip Tuesday (also closed) and recommend Day 3 (Wednesday)'
  );

  // Weekly hours: Sunday (0) 11:00–01:00 overnight, Monday (1) closed, Tuesday (2) 12:00–22:00
  const sunOvernightMonClosed: Place['openHours'] = {
    open: '12:00',
    close: '22:00',
    weeklyHours: {
      0: { open: '11:00', close: '01:00' },
      1: { isClosed: true },
      2: { open: '12:00', close: '22:00' },
    },
  };

  // Monday 00:15–00:45 belongs to Sunday's overnight session -> VALID even though Monday daytime is closed!
  const monEarly = evaluateOperatingHours({
    openHours: sunOvernightMonClosed,
    visitDateISO: '2026-06-01', // Monday
    visitStartMin: 15,
    visitEndMin: 45,
    timeZone: 'Europe/Madrid',
  });
  assert.equal(monEarly.isValid, true);
  assert.equal(monEarly.belongsToPreviousDaySession, true);

  // Monday 13:00–14:00 -> CLOSED
  const monDaytime = evaluateOperatingHours({
    openHours: sunOvernightMonClosed,
    visitDateISO: '2026-06-01',
    visitStartMin: 13 * 60,
    visitEndMin: 14 * 60,
    timeZone: 'Europe/Madrid',
  });
  assert.equal(monDaytime.isValid, false);
  assert.equal(monDaytime.status, 'closed_day');

  // Verify resolveOperatingHoursForDate
  assert.equal(resolveOperatingHoursForDate(sunOvernightMonClosed, false, '2026-05-31').isOvernight, true);
  assert.equal(resolveOperatingHoursForDate(sunOvernightMonClosed, false, '2026-06-01').isClosed, true);
  assert.equal(resolveOperatingHoursForDate(sunOvernightMonClosed, false, '2026-06-02').isOvernight, false);

  // Verify findBestAlternativeOpenDay returns null if all trip days are closed
  const allClosedPlace = createPlace({
    openHours: { open: '10:00', close: '18:00', closedDays: [1, 2, 3] },
  });
  assert.equal(
    findBestAlternativeOpenDay(allClosedPlace, 1, tripConfig, 600, 690, 'Europe/Madrid'),
    null
  );
});

// 7. Restaurant scoring & recommendation filtering respects overnight carryover and closed days
runTest('Restaurant scoring handles overnight hours, post-midnight carryover, and closed weekdays', () => {
  const baseSignal = {
    vegetarian: 'yes' as const,
    vegan: 'unknown' as const,
    eggetarian: 'unknown' as const,
    pescatarian: 'unknown' as const,
    halal: 'unknown' as const,
    kosher: 'unknown' as const,
    jain: 'unknown' as const,
    glutenFree: 'unknown' as const,
    dairyFree: 'unknown' as const,
    allergenInfoAvailable: false,
    explicitAllergenTags: [],
  };

  const lateTapas: RestaurantCandidate = {
    id: 'rest-overnight',
    name: 'Sobrino Midnight Tapas',
    category: 'restaurant',
    address: 'Gran Via, Madrid',
    lat: 40.4239,
    lng: -3.7115,
    cuisines: ['spanish', 'tapas'],
    cuisineLabel: 'Spanish Tapas',
    source: 'OpenStreetMap Overpass',
    openHours: { open: '11:00', close: '01:00' },
    dietarySignals: baseSignal,
  };

  const closedMondayCafe: RestaurantCandidate = {
    id: 'rest-closed-mon',
    name: 'Closed Monday Bistro',
    category: 'restaurant',
    address: 'Gran Via, Madrid',
    lat: 40.4241,
    lng: -3.7114,
    cuisines: ['spanish'],
    cuisineLabel: 'Spanish',
    source: 'OpenStreetMap Overpass',
    openHours: { open: '09:00', close: '23:00', closedDays: [1] },
    dietarySignals: baseSignal,
  };

  // Post-midnight meal 00:15–00:45 on Day 2 (2026-06-02) from Day 1's 11:00–01:00 overnight window
  const evalMidnight = evaluateOpeningHoursForVisit(
    lateTapas,
    15,
    45,
    '2026-06-02',
    'Europe/Madrid'
  );
  assert.equal(evalMidnight.eligible, true);
  assert.equal(evalMidnight.status, 'open_during_window');

  // Evening scoring on Monday 2026-06-01 (19:00–21:00): keeps lateTapas, filters out closedMondayCafe
  const clusterResult = clusterDiningCandidates([lateTapas, closedMondayCafe], { epsKm: 1.0, minPts: 2 });
  const scored = scoreAndRankRestaurants({
    candidates: [lateTapas, closedMondayCafe],
    clusterResult,
    prevAnchor: { name: 'Plaza', lat: 40.4239, lng: -3.7115 },
    windowStart: '19:00',
    windowEnd: '21:00',
    mealType: 'dinner',
    preferredTransportMode: 'walking',
    foodPreferences: {
      strictDietaryRestrictions: [],
      generalDietaryPreferences: [],
      allergies: [],
      preferredCuisines: [],
      excludedCuisines: [],
      diningStyles: [],
      budgetTiers: [],
    },
    visitDateISO: '2026-06-01',
    timeZone: 'Europe/Madrid',
  });

  assert.equal(scored.length, 1);
  assert.equal(scored[0].candidate.id, 'rest-overnight');
});

console.log('All operating hours & conflict detection regression tests passed.');
