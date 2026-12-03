import React, { useState } from 'react';
import {
  ArrivalMode,
  DayLogistics,
  DepartureMode,
  GeocodeSuggestion,
  HotelStay,
  LuggageHandlingOption,
  PostCheckoutLuggageOption,
  TransportMode,
  TripConfig,
} from '../types/itinerary';
import { formatDuration, formatTime12, getISODateForDay, isValidCoordinate } from '../utils/geo';
import { computeSmartCheckoutPlan, resolveDayLogisticsRole } from '../utils/optimizer';
import {
  Plane,
  Train,
  Car,
  Bus,
  Navigation,
  MapPin,
  Search,
  Sparkles,
  X,
  Briefcase,
  Building,
  CheckCircle2,
  AlertCircle,
  Clock,
  ArrowRight,
  Lock,
} from 'lucide-react';

interface DayLogisticsModalProps {
  dayNumber: number;
  tripConfig: TripConfig;
  onSave: (
    dayNumber: number,
    logistics: DayLogistics,
    hotelStayForDay?: HotelStay | null,
    removeStayId?: string | null,
    updatedCheckOutTime?: string
  ) => void;
  onClose: () => void;
}

export const DayLogisticsModal: React.FC<DayLogisticsModalProps> = ({
  dayNumber,
  tripConfig,
  onSave,
  onClose,
}) => {
  const existing: DayLogistics = tripConfig.dayLogistics?.[dayNumber] || { day: dayNumber };
  const defaultDate = getISODateForDay(tripConfig.startDate, dayNumber);
  const dayRole = resolveDayLogisticsRole(dayNumber, tripConfig);

  // Day-role aware section expansion (preserves entered details without auto-prompting arrival on Final Day / Middle Days)
  const [showArrivalSection, setShowArrivalSection] = useState<boolean>(
    dayRole.showArrivalByDefault
  );
  const [showDepartureSection, setShowDepartureSection] = useState<boolean>(
    dayRole.showDepartureByDefault
  );

  // Arrival state
  const [arrivalMode, setArrivalMode] = useState<ArrivalMode>(
    existing.arrivalMode || (dayRole.isFirstDay ? 'flight' : 'already_here')
  );
  const [arrivalDate, setArrivalDate] = useState<string>(existing.arrivalDate || defaultDate);
  const [arrivalTime, setArrivalTime] = useState<string>(existing.arrivalTime || '11:00');
  const [arrivalLocName, setArrivalLocName] = useState<string>(
    existing.arrivalLocation?.name || ''
  );
  const [arrivalLocAddress, setArrivalLocAddress] = useState<string>(
    existing.arrivalLocation?.address || ''
  );
  const [arrivalLocLat, setArrivalLocLat] = useState<number>(existing.arrivalLocation?.lat || 0);
  const [arrivalLocLng, setArrivalLocLng] = useState<number>(existing.arrivalLocation?.lng || 0);
  const [arrivalLocPlaceId, setArrivalLocPlaceId] = useState<string | undefined>(
    existing.arrivalLocation?.placeId
  );
  const [arrivalProcessingDurationMin, setArrivalProcessingDurationMin] = useState<number>(
    existing.arrivalProcessingDurationMin ?? (dayNumber === 1 ? 60 : 15)
  );
  const [travelToHotelBeforeActivities, setTravelToHotelBeforeActivities] = useState<boolean>(
    existing.travelToHotelBeforeActivities ??
      tripConfig.day1ExplorePreference !== 'explore_before_checkin'
  );

  // Arrival location lookup
  const [isSearchingArrival, setIsSearchingArrival] = useState(false);
  const [arrivalSuggestions, setArrivalSuggestions] = useState<GeocodeSuggestion[]>([]);
  const [arrivalError, setArrivalError] = useState<string | null>(null);

  // Luggage handling
  const [hasLuggage, setHasLuggage] = useState<boolean>(existing.hasLuggage ?? true);
  const [luggageHandling, setLuggageHandling] = useState<LuggageHandlingOption | undefined>(
    existing.luggageHandling
  );
  const [luggagePermittedAtDestination, setLuggagePermittedAtDestination] = useState<boolean>(
    existing.luggagePermittedAtDestination ?? false
  );
  const [storageName, setStorageName] = useState<string>(
    existing.luggageStorageLocation?.name || ''
  );
  const [storageAddress, setStorageAddress] = useState<string>(
    existing.luggageStorageLocation?.address || ''
  );
  const [storageLat, setStorageLat] = useState<number>(
    existing.luggageStorageLocation?.lat || 0
  );
  const [storageLng, setStorageLng] = useState<number>(
    existing.luggageStorageLocation?.lng || 0
  );
  const [storageDropMin, setStorageDropMin] = useState<number>(
    existing.luggageDropOffDurationMin ?? 15
  );
  const [storagePickupMin, setStoragePickupMin] = useState<number>(
    existing.luggageRetrievalDurationMin ?? 15
  );
  const [isSearchingStorage, setIsSearchingStorage] = useState(false);
  const [storageSuggestions, setStorageSuggestions] = useState<GeocodeSuggestion[]>([]);
  const [storageError, setStorageError] = useState<string | null>(null);

  // Departure / Final-Day Departure & Checkout Logistics
  const isFinalDay = dayRole.isFinalDay;
  const activeCheckOutStay = tripConfig.hotelStays?.find((s) => s.checkOutDay === dayNumber);
  const isCheckoutDay =
    Boolean(activeCheckOutStay) ||
    (isFinalDay &&
      tripConfig.hasCheckInOnDay1 !== false &&
      (tripConfig.numDays > 1 || Boolean(tripConfig.checkOutTime)));
  const [includeSameDayCheckOut, setIncludeSameDayCheckOut] = useState<boolean>(isCheckoutDay);

  const initialDepartureMode: DepartureMode =
    existing.departureMode || (isFinalDay ? 'flight' : 'none');
  const [departureMode, setDepartureMode] = useState<DepartureMode>(initialDepartureMode);
  const [departureDate, setDepartureDate] = useState<string>(existing.departureDate || defaultDate);
  const [departureTime, setDepartureTime] = useState<string>(existing.departureTime || '19:00');
  const [departureConfirmed, setDepartureConfirmed] = useState<boolean>(
    existing.departureConfirmed ?? true
  );
  const [departureLocName, setDepartureLocName] = useState<string>(
    existing.departureLocation?.name || ''
  );
  const [departureLocAddress, setDepartureLocAddress] = useState<string>(
    existing.departureLocation?.address || ''
  );
  const [departureLocLat, setDepartureLocLat] = useState<number>(existing.departureLocation?.lat || 0);
  const [departureLocLng, setDepartureLocLng] = useState<number>(existing.departureLocation?.lng || 0);
  const [departureLocPlaceId, setDepartureLocPlaceId] = useState<string | undefined>(
    existing.departureLocation?.placeId
  );
  const [departureBufferMin, setDepartureBufferMin] = useState<number>(
    existing.departureBufferMin ?? 120
  );
  const [departureProceduralBufferMin, setDepartureProceduralBufferMin] = useState<number>(
    existing.departureProceduralBufferMin ?? 0
  );
  const [departureSafetyBufferMin, setDepartureSafetyBufferMin] = useState<number>(
    existing.departureSafetyBufferMin ?? 0
  );
  const [departureTransportMode, setDepartureTransportMode] = useState<TransportMode>(
    existing.departureTransportMode || tripConfig.preferences.defaultTransportMode || 'taxi'
  );
  const [isSearchingDeparture, setIsSearchingDeparture] = useState(false);
  const [departureSuggestions, setDepartureSuggestions] = useState<GeocodeSuggestion[]>([]);
  const [departureError, setDepartureError] = useState<string | null>(null);

  // Smart Hotel Checkout Deadline vs Planned Checkout Time + Luggage Storage state
  const [checkOutTime, setCheckOutTime] = useState<string>(
    existing.checkoutDeadline ||
      activeCheckOutStay?.checkOutTime ||
      tripConfig.checkOutDeadline ||
      tripConfig.checkOutTime ||
      '11:00'
  );
  const [plannedCheckoutStart, setPlannedCheckoutStart] = useState<string>(
    existing.plannedCheckoutStart || ''
  );
  const [checkoutDurationMin, setCheckoutDurationMin] = useState<number>(
    existing.checkoutDurationMin ?? tripConfig.checkOutDurationMin ?? 15
  );
  const [checkoutIsUserLocked, setCheckoutIsUserLocked] = useState<boolean>(
    existing.checkoutIsUserLocked ?? false
  );
  const [checkoutIsConfirmed, setCheckoutIsConfirmed] = useState<boolean>(
    existing.checkoutIsConfirmed ?? false
  );
  const [postCheckoutLuggage, setPostCheckoutLuggage] = useState<
    PostCheckoutLuggageOption | undefined
  >(existing.postCheckoutLuggageHandling);
  const [hotelPostStorageConfirmed, setHotelPostStorageConfirmed] = useState<boolean>(
    existing.hotelPostCheckoutStorageConfirmed ?? false
  );
  const [postStorageDeadline, setPostStorageDeadline] = useState<string>(
    existing.postCheckoutStorageDeadline || ''
  );
  const [postDropDurMin, setPostDropDurMin] = useState<number>(
    existing.postCheckoutDropOffDurationMin ?? 10
  );
  const [postPickupDurMin, setPostPickupDurMin] = useState<number>(
    existing.postCheckoutPickupDurationMin ?? 10
  );
  const [postExtName, setPostExtName] = useState<string>(
    existing.postCheckoutStorageLocation?.name || ''
  );
  const [postExtAddress, setPostExtAddress] = useState<string>(
    existing.postCheckoutStorageLocation?.address || ''
  );
  const [postExtLat, setPostExtLat] = useState<number>(
    existing.postCheckoutStorageLocation?.lat || 0
  );
  const [postExtLng, setPostExtLng] = useState<number>(
    existing.postCheckoutStorageLocation?.lng || 0
  );
  const [postExtPlaceId, setPostExtPlaceId] = useState<string | undefined>(
    existing.postCheckoutStorageLocation?.placeId
  );
  const [isSearchingPostExt, setIsSearchingPostExt] = useState(false);
  const [postExtSuggestions, setPostExtSuggestions] = useState<GeocodeSuggestion[]>([]);
  const [postExtError, setPostExtError] = useState<string | null>(null);

  // Multi-hotel stay change for this day
  const existingDayStay = tripConfig.hotelStays?.find((s) => s.checkInDay === dayNumber);
  const [enableHotelChange, setEnableHotelChange] = useState<boolean>(
    Boolean(dayNumber > 1 && existingDayStay)
  );
  const [newHotelName, setNewHotelName] = useState<string>(existingDayStay?.hotel.name || '');
  const [newHotelAddress, setNewHotelAddress] = useState<string>(
    existingDayStay?.hotel.address || ''
  );
  const [newHotelLat, setNewHotelLat] = useState<number>(existingDayStay?.hotel.lat || 0);
  const [newHotelLng, setNewHotelLng] = useState<number>(existingDayStay?.hotel.lng || 0);
  const [newHotelCheckIn, setNewHotelCheckIn] = useState<string>(
    existingDayStay?.earliestCheckInTime || '15:00'
  );
  const [newHotelCheckOutDay, setNewHotelCheckOutDay] = useState<number>(
    existingDayStay?.checkOutDay || tripConfig.numDays
  );
  const [newHotelFreshenMin, setNewHotelFreshenMin] = useState<number>(
    existingDayStay?.freshenUpDurationMin || 90
  );
  const [isSearchingHotel, setIsSearchingHotel] = useState(false);
  const [hotelSuggestions, setHotelSuggestions] = useState<GeocodeSuggestion[]>([]);
  const [hotelError, setHotelError] = useState<string | null>(null);

  const runLookup = async (
    query: string,
    setLoading: (v: boolean) => void,
    setSuggestions: (s: GeocodeSuggestion[]) => void,
    setErr: (e: string | null) => void
  ) => {
    if (!query.trim()) return;
    setLoading(true);
    setErr(null);
    setSuggestions([]);
    try {
      const res = await fetch('/api/agent/geocode-suggestions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: query.trim(), destination: tripConfig.destination }),
      });
      const data = await res.json();
      if (data.found && Array.isArray(data.suggestions) && data.suggestions.length > 0) {
        setSuggestions(data.suggestions);
      } else {
        setErr('Location not found — please select a valid address');
      }
    } catch {
      setErr('Location not found — please select a valid address');
    } finally {
      setLoading(false);
    }
  };

  const liveCheckoutPlan = computeSmartCheckoutPlan(dayNumber, {
    ...tripConfig,
    checkOutTime: includeSameDayCheckOut ? checkOutTime : tripConfig.checkOutTime,
    checkOutDeadline: includeSameDayCheckOut ? checkOutTime : tripConfig.checkOutDeadline,
    checkOutDurationMin: checkoutDurationMin,
    dayLogistics: {
      ...(tripConfig.dayLogistics || {}),
      [dayNumber]: {
        ...existing,
        day: dayNumber,
        departureMode: showDepartureSection ? departureMode : 'none',
        departureDate,
        departureTime,
        departureLocation: departureLocName.trim()
          ? {
              name: departureLocName.trim(),
              address: departureLocAddress.trim() || tripConfig.destination,
              lat: departureLocLat,
              lng: departureLocLng,
              placeId: departureLocPlaceId,
            }
          : existing.departureLocation,
        departureBufferMin,
        departureProceduralBufferMin,
        departureSafetyBufferMin,
        departureTransportMode,
        checkoutDeadline: includeSameDayCheckOut ? checkOutTime : existing.checkoutDeadline,
        plannedCheckoutStart: plannedCheckoutStart.trim() || undefined,
        checkoutDurationMin,
        checkoutIsUserLocked,
        checkoutIsConfirmed,
        postCheckoutLuggageHandling: postCheckoutLuggage,
      },
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    const effectiveArrivalMode: ArrivalMode = showArrivalSection ? arrivalMode : 'already_here';

    const effectiveDepartureMode: DepartureMode = showDepartureSection ? departureMode : 'none';

    const hasActiveDeparture =
      effectiveDepartureMode !== 'none' && effectiveDepartureMode !== 'already_here';

    const derivedStorageState =
      postCheckoutLuggage === 'hotel_storage'
        ? 'stored_at_hotel'
        : postCheckoutLuggage === 'external_storage'
        ? 'stored_at_external_facility'
        : 'not_stored';

    // Preserve already-entered arrival and departure details even when modes/toggles change!
    const preservedArrivalLocation = arrivalLocName.trim()
      ? {
          name: arrivalLocName.trim(),
          address:
            arrivalLocAddress.trim() || `${arrivalLocName.trim()}, ${tripConfig.destination}`,
          lat: arrivalLocLat,
          lng: arrivalLocLng,
          placeId: arrivalLocPlaceId,
        }
      : existing.arrivalLocation;

    const preservedDepartureLocation = departureLocName.trim()
      ? {
          name: departureLocName.trim(),
          address: departureLocAddress.trim() || tripConfig.destination,
          lat: departureLocLat,
          lng: departureLocLng,
          placeId: departureLocPlaceId,
        }
      : existing.departureLocation;

    const updatedLogistics: DayLogistics = {
      ...existing,
      day: dayNumber,
      arrivalMode: effectiveArrivalMode,
      arrivalDate: arrivalDate || existing.arrivalDate,
      arrivalTime: arrivalTime || existing.arrivalTime,
      arrivalLocation: preservedArrivalLocation,
      arrivalProcessingDurationMin:
        arrivalProcessingDurationMin ?? existing.arrivalProcessingDurationMin,
      travelToHotelBeforeActivities:
        effectiveArrivalMode !== 'already_here'
          ? travelToHotelBeforeActivities
          : existing.travelToHotelBeforeActivities,
      hasLuggage,
      luggageHandling: hasLuggage ? luggageHandling : 'no_luggage',
      luggagePermittedAtDestination,
      luggageStorageLocation:
        luggageHandling === 'storage_service' && storageName.trim()
          ? {
              name: storageName.trim(),
              address: storageAddress.trim() || tripConfig.destination,
              lat: storageLat,
              lng: storageLng,
            }
          : existing.luggageStorageLocation,
      luggageDropOffDurationMin: storageDropMin,
      luggageRetrievalDurationMin: storagePickupMin,
      departureMode: effectiveDepartureMode,
      departureDate: departureDate || existing.departureDate,
      departureTime: departureTime || existing.departureTime,
      departureConfirmed: hasActiveDeparture ? departureConfirmed : false,
      departureLocation: preservedDepartureLocation,
      departureBufferMin: departureBufferMin ?? existing.departureBufferMin,
      departureProceduralBufferMin:
        departureProceduralBufferMin ?? existing.departureProceduralBufferMin,
      departureSafetyBufferMin: departureSafetyBufferMin ?? existing.departureSafetyBufferMin,
      departureTransportMode: departureTransportMode || existing.departureTransportMode,
      checkoutDeadline: includeSameDayCheckOut ? checkOutTime : existing.checkoutDeadline,
      plannedCheckoutStart: plannedCheckoutStart.trim() || undefined,
      checkoutDurationMin,
      checkoutIsUserLocked: Boolean(checkoutIsUserLocked && plannedCheckoutStart.trim()),
      checkoutIsConfirmed,
      postCheckoutLuggageHandling: postCheckoutLuggage,
      hotelPostCheckoutStorageConfirmed: hotelPostStorageConfirmed,
      postCheckoutStorageDeadline: postStorageDeadline.trim() || undefined,
      postCheckoutDropOffDurationMin: postDropDurMin,
      postCheckoutPickupDurationMin: postPickupDurMin,
      postCheckoutStorageLocation:
        postCheckoutLuggage === 'external_storage' && postExtName.trim()
          ? {
              name: postExtName.trim(),
              address: postExtAddress.trim() || tripConfig.destination,
              lat: postExtLat,
              lng: postExtLng,
              placeId: postExtPlaceId,
            }
          : existing.postCheckoutStorageLocation,
      luggageStorageState: derivedStorageState,
    };

    let hotelStayForDay: HotelStay | null = null;
    if (dayNumber > 1 && enableHotelChange && newHotelName.trim()) {
      hotelStayForDay = {
        id: existingDayStay?.id || `stay-day-${dayNumber}`,
        hotel: {
          name: newHotelName.trim(),
          address: newHotelAddress.trim() || tripConfig.destination,
          lat: newHotelLat,
          lng: newHotelLng,
          useHotel: true,
        },
        checkInDay: dayNumber,
        checkInDate: defaultDate,
        checkOutDay: newHotelCheckOutDay,
        earliestCheckInTime: newHotelCheckIn,
        plannedCheckInTime: undefined,
        checkInDurationMin: existingDayStay?.checkInDurationMin ?? 15,
        checkInIsUserLocked: existingDayStay?.checkInIsUserLocked ?? false,
        freshenUpDurationMin: newHotelFreshenMin,
        checkOutTime,
      };
    }

    onSave(
      dayNumber,
      updatedLogistics,
      hotelStayForDay,
      !enableHotelChange && existingDayStay ? existingDayStay.id : null,
      includeSameDayCheckOut ? checkOutTime : undefined
    );
  };

  const modalHeaderTitle = dayRole.isSingleDayTrip
    ? `Day ${dayNumber} — Arrival & Departure Logistics`
    : dayRole.isFinalDay
    ? `Day ${dayNumber} — Checkout, Luggage & Departure`
    : dayRole.isFirstDay
    ? `Day 1 — Arrival, Check-In & Luggage`
    : `Day ${dayNumber} — Continuing Stay & Optional Travel`;

  const modalHeaderSubtitle = dayRole.isSingleDayTrip
    ? `Configure same-day arrival, luggage handling & departure constraints for your 1-day trip`
    : dayRole.isFinalDay
    ? `Configure hotel checkout time, post-checkout luggage storage & how/when you are departing ${tripConfig.destination}`
    : dayRole.isFirstDay
    ? `Configure arrival flight/train/car, baggage & immigration reserve, luggage drop-off & check-in constraints`
    : `Day ${dayNumber} assumes you are continuing your stay at ${tripConfig.hotel.name}. Add intercity transfers or hotel changes only if traveling.`;

  const arrivalBlockContent = (
    <>
      {/* SECTION 1: Arrival & Flight Details */}
      <div className="p-4 bg-sky-50/50 border border-sky-200 rounded-2xl space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h4 className="font-bold text-sm text-sky-950 flex items-center gap-1.5">
            <Plane className="w-4 h-4 text-sky-700" />
            <span>
              {dayRole.isFirstDay
                ? 'Day 1 Arrival Logistics'
                : `Day ${dayNumber} Intercity Arrival / Transfer Details`}
            </span>
          </h4>
          {!dayRole.isFirstDay && (
            <button
              type="button"
              onClick={() => {
                setArrivalMode('already_here');
                setShowArrivalSection(false);
              }}
              className="text-[11px] font-semibold text-sky-800 hover:text-rose-700 underline cursor-pointer"
            >
              Not arriving today (hide)
            </button>
          )}
        </div>

        {dayRole.isFirstDay && (
          <div className="p-2.5 bg-white/90 border border-sky-200 rounded-xl text-[11px] text-sky-950 flex items-center justify-between gap-2">
            <span>
              Earliest Check-In: <strong>{tripConfig.hotel.name}</strong> from{' '}
              <strong>
                {formatTime12(tripConfig.earliestCheckInTime || tripConfig.checkInTime || '15:00')}
              </strong>{' '}
              (+{formatDuration(tripConfig.freshenUpDurationMin ?? 120)} total reserve)
            </span>
          </div>
        )}

            <div>
              <label className="font-semibold text-neutral-800 block mb-1.5">
                Are you arriving by flight, train, car, or already at the destination?
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {[
                  { id: 'flight', label: 'Flight', icon: Plane },
                  { id: 'train', label: 'Train', icon: Train },
                  { id: 'car', label: 'Car / Drive', icon: Car },
                  { id: 'already_here', label: 'Already at Destination', icon: MapPin },
                ].map((opt) => {
                  const Icon = opt.icon;
                  const active = arrivalMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setArrivalMode(opt.id as ArrivalMode);
                        if (opt.id === 'flight') setArrivalProcessingDurationMin(60);
                        else if (opt.id === 'train') setArrivalProcessingDurationMin(15);
                        else setArrivalProcessingDurationMin(0);
                      }}
                      className={`p-2 rounded-xl border font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                        active
                          ? 'bg-sky-700 text-white border-sky-700 shadow-xs'
                          : 'bg-white text-neutral-700 border-sky-200 hover:bg-sky-50'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {arrivalMode !== 'already_here' && (
              <div className="space-y-3 pt-2 border-t border-sky-200/70">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="font-semibold text-neutral-800 block mb-1">
                      Arrival Date
                    </label>
                    <input
                      type="date"
                      value={arrivalDate}
                      onChange={(e) => setArrivalDate(e.target.value)}
                      className="w-full px-3 py-1.5 border border-sky-300 rounded-xl font-mono font-bold bg-white"
                    />
                  </div>
                  <div>
                    <label className="font-semibold text-neutral-800 block mb-1">
                      Arrival Time ({formatTime12(arrivalTime)})
                    </label>
                    <input
                      type="time"
                      value={arrivalTime}
                      onChange={(e) => setArrivalTime(e.target.value)}
                      className="w-full px-3 py-1.5 border border-sky-300 rounded-xl font-mono font-bold bg-white"
                    />
                  </div>
                  <div>
                    <label className="font-semibold text-neutral-800 block mb-1">
                      Baggage, Immigration & Exit Reserve
                    </label>
                    <select
                      value={arrivalProcessingDurationMin}
                      onChange={(e) => setArrivalProcessingDurationMin(parseInt(e.target.value, 10))}
                      className="w-full px-3 py-1.5 border border-sky-300 rounded-xl font-semibold bg-white cursor-pointer"
                    >
                      <option value={0}>0 mins (No buffer)</option>
                      <option value={15}>15 mins</option>
                      <option value={30}>30 mins</option>
                      <option value={45}>45 mins</option>
                      <option value={60}>1 hour (60 mins)</option>
                      <option value={75}>1h 15m</option>
                      <option value={90}>1.5 hours (90 mins)</option>
                      <option value={120}>2 hours (120 mins)</option>
                    </select>
                  </div>
                </div>

                {/* Airport / Station Lookup */}
                <div className="space-y-1.5">
                  <label className="font-semibold text-neutral-800 block">
                    Which airport or arrival location?
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={arrivalLocName}
                      onChange={(e) => {
                        setArrivalLocName(e.target.value);
                        setArrivalError(null);
                      }}
                      placeholder="e.g. Kahului Airport (OGG), Barcelona-El Prat Airport, Tokyo Station"
                      className="flex-1 px-3 py-2 border border-sky-300 rounded-xl bg-white"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        runLookup(
                          arrivalLocName,
                          setIsSearchingArrival,
                          setArrivalSuggestions,
                          setArrivalError
                        )
                      }
                      disabled={isSearchingArrival || !arrivalLocName.trim()}
                      className="px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold flex items-center gap-1.5 shrink-0 disabled:opacity-50 cursor-pointer"
                    >
                      {isSearchingArrival ? (
                        <Sparkles className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Search className="w-3.5 h-3.5" />
                      )}
                      <span>Lookup Address</span>
                    </button>
                  </div>

                  {isValidCoordinate(arrivalLocLat, arrivalLocLng) && (
                    <div className="p-2 bg-emerald-50 border border-emerald-200 rounded-lg text-[11px] text-emerald-900 flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span>
                        Verified Arrival GPS: {arrivalLocLat.toFixed(4)}, {arrivalLocLng.toFixed(4)} ({arrivalLocAddress})
                      </span>
                    </div>
                  )}

                  {arrivalError && (
                    <div className="p-2 bg-rose-50 border border-rose-200 rounded-lg text-[11px] text-rose-900 flex items-center gap-1.5">
                      <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                      <span>{arrivalError}</span>
                    </div>
                  )}

                  {arrivalSuggestions.length > 0 && (
                    <div className="space-y-1 p-2 bg-white border border-neutral-200 rounded-xl max-h-36 overflow-y-auto">
                      {arrivalSuggestions.map((s) => (
                        <div
                          key={s.placeId}
                          onClick={() => {
                            setArrivalLocName(s.name);
                            setArrivalLocAddress(s.formattedAddress);
                            setArrivalLocLat(s.lat);
                            setArrivalLocLng(s.lng);
                            setArrivalLocPlaceId(s.placeId);
                            setArrivalSuggestions([]);
                          }}
                          className="p-2 rounded-lg hover:bg-blue-50 cursor-pointer border border-neutral-100 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <span className="font-bold text-neutral-900 block truncate">{s.name}</span>
                            <span className="text-[10px] text-neutral-500 block truncate">{s.formattedAddress}</span>
                          </div>
                          <span className="px-2 py-0.5 bg-blue-600 text-white rounded text-[10px] font-bold shrink-0">
                            Select
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Travel to hotel first question */}
                <label className="flex items-center gap-2 bg-white p-2.5 rounded-xl border border-sky-200 cursor-pointer font-semibold text-neutral-800">
                  <input
                    type="checkbox"
                    checked={travelToHotelBeforeActivities}
                    onChange={(e) => setTravelToHotelBeforeActivities(e.target.checked)}
                    className="rounded text-sky-600"
                  />
                  <span>Will you need to travel to the hotel before beginning activities?</span>
                </label>
              </div>
            )}
          </div>

          {/* SECTION 2: Luggage Handling Options */}
          <div className="p-4 bg-purple-50/40 border border-purple-200 rounded-2xl space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="font-bold text-sm text-purple-950 flex items-center gap-1.5">
                <Briefcase className="w-4 h-4 text-purple-700" />
                <span>What would you like to do with your luggage?</span>
              </h4>

              <label className="flex items-center gap-1.5 font-semibold text-neutral-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={hasLuggage}
                  onChange={(e) => setHasLuggage(e.target.checked)}
                  className="rounded text-purple-600"
                />
                <span>Traveling with luggage</span>
              </label>
            </div>

            {hasLuggage && (
              <div className="space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {[
                    {
                      id: 'hotel_drop' as LuggageHandlingOption,
                      title: 'Drop luggage at hotel before check-in',
                      desc: 'Requires hotel confirmation; adds travel & drop-off stop',
                    },
                    {
                      id: 'storage_service' as LuggageHandlingOption,
                      title: 'Use a luggage storage service',
                      desc: 'Reserves time & travel for drop-off and retrieval',
                    },
                    {
                      id: 'carry_along' as LuggageHandlingOption,
                      title: 'Bring luggage along to activities',
                      desc: 'Only if permitted at your planned destinations',
                    },
                    {
                      id: 'no_luggage' as LuggageHandlingOption,
                      title: 'No luggage / already stored',
                      desc: 'Proceed directly without luggage stops',
                    },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setLuggageHandling(opt.id)}
                      className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                        luggageHandling === opt.id
                          ? 'bg-purple-700 text-white border-purple-700 shadow-xs'
                          : 'bg-white text-neutral-800 border-purple-200 hover:bg-purple-50'
                      }`}
                    >
                      <span className="font-bold block text-xs">{opt.title}</span>
                      <span
                        className={`text-[10px] block mt-0.5 ${
                          luggageHandling === opt.id ? 'text-purple-100' : 'text-neutral-500'
                        }`}
                      >
                        {opt.desc}
                      </span>
                    </button>
                  ))}
                </div>

                {luggageHandling === 'carry_along' && (
                  <label className="flex items-center gap-2 bg-white p-2.5 rounded-xl border border-purple-200 cursor-pointer text-[11px] font-semibold">
                    <input
                      type="checkbox"
                      checked={luggagePermittedAtDestination}
                      onChange={(e) => setLuggagePermittedAtDestination(e.target.checked)}
                      className="rounded text-purple-600"
                    />
                    <span>I confirm large bags/luggage are permitted at the pre-check-in venue</span>
                  </label>
                )}

                {luggageHandling === 'storage_service' && (
                  <div className="p-3 bg-white rounded-xl border border-purple-200 space-y-2.5">
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={storageName}
                        onChange={(e) => setStorageName(e.target.value)}
                        placeholder="Luggage storage location (e.g. Bounce Storage, Station Lockers)"
                        className="flex-1 px-3 py-1.5 border border-neutral-300 rounded-lg"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          runLookup(
                            storageName,
                            setIsSearchingStorage,
                            setStorageSuggestions,
                            setStorageError
                          )
                        }
                        className="px-3 py-1.5 bg-purple-700 text-white rounded-lg font-bold cursor-pointer"
                      >
                        {isSearchingStorage ? '...' : 'Lookup'}
                      </button>
                    </div>

                    {storageError && (
                      <p className="text-[11px] text-rose-600 font-semibold">{storageError}</p>
                    )}

                    {storageSuggestions.length > 0 && (
                      <div className="space-y-1 max-h-28 overflow-y-auto border border-neutral-200 rounded-lg p-1.5">
                        {storageSuggestions.map((s) => (
                          <div
                            key={s.placeId}
                            onClick={() => {
                              setStorageName(s.name);
                              setStorageAddress(s.formattedAddress);
                              setStorageLat(s.lat);
                              setStorageLng(s.lng);
                              setStorageSuggestions([]);
                            }}
                            className="p-1.5 hover:bg-purple-50 rounded cursor-pointer flex justify-between items-center"
                          >
                            <span className="truncate font-semibold">{s.name} — {s.formattedAddress}</span>
                            <span className="text-[10px] font-bold text-purple-700 ml-2">Select</span>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="text-[11px] font-semibold text-neutral-700 block mb-1">
                          Storage Retrieval Duration (mins)
                        </label>
                        <input
                          type="number"
                          min={5}
                          max={60}
                          value={storagePickupMin}
                          onChange={(e) => setStoragePickupMin(parseInt(e.target.value, 10) || 15)}
                          className="w-full px-2.5 py-1 border border-neutral-300 rounded-lg font-mono"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {luggageHandling !== 'no_luggage' && luggageHandling !== 'carry_along' && (
                  <div className="p-3 bg-white rounded-xl border border-purple-200 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <label className="text-[11px] font-bold text-purple-950 block">
                          Luggage Drop-Off Duration
                        </label>
                        <span className="text-[10px] text-neutral-500">
                          Standalone short stop at arrival (does not block time until check-in)
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          min={1}
                          max={120}
                          value={storageDropMin}
                          onChange={(e) =>
                            setStorageDropMin(Math.max(1, parseInt(e.target.value, 10) || 15))
                          }
                          className="w-16 px-2 py-1 border border-purple-300 rounded-lg font-mono font-bold text-center text-xs"
                        />
                        <span className="text-[11px] font-semibold text-neutral-600">mins</span>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {[5, 10, 15, 20, 30].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setStorageDropMin(preset)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer transition-all ${
                            storageDropMin === preset
                              ? 'bg-purple-700 text-white border-purple-700'
                              : 'bg-purple-50 text-purple-800 border-purple-200 hover:bg-purple-100'
                          }`}
                        >
                          {preset} min
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
    </>
  );

  const departureBlockContent = (
    <div className="p-4 bg-indigo-50/50 border-2 border-indigo-200 rounded-2xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-extrabold text-sm text-indigo-950 flex items-center gap-1.5">
          <ArrowRight className="w-4 h-4 text-indigo-700" />
          <span>
            {dayRole.isFinalDay && !dayRole.isSingleDayTrip
              ? `Day ${dayNumber} — Checkout, Luggage & Departure`
              : `Day ${dayNumber} — Departure & Checkout Logistics`}
          </span>
        </h4>
        <div className="flex flex-wrap items-center gap-2">
          {includeSameDayCheckOut ? (
            <div className="flex items-center gap-1.5 bg-white px-2.5 py-1 rounded-lg border border-indigo-200">
              <span className="font-semibold text-neutral-700">Hotel Checkout Deadline:</span>
              <input
                type="time"
                value={checkOutTime}
                onChange={(e) => setCheckOutTime(e.target.value)}
                className="font-mono font-bold text-indigo-950 bg-transparent focus:outline-none"
              />
            </div>
          ) : (
            <label className="flex items-center gap-1.5 text-[11px] font-semibold text-indigo-900 bg-white px-2.5 py-1 rounded-lg border border-indigo-200 cursor-pointer">
              <input
                type="checkbox"
                checked={includeSameDayCheckOut}
                onChange={(e) => setIncludeSameDayCheckOut(e.target.checked)}
                className="rounded text-indigo-600"
              />
              <span>Include Hotel Checkout</span>
            </label>
          )}
          {!dayRole.isFinalDay && !dayRole.isSingleDayTrip && (
            <button
              type="button"
              onClick={() => {
                setDepartureMode('none');
                setShowDepartureSection(false);
              }}
              className="text-[11px] font-semibold text-indigo-800 hover:text-rose-700 underline cursor-pointer"
            >
              Hide
            </button>
          )}
        </div>
      </div>

            {/* How will you be leaving your destination? */}
            <div>
              <label className="font-bold text-neutral-800 block mb-1.5">
                How will you be leaving your destination?
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {[
                  { id: 'flight', label: 'Flight', icon: Plane },
                  { id: 'train', label: 'Train', icon: Train },
                  { id: 'bus', label: 'Bus', icon: Bus },
                  { id: 'car', label: 'Rental / Personal Car', icon: Car },
                  { id: 'other', label: 'Other Transportation', icon: Navigation },
                  { id: 'none', label: 'No Fixed Departure Time', icon: Clock },
                ].map((opt) => {
                  const Icon = opt.icon;
                  const active =
                    departureMode === opt.id ||
                    (opt.id === 'none' && departureMode === 'already_here');
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        const mode = opt.id as DepartureMode;
                        setDepartureMode(mode);
                        if (mode === 'flight') setDepartureBufferMin(120);
                        else if (mode === 'train') setDepartureBufferMin(30);
                        else if (mode === 'bus') setDepartureBufferMin(20);
                        else if (mode === 'car' || mode === 'other') setDepartureBufferMin(15);
                      }}
                      className={`p-2 rounded-xl border font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-all text-[11px] ${
                        active
                          ? 'bg-indigo-700 text-white border-indigo-700 shadow-xs'
                          : 'bg-white text-neutral-700 border-indigo-200 hover:bg-indigo-50'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {departureMode !== 'none' && departureMode !== 'already_here' ? (
              <div className="space-y-3 pt-2 border-t border-indigo-200/80">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="font-semibold text-neutral-800 block mb-1">
                      Departure Date
                    </label>
                    <input
                      type="date"
                      value={departureDate}
                      onChange={(e) => setDepartureDate(e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-indigo-300 rounded-xl font-mono font-bold bg-white"
                    />
                  </div>
                  <div>
                    <label className="font-semibold text-neutral-800 block mb-1">
                      Departure Time ({formatTime12(departureTime)})
                    </label>
                    <input
                      type="time"
                      value={departureTime}
                      onChange={(e) => setDepartureTime(e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-indigo-300 rounded-xl font-mono font-bold bg-white"
                    />
                  </div>
                  <div>
                    <label className="font-semibold text-neutral-800 block mb-1">
                      Preferred Transport to Departure
                    </label>
                    <select
                      value={departureTransportMode}
                      onChange={(e) => setDepartureTransportMode(e.target.value as TransportMode)}
                      className="w-full px-2.5 py-1.5 border border-indigo-300 rounded-xl font-semibold bg-white cursor-pointer"
                    >
                      <option value="taxi">Uber / Taxi / Rideshare</option>
                      <option value="transit">Public Transit / Rail / Bus</option>
                      <option value="driving">Rental / Private Car</option>
                      <option value="walking">Walking</option>
                    </select>
                  </div>
                </div>

                {/* Departure Location Lookup */}
                <div className="space-y-1.5">
                  <label className="font-semibold text-neutral-800 block">
                    Departure Location (Airport, Train Station, Bus Terminal, or Address)
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={departureLocName}
                      onChange={(e) => {
                        setDepartureLocName(e.target.value);
                        setDepartureError(null);
                      }}
                      placeholder="e.g. Kahului Airport (OGG), Barcelona-El Prat Airport (BCN), Tokyo Haneda"
                      className="flex-1 px-3 py-1.5 border border-indigo-300 rounded-xl bg-white"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        runLookup(
                          departureLocName,
                          setIsSearchingDeparture,
                          setDepartureSuggestions,
                          setDepartureError
                        )
                      }
                      disabled={isSearchingDeparture || !departureLocName.trim()}
                      className="px-3 py-1.5 bg-indigo-700 hover:bg-indigo-800 text-white rounded-xl font-bold cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
                    >
                      {isSearchingDeparture ? (
                        <Sparkles className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Search className="w-3.5 h-3.5" />
                      )}
                      <span>Lookup Address</span>
                    </button>
                  </div>

                  {isValidCoordinate(departureLocLat, departureLocLng) && (
                    <div className="p-2 bg-emerald-50 border border-emerald-200 rounded-lg text-[11px] text-emerald-900 flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span>
                        Verified Departure GPS: {departureLocLat.toFixed(4)},{' '}
                        {departureLocLng.toFixed(4)} ({departureLocAddress})
                      </span>
                    </div>
                  )}

                  {departureError && (
                    <p className="text-[11px] text-rose-600 font-semibold">{departureError}</p>
                  )}

                  {departureSuggestions.length > 0 && (
                    <div className="space-y-1 max-h-28 overflow-y-auto border border-neutral-200 rounded-lg p-1.5 bg-white">
                      {departureSuggestions.map((s) => (
                        <div
                          key={s.placeId}
                          onClick={() => {
                            setDepartureLocName(s.name);
                            setDepartureLocAddress(s.formattedAddress);
                            setDepartureLocLat(s.lat);
                            setDepartureLocLng(s.lng);
                            setDepartureLocPlaceId(s.placeId);
                            setDepartureSuggestions([]);
                          }}
                          className="p-1.5 hover:bg-blue-50 rounded cursor-pointer flex justify-between items-center"
                        >
                          <div className="min-w-0">
                            <span className="font-bold text-neutral-900 block truncate">
                              {s.name}
                            </span>
                            <span className="text-[10px] text-neutral-500 block truncate">
                              {s.formattedAddress}
                            </span>
                          </div>
                          <span className="text-[10px] font-bold text-blue-600 ml-2 shrink-0">
                            Select
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Required Arrival Buffer + Procedural Security/Check-In Time */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 bg-white rounded-xl border border-indigo-200">
                  <div>
                    <label className="font-bold text-neutral-800 block mb-1">
                      Required Arrival Before Departure
                    </label>
                    <div className="flex flex-wrap gap-1 mb-1.5">
                      {(departureMode === 'flight' ? [90, 120, 150, 180] : [15, 30, 45, 60]).map(
                        (m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => setDepartureBufferMin(m)}
                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold border cursor-pointer ${
                              departureBufferMin === m
                                ? 'bg-indigo-700 text-white border-indigo-700'
                                : 'bg-indigo-50 text-indigo-900 border-indigo-200 hover:bg-indigo-100'
                            }`}
                          >
                            {formatDuration(m)}
                          </button>
                        )
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        min={0}
                        max={300}
                        step={5}
                        value={departureBufferMin}
                        onChange={(e) =>
                          setDepartureBufferMin(Math.max(0, parseInt(e.target.value, 10) || 0))
                        }
                        className="w-20 px-2 py-1 border border-indigo-300 rounded-lg font-mono font-bold text-center"
                      />
                      <span className="text-[11px] text-neutral-600">mins before departure</span>
                    </div>
                  </div>

                  <div>
                    <label className="font-bold text-neutral-800 block mb-1">
                      Additional Security, Check-In & Safety Buffer
                    </label>
                    <div className="flex flex-wrap gap-1 mb-1.5">
                      {[0, 15, 30, 45].map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setDepartureProceduralBufferMin(m)}
                          className={`px-2 py-0.5 rounded-md text-[10px] font-bold border cursor-pointer ${
                            departureProceduralBufferMin === m
                              ? 'bg-indigo-700 text-white border-indigo-700'
                              : 'bg-indigo-50 text-indigo-900 border-indigo-200 hover:bg-indigo-100'
                          }`}
                        >
                          +{m}m proc
                        </button>
                      ))}
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          min={0}
                          max={120}
                          step={5}
                          value={departureProceduralBufferMin}
                          onChange={(e) =>
                            setDepartureProceduralBufferMin(
                              Math.max(0, parseInt(e.target.value, 10) || 0)
                            )
                          }
                          className="w-16 px-2 py-1 border border-indigo-300 rounded-lg font-mono font-bold text-center"
                        />
                        <span className="text-[10px] text-neutral-600">security/check-in</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          min={0}
                          max={120}
                          step={5}
                          value={departureSafetyBufferMin}
                          onChange={(e) =>
                            setDepartureSafetyBufferMin(
                              Math.max(0, parseInt(e.target.value, 10) || 0)
                            )
                          }
                          className="w-16 px-2 py-1 border border-indigo-300 rounded-lg font-mono font-bold text-center"
                        />
                        <span className="text-[10px] text-neutral-600">extra safety min</span>
                      </div>
                    </div>
                  </div>
                </div>

                <label className="flex items-center gap-2 bg-white p-2.5 rounded-xl border border-indigo-200 cursor-pointer font-semibold text-neutral-800">
                  <input
                    type="checkbox"
                    checked={departureConfirmed}
                    onChange={(e) => setDepartureConfirmed(e.target.checked)}
                    className="rounded text-indigo-700"
                  />
                  <Lock className="w-3.5 h-3.5 text-indigo-600" />
                  <span>
                    Confirmed departure — treat {formatTime12(departureTime)} as a hard-fixed constraint
                  </span>
                </label>
              </div>
            ) : (
              <div className="p-3 bg-white rounded-xl border border-indigo-200 text-[11px] text-neutral-700">
                No fixed departure time set. Wayfarer will allow free exploration after checkout without inventing a flight or curfew — you decide when to finish the day.
              </div>
            )}

            {/* Smart Planned Checkout Preview & Override */}
            {includeSameDayCheckOut && (
              <div className="p-3 bg-amber-50/80 border border-amber-200 rounded-xl space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-extrabold text-xs text-amber-950 block">
                      Planned Hotel Checkout: {formatTime12(liveCheckoutPlan.plannedCheckoutStartStr)} –{' '}
                      {formatTime12(liveCheckoutPlan.plannedCheckoutEndStr)}
                    </span>
                    <span className="text-[11px] text-amber-900 block">
                      Hotel deadline: <strong>{formatTime12(liveCheckoutPlan.checkoutDeadlineStr)}</strong> ·{' '}
                      {liveCheckoutPlan.statusLabel}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {liveCheckoutPlan.isAutoAdjustedEarly && !checkoutIsConfirmed && !checkoutIsUserLocked && (
                      <button
                        type="button"
                        onClick={() => {
                          setPlannedCheckoutStart(liveCheckoutPlan.plannedCheckoutStartStr);
                          setCheckoutIsConfirmed(true);
                        }}
                        className="px-2.5 py-1 bg-amber-700 hover:bg-amber-800 text-white rounded-lg text-[11px] font-bold cursor-pointer"
                      >
                        Confirm Early Checkout
                      </button>
                    )}
                    {(plannedCheckoutStart || checkoutIsUserLocked) && (
                      <button
                        type="button"
                        onClick={() => {
                          setPlannedCheckoutStart('');
                          setCheckoutIsUserLocked(false);
                          setCheckoutIsConfirmed(false);
                        }}
                        className="px-2 py-1 bg-white hover:bg-amber-100 text-amber-900 border border-amber-300 rounded-lg text-[10px] font-bold cursor-pointer"
                      >
                        Reset to Auto
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1 border-t border-amber-200/70">
                  <div>
                    <label className="text-[10px] font-semibold text-neutral-700 block mb-0.5">
                      Planned Checkout Start (blank = Auto)
                    </label>
                    <input
                      type="time"
                      value={plannedCheckoutStart}
                      onChange={(e) => {
                        setPlannedCheckoutStart(e.target.value);
                        setCheckoutIsConfirmed(Boolean(e.target.value));
                      }}
                      className="w-full px-2 py-1 border border-amber-300 rounded-lg font-mono font-bold bg-white"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-semibold text-neutral-700 block mb-0.5">
                      Checkout Duration (mins)
                    </label>
                    <input
                      type="number"
                      min={5}
                      max={60}
                      step={5}
                      value={checkoutDurationMin}
                      onChange={(e) =>
                        setCheckoutDurationMin(Math.max(5, parseInt(e.target.value, 10) || 15))
                      }
                      className="w-full px-2 py-1 border border-amber-300 rounded-lg font-mono font-bold bg-white"
                    />
                  </div>
                  <div className="flex items-end">
                    <label className="flex items-center gap-1.5 text-[11px] font-semibold text-neutral-800 bg-white px-2.5 py-1.5 rounded-lg border border-amber-300 w-full cursor-pointer">
                      <input
                        type="checkbox"
                        checked={checkoutIsUserLocked}
                        onChange={(e) => {
                          const locked = e.target.checked;
                          setCheckoutIsUserLocked(locked);
                          if (locked && !plannedCheckoutStart) {
                            setPlannedCheckoutStart(liveCheckoutPlan.plannedCheckoutStartStr);
                          }
                        }}
                        className="rounded text-amber-700"
                      />
                      <Lock className="w-3 h-3 text-amber-700 shrink-0" />
                      <span>Lock time</span>
                    </label>
                  </div>
                </div>
              </div>
            )}

            {/* Post-Checkout Luggage Storage Options */}
            {includeSameDayCheckOut && (
              <div className="pt-3 border-t border-indigo-200/80 space-y-3">
                <div>
                  <h5 className="font-extrabold text-xs text-indigo-950 flex items-center gap-1.5">
                    <Briefcase className="w-4 h-4 text-purple-700" />
                    <span>Would you like to store your luggage after checking out? Where will luggage be stored?</span>
                  </h5>
                  <p className="text-[10px] text-neutral-600 mt-0.5">
                    Automatically schedules checkout, luggage drop-off (10 min default), available exploration time, luggage pickup, and departure transfer.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {[
                    {
                      id: 'hotel_storage' as PostCheckoutLuggageOption,
                      title: 'A. Leave luggage at hotel reception',
                      desc: '10m drop-off after checkout + automatic hotel pickup before leaving',
                    },
                    {
                      id: 'external_storage' as PostCheckoutLuggageOption,
                      title: 'B. External luggage storage facility',
                      desc: 'Lookup Bounce / station locker location, closing time & pickup',
                    },
                    {
                      id: 'carry_along' as PostCheckoutLuggageOption,
                      title: 'C. Carry luggage with me',
                      desc: 'No pickup needed; warns if attractions restrict large bags',
                    },
                    {
                      id: 'leave_immediately' as PostCheckoutLuggageOption,
                      title: 'D. Leave immediately after checkout',
                      desc: 'Route straight from checkout to your departure terminal',
                    },
                    {
                      id: 'no_luggage' as PostCheckoutLuggageOption,
                      title: 'E. No luggage / other arrangements',
                      desc: 'Free exploration after checkout with no luggage pickup needed',
                    },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setPostCheckoutLuggage(opt.id)}
                      className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                        postCheckoutLuggage === opt.id
                          ? 'bg-purple-700 text-white border-purple-700 shadow-xs'
                          : 'bg-white text-neutral-800 border-indigo-200 hover:bg-purple-50'
                      }`}
                    >
                      <span className="font-bold block text-xs">{opt.title}</span>
                      <span
                        className={`text-[10px] block mt-0.5 ${
                          postCheckoutLuggage === opt.id ? 'text-purple-100' : 'text-neutral-500'
                        }`}
                      >
                        {opt.desc}
                      </span>
                    </button>
                  ))}
                </div>

                {postCheckoutLuggage === 'hotel_storage' && (
                  <div className="p-3 bg-white rounded-xl border border-purple-200 space-y-2.5">
                    <label className="flex items-center gap-2 font-semibold text-neutral-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={hotelPostStorageConfirmed}
                        onChange={(e) => setHotelPostStorageConfirmed(e.target.checked)}
                        className="rounded text-purple-700"
                      />
                      <span>
                        I confirm the hotel allows luggage storage after {formatTime12(checkOutTime)} checkout
                      </span>
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <div>
                        <label className="text-[10px] font-semibold text-neutral-600 block mb-0.5">
                          Pickup Deadline (Optional)
                        </label>
                        <input
                          type="time"
                          value={postStorageDeadline}
                          onChange={(e) => setPostStorageDeadline(e.target.value)}
                          className="w-full px-2 py-1 border border-neutral-300 rounded font-mono"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-semibold text-neutral-600 block mb-0.5">
                          Drop-Off Duration (mins)
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={60}
                          value={postDropDurMin}
                          onChange={(e) =>
                            setPostDropDurMin(Math.max(1, parseInt(e.target.value, 10) || 10))
                          }
                          className="w-full px-2 py-1 border border-neutral-300 rounded font-mono"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-semibold text-neutral-600 block mb-0.5">
                          Pickup Duration (mins)
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={60}
                          value={postPickupDurMin}
                          onChange={(e) =>
                            setPostPickupDurMin(Math.max(1, parseInt(e.target.value, 10) || 10))
                          }
                          className="w-full px-2 py-1 border border-neutral-300 rounded font-mono"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {postCheckoutLuggage === 'external_storage' && (
                  <div className="p-3 bg-white rounded-xl border border-purple-200 space-y-2.5">
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={postExtName}
                        onChange={(e) => setPostExtName(e.target.value)}
                        placeholder="Storage facility name or address (e.g. Bounce, Station Lockers)"
                        className="flex-1 px-3 py-1.5 border border-neutral-300 rounded-lg"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          runLookup(
                            postExtName,
                            setIsSearchingPostExt,
                            setPostExtSuggestions,
                            setPostExtError
                          )
                        }
                        className="px-3 py-1.5 bg-purple-700 text-white rounded-lg font-bold cursor-pointer"
                      >
                        {isSearchingPostExt ? '...' : 'Lookup'}
                      </button>
                    </div>
                    {isValidCoordinate(postExtLat, postExtLng) && (
                      <div className="text-[11px] text-emerald-800 flex items-center gap-1 font-semibold">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                        <span>
                          Verified: {postExtName} ({postExtLat.toFixed(4)}, {postExtLng.toFixed(4)})
                        </span>
                      </div>
                    )}
                    {postExtError && (
                      <p className="text-[11px] text-rose-600 font-semibold">{postExtError}</p>
                    )}
                    {postExtSuggestions.length > 0 && (
                      <div className="space-y-1 max-h-28 overflow-y-auto border border-neutral-200 rounded-lg p-1.5">
                        {postExtSuggestions.map((s) => (
                          <div
                            key={s.placeId}
                            onClick={() => {
                              setPostExtName(s.name);
                              setPostExtAddress(s.formattedAddress);
                              setPostExtLat(s.lat);
                              setPostExtLng(s.lng);
                              setPostExtPlaceId(s.placeId);
                              setPostExtSuggestions([]);
                            }}
                            className="p-1.5 hover:bg-purple-50 rounded cursor-pointer flex justify-between items-center"
                          >
                            <span className="truncate font-semibold">
                              {s.name} — {s.formattedAddress}
                            </span>
                            <span className="text-[10px] font-bold text-purple-700 ml-2">Select</span>
                          </div>
                        ))}
                      </div>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <div>
                        <label className="text-[10px] font-semibold text-neutral-600 block mb-0.5">
                          Facility Closing / Deadline
                        </label>
                        <input
                          type="time"
                          value={postStorageDeadline}
                          onChange={(e) => setPostStorageDeadline(e.target.value)}
                          className="w-full px-2 py-1 border border-neutral-300 rounded font-mono"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-semibold text-neutral-600 block mb-0.5">
                          Drop-Off Duration (mins)
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={60}
                          value={postDropDurMin}
                          onChange={(e) =>
                            setPostDropDurMin(Math.max(1, parseInt(e.target.value, 10) || 10))
                          }
                          className="w-full px-2 py-1 border border-neutral-300 rounded font-mono"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-semibold text-neutral-600 block mb-0.5">
                          Pickup Duration (mins)
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={60}
                          value={postPickupDurMin}
                          onChange={(e) =>
                            setPostPickupDurMin(Math.max(1, parseInt(e.target.value, 10) || 10))
                          }
                          className="w-full px-2 py-1 border border-neutral-300 rounded font-mono"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

    </div>
  );

  return (
    <div className="fixed inset-0 z-50 bg-neutral-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white border border-neutral-200 rounded-2xl w-full max-w-2xl shadow-2xl overflow-hidden my-6 animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="p-5 border-b border-neutral-100 flex items-center justify-between bg-sky-50/70">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-sky-600 flex items-center justify-center text-white">
              <Plane className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-extrabold text-base text-neutral-950">
                {modalHeaderTitle}
              </h3>
              <p className="text-xs text-neutral-600">
                {modalHeaderSubtitle}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-neutral-400 hover:text-neutral-700 rounded-lg hover:bg-neutral-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5 max-h-[80vh] overflow-y-auto text-xs">
          {/* Middle Day Continuing Stay Summary */}
          {dayRole.isMiddleDay && !showArrivalSection && !showDepartureSection && (
            <div className="p-4 bg-emerald-50/70 border border-emerald-200 rounded-2xl space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h4 className="font-bold text-sm text-emerald-950 flex items-center gap-1.5">
                  <Building className="w-4 h-4 text-emerald-700" />
                  <span>Continuing Stay at {tripConfig.hotel.name}</span>
                </h4>
                <span className="text-[10px] font-bold uppercase tracking-wider bg-emerald-200/80 text-emerald-950 px-2 py-0.5 rounded-full">
                  Regular Day
                </span>
              </div>
              <p className="text-[11px] text-emerald-900 leading-relaxed">
                Day {dayNumber} is a middle day in {tripConfig.destination} — Wayfarer schedules your sightseeing starting from and returning to your hotel without prompting for arrival or departure flights. Use the options below only if you are changing cities or hotels today.
              </p>
            </div>
          )}

          {/* FINAL DAY ORDERING: Primary section is Checkout, Luggage & Departure FIRST */}
          {dayRole.isFinalDay && !dayRole.isSingleDayTrip ? (
            <>
              {departureBlockContent}

              {showArrivalSection ? (
                arrivalBlockContent
              ) : (
                <div className="p-3.5 bg-neutral-50 border border-dashed border-neutral-300 rounded-2xl flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-bold text-neutral-800 block">
                      Arriving from another city on your final day?
                    </span>
                    <span className="text-[11px] text-neutral-500">
                      Optional special case — leave hidden for normal check-out & departure days.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setShowArrivalSection(true);
                      if (arrivalMode === 'already_here') {
                        setArrivalMode(
                          existing.arrivalMode && existing.arrivalMode !== 'already_here'
                            ? existing.arrivalMode
                            : existing.arrivalTime
                            ? 'flight'
                            : 'train'
                        );
                      }
                    }}
                    className="px-3 py-1.5 bg-white hover:bg-sky-50 text-sky-900 border border-sky-300 rounded-xl font-bold text-xs cursor-pointer transition-colors"
                  >
                    + Add Arrival or Intercity Transfer
                  </button>
                </div>
              )}
            </>
          ) : (
            <>
              {/* DAY 1, SINGLE-DAY TRIP, OR MIDDLE DAY (when arrival enabled) */}
              {showArrivalSection ? (
                arrivalBlockContent
              ) : (
                <div className="p-3.5 bg-neutral-50 border border-dashed border-neutral-300 rounded-2xl flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-bold text-neutral-800 block">
                      Arriving from another city or airport on Day {dayNumber}?
                    </span>
                    <span className="text-[11px] text-neutral-500">
                      Only needed if you have an intercity arrival or flight/train into {tripConfig.destination}.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setShowArrivalSection(true);
                      if (arrivalMode === 'already_here') {
                        setArrivalMode(
                          existing.arrivalMode && existing.arrivalMode !== 'already_here'
                            ? existing.arrivalMode
                            : existing.arrivalTime
                            ? 'flight'
                            : 'train'
                        );
                      }
                    }}
                    className="px-3 py-1.5 bg-white hover:bg-sky-50 text-sky-900 border border-sky-300 rounded-xl font-bold text-xs cursor-pointer transition-colors"
                  >
                    + Add Arrival or Intercity Transfer
                  </button>
                </div>
              )}

              {showDepartureSection ? (
                departureBlockContent
              ) : (
                <div className="p-3.5 bg-neutral-50 border border-dashed border-neutral-300 rounded-2xl flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-bold text-neutral-800 block">
                      Departing to another destination on Day {dayNumber}?
                    </span>
                    <span className="text-[11px] text-neutral-500">
                      Optional — add a mid-trip flight, train, bus, or hotel checkout on Day {dayNumber}.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setShowDepartureSection(true);
                      if (departureMode === 'none' || departureMode === 'already_here') {
                        setDepartureMode(
                          existing.departureMode &&
                            existing.departureMode !== 'none' &&
                            existing.departureMode !== 'already_here'
                            ? existing.departureMode
                            : existing.departureTime
                            ? 'flight'
                            : 'train'
                        );
                      }
                    }}
                    className="px-3 py-1.5 bg-white hover:bg-indigo-50 text-indigo-900 border border-indigo-300 rounded-xl font-bold text-xs cursor-pointer transition-colors"
                  >
                    + Add Intercity Departure / Checkout
                  </button>
                </div>
              )}
            </>
          )}

          {/* Multi-hotel transition option for Day 2+ (accessible on Middle Days even without departure) */}
          {dayNumber > 1 && (!dayRole.isFinalDay || enableHotelChange) && (
            <div className="p-3.5 bg-neutral-50/90 border border-neutral-200 rounded-2xl space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="font-bold text-neutral-800 flex items-center gap-1.5">
                  <Building className="w-3.5 h-3.5 text-blue-600" />
                  <span>Changing to a Different Hotel on Day {dayNumber}?</span>
                </span>
                <input
                  type="checkbox"
                  checked={enableHotelChange}
                  onChange={(e) => setEnableHotelChange(e.target.checked)}
                  className="rounded text-blue-600"
                />
              </div>

              {enableHotelChange && (
                <div className="p-3 bg-white rounded-xl border border-blue-200 space-y-2.5">
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newHotelName}
                      onChange={(e) => setNewHotelName(e.target.value)}
                      placeholder="New Hotel Name for Day Check-In"
                      className="flex-1 px-3 py-1.5 border border-neutral-300 rounded-lg"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        runLookup(
                          newHotelName,
                          setIsSearchingHotel,
                          setHotelSuggestions,
                          setHotelError
                        )
                      }
                      className="px-3 py-1.5 bg-blue-600 text-white rounded-lg font-bold cursor-pointer"
                    >
                      {isSearchingHotel ? '...' : 'Lookup'}
                    </button>
                  </div>
                  {hotelError && (
                    <p className="text-[11px] text-rose-600 font-semibold">{hotelError}</p>
                  )}
                  {hotelSuggestions.length > 0 && (
                    <div className="space-y-1 max-h-28 overflow-y-auto border border-neutral-200 rounded-lg p-1.5">
                      {hotelSuggestions.map((s) => (
                        <div
                          key={s.placeId}
                          onClick={() => {
                            setNewHotelName(s.name);
                            setNewHotelAddress(s.formattedAddress);
                            setNewHotelLat(s.lat);
                            setNewHotelLng(s.lng);
                            setHotelSuggestions([]);
                          }}
                          className="p-1.5 hover:bg-blue-50 rounded cursor-pointer flex justify-between items-center"
                        >
                          <span className="truncate font-semibold">
                            {s.name} — {s.formattedAddress}
                          </span>
                          <span className="text-[10px] font-bold text-blue-600 ml-2">Select</span>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="text-[10px] font-semibold text-neutral-600 block mb-0.5">
                        Check-In Time
                      </label>
                      <input
                        type="time"
                        value={newHotelCheckIn}
                        onChange={(e) => setNewHotelCheckIn(e.target.value)}
                        className="w-full px-2 py-1 border border-neutral-300 rounded font-mono"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-semibold text-neutral-600 block mb-0.5">
                        Freshen Up (mins)
                      </label>
                      <input
                        type="number"
                        min={30}
                        max={300}
                        step={15}
                        value={newHotelFreshenMin}
                        onChange={(e) =>
                          setNewHotelFreshenMin(parseInt(e.target.value, 10) || 90)
                        }
                        className="w-full px-2 py-1 border border-neutral-300 rounded font-mono"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-semibold text-neutral-600 block mb-0.5">
                        Check-Out Day
                      </label>
                      <select
                        value={newHotelCheckOutDay}
                        onChange={(e) => setNewHotelCheckOutDay(parseInt(e.target.value, 10))}
                        className="w-full px-2 py-1 border border-neutral-300 rounded"
                      >
                        {Array.from({ length: tripConfig.numDays }, (_, i) => i + 1)
                          .filter((d) => d >= dayNumber)
                          .map((d) => (
                            <option key={d} value={d}>
                              Day {d}
                            </option>
                          ))}
                      </select>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Actions */}
          <div className="pt-3 border-t border-neutral-100 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 border border-neutral-300 hover:bg-neutral-50 text-neutral-700 font-semibold rounded-xl cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-xl shadow-xs cursor-pointer"
            >
              Save Day {dayNumber} Logistics
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
