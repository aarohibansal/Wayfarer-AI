import React, { useMemo, useState } from 'react';
import {
  AvailableTimeSlot,
  DaySchedule,
  ScheduledStop,
  TransportMode,
  Place,
  BlockedPeriod,
  PreCheckInDecision,
  LuggageHandlingOption,
  PostCheckoutLuggageOption,
  TripConfig,
  RestaurantCandidate,
  SavedRestaurantItem,
} from '../types/itinerary';
import {
  Footprints,
  Train,
  Car,
  Clock,
  Trash2,
  Lock,
  ChevronDown,
  ChevronUp,
  Building,
  CheckCircle2,
  Calendar,
  Pencil,
  GripVertical,
  ArrowUpDown,
  AlertTriangle,
  Sparkles,
  ArrowUp,
  Coffee,
  Plane,
  Briefcase,
  Plus,
} from 'lucide-react';
import {
  computeLegAlternatives,
  formatDuration,
  formatTime12,
  formatDurationWithLabel,
  haversineDistance,
  isValidCoordinate,
  timeToMinutes,
} from '../utils/geo';
import { resolveDayLogisticsRole } from '../utils/optimizer';
import { formatOperatingHoursLabel } from '../utils/operatingHours';
import { detectMealOpportunities } from '../utils/mealWindows';
import { AvailableSlotDiningPanel } from './AvailableSlotDiningPanel';

interface DailyTimelineProps {
  schedule: DaySchedule;
  tripConfig?: TripConfig;
  draggedPlace?: Place | null;
  onDragPlaceStart?: (place: Place) => void;
  onDragPlaceEnd?: () => void;
  onDropPlaceInAvailableSlot?: (placeId: string, slot: AvailableTimeSlot) => void;
  onDropPlaceAtStop?: (sourcePlaceId: string, targetPlaceId: string) => void;
  onDropOnFixedCommitment?: (placeId: string, targetStop: ScheduledStop) => void;
  onLegModeChange: (legKey: string, mode: TransportMode) => void;
  onSelectStop: (stopId: string) => void;
  selectedStopId?: string | null;
  onMovePlaceToDay: (placeId: string, targetDay: number | null) => void;
  onRemovePlace: (placeId: string) => void;
  onRemoveBlockedPeriod: (blockedId: string) => void;
  onEditPlace: (place: Place) => void;
  onEditHotel: () => void;
  onReorderPlaces: (reorderedPlaceIds: string[]) => void;
  numDays: number;
  onAddHotelBreak?: () => void;
  onEditHotelBreak?: (blockedPeriod: BlockedPeriod) => void;
  onAdjustHotelDeparture?: (day: number, newTime: string) => void;
  onAdjustPlaceStartTime?: (placeId: string, newTime: string) => void;
  onOpenDayLogistics?: () => void;
  onPreCheckInDecision?: (day: number, decision: PreCheckInDecision) => void;
  onSelectLuggageHandling?: (
    day: number,
    option: LuggageHandlingOption,
    extra?: { acceptsEarlyHotelStorage?: boolean; luggagePermitted?: boolean }
  ) => void;
  onAddActivityInSlot?: (slot: AvailableTimeSlot) => void;
  onSetFreeTimePreference?: (
    day: number,
    slotKey: string,
    pref: 'open' | 'left_empty' | 'rest_at_hotel'
  ) => void;
  onShortenPlace?: (placeId: string, newDurationMin: number) => void;
  onMovePlaceAfterCheckIn?: (placeId: string) => void;
  onSelectPostCheckoutLuggage?: (
    day: number,
    option: PostCheckoutLuggageOption,
    extra?: { hotelPostCheckoutStorageConfirmed?: boolean; deadline?: string }
  ) => void;
  onConfirmNoFixedDeparture?: (day: number) => void;
  onConfirmEarlyCheckout?: (day: number, plannedStart: string) => void;
  onUpdateCheckoutSettings?: (
    day: number,
    updates: {
      plannedCheckoutStart?: string;
      checkoutDurationMin?: number;
      checkoutIsUserLocked?: boolean;
      checkoutIsConfirmed?: boolean;
    }
  ) => void;
  onUpdateCheckInSettings?: (
    day: number,
    updates: {
      plannedCheckInTime?: string;
      checkInDurationMin?: number;
      checkInIsUserLocked?: boolean;
    }
  ) => void;
  savedRestaurants?: SavedRestaurantItem[];
  onAddRestaurantInSlot?: (place: Place, slot: AvailableTimeSlot) => void;
  onSaveRestaurantForLater?: (candidate: RestaurantCandidate, markMustVisit?: boolean) => void;
  onOpenFoodPreferences?: () => void;
  onOpenFullDiningModal?: (
    slot: AvailableTimeSlot,
    mealType: 'breakfast' | 'lunch' | 'dinner' | 'cafe'
  ) => void;
}

export const DailyTimeline: React.FC<DailyTimelineProps> = ({
  schedule,
  tripConfig,
  draggedPlace,
  onDragPlaceStart,
  onDragPlaceEnd,
  onDropPlaceInAvailableSlot,
  onDropPlaceAtStop,
  onDropOnFixedCommitment,
  onLegModeChange,
  onSelectStop,
  selectedStopId,
  onMovePlaceToDay,
  onRemovePlace,
  onRemoveBlockedPeriod,
  onEditPlace,
  onEditHotel,
  onReorderPlaces,
  numDays,
  onAddHotelBreak,
  onEditHotelBreak,
  onAdjustHotelDeparture,
  onAdjustPlaceStartTime,
  onOpenDayLogistics,
  onPreCheckInDecision,
  onSelectLuggageHandling,
  onAddActivityInSlot,
  onSetFreeTimePreference,
  onShortenPlace,
  onMovePlaceAfterCheckIn,
  onSelectPostCheckoutLuggage,
  onConfirmNoFixedDeparture,
  onConfirmEarlyCheckout,
  onUpdateCheckoutSettings,
  onUpdateCheckInSettings,
  savedRestaurants = [],
  onAddRestaurantInSlot,
  onSaveRestaurantForLater,
  onOpenFoodPreferences,
  onOpenFullDiningModal,
}) => {
  const [draggedPlaceId, setDraggedPlaceId] = useState<string | null>(null);
  const [dragOverPlaceId, setDragOverPlaceId] = useState<string | null>(null);
  const [dragOverAvailableStopId, setDragOverAvailableStopId] = useState<string | null>(null);
  const [dragOverFixedStopId, setDragOverFixedStopId] = useState<string | null>(null);

  const mealOpportunityMap = useMemo(() => {
    if (!tripConfig) return new Map();
    const opportunities = detectMealOpportunities(schedule, tripConfig);
    return new Map(opportunities.map((m) => [m.slotKey, m]));
  }, [schedule, tripConfig]);

  const alreadyScheduledFoodNames = useMemo(() => {
    const names = new Set<string>();
    for (const s of schedule.stops) {
      if (s.kind === 'place' && s.place) {
        const cat = (s.place.category || '').toLowerCase();
        if (s.place.isAddedFoodStop || cat === 'restaurant' || cat === 'cafe') {
          names.add(s.place.name.trim().toLowerCase());
        }
      }
    }
    return names;
  }, [schedule.stops]);
  const [isEditingCheckoutInline, setIsEditingCheckoutInline] = useState(false);
  const [inlineCheckoutTime, setInlineCheckoutTime] = useState('10:45');
  const [inlineCheckoutDuration, setInlineCheckoutDuration] = useState(15);
  const [inlineCheckoutLocked, setInlineCheckoutLocked] = useState(false);
  const [isEditingCheckInInline, setIsEditingCheckInInline] = useState(false);
  const [inlineCheckInTime, setInlineCheckInTime] = useState('15:00');
  const [inlineCheckInDuration, setInlineCheckInDuration] = useState(15);
  const [inlineCheckInLocked, setInlineCheckInLocked] = useState(false);

  const formatModeLabel = (mode?: TransportMode): string => {
    switch (mode) {
      case 'walking':
        return 'Walking';
      case 'taxi':
        return 'Uber / Taxi';
      case 'transit':
        return 'Public Transit';
      case 'driving':
        return 'Driving';
      default:
        return 'Walking';
    }
  };

  const getModeIcon = (mode: TransportMode) => {
    switch (mode) {
      case 'walking':
        return <Footprints className="w-3.5 h-3.5 text-pink-700" />;
      case 'taxi':
        return <Car className="w-3.5 h-3.5 text-pink-700" />;
      case 'transit':
        return <Train className="w-3.5 h-3.5 text-blue-600" />;
      case 'driving':
        return <Car className="w-3.5 h-3.5 text-purple-600" />;
    }
  };

  const evaluateSlotDropPreview = (slot: AvailableTimeSlot, place: Place) => {
    const prefMode: TransportMode = tripConfig?.preferences?.defaultTransportMode || 'walking';
    let toPlaceMin = 0;
    if (
      isValidCoordinate(slot.previousLat, slot.previousLng) &&
      isValidCoordinate(place.lat, place.lng)
    ) {
      const d = haversineDistance(slot.previousLat, slot.previousLng, place.lat, place.lng);
      if (d >= 0.05) {
        const alts = computeLegAlternatives(d);
        toPlaceMin = alts[prefMode]?.durationMinutes ?? alts.walking.durationMinutes;
      }
    }

    let toNextMin = 0;
    if (
      isValidCoordinate(place.lat, place.lng) &&
      isValidCoordinate(slot.nextFixedLat, slot.nextFixedLng)
    ) {
      const d = haversineDistance(place.lat, place.lng, slot.nextFixedLat, slot.nextFixedLng);
      if (d >= 0.05) {
        const alts = computeLegAlternatives(d);
        toNextMin = alts[prefMode]?.durationMinutes ?? alts.walking.durationMinutes;
      }
    }

    const slotStartMin = timeToMinutes(slot.startTime);
    const nextStartMin = slot.isBeforeDeparture
      ? timeToMinutes(slot.nextFixedStartTime) -
        (slot.luggagePickupRequired
          ? (slot.luggagePickupDurationMin || 0) + (slot.travelToTerminalMin || 0)
          : 0)
      : timeToMinutes(slot.nextFixedStartTime);
    const totalWindowMin = Math.max(0, nextStartMin - slotStartMin);
    const totalRequiredMin = toPlaceMin + place.expectedDurationMin + toNextMin;
    const remainingMin = totalWindowMin - totalRequiredMin;

    return {
      fits: remainingMin >= 0,
      remainingMin,
      toPlaceMin,
      toNextMin,
      preferredMode: prefMode,
    };
  };

  // Extract all place stops on this day for ordering calculations
  const placeStops = schedule.stops.filter((s) => s.kind === 'place' && s.place);
  const placeIds = placeStops.map((s) => s.place!.id);

  // Direct Position Change (e.g. choose Stop #1, Stop #2, etc.)
  const handleDirectPositionChange = (placeId: string, targetPos1Based: number) => {
    const currentIdx = placeIds.indexOf(placeId);
    const targetIdx = targetPos1Based - 1;
    if (currentIdx === -1 || targetIdx < 0 || targetIdx >= placeIds.length) return;
    if (currentIdx === targetIdx) return;
    const newIds = [...placeIds];
    const [moved] = newIds.splice(currentIdx, 1);
    newIds.splice(targetIdx, 0, moved);
    onReorderPlaces(newIds);
  };

  // Manual Move Up or Down by 1 position
  const handleShiftPosition = (placeId: string, direction: 'up' | 'down') => {
    const currentIdx = placeIds.indexOf(placeId);
    if (currentIdx === -1) return;
    const targetIdx = direction === 'up' ? currentIdx - 1 : currentIdx + 1;
    if (targetIdx < 0 || targetIdx >= placeIds.length) return;

    const newIds = [...placeIds];
    const [moved] = newIds.splice(currentIdx, 1);
    newIds.splice(targetIdx, 0, moved);
    onReorderPlaces(newIds);
  };

  // Drag-and-drop handlers (triggered strictly from the drag handle, never from action buttons)
  const handleDragStart = (e: React.DragEvent, place: Place) => {
    e.stopPropagation();
    e.dataTransfer.setData('text/plain', place.id);
    e.dataTransfer.effectAllowed = 'move';
    const cardEl = (e.currentTarget as HTMLElement).closest?.('[data-stop-card="true"]');
    if (cardEl && typeof e.dataTransfer.setDragImage === 'function') {
      e.dataTransfer.setDragImage(cardEl, 24, 24);
    }
    setDraggedPlaceId(place.id);
    onDragPlaceStart?.(place);
  };

  const handleDragOver = (e: React.DragEvent, targetPlaceId: string) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragOverPlaceId !== targetPlaceId) {
      setDragOverPlaceId(targetPlaceId);
    }
  };

  const handleDragLeave = () => {
    setDragOverPlaceId(null);
  };

  const handleDragEnd = () => {
    setDraggedPlaceId(null);
    setDragOverPlaceId(null);
    setDragOverAvailableStopId(null);
    setDragOverFixedStopId(null);
    onDragPlaceEnd?.();
  };

  const handleDrop = (e: React.DragEvent, targetPlaceId: string) => {
    e.preventDefault();
    setDragOverPlaceId(null);
    setDragOverAvailableStopId(null);
    setDragOverFixedStopId(null);
    const sourceId = e.dataTransfer.getData('text/plain') || draggedPlaceId || draggedPlace?.id;
    setDraggedPlaceId(null);
    onDragPlaceEnd?.();

    if (!sourceId || sourceId === targetPlaceId) return;

    if (onDropPlaceAtStop) {
      onDropPlaceAtStop(sourceId, targetPlaceId);
      return;
    }

    const fromIdx = placeIds.indexOf(sourceId);
    const toIdx = placeIds.indexOf(targetPlaceId);
    if (fromIdx === -1 || toIdx === -1) return;

    const newIds = [...placeIds];
    const [moved] = newIds.splice(fromIdx, 1);
    newIds.splice(toIdx, 0, moved);
    onReorderPlaces(newIds);
  };

  const preCheckInConflict = schedule.conflicts.find(
    (c) => c.requiresUserDecision && c.decisionPrompt?.promptKind === 'pre_checkin_event'
  );
  const luggagePromptConflict = schedule.conflicts.find(
    (c) => c.requiresUserDecision && c.decisionPrompt?.promptKind === 'luggage_handling'
  );
  const departureMissingConflict = schedule.conflicts.find(
    (c) => c.requiresUserDecision && c.decisionPrompt?.promptKind === 'departure_missing'
  );
  const postCheckoutLuggageConflict = schedule.conflicts.find(
    (c) => c.requiresUserDecision && c.decisionPrompt?.promptKind === 'post_checkout_luggage'
  );
  const preCheckInPlace = preCheckInConflict?.relatedPlaceIds?.[0]
    ? schedule.stops.find((s) => s.place?.id === preCheckInConflict.relatedPlaceIds[0])?.place
    : undefined;
  const currentDayLogistics = tripConfig?.dayLogistics?.[schedule.dayNumber];
  const dayRole = resolveDayLogisticsRole(schedule.dayNumber, tripConfig || { numDays });

  return (
    <div className="space-y-3">
      {/* Interactive Decision Prompt: Missing Final-Day Departure */}
      {departureMissingConflict && (
        <div className="bg-indigo-50 border-2 border-indigo-300 rounded-2xl p-4 space-y-3 text-xs shadow-sm">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2">
              <Plane className="w-5 h-5 text-indigo-700 shrink-0 mt-0.5" />
              <div>
                <h4 className="font-extrabold text-indigo-950 text-sm">
                  How will you be leaving your destination on Day {schedule.dayNumber}?
                </h4>
                <p className="text-[11px] text-indigo-900 mt-0.5 leading-relaxed">
                  {departureMissingConflict.description}
                </p>
              </div>
            </div>
            <span className="text-[10px] font-bold uppercase tracking-wider bg-indigo-200 text-indigo-950 px-2 py-0.5 rounded-full shrink-0">
              Final Day Setup
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onOpenDayLogistics && (
              <button
                type="button"
                onClick={onOpenDayLogistics}
                className="px-3.5 py-2 bg-indigo-700 hover:bg-indigo-800 text-white rounded-xl font-bold cursor-pointer transition-colors flex items-center gap-1.5"
              >
                <Plane className="w-3.5 h-3.5" />
                <span>Set Flight, Train, Bus or Car Departure</span>
              </button>
            )}
            {onConfirmNoFixedDeparture && (
              <button
                type="button"
                onClick={() => onConfirmNoFixedDeparture(schedule.dayNumber)}
                className="px-3.5 py-2 bg-white hover:bg-indigo-100 text-indigo-950 border border-indigo-300 rounded-xl font-bold cursor-pointer transition-colors"
              >
                No Fixed Departure Time / Not Sure Yet
              </button>
            )}
          </div>
        </div>
      )}

      {/* Interactive Decision Prompt: Post-Checkout Luggage Storage */}
      {postCheckoutLuggageConflict && onSelectPostCheckoutLuggage && (
        <div className="bg-purple-50 border-2 border-purple-300 rounded-2xl p-4 space-y-2.5 text-xs shadow-sm">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2">
              <Briefcase className="w-5 h-5 text-purple-700 shrink-0 mt-0.5" />
              <div>
                <h4 className="font-extrabold text-purple-950 text-sm">
                  Would you like to store your luggage after checking out so you can explore?
                </h4>
                <p className="text-[11px] text-purple-900 mt-0.5">
                  {postCheckoutLuggageConflict.description}
                </p>
              </div>
            </div>
            {onOpenDayLogistics && (
              <button
                type="button"
                onClick={onOpenDayLogistics}
                className="px-2.5 py-1 bg-purple-700 hover:bg-purple-800 text-white rounded-lg font-bold text-[11px] cursor-pointer shrink-0"
              >
                Storage Details
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
            <button
              type="button"
              onClick={() =>
                onSelectPostCheckoutLuggage(schedule.dayNumber, 'hotel_storage', {
                  hotelPostCheckoutStorageConfirmed: true,
                })
              }
              className="p-2.5 bg-white hover:bg-purple-100 border border-purple-300 rounded-xl text-left cursor-pointer transition-colors"
            >
              <span className="font-bold text-neutral-900 block">
                A. Leave at hotel reception
              </span>
              <span className="text-[10px] text-neutral-600">
                10m drop-off + pickup before departure (confirmed)
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                onSelectPostCheckoutLuggage(schedule.dayNumber, 'external_storage');
                if (onOpenDayLogistics) onOpenDayLogistics();
              }}
              className="p-2.5 bg-white hover:bg-purple-100 border border-purple-300 rounded-xl text-left cursor-pointer transition-colors"
            >
              <span className="font-bold text-neutral-900 block">
                B. External locker / storage
              </span>
              <span className="text-[10px] text-neutral-600">
                Set facility address &amp; pickup deadline
              </span>
            </button>
            <button
              type="button"
              onClick={() => onSelectPostCheckoutLuggage(schedule.dayNumber, 'carry_along')}
              className="p-2.5 bg-white hover:bg-purple-100 border border-purple-300 rounded-xl text-left cursor-pointer transition-colors"
            >
              <span className="font-bold text-neutral-900 block">
                C. Carry luggage with me
              </span>
              <span className="text-[10px] text-neutral-600">
                Route straight to departure after exploring
              </span>
            </button>
            <button
              type="button"
              onClick={() => onSelectPostCheckoutLuggage(schedule.dayNumber, 'leave_immediately')}
              className="p-2.5 bg-white hover:bg-purple-100 border border-purple-300 rounded-xl text-left cursor-pointer transition-colors"
            >
              <span className="font-bold text-neutral-900 block">
                D. Leave straight after checkout
              </span>
              <span className="text-[10px] text-neutral-600">
                Skip exploration &amp; go to departure
              </span>
            </button>
            <button
              type="button"
              onClick={() => onSelectPostCheckoutLuggage(schedule.dayNumber, 'no_luggage')}
              className="p-2.5 bg-white hover:bg-purple-100 border border-purple-300 rounded-xl text-left cursor-pointer transition-colors"
            >
              <span className="font-bold text-neutral-900 block">
                E. No luggage to store
              </span>
              <span className="text-[10px] text-neutral-600">
                Explore freely until departure
              </span>
            </button>
          </div>
        </div>
      )}
      {/* Interactive Decision Prompt: Event Before Hotel Check-In */}
      {preCheckInConflict && (
        <div className="bg-amber-50 border-2 border-amber-400 rounded-2xl p-4 space-y-3 text-xs shadow-sm">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <h4 className="font-extrabold text-amber-950 text-sm">
                  Your event starts before your hotel check-in time. How would you like to plan your day?
                </h4>
                <p className="text-[11px] text-amber-900 mt-0.5 leading-relaxed">
                  {preCheckInConflict.description}
                </p>
              </div>
            </div>
            <span className="text-[10px] font-bold uppercase tracking-wider bg-amber-200 text-amber-950 px-2 py-0.5 rounded-full shrink-0">
              Decision Needed
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            {/* Option A */}
            <div className="bg-white border border-amber-300 rounded-xl p-3 flex flex-col justify-between space-y-2">
              <div>
                <span className="font-extrabold text-neutral-900 block">
                  Option A: Attend before hotel check-in
                </span>
                <p className="text-[11px] text-neutral-600 mt-0.5">
                  Go directly to the event from arrival, handle luggage, and check into the hotel afterward at{' '}
                  {formatTime12(preCheckInConflict.decisionPrompt?.checkInTime || '14:00')} or later.
                </p>
              </div>
              {onPreCheckInDecision && (
                <button
                  type="button"
                  onClick={() => onPreCheckInDecision(schedule.dayNumber, 'attend_before_checkin')}
                  className="w-full py-1.5 px-3 bg-amber-600 hover:bg-amber-700 text-white rounded-lg font-bold cursor-pointer transition-colors"
                >
                  Choose Option A
                </button>
              )}
            </div>

            {/* Option B */}
            <div className="bg-white border border-amber-300 rounded-xl p-3 flex flex-col justify-between space-y-2">
              <div>
                <span className="font-extrabold text-neutral-900 block">
                  Option B: Check into the hotel first
                </span>
                <p className="text-[11px] text-neutral-600 mt-0.5">
                  Keep check-in at {formatTime12(preCheckInConflict.decisionPrompt?.checkInTime || '14:00')} + freshen up.{' '}
                  {preCheckInConflict.decisionPrompt?.isFixedEvent
                    ? 'Warning: this event has a fixed start time and cannot be attended afterward unless another session is available.'
                    : 'Flexible events will move after check-in.'}
                </p>
              </div>
              {onPreCheckInDecision && (
                <button
                  type="button"
                  onClick={() => onPreCheckInDecision(schedule.dayNumber, 'check_in_first')}
                  className="w-full py-1.5 px-3 bg-sky-700 hover:bg-sky-800 text-white rounded-lg font-bold cursor-pointer transition-colors"
                >
                  Choose Option B
                </button>
              )}
            </div>

            {/* Option C */}
            <div className="bg-white border border-amber-300 rounded-xl p-3 flex flex-col justify-between space-y-2">
              <div>
                <span className="font-extrabold text-neutral-900 block">
                  Option C: Reschedule or remove event
                </span>
                <p className="text-[11px] text-neutral-600 mt-0.5">
                  Select another time, move to another day, or remove it from this day.
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {preCheckInPlace && (
                  <>
                    <button
                      type="button"
                      onClick={() => onEditPlace(preCheckInPlace)}
                      className="flex-1 py-1.5 px-2 bg-neutral-100 hover:bg-neutral-200 text-neutral-900 rounded-lg font-bold cursor-pointer"
                    >
                      Change Time
                    </button>
                    {numDays > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          onMovePlaceToDay(
                            preCheckInPlace.id,
                            schedule.dayNumber < numDays ? schedule.dayNumber + 1 : 2
                          )
                        }
                        className="flex-1 py-1.5 px-2 bg-rose-600 hover:bg-rose-700 text-white rounded-lg font-bold cursor-pointer"
                      >
                        Move Day {schedule.dayNumber < numDays ? schedule.dayNumber + 1 : 2}
                      </button>
                    )}
                    <button
                      type="button"
                      onMouseDown={(e) => e.stopPropagation()}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        onRemovePlace(preCheckInPlace.id);
                      }}
                      className="py-1.5 px-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg font-bold cursor-pointer"
                    >
                      Remove
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Interactive Luggage Decision Card */}
      {luggagePromptConflict && onSelectLuggageHandling && (
        <div className="bg-purple-50 border-2 border-purple-300 rounded-2xl p-4 space-y-2.5 text-xs shadow-sm">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2">
              <Briefcase className="w-5 h-5 text-purple-700 shrink-0 mt-0.5" />
              <div>
                <h4 className="font-extrabold text-purple-950 text-sm">
                  What would you like to do with your luggage?
                </h4>
                <p className="text-[11px] text-purple-900 mt-0.5">
                  {luggagePromptConflict.description}
                </p>
              </div>
            </div>
            {onOpenDayLogistics && (
              <button
                type="button"
                onClick={onOpenDayLogistics}
                className="px-2.5 py-1 bg-purple-700 hover:bg-purple-800 text-white rounded-lg font-bold text-[11px] cursor-pointer shrink-0"
              >
                Storage Details
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
            <button
              type="button"
              onClick={() =>
                onSelectLuggageHandling(schedule.dayNumber, 'carry_along', { luggagePermitted: true })
              }
              className="p-2.5 bg-white hover:bg-purple-100 border border-purple-300 rounded-xl text-left cursor-pointer transition-colors"
            >
              <span className="font-bold text-neutral-900 block">Bring luggage along</span>
              <span className="text-[10px] text-neutral-600">Confirm permitted at venue</span>
            </button>
            <button
              type="button"
              onClick={() =>
                onSelectLuggageHandling(schedule.dayNumber, 'hotel_drop', {
                  acceptsEarlyHotelStorage: true,
                })
              }
              className="p-2.5 bg-white hover:bg-purple-100 border border-purple-300 rounded-xl text-left cursor-pointer transition-colors"
            >
              <span className="font-bold text-neutral-900 block">Drop at hotel first</span>
              <span className="text-[10px] text-neutral-600">Confirms early hotel storage</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onSelectLuggageHandling(schedule.dayNumber, 'storage_service');
                if (onOpenDayLogistics) onOpenDayLogistics();
              }}
              className="p-2.5 bg-white hover:bg-purple-100 border border-purple-300 rounded-xl text-left cursor-pointer transition-colors"
            >
              <span className="font-bold text-neutral-900 block">Use luggage storage service</span>
              <span className="text-[10px] text-neutral-600">Adds drop-off &amp; retrieval</span>
            </button>
            <button
              type="button"
              onClick={() => onSelectLuggageHandling(schedule.dayNumber, 'no_luggage')}
              className="p-2.5 bg-white hover:bg-purple-100 border border-purple-300 rounded-xl text-left cursor-pointer transition-colors"
            >
              <span className="font-bold text-neutral-900 block">No luggage / stored</span>
              <span className="text-[10px] text-neutral-600">Proceed directly to event</span>
            </button>
          </div>
        </div>
      )}

      {/* Day Timing & Closing Alerts (distinguishes actual conflicts vs informational auto-adjustments) */}
      {schedule.conflicts.length > 0 && (() => {
        const realConflicts = schedule.conflicts.filter((c) => c.severity !== 'info');
        const suggestedAdjustments = schedule.conflicts.filter((c) => c.severity === 'info');
        const isOnlySuggestion = realConflicts.length === 0 && suggestedAdjustments.length > 0;
        const isPureAutoAdjustment =
          isOnlySuggestion &&
          suggestedAdjustments.every((c) => !c.suggestedAction);
        return (
          <div
            className={`${
              isOnlySuggestion
                ? 'bg-sky-50/95 border-2 border-sky-300'
                : 'bg-rose-50/95 border-2 border-rose-300'
            } rounded-2xl p-4 space-y-3 text-xs shadow-xs animate-in fade-in`}
          >
            <div className="flex items-center justify-between">
              <div
                className={`flex items-center gap-2 font-extrabold text-sm ${
                  isOnlySuggestion ? 'text-sky-950' : 'text-rose-950'
                }`}
              >
                {isOnlySuggestion ? (
                  <Sparkles className="w-4 h-4 text-sky-600 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                )}
                <span>
                  {isPureAutoAdjustment
                    ? `Schedule Updated on Day ${schedule.dayNumber}`
                    : isOnlySuggestion
                    ? `Suggested Schedule Adjustment on Day ${schedule.dayNumber}`
                    : `${realConflicts.length} Timing / Closing Alert${
                        realConflicts.length > 1 ? 's' : ''
                      } on Day ${schedule.dayNumber}`}
                </span>
              </div>
              <span
                className={`text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full ${
                  isOnlySuggestion
                    ? 'bg-sky-200 text-sky-900'
                    : 'bg-rose-200 text-rose-900'
                }`}
              >
                {isPureAutoAdjustment
                  ? 'Auto-Adjusted'
                  : isOnlySuggestion
                  ? 'Confirm or Adjust'
                  : 'Action Recommended'}
              </span>
            </div>

            <div className="space-y-2">
              {schedule.conflicts.map((conf) => (
                <div
                  key={conf.id}
                  className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-3 rounded-xl border shadow-2xs ${
                    conf.severity === 'info' ? 'border-sky-200' : 'border-rose-200'
                  }`}
                >
                <div className="space-y-1 flex-1">
                  <span className="font-bold text-neutral-900 block text-xs">{conf.title}</span>
                  <span className="text-neutral-700 text-[11px] leading-relaxed block">{conf.description}</span>
                </div>

                <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto shrink-0">
                  {conf.suggestedAction?.actionType === 'adjust_hotel_departure' &&
                    conf.suggestedAction.newDepartureTime &&
                    onAdjustHotelDeparture && (
                      <button
                        type="button"
                        onClick={() =>
                          onAdjustHotelDeparture(
                            conf.suggestedAction!.targetDay || schedule.dayNumber,
                            conf.suggestedAction!.newDepartureTime!
                          )
                        }
                        className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold transition-all cursor-pointer shadow-xs flex items-center gap-1.5"
                        title={`Advance hotel departure on Day ${conf.suggestedAction.targetDay || schedule.dayNumber} to ${conf.suggestedAction.newDepartureTime}`}
                      >
                        <Building className="w-3.5 h-3.5" />
                        <span>Depart Hotel at {conf.suggestedAction.newDepartureTime} (Timing Logical)</span>
                      </button>
                    )}

                  {conf.suggestedAction?.actionType === 'adjust_place_start_time' &&
                    conf.suggestedAction.newPlaceStartTime &&
                    conf.suggestedAction.targetPlaceId &&
                    onAdjustPlaceStartTime && (
                      <button
                        type="button"
                        onClick={() =>
                          onAdjustPlaceStartTime(
                            conf.suggestedAction!.targetPlaceId!,
                            conf.suggestedAction!.newPlaceStartTime!
                          )
                        }
                        className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold transition-all cursor-pointer shadow-xs flex items-center gap-1.5"
                        title={`Set destination start time to ${conf.suggestedAction.newPlaceStartTime}`}
                      >
                        <Clock className="w-3.5 h-3.5" />
                        <span>Start After Departure ({conf.suggestedAction.newPlaceStartTime})</span>
                      </button>
                    )}

                  {conf.suggestedAction?.actionType === 'shorten_place_duration' &&
                    conf.suggestedAction.newDurationMin &&
                    conf.suggestedAction.targetPlaceId &&
                    onShortenPlace && (
                      <button
                        type="button"
                        onClick={() =>
                          onShortenPlace(
                            conf.suggestedAction!.targetPlaceId!,
                            conf.suggestedAction!.newDurationMin!
                          )
                        }
                        className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-bold transition-all cursor-pointer shadow-xs flex items-center gap-1.5"
                      >
                        <Clock className="w-3.5 h-3.5" />
                        <span>{conf.suggestedAction.label}</span>
                      </button>
                    )}

                  {(conf.id.startsWith('overlap-checkin-') ||
                    conf.id.startsWith('late-checkin-planned-')) && (
                    <>
                      {conf.relatedPlaceIds?.[0] && onMovePlaceAfterCheckIn && (
                        <button
                          type="button"
                          onClick={() => onMovePlaceAfterCheckIn(conf.relatedPlaceIds[0])}
                          className="px-3 py-1.5 bg-sky-700 hover:bg-sky-800 text-white rounded-lg text-xs font-bold transition-all cursor-pointer shadow-xs flex items-center gap-1.5"
                        >
                          <Building className="w-3.5 h-3.5" />
                          <span>Move After Check-In</span>
                        </button>
                      )}
                      {conf.relatedPlaceIds?.[0] && numDays > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            onMovePlaceToDay(
                              conf.relatedPlaceIds[0],
                              schedule.dayNumber < numDays ? schedule.dayNumber + 1 : 2
                            )
                          }
                          className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-bold transition-all cursor-pointer shadow-xs flex items-center gap-1.5"
                        >
                          <Calendar className="w-3.5 h-3.5" />
                          <span>
                            Move to Day {schedule.dayNumber < numDays ? schedule.dayNumber + 1 : 2}
                          </span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={onEditHotel}
                        className="px-3 py-1.5 bg-white hover:bg-neutral-100 text-neutral-800 border border-neutral-300 rounded-lg text-xs font-bold transition-all cursor-pointer shadow-xs flex items-center gap-1.5"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span>Change Check-In Time</span>
                      </button>
                    </>
                  )}

                  {conf.suggestedAction?.targetDay && conf.suggestedAction?.targetPlaceId && (
                    <button
                      type="button"
                      onClick={() =>
                        onMovePlaceToDay(
                          conf.suggestedAction!.targetPlaceId!,
                          conf.suggestedAction!.targetDay!
                        )
                      }
                      className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-bold transition-all cursor-pointer shadow-xs flex items-center gap-1.5"
                      title={`Move to Day ${conf.suggestedAction.targetDay}`}
                    >
                      <Calendar className="w-3.5 h-3.5" />
                      <span>Move to Day {conf.suggestedAction.targetDay}</span>
                    </button>
                  )}

                  {conf.suggestedAction?.actionType === 'confirm_early_checkout' &&
                    conf.suggestedAction.newCheckoutTime &&
                    onConfirmEarlyCheckout && (
                      <button
                        type="button"
                        onClick={() =>
                          onConfirmEarlyCheckout(
                            conf.suggestedAction!.targetDay || schedule.dayNumber,
                            conf.suggestedAction!.newCheckoutTime!
                          )
                        }
                        className="px-3 py-1.5 bg-amber-700 hover:bg-amber-800 text-white rounded-lg text-xs font-bold transition-all cursor-pointer shadow-xs flex items-center gap-1.5"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Confirm Early Checkout</span>
                      </button>
                    )}

                  {conf.suggestedAction?.actionType === 'unlock_auto_checkout' &&
                    onUpdateCheckoutSettings && (
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateCheckoutSettings(
                            conf.suggestedAction!.targetDay || schedule.dayNumber,
                            {
                              plannedCheckoutStart: undefined,
                              checkoutIsUserLocked: false,
                              checkoutIsConfirmed: true,
                            }
                          )
                        }
                        className="px-3 py-1.5 bg-amber-700 hover:bg-amber-800 text-white rounded-lg text-xs font-bold transition-all cursor-pointer shadow-xs flex items-center gap-1.5"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>{conf.suggestedAction.label}</span>
                      </button>
                    )}

                  {conf.suggestedAction?.actionType === 'unlock_auto_checkin' &&
                    onUpdateCheckInSettings && (
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateCheckInSettings(
                            conf.suggestedAction!.targetDay || schedule.dayNumber,
                            {
                              plannedCheckInTime: undefined,
                              checkInIsUserLocked: false,
                            }
                          )
                        }
                        className="px-3 py-1.5 bg-sky-700 hover:bg-sky-800 text-white rounded-lg text-xs font-bold transition-all cursor-pointer shadow-xs flex items-center gap-1.5"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>{conf.suggestedAction.label}</span>
                      </button>
                    )}

                  {(conf.type === 'departure_overflow' || conf.id.startsWith('departure-late-')) && (
                    <>
                      {conf.relatedPlaceIds?.[0] && (
                        <button
                          type="button"
                          onMouseDown={(e) => e.stopPropagation()}
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            onRemovePlace(conf.relatedPlaceIds[0]);
                          }}
                          className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-300 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Remove Activity</span>
                        </button>
                      )}
                      {onOpenDayLogistics && (
                        <button
                          type="button"
                          onClick={onOpenDayLogistics}
                          className="px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-900 border border-indigo-300 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1"
                        >
                          <Plane className="w-3.5 h-3.5" />
                          <span>Departure Transport &amp; Buffer</span>
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
        );
      })()}

      {/* Sequence Hint, Arrival/Flight Logistics & Hotel Break Action Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-neutral-500 bg-neutral-100/70 border border-neutral-200/80 px-3 py-2 rounded-xl">
        <span className="flex items-center gap-1.5 font-medium text-neutral-700">
          <ArrowUpDown className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
          <span>Drag &amp; drop cards or use ↑ / ↓ arrows to reorder visit order</span>
        </span>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onOpenDayLogistics && (
            <button
              type="button"
              onClick={onOpenDayLogistics}
              className="px-2.5 py-1 bg-sky-100/90 hover:bg-sky-200 text-sky-950 border border-sky-300/80 rounded-lg font-bold text-xs transition-colors flex items-center gap-1.5 cursor-pointer shadow-2xs"
              title="Configure Day arrival flight/train, luggage handling, check-out, or departure"
            >
              <Plane className="w-3.5 h-3.5 text-sky-700" />
              <span>
                {dayRole.isSingleDayTrip
                  ? 'Arrival & Departure Logistics'
                  : dayRole.isFinalDay
                  ? 'Checkout, Luggage & Departure'
                  : dayRole.isFirstDay
                  ? 'Arrival, Check-In & Luggage'
                  : 'Optional Transfers & Hotel'}
              </span>
              {currentDayLogistics?.arrivalMode &&
                currentDayLogistics.arrivalMode !== 'already_here' &&
                currentDayLogistics.arrivalTime && (
                  <span className="bg-sky-700 text-white text-[9px] px-1.5 py-0.2 rounded-full">
                    {formatTime12(currentDayLogistics.arrivalTime)}
                  </span>
                )}
              {currentDayLogistics?.departureTime &&
                currentDayLogistics.departureMode &&
                currentDayLogistics.departureMode !== 'none' &&
                currentDayLogistics.departureMode !== 'already_here' && (
                  <span className="bg-indigo-700 text-white text-[9px] px-1.5 py-0.2 rounded-full">
                    {formatTime12(currentDayLogistics.departureTime)}
                  </span>
                )}
            </button>
          )}

          {onAddHotelBreak && (
            <button
              type="button"
              onClick={onAddHotelBreak}
              className="px-2.5 py-1 bg-amber-100/90 hover:bg-amber-200 text-amber-900 border border-amber-300/80 rounded-lg font-bold text-xs transition-colors flex items-center gap-1.5 cursor-pointer shadow-2xs"
              title="Add a hotel break to freshen up, rest, or shower (1-5h)"
            >
              <Coffee className="w-3.5 h-3.5 text-amber-700" />
              <span>+ Add Hotel Break</span>
            </button>
          )}

          <span className="text-[11px] text-neutral-500 font-mono font-bold bg-white px-2 py-0.5 rounded border border-neutral-200">
            {placeStops.length} stops
          </span>
        </div>
      </div>

      {/* Sequential Timeline Nodes */}
      <div className="relative pl-6 space-y-3 before:absolute before:left-3 before:top-4 before:bottom-4 before:w-[2px] before:bg-neutral-200">
        {schedule.stops.map((stop, idx) => {
          const isSelected = selectedStopId === stop.id;
          const leg = stop.legBefore;
          const legKey = leg ? `${leg.fromId}->${leg.toId}` : null;

          // Walking duration for this leg
          const walkMin = leg?.alternatives?.walking?.durationMinutes || Math.round((leg?.distanceKm || 1) * 12);
          const taxiMin = leg?.alternatives?.taxi?.durationMinutes || Math.max(4, Math.round((leg?.distanceKm || 1) * 2.5));
          const transitMin = leg?.alternatives?.transit?.durationMinutes || 12;

          // Rule: Recommend Walking if under 15 mins walk, otherwise Uber/Taxi
          const recommendWalking = walkMin <= 15;

          const isPlace = stop.kind === 'place' && stop.place;
          const isAvailableTime = stop.kind === 'available_time' && Boolean(stop.availableSlot);
          const isFixedCommitment =
            !isPlace &&
            !isAvailableTime &&
            (stop.constraintType === 'hard_fixed' ||
              stop.kind === 'arrival' ||
              stop.kind === 'arrival_processing' ||
              stop.kind === 'hotel_check_in' ||
              stop.kind === 'freshen_up' ||
              stop.kind === 'hotel_check_out' ||
              stop.kind === 'blocked_period' ||
              stop.kind === 'departure_transit');
          const placeIndexInDay = isPlace ? placeIds.indexOf(stop.place!.id) : -1;
          const isFirstPlace = placeIndexInDay === 0;
          const isLastPlace = placeIndexInDay === placeIds.length - 1;
          const isBeingDragged = isPlace && draggedPlaceId === stop.place!.id;
          const isDragTarget = isPlace && dragOverPlaceId === stop.place!.id;
          const isAvailDragTarget = isAvailableTime && dragOverAvailableStopId === stop.id;
          const isFixedDragTarget = isFixedCommitment && dragOverFixedStopId === stop.id;
          const availDropPreview =
            isAvailableTime && stop.availableSlot && draggedPlace && (isAvailDragTarget || draggedPlace)
              ? evaluateSlotDropPreview(stop.availableSlot, draggedPlace)
              : null;

          // Transport pink bar is shown for all days between consecutive stops that require travel.
          // Suppress only if moving at the exact same physical location (< 0.05 km) or directly hotel-start <-> check_in.
          const isSameLocationLeg =
            Boolean(leg) &&
            ((leg!.hasValidCoordinates !== false && leg!.distanceKm < 0.05) ||
              (leg!.fromId.includes('hotel-start') && leg!.toId.includes('check_in')) ||
              (leg!.fromId.includes('check_in') && leg!.toId.includes('hotel-start')));

          const legPreferredMode: TransportMode =
            leg?.preferredMode || tripConfig?.preferences?.defaultTransportMode || 'walking';
          const legRecommendedMode: TransportMode =
            leg?.recommendedMode || (recommendWalking ? 'walking' : 'taxi');

          return (
            <React.Fragment key={stop.id}>
              {/* Pink Color Bar: Preferred Type of Transport (shown on all days) */}
              {leg && !isSameLocationLeg && (
                <div className="relative -ml-6 pl-6 py-1.5">
                  {leg.hasValidCoordinates === false ? (
                    <>
                      {/* Spine Node Icon for Unverified Leg */}
                      <div className="absolute left-[7px] top-1/2 -translate-y-1/2 w-4 h-4 rounded-full bg-amber-500 border-2 border-white flex items-center justify-center text-[10px] shadow-xs z-10">
                        <span className="w-1.5 h-1.5 rounded-full bg-white"></span>
                      </div>

                      {/* Warning Banner: No fabricated estimates */}
                      <div className="bg-amber-50 border-2 border-amber-300 rounded-xl p-3 text-xs text-amber-950 shadow-2xs">
                        <div className="flex items-center gap-2 font-bold text-amber-900">
                          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                          <span>Location not validated — select a valid address to calculate travel time</span>
                        </div>
                        <p className="text-[11px] text-amber-800 mt-1 ml-6">
                          Coordinates for <strong>{leg.fromName}</strong> or <strong>{leg.toName}</strong> are unverified. Please lookup and select a verified address to calculate accurate distances and routes.
                        </p>
                      </div>
                    </>
                  ) : (
                    <>
                      {/* Spine Node Icon */}
                      <div className="absolute left-[7px] top-1/2 -translate-y-1/2 w-4 h-4 rounded-full bg-pink-500 border-2 border-white flex items-center justify-center text-[10px] shadow-xs z-10">
                        <span className="w-1.5 h-1.5 rounded-full bg-white"></span>
                      </div>

                      {/* The Requested Pink Color Bar */}
                      <div className="bg-pink-50 border-2 border-pink-200 rounded-xl p-3 text-xs text-pink-950 shadow-2xs transition-all hover:border-pink-300">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                          <div className="space-y-1">
                            <div className="text-[11px] font-bold text-pink-950 flex items-center gap-1.5 flex-wrap">
                              <span>{leg.fromName}</span>
                              <span className="text-pink-500">→</span>
                              <span>{leg.toName}</span>
                              <span className="font-mono text-pink-800 font-bold bg-pink-100 px-1.5 py-0.5 rounded text-[11px]">
                                {leg.durationMinutes} min ({leg.distanceKm.toFixed(1)} km)
                              </span>
                            </div>

                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-bold text-pink-900 flex items-center gap-1.5">
                                {getModeIcon(leg.chosenMode)}
                                <span>Selected: {formatModeLabel(leg.chosenMode)}</span>
                              </span>

                              <span className="text-[10px] font-semibold bg-white/90 text-pink-900 border border-pink-200 px-1.5 py-0.5 rounded">
                                Preferred: {formatModeLabel(legPreferredMode)}
                              </span>

                              <span className="text-[10px] font-semibold bg-pink-100/90 text-pink-900 px-1.5 py-0.5 rounded">
                                Recommended: {formatModeLabel(legRecommendedMode)}
                              </span>
                            </div>

                            {/* Recommendation Note */}
                            <div className="text-[11px] text-pink-800">
                              {recommendWalking ? (
                                <span className="font-medium text-pink-800">
                                  💡 Under 15 mins walk (~{walkMin} mins) · Walking fits preference
                                </span>
                              ) : (
                                <span className="font-medium text-pink-800">
                                  💡 Walk is {walkMin} mins (over {tripConfig?.preferences?.maxWalkingMinutesPerLeg ?? 15} min preference) —{' '}
                                  <strong>{formatModeLabel(legRecommendedMode)}</strong> recommended ({legRecommendedMode === 'transit' ? `${transitMin} mins` : `${taxiMin} mins`})
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Quick Mode Override Buttons */}
                          <div className="flex items-center gap-1 shrink-0 bg-white/80 p-1 rounded-lg border border-pink-200">
                            <button
                              type="button"
                              onClick={() => onLegModeChange(legKey!, 'walking')}
                              className={`px-2 py-1 rounded text-[11px] font-semibold transition-colors cursor-pointer flex items-center gap-1 ${
                                leg.chosenMode === 'walking'
                                  ? 'bg-pink-600 text-white shadow-2xs'
                                  : 'text-neutral-700 hover:bg-pink-50'
                              }`}
                            >
                              <Footprints className="w-3 h-3" />
                              <span>Walk ({walkMin}m)</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => onLegModeChange(legKey!, 'taxi')}
                              className={`px-2 py-1 rounded text-[11px] font-semibold transition-colors cursor-pointer flex items-center gap-1 ${
                                leg.chosenMode === 'taxi'
                                  ? 'bg-pink-600 text-white shadow-2xs'
                                  : 'text-neutral-700 hover:bg-pink-50'
                              }`}
                            >
                              <Car className="w-3 h-3" />
                              <span>Uber/Taxi ({taxiMin}m)</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => onLegModeChange(legKey!, 'transit')}
                              className={`px-2 py-1 rounded text-[11px] font-semibold transition-colors cursor-pointer flex items-center gap-1 ${
                                leg.chosenMode === 'transit'
                                  ? 'bg-pink-600 text-white shadow-2xs'
                                  : 'text-neutral-700 hover:bg-pink-50'
                              }`}
                            >
                              <Train className="w-3 h-3" />
                              <span>Transit ({transitMin}m)</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* Stop / Destination Card (card is drop target; only the GripVertical handle initiates drag) */}
              <div
                data-stop-card="true"
                onClick={() => onSelectStop(stop.id)}
                onDragOver={
                  isPlace
                    ? (e) => handleDragOver(e, stop.place!.id)
                    : isAvailableTime
                    ? (e) => {
                        e.preventDefault();
                        e.dataTransfer.dropEffect = 'move';
                        if (dragOverAvailableStopId !== stop.id) {
                          setDragOverAvailableStopId(stop.id);
                        }
                      }
                    : isFixedCommitment
                    ? (e) => {
                        e.preventDefault();
                        e.dataTransfer.dropEffect = 'none';
                        if (dragOverFixedStopId !== stop.id) {
                          setDragOverFixedStopId(stop.id);
                        }
                      }
                    : undefined
                }
                onDragLeave={
                  isPlace
                    ? handleDragLeave
                    : isAvailableTime
                    ? () => setDragOverAvailableStopId(null)
                    : isFixedCommitment
                    ? () => setDragOverFixedStopId(null)
                    : undefined
                }
                onDrop={
                  isPlace
                    ? (e) => handleDrop(e, stop.place!.id)
                    : isAvailableTime
                    ? (e) => {
                        e.preventDefault();
                        setDragOverAvailableStopId(null);
                        const sourceId =
                          e.dataTransfer.getData('text/plain') ||
                          draggedPlace?.id ||
                          draggedPlaceId;
                        setDraggedPlaceId(null);
                        onDragPlaceEnd?.();
                        if (sourceId && stop.availableSlot && onDropPlaceInAvailableSlot) {
                          onDropPlaceInAvailableSlot(sourceId, stop.availableSlot);
                        }
                      }
                    : isFixedCommitment
                    ? (e) => {
                        e.preventDefault();
                        setDragOverFixedStopId(null);
                        const sourceId =
                          e.dataTransfer.getData('text/plain') ||
                          draggedPlace?.id ||
                          draggedPlaceId;
                        setDraggedPlaceId(null);
                        onDragPlaceEnd?.();
                        if (sourceId && onDropOnFixedCommitment) {
                          onDropOnFixedCommitment(sourceId, stop);
                        }
                      }
                    : undefined
                }
                className={`relative rounded-xl border p-3.5 transition-all select-none ${
                  isBeingDragged
                    ? 'opacity-40 border-dashed border-pink-400 bg-pink-50/50'
                    : isAvailDragTarget
                    ? availDropPreview && !availDropPreview.fits
                      ? 'border-2 border-rose-500 bg-rose-50/80 shadow-md ring-2 ring-rose-400'
                      : 'border-2 border-emerald-500 bg-emerald-50/90 shadow-md ring-2 ring-emerald-400'
                    : isFixedDragTarget
                    ? 'border-2 border-rose-500 bg-rose-50/80 ring-2 ring-rose-400'
                    : isDragTarget
                    ? 'border-2 border-pink-500 bg-pink-50/40 shadow-md ring-2 ring-pink-400'
                    : isSelected
                    ? 'border-blue-500 bg-blue-50/20 shadow-md ring-1 ring-blue-500'
                    : stop.scheduleFeasible === false
                    ? 'border-2 border-rose-400 bg-rose-50/70'
                    : stop.kind === 'available_time'
                    ? stop.availableSlot?.preference === 'rest_at_hotel'
                      ? 'border-2 border-dashed border-sky-300 bg-sky-50/40 hover:border-sky-400'
                      : stop.availableSlot?.preference === 'left_empty'
                      ? 'border border-dashed border-neutral-300 bg-neutral-50/50'
                      : draggedPlace
                      ? 'border-2 border-dashed border-emerald-400 bg-emerald-50/40'
                      : 'border-2 border-dashed border-neutral-300 bg-neutral-50/80 hover:border-emerald-400'
                    : stop.kind === 'arrival' || stop.kind === 'departure_transit'
                    ? 'border-2 border-indigo-300 bg-indigo-50/70 hover:border-indigo-400 shadow-xs'
                    : stop.kind === 'arrival_processing'
                    ? 'border border-slate-300 bg-slate-50/90'
                    : stop.kind === 'luggage_drop' || stop.kind === 'luggage_retrieval'
                    ? 'border-2 border-purple-300 bg-purple-50/70 hover:border-purple-400'
                    : stop.kind === 'hotel_check_in' || stop.blockedPeriod?.type === 'check_in'
                    ? 'border-2 border-sky-300 bg-sky-50/80 hover:border-sky-400 shadow-xs'
                    : stop.kind === 'freshen_up'
                    ? 'border-2 border-teal-300 bg-teal-50/70 hover:border-teal-400 shadow-xs'
                    : stop.kind === 'hotel_check_out'
                    ? 'border-2 border-amber-300 bg-amber-50/70'
                    : stop.kind === 'hotel_start' || stop.kind === 'hotel_end'
                    ? 'border-neutral-200 bg-neutral-50/80 hover:border-neutral-300'
                    : stop.kind === 'hotel_break' || stop.blockedPeriod?.type === 'hotel_break'
                    ? 'border-2 border-amber-300 bg-amber-50/80 hover:border-amber-400 shadow-xs'
                    : stop.kind === 'blocked_period'
                    ? 'border-rose-300 bg-rose-50/40'
                    : 'border-neutral-200 bg-white hover:border-neutral-300 shadow-xs'
                }`}
              >
                {/* Timeline Node Badge */}
                <div
                  className={`absolute -left-[31px] top-4 w-4 h-4 rounded-full border-2 border-white shadow-xs flex items-center justify-center text-[9px] font-bold ${
                    stop.kind === 'available_time'
                      ? 'bg-emerald-600 text-white'
                      : stop.kind === 'arrival' || stop.kind === 'departure_transit'
                      ? 'bg-indigo-600 text-white'
                      : stop.kind === 'arrival_processing'
                      ? 'bg-slate-600 text-white'
                      : stop.kind === 'luggage_drop' || stop.kind === 'luggage_retrieval'
                      ? 'bg-purple-600 text-white'
                      : stop.kind === 'freshen_up'
                      ? 'bg-teal-600 text-white'
                      : stop.kind === 'hotel_check_in' || stop.blockedPeriod?.type === 'check_in'
                      ? 'bg-sky-600 text-white'
                      : stop.kind === 'hotel_check_out'
                      ? 'bg-amber-600 text-white'
                      : stop.kind === 'hotel_start' || stop.kind === 'hotel_end'
                      ? 'bg-neutral-900 text-white'
                      : stop.kind === 'hotel_break' || stop.blockedPeriod?.type === 'hotel_break'
                      ? 'bg-amber-600 text-white'
                      : stop.kind === 'blocked_period'
                      ? 'bg-rose-600 text-white'
                      : 'bg-blue-600 text-white'
                  }`}
                >
                  {stop.kind === 'available_time'
                    ? '🕒'
                    : stop.kind === 'arrival' || stop.kind === 'departure_transit'
                    ? '✈'
                    : stop.kind === 'arrival_processing'
                    ? '⏱'
                    : stop.kind === 'luggage_drop' || stop.kind === 'luggage_retrieval'
                    ? '🧳'
                    : stop.kind === 'freshen_up'
                    ? '✨'
                    : stop.kind === 'hotel_check_out'
                    ? '🔑'
                    : stop.kind === 'hotel_start' || stop.kind === 'hotel_end'
                    ? 'H'
                    : stop.kind === 'hotel_break' || stop.blockedPeriod?.type === 'hotel_break'
                    ? '☕'
                    : stop.kind === 'hotel_check_in' || stop.blockedPeriod?.type === 'check_in'
                    ? '🏨'
                    : stop.kind === 'blocked_period'
                    ? '!'
                    : isPlace
                    ? placeIndexInDay + 1
                    : idx}
                </div>

                {/* Stop Content Layout */}
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5 flex-1 min-w-0">
                    {/* Drag Handle & Up/Down Arrows for Place cards */}
                    {isPlace && (
                      <div className="flex flex-col items-center justify-center pt-0.5 shrink-0 text-neutral-400">
                        <div
                          draggable={Boolean(isPlace)}
                          onDragStart={(e) => handleDragStart(e, stop.place!)}
                          onDragEnd={handleDragEnd}
                          onClick={(e) => e.stopPropagation()}
                          className="cursor-grab active:cursor-grabbing p-1 hover:text-neutral-700 hover:bg-neutral-100 rounded transition-colors"
                          title="Drag to change visit order"
                        >
                          <GripVertical className="w-4 h-4" />
                        </div>
                        <div className="flex flex-col -space-y-1 mt-0.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleShiftPosition(stop.place!.id, 'up');
                            }}
                            disabled={isFirstPlace}
                            title="Move earlier in visit order"
                            className="p-0.5 text-neutral-400 hover:text-neutral-800 disabled:opacity-20 cursor-pointer disabled:cursor-not-allowed"
                          >
                            <ChevronUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleShiftPosition(stop.place!.id, 'down');
                            }}
                            disabled={isLastPlace}
                            title="Move later in visit order"
                            className="p-0.5 text-neutral-400 hover:text-neutral-800 disabled:opacity-20 cursor-pointer disabled:cursor-not-allowed"
                          >
                            <ChevronDown className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Information Area */}
                    <div className="space-y-1.5 flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap text-xs">
                        {/* Order Dropdown: Quick 1-click order editing for destinations */}
                        {isPlace && (
                          <div className="flex items-center gap-1">
                            <span className="text-[10px] font-bold text-neutral-500 uppercase tracking-wider">
                              Order:
                            </span>
                            <select
                              value={placeIndexInDay + 1}
                              onChange={(e) => {
                                e.stopPropagation();
                                handleDirectPositionChange(
                                  stop.place!.id,
                                  parseInt(e.target.value, 10)
                                );
                              }}
                              onClick={(e) => e.stopPropagation()}
                              title="Click to change visit order directly"
                              className="font-bold text-[11px] bg-slate-900 hover:bg-slate-800 text-white px-2 py-0.5 rounded cursor-pointer border-0 shadow-2xs font-mono"
                            >
                              {placeIds.map((_, pIdx) => (
                                <option
                                  key={pIdx + 1}
                                  value={pIdx + 1}
                                  className="bg-white text-neutral-900"
                                >
                                  Stop #{pIdx + 1}{' '}
                                  {pIdx === 0
                                    ? '(First)'
                                    : pIdx === placeIds.length - 1
                                    ? '(Last)'
                                    : ''}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}

                        {/* Specific Logistic Badges */}
                        {stop.kind === 'available_time' && (
                          <span className="font-bold text-[10px] bg-emerald-700 text-white px-2 py-0.5 rounded flex items-center gap-1 shadow-2xs">
                            <Clock className="w-3 h-3" />
                            <span>
                              {stop.availableSlot?.isBeforeDeparture
                                ? 'Available Time Before Departure'
                                : 'Available Time'}
                            </span>
                          </span>
                        )}

                        {stop.kind === 'arrival' && (
                          <span className="font-bold text-[10px] bg-indigo-700 text-white px-2 py-0.5 rounded flex items-center gap-1 shadow-2xs">
                            <Plane className="w-3 h-3" />
                            <span>Arrival (Protected)</span>
                          </span>
                        )}

                        {stop.kind === 'arrival_processing' && (
                          <span className="font-bold text-[10px] bg-slate-700 text-white px-2 py-0.5 rounded flex items-center gap-1 shadow-2xs">
                            <Clock className="w-3 h-3" />
                            <span>Baggage &amp; Arrival Buffer</span>
                          </span>
                        )}

                        {(stop.kind === 'luggage_drop' || stop.kind === 'luggage_retrieval') && (
                          <span className="font-bold text-[10px] bg-purple-700 text-white px-2 py-0.5 rounded flex items-center gap-1 shadow-2xs">
                            <Briefcase className="w-3 h-3" />
                            <span>
                              {stop.kind === 'luggage_drop'
                                ? stop.entityRole === 'LUGGAGE_STORAGE_DROPOFF'
                                  ? 'Luggage Storage Drop-Off'
                                  : 'Luggage Drop-Off'
                                : stop.entityRole === 'LUGGAGE_PICKUP'
                                ? 'Luggage Pickup'
                                : 'Luggage Retrieval'}
                            </span>
                          </span>
                        )}

                        {(stop.kind === 'hotel_check_in' || stop.blockedPeriod?.type === 'check_in') && (
                          <span className="font-bold text-[10px] bg-sky-700 text-white px-2 py-0.5 rounded flex items-center gap-1 shadow-2xs">
                            <Building className="w-3 h-3" />
                            <span>Hotel Check-In</span>
                          </span>
                        )}

                        {stop.kind === 'freshen_up' && (
                          <span className="font-bold text-[10px] bg-teal-700 text-white px-2 py-0.5 rounded flex items-center gap-1 shadow-2xs">
                            <Sparkles className="w-3 h-3" />
                            <span>Freshen Up / Unpack &amp; Rest</span>
                          </span>
                        )}

                        {stop.kind === 'hotel_check_out' && (
                          <span className="font-bold text-[10px] bg-amber-700 text-white px-2 py-0.5 rounded flex items-center gap-1 shadow-2xs">
                            <Building className="w-3 h-3" />
                            <span>Hotel Check-Out</span>
                          </span>
                        )}

                        {stop.kind === 'departure_transit' && (
                          <span className="font-bold text-[10px] bg-indigo-800 text-white px-2 py-0.5 rounded flex items-center gap-1 shadow-2xs">
                            <Plane className="w-3 h-3" />
                            <span>
                              {stop.category === 'train'
                                ? 'Departure Train'
                                : stop.category === 'bus'
                                ? 'Departure Bus'
                                : stop.category === 'car'
                                ? 'Car Departure'
                                : stop.category === 'other'
                                ? 'Final Departure'
                                : 'Departure Flight'}
                            </span>
                          </span>
                        )}

                        {/* Hotel Break badge */}
                        {(stop.kind === 'hotel_break' || stop.blockedPeriod?.type === 'hotel_break') && (
                          <span className="font-bold text-[10px] bg-amber-600 text-white px-2 py-0.5 rounded flex items-center gap-1 shadow-2xs">
                            <Coffee className="w-3 h-3" />
                            <span>Hotel Break (Freshen Up)</span>
                          </span>
                        )}

                        {/* General locked booking indicator */}
                        {stop.kind === 'blocked_period' &&
                          stop.blockedPeriod?.type !== 'hotel_break' &&
                          stop.blockedPeriod?.type !== 'check_in' && (
                            <span className="font-bold text-[10px] bg-rose-600 text-white px-2 py-0.5 rounded flex items-center gap-1">
                              <Lock className="w-3 h-3" />
                              <span>Locked Timed Entry</span>
                            </span>
                          )}

                        {/* Constraint Type Badge */}
                        {stop.constraintType === 'hard_fixed' && (
                          <span className="font-bold text-[10px] bg-slate-900 text-white px-1.5 py-0.5 rounded flex items-center gap-1">
                            <Lock className="w-2.5 h-2.5" />
                            <span>Hard-Fixed</span>
                          </span>
                        )}

                        {/* Arrival & Departure Time Window (gated on routeValid & scheduleFeasible) */}
                        {stop.routeValid === false ||
                        (stop.scheduleFeasible === false && stop.kind !== 'hotel_check_in') ? (
                          <span className="font-mono font-bold text-rose-700 bg-rose-100 px-2 py-0.5 rounded text-[11px]">
                            {stop.scheduleFeasible === false
                              ? `Requested ${formatTime12(stop.arrivalTime)} — Conflict (Resolution Needed)`
                              : 'Departure pending valid route'}
                          </span>
                        ) : (
                          <span className="font-mono font-bold text-neutral-900 tabular-nums">
                            {stop.kind === 'hotel_end'
                              ? `Return: ${formatTime12(stop.arrivalTime)}`
                              : stop.kind === 'hotel_start'
                              ? `Depart: ${formatTime12(stop.departureTime)}`
                              : stop.kind === 'arrival'
                              ? `Arrives: ${formatTime12(stop.arrivalTime)}`
                              : `${formatTime12(stop.arrivalTime)} - ${formatTime12(stop.departureTime)}`}
                          </span>
                        )}

                        {stop.kind === 'hotel_end' && (
                          <span className="text-[10px] font-medium text-neutral-500 bg-neutral-100 px-2 py-0.5 rounded">
                            Day concludes (no set target end time)
                          </span>
                        )}

                        {stop.durationMinutes > 0 && (
                          <>
                            <span className="text-neutral-300">·</span>
                            <span className="text-neutral-700 font-mono text-[11px] font-semibold bg-neutral-100 px-1.5 py-0.5 rounded">
                              {formatDurationWithLabel(stop.durationMinutes)}{' '}
                              {stop.kind === 'place'
                                ? 'visit'
                                : stop.kind === 'available_time'
                                ? 'free'
                                : ''}
                            </span>
                          </>
                        )}

                        {stop.category && stop.kind !== 'available_time' && (
                          <>
                            <span className="text-neutral-300">·</span>
                            <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
                              {stop.category}
                            </span>
                          </>
                        )}
                      </div>

                      <h4 className="font-bold text-neutral-900 text-sm leading-snug">
                        {stop.title}
                      </h4>

                      {stop.subtitle &&
                        stop.kind !== 'hotel_check_out' &&
                        !(stop.kind === 'hotel_check_in' && stop.checkInMeta) && (
                          <p className="text-[11px] text-neutral-600 font-medium">
                            {stop.subtitle}
                          </p>
                        )}

                      {/* Smart Hotel Check-In Breakdown & Controls */}
                      {stop.kind === 'hotel_check_in' && stop.checkInMeta && (
                        <div className="mt-1.5 p-2.5 bg-white/90 border border-sky-200 rounded-xl space-y-2 text-[11px]">
                          <div className="flex flex-wrap items-center gap-2 text-neutral-800">
                            <span className="font-mono font-bold bg-sky-100 text-sky-950 px-2 py-0.5 rounded">
                              Planned check-in: {formatTime12(stop.checkInMeta.plannedCheckInStart)} –{' '}
                              {formatTime12(stop.checkInMeta.plannedCheckInEnd)}
                            </span>
                            <span className="font-mono font-semibold bg-neutral-100 text-neutral-800 px-2 py-0.5 rounded border border-neutral-200">
                              Earliest permitted: {formatTime12(stop.checkInMeta.earliestCheckInTime)}
                            </span>
                            {stop.checkInMeta.latestCheckInTime && (
                              <span className="font-mono font-semibold bg-amber-50 text-amber-900 px-2 py-0.5 rounded border border-amber-200">
                                Latest deadline: {formatTime12(stop.checkInMeta.latestCheckInTime)}
                              </span>
                            )}
                            {stop.checkInMeta.isUserLocked && (
                              <span className="font-bold text-[10px] bg-slate-900 text-white px-2 py-0.5 rounded flex items-center gap-1">
                                <Lock className="w-2.5 h-2.5" />
                                <span>User-Locked</span>
                              </span>
                            )}
                          </div>

                          <p className="text-sky-950 font-semibold">
                            Status: {stop.checkInMeta.statusLabel}
                          </p>

                          {stop.checkInMeta.adjustmentMessage && (
                            <div className="p-2 bg-sky-50 border border-sky-200 rounded-lg text-[11px] text-sky-900 flex items-start gap-1.5">
                              <Sparkles className="w-3.5 h-3.5 text-sky-600 shrink-0 mt-0.5" />
                              <span>{stop.checkInMeta.adjustmentMessage}</span>
                            </div>
                          )}

                          <div className="flex flex-wrap items-center gap-2 pt-0.5">
                            {onUpdateCheckInSettings && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setInlineCheckInTime(stop.checkInMeta!.plannedCheckInStart);
                                  setInlineCheckInDuration(stop.checkInMeta!.checkInDurationMin);
                                  setInlineCheckInLocked(stop.checkInMeta!.isUserLocked);
                                  setIsEditingCheckInInline((prev) => !prev);
                                }}
                                className="px-2.5 py-1 bg-white hover:bg-sky-100 text-sky-950 border border-sky-300 rounded-lg text-[11px] font-bold cursor-pointer transition-colors flex items-center gap-1"
                              >
                                <Pencil className="w-3 h-3" />
                                <span>
                                  {isEditingCheckInInline ? 'Close Editor' : 'Change Check-In'}
                                </span>
                              </button>
                            )}
                          </div>

                          {isEditingCheckInInline && onUpdateCheckInSettings && (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="p-2.5 bg-sky-50/70 border border-sky-300 rounded-xl space-y-2 mt-1"
                            >
                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                <div>
                                  <label className="text-[10px] font-bold text-neutral-700 block mb-0.5">
                                    Planned Check-In Start
                                  </label>
                                  <input
                                    type="time"
                                    value={inlineCheckInTime}
                                    onChange={(e) => setInlineCheckInTime(e.target.value)}
                                    className="w-full px-2 py-1 border border-sky-300 rounded font-mono font-bold bg-white"
                                  />
                                </div>
                                <div>
                                  <label className="text-[10px] font-bold text-neutral-700 block mb-0.5">
                                    Duration (mins)
                                  </label>
                                  <input
                                    type="number"
                                    min={5}
                                    max={60}
                                    step={5}
                                    value={inlineCheckInDuration}
                                    onChange={(e) =>
                                      setInlineCheckInDuration(
                                        Math.max(5, parseInt(e.target.value, 10) || 15)
                                      )
                                    }
                                    className="w-full px-2 py-1 border border-sky-300 rounded font-mono font-bold bg-white"
                                  />
                                </div>
                                <div className="flex items-end">
                                  <label className="flex items-center gap-1.5 text-[11px] font-semibold text-neutral-800 bg-white px-2 py-1.5 rounded border border-sky-300 w-full cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={inlineCheckInLocked}
                                      onChange={(e) => setInlineCheckInLocked(e.target.checked)}
                                      className="rounded text-sky-700"
                                    />
                                    <span>Keep my planned check-in time fixed</span>
                                  </label>
                                </div>
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    onUpdateCheckInSettings(schedule.dayNumber, {
                                      plannedCheckInTime: inlineCheckInTime,
                                      checkInDurationMin: inlineCheckInDuration,
                                      checkInIsUserLocked: inlineCheckInLocked,
                                    });
                                    setIsEditingCheckInInline(false);
                                  }}
                                  className="px-2.5 py-1 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-[11px] font-bold cursor-pointer"
                                >
                                  Apply Check-In Time
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    onUpdateCheckInSettings(schedule.dayNumber, {
                                      plannedCheckInTime: undefined,
                                      checkInDurationMin: inlineCheckInDuration,
                                      checkInIsUserLocked: false,
                                    });
                                    setIsEditingCheckInInline(false);
                                  }}
                                  className="px-2.5 py-1 bg-white hover:bg-neutral-100 text-neutral-700 border border-neutral-300 rounded-lg text-[11px] font-semibold cursor-pointer"
                                >
                                  Reset to Auto
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Smart Hotel Checkout Breakdown & Controls */}
                      {stop.kind === 'hotel_check_out' && stop.checkoutMeta && (
                        <div className="mt-1.5 p-2.5 bg-white/90 border border-amber-200 rounded-xl space-y-2 text-[11px]">
                          <div className="flex flex-wrap items-center gap-2 text-neutral-800">
                            <span className="font-mono font-bold bg-amber-100 text-amber-950 px-2 py-0.5 rounded">
                              Planned: {formatTime12(stop.checkoutMeta.plannedCheckoutStart)} –{' '}
                              {formatTime12(stop.checkoutMeta.plannedCheckoutEnd)}
                            </span>
                            <span className="font-mono font-semibold bg-neutral-100 text-neutral-800 px-2 py-0.5 rounded border border-neutral-200">
                              Hotel deadline: {formatTime12(stop.checkoutMeta.checkoutDeadline)}
                            </span>
                            {stop.checkoutMeta.isUserLocked && (
                              <span className="font-bold text-[10px] bg-slate-900 text-white px-2 py-0.5 rounded flex items-center gap-1">
                                <Lock className="w-2.5 h-2.5" />
                                <span>User-Locked</span>
                              </span>
                            )}
                            {stop.checkoutMeta.isConfirmed && !stop.checkoutMeta.isUserLocked && (
                              <span className="font-bold text-[10px] bg-emerald-700 text-white px-2 py-0.5 rounded flex items-center gap-1">
                                <CheckCircle2 className="w-2.5 h-2.5" />
                                <span>Confirmed</span>
                              </span>
                            )}
                          </div>

                          <p className="text-amber-950 font-semibold">
                            Status: {stop.checkoutMeta.statusLabel}
                          </p>

                          <div className="flex flex-wrap items-center gap-2 pt-0.5">
                            {stop.checkoutMeta.isAutoAdjustedEarly &&
                              !stop.checkoutMeta.isConfirmed &&
                              onConfirmEarlyCheckout && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onConfirmEarlyCheckout(
                                      schedule.dayNumber,
                                      stop.checkoutMeta!.plannedCheckoutStart
                                    );
                                  }}
                                  className="px-2.5 py-1 bg-amber-700 hover:bg-amber-800 text-white rounded-lg text-[11px] font-bold cursor-pointer transition-colors flex items-center gap-1 shadow-2xs"
                                >
                                  <CheckCircle2 className="w-3 h-3" />
                                  <span>Confirm Early Checkout</span>
                                </button>
                              )}

                            {onUpdateCheckoutSettings && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setInlineCheckoutTime(stop.checkoutMeta!.plannedCheckoutStart);
                                  setInlineCheckoutDuration(stop.checkoutMeta!.checkoutDurationMin);
                                  setInlineCheckoutLocked(stop.checkoutMeta!.isUserLocked);
                                  setIsEditingCheckoutInline((prev) => !prev);
                                }}
                                className="px-2.5 py-1 bg-white hover:bg-amber-100 text-amber-950 border border-amber-300 rounded-lg text-[11px] font-bold cursor-pointer transition-colors flex items-center gap-1"
                              >
                                <Pencil className="w-3 h-3" />
                                <span>
                                  {isEditingCheckoutInline ? 'Close Editor' : 'Change Checkout Time'}
                                </span>
                              </button>
                            )}
                          </div>

                          {isEditingCheckoutInline && onUpdateCheckoutSettings && (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="p-2.5 bg-amber-50/70 border border-amber-300 rounded-xl space-y-2 mt-1"
                            >
                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                <div>
                                  <label className="text-[10px] font-bold text-neutral-700 block mb-0.5">
                                    Checkout Start
                                  </label>
                                  <input
                                    type="time"
                                    value={inlineCheckoutTime}
                                    onChange={(e) => setInlineCheckoutTime(e.target.value)}
                                    className="w-full px-2 py-1 border border-amber-300 rounded font-mono font-bold bg-white"
                                  />
                                </div>
                                <div>
                                  <label className="text-[10px] font-bold text-neutral-700 block mb-0.5">
                                    Duration (mins)
                                  </label>
                                  <input
                                    type="number"
                                    min={5}
                                    max={60}
                                    step={5}
                                    value={inlineCheckoutDuration}
                                    onChange={(e) =>
                                      setInlineCheckoutDuration(
                                        Math.max(5, parseInt(e.target.value, 10) || 15)
                                      )
                                    }
                                    className="w-full px-2 py-1 border border-amber-300 rounded font-mono font-bold bg-white"
                                  />
                                </div>
                                <div className="flex items-end">
                                  <label className="flex items-center gap-1.5 text-[11px] font-semibold text-neutral-800 bg-white px-2 py-1.5 rounded border border-amber-300 w-full cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={inlineCheckoutLocked}
                                      onChange={(e) => setInlineCheckoutLocked(e.target.checked)}
                                      className="rounded text-amber-700"
                                    />
                                    <span>Lock checkout time</span>
                                  </label>
                                </div>
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    onUpdateCheckoutSettings(schedule.dayNumber, {
                                      plannedCheckoutStart: inlineCheckoutTime,
                                      checkoutDurationMin: inlineCheckoutDuration,
                                      checkoutIsUserLocked: inlineCheckoutLocked,
                                      checkoutIsConfirmed: true,
                                    });
                                    setIsEditingCheckoutInline(false);
                                  }}
                                  className="px-2.5 py-1 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-[11px] font-bold cursor-pointer"
                                >
                                  Apply Checkout Time
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    onUpdateCheckoutSettings(schedule.dayNumber, {
                                      plannedCheckoutStart: undefined,
                                      checkoutDurationMin: inlineCheckoutDuration,
                                      checkoutIsUserLocked: false,
                                      checkoutIsConfirmed: false,
                                    });
                                    setIsEditingCheckoutInline(false);
                                  }}
                                  className="px-2.5 py-1 bg-white hover:bg-neutral-100 text-neutral-700 border border-neutral-300 rounded-lg text-[11px] font-semibold cursor-pointer"
                                >
                                  Reset to Auto
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Backward-Calculated Departure Constraint Summary Chips */}
                      {stop.kind === 'available_time' && stop.availableSlot?.isBeforeDeparture && (
                        <div className="flex flex-wrap items-center gap-1.5 text-[10px] pt-0.5">
                          {stop.availableSlot.latestSafeLeaveTime && (
                            <span className="bg-amber-100 text-amber-950 border border-amber-300 font-bold px-2 py-0.5 rounded">
                              Latest Safe Leave: {formatTime12(stop.availableSlot.latestSafeLeaveTime)}
                            </span>
                          )}
                          {stop.availableSlot.luggagePickupRequired && (
                            <span className="bg-purple-100 text-purple-900 border border-purple-200 font-semibold px-2 py-0.5 rounded">
                              Includes {stop.availableSlot.luggagePickupDurationMin || 10}m Luggage Pickup
                              {stop.availableSlot.luggagePickupLocationName
                                ? ` (${stop.availableSlot.luggagePickupLocationName})`
                                : ''}
                            </span>
                          )}
                          {stop.availableSlot.requiredTerminalArrivalTime && (
                            <span className="bg-indigo-100 text-indigo-950 border border-indigo-200 font-semibold px-2 py-0.5 rounded">
                              Required Arrival: {formatTime12(stop.availableSlot.requiredTerminalArrivalTime)}
                            </span>
                          )}
                        </div>
                      )}

                      {/* Drop Target Hover Prompt for Available Time */}
                      {isAvailableTime && draggedPlace && (
                        <div
                          className={`mt-1.5 px-3 py-2 rounded-lg border text-[11px] font-bold flex items-center justify-between gap-2 transition-all ${
                            isAvailDragTarget
                              ? availDropPreview && !availDropPreview.fits
                                ? 'bg-rose-100 border-rose-400 text-rose-950'
                                : 'bg-emerald-100 border-emerald-400 text-emerald-950'
                              : 'bg-emerald-50/90 border-emerald-200 text-emerald-900'
                          }`}
                        >
                          <span>
                            {isAvailDragTarget
                              ? 'Drop here to schedule this activity.'
                              : `Drag "${draggedPlace.name}" here to schedule`}
                          </span>
                          {availDropPreview && (
                            <span className="font-mono text-[10px] shrink-0">
                              {availDropPreview.fits
                                ? `Fits (${formatDuration(availDropPreview.remainingMin)} left after ${formatDuration(
                                    availDropPreview.toPlaceMin + availDropPreview.toNextMin
                                  )} travel)`
                                : `Exceeds by ${formatDuration(-availDropPreview.remainingMin)} — drop for options`}
                            </span>
                          )}
                        </div>
                      )}

                      {/* Fixed Commitment Drop Guard Hint */}
                      {isFixedDragTarget && (
                        <div className="mt-1.5 px-3 py-1.5 rounded-lg border border-rose-300 bg-rose-100 text-rose-950 text-[11px] font-bold">
                          Fixed commitment — cannot replace or shift this time. Drop onto Available Time instead.
                        </div>
                      )}

                      {/* Interactive Available Time Actions */}
                      {stop.kind === 'available_time' && stop.availableSlot && (
                        <div className="flex flex-wrap items-center gap-2 pt-1.5">
                          {onAddActivityInSlot && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onAddActivityInSlot(stop.availableSlot!);
                              }}
                              className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg text-xs font-bold transition-colors cursor-pointer flex items-center gap-1.5 shadow-2xs"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>+ Add Activity During Free Time</span>
                            </button>
                          )}

                          {onSetFreeTimePreference && (
                            <>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  const nextPref =
                                    stop.availableSlot!.preference === 'left_empty'
                                      ? 'open'
                                      : 'left_empty';
                                  onSetFreeTimePreference(
                                    schedule.dayNumber,
                                    stop.availableSlot!.slotKey,
                                    nextPref
                                  );
                                }}
                                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                                  stop.availableSlot.preference === 'left_empty'
                                    ? 'bg-neutral-800 text-white border-neutral-800'
                                    : 'bg-white hover:bg-neutral-100 text-neutral-700 border-neutral-300'
                                }`}
                              >
                                Leave Free
                              </button>

                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  const nextPref =
                                    stop.availableSlot!.preference === 'rest_at_hotel'
                                      ? 'open'
                                      : 'rest_at_hotel';
                                  onSetFreeTimePreference(
                                    schedule.dayNumber,
                                    stop.availableSlot!.slotKey,
                                    nextPref
                                  );
                                }}
                                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                                  stop.availableSlot.preference === 'rest_at_hotel'
                                    ? 'bg-sky-700 text-white border-sky-700'
                                    : 'bg-white hover:bg-sky-50 text-sky-900 border-sky-200'
                                }`}
                              >
                                Rest / Wait at Hotel
                              </button>
                            </>
                          )}
                        </div>
                      )}

                      {/* Nearby Restaurants & Cafés Recommendation Section inside Available Time */}
                      {stop.kind === 'available_time' &&
                        stop.availableSlot &&
                        stop.availableSlot.preference !== 'left_empty' &&
                        stop.availableSlot.preference !== 'rest_at_hotel' &&
                        onAddRestaurantInSlot && (
                          <AvailableSlotDiningPanel
                            slot={stop.availableSlot}
                            mealOpportunity={mealOpportunityMap.get(stop.availableSlot.slotKey)}
                            tripConfig={tripConfig}
                            dateISO={schedule.dateISO}
                            timeZone={schedule.timezone}
                            alreadyScheduledNames={alreadyScheduledFoodNames}
                            savedRestaurants={savedRestaurants}
                            onAddRestaurantToSlot={onAddRestaurantInSlot}
                            onSaveRestaurantForLater={onSaveRestaurantForLater}
                            onOpenFoodPreferences={onOpenFoodPreferences}
                            onOpenFullDiningModal={onOpenFullDiningModal}
                          />
                        )}

                      {stop.place?.address && (
                        <p className="text-xs text-neutral-500 line-clamp-1">
                          {stop.place.address}
                        </p>
                      )}

                      {/* Timing of Operations & Ticket & Desired Start badges */}
                      <div className="flex flex-wrap items-center gap-2 pt-0.5">
                        {isPlace && stop.place && (
                          <>
                            {stop.place.desiredStartTime && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-800 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-md shadow-2xs">
                                <Clock className="w-3 h-3 text-indigo-600" />
                                <span>Start: {formatTime12(stop.place.desiredStartTime)}</span>
                              </span>
                            )}

                            {stop.place.isOpen24Hours || stop.place.openHours?.is24Hours ? (
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md">
                                <Clock className="w-3 h-3 text-emerald-600" />
                                <span>Open 24 Hours (24/7)</span>
                              </span>
                            ) : stop.place.openHours ? (
                              <span className="inline-flex items-center gap-1 text-[11px] font-mono text-neutral-600 bg-neutral-100 px-2 py-0.5 rounded-md">
                                <Clock className="w-3 h-3 text-neutral-500" />
                                <span>
                                  Hours: {formatOperatingHoursLabel(stop.place.openHours, stop.place.isOpen24Hours, schedule.dateISO)}
                                </span>
                              </span>
                            ) : null}

                            {stop.place.timedEntryTicket && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-md">
                                <Lock className="w-3 h-3 text-amber-600" />
                                <span>Timed Ticket: {stop.place.ticketTime || 'Fixed'}</span>
                              </span>
                            )}
                          </>
                        )}
                      </div>

                      {stop.place?.highlights && (
                        <p className="text-[11px] text-neutral-600 line-clamp-2 bg-neutral-50 px-2 py-1 rounded border border-neutral-100 mt-1">
                          💡 {stop.place.highlights}
                        </p>
                      )}

                      {/* Stop Conflicts and Actionable Recommendations */}
                      {stop.conflicts && stop.conflicts.length > 0 && (
                        <div className="space-y-2 mt-2.5 pt-2.5 border-t border-rose-100">
                          {stop.conflicts.map((conf) => (
                            <div
                              key={conf.id}
                              className={`p-3 rounded-xl space-y-2 text-xs border ${
                                conf.severity === 'info'
                                  ? 'bg-sky-50/95 border-sky-300 text-sky-950'
                                  : 'bg-rose-50/95 border-rose-300 text-rose-950'
                              }`}
                            >
                              <div className="flex items-start gap-2">
                                {conf.severity === 'info' ? (
                                  <Sparkles className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" />
                                ) : (
                                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                                )}
                                <div className="flex-1 min-w-0">
                                  <div
                                    className={`font-extrabold text-xs ${
                                      conf.severity === 'info' ? 'text-sky-900' : 'text-rose-900'
                                    }`}
                                  >
                                    {conf.title}
                                  </div>
                                  <p className="text-neutral-700 text-[11px] leading-relaxed mt-0.5">
                                    {conf.description}
                                  </p>
                                </div>
                              </div>

                              {/* Actionable buttons (never emitted for purely informational notes without actions) */}
                              {conf.severity !== 'info' && (
                                <div className="flex flex-wrap items-center gap-1.5 pt-1.5 border-t border-rose-200">
                                  <span className="text-[10px] font-bold uppercase tracking-wider text-rose-800 flex items-center gap-1 mr-1">
                                    <Sparkles className="w-3 h-3 text-amber-600" />
                                    <span>Recommendation:</span>
                                  </span>

                                {conf.suggestedAction?.actionType === 'shorten_place_duration' &&
                                  conf.suggestedAction.newDurationMin &&
                                  conf.suggestedAction.targetPlaceId &&
                                  onShortenPlace && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        onShortenPlace(
                                          conf.suggestedAction!.targetPlaceId!,
                                          conf.suggestedAction!.newDurationMin!
                                        );
                                      }}
                                      className="px-2.5 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-bold transition-colors cursor-pointer flex items-center gap-1 shadow-2xs"
                                    >
                                      <Clock className="w-3.5 h-3.5" />
                                      <span>{conf.suggestedAction.label}</span>
                                    </button>
                                  )}

                                {(conf.id.startsWith('overlap-checkin-') ||
                                  conf.id.startsWith('late-checkin-planned-')) && (
                                  <>
                                    {isPlace && onMovePlaceAfterCheckIn && (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          onMovePlaceAfterCheckIn(stop.place!.id);
                                        }}
                                        className="px-2.5 py-1 bg-sky-700 hover:bg-sky-800 text-white rounded-lg text-xs font-bold transition-colors cursor-pointer flex items-center gap-1 shadow-2xs"
                                      >
                                        <Building className="w-3.5 h-3.5" />
                                        <span>Move After Check-In</span>
                                      </button>
                                    )}
                                    {isPlace && numDays > 1 && (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          onMovePlaceToDay(
                                            stop.place!.id,
                                            schedule.dayNumber < numDays ? schedule.dayNumber + 1 : 2
                                          );
                                        }}
                                        className="px-2.5 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-bold transition-colors cursor-pointer flex items-center gap-1 shadow-2xs"
                                      >
                                        <Calendar className="w-3.5 h-3.5" />
                                        <span>
                                          Move to Day{' '}
                                          {schedule.dayNumber < numDays ? schedule.dayNumber + 1 : 2}
                                        </span>
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        onEditHotel();
                                      }}
                                      className="px-2.5 py-1 bg-white hover:bg-neutral-100 text-neutral-800 border border-neutral-300 rounded-lg text-xs font-bold transition-colors cursor-pointer flex items-center gap-1"
                                    >
                                      <Pencil className="w-3 h-3" />
                                      <span>Change Check-In Time</span>
                                    </button>
                                  </>
                                )}

                                {conf.suggestedAction?.actionType === 'adjust_hotel_departure' &&
                                  conf.suggestedAction.newDepartureTime &&
                                  onAdjustHotelDeparture && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        onAdjustHotelDeparture(
                                          conf.suggestedAction!.targetDay || schedule.dayNumber,
                                          conf.suggestedAction!.newDepartureTime!
                                        );
                                      }}
                                      className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold transition-colors cursor-pointer flex items-center gap-1 shadow-2xs"
                                      title={`Advance hotel departure to ${conf.suggestedAction.newDepartureTime}`}
                                    >
                                      <Building className="w-3.5 h-3.5" />
                                      <span>Depart Hotel at {conf.suggestedAction.newDepartureTime} (Timing Logical)</span>
                                    </button>
                                  )}

                                {conf.suggestedAction?.actionType === 'adjust_place_start_time' &&
                                  conf.suggestedAction.newPlaceStartTime &&
                                  isPlace &&
                                  onAdjustPlaceStartTime && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        onAdjustPlaceStartTime(
                                          stop.place!.id,
                                          conf.suggestedAction!.newPlaceStartTime!
                                        );
                                      }}
                                      className="px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold transition-colors cursor-pointer flex items-center gap-1 shadow-2xs"
                                      title={`Set start time to ${conf.suggestedAction.newPlaceStartTime}`}
                                    >
                                      <Clock className="w-3.5 h-3.5" />
                                      <span>Start After Departure ({conf.suggestedAction.newPlaceStartTime})</span>
                                    </button>
                                  )}

                                {conf.suggestedAction?.targetDay && isPlace && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onMovePlaceToDay(
                                        stop.place!.id,
                                        conf.suggestedAction!.targetDay!
                                      );
                                    }}
                                    className="px-2.5 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-bold transition-colors cursor-pointer flex items-center gap-1 shadow-2xs"
                                    title={`Move to Day ${conf.suggestedAction.targetDay}`}
                                  >
                                    <Calendar className="w-3.5 h-3.5" />
                                    <span>
                                      Move to Day {conf.suggestedAction.targetDay} (Fits before closing)
                                    </span>
                                  </button>
                                )}

                                {isPlace && placeIndexInDay > 0 && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleDirectPositionChange(stop.place!.id, 1);
                                    }}
                                    className="px-2.5 py-1 bg-white hover:bg-rose-100 text-rose-900 border border-rose-300 rounded-lg text-xs font-bold transition-colors cursor-pointer flex items-center gap-1 shadow-2xs"
                                    title="Move this stop to the morning (Stop #1)"
                                  >
                                    <ArrowUp className="w-3.5 h-3.5 text-rose-600" />
                                    <span>Move to Stop #1 (Morning Timing)</span>
                                  </button>
                                )}

                                {(conf.type === 'departure_overflow' || conf.id.startsWith('departure-late-')) && (
                                  <>
                                    {isPlace && (
                                      <button
                                        type="button"
                                        onMouseDown={(e) => e.stopPropagation()}
                                        onPointerDown={(e) => e.stopPropagation()}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          onRemovePlace(stop.place!.id);
                                        }}
                                        className="px-2.5 py-1 bg-rose-100 hover:bg-rose-200 text-rose-900 border border-rose-300 rounded-lg text-xs font-bold transition-colors cursor-pointer flex items-center gap-1"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                        <span>Remove Activity</span>
                                      </button>
                                    )}
                                    {onOpenDayLogistics && (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          onOpenDayLogistics();
                                        }}
                                        className="px-2.5 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-900 border border-indigo-300 rounded-lg text-xs font-bold transition-colors cursor-pointer flex items-center gap-1"
                                      >
                                        <Plane className="w-3.5 h-3.5" />
                                        <span>Edit Departure Transport</span>
                                      </button>
                                    )}
                                  </>
                                )}

                                  {isPlace && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        onEditPlace(stop.place!);
                                      }}
                                      className="px-2 py-1 bg-white hover:bg-neutral-100 text-neutral-800 border border-neutral-300 rounded-lg text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1"
                                    >
                                      <Pencil className="w-3 h-3 text-neutral-500" />
                                      <span>Adjust Duration / Timing</span>
                                    </button>
                                  )}
                                  {conf.suggestedAction?.actionType === 'unlock_auto_checkin' &&
                                    onUpdateCheckInSettings && (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          onUpdateCheckInSettings(
                                            conf.suggestedAction!.targetDay || schedule.dayNumber,
                                            {
                                              plannedCheckInTime: undefined,
                                              checkInIsUserLocked: false,
                                            }
                                          );
                                        }}
                                        className="px-2.5 py-1 bg-sky-700 hover:bg-sky-800 text-white rounded-lg text-xs font-bold transition-colors cursor-pointer flex items-center gap-1 shadow-2xs"
                                      >
                                        <CheckCircle2 className="w-3.5 h-3.5" />
                                        <span>{conf.suggestedAction.label}</span>
                                      </button>
                                    )}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Right Action Buttons */}
                  <div className="flex items-center gap-1.5 shrink-0">
                    {/* Hotel Edit Button on Departure/Return stops */}
                    {(stop.kind === 'hotel_start' || stop.kind === 'hotel_end') && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onEditHotel();
                        }}
                        className="px-2.5 py-1 bg-white hover:bg-neutral-100 border border-neutral-200 text-neutral-700 hover:text-slate-900 rounded-lg text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1"
                        title="Change hotel address or base accommodation"
                      >
                        <Pencil className="w-3 h-3 text-blue-600" />
                        <span>Change Hotel</span>
                      </button>
                    )}

                    {/* Hotel Break Edit / Delete Actions */}
                    {(stop.kind === 'hotel_break' || stop.blockedPeriod?.type === 'hotel_break') && (
                      <div className="flex items-center gap-1">
                        {onEditHotelBreak && stop.blockedPeriod && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onEditHotelBreak(stop.blockedPeriod!);
                            }}
                            title="Edit hotel break duration or start time"
                            className="px-2.5 py-1 text-amber-900 hover:text-amber-950 bg-amber-100 hover:bg-amber-200 border border-amber-300 rounded-lg transition-colors cursor-pointer flex items-center gap-1 text-xs font-bold"
                          >
                            <Pencil className="w-3 h-3 text-amber-700" />
                            <span>Edit Break</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onMouseDown={(e) => e.stopPropagation()}
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            onRemoveBlockedPeriod(stop.id);
                          }}
                          title="Delete hotel break"
                          className="px-2 py-1 text-neutral-500 hover:text-rose-700 hover:bg-rose-50 border border-neutral-200 hover:border-rose-300 rounded-lg transition-colors cursor-pointer flex items-center gap-1 text-xs font-semibold"
                        >
                          <Trash2 className="w-3.5 h-3.5 text-neutral-400 hover:text-rose-600" />
                          <span className="hidden sm:inline">Delete</span>
                        </button>
                      </div>
                    )}

                    {/* Arrival / Luggage / Departure Logistics Edit Action */}
                    {(stop.kind === 'arrival' ||
                      stop.kind === 'arrival_processing' ||
                      stop.kind === 'luggage_drop' ||
                      stop.kind === 'luggage_retrieval' ||
                      stop.kind === 'departure_transit') &&
                      onOpenDayLogistics && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenDayLogistics();
                          }}
                          className="px-2.5 py-1 bg-white hover:bg-neutral-100 border border-neutral-200 text-neutral-700 rounded-lg text-xs font-semibold cursor-pointer flex items-center gap-1"
                        >
                          <Pencil className="w-3 h-3 text-sky-600" />
                          <span>Edit Logistics</span>
                        </button>
                      )}

                    {/* Hotel Check-In & Freshen-Up Actions (protected logistics constraints) */}
                    {(stop.kind === 'hotel_check_in' ||
                      stop.kind === 'freshen_up' ||
                      stop.blockedPeriod?.type === 'check_in') && (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onEditHotel();
                          }}
                          title="Change check-in time, freshen-up duration, or hotel"
                          className="px-2.5 py-1 text-sky-900 hover:text-sky-950 bg-sky-100 hover:bg-sky-200 border border-sky-300 rounded-lg transition-colors cursor-pointer flex items-center gap-1 text-xs font-bold"
                        >
                          <Pencil className="w-3 h-3 text-sky-700" />
                          <span>
                            {stop.kind === 'freshen_up' ? 'Adjust Duration' : 'Change Check-In'}
                          </span>
                        </button>
                      </div>
                    )}

                    {/* Locked Booking / Timed Entry Delete Button (Flight/Train transport routes to Logistics editor) */}
                    {stop.kind === 'blocked_period' &&
                      stop.blockedPeriod?.type !== 'hotel_break' &&
                      stop.blockedPeriod?.type !== 'check_in' &&
                      (stop.blockedPeriod?.type === 'flight' ||
                      stop.blockedPeriod?.type === 'train' ? (
                        onOpenDayLogistics && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenDayLogistics();
                            }}
                            title="Edit arrival or departure transport logistics"
                            className="px-2.5 py-1 bg-white hover:bg-neutral-100 border border-neutral-200 text-neutral-700 rounded-lg text-xs font-semibold cursor-pointer flex items-center gap-1"
                          >
                            <Pencil className="w-3 h-3 text-indigo-600" />
                            <span>Edit Logistics</span>
                          </button>
                        )
                      ) : (
                        <button
                          type="button"
                          onMouseDown={(e) => e.stopPropagation()}
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            onRemoveBlockedPeriod(stop.id);
                          }}
                          title="Delete locked booking or timed entry"
                          className="px-2.5 py-1 text-rose-700 hover:text-rose-800 bg-rose-50 hover:bg-rose-100 border border-rose-300 rounded-lg transition-colors cursor-pointer flex items-center gap-1 text-xs font-bold"
                        >
                          <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                          <span>Delete</span>
                        </button>
                      ))}

                    {/* Place Card Actions: Edit, Move Day, Delete */}
                    {isPlace && (
                      <>
                        {/* Edit Destination Button */}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onEditPlace(stop.place!);
                          }}
                          className="px-2 py-1 bg-neutral-50 hover:bg-blue-50 text-neutral-700 hover:text-blue-700 border border-neutral-200 hover:border-blue-300 rounded-md transition-colors cursor-pointer flex items-center gap-1 text-xs font-semibold"
                          title="Edit destination details, timing of operations, or address"
                        >
                          <Pencil className="w-3 h-3 text-blue-600" />
                          <span>Edit</span>
                        </button>

                        {/* Quick Set Start Time Button */}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onEditPlace(stop.place!);
                          }}
                          className={`px-2 py-1 rounded-md transition-colors cursor-pointer flex items-center gap-1 text-xs font-semibold ${
                            stop.place?.desiredStartTime
                              ? 'bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200'
                              : 'bg-neutral-50 hover:bg-indigo-50 text-neutral-700 hover:text-indigo-700 border border-neutral-200'
                          }`}
                          title="Set or change what time you want to start this destination"
                        >
                          <Clock className="w-3 h-3 text-indigo-600" />
                          <span>
                            {stop.place?.desiredStartTime
                              ? formatTime12(stop.place.desiredStartTime)
                              : 'Start Time'}
                          </span>
                        </button>

                        {/* Move Day dropdown */}
                        <select
                          value={stop.place!.assignedDay ?? ''}
                          onChange={(e) => {
                            const val = e.target.value;
                            onMovePlaceToDay(
                              stop.place!.id,
                              val === 'wishlist' ? null : parseInt(val, 10)
                            );
                          }}
                          onClick={(e) => e.stopPropagation()}
                          className="text-xs py-1 px-2 border border-neutral-200 rounded-md bg-white text-neutral-700 hover:border-neutral-300 cursor-pointer"
                          title="Move to another day"
                        >
                          {Array.from({ length: numDays }, (_, i) => i + 1).map((d) => (
                            <option key={d} value={d}>
                              Day {d}
                            </option>
                          ))}
                          <option value="wishlist">Wishlist</option>
                        </select>

                        {/* Prominent Delete Destination Button */}
                        <button
                          type="button"
                          aria-label={`Delete ${stop.place!.name}`}
                          onMouseDown={(e) => e.stopPropagation()}
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            onRemovePlace(stop.place!.id);
                          }}
                          title="Delete Destination"
                          className="p-1.5 text-neutral-400 hover:text-rose-600 hover:bg-rose-50 rounded-md transition-colors cursor-pointer flex items-center gap-1 text-xs font-semibold"
                        >
                          <Trash2 className="w-3.5 h-3.5 text-rose-500" />
                          <span className="hidden sm:inline text-rose-600 text-[11px]">Delete</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </React.Fragment>
          );
        })}
      </div>
    </div>
  );
};
