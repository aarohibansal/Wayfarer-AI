import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  AvailableTimeSlot,
  TripConfig,
  Place,
  BlockedPeriod,
  DaySchedule,
  TransportMode,
  LocationPoint,
  DayLogistics,
  HotelStay,
  PreCheckInDecision,
  LuggageHandlingOption,
  PostCheckoutLuggageOption,
  RestaurantCandidate,
  SavedRestaurantItem,
} from './types/itinerary';
import { TOKYO_TRIP_BUNDLE, PARIS_TRIP_BUNDLE } from './data/sampleTrips';
import {
  buildDaySchedule,
  optimizeFlexibleOrder,
  resolveDayLogisticsRole,
} from './utils/optimizer';
import { resolveEffectiveFoodPreferences } from './utils/dietaryFilter';
import {
  DeletedPlaceSnapshot,
  isProtectedLogisticsBlockedPeriod,
  removeBlockedPeriodFromTrip,
  removePlaceFromTrip,
  restorePlaceToTrip,
} from './utils/tripMutations';
import { DailyTimeline } from './components/DailyTimeline';
import { CreateTripModal } from './components/CreateTripModal';
import { AddSpotModal } from './components/AddSpotModal';
import { EditHotelModal, HotelTimingConfig } from './components/EditHotelModal';
import { EditDestinationModal } from './components/EditDestinationModal';
import { AddHotelBreakModal } from './components/AddHotelBreakModal';
import { DayLogisticsModal } from './components/DayLogisticsModal';
import { FoodDiscoveryModal } from './components/FoodDiscoveryModal';
import { TripSettingsModal } from './components/TripSettingsModal';
import { ExportModal } from './components/ExportModal';
import { HomePage, TripItem } from './components/HomePage';
import {
  formatDuration,
  formatTime12,
  inferTimezoneFromDestination,
  minutesToTime,
  timeToMinutes,
} from './utils/geo';
import {
  Compass,
  Plus,
  Share2,
  Utensils,
  Sparkles,
  Building,
  SlidersHorizontal,
  Check,
  Calendar,
  MapPin,
  Trash2,
  ArrowLeft,
  Pencil,
  ArrowUpDown,
  Coffee,
  Plane,
  AlertTriangle,
  GripVertical,
  Clock,
  ChevronDown,
  ChevronUp,
  Car,
  RotateCcw,
  X,
} from 'lucide-react';

// Default sample trips (Tokyo and Spain)
const INITIAL_TRIPS: TripItem[] = [
  {
    id: 'trip-tokyo',
    createdAt: Date.now() - 10000,
    config: TOKYO_TRIP_BUNDLE.config,
    places: TOKYO_TRIP_BUNDLE.places,
    blockedPeriods: TOKYO_TRIP_BUNDLE.blockedPeriods,
    legModeOverrides: {},
  },
  {
    id: 'trip-spain',
    createdAt: Date.now() - 5000,
    config: {
      ...PARIS_TRIP_BUNDLE.config,
      title: 'Barcelona & Spain 3-Day Discovery',
      destination: 'Barcelona, Spain',
      dailyStartTime: '09:00',
      dailyEndTime: '21:30',
      checkInTime: '15:00',
      freshenUpDurationMin: 120, // 2 hrs freshen-up time
      hasCheckInOnDay1: true,
      enableHotelBreak: true,
      hotelBreakStartTime: '14:30',
      hotelBreakDurationMin: 90,
      hotel: {
        name: 'Hotel Arts Barcelona',
        address: 'Marina 19-21, 08005 Barcelona, Spain',
        lat: 41.3879,
        lng: 2.1953,
        useHotel: true,
      },
    },
    places: [
      {
        id: 'spain-sagrada-familia',
        name: 'Basílica de la Sagrada Família',
        category: 'attraction',
        address: 'C/ de Mallorca 401, 08013 Barcelona, Spain',
        lat: 41.4036,
        lng: 2.1744,
        expectedDurationMin: 90,
        openHours: { open: '09:00', close: '18:00' },
        preferredTimeOfDay: 'morning',
        priority: 'must_visit',
        source: 'Research',
        verification: 'verified',
        verificationNotes: 'Gaudí masterpiece cathedral',
        highlights: 'Gaudí’s world-renowned basilica.',
        assignedDay: 1,
      },
      {
        id: 'spain-park-guell',
        name: 'Park Güell Mosaic Terraces',
        category: 'park',
        address: 'Gràcia, 08024 Barcelona, Spain',
        lat: 41.4145,
        lng: 2.1527,
        expectedDurationMin: 75,
        openHours: { open: '09:30', close: '19:30' },
        preferredTimeOfDay: 'afternoon',
        priority: 'must_visit',
        source: 'Research',
        verification: 'verified',
        verificationNotes: 'Timed entry ticket zone',
        highlights: 'Colorful mosaic lizard and sweeping panoramic views.',
        assignedDay: 1,
      },
      {
        id: 'spain-gothic-quarter',
        name: 'Barri Gòtic & Tapas Alleyways',
        category: 'neighborhood',
        address: 'Ciutat Vella, 08002 Barcelona, Spain',
        lat: 41.3828,
        lng: 2.1769,
        expectedDurationMin: 80,
        openHours: { open: '12:00', close: '23:30' },
        preferredTimeOfDay: 'evening',
        priority: 'must_visit',
        source: 'Instagram: BarcelonaTapas',
        verification: 'verified',
        verificationNotes: 'Atmospheric medieval alleys and pintxos bars',
        highlights: 'Medieval stone streets with lively evening tapas.',
        assignedDay: 1,
      },
      {
        id: 'spain-casa-batllo',
        name: 'Casa Batlló (Gaudí)',
        category: 'museum',
        address: 'Passeig de Gràcia 43, 08007 Barcelona, Spain',
        lat: 41.3917,
        lng: 2.1649,
        expectedDurationMin: 60,
        openHours: { open: '09:00', close: '20:00' },
        preferredTimeOfDay: 'morning',
        priority: 'preferred',
        source: 'Research',
        verification: 'verified',
        verificationNotes: 'Modernist residential palace with undulating stained glass',
        highlights: 'Iconic Gaudí residential facade.',
        assignedDay: 2,
      },
      {
        id: 'spain-boqueria-market',
        name: 'Mercat de la Boqueria & La Rambla',
        category: 'restaurant',
        address: 'La Rambla 91, 08001 Barcelona, Spain',
        lat: 41.3817,
        lng: 2.1716,
        expectedDurationMin: 60,
        openHours: { open: '08:00', close: '20:30' },
        preferredTimeOfDay: 'afternoon',
        priority: 'preferred',
        source: 'Traveler Bucket List',
        verification: 'verified',
        verificationNotes: 'Fresh tapas bars and juice counters',
        highlights: 'Famous historical food market.',
        assignedDay: 2,
      },
      {
        id: 'spain-bunkers-carmel',
        name: 'Bunkers del Carmel Sunset Viewpoint',
        category: 'viewpoint',
        address: 'Carrer de Marià Labèrnia, 08032 Barcelona, Spain',
        lat: 41.4193,
        lng: 2.1618,
        expectedDurationMin: 50,
        openHours: { open: '00:00', close: '23:59', is24Hours: true },
        isOpen24Hours: true,
        preferredTimeOfDay: 'evening',
        priority: 'preferred',
        source: 'TikTok: SunsetBarcelona',
        verification: 'verified',
        verificationNotes: 'Unobstructed 360-degree sunset panoramic overlook',
        highlights: 'Panoramic vista across the Barcelona coastline.',
        assignedDay: 2,
      },
      {
        id: 'spain-montserrat-monastery',
        name: 'Montserrat Monastery (Santa Maria de Montserrat)',
        category: 'attraction',
        address: '08199 Montserrat, Barcelona, Catalonia, Spain',
        lat: 41.5932,
        lng: 1.8375,
        expectedDurationMin: 240, // 4 hours (Half Day)
        openHours: { open: '07:30', close: '20:00' }, // Closes at 8:00 PM!
        preferredTimeOfDay: 'morning',
        priority: 'must_visit',
        source: 'Day Trip Wishlist',
        verification: 'verified',
        verificationNotes: 'Mountaintop Benedictine abbey (Closes at 8:00 PM)',
        highlights: 'Dramatic jagged mountain peaks, Black Madonna shrine, and funiculars.',
        assignedDay: null, // Wishlist
      },
    ],
    blockedPeriods: [],
    legModeOverrides: {},
  },
];

export default function App() {
  // Navigation view: 'home' vs 'trip'
  const [viewMode, setViewMode] = useState<'home' | 'trip'>('home');

  // All Trips state (saved in localStorage)
  const [trips, setTrips] = useState<TripItem[]>(() => {
    try {
      const raw = localStorage.getItem('wayfarer_all_trips_v4');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const hasMigratedMontserrat =
            localStorage.getItem('wayfarer_montserrat_migrated_v1') === '1';
          if (!hasMigratedMontserrat) {
            try {
              localStorage.setItem('wayfarer_montserrat_migrated_v1', '1');
            } catch {
              // ignore storage quota errors during initial read
            }
          }
          // Clean up any legacy duplicate block-sagrada-ticket; seed Montserrat ONLY once for pre-migration storage
          return parsed.map((t: TripItem) => {
            const cleanBlocked = (t.blockedPeriods || []).filter(
              (b) => b.id !== 'block-sagrada-ticket' && b.id !== 'block-day1-flight'
            );
            let places = t.places || [];
            if (
              !hasMigratedMontserrat &&
              t.id === 'trip-spain' &&
              !places.some((p) => p.name.toLowerCase().includes('montserrat'))
            ) {
              const montserratPlace = INITIAL_TRIPS[0].places.find(
                (p) => p.id === 'spain-montserrat-monastery'
              );
              if (montserratPlace) {
                places = [...places, montserratPlace];
              }
            }

            const cleanConfig = { ...t.config };
            delete (cleanConfig as any).arrivalDayAvailableTime;
            if (cleanConfig.dailyStartTime === '14:00' || cleanConfig.dailyStartTime === '14:30') {
              cleanConfig.dailyStartTime = '09:00';
            }
            if (!cleanConfig.checkInTime) {
              cleanConfig.checkInTime = '15:00';
            }
            if (!cleanConfig.earliestCheckInTime) {
              cleanConfig.earliestCheckInTime = cleanConfig.checkInTime;
            }
            if (!cleanConfig.timezone) {
              cleanConfig.timezone = inferTimezoneFromDestination(cleanConfig.destination);
            }
            if (cleanConfig.freshenUpDurationMin === undefined) {
              cleanConfig.freshenUpDurationMin = 120;
            }
            if (cleanConfig.checkInDurationMin === undefined) {
              cleanConfig.checkInDurationMin = 15;
            }
            if (cleanConfig.checkInIsUserLocked === undefined) {
              cleanConfig.checkInIsUserLocked = Boolean(cleanConfig.isExactCheckInAppointment);
            }
            if (cleanConfig.hasCheckInOnDay1 === undefined) {
              cleanConfig.hasCheckInOnDay1 = true;
            }
            if (!cleanConfig.preferences.foodPreferences) {
              cleanConfig.preferences = {
                ...cleanConfig.preferences,
                foodPreferences: resolveEffectiveFoodPreferences(
                  cleanConfig.preferences.dietaryPreferences
                ),
              };
            }
            if (!Array.isArray(cleanConfig.savedRestaurants)) {
              cleanConfig.savedRestaurants = [];
            }

            return {
              ...t,
              config: cleanConfig,
              places,
              blockedPeriods: cleanBlocked,
            };
          });
        }
      }
    } catch (e) {
      console.error(e);
    }
    return INITIAL_TRIPS;
  });

  const [activeTripId, setActiveTripId] = useState<string>(() => {
    return trips[0]?.id || 'trip-spain';
  });

  const currentTrip = useMemo(() => {
    return trips.find((t) => t.id === activeTripId) || trips[0];
  }, [trips, activeTripId]);

  const [activeDay, setActiveDay] = useState<number>(1);
  const [selectedStopId, setSelectedStopId] = useState<string | null>(null);

  // Modals
  const [isCreateTripModalOpen, setIsCreateTripModalOpen] = useState(false);
  const [isAddSpotModalOpen, setIsAddSpotModalOpen] = useState(false);
  const [activeAvailableSlot, setActiveAvailableSlot] = useState<AvailableTimeSlot | null>(null);
  const [isEditHotelModalOpen, setIsEditHotelModalOpen] = useState(false);
  const [isAddHotelBreakModalOpen, setIsAddHotelBreakModalOpen] = useState(false);
  const [isDayLogisticsModalOpen, setIsDayLogisticsModalOpen] = useState(false);
  const [editingHotelBreak, setEditingHotelBreak] = useState<BlockedPeriod | null>(null);
  const [editingPlace, setEditingPlace] = useState<Place | null>(null);
  const [isFoodModalOpen, setIsFoodModalOpen] = useState(false);
  const [foodModalSlot, setFoodModalSlot] = useState<AvailableTimeSlot | null>(null);
  const [foodModalMealType, setFoodModalMealType] = useState<
    'breakfast' | 'lunch' | 'dinner' | 'cafe'
  >('lunch');
  const [isTripSettingsModalOpen, setIsTripSettingsModalOpen] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<
    'accommodation' | 'timing' | 'blocked' | 'comfort' | 'food'
  >('accommodation');
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [isReplanning, setIsReplanning] = useState(false);
  const [notification, setNotification] = useState<{
    message: string;
    variant?: 'default' | 'error';
    actionLabel?: string;
    onAction?: () => void;
  } | null>(null);
  const notificationTimerRef = useRef<number | null>(null);
  const [pendingDeleteTarget, setPendingDeleteTarget] = useState<
    | { kind: 'place'; place: Place }
    | { kind: 'blocked'; blockedPeriod: BlockedPeriod }
    | { kind: 'trip'; trip: TripItem }
    | null
  >(null);
  const [lastDeletedPlace, setLastDeletedPlace] = useState<DeletedPlaceSnapshot | null>(null);
  const [draggedPlace, setDraggedPlace] = useState<Place | null>(null);
  const [dragOverDayTab, setDragOverDayTab] = useState<number | null>(null);
  const [showCrossDayTray, setShowCrossDayTray] = useState<boolean>(false);
  const [pendingDropConflict, setPendingDropConflict] = useState<{
    place: Place;
    slot: AvailableTimeSlot;
    title: string;
    description: string;
    overrunMin: number;
    maxFitDurationMin: number;
    canFitWithTaxi: boolean;
    taxiOverrides: Record<string, TransportMode>;
    proposedPlaces: Place[];
  } | null>(null);
  const [pendingModeConflict, setPendingModeConflict] = useState<{
    legKey: string;
    mode: TransportMode;
    fromName: string;
    toName: string;
    conflictTitle: string;
    conflictDescription: string;
  } | null>(null);

  const dismissNotification = () => {
    if (notificationTimerRef.current !== null) {
      window.clearTimeout(notificationTimerRef.current);
      notificationTimerRef.current = null;
    }
    setNotification(null);
  };

  const showNotification = (
    msgOrOpts:
      | string
      | {
          message: string;
          variant?: 'default' | 'error';
          actionLabel?: string;
          onAction?: () => void;
          durationMs?: number;
        }
  ) => {
    if (notificationTimerRef.current !== null) {
      window.clearTimeout(notificationTimerRef.current);
      notificationTimerRef.current = null;
    }
    const opts =
      typeof msgOrOpts === 'string'
        ? { message: msgOrOpts, variant: 'default' as const }
        : msgOrOpts;
    setNotification({
      message: opts.message,
      variant: opts.variant || 'default',
      actionLabel: opts.actionLabel,
      onAction: opts.onAction,
    });
    const duration = opts.durationMs ?? (opts.actionLabel ? 7000 : 3500);
    if (duration > 0) {
      notificationTimerRef.current = window.setTimeout(() => {
        setNotification(null);
        notificationTimerRef.current = null;
      }, duration);
    }
  };

  // Sync trips atomically to localStorage (prevents silent UI/persistence divergence)
  const saveTrips = (updated: TripItem[]): boolean => {
    try {
      localStorage.setItem('wayfarer_all_trips_v4', JSON.stringify(updated));
      setTrips(updated);
      return true;
    } catch (err) {
      console.error('Failed to persist itinerary updates to localStorage:', err);
      showNotification({
        message: 'Could not save itinerary changes to browser storage. Previous state preserved.',
        variant: 'error',
        actionLabel: 'Retry Save',
        durationMs: 9000,
        onAction: () => {
          if (saveTrips(updated)) {
            showNotification('Itinerary changes saved successfully.');
          }
        },
      });
      return false;
    }
  };

  const updateCurrentTrip = (updater: (prev: TripItem) => TripItem): boolean => {
    if (!currentTrip) return false;
    const updated = trips.map((t) => (t.id === currentTrip.id ? updater(t) : t));
    return saveTrips(updated);
  };

  // Open a specific trip
  const handleOpenTrip = (tripId: string) => {
    setActiveTripId(tripId);
    setActiveDay(1);
    setSelectedStopId(null);
    setViewMode('trip');
  };

  // Undo last deleted Place (restores at original day, exact index, & legModeOverrides)
  const handleUndoDelete = (snapshotToRestore?: DeletedPlaceSnapshot) => {
    const snap = snapshotToRestore || lastDeletedPlace;
    if (!snap) return;

    const targetTrip = trips.find((t) => t.id === snap.tripId);
    if (!targetTrip) {
      setLastDeletedPlace(null);
      return;
    }

    const restoredTrip = restorePlaceToTrip(targetTrip, snap);
    const updatedTrips = trips.map((t) => (t.id === restoredTrip.id ? restoredTrip : t));
    if (saveTrips(updatedTrips)) {
      setLastDeletedPlace(null);
      if (typeof snap.place.assignedDay === 'number' && activeTripId === snap.tripId) {
        setActiveDay(snap.place.assignedDay);
      }
      showNotification(`Restored "${snap.place.name}" to your itinerary.`);
    }
  };

  // Commit confirmed Place deletion by unique ID
  const executeRemovePlace = (placeId: string) => {
    if (!currentTrip) return;
    const { nextTrip, snapshot } = removePlaceFromTrip(currentTrip, placeId);
    if (!snapshot) return;

    try {
      localStorage.setItem('wayfarer_montserrat_migrated_v1', '1');
    } catch {
      // ignore storage errors
    }

    const updatedTrips = trips.map((t) => (t.id === currentTrip.id ? nextTrip : t));
    if (!saveTrips(updatedTrips)) {
      return;
    }

    if (selectedStopId === placeId) {
      setSelectedStopId(null);
    }

    setLastDeletedPlace(snapshot);
    showNotification({
      message: `${snapshot.place.name} removed from your itinerary.`,
      actionLabel: 'Undo',
      durationMs: 7500,
      onAction: () => handleUndoDelete(snapshot),
    });
  };

  // Request Destination deletion (opens accessible in-app confirmation modal; never uses native confirm())
  const handleRemovePlace = (placeId: string) => {
    if (!currentTrip) return;
    const place = currentTrip.places.find((p) => p.id === placeId);
    if (!place) return;
    setPendingDeleteTarget({ kind: 'place', place });
  };

  // Commit confirmed Blocked Period deletion by unique ID
  const executeRemoveBlockedPeriod = (blockedId: string) => {
    if (!currentTrip) return;
    const { nextTrip, snapshot } = removeBlockedPeriodFromTrip(currentTrip, blockedId);
    if (!snapshot) return;

    const updatedTrips = trips.map((t) => (t.id === currentTrip.id ? nextTrip : t));
    if (!saveTrips(updatedTrips)) {
      return;
    }

    if (selectedStopId === blockedId) {
      setSelectedStopId(null);
    }

    showNotification(`${snapshot.blockedPeriod.title} removed from your itinerary.`);
  };

  // Request Locked Booking / Timed Entry deletion (routes protected logistics blocks to hotel/logistics editor)
  const handleRemoveBlockedPeriod = (blockedId: string) => {
    if (!currentTrip) return;
    const bp = currentTrip.blockedPeriods.find((b) => b.id === blockedId);
    if (!bp) return;

    if (isProtectedLogisticsBlockedPeriod(bp)) {
      if (bp.type === 'check_in' || bp.type === 'check_out') {
        setIsEditHotelModalOpen(true);
        showNotification('Edit hotel check-in or checkout settings to update accommodation timing.');
      } else {
        setIsDayLogisticsModalOpen(true);
        showNotification('Edit day logistics to change confirmed flights or train transfers.');
      }
      return;
    }

    setPendingDeleteTarget({ kind: 'blocked', blockedPeriod: bp });
  };

  // Request Entire Trip deletion (opens in-app confirmation modal; never uses native confirm())
  const handleDeleteTrip = (tripIdToDelete: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const target = trips.find((t) => t.id === tripIdToDelete);
    if (!target) return;
    setPendingDeleteTarget({ kind: 'trip', trip: target });
  };

  const executeDeleteTrip = (tripToDelete: TripItem) => {
    const remaining = trips.filter((t) => t.id !== tripToDelete.id);
    if (!saveTrips(remaining)) return;

    if (activeTripId === tripToDelete.id) {
      if (remaining.length > 0) {
        setActiveTripId(remaining[0].id);
        setActiveDay(1);
      } else {
        setViewMode('home');
      }
    }
    showNotification(`Deleted trip "${tripToDelete.config.title}"`);
  };

  const confirmDeleteTarget = () => {
    const target = pendingDeleteTarget;
    if (!target) return;
    setPendingDeleteTarget(null);

    if (target.kind === 'place') {
      executeRemovePlace(target.place.id);
    } else if (target.kind === 'blocked') {
      executeRemoveBlockedPeriod(target.blockedPeriod.id);
    } else if (target.kind === 'trip') {
      executeDeleteTrip(target.trip);
    }
  };

  // Restore Default Sample Trips (Tokyo and Spain)
  const handleRestoreSamples = () => {
    saveTrips(INITIAL_TRIPS);
    setActiveTripId(INITIAL_TRIPS[0].id);
    setActiveDay(1);
    showNotification('Restored Tokyo and Spain sample itineraries');
  };

  // Create new custom trip: ADDED FROM LEFT SIDE (prepended to list)
  const handleCreateNewTrip = (
    newConfig: TripConfig,
    starterPlaces: Place[],
    starterBlocked: BlockedPeriod[]
  ) => {
    const newTrip: TripItem = {
      id: newConfig.id,
      createdAt: Date.now(),
      config: newConfig,
      places: starterPlaces,
      blockedPeriods: starterBlocked,
      legModeOverrides: {},
    };

    // Prepend so newer itineraries are added from the left side!
    const updated = [newTrip, ...trips.filter((t) => t.id !== newTrip.id)];
    saveTrips(updated);
    setActiveTripId(newConfig.id);
    setActiveDay(1);
    setSelectedStopId(null);
    setViewMode('trip'); // view the created trip immediately
    showNotification(`Created itinerary for ${newConfig.destination}!`);
  };

  // Compute Schedules for current trip
  const allDaysSchedules: DaySchedule[] = useMemo(() => {
    if (!currentTrip) return [];
    return Array.from({ length: currentTrip.config.numDays }, (_, i) => {
      const dayNum = i + 1;
      const assigned = currentTrip.places.filter((p) => p.assignedDay === dayNum);
      return buildDaySchedule(
        dayNum,
        currentTrip.config,
        assigned,
        currentTrip.blockedPeriods,
        currentTrip.legModeOverrides || {}
      );
    });
  }, [currentTrip]);

  const currentDaySchedule = allDaysSchedules[activeDay - 1] || allDaysSchedules[0];

  // Helper: insert or move a Place cleanly into an AvailableTimeSlot without duplicating
  const insertPlaceIntoSlotArray = (
    allPlaces: Place[],
    placeToInsert: Place,
    slot: AvailableTimeSlot,
    isExistingMove: boolean
  ): Place[] => {
    const withoutSource = isExistingMove
      ? allPlaces.filter((p) => p.id !== placeToInsert.id)
      : [...allPlaces];

    // If moving from another day or outside this time window, clear incompatible soft desiredStartTime
    // so the optimizer schedules it cleanly inside the chosen Available Time window.
    let normalizedPlace: Place = {
      ...placeToInsert,
      assignedDay: slot.day,
      beforeCheckIn: slot.isBeforeCheckIn,
      afterCheckOut: slot.isBeforeDeparture
        ? true
        : slot.nextFixedStopId?.includes('check-out')
        ? false
        : placeToInsert.afterCheckOut,
    };

    if (isExistingMove && normalizedPlace.desiredStartTime && !normalizedPlace.timedEntryTicket) {
      const targetMin = timeToMinutes(normalizedPlace.desiredStartTime);
      const winStart = timeToMinutes(slot.startTime);
      const winEnd = timeToMinutes(slot.nextFixedStartTime);
      if (targetMin < winStart || targetMin >= winEnd) {
        normalizedPlace = {
          ...normalizedPlace,
          desiredStartTime: undefined,
          hasSpecificStartTime: false,
        };
      }
    }

    const nextPlaces = [...withoutSource];
    const prevIdx = nextPlaces.findIndex((p) => p.id === slot.previousStopId);
    const nextIdx = nextPlaces.findIndex((p) => p.id === slot.nextFixedStopId);

    if (prevIdx !== -1) {
      nextPlaces.splice(prevIdx + 1, 0, normalizedPlace);
      return nextPlaces;
    }
    if (nextIdx !== -1) {
      nextPlaces.splice(nextIdx, 0, normalizedPlace);
      return nextPlaces;
    }

    // When dropping into pre-check-in slot before Hotel Check-In, keep before post-check-in items on that day
    if (slot.isBeforeCheckIn) {
      const firstPostCheckInIdx = nextPlaces.findIndex(
        (p) => p.assignedDay === slot.day && p.beforeCheckIn !== true
      );
      if (firstPostCheckInIdx !== -1) {
        nextPlaces.splice(firstPostCheckInIdx, 0, normalizedPlace);
        return nextPlaces;
      }
    }

    nextPlaces.push(normalizedPlace);
    return nextPlaces;
  };

  // Helper: run dry-run day simulation without mutating saved trip
  const simulateDaySchedule = (
    trip: TripItem,
    dayNum: number,
    candidatePlaces: Place[],
    candidateOverrides?: Record<string, TransportMode>
  ): DaySchedule => {
    const assigned = candidatePlaces.filter((p) => p.assignedDay === dayNum);
    return buildDaySchedule(
      dayNum,
      trip.config,
      assigned,
      trip.blockedPeriods,
      candidateOverrides ?? trip.legModeOverrides ?? {}
    );
  };

  // Change Transport Mode for a leg (checks for scheduling conflicts before applying)
  const handleLegModeChange = (legKey: string, mode: TransportMode) => {
    if (!currentTrip) return;
    const prevOverrides = currentTrip.legModeOverrides || {};
    if (prevOverrides[legKey] === mode) return;

    const candidateOverrides = { ...prevOverrides, [legKey]: mode };
    const sim = simulateDaySchedule(currentTrip, activeDay, currentTrip.places, candidateOverrides);
    const existingIds = new Set((currentDaySchedule?.conflicts || []).map((c) => c.id));
    const newlyIntroducedCritical = sim.conflicts.find(
      (c) =>
        c.severity === 'critical' &&
        !existingIds.has(c.id) &&
        (c.type === 'overlap_fixed' ||
          c.type === 'travel_deficit' ||
          c.type === 'operating_hours' ||
          c.type === 'departure_overflow' ||
          c.type === 'storage_deadline' ||
          c.id.startsWith('late-checkin-') ||
          c.id.startsWith('departure-late-'))
    );

    if (newlyIntroducedCritical) {
      const stopWithLeg = sim.stops.find(
        (s) => s.legBefore && `${s.legBefore.fromId}->${s.legBefore.toId}` === legKey
      );
      setPendingModeConflict({
        legKey,
        mode,
        fromName: stopWithLeg?.legBefore?.fromName || 'Previous stop',
        toName: stopWithLeg?.legBefore?.toName || 'Next stop',
        conflictTitle: newlyIntroducedCritical.title,
        conflictDescription: newlyIntroducedCritical.description,
      });
      return;
    }

    updateCurrentTrip((prev) => ({
      ...prev,
      legModeOverrides: candidateOverrides,
    }));
    showNotification(
      `Transport updated to ${mode === 'taxi' ? 'Uber / Taxi' : mode === 'transit' ? 'Public Transit' : 'Walking'}`
    );
  };

  const handleConfirmModeConflict = () => {
    if (!pendingModeConflict) return;
    const { legKey, mode } = pendingModeConflict;
    updateCurrentTrip((prev) => ({
      ...prev,
      legModeOverrides: {
        ...(prev.legModeOverrides || {}),
        [legKey]: mode,
      },
    }));
    setPendingModeConflict(null);
    showNotification(`Updated transport mode to ${mode} (schedule recalculated)`);
  };

  // Reusable slot insertion with feasibility & overflow check (shared by Drag-and-Drop and Restaurant Addition)
  const insertPlaceIntoSlotWithConflictCheck = (
    sourcePlace: Place,
    slot: AvailableTimeSlot,
    isExistingMove: boolean
  ) => {
    if (!currentTrip) return;

    const baselineSim = simulateDaySchedule(currentTrip, slot.day, currentTrip.places);
    const proposedPlaces = insertPlaceIntoSlotArray(
      currentTrip.places,
      sourcePlace,
      slot,
      isExistingMove
    );
    const sim = simulateDaySchedule(currentTrip, slot.day, proposedPlaces);

    const baselineIds = new Set(baselineSim.conflicts.map((c) => c.id));
    const droppedStop = sim.stops.find((s) => s.kind === 'place' && s.place?.id === sourcePlace.id);
    const checkInStop = sim.stops.find((s) => s.kind === 'hotel_check_in');

    // Detect newly caused critical conflict or overrun against fixed commitment
    const criticalConflict = sim.conflicts.find(
      (c) =>
        c.severity === 'critical' &&
        (c.relatedPlaceIds.includes(sourcePlace.id) ||
          (!baselineIds.has(c.id) &&
            (c.type === 'departure_overflow' ||
              c.type === 'storage_deadline' ||
              c.id.startsWith('late-checkin-') ||
              c.id.startsWith('departure-late-') ||
              c.id.startsWith('deficit-'))))
    );

    const isFeasible =
      !criticalConflict &&
      droppedStop?.scheduleFeasible !== false &&
      checkInStop?.scheduleFeasible !== false;

    if (!isFeasible) {
      // Compute overrun & check if shortening or switching to Uber/Taxi resolves fit
      const nextFixedMin = slot.isBeforeDeparture
        ? timeToMinutes(slot.nextFixedStartTime) -
          (slot.luggagePickupRequired
            ? (slot.luggagePickupDurationMin || 0) + (slot.travelToTerminalMin || 0)
            : 0)
        : timeToMinutes(slot.nextFixedStartTime);
      const legToPlaceDur = droppedStop?.legBefore?.durationMinutes || 0;
      const returnLegStop = sim.stops.find(
        (s) =>
          s.legBefore &&
          s.legBefore.fromId === sourcePlace.id &&
          s.legBefore.hasValidCoordinates !== false
      );
      const returnLegDur = returnLegStop?.legBefore?.durationMinutes || 0;

      const startAtPlaceMin = droppedStop
        ? timeToMinutes(droppedStop.arrivalTime)
        : timeToMinutes(slot.startTime) + legToPlaceDur;

      const deptStop = sim.stops.find((s) => s.kind === 'departure_transit');
      const deptOverrunMin =
        slot.isBeforeDeparture && deptStop && slot.requiredTerminalArrivalTime
          ? timeToMinutes(deptStop.arrivalTime) - timeToMinutes(slot.requiredTerminalArrivalTime)
          : 0;

      const rawOverrunMin =
        startAtPlaceMin + sourcePlace.expectedDurationMin + returnLegDur - nextFixedMin;
      const overrunMin = Math.max(5, deptOverrunMin, rawOverrunMin);
      const maxFitDurationMin = Math.max(
        0,
        Math.floor((sourcePlace.expectedDurationMin - overrunMin) / 5) * 5
      );

      // Test switching affected leg(s) to Uber/Taxi
      const taxiOverrides: Record<string, TransportMode> = {
        ...(currentTrip.legModeOverrides || {}),
      };
      if (droppedStop?.legBefore) {
        taxiOverrides[`${droppedStop.legBefore.fromId}->${droppedStop.legBefore.toId}`] = 'taxi';
      }
      if (returnLegStop?.legBefore) {
        taxiOverrides[`${returnLegStop.legBefore.fromId}->${returnLegStop.legBefore.toId}`] =
          'taxi';
      }
      if (slot.isBeforeDeparture && deptStop?.legBefore) {
        taxiOverrides[`${deptStop.legBefore.fromId}->${deptStop.legBefore.toId}`] = 'taxi';
      }
      const taxiSim = simulateDaySchedule(currentTrip, slot.day, proposedPlaces, taxiOverrides);
      const taxiCrit = taxiSim.conflicts.find(
        (c) =>
          c.severity === 'critical' &&
          (c.relatedPlaceIds.includes(sourcePlace.id) ||
            (!baselineIds.has(c.id) &&
              (c.type === 'departure_overflow' ||
                c.type === 'storage_deadline' ||
                c.id.startsWith('late-checkin-') ||
                c.id.startsWith('departure-late-'))))
      );
      const canFitWithTaxi = !taxiCrit && Object.keys(taxiOverrides).length > 0;

      const fixedLabel = slot.isBeforeCheckIn
        ? `${formatTime12(slot.nextFixedStartTime)} hotel check-in`
        : `${formatTime12(slot.nextFixedStartTime)} ${slot.nextFixedStopTitle}`;

      setPendingDropConflict({
        place: sourcePlace,
        slot,
        title: slot.isBeforeDeparture
          ? 'Scheduling conflict: This activity would make you late for your departure.'
          : `This activity cannot fit before your ${fixedLabel}.`,
        description:
          criticalConflict?.description ||
          `"${sourcePlace.name}" (${formatDuration(
            sourcePlace.expectedDurationMin
          )} + travel) exceeds this available window by ${formatDuration(
            overrunMin
          )}. Your fixed commitment remains untouched.`,
        overrunMin,
        maxFitDurationMin,
        canFitWithTaxi,
        taxiOverrides,
        proposedPlaces,
      });
      return;
    }

    // Validated & feasible — commit atomically
    updateCurrentTrip((prev) => ({
      ...prev,
      places: proposedPlaces,
    }));
    setActiveDay(slot.day);
    showNotification(
      `Scheduled "${sourcePlace.name}" into ${formatTime12(slot.startTime)}–${formatTime12(
        slot.nextFixedStartTime
      )} window`
    );
  };

  // Drop existing activity directly onto an Available Time card
  const handleDropPlaceInAvailableSlot = (placeId: string, slot: AvailableTimeSlot) => {
    if (!currentTrip) return;
    const sourcePlace = currentTrip.places.find((p) => p.id === placeId);
    if (!sourcePlace) return;
    insertPlaceIntoSlotWithConflictCheck(sourcePlace, slot, true);
  };

  // Drop existing activity onto another Place stop (same-day reorder or cross-day/cross-phase move)
  const handleDropPlaceAtStop = (sourcePlaceId: string, targetPlaceId: string) => {
    if (!currentTrip || sourcePlaceId === targetPlaceId) return;
    const sourcePlace = currentTrip.places.find((p) => p.id === sourcePlaceId);
    const targetPlace = currentTrip.places.find((p) => p.id === targetPlaceId);
    if (!sourcePlace || !targetPlace) return;

    const targetDay = targetPlace.assignedDay ?? activeDay;
    const sameDay = sourcePlace.assignedDay === targetDay;

    // Build proposed array without duplicating
    const withoutSource = currentTrip.places.filter((p) => p.id !== sourcePlaceId);
    const targetIdx = withoutSource.findIndex((p) => p.id === targetPlaceId);
    if (targetIdx === -1) return;

    const origSourceIdx = currentTrip.places.findIndex((p) => p.id === sourcePlaceId);
    const origTargetIdx = currentTrip.places.findIndex((p) => p.id === targetPlaceId);
    const insertIdx = sameDay && origSourceIdx < origTargetIdx ? targetIdx + 1 : targetIdx;

    let movedPlace: Place = {
      ...sourcePlace,
      assignedDay: targetDay,
      beforeCheckIn: targetPlace.beforeCheckIn,
      afterCheckOut: targetPlace.afterCheckOut,
    };
    if (!sameDay && movedPlace.desiredStartTime && !movedPlace.timedEntryTicket) {
      movedPlace = {
        ...movedPlace,
        desiredStartTime: undefined,
        hasSpecificStartTime: false,
      };
    }

    const proposedPlaces = [...withoutSource];
    proposedPlaces.splice(insertIdx, 0, movedPlace);

    // Validate against fixed commitments if moving into a pre-check-in phase
    if (targetPlace.beforeCheckIn) {
      const baselineSim = simulateDaySchedule(currentTrip, targetDay, currentTrip.places);
      const sim = simulateDaySchedule(currentTrip, targetDay, proposedPlaces);
      const baselineIds = new Set(baselineSim.conflicts.map((c) => c.id));
      const newCheckInOverlap = sim.conflicts.find(
        (c) =>
          c.severity === 'critical' &&
          !baselineIds.has(c.id) &&
          (c.type === 'overlap_fixed' || c.id.startsWith('late-checkin-'))
      );
      if (newCheckInOverlap) {
        showNotification(
          `Cannot drop "${sourcePlace.name}" before check-in: it exceeds your fixed check-in time.`
        );
        return;
      }
    }

    updateCurrentTrip((prev) => ({
      ...prev,
      places: proposedPlaces,
    }));
    showNotification(
      sameDay
        ? `Moved "${sourcePlace.name}" in Day ${targetDay} sequence`
        : `Moved "${sourcePlace.name}" to Day ${targetDay}`
    );
  };

  // Dropping onto a fixed commitment never alters or deletes the fixed commitment
  const handleDropOnFixedCommitment = (_placeId: string, targetStop: { title: string }) => {
    showNotification(
      `Cannot replace fixed commitment "${targetStop.title}". Drop onto an Available Time card instead.`
    );
  };

  const handleMovePlaceToDay = (placeId: string, targetDay: number | null) => {
    updateCurrentTrip((prev) => ({
      ...prev,
      places: prev.places.map((p) =>
        p.id === placeId
          ? {
              ...p,
              assignedDay: targetDay,
              beforeCheckIn: undefined,
              afterCheckOut: undefined,
              ...(p.desiredStartTime && !p.timedEntryTicket
                ? { desiredStartTime: undefined, hasSpecificStartTime: false }
                : {}),
            }
          : p
      ),
    }));
    showNotification(
      targetDay === null
        ? 'Moved destination to Wishlist'
        : `Moved destination to Day ${targetDay}`
    );
  };

  const handleAddPlace = (
    newPlace: Place,
    autoAdjustDeparture?: { day: number; newDepartureTime: string },
    targetSlot?: AvailableTimeSlot | null
  ) => {
    updateCurrentTrip((prev) => {
      let updatedConfig = prev.config;
      if (autoAdjustDeparture) {
        updatedConfig = {
          ...prev.config,
          dayStartTimes: {
            ...(prev.config.dayStartTimes || {}),
            [autoAdjustDeparture.day]: autoAdjustDeparture.newDepartureTime,
          },
        };
      }

      const nextPlaces = targetSlot
        ? insertPlaceIntoSlotArray(prev.places, newPlace, targetSlot, false)
        : [...prev.places, newPlace];

      return {
        ...prev,
        config: updatedConfig,
        places: nextPlaces,
      };
    });
    setActiveAvailableSlot(null);
    if (autoAdjustDeparture) {
      showNotification(
        `Added "${newPlace.name}" and adjusted Day ${autoAdjustDeparture.day} hotel departure to ${autoAdjustDeparture.newDepartureTime} (Timing Logical)`
      );
    } else {
      showNotification(`Added "${newPlace.name}" to Day ${newPlace.assignedDay || activeDay}`);
    }
  };

  const handleAdjustHotelDeparture = (day: number, newTime: string) => {
    updateCurrentTrip((prev) => ({
      ...prev,
      config: {
        ...prev.config,
        dayStartTimes: {
          ...(prev.config.dayStartTimes || {}),
          [day]: newTime,
        },
      },
    }));
    showNotification(`Adjusted Day ${day} hotel departure to ${newTime} (Timing Logical)`);
  };

  const handleAdjustPlaceStartTime = (placeId: string, newTime: string) => {
    updateCurrentTrip((prev) => ({
      ...prev,
      places: prev.places.map((p) =>
        p.id === placeId
          ? { ...p, desiredStartTime: newTime, hasSpecificStartTime: true }
          : p
      ),
    }));
    showNotification(`Adjusted destination start time to ${newTime}`);
  };

  const handleAddFoodStop = (
    foodPlace: Place,
    dayNum: number,
    slot?: AvailableTimeSlot
  ) => {
    if (slot && slot.day === dayNum) {
      insertPlaceIntoSlotWithConflictCheck(foodPlace, slot, false);
      return;
    }
    updateCurrentTrip((prev) => ({
      ...prev,
      places: [...prev.places, { ...foodPlace, assignedDay: dayNum }],
    }));
    showNotification(`Added ${foodPlace.name} to Day ${dayNum}`);
  };

  const handleSaveRestaurantForLater = (
    candidate: RestaurantCandidate,
    options?: { isMustVisit?: boolean; discoveredFrom?: string; assignedDay?: number | null }
  ) => {
    updateCurrentTrip((prev) => {
      const existing = prev.config.savedRestaurants || [];
      const idx = existing.findIndex(
        (item) =>
          item.candidate.id === candidate.id ||
          item.candidate.name.toLowerCase() === candidate.name.toLowerCase()
      );
      let nextSaved: SavedRestaurantItem[];
      if (idx >= 0) {
        nextSaved = existing.map((item, i) =>
          i === idx
            ? {
                ...item,
                isMustVisit:
                  options?.isMustVisit !== undefined ? options.isMustVisit : item.isMustVisit,
                discoveredFrom: options?.discoveredFrom || item.discoveredFrom,
              }
            : item
        );
      } else {
        nextSaved = [
          {
            id: `saved-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            candidate,
            savedAt: Date.now(),
            isMustVisit: Boolean(options?.isMustVisit),
            discoveredFrom: options?.discoveredFrom,
            assignedDay: options?.assignedDay ?? null,
          },
          ...existing,
        ];
      }

      return {
        ...prev,
        config: {
          ...prev.config,
          savedRestaurants: nextSaved,
        },
      };
    });
    showNotification(
      options?.isMustVisit
        ? `Saved "${candidate.name}" as Must-Visit`
        : `Saved "${candidate.name}" to your trip list`
    );
  };

  const handleRemoveSavedRestaurant = (id: string) => {
    updateCurrentTrip((prev) => ({
      ...prev,
      config: {
        ...prev.config,
        savedRestaurants: (prev.config.savedRestaurants || []).filter((s) => s.id !== id),
      },
    }));
    showNotification('Removed restaurant from saved list');
  };

  // Edit Hotel
  const handleEditHotel = () => {
    setIsEditHotelModalOpen(true);
  };

  const handleSaveEditedHotel = (
    updatedHotel: LocationPoint,
    startTime: string,
    endTime: string,
    hotelTiming?: HotelTimingConfig
  ) => {
    updateCurrentTrip((prev) => {
      // Remove any legacy Day 1 manual check_in blocked period so optimizer renders single authoritative check-in & freshen-up stops
      const updatedBlocked = prev.blockedPeriods.filter(
        (b) => !(b.day === 1 && b.type === 'check_in')
      );

      return {
        ...prev,
        config: {
          ...prev.config,
          timezone:
            prev.config.timezone || inferTimezoneFromDestination(prev.config.destination),
          hotel: updatedHotel,
          dailyStartLocation: prev.config.dailyStartLocation.useHotel
            ? updatedHotel
            : prev.config.dailyStartLocation,
          dailyEndLocation: prev.config.dailyEndLocation.useHotel
            ? updatedHotel
            : prev.config.dailyEndLocation,
          dailyStartTime: startTime,
          dailyEndTime: endTime,
          checkInDate: hotelTiming?.checkInDate ?? prev.config.checkInDate,
          earliestCheckInTime:
            hotelTiming?.earliestCheckInTime ?? prev.config.earliestCheckInTime,
          latestCheckInTime: hotelTiming
            ? hotelTiming.latestCheckInTime
            : prev.config.latestCheckInTime,
          plannedCheckInTime: hotelTiming
            ? hotelTiming.plannedCheckInTime
            : prev.config.plannedCheckInTime,
          checkInTime: hotelTiming?.checkInTime ?? prev.config.checkInTime,
          checkInDurationMin:
            hotelTiming?.checkInDurationMin ?? prev.config.checkInDurationMin,
          checkInIsUserLocked:
            hotelTiming?.checkInIsUserLocked ?? prev.config.checkInIsUserLocked,
          isExactCheckInAppointment:
            hotelTiming?.isExactCheckInAppointment ?? prev.config.isExactCheckInAppointment,
          earlyCheckInConfirmed:
            hotelTiming?.earlyCheckInConfirmed ?? prev.config.earlyCheckInConfirmed,
          acceptsEarlyLuggageStorage:
            hotelTiming?.acceptsEarlyLuggageStorage ?? prev.config.acceptsEarlyLuggageStorage,
          day1ExplorePreference:
            hotelTiming?.day1ExplorePreference ?? prev.config.day1ExplorePreference,
          checkOutTime: hotelTiming?.checkOutTime ?? prev.config.checkOutTime,
          freshenUpDurationMin:
            hotelTiming?.freshenUpDurationMin ?? prev.config.freshenUpDurationMin,
          hasCheckInOnDay1:
            hotelTiming?.hasCheckInOnDay1 ?? prev.config.hasCheckInOnDay1,
          enableHotelBreak:
            hotelTiming?.enableHotelBreak ?? prev.config.enableHotelBreak,
          hotelBreakStartTime:
            hotelTiming?.hotelBreakStartTime ?? prev.config.hotelBreakStartTime,
          hotelBreakDurationMin:
            hotelTiming?.hotelBreakDurationMin ?? prev.config.hotelBreakDurationMin,
        },
        blockedPeriods: updatedBlocked,
      };
    });
    setIsEditHotelModalOpen(false);
    showNotification(`Updated hotel base to "${updatedHotel.name}"`);
  };

  // Save Day Arrival / Flight / Luggage / Departure / Multi-Hotel Change
  const handleSaveDayLogistics = (
    dayNumber: number,
    logistics: DayLogistics,
    hotelStayForDay?: HotelStay | null,
    removeStayId?: string | null,
    updatedCheckOutTime?: string
  ) => {
    updateCurrentTrip((prev) => {
      let updatedStays = [...(prev.config.hotelStays || [])];
      if (removeStayId) {
        updatedStays = updatedStays.filter((s) => s.id !== removeStayId);
      }
      if (hotelStayForDay) {
        // Ensure Day 1 primary hotel stay exists if adding multi-hotel change on Day 2+
        if (updatedStays.length === 0) {
          updatedStays.push({
            id: 'stay-primary-day-1',
            hotel: prev.config.hotel,
            checkInDay: 1,
            checkInDate: prev.config.checkInDate || prev.config.startDate,
            checkOutDay: dayNumber,
            earliestCheckInTime:
              prev.config.earliestCheckInTime || prev.config.checkInTime || '15:00',
            latestCheckInTime: prev.config.latestCheckInTime,
            plannedCheckInTime: prev.config.plannedCheckInTime,
            checkInDurationMin: prev.config.checkInDurationMin ?? 15,
            checkInIsUserLocked: prev.config.checkInIsUserLocked ?? false,
            isExactCheckInAppointment: prev.config.isExactCheckInAppointment,
            earlyCheckInConfirmed: prev.config.earlyCheckInConfirmed,
            acceptsEarlyLuggageStorage: prev.config.acceptsEarlyLuggageStorage,
            freshenUpDurationMin: prev.config.freshenUpDurationMin ?? 120,
            checkOutTime: updatedCheckOutTime || prev.config.checkOutTime || '11:00',
          });
        }
        const idx = updatedStays.findIndex((s) => s.checkInDay === dayNumber);
        if (idx >= 0) {
          updatedStays[idx] = hotelStayForDay;
        } else {
          updatedStays.push(hotelStayForDay);
        }
      }

      return {
        ...prev,
        config: {
          ...prev.config,
          checkOutTime: updatedCheckOutTime ?? prev.config.checkOutTime,
          hotelStays: updatedStays.length > 0 ? updatedStays : undefined,
          dayLogistics: {
            ...(prev.config.dayLogistics || {}),
            [dayNumber]: logistics,
          },
        },
      };
    });
    setIsDayLogisticsModalOpen(false);
    showNotification(`Saved Day ${dayNumber} travel & luggage logistics`);
  };

  // Interactive Decision Handler: Event Before Hotel Check-In (Option A / B)
  const handlePreCheckInDecision = (dayNumber: number, decision: PreCheckInDecision) => {
    updateCurrentTrip((prev) => {
      const existing = prev.config.dayLogistics?.[dayNumber] || { day: dayNumber };
      return {
        ...prev,
        config: {
          ...prev.config,
          day1ExplorePreference:
            dayNumber === 1
              ? decision === 'attend_before_checkin'
                ? 'explore_before_checkin'
                : 'direct_to_hotel'
              : prev.config.day1ExplorePreference,
          dayLogistics: {
            ...(prev.config.dayLogistics || {}),
            [dayNumber]: {
              ...existing,
              preCheckInDecision: decision,
              travelToHotelBeforeActivities: decision === 'check_in_first',
            },
          },
        },
      };
    });
    showNotification(
      decision === 'attend_before_checkin'
        ? 'Planned pre-check-in event before hotel check-in'
        : 'Hotel check-in kept first — check-in time preserved'
    );
  };

  // Interactive Decision Handler: Luggage Handling
  const handleSelectLuggageHandling = (
    dayNumber: number,
    option: LuggageHandlingOption,
    extra?: { acceptsEarlyHotelStorage?: boolean; luggagePermitted?: boolean }
  ) => {
    updateCurrentTrip((prev) => {
      const existing = prev.config.dayLogistics?.[dayNumber] || { day: dayNumber };
      return {
        ...prev,
        config: {
          ...prev.config,
          acceptsEarlyLuggageStorage:
            extra?.acceptsEarlyHotelStorage !== undefined
              ? extra.acceptsEarlyHotelStorage
              : prev.config.acceptsEarlyLuggageStorage,
          dayLogistics: {
            ...(prev.config.dayLogistics || {}),
            [dayNumber]: {
              ...existing,
              hasLuggage: option !== 'no_luggage',
              luggageHandling: option,
              luggagePermittedAtDestination:
                extra?.luggagePermitted !== undefined
                  ? extra.luggagePermitted
                  : existing.luggagePermittedAtDestination,
            },
          },
        },
      };
    });
    showNotification('Updated luggage handling plan');
  };

  // Interactive Decision Handler: Final-Day Post-Checkout Luggage Storage
  const handleSelectPostCheckoutLuggage = (
    dayNumber: number,
    option: PostCheckoutLuggageOption,
    extra?: { hotelPostCheckoutStorageConfirmed?: boolean; deadline?: string }
  ) => {
    updateCurrentTrip((prev) => {
      const existing = prev.config.dayLogistics?.[dayNumber] || { day: dayNumber };
      const storageState =
        option === 'hotel_storage' && extra?.hotelPostCheckoutStorageConfirmed
          ? 'stored_at_hotel'
          : option === 'external_storage' && existing.postCheckoutStorageLocation
          ? 'stored_at_external_facility'
          : 'not_stored';

      return {
        ...prev,
        config: {
          ...prev.config,
          dayLogistics: {
            ...(prev.config.dayLogistics || {}),
            [dayNumber]: {
              ...existing,
              postCheckoutLuggageHandling: option,
              hotelPostCheckoutStorageConfirmed:
                option === 'hotel_storage'
                  ? extra?.hotelPostCheckoutStorageConfirmed ??
                    existing.hotelPostCheckoutStorageConfirmed ??
                    true
                  : existing.hotelPostCheckoutStorageConfirmed,
              postCheckoutStorageDeadline:
                extra?.deadline ?? existing.postCheckoutStorageDeadline,
              postCheckoutDropOffDurationMin: existing.postCheckoutDropOffDurationMin ?? 10,
              postCheckoutPickupDurationMin: existing.postCheckoutPickupDurationMin ?? 10,
              luggageStorageState: storageState,
            },
          },
        },
      };
    });
    showNotification('Updated post-checkout luggage storage plan');
  };

  const handleConfirmNoFixedDeparture = (dayNumber: number) => {
    updateCurrentTrip((prev) => {
      const existing = prev.config.dayLogistics?.[dayNumber] || { day: dayNumber };
      return {
        ...prev,
        config: {
          ...prev.config,
          dayLogistics: {
            ...(prev.config.dayLogistics || {}),
            [dayNumber]: {
              ...existing,
              departureMode: 'none',
              departureConfirmed: false,
            },
          },
        },
      };
    });
    showNotification('Set final day to open exploration (no fixed departure time)');
  };

  const handleConfirmEarlyCheckout = (dayNumber: number, plannedStart: string) => {
    updateCurrentTrip((prev) => {
      const existing = prev.config.dayLogistics?.[dayNumber] || { day: dayNumber };
      return {
        ...prev,
        config: {
          ...prev.config,
          dayLogistics: {
            ...(prev.config.dayLogistics || {}),
            [dayNumber]: {
              ...existing,
              plannedCheckoutStart: plannedStart,
              checkoutIsConfirmed: true,
            },
          },
        },
      };
    });
    showNotification(`Confirmed early hotel checkout at ${formatTime12(plannedStart)}`);
  };

  const handleUpdateCheckoutSettings = (
    dayNumber: number,
    updates: {
      plannedCheckoutStart?: string;
      checkoutDurationMin?: number;
      checkoutIsUserLocked?: boolean;
      checkoutIsConfirmed?: boolean;
    }
  ) => {
    updateCurrentTrip((prev) => {
      const existing = prev.config.dayLogistics?.[dayNumber] || { day: dayNumber };
      return {
        ...prev,
        config: {
          ...prev.config,
          dayLogistics: {
            ...(prev.config.dayLogistics || {}),
            [dayNumber]: {
              ...existing,
              plannedCheckoutStart: updates.plannedCheckoutStart,
              checkoutDurationMin: updates.checkoutDurationMin ?? existing.checkoutDurationMin,
              checkoutIsUserLocked:
                updates.checkoutIsUserLocked ?? existing.checkoutIsUserLocked,
              checkoutIsConfirmed:
                updates.checkoutIsConfirmed ?? existing.checkoutIsConfirmed,
            },
          },
        },
      };
    });
    showNotification(
      updates.plannedCheckoutStart
        ? `Updated planned checkout to ${formatTime12(updates.plannedCheckoutStart)}`
        : 'Reset hotel checkout to automatic scheduling'
    );
  };

  const handleUpdateCheckInSettings = (
    dayNumber: number,
    updates: {
      plannedCheckInTime?: string;
      checkInDurationMin?: number;
      checkInIsUserLocked?: boolean;
    }
  ) => {
    updateCurrentTrip((prev) => {
      const existingStay = prev.config.hotelStays?.find((s) => s.checkInDay === dayNumber);
      const updatedStays = existingStay
        ? prev.config.hotelStays!.map((s) =>
            s.checkInDay === dayNumber
              ? {
                  ...s,
                  plannedCheckInTime: updates.plannedCheckInTime,
                  checkInDurationMin: updates.checkInDurationMin ?? s.checkInDurationMin,
                  checkInIsUserLocked: updates.checkInIsUserLocked ?? s.checkInIsUserLocked,
                  isExactCheckInAppointment:
                    updates.checkInIsUserLocked ?? s.isExactCheckInAppointment,
                }
              : s
          )
        : prev.config.hotelStays;

      const isPrimaryDay1 = dayNumber === 1 || !existingStay;
      return {
        ...prev,
        config: {
          ...prev.config,
          hotelStays: updatedStays,
          ...(isPrimaryDay1
            ? {
                plannedCheckInTime: updates.plannedCheckInTime,
                checkInDurationMin: updates.checkInDurationMin ?? prev.config.checkInDurationMin,
                checkInIsUserLocked:
                  updates.checkInIsUserLocked ?? prev.config.checkInIsUserLocked,
                isExactCheckInAppointment:
                  updates.checkInIsUserLocked ?? prev.config.isExactCheckInAppointment,
              }
            : {}),
        },
      };
    });
    showNotification(
      updates.plannedCheckInTime && updates.checkInIsUserLocked
        ? `Locked check-in at ${formatTime12(updates.plannedCheckInTime)}`
        : updates.plannedCheckInTime
        ? `Updated planned check-in target to ${formatTime12(updates.plannedCheckInTime)}`
        : 'Reset hotel check-in to automatic scheduling'
    );
  };

  const handleSetFreeTimePreference = (
    dayNumber: number,
    slotKey: string,
    pref: 'open' | 'left_empty' | 'rest_at_hotel'
  ) => {
    updateCurrentTrip((prev) => {
      const existing = prev.config.dayLogistics?.[dayNumber] || { day: dayNumber };
      return {
        ...prev,
        config: {
          ...prev.config,
          dayLogistics: {
            ...(prev.config.dayLogistics || {}),
            [dayNumber]: {
              ...existing,
              freeTimePreferences: {
                ...(existing.freeTimePreferences || {}),
                [slotKey]: pref,
              },
            },
          },
        },
      };
    });
    showNotification(
      pref === 'rest_at_hotel'
        ? 'Marked free time as Rest / Wait at Hotel'
        : pref === 'left_empty'
        ? 'Marked free time as Left Open'
        : 'Restored open Available Time window'
    );
  };

  const handleShortenPlace = (placeId: string, newDurationMin: number) => {
    updateCurrentTrip((prev) => ({
      ...prev,
      places: prev.places.map((p) =>
        p.id === placeId ? { ...p, expectedDurationMin: Math.max(15, newDurationMin) } : p
      ),
    }));
    showNotification(`Shortened activity to ${formatDuration(Math.max(15, newDurationMin))} to fit before check-in`);
  };

  const handleMovePlaceAfterCheckIn = (placeId: string) => {
    updateCurrentTrip((prev) => ({
      ...prev,
      places: prev.places.map((p) =>
        p.id === placeId
          ? {
              ...p,
              beforeCheckIn: false,
              desiredStartTime: undefined,
              hasSpecificStartTime: false,
            }
          : p
      ),
    }));
    showNotification('Moved activity after hotel check-in (check-in kept fixed)');
  };

  const handleAddActivityInSlot = (slot: AvailableTimeSlot) => {
    setActiveDay(slot.day);
    setActiveAvailableSlot(slot);
    setIsAddSpotModalOpen(true);
  };

  // Add or Edit Hotel Break on active day
  const handleSaveHotelBreak = (breakData: {
    id?: string;
    day: number;
    startTime: string;
    durationMin: number;
    title: string;
    notes?: string;
  }) => {
    if (!currentTrip) return;
    const [sh, sm] = breakData.startTime.split(':').map(Number);
    const endMin = sh * 60 + sm + breakData.durationMin;
    const endTime = minutesToTime(endMin);

    const breakObj: BlockedPeriod = {
      id: breakData.id || `hotel-break-${Date.now()}`,
      title: breakData.title,
      type: 'hotel_break',
      day: breakData.day,
      startTime: breakData.startTime,
      endTime,
      location: currentTrip.config.hotel.name,
      lat: currentTrip.config.hotel.lat,
      lng: currentTrip.config.hotel.lng,
      bufferMinBefore: 10,
      bufferMinAfter: 0,
      notes: breakData.notes || `Hotel break at ${currentTrip.config.hotel.name}`,
    };

    updateCurrentTrip((prev) => {
      const exists = prev.blockedPeriods.some((b) => b.id === breakObj.id);
      return {
        ...prev,
        blockedPeriods: exists
          ? prev.blockedPeriods.map((b) => (b.id === breakObj.id ? breakObj : b))
          : [...prev.blockedPeriods, breakObj],
      };
    });

    setIsAddHotelBreakModalOpen(false);
    setEditingHotelBreak(null);
    showNotification(
      `Scheduled ${formatDuration(breakData.durationMin)} Hotel Break on Day ${breakData.day}`
    );
  };

  // Edit Destination / Spot
  const handleEditPlace = (place: Place) => {
    setEditingPlace(place);
  };

  const handleSaveEditedPlace = (
    updatedPlace: Place,
    autoAdjustDeparture?: { day: number; newDepartureTime: string }
  ) => {
    updateCurrentTrip((prev) => {
      let updatedConfig = prev.config;
      if (autoAdjustDeparture) {
        updatedConfig = {
          ...prev.config,
          dayStartTimes: {
            ...(prev.config.dayStartTimes || {}),
            [autoAdjustDeparture.day]: autoAdjustDeparture.newDepartureTime,
          },
        };
      }
      return {
        ...prev,
        config: updatedConfig,
        places: prev.places.map((p) => (p.id === updatedPlace.id ? updatedPlace : p)),
      };
    });
    setEditingPlace(null);
    if (autoAdjustDeparture) {
      showNotification(
        `Updated "${updatedPlace.name}" and adjusted Day ${autoAdjustDeparture.day} hotel departure to ${autoAdjustDeparture.newDepartureTime} (Timing Logical)`
      );
    } else {
      showNotification(`Updated destination "${updatedPlace.name}"`);
    }
  };

  // Drag & Drop / Arrow Reordering of places on the active day
  const handleReorderPlaces = (newOrderedPlaceIds: string[]) => {
    if (!currentTrip) return;
    const activePlaces = currentTrip.places.filter((p) => p.assignedDay === activeDay);
    const otherPlaces = currentTrip.places.filter((p) => p.assignedDay !== activeDay);

    const reordered: Place[] = [];
    newOrderedPlaceIds.forEach((id) => {
      const found = activePlaces.find((p) => p.id === id);
      if (found) reordered.push(found);
    });
    // Append any active places not in the list
    activePlaces.forEach((p) => {
      if (!reordered.some((r) => r.id === p.id)) {
        reordered.push(p);
      }
    });

    updateCurrentTrip((prev) => ({
      ...prev,
      places: [...otherPlaces, ...reordered],
    }));
    showNotification('Visit sequence updated!');
  };

  // AI Auto-Sequence for active day
  const handleAutoSequenceDay = () => {
    if (!currentTrip) return;
    const startLoc = currentTrip.config.dailyStartLocation.useHotel
      ? currentTrip.config.hotel
      : currentTrip.config.dailyStartLocation;
    const endLoc = currentTrip.config.dailyEndLocation.useHotel
      ? currentTrip.config.hotel
      : currentTrip.config.dailyEndLocation;

    const activePlaces = currentTrip.places.filter((p) => p.assignedDay === activeDay);
    if (activePlaces.length <= 1) return;

    const optimized = optimizeFlexibleOrder(startLoc, activePlaces, endLoc);
    const otherPlaces = currentTrip.places.filter((p) => p.assignedDay !== activeDay);

    updateCurrentTrip((prev) => ({
      ...prev,
      places: [...otherPlaces, ...optimized],
    }));
    showNotification(`Route order optimized for minimal travel time!`);
  };

  // Re-run AI Day Categorization & Scheduling
  const handleReCategorizeWithAI = async () => {
    if (!currentTrip || currentTrip.places.length === 0) return;
    setIsReplanning(true);
    showNotification('AI re-categorizing destinations into days and timings...');

    try {
      const res = await fetch('/api/agent/auto-plan-trip', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          destination: currentTrip.config.destination,
          numDays: currentTrip.config.numDays,
          hotel: currentTrip.config.hotel,
          spots: currentTrip.places.map((p) => ({ name: p.name, category: p.category })),
        }),
      });

      const data = await res.json();
      if (data.plannedDays && Array.isArray(data.plannedDays)) {
        const updatedPlaces = [...currentTrip.places];
        data.plannedDays.forEach((dayObj: any) => {
          const dayNum = dayObj.dayNumber || 1;
          (dayObj.spots || []).forEach((sp: any) => {
            const found = updatedPlaces.find(
              (p) => p.name.toLowerCase() === sp.name.toLowerCase()
            );
            if (found) {
              found.assignedDay = dayNum;
              if (sp.durationMinutes) found.expectedDurationMin = sp.durationMinutes;
            }
          });
        });
        updateCurrentTrip((prev) => ({ ...prev, places: updatedPlaces }));
        showNotification('Successfully re-categorized itinerary with AI!');
      }
    } catch (err) {
      console.error(err);
      showNotification('Could not re-categorize at this moment.');
    } finally {
      setIsReplanning(false);
    }
  };

  return (
    <div className="min-h-screen bg-neutral-50 flex flex-col text-neutral-900 font-sans selection:bg-pink-100">
      {/* Toast Notification (supports Undo Delete & Storage Retry actions) */}
      {notification && (
        <div
          role="status"
          className={`fixed top-4 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 text-xs font-semibold rounded-xl shadow-lg flex items-center gap-3 animate-fade-in max-w-md ${
            notification.variant === 'error'
              ? 'bg-rose-950 text-white border border-rose-500'
              : 'bg-slate-900 text-white border border-slate-700'
          }`}
        >
          {notification.variant === 'error' ? (
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
          ) : (
            <Check className="w-4 h-4 text-emerald-400 shrink-0" />
          )}
          <span className="leading-snug">{notification.message}</span>
          {notification.actionLabel && notification.onAction && (
            <button
              type="button"
              onClick={() => {
                const fn = notification.onAction!;
                dismissNotification();
                fn();
              }}
              className={`px-2.5 py-1 rounded-lg font-bold transition-colors cursor-pointer shrink-0 flex items-center gap-1 ${
                notification.variant === 'error'
                  ? 'bg-rose-600 hover:bg-rose-500 text-white'
                  : 'bg-white text-slate-900 hover:bg-emerald-100'
              }`}
            >
              <RotateCcw className="w-3 h-3" />
              <span>{notification.actionLabel}</span>
            </button>
          )}
          <button
            type="button"
            onClick={dismissNotification}
            aria-label="Dismiss notification"
            className="text-neutral-400 hover:text-white cursor-pointer shrink-0 p-0.5"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Global Navigation Header */}
      <header className="flex items-center justify-between gap-4 px-6 py-3.5 bg-white border-b border-neutral-200 sticky top-0 z-40">
        <div className="flex items-center gap-3">
          <button
            onClick={() => setViewMode('home')}
            className="flex items-center gap-2.5 text-left group cursor-pointer"
          >
            <div className="w-8 h-8 rounded-lg bg-slate-900 flex items-center justify-center text-white font-bold text-sm shadow-xs group-hover:bg-slate-800">
              W
            </div>
            <div>
              <span className="text-sm font-bold tracking-tight text-neutral-900 block leading-tight">
                Wayfarer
              </span>
              <span className="text-[11px] text-neutral-500 block">Personal Travel Planner</span>
            </div>
          </button>

          {viewMode === 'trip' && (
            <button
              onClick={() => setViewMode('home')}
              className="ml-3 px-2.5 py-1 text-xs font-semibold text-neutral-600 hover:text-neutral-900 bg-neutral-100 hover:bg-neutral-200 rounded-md transition-colors flex items-center gap-1 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>All Itineraries</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          {/* Trip Picker if on trip page */}
          {viewMode === 'trip' && trips.length > 0 && (
            <select
              value={activeTripId}
              onChange={(e) => {
                const val = e.target.value;
                if (val === '__new__') {
                  setIsCreateTripModalOpen(true);
                } else if (val === '__home__') {
                  setViewMode('home');
                } else {
                  handleOpenTrip(val);
                }
              }}
              className="text-xs font-bold py-1.5 px-3 bg-neutral-100 border border-neutral-200 rounded-lg text-neutral-800 hover:border-neutral-300 cursor-pointer max-w-[200px] truncate"
            >
              {trips.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.config.destination} ({t.config.numDays}D)
                </option>
              ))}
              <option value="__new__">+ Create New Trip...</option>
              <option value="__home__">← View All Trips</option>
            </select>
          )}

          {/* Primary Create New Trip Button */}
          <button
            onClick={() => setIsCreateTripModalOpen(true)}
            className="px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer shadow-xs whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Create New Trip</span>
          </button>

          {/* Export */}
          {viewMode === 'trip' && (
            <button
              onClick={() => setIsExportModalOpen(true)}
              className="p-1.5 text-neutral-500 hover:text-neutral-900 rounded-lg hover:bg-neutral-100 transition-colors cursor-pointer"
              title="Export Itinerary"
            >
              <Share2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </header>

      {/* VIEW MODE 1: Inviting Home Page with Itinerary Boxes */}
      {viewMode === 'home' && (
        <HomePage
          trips={trips}
          onSelectTrip={handleOpenTrip}
          onCreateNewTrip={() => setIsCreateTripModalOpen(true)}
          onDeleteTrip={handleDeleteTrip}
          onRestoreSamples={handleRestoreSamples}
        />
      )}

      {/* VIEW MODE 2: Individual Trip Page with Interactive Map at the Bottom */}
      {viewMode === 'trip' && currentTrip && (
        <div className="flex-1 flex flex-col">
          {/* Trip Hero Banner */}
          <section className="bg-white border-b border-neutral-200 px-6 py-4">
            <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2.5">
                  <h1 className="text-xl font-extrabold text-neutral-900 tracking-tight">
                    {currentTrip.config.title}
                  </h1>

                  <button
                    onClick={() => handleDeleteTrip(currentTrip.id)}
                    className="p-1.5 text-neutral-400 hover:text-rose-600 hover:bg-rose-50 rounded-md transition-colors cursor-pointer flex items-center gap-1 text-xs font-medium"
                    title={`Delete entire trip: ${currentTrip.config.title}`}
                  >
                    <Trash2 className="w-3.5 h-3.5 text-rose-500" />
                    <span className="text-rose-600 text-[11px] font-semibold">Delete Trip</span>
                  </button>
                </div>

                <div className="flex items-center gap-2 text-xs text-neutral-500 mt-1 flex-wrap">
                  <span className="flex items-center gap-1 font-semibold text-neutral-800">
                    <MapPin className="w-3.5 h-3.5 text-neutral-400" />
                    {currentTrip.config.destination}
                  </span>
                  <span>·</span>
                  <button
                    onClick={handleEditHotel}
                    className="flex items-center gap-1.5 text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200/80 px-2.5 py-1 rounded-md cursor-pointer transition-colors font-medium text-xs"
                    title="Change hotel base, check-in time, or freshen-up duration"
                  >
                    <Building className="w-3.5 h-3.5 text-blue-600" />
                    <span>Hotel: {currentTrip.config.hotel.name}</span>
                    {(currentTrip.config.earliestCheckInTime || currentTrip.config.checkInTime) && (
                      <span className="text-sky-800 bg-sky-100 font-mono font-bold px-1.5 py-0.2 rounded text-[11px] ml-0.5">
                        Earliest Check-In {formatTime12(currentTrip.config.earliestCheckInTime || currentTrip.config.checkInTime || '15:00')}
                      </span>
                    )}
                    <Pencil className="w-2.5 h-2.5 text-blue-500 ml-0.5" />
                  </button>
                  <span>·</span>
                  <span className="font-mono text-neutral-700 font-bold">
                    {currentTrip.config.numDays} Days
                  </span>
                  <span>·</span>
                  <span>{currentTrip.places.length} Destinations</span>
                  <span>·</span>
                  <span className="text-[11px] font-mono text-neutral-500 bg-neutral-100 px-1.5 py-0.5 rounded">
                    {currentTrip.config.timezone ||
                      inferTimezoneFromDestination(currentTrip.config.destination)}
                  </span>
                </div>
              </div>

              {/* Trip Actions */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() => setIsDayLogisticsModalOpen(true)}
                  className="px-3 py-1.5 text-xs font-semibold text-sky-900 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer"
                >
                  <Plane className="w-3.5 h-3.5 text-sky-600" />
                  <span>
                    {(() => {
                      const role = resolveDayLogisticsRole(activeDay, currentTrip.config);
                      if (role.isSingleDayTrip) return `Day ${activeDay} Arrival & Departure`;
                      if (role.isFinalDay) return `Day ${activeDay} Checkout & Departure`;
                      if (role.isFirstDay) return `Day 1 Arrival, Check-In & Luggage`;
                      return `Day ${activeDay} Optional Transfers`;
                    })()}
                  </span>
                </button>

                <button
                  onClick={() => setIsAddSpotModalOpen(true)}
                  className="px-3 py-1.5 text-xs font-semibold text-neutral-800 bg-neutral-100 hover:bg-neutral-200 rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Destination</span>
                </button>

                <button
                  onClick={handleReCategorizeWithAI}
                  disabled={isReplanning}
                  className="px-3 py-1.5 text-xs font-semibold text-amber-900 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                  <span>{isReplanning ? 'Categorizing...' : 'Re-Categorize with AI'}</span>
                </button>

                <button
                  onClick={() => {
                    setFoodModalSlot(null);
                    setFoodModalMealType('lunch');
                    setIsFoodModalOpen(true);
                  }}
                  className="px-3 py-1.5 text-xs font-semibold text-neutral-700 bg-white border border-neutral-200 hover:bg-neutral-50 rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer"
                >
                  <Utensils className="w-3.5 h-3.5 text-neutral-500" />
                  <span>Find Dining</span>
                </button>

                <button
                  onClick={() => {
                    setSettingsInitialTab('food');
                    setIsTripSettingsModalOpen(true);
                  }}
                  className="px-3 py-1.5 text-xs font-semibold text-neutral-700 bg-white border border-neutral-200 hover:bg-neutral-50 rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer"
                  title="Edit trip settings, dietary restrictions, allergies, cuisines & meal windows"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 text-neutral-500" />
                  <span>Food &amp; Trip Settings</span>
                </button>
              </div>
            </div>
          </section>

          {/* Horizontal Day Selector Segmented Tabs (also drop targets for cross-day moves) */}
          <section className="bg-neutral-50 border-b border-neutral-200 px-6 py-2.5">
            <div className="max-w-5xl mx-auto flex items-center justify-between gap-4 overflow-x-auto">
              <div className="flex items-center gap-2">
                {allDaysSchedules.map((day) => {
                  const isActive = activeDay === day.dayNumber;
                  const isDragOverTab = dragOverDayTab === day.dayNumber;
                  const placeCount = day.stops.filter((s) => s.kind === 'place').length;
                  return (
                    <button
                      key={day.dayNumber}
                      onClick={() => setActiveDay(day.dayNumber)}
                      onDragOver={(e) => {
                        e.preventDefault();
                        e.dataTransfer.dropEffect = 'move';
                        if (dragOverDayTab !== day.dayNumber) {
                          setDragOverDayTab(day.dayNumber);
                        }
                      }}
                      onDragLeave={() => setDragOverDayTab(null)}
                      onDrop={(e) => {
                        e.preventDefault();
                        setDragOverDayTab(null);
                        const sourceId = e.dataTransfer.getData('text/plain') || draggedPlace?.id;
                        setDraggedPlace(null);
                        if (sourceId) {
                          handleMovePlaceToDay(sourceId, day.dayNumber);
                          setActiveDay(day.dayNumber);
                        }
                      }}
                      className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-2 cursor-pointer ${
                        isDragOverTab
                          ? 'bg-emerald-600 text-white ring-2 ring-emerald-400 shadow-sm'
                          : isActive
                          ? 'bg-slate-900 text-white shadow-xs'
                          : 'bg-white border border-neutral-200 text-neutral-600 hover:bg-neutral-100'
                      }`}
                    >
                      <span>Day {day.dayNumber}</span>
                      <span
                        className={`text-[11px] font-mono ${
                          isDragOverTab
                            ? 'text-emerald-100'
                            : isActive
                            ? 'text-neutral-300'
                            : 'text-neutral-400'
                        }`}
                      >
                        {placeCount} spots
                      </span>
                    </button>
                  );
                })}
              </div>

              {currentDaySchedule && (
                <div className="text-xs text-neutral-500 font-medium hidden sm:block">
                  {currentDaySchedule.dateStr} · {Math.floor(currentDaySchedule.totalVisitMinutes / 60)}h{' '}
                  {currentDaySchedule.totalVisitMinutes % 60}m visit time
                </div>
              )}
            </div>
          </section>

          {/* Main Trip Body: Daily Schedule Timeline with Drag & Drop */}
          <main className="flex-1 max-w-4xl w-full mx-auto p-4 sm:p-6 space-y-6">
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-neutral-200/90 shadow-2xs">
                <div>
                  <h2 className="text-base font-extrabold text-neutral-900 tracking-tight">
                    Day {activeDay} Itinerary & Visit Sequence
                  </h2>
                  <p className="text-xs text-neutral-500 mt-0.5">
                    Drag activities onto Available Time blocks, between stops, or onto Day tabs to reschedule cleanly.
                  </p>
                </div>

                <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
                  {/* AI Auto-Sequence shortcut */}
                  <button
                    onClick={handleAutoSequenceDay}
                    className="px-3 py-1.5 text-xs font-bold text-slate-900 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-xl transition-all cursor-pointer flex items-center gap-1.5 shadow-2xs hover:shadow-xs"
                    title="Let AI re-sequence this day for the shortest travel time"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                    <span>Auto-Sequence (AI)</span>
                  </button>

                  <span className="text-xs text-neutral-700 font-mono font-bold bg-neutral-100 px-2.5 py-1 rounded-lg">
                    {currentDaySchedule?.stops.filter((s) => s.kind === 'place').length} stops
                  </span>
                </div>
              </div>

              {/* Quick-Drag Bar for Activities from Other Days or Wishlist */}
              {(() => {
                const otherDayOrWishlistPlaces = currentTrip.places.filter(
                  (p) => p.assignedDay !== activeDay
                );
                if (otherDayOrWishlistPlaces.length === 0) return null;
                return (
                  <div className="bg-white border border-neutral-200 rounded-2xl p-3 text-xs shadow-2xs">
                    <button
                      type="button"
                      onClick={() => setShowCrossDayTray((prev) => !prev)}
                      className="w-full flex items-center justify-between text-left cursor-pointer"
                    >
                      <span className="font-bold text-neutral-800 flex items-center gap-2">
                        <GripVertical className="w-3.5 h-3.5 text-emerald-600" />
                        <span>
                          Drag from Other Days or Wishlist into Day {activeDay} Available Time (
                          {otherDayOrWishlistPlaces.length})
                        </span>
                      </span>
                      <span className="text-[11px] font-semibold text-neutral-500 flex items-center gap-1">
                        <span>{showCrossDayTray ? 'Hide' : 'Show'}</span>
                        {showCrossDayTray ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                      </span>
                    </button>

                    {showCrossDayTray && (
                      <div className="flex flex-wrap gap-2 pt-3 mt-2 border-t border-neutral-100">
                        {otherDayOrWishlistPlaces.map((p) => (
                          <div
                            key={p.id}
                            draggable
                            onDragStart={(e) => {
                              e.dataTransfer.setData('text/plain', p.id);
                              e.dataTransfer.effectAllowed = 'move';
                              setDraggedPlace(p);
                            }}
                            onDragEnd={() => setDraggedPlace(null)}
                            className="flex items-center gap-2 px-3 py-1.5 bg-neutral-50 hover:bg-emerald-50 border border-neutral-300 hover:border-emerald-400 rounded-xl cursor-grab active:cursor-grabbing transition-colors select-none"
                            title={`Drag "${p.name}" onto an Available Time card on Day ${activeDay}`}
                          >
                            <GripVertical className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                            <span className="font-bold text-neutral-900">{p.name}</span>
                            <span className="font-mono text-[10px] bg-white border border-neutral-200 px-1.5 py-0.5 rounded text-neutral-700">
                              {formatDuration(p.expectedDurationMin)}
                            </span>
                            <span className="text-[10px] font-semibold text-neutral-500">
                              {p.assignedDay ? `Day ${p.assignedDay}` : 'Wishlist'}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Timeline with Drag & Drop and Edit Destination */}
              {currentDaySchedule && (
                <DailyTimeline
                  schedule={currentDaySchedule}
                  tripConfig={currentTrip.config}
                  draggedPlace={draggedPlace}
                  onDragPlaceStart={(p) => setDraggedPlace(p)}
                  onDragPlaceEnd={() => setDraggedPlace(null)}
                  onDropPlaceInAvailableSlot={handleDropPlaceInAvailableSlot}
                  onDropPlaceAtStop={handleDropPlaceAtStop}
                  onDropOnFixedCommitment={handleDropOnFixedCommitment}
                  onLegModeChange={handleLegModeChange}
                  onSelectStop={(id) => setSelectedStopId(id)}
                  selectedStopId={selectedStopId}
                  onMovePlaceToDay={handleMovePlaceToDay}
                  onRemovePlace={handleRemovePlace}
                  onRemoveBlockedPeriod={handleRemoveBlockedPeriod}
                  onEditPlace={handleEditPlace}
                  onEditHotel={handleEditHotel}
                  onReorderPlaces={handleReorderPlaces}
                  numDays={currentTrip.config.numDays}
                  onAddHotelBreak={() => {
                    setEditingHotelBreak(null);
                    setIsAddHotelBreakModalOpen(true);
                  }}
                  onEditHotelBreak={(bp) => {
                    setEditingHotelBreak(bp);
                    setIsAddHotelBreakModalOpen(true);
                  }}
                  onAdjustHotelDeparture={handleAdjustHotelDeparture}
                  onAdjustPlaceStartTime={handleAdjustPlaceStartTime}
                  onOpenDayLogistics={() => setIsDayLogisticsModalOpen(true)}
                  onPreCheckInDecision={handlePreCheckInDecision}
                  onSelectLuggageHandling={handleSelectLuggageHandling}
                  onAddActivityInSlot={handleAddActivityInSlot}
                  onSetFreeTimePreference={handleSetFreeTimePreference}
                  onShortenPlace={handleShortenPlace}
                  onMovePlaceAfterCheckIn={handleMovePlaceAfterCheckIn}
                  onSelectPostCheckoutLuggage={handleSelectPostCheckoutLuggage}
                  onConfirmNoFixedDeparture={handleConfirmNoFixedDeparture}
                  onConfirmEarlyCheckout={handleConfirmEarlyCheckout}
                  onUpdateCheckoutSettings={handleUpdateCheckoutSettings}
                  onUpdateCheckInSettings={handleUpdateCheckInSettings}
                  savedRestaurants={currentTrip.config.savedRestaurants || []}
                  onAddRestaurantInSlot={(place, slot) =>
                    handleAddFoodStop(place, slot.day, slot)
                  }
                  onSaveRestaurantForLater={(cand, markMustVisit) =>
                    handleSaveRestaurantForLater(cand, {
                      isMustVisit: Boolean(markMustVisit),
                    })
                  }
                  onOpenFoodPreferences={() => {
                    setSettingsInitialTab('food');
                    setIsTripSettingsModalOpen(true);
                  }}
                  onOpenFullDiningModal={(slot, mealType) => {
                    setFoodModalSlot(slot);
                    setFoodModalMealType(mealType);
                    setIsFoodModalOpen(true);
                  }}
                />
              )}

              {/* Inline Add Destination and Add Hotel Break Buttons */}
              <div className="flex flex-col sm:flex-row gap-2.5">
                <button
                  onClick={() => {
                    setActiveAvailableSlot(null);
                    setIsAddSpotModalOpen(true);
                  }}
                  className="flex-1 py-3.5 border-2 border-dashed border-neutral-300 hover:border-slate-800 text-neutral-600 hover:text-slate-900 rounded-2xl text-xs font-bold transition-all flex items-center justify-center gap-2 cursor-pointer bg-white hover:bg-neutral-50 shadow-2xs"
                >
                  <Plus className="w-4 h-4" />
                  <span>Add another destination or café to Day {activeDay}</span>
                </button>

                <button
                  onClick={() => {
                    setEditingHotelBreak(null);
                    setIsAddHotelBreakModalOpen(true);
                  }}
                  className="py-3 px-4.5 border-2 border-amber-300 bg-amber-50/90 hover:bg-amber-100 text-amber-950 rounded-2xl text-xs font-bold transition-all flex items-center justify-center gap-2 cursor-pointer shadow-2xs shrink-0"
                  title="Add a scheduled hotel break to freshen up, rest, or shower (1 to 5 hrs)"
                >
                  <Coffee className="w-4 h-4 text-amber-700" />
                  <span>+ Add Hotel Break (1-5h)</span>
                </button>
              </div>
            </div>
          </main>
        </div>
      )}

      {/* Modals */}
      {isCreateTripModalOpen && (
        <CreateTripModal
          onClose={() => setIsCreateTripModalOpen(false)}
          onCreateTrip={handleCreateNewTrip}
        />
      )}

      {isAddSpotModalOpen && currentTrip && (() => {
        const logDay = currentTrip.config.dayLogistics?.[activeDay];
        const arrReady =
          logDay?.arrivalMode && logDay.arrivalMode !== 'already_here' && logDay.arrivalTime
            ? minutesToTime(
                timeToMinutes(logDay.arrivalTime) + (logDay.arrivalProcessingDurationMin ?? 60)
              )
            : undefined;
        const stayCheckIn = currentTrip.config.hotelStays?.find(
          (s) => s.checkInDay === activeDay
        )?.earliestCheckInTime;
        const dayCheckIn =
          stayCheckIn ||
          (activeDay === 1 && currentTrip.config.hasCheckInOnDay1 !== false
            ? currentTrip.config.earliestCheckInTime || currentTrip.config.checkInTime || '15:00'
            : undefined);

        return (
          <AddSpotModal
            destination={currentTrip.config.destination}
            numDays={currentTrip.config.numDays}
            activeDay={activeDay}
            hotelDepartureTime={
              currentTrip.config.dayStartTimes?.[activeDay] ||
              currentTrip.config.dailyStartTime ||
              '09:00'
            }
            dayCheckInTime={dayCheckIn}
            dayArrivalReadyTime={arrReady}
            hotelLocation={currentTrip.config.hotel}
            availableSlot={activeAvailableSlot}
            onAddPlace={handleAddPlace}
            onClose={() => {
              setIsAddSpotModalOpen(false);
              setActiveAvailableSlot(null);
            }}
          />
        );
      })()}

      {isEditHotelModalOpen && currentTrip && (
        <EditHotelModal
          destination={currentTrip.config.destination}
          hotel={currentTrip.config.hotel}
          startDate={currentTrip.config.startDate}
          dailyStartTime={currentTrip.config.dailyStartTime}
          dailyEndTime={currentTrip.config.dailyEndTime}
          checkInDate={currentTrip.config.checkInDate}
          checkInTime={currentTrip.config.checkInTime}
          earliestCheckInTime={currentTrip.config.earliestCheckInTime}
          latestCheckInTime={currentTrip.config.latestCheckInTime}
          plannedCheckInTime={currentTrip.config.plannedCheckInTime}
          checkInDurationMin={currentTrip.config.checkInDurationMin}
          checkInIsUserLocked={currentTrip.config.checkInIsUserLocked}
          isExactCheckInAppointment={currentTrip.config.isExactCheckInAppointment}
          earlyCheckInConfirmed={currentTrip.config.earlyCheckInConfirmed}
          acceptsEarlyLuggageStorage={currentTrip.config.acceptsEarlyLuggageStorage}
          day1ExplorePreference={currentTrip.config.day1ExplorePreference}
          checkOutTime={currentTrip.config.checkOutTime}
          freshenUpDurationMin={currentTrip.config.freshenUpDurationMin}
          hasCheckInOnDay1={currentTrip.config.hasCheckInOnDay1}
          enableHotelBreak={currentTrip.config.enableHotelBreak}
          hotelBreakStartTime={currentTrip.config.hotelBreakStartTime}
          hotelBreakDurationMin={currentTrip.config.hotelBreakDurationMin}
          onSave={handleSaveEditedHotel}
          onClose={() => setIsEditHotelModalOpen(false)}
        />
      )}

      {isDayLogisticsModalOpen && currentTrip && (
        <DayLogisticsModal
          dayNumber={activeDay}
          tripConfig={currentTrip.config}
          onSave={handleSaveDayLogistics}
          onClose={() => setIsDayLogisticsModalOpen(false)}
        />
      )}

      {isAddHotelBreakModalOpen && currentTrip && (
        <AddHotelBreakModal
          hotelName={currentTrip.config.hotel.name}
          numDays={currentTrip.config.numDays}
          activeDay={activeDay}
          existingBreak={editingHotelBreak}
          onSaveBreak={handleSaveHotelBreak}
          onClose={() => {
            setIsAddHotelBreakModalOpen(false);
            setEditingHotelBreak(null);
          }}
        />
      )}

      {editingPlace && currentTrip && (() => {
        const placeDay = editingPlace.assignedDay || activeDay;
        const logDay = currentTrip.config.dayLogistics?.[placeDay];
        const arrReady =
          logDay?.arrivalMode && logDay.arrivalMode !== 'already_here' && logDay.arrivalTime
            ? minutesToTime(
                timeToMinutes(logDay.arrivalTime) + (logDay.arrivalProcessingDurationMin ?? 60)
              )
            : undefined;
        const stayCheckIn = currentTrip.config.hotelStays?.find(
          (s) => s.checkInDay === placeDay
        )?.earliestCheckInTime;
        const dayCheckIn =
          stayCheckIn ||
          (placeDay === 1 && currentTrip.config.hasCheckInOnDay1 !== false
            ? currentTrip.config.earliestCheckInTime || currentTrip.config.checkInTime || '15:00'
            : undefined);

        return (
          <EditDestinationModal
            destination={currentTrip.config.destination}
            place={editingPlace}
            hotelDepartureTime={
              currentTrip.config.dayStartTimes?.[placeDay] ||
              currentTrip.config.dailyStartTime ||
              '09:00'
            }
            dayCheckInTime={dayCheckIn}
            dayArrivalReadyTime={arrReady}
            hotelLocation={currentTrip.config.hotel}
            onSave={handleSaveEditedPlace}
            onClose={() => setEditingPlace(null)}
          />
        );
      })()}

      {isFoodModalOpen && currentDaySchedule && currentTrip && (
        <FoodDiscoveryModal
          daySchedule={currentDaySchedule}
          allDaysSchedules={allDaysSchedules}
          tripConfig={currentTrip.config}
          initialSlot={foodModalSlot}
          initialMealType={foodModalMealType}
          savedRestaurants={currentTrip.config.savedRestaurants || []}
          onAddFoodStop={handleAddFoodStop}
          onSaveRestaurantForLater={handleSaveRestaurantForLater}
          onRemoveSavedRestaurant={handleRemoveSavedRestaurant}
          onOpenFoodPreferences={() => {
            setIsFoodModalOpen(false);
            setSettingsInitialTab('food');
            setIsTripSettingsModalOpen(true);
          }}
          onClose={() => {
            setIsFoodModalOpen(false);
            setFoodModalSlot(null);
          }}
        />
      )}

      {isTripSettingsModalOpen && currentTrip && (
        <TripSettingsModal
          config={currentTrip.config}
          blockedPeriods={currentTrip.blockedPeriods}
          initialTab={settingsInitialTab}
          onSaveConfig={(newConfig) => {
            updateCurrentTrip((prev) => ({
              ...prev,
              config: newConfig,
            }));
            showNotification('Updated trip & food preferences');
          }}
          onSaveBlockedPeriods={(newPeriods) => {
            updateCurrentTrip((prev) => ({
              ...prev,
              blockedPeriods: newPeriods,
            }));
          }}
          onClose={() => setIsTripSettingsModalOpen(false)}
        />
      )}

      {isExportModalOpen && currentTrip && (
        <ExportModal
          tripConfig={currentTrip.config}
          allDaysSchedules={allDaysSchedules}
          places={currentTrip.places}
          blockedPeriods={currentTrip.blockedPeriods}
          onClose={() => setIsExportModalOpen(false)}
        />
      )}

      {/* Drag-and-Drop Overflow / Fixed Commitment Conflict Resolution Modal */}
      {pendingDropConflict && currentTrip && (
        <div className="fixed inset-0 z-50 bg-neutral-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border-2 border-rose-300 rounded-2xl max-w-md w-full p-5 space-y-4 shadow-2xl text-xs">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h3 className="font-extrabold text-sm text-rose-950">
                  {pendingDropConflict.title}
                </h3>
                <p className="text-neutral-700 leading-relaxed">
                  {pendingDropConflict.description}
                </p>
              </div>
            </div>

            <div className="p-3 bg-neutral-50 border border-neutral-200 rounded-xl space-y-1 text-[11px]">
              <div className="flex justify-between">
                <span className="text-neutral-600">Activity:</span>
                <span className="font-bold text-neutral-900">{pendingDropConflict.place.name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-neutral-600">Available Window:</span>
                <span className="font-mono font-bold text-neutral-900">
                  {formatTime12(pendingDropConflict.slot.startTime)} –{' '}
                  {formatTime12(pendingDropConflict.slot.endTime)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-neutral-600">Next Fixed Commitment:</span>
                <span className="font-bold text-sky-900">
                  {pendingDropConflict.slot.nextFixedStopTitle} at{' '}
                  {formatTime12(pendingDropConflict.slot.nextFixedStartTime)}
                </span>
              </div>
            </div>

            <div className="space-y-2">
              {pendingDropConflict.maxFitDurationMin >= 15 && (
                <button
                  type="button"
                  onClick={() => {
                    const nextPlaces = pendingDropConflict.proposedPlaces.map((p) =>
                      p.id === pendingDropConflict.place.id
                        ? { ...p, expectedDurationMin: pendingDropConflict.maxFitDurationMin }
                        : p
                    );
                    updateCurrentTrip((prev) => ({ ...prev, places: nextPlaces }));
                    setActiveDay(pendingDropConflict.slot.day);
                    showNotification(
                      `Shortened "${pendingDropConflict.place.name}" to ${formatDuration(
                        pendingDropConflict.maxFitDurationMin
                      )} so it fits before ${formatTime12(
                        pendingDropConflict.slot.nextFixedStartTime
                      )}`
                    );
                    setPendingDropConflict(null);
                  }}
                  className="w-full py-2 px-3 bg-amber-600 hover:bg-amber-700 text-white rounded-xl font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>
                    Shorten activity duration to {formatDuration(pendingDropConflict.maxFitDurationMin)} to fit
                  </span>
                </button>
              )}

              {pendingDropConflict.canFitWithTaxi && (
                <button
                  type="button"
                  onClick={() => {
                    updateCurrentTrip((prev) => ({
                      ...prev,
                      places: pendingDropConflict.proposedPlaces,
                      legModeOverrides: pendingDropConflict.taxiOverrides,
                    }));
                    setActiveDay(pendingDropConflict.slot.day);
                    showNotification(
                      `Switched leg(s) to Uber / Taxi and scheduled "${pendingDropConflict.place.name}"`
                    );
                    setPendingDropConflict(null);
                  }}
                  className="w-full py-2 px-3 bg-pink-600 hover:bg-pink-700 text-white rounded-xl font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Car className="w-3.5 h-3.5" />
                  <span>Switch travel for this window to Uber / Taxi (confirm to fit)</span>
                </button>
              )}

              {pendingDropConflict.slot.isBeforeCheckIn && (
                <button
                  type="button"
                  onClick={() => {
                    updateCurrentTrip((prev) => ({
                      ...prev,
                      places: prev.places.map((p) =>
                        p.id === pendingDropConflict.place.id
                          ? {
                              ...p,
                              assignedDay: pendingDropConflict.slot.day,
                              beforeCheckIn: false,
                              desiredStartTime: undefined,
                              hasSpecificStartTime: false,
                            }
                          : p
                      ),
                    }));
                    setActiveDay(pendingDropConflict.slot.day);
                    showNotification(
                      `Moved "${pendingDropConflict.place.name}" after hotel check-in (check-in kept fixed)`
                    );
                    setPendingDropConflict(null);
                  }}
                  className="w-full py-2 px-3 bg-sky-700 hover:bg-sky-800 text-white rounded-xl font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Building className="w-3.5 h-3.5" />
                  <span>Move activity after hotel check-in</span>
                </button>
              )}

              {pendingDropConflict.slot.isBeforeDeparture && (
                <button
                  type="button"
                  onClick={() => {
                    updateCurrentTrip((prev) => ({
                      ...prev,
                      places: prev.places.map((p) =>
                        p.id === pendingDropConflict.place.id
                          ? {
                              ...p,
                              assignedDay: pendingDropConflict.slot.day,
                              afterCheckOut: false,
                              desiredStartTime: undefined,
                              hasSpecificStartTime: false,
                            }
                          : p
                      ),
                    }));
                    setActiveDay(pendingDropConflict.slot.day);
                    showNotification(
                      `Moved "${pendingDropConflict.place.name}" before hotel checkout`
                    );
                    setPendingDropConflict(null);
                  }}
                  className="w-full py-2 px-3 bg-indigo-700 hover:bg-indigo-800 text-white rounded-xl font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>Move activity earlier (before hotel checkout)</span>
                </button>
              )}

              {currentTrip.config.numDays > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    const altDay =
                      pendingDropConflict.slot.day < currentTrip.config.numDays
                        ? pendingDropConflict.slot.day + 1
                        : 2;
                    handleMovePlaceToDay(pendingDropConflict.place.id, altDay);
                    setPendingDropConflict(null);
                  }}
                  className="w-full py-2 px-3 bg-slate-900 hover:bg-slate-800 text-white rounded-xl font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Calendar className="w-3.5 h-3.5" />
                  <span>
                    Move to Day{' '}
                    {pendingDropConflict.slot.day < currentTrip.config.numDays
                      ? pendingDropConflict.slot.day + 1
                      : 2}
                  </span>
                </button>
              )}

              {pendingDropConflict.slot.isBeforeDeparture && (
                <button
                  type="button"
                  onClick={() => {
                    executeRemovePlace(pendingDropConflict.place.id);
                    setPendingDropConflict(null);
                  }}
                  className="w-full py-2 px-3 bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-300 rounded-xl font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Remove activity from itinerary</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setPendingDropConflict(null);
                  showNotification('Cancelled drag-and-drop; previous schedule preserved.');
                }}
                className="w-full py-2 px-3 bg-neutral-100 hover:bg-neutral-200 text-neutral-800 rounded-xl font-bold cursor-pointer"
              >
                Cancel Drag-and-Drop (Keep Previous Schedule)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Transport Mode Switch Conflict Confirmation Modal */}
      {pendingModeConflict && (
        <div className="fixed inset-0 z-50 bg-neutral-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border-2 border-amber-400 rounded-2xl max-w-md w-full p-5 space-y-4 shadow-2xl text-xs">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h3 className="font-extrabold text-sm text-amber-950">
                  Transport Mode Creates a Scheduling Conflict
                </h3>
                <p className="text-neutral-700 leading-relaxed">
                  Switching <strong>{pendingModeConflict.fromName} → {pendingModeConflict.toName}</strong> to{' '}
                  <strong>
                    {pendingModeConflict.mode === 'taxi'
                      ? 'Uber / Taxi'
                      : pendingModeConflict.mode === 'transit'
                      ? 'Public Transit'
                      : 'Walking'}
                  </strong>{' '}
                  causes:
                </p>
                <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl text-rose-950 space-y-0.5">
                  <strong className="block">{pendingModeConflict.conflictTitle}</strong>
                  <span>{pendingModeConflict.conflictDescription}</span>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-neutral-100">
              <button
                type="button"
                onClick={() => setPendingModeConflict(null)}
                className="px-3.5 py-2 bg-neutral-100 hover:bg-neutral-200 text-neutral-800 rounded-xl font-bold cursor-pointer"
              >
                Keep Current Mode
              </button>
              <button
                type="button"
                onClick={handleConfirmModeConflict}
                className="px-3.5 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl font-bold cursor-pointer"
              >
                Apply Anyway
              </button>
            </div>
          </div>
        </div>
      )}

      {/* In-App Delete Confirmation Modal (replaces browser confirm() so embedded previews never block delete) */}
      {pendingDeleteTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-confirm-title"
          className="fixed inset-0 z-50 bg-neutral-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setPendingDeleteTarget(null)}
        >
          <div
            className="bg-white border border-neutral-200 rounded-2xl max-w-md w-full p-5 space-y-4 shadow-2xl text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
                <Trash2 className="w-4 h-4" />
              </div>
              <div className="space-y-1 flex-1 min-w-0">
                <h3 id="delete-confirm-title" className="font-extrabold text-sm text-neutral-900">
                  {pendingDeleteTarget.kind === 'place'
                    ? `Remove ${pendingDeleteTarget.place.name} from your itinerary?`
                    : pendingDeleteTarget.kind === 'blocked'
                    ? `Remove ${pendingDeleteTarget.blockedPeriod.title} from your itinerary?`
                    : `Delete trip "${pendingDeleteTarget.trip.config.title}"?`}
                </h3>
                <p className="text-neutral-600 leading-relaxed">
                  {pendingDeleteTarget.kind === 'place'
                    ? `This will remove "${pendingDeleteTarget.place.name}" from ${
                        pendingDeleteTarget.place.assignedDay
                          ? `Day ${pendingDeleteTarget.place.assignedDay}`
                          : 'your Wishlist'
                      } and immediately recalculate routes, travel times, DBSCAN clustering, and Available Time.`
                    : pendingDeleteTarget.kind === 'blocked'
                    ? `This will remove "${pendingDeleteTarget.blockedPeriod.title}" from Day ${pendingDeleteTarget.blockedPeriod.day} and immediately recalculate travel legs and open time.`
                    : 'This will remove the entire saved trip and all of its scheduled stops from your list.'}
                </p>
              </div>
            </div>

            {pendingDeleteTarget.kind === 'place' &&
              (pendingDeleteTarget.place.timedEntryTicket ||
                pendingDeleteTarget.place.constraintType === 'hard_fixed') && (
                <div className="p-3 bg-amber-50 border border-amber-300 rounded-xl text-amber-950 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <span className="font-bold block">
                      Fixed-Time / Timed-Entry Reservation
                    </span>
                    <span className="text-[11px] leading-snug block">
                      This activity has a fixed schedule constraint
                      {pendingDeleteTarget.place.ticketTime ||
                      pendingDeleteTarget.place.desiredStartTime
                        ? ` (${formatTime12(
                            pendingDeleteTarget.place.ticketTime ||
                              pendingDeleteTarget.place.desiredStartTime!
                          )})`
                        : ''}
                      . Confirm deletion only if you intend to cancel or skip this fixed reservation.
                    </span>
                  </div>
                </div>
              )}

            {pendingDeleteTarget.kind !== 'trip' && (
              <div className="p-2.5 bg-neutral-50 border border-neutral-200 rounded-xl text-[11px] text-neutral-600">
                Flights, train transfers, hotel check-in/checkout constraints, and other unrelated stops remain untouched. You can also click <strong>Undo</strong> right after deleting an activity.
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-neutral-100">
              <button
                type="button"
                onClick={() => setPendingDeleteTarget(null)}
                className="px-3.5 py-2 bg-neutral-100 hover:bg-neutral-200 text-neutral-800 rounded-xl font-bold cursor-pointer transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDeleteTarget}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-bold cursor-pointer transition-colors flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>
                  {pendingDeleteTarget.kind === 'trip' ? 'Delete Trip' : 'Delete Activity'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
