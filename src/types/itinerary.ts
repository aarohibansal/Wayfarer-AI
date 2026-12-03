export type Priority = 'must_visit' | 'preferred' | 'optional';

export type TransportMode = 'walking' | 'transit' | 'taxi' | 'driving';

export type ConstraintType = 'hard_fixed' | 'availability' | 'user_planned';

export type ArrivalMode = 'flight' | 'train' | 'car' | 'already_here';

export type DepartureMode =
  | 'flight'
  | 'train'
  | 'bus'
  | 'car'
  | 'other'
  | 'none'
  | 'already_here';

export type LuggageHandlingOption =
  | 'carry_along'
  | 'hotel_drop'
  | 'storage_service'
  | 'no_luggage';

export type PostCheckoutLuggageOption =
  | 'hotel_storage'
  | 'external_storage'
  | 'carry_along'
  | 'leave_immediately'
  | 'no_luggage';

export type LuggageStorageState =
  | 'not_stored'
  | 'stored_at_hotel'
  | 'stored_at_external_facility'
  | 'collected';

export type SchedulingEntityRole =
  | 'HOTEL_CHECKOUT'
  | 'LUGGAGE_STORAGE_DROPOFF'
  | 'AVAILABLE_TIME'
  | 'ATTRACTION'
  | 'LUGGAGE_PICKUP'
  | 'DEPARTURE_TRANSFER'
  | 'FINAL_DEPARTURE';

export type PreCheckInDecision =
  | 'attend_before_checkin'
  | 'check_in_first'
  | 'reschedule_or_remove';

export type PlaceCategory =
  | 'attraction'
  | 'cafe'
  | 'restaurant'
  | 'shopping'
  | 'viewpoint'
  | 'museum'
  | 'park'
  | 'neighborhood'
  | 'other';

export type WeekdayIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6; // 0 = Sunday ... 6 = Saturday

export interface DailyOperatingHours {
  open?: string; // "11:00"
  close?: string; // "01:00" (when <= open, interpreted as next calendar day)
  isClosed?: boolean;
  is24Hours?: boolean;
}

export interface OpenHours {
  open: string; // "09:00"
  close: string; // "18:00"
  closedDays?: number[]; // 0 = Sunday, 1 = Monday, etc.
  is24Hours?: boolean; // Open 24 hours (24/7)
  weeklyHours?: Partial<Record<WeekdayIndex, DailyOperatingHours | null>>;
}

export interface Place {
  id: string;
  name: string;
  category: PlaceCategory;
  address: string;
  lat: number;
  lng: number;
  expectedDurationMin: number;
  openHours?: OpenHours;
  isOpen24Hours?: boolean; // True if venue/park/viewpoint operates 24 hours daily
  preferredTimeOfDay?: 'morning' | 'afternoon' | 'evening' | 'anytime';
  priority: Priority;
  source?: string; // e.g. "Instagram Reel", "TikTok", "Google Maps"
  verification: 'verified' | 'estimated' | 'unverified';
  verificationNotes?: string;
  placeId?: string; // Verified geocoding place ID
  timedEntryTicket?: boolean;
  ticketTime?: string; // e.g. "14:30"
  desiredStartTime?: string; // e.g. "07:00" - customizable start time requested by user
  hasSpecificStartTime?: boolean; // True if traveler wants this spot to start at a specific time
  constraintType?: ConstraintType; // Distinguishes hard_fixed tickets/reservations from user_planned flexible spots
  luggagePermitted?: boolean; // Whether large bags/luggage are permitted here
  highlights?: string;
  assignedDay?: number | null; // null = in unassigned wishlist, 1..N = day number
  beforeCheckIn?: boolean; // True when scheduled during pre-check-in free time
  afterCheckOut?: boolean; // True when scheduled during post-checkout free time / exploration
  isAddedFoodStop?: boolean;
  dietaryTags?: string[];
  cuisine?: string;
  priceTier?: string;
  website?: string;
}

export interface GeocodeSuggestion {
  placeId: string;
  name: string;
  formattedAddress: string;
  lat: number;
  lng: number;
  category?: PlaceCategory | string;
  openHours?: OpenHours;
  isOpen24Hours?: boolean;
  matchesDestination: boolean;
  rawDetails?: any;
}

export interface BlockedPeriod {
  id: string;
  title: string;
  type:
    | 'flight'
    | 'check_in'
    | 'freshen_up'
    | 'check_out'
    | 'arrival_processing'
    | 'luggage_drop'
    | 'luggage_retrieval'
    | 'tour'
    | 'dinner'
    | 'train'
    | 'intercity_transit'
    | 'return_flight'
    | 'meeting'
    | 'hotel_break'
    | 'other';
  constraintType?: ConstraintType;
  day: number;
  startTime: string; // "14:00"
  endTime: string; // "16:00"
  startDateTimeISO?: string; // Timezone-aware ISO string e.g. "2026-10-15T14:00:00-10:00"
  endDateTimeISO?: string;
  location?: string;
  lat?: number;
  lng?: number;
  placeId?: string;
  bufferMinBefore?: number;
  bufferMinAfter?: number;
  notes?: string;
}

export interface LocationPoint {
  name: string;
  address: string;
  lat: number;
  lng: number;
  placeId?: string;
  useHotel?: boolean;
}

export interface HotelStay {
  id: string;
  hotel: LocationPoint;
  checkInDay: number;
  checkInDate?: string;
  checkOutDay: number;
  checkOutDate?: string;
  earliestCheckInTime: string; // Hotel's earliest permitted check-in time e.g. "14:00"
  latestCheckInTime?: string; // Optional hotel latest check-in deadline (only if specified)
  plannedCheckInTime?: string; // Traveler's target/locked check-in time (when specified/locked)
  checkInDurationMin?: number; // Duration for check-in process (default 15 mins)
  checkInIsUserLocked?: boolean; // Keep planned check-in time fixed (default false)
  isExactCheckInAppointment?: boolean; // Legacy alias for checkInIsUserLocked
  earlyCheckInConfirmed?: boolean; // Explicitly confirmed early check-in arrangement with hotel
  freshenUpDurationMin: number; // 60 to 300 mins
  checkOutTime?: string; // e.g. "11:00"
  acceptsEarlyLuggageStorage?: boolean;
  exploreBeforeCheckIn?: boolean;
}

export interface DayLogistics {
  day: number;
  // Arrival details (Day 1 or intercity arrival on Day N)
  arrivalMode?: ArrivalMode;
  arrivalDate?: string;
  arrivalTime?: string; // e.g. "11:00"
  arrivalLocation?: LocationPoint;
  arrivalProcessingDurationMin?: number; // Baggage claim, immigration, exiting airport
  travelToHotelBeforeActivities?: boolean;
  // Departure / Return flight / Intercity exit (Final Day & Travel Days)
  departureMode?: DepartureMode;
  departureDate?: string;
  departureTime?: string;
  departureConfirmed?: boolean;
  departureLocation?: LocationPoint;
  departureBufferMin?: number; // Desired airport/station arrival buffer before departure (e.g. 120 or 180 mins)
  departureProceduralBufferMin?: number; // Additional time for security, baggage, check-in
  departureSafetyBufferMin?: number; // Optional additional traveler safety buffer (mins)
  departureTransportMode?: TransportMode; // Preferred transport mode for reaching departure location
  // Smart hotel checkout scheduling (distinguishing deadline vs planned checkout)
  checkoutDeadline?: string; // Hotel's latest permitted checkout time e.g. "11:00"
  plannedCheckoutStart?: string; // Traveler's planned or confirmed checkout start e.g. "07:35" or "10:45"
  checkoutDurationMin?: number; // Checkout process duration (default 15 mins)
  checkoutIsUserLocked?: boolean; // True if traveler explicitly locked plannedCheckoutStart
  checkoutIsConfirmed?: boolean; // True if traveler confirmed suggested early or planned checkout
  // Pre-check-in luggage handling (Day 1 or hotel check-in day)
  hasLuggage?: boolean;
  luggageHandling?: LuggageHandlingOption;
  luggagePermittedAtDestination?: boolean;
  luggageStorageLocation?: LocationPoint;
  luggageDropOffDurationMin?: number; // Default 15 mins pre-check-in
  luggageRetrievalDurationMin?: number; // Default 15 mins
  // Post-checkout luggage storage & final-day pickup state
  postCheckoutLuggageHandling?: PostCheckoutLuggageOption;
  hotelPostCheckoutStorageConfirmed?: boolean;
  postCheckoutStorageLocation?: LocationPoint;
  postCheckoutStorageDeadline?: string; // Facility closing time or hotel storage pickup deadline e.g. "17:30"
  postCheckoutDropOffDurationMin?: number; // Default 10 mins
  postCheckoutPickupDurationMin?: number; // Default 10 mins
  luggageStorageState?: LuggageStorageState;
  luggageCollectedConfirmed?: boolean;
  // Confirmed decision when an event starts before check-in
  preCheckInDecision?: PreCheckInDecision;
  // User preference for dynamic available-time gaps (keyed by slotKey)
  freeTimePreferences?: Record<string, 'open' | 'left_empty' | 'rest_at_hotel'>;
}

export interface TripConfig {
  id: string;
  title: string;
  destination: string;
  timezone?: string; // IANA timezone e.g. "Pacific/Honolulu", "Asia/Tokyo", "Europe/Madrid"
  startDate: string; // "2026-10-15"
  numDays: number;
  hotel: LocationPoint;
  dailyStartLocation: LocationPoint;
  dailyEndLocation: LocationPoint;
  dailyStartTime: string; // "09:00"
  dailyEndTime?: string; // Optional (no set target end time on hotel)
  dayStartTimes?: Record<number, string>; // per-day departure override e.g. { 2: "06:30" }
  // Hotel Check-in details & constraints
  checkInDate?: string; // Defaults to startDate
  checkInTime?: string; // Legacy / synced earliest check-in time e.g. "15:00"
  earliestCheckInTime?: string; // Hotel's earliest permitted check-in time e.g. "15:00"
  latestCheckInTime?: string; // Optional hotel latest check-in deadline (never invented)
  plannedCheckInTime?: string; // Optional traveler-selected planned check-in time
  checkInDurationMin?: number; // Duration of check-in block (default 15 mins)
  checkInIsUserLocked?: boolean; // Keep planned check-in time fixed (default false)
  isExactCheckInAppointment?: boolean; // Legacy alias for checkInIsUserLocked
  earlyCheckInConfirmed?: boolean; // Only true if user confirms early check-in arrangement
  acceptsEarlyLuggageStorage?: boolean; // Never assume true unless confirmed
  day1ExplorePreference?: 'direct_to_hotel' | 'explore_before_checkin';
  checkOutTime?: string; // Hotel checkout deadline e.g. "11:00"
  checkOutDeadline?: string; // Canonical hotel checkout deadline (synced with checkOutTime)
  checkOutDurationMin?: number; // Default 15 mins checkout duration
  freshenUpDurationMin?: number; // 60 to 300 mins (1 hr to 5 hrs total check-in & freshen up time)
  hasCheckInOnDay1?: boolean;
  enableHotelBreak: boolean;
  hotelBreakStartTime?: string; // "14:00"
  hotelBreakDurationMin?: number; // 60 to 300 mins (1 hr to 5 hrs)
  // Multi-hotel stays & per-day arrival/departure/luggage logistics
  hotelStays?: HotelStay[];
  dayLogistics?: Record<number, DayLogistics>;
  preferences: {
    maxWalkingMinutesPerLeg: number; // e.g. 15
    defaultTransportMode: TransportMode;
    nightModePreference: TransportMode; // e.g. 'taxi'
    nightStartTime: string; // "19:00"
    dietaryPreferences: string[];
    foodPreferences?: FoodPreferences;
  };
  savedRestaurants?: SavedRestaurantItem[];
}

export type BudgetTier = 'budget' | 'moderate' | 'upscale' | 'fine_dining' | 'custom';

export type DiningStylePreference =
  | 'quick_meals'
  | 'sit_down'
  | 'cafes'
  | 'bakeries'
  | 'local_specialties'
  | 'popular_highly_rated'
  | 'hidden_gems';

export interface MealWindowConfig {
  breakfast: { start: string; end: string };
  lunch: { start: string; end: string };
  dinner: { start: string; end: string };
}

export interface RecommendationWeights {
  dietary: number; // default 0.30
  travelConvenience: number; // default 0.25
  cuisine: number; // default 0.15
  openingHours: number; // default 0.15
  budget: number; // default 0.10
  rating: number; // default 0.05
}

export interface FoodPreferences {
  strictDietaryRestrictions: string[];
  generalDietaryPreferences: string[];
  allergies: string[];
  customDietaryNotes?: string;
  preferredCuisines: string[];
  excludedCuisines: string[];
  budgetTiers: BudgetTier[];
  customPriceRange?: {
    min?: number;
    max?: number;
    currency?: string;
    label?: string;
  };
  diningStyles: DiningStylePreference[];
  mealWindows?: MealWindowConfig;
  scoringWeights?: RecommendationWeights;
}

export type OsmTagStatus = 'only' | 'yes' | 'limited' | 'no' | 'unknown';

export interface RestaurantCandidate {
  id: string;
  osmId?: string;
  placeId?: string;
  name: string;
  category: 'restaurant' | 'cafe' | 'bakery';
  address: string;
  neighborhood?: string;
  lat: number;
  lng: number;
  cuisines: string[];
  cuisineLabel: string;
  openingHoursRaw?: string;
  openHours?: OpenHours;
  openingHoursStatus?: 'open_during_window' | 'closed_during_window' | 'partially_open' | 'unverified';
  priceTier?: '$' | '$$' | '$$$' | '$$$$';
  priceVerified?: boolean;
  rating?: number;
  reviewCount?: number;
  website?: string;
  menuUrl?: string;
  phone?: string;
  source: 'OpenStreetMap Overpass' | 'OpenStreetMap Nominatim' | 'User Entered' | 'Trip Saved';
  dietarySignals: {
    vegetarian: OsmTagStatus;
    vegan: OsmTagStatus;
    eggetarian: OsmTagStatus;
    pescatarian: OsmTagStatus;
    halal: OsmTagStatus;
    kosher: OsmTagStatus;
    jain: OsmTagStatus;
    glutenFree: OsmTagStatus;
    dairyFree: OsmTagStatus;
    allergenInfoAvailable: boolean;
    explicitAllergenTags: string[];
    rawTags?: Record<string, string>;
  };
}

export interface DietaryEligibilityResult {
  eligible: boolean;
  suitabilityStatus: 'verified_match' | 'partial_or_unconfirmed' | 'unverified' | 'incompatible';
  statusLabel: string;
  warnings: string[];
  matchedTags: string[];
  compatibilityScore: number; // 0 to 1
  allergenCrossContactRisk: boolean;
}

export interface ScoredRestaurantRecommendation {
  candidate: RestaurantCandidate;
  clusterId: number; // -1 = DBSCAN noise/standalone (preserved, never discarded)
  clusterSize: number;
  anchorName: string;
  distanceFromAnchorKm: number;
  hasValidRouting: boolean;
  travelToRestaurantMin: number | null;
  travelToNextMin: number | null;
  detourAdditionalMinutes: number | null;
  detourAdditionalKm: number | null;
  suggestedDurationMin: number;
  fitsInWindow: boolean;
  fitMessage: string;
  dietaryResult: DietaryEligibilityResult;
  totalScore: number; // 0 to 100
  scoreBreakdown: {
    dietary: number;
    travelConvenience: number;
    cuisine: number;
    openingHours: number;
    budget: number;
    rating: number;
  };
  reasonSummary: string;
  isSavedFavorite?: boolean;
}

export type RecommendationContextMode =
  | 'available_time'
  | 'near_current_stop'
  | 'near_next_attraction'
  | 'near_hotel'
  | 'along_route'
  | 'anywhere_in_city';

export interface MealOpportunity {
  slotKey: string;
  dayNumber: number;
  mealType: 'breakfast' | 'lunch' | 'dinner' | 'cafe';
  mealLabel: string;
  windowStart: string;
  windowEnd: string;
  availableDurationMin: number;
  anchorName: string;
  anchorLat: number;
  anchorLng: number;
  nextTitle: string;
  nextLat: number;
  nextLng: number;
  promptText: string;
  isBeforeCheckIn: boolean;
  isBeforeDeparture?: boolean;
}

export interface SavedRestaurantItem {
  id: string;
  candidate: RestaurantCandidate;
  savedAt: number;
  isMustVisit?: boolean;
  discoveredFrom?: string; // e.g. "Instagram", "TikTok", "Friend", "Overpass"
  notes?: string;
  assignedDay?: number | null;
}

export interface ModeAlternative {
  durationMinutes: number;
  distanceKm: number;
  estimatedCost: string;
  effort: 'Low' | 'Moderate' | 'High';
  note?: string;
}

export interface ScheduledLeg {
  fromId: string;
  fromName: string;
  toId: string;
  toName: string;
  distanceKm: number;
  chosenMode: TransportMode;
  preferredMode?: TransportMode;
  recommendedMode?: TransportMode;
  durationMinutes: number;
  isNight: boolean;
  alternatives: Record<TransportMode, ModeAlternative>;
  isOverWalkingPreference: boolean;
  hasValidCoordinates?: boolean;
}

export interface Conflict {
  id: string;
  severity: 'critical' | 'warning' | 'info';
  type:
    | 'overlap_fixed'
    | 'travel_deficit'
    | 'operating_hours'
    | 'day_overload'
    | 'arrival_constraint'
    | 'outlier_detour'
    | 'departure_precedence'
    | 'before_checkin'
    | 'before_arrival'
    | 'luggage_required'
    | 'check_in_constraint'
    | 'unverified_route'
    | 'post_checkout_luggage'
    | 'departure_missing'
    | 'storage_deadline'
    | 'departure_overflow'
    | 'checkout_constraint';
  title: string;
  description: string;
  relatedPlaceIds: string[];
  requiresUserDecision?: boolean;
  decisionPrompt?: {
    question: string;
    promptKind:
      | 'pre_checkin_event'
      | 'luggage_handling'
      | 'arrival_impossible'
      | 'check_in_time'
      | 'post_checkout_luggage'
      | 'departure_missing'
      | 'storage_deadline'
      | 'departure_overflow'
      | 'early_checkout_suggestion'
      | 'locked_checkout_conflict';
    eventTime?: string;
    checkInTime?: string;
    arrivalTime?: string;
    departureTime?: string;
    isFixedEvent?: boolean;
  };
  suggestedAction?: {
    label: string;
    actionType:
      | 'move_day'
      | 'switch_mode'
      | 'remove_stop'
      | 'separate_excursion'
      | 'dismiss'
      | 'adjust_hotel_departure'
      | 'adjust_place_start_time'
      | 'choose_pre_checkin_decision'
      | 'choose_luggage_handling'
      | 'choose_post_checkout_luggage'
      | 'confirm_no_fixed_departure'
      | 'open_day_logistics'
      | 'shorten_place_duration'
      | 'move_after_checkin'
      | 'open_edit_hotel'
      | 'confirm_early_checkout'
      | 'unlock_auto_checkout'
      | 'unlock_auto_checkin';
    targetPlaceId?: string;
    targetDay?: number;
    targetMode?: TransportMode;
    newDepartureTime?: string;
    newPlaceStartTime?: string;
    newDurationMin?: number;
    newCheckoutTime?: string;
    preCheckInDecision?: PreCheckInDecision;
    luggageHandling?: LuggageHandlingOption;
    postCheckoutLuggageOption?: PostCheckoutLuggageOption;
  };
}

export interface AvailableTimeSlot {
  slotKey: string;
  day: number;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  previousStopId: string;
  previousStopName: string;
  previousLat: number;
  previousLng: number;
  nextFixedStopId: string;
  nextFixedStopTitle: string;
  nextFixedStartTime: string;
  nextFixedLat: number;
  nextFixedLng: number;
  travelToNextMin: number;
  isBeforeCheckIn: boolean;
  isBeforeDeparture?: boolean;
  latestSafeLeaveTime?: string;
  requiredTerminalArrivalTime?: string;
  luggagePickupRequired?: boolean;
  luggagePickupDurationMin?: number;
  luggagePickupLocationName?: string;
  travelToPickupMin?: number;
  travelToTerminalMin?: number;
  travelValidated: boolean;
  preference?: 'open' | 'left_empty' | 'rest_at_hotel';
}

export interface CheckoutMetadata {
  checkoutDeadline: string; // Hotel's official latest permitted checkout time e.g. "11:00"
  plannedCheckoutStart: string; // Planned or confirmed checkout start e.g. "07:35" or "10:45"
  plannedCheckoutEnd: string; // Planned checkout completion time e.g. "07:50" or "11:00"
  checkoutDurationMin: number;
  isUserLocked: boolean;
  isConfirmed: boolean;
  isAutoAdjustedEarly: boolean;
  suggestedCheckoutStart?: string;
  suggestedCheckoutEnd?: string;
  hasPostCheckoutGap: boolean;
  exceedsDeadline?: boolean;
  departureMode?: DepartureMode;
  departureTime?: string;
  deadlineDateTimeISO?: string;
  plannedStartDateTimeISO?: string;
  statusLabel: string;
}

export interface CheckInMetadata {
  hotelName: string;
  earliestCheckInTime: string; // Hotel's earliest permitted check-in time e.g. "15:00"
  latestCheckInTime?: string; // Optional hotel latest check-in deadline (only if specified)
  plannedCheckInStart: string; // Dynamically computed or locked check-in start e.g. "15:37"
  plannedCheckInEnd: string; // Check-in completion time e.g. "15:52"
  checkInDurationMin: number; // Default 15 mins
  freshenUpDurationMin: number;
  isUserLocked: boolean;
  earlyCheckInConfirmed: boolean;
  isAutoAdjustedLater: boolean;
  adjustmentMessage?: string;
  exceedsLatestDeadline?: boolean;
  beforeEarliestViolation?: boolean;
  missesLockedAppointment?: boolean;
  earliestDateTimeISO?: string;
  plannedStartDateTimeISO?: string;
  plannedEndDateTimeISO?: string;
  latestDateTimeISO?: string;
  statusLabel: string;
}

export interface ScheduledStop {
  id: string;
  kind:
    | 'hotel_start'
    | 'place'
    | 'blocked_period'
    | 'hotel_break'
    | 'hotel_end'
    | 'arrival'
    | 'arrival_processing'
    | 'luggage_drop'
    | 'luggage_retrieval'
    | 'available_time'
    | 'hotel_check_in'
    | 'freshen_up'
    | 'hotel_check_out'
    | 'departure_transit';
  entityRole?: SchedulingEntityRole;
  luggageState?: LuggageStorageState;
  constraintType?: ConstraintType;
  title: string;
  subtitle?: string;
  category?: PlaceCategory | string;
  place?: Place;
  blockedPeriod?: BlockedPeriod;
  availableSlot?: AvailableTimeSlot;
  checkoutMeta?: CheckoutMetadata;
  checkInMeta?: CheckInMetadata;
  lat: number;
  lng: number;
  arrivalTime: string;
  departureTime: string;
  startDateTimeISO?: string;
  endDateTimeISO?: string;
  durationMinutes: number;
  legBefore?: ScheduledLeg;
  conflicts: Conflict[];
  routeValid?: boolean; // True only when route coordinates and sequence are valid
  scheduleFeasible?: boolean; // False when stop violates hard constraints (e.g., before flight arrival)
  isOutlier?: boolean;
  outlierDetourKm?: number;
  outlierDetourMin?: number;
}

export interface DaySchedule {
  dayNumber: number;
  dateStr: string;
  dateISO?: string; // "2026-10-15"
  timezone?: string; // IANA timezone e.g. "Pacific/Honolulu"
  stops: ScheduledStop[];
  totalTravelMinutes: number;
  totalVisitMinutes: number;
  totalDistanceKm: number;
  conflicts: Conflict[];
  outliers: Place[];
  isFeasible: boolean;
  pacing: 'Relaxed' | 'Comfortable' | 'Brisk' | 'Overloaded';
}

export interface DBSCANClusterResult {
  clusterIndex: number; // -1 = noise/outlier, >= 0 = cluster id
  places: Place[];
}
