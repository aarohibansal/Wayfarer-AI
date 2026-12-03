import React, { useState } from 'react';
import { AvailableTimeSlot, Place, PlaceCategory, GeocodeSuggestion } from '../types/itinerary';
import {
  formatDuration,
  formatDurationWithLabel,
  timeToMinutes,
  minutesToTime,
  formatTime12,
  haversineDistance,
  computeLegAlternatives,
  isValidCoordinate,
} from '../utils/geo';
import { Plus, MapPin, CheckCircle2, Loader2, Clock, AlertTriangle, Car, Search, AlertCircle, Lock } from 'lucide-react';

interface AddSpotModalProps {
  destination: string;
  numDays: number;
  activeDay: number;
  hotelDepartureTime?: string;
  dayCheckInTime?: string;
  dayArrivalReadyTime?: string;
  hotelLocation?: { name: string; lat: number; lng: number };
  availableSlot?: AvailableTimeSlot | null;
  onAddPlace: (
    newPlace: Place,
    autoAdjustDeparture?: { day: number; newDepartureTime: string },
    targetSlot?: AvailableTimeSlot | null
  ) => void;
  onClose: () => void;
}

const PRESET_START_TIMES = ['07:00', '08:00', '09:30', '10:00', '11:30', '14:00', '18:00'];

export const AddSpotModal: React.FC<AddSpotModalProps> = ({
  destination,
  numDays,
  activeDay,
  hotelDepartureTime = '09:30',
  dayCheckInTime,
  dayArrivalReadyTime,
  hotelLocation,
  availableSlot,
  onAddPlace,
  onClose,
}) => {
  const [name, setName] = useState('');
  const [category, setCategory] = useState<PlaceCategory>('attraction');
  const [targetDay, setTargetDay] = useState<number>(availableSlot?.day || activeDay);
  const [duration, setDuration] = useState<number>(
    availableSlot && availableSlot.durationMinutes < 60
      ? Math.max(15, Math.floor(availableSlot.durationMinutes / 15) * 15)
      : 60
  );
  // Timing of Operations: Timed Hours vs Open 24 Hours
  const [is24Hours, setIs24Hours] = useState<boolean>(false);
  const [openTime, setOpenTime] = useState<string>('09:00');
  const [closeTime, setCloseTime] = useState<string>('21:00');
  // Desired Start Time & Logical Timing check
  const [hasSpecificStartTime, setHasSpecificStartTime] = useState<boolean>(false);
  const [desiredStartTime, setDesiredStartTime] = useState<string>('09:00');
  const [isHardFixedEvent, setIsHardFixedEvent] = useState<boolean>(false);
  const [autoAdvanceDeparture, setAutoAdvanceDeparture] = useState<boolean>(true);
  const [isResearching, setIsResearching] = useState(false);
  const [researchedAddress, setResearchedAddress] = useState('');
  const [researchedLat, setResearchedLat] = useState(0);
  const [researchedLng, setResearchedLng] = useState(0);
  const [researchedPlaceId, setResearchedPlaceId] = useState<string | undefined>();
  const [recognizedName, setRecognizedName] = useState('');
  const [suggestions, setSuggestions] = useState<GeocodeSuggestion[]>([]);
  const [selectedPlaceId, setSelectedPlaceId] = useState<string | null>(null);
  const [isVerifiedGPS, setIsVerifiedGPS] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Compute travel estimate from previous stop (or hotel) and to next fixed stop when inside an Available Time slot
  const originLat = availableSlot ? availableSlot.previousLat : hotelLocation?.lat;
  const originLng = availableSlot ? availableSlot.previousLng : hotelLocation?.lng;

  const hasValidCoords =
    isValidCoordinate(originLat, originLng) &&
    isValidCoordinate(researchedLat, researchedLng);

  let rawDist = -1;
  let transportTravelMin = 0;
  let effectiveDist = 0;

  if (hasValidCoords) {
    rawDist = haversineDistance(originLat!, originLng!, researchedLat, researchedLng);
    if (rawDist >= 0.05) {
      effectiveDist = rawDist;
      const legAlts = computeLegAlternatives(effectiveDist);
      transportTravelMin =
        effectiveDist <= 1.5 ? legAlts.walking.durationMinutes : legAlts.taxi.durationMinutes;
    } else if (rawDist >= 0) {
      effectiveDist = 0;
      transportTravelMin = 0;
    }
  }

  let returnToNextMin = 0;
  const hasValidReturnCoords = Boolean(
    availableSlot &&
      isValidCoordinate(researchedLat, researchedLng) &&
      isValidCoordinate(availableSlot.nextFixedLat, availableSlot.nextFixedLng)
  );
  if (availableSlot && hasValidReturnCoords) {
    const retDist = haversineDistance(
      researchedLat,
      researchedLng,
      availableSlot.nextFixedLat,
      availableSlot.nextFixedLng
    );
    if (retDist >= 0.05) {
      const alts = computeLegAlternatives(retDist);
      returnToNextMin =
        retDist <= 1.5 ? alts.walking.durationMinutes : alts.taxi.durationMinutes;
    }
  }

  // Free-time fit calculation
  const slotStartMin = availableSlot ? timeToMinutes(availableSlot.startTime) : 0;
  const slotNextFixedMin = availableSlot
    ? availableSlot.isBeforeDeparture
      ? timeToMinutes(availableSlot.nextFixedStartTime) -
        (availableSlot.luggagePickupRequired
          ? (availableSlot.luggagePickupDurationMin || 0) +
            (availableSlot.travelToTerminalMin || 0)
          : 0)
      : timeToMinutes(availableSlot.nextFixedStartTime)
    : 0;
  const estStartInSlotMin = availableSlot
    ? hasSpecificStartTime
      ? Math.max(timeToMinutes(desiredStartTime), slotStartMin + transportTravelMin)
      : slotStartMin + transportTravelMin
    : 0;
  const estEndInSlotMin = estStartInSlotMin + duration;
  const estBackAtNextMin = estEndInSlotMin + returnToNextMin;
  const remainingFreeMin = availableSlot ? slotNextFixedMin - estBackAtNextMin : 0;
  const slotHoursMismatch = Boolean(
    availableSlot &&
      !is24Hours &&
      (estStartInSlotMin < timeToMinutes(openTime) || estEndInSlotMin > timeToMinutes(closeTime))
  );

  // Logical Timing validation against hotel departure, check-in, and arrival
  const desiredMin = timeToMinutes(desiredStartTime);
  const hotelDepMin = timeToMinutes(hotelDepartureTime);
  const isCheckInDay = targetDay === activeDay && Boolean(dayCheckInTime);
  const isBeforeCheckIn =
    !availableSlot &&
    hasSpecificStartTime &&
    isCheckInDay &&
    desiredMin < timeToMinutes(dayCheckInTime!);
  const isBeforeArrival =
    hasSpecificStartTime &&
    targetDay === activeDay &&
    Boolean(dayArrivalReadyTime) &&
    desiredMin < timeToMinutes(dayArrivalReadyTime!);
  const isBeforeHotelDeparture =
    !availableSlot &&
    hasSpecificStartTime &&
    !isCheckInDay &&
    !isBeforeArrival &&
    desiredMin < hotelDepMin;
  const neededDepartureMin = Math.max(0, desiredMin - transportTravelMin);
  const neededDepartureTime = minutesToTime(neededDepartureMin);

  // Look up location suggestions
  const handleLookupAddress = async () => {
    if (!name.trim()) return;
    setIsResearching(true);
    setErrorMessage(null);
    setSuggestions([]);

    try {
      const res = await fetch('/api/agent/geocode-suggestions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: name.trim(), destination }),
      });
      const data = await res.json();
      if (data.found && Array.isArray(data.suggestions) && data.suggestions.length > 0) {
        setSuggestions(data.suggestions);
      } else {
        setSuggestions([]);
        setResearchedLat(0);
        setResearchedLng(0);
        setResearchedPlaceId(undefined);
        setIsVerifiedGPS(false);
        setErrorMessage('Location not found — please select a valid address');
      }
    } catch (err) {
      console.error('Error recognizing place:', err);
      setSuggestions([]);
      setResearchedLat(0);
      setResearchedLng(0);
      setIsVerifiedGPS(false);
      setErrorMessage('Location not found — please select a valid address');
    } finally {
      setIsResearching(false);
    }
  };

  const handleSelectSuggestion = (s: GeocodeSuggestion) => {
    setRecognizedName(s.name);
    setResearchedAddress(s.formattedAddress);
    setResearchedLat(s.lat);
    setResearchedLng(s.lng);
    setResearchedPlaceId(s.placeId);
    setSelectedPlaceId(s.placeId);

    if (s.matchesDestination) {
      setIsVerifiedGPS(true);
      setErrorMessage(null);
    } else {
      setIsVerifiedGPS(false);
      setErrorMessage(
        `Selected location is outside "${destination}". Please select a location within your trip destination.`
      );
    }

    if (s.category) {
      const cat = s.category.toLowerCase();
      if (cat.includes('caf') || cat.includes('coffee') || cat.includes('bakery')) setCategory('cafe');
      else if (cat.includes('rest') || cat.includes('bistro') || cat.includes('dinner')) setCategory('restaurant');
      else if (cat.includes('museum') || cat.includes('gallery')) setCategory('museum');
      else if (cat.includes('view') || cat.includes('deck')) setCategory('viewpoint');
    }
    if (s.openHours && s.openHours.open && s.openHours.close) {
      setOpenTime(s.openHours.open);
      setCloseTime(s.openHours.close);
      setIs24Hours(false);
    }
    if (s.isOpen24Hours) {
      setIs24Hours(true);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    const autoAdjust =
      hasSpecificStartTime && isBeforeHotelDeparture && autoAdvanceDeparture && hasValidCoords
        ? { day: targetDay, newDepartureTime: neededDepartureTime }
        : undefined;

    const newPlace: Place = {
      id: `place-${Date.now()}`,
      name: recognizedName || name.trim(),
      category,
      address: researchedAddress || `${name}, ${destination}`,
      lat: researchedLat,
      lng: researchedLng,
      placeId: researchedPlaceId,
      expectedDurationMin: duration,
      desiredStartTime: hasSpecificStartTime ? desiredStartTime : undefined,
      hasSpecificStartTime,
      constraintType: isHardFixedEvent ? 'hard_fixed' : 'user_planned',
      timedEntryTicket: isHardFixedEvent,
      ticketTime: isHardFixedEvent && hasSpecificStartTime ? desiredStartTime : undefined,
      isOpen24Hours: is24Hours,
      openHours: is24Hours
        ? { open: '00:00', close: '23:59', is24Hours: true }
        : { open: openTime, close: closeTime, is24Hours: false },
      preferredTimeOfDay: 'anytime',
      priority: 'preferred',
      source: 'Traveler Added',
      verification: isVerifiedGPS ? 'verified' : 'unverified',
      assignedDay: targetDay,
      beforeCheckIn: availableSlot ? availableSlot.isBeforeCheckIn : undefined,
      afterCheckOut: availableSlot?.isBeforeDeparture ? true : undefined,
    };

    onAddPlace(newPlace, autoAdjust, availableSlot);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-neutral-900/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-neutral-200 shadow-xl max-w-md w-full p-5 space-y-4 animate-fade-in text-xs max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-neutral-100 pb-2.5">
          <h3 className="font-bold text-neutral-900 text-sm flex items-center gap-1.5">
            <Plus className="w-4 h-4 text-slate-900" />
            <span>
              {availableSlot ? 'Add Activity During Free Time' : 'Add Destination / Spot'}
            </span>
          </h3>
          <button
            onClick={onClose}
            className="text-neutral-400 hover:text-neutral-700 font-bold p-1 cursor-pointer"
          >
            ✕
          </button>
        </div>

        {/* Available Time Window Context Banner */}
        {availableSlot && (
          <div className="p-3 bg-emerald-50/80 border border-emerald-200 rounded-xl space-y-1.5 text-[11px]">
            <div className="flex items-center justify-between gap-2">
              <span className="font-extrabold text-emerald-950 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-emerald-700" />
                <span>
                  Free Time Window: {formatTime12(availableSlot.startTime)} –{' '}
                  {formatTime12(availableSlot.endTime)}
                </span>
              </span>
              <span className="font-mono font-bold bg-emerald-200/80 text-emerald-950 px-2 py-0.5 rounded">
                {formatDuration(availableSlot.durationMinutes)}
              </span>
            </div>
            <p className="text-emerald-900">
              Departing from <strong>{availableSlot.previousStopName}</strong> · Must reach{' '}
              <strong>{availableSlot.nextFixedStopTitle}</strong> by{' '}
              <strong>{formatTime12(availableSlot.nextFixedStartTime)}</strong>
            </p>

            {hasValidCoords ? (
              <div className="pt-1.5 mt-1 border-t border-emerald-200/80 space-y-1">
                <div className="flex justify-between text-emerald-950">
                  <span>Travel from {availableSlot.previousStopName}:</span>
                  <span className="font-mono font-bold">~{transportTravelMin} mins</span>
                </div>
                <div className="flex justify-between text-emerald-950">
                  <span>Estimated Activity Window:</span>
                  <span className="font-mono font-bold">
                    {formatTime12(minutesToTime(estStartInSlotMin))} –{' '}
                    {formatTime12(minutesToTime(estEndInSlotMin))}
                  </span>
                </div>
                <div className="flex justify-between text-emerald-950">
                  <span>Travel to {availableSlot.nextFixedStopTitle}:</span>
                  <span className="font-mono font-bold">
                    {hasValidReturnCoords ? `~${returnToNextMin} mins` : 'Unknown'}
                  </span>
                </div>
                {availableSlot.isBeforeDeparture && availableSlot.luggagePickupRequired && (
                  <div className="flex justify-between text-purple-900">
                    <span>Luggage Pickup + Transfer to Departure:</span>
                    <span className="font-mono font-bold">
                      {(availableSlot.luggagePickupDurationMin || 10) +
                        (availableSlot.travelToTerminalMin || 0)}{' '}
                      mins
                    </span>
                  </div>
                )}
                <div
                  className={`flex justify-between font-bold pt-1 border-t border-emerald-200/60 ${
                    remainingFreeMin < 0 ? 'text-rose-700' : 'text-emerald-800'
                  }`}
                >
                  <span>Remaining Free Time:</span>
                  <span className="font-mono">
                    {remainingFreeMin >= 0
                      ? formatDuration(remainingFreeMin)
                      : `Over by ${formatDuration(-remainingFreeMin)}`}
                  </span>
                </div>
                {remainingFreeMin < 0 && (
                  <p className="text-[10px] text-rose-700 font-semibold bg-rose-50 border border-rose-200 rounded p-1.5">
                    {availableSlot.isBeforeDeparture
                      ? 'Scheduling conflict: This activity would make you late for your departure.'
                      : `Scheduling conflict: This activity may cause you to miss your planned ${formatTime12(
                          availableSlot.nextFixedStartTime
                        )} ${
                          availableSlot.isBeforeCheckIn
                            ? 'hotel check-in'
                            : availableSlot.nextFixedStopTitle
                        }.`}
                  </p>
                )}
                {slotHoursMismatch && (
                  <p className="text-[10px] text-amber-800 font-semibold bg-amber-50 border border-amber-200 rounded p-1.5">
                    Opening hours ({formatTime12(openTime)}–{formatTime12(closeTime)}) may not cover{' '}
                    {formatTime12(minutesToTime(estStartInSlotMin))}–
                    {formatTime12(minutesToTime(estEndInSlotMin))}.
                  </p>
                )}
              </div>
            ) : (
              <p className="text-[10px] text-emerald-800/80">
                Click Lookup Address to preview exact travel time, opening hours fit, and remaining available time.
              </p>
            )}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="space-y-1">
            <label className="font-bold text-neutral-800 block text-xs">
              Place, Landmark, or Hotel Name
            </label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <MapPin className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Type place name (e.g. Road to Hana, Roscioli, Sagrada Família...)"
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    setIsVerifiedGPS(false);
                    setErrorMessage(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleLookupAddress();
                    }
                  }}
                  required
                  autoFocus
                  className="w-full pl-9 pr-3 py-2 border border-neutral-300 rounded-xl text-xs bg-white focus:outline-none focus:ring-2 focus:ring-slate-900 font-medium"
                />
              </div>

              <button
                type="button"
                onClick={handleLookupAddress}
                disabled={isResearching || !name.trim()}
                className="px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shrink-0 disabled:opacity-50 cursor-pointer shadow-xs"
              >
                {isResearching ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Search className="w-3.5 h-3.5" />
                )}
                <span>Lookup Address</span>
              </button>
            </div>

            {/* Verified GPS Pill (only after successful selection) */}
            {isVerifiedGPS && researchedLat !== 0 && (
              <div className="mt-1.5 p-2 bg-emerald-50 border border-emerald-200 rounded-lg text-[11px] text-emerald-950 flex items-start justify-between gap-1.5">
                <div className="flex items-start gap-1.5 min-w-0">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <span className="font-bold text-emerald-900 block truncate">
                      {recognizedName || name}
                    </span>
                    <span className="text-emerald-800 leading-snug break-words block text-[10px]">
                      {researchedAddress}
                    </span>
                    <span className="font-mono text-[10px] text-emerald-700 font-bold block mt-0.5">
                      Verified GPS: {researchedLat.toFixed(5)}, {researchedLng.toFixed(5)}
                      {researchedPlaceId ? ` · ID: ${researchedPlaceId}` : ''}
                    </span>
                  </div>
                </div>
                <span className="bg-emerald-200 text-emerald-900 font-bold text-[9px] px-1.5 py-0.5 rounded uppercase tracking-wider shrink-0">
                  Verified GPS
                </span>
              </div>
            )}

            {/* Error banner when geocoding fails */}
            {errorMessage && (
              <div className="mt-1.5 p-2.5 bg-rose-50 border border-rose-300 rounded-lg text-xs text-rose-950 flex items-start gap-1.5 animate-in fade-in">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold block">{errorMessage}</span>
                  <span className="text-[11px] text-rose-700">
                    Travel times cannot be calculated until a verified location is selected.
                  </span>
                </div>
              </div>
            )}

            {/* Suggestions list when available: requires explicit user selection */}
            {suggestions.length > 0 && (
              <div className="mt-2 p-2.5 bg-neutral-50 border border-neutral-200 rounded-xl space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-bold text-neutral-800 flex items-center gap-1">
                    <MapPin className="w-3 h-3 text-blue-600" />
                    <span>Matching Locations ({suggestions.length})</span>
                  </span>
                  <span className="text-neutral-500 text-[10px]">Click to select</span>
                </div>

                <div className="space-y-1 max-h-40 overflow-y-auto">
                  {suggestions.map((s) => {
                    const isSelected = selectedPlaceId === s.placeId;
                    return (
                      <div
                        key={s.placeId}
                        onClick={() => handleSelectSuggestion(s)}
                        className={`p-2 rounded-lg border text-[11px] transition-all cursor-pointer flex items-center justify-between gap-2 ${
                          isSelected
                            ? 'bg-blue-50/90 border-blue-500 ring-1 ring-blue-500'
                            : 'bg-white hover:bg-neutral-100 border-neutral-200'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-bold text-neutral-900 truncate">{s.name}</span>
                            {s.matchesDestination ? (
                              <span className="bg-emerald-100 text-emerald-800 text-[9px] font-bold px-1 rounded">
                                ✓ In {destination}
                              </span>
                            ) : (
                              <span className="bg-amber-100 text-amber-900 text-[9px] font-medium px-1 rounded">
                                Outside destination
                              </span>
                            )}
                          </div>
                          <p className="text-[10px] text-neutral-500 truncate">{s.formattedAddress}</p>
                          <span className="text-[9px] font-mono text-neutral-400">
                            GPS: {s.lat.toFixed(4)}, {s.lng.toFixed(4)}
                          </span>
                        </div>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleSelectSuggestion(s);
                          }}
                          className={`px-2 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                            isSelected
                              ? 'bg-blue-600 text-white'
                              : 'bg-neutral-100 hover:bg-neutral-200 text-neutral-800'
                          }`}
                        >
                          {isSelected ? 'Selected' : 'Select'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <label className="font-semibold text-neutral-700 block">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as PlaceCategory)}
                className="w-full px-2.5 py-1.5 border border-neutral-300 rounded-lg bg-white"
              >
                <option value="attraction">Landmark / Sight</option>
                <option value="cafe">Café / Coffee</option>
                <option value="restaurant">Restaurant / Dining</option>
                <option value="museum">Museum / Gallery</option>
                <option value="viewpoint">Viewpoint</option>
                <option value="shopping">Shopping</option>
                <option value="park">Park / Nature</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="font-semibold text-neutral-700 block">Assign to Day</label>
              <select
                value={targetDay}
                onChange={(e) => setTargetDay(parseInt(e.target.value, 10))}
                className="w-full px-2.5 py-1.5 border border-neutral-300 rounded-lg bg-white font-bold"
              >
                {Array.from({ length: numDays }, (_, i) => i + 1).map((d) => (
                  <option key={d} value={d}>
                    Day {d}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Expected Visit Duration: Up to 11 hrs, Half Day, Full Day */}
          <div className="space-y-2 p-2.5 bg-neutral-50 rounded-xl border border-neutral-200/80">
            <div className="flex items-center justify-between">
              <label className="font-semibold text-neutral-800 flex items-center gap-1.5 text-xs">
                <Clock className="w-3.5 h-3.5 text-blue-600" />
                <span>Visit Duration</span>
              </label>
              <span className="font-mono text-xs font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded border border-blue-200">
                {formatDurationWithLabel(duration)}
              </span>
            </div>

            {/* Quick Presets */}
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-1">
              {[
                { mins: 30, label: '30m' },
                { mins: 60, label: '1h' },
                { mins: 120, label: '2h' },
                { mins: 240, label: '4h (Half Day)' },
                { mins: 480, label: '8h (Full Day)' },
                { mins: 660, label: '11h (All Day)' },
              ].map(({ mins, label }) => (
                <button
                  key={mins}
                  type="button"
                  onClick={() => setDuration(mins)}
                  className={`py-1 px-1 rounded-md text-[11px] font-semibold transition-all cursor-pointer text-center ${
                    duration === mins
                      ? 'bg-blue-600 text-white font-bold'
                      : 'bg-white hover:bg-neutral-100 text-neutral-700 border border-neutral-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* Dropdown with full options */}
            <select
              value={duration}
              onChange={(e) => setDuration(parseInt(e.target.value, 10))}
              className="w-full px-2.5 py-1.5 border border-neutral-300 rounded-lg bg-white text-xs font-medium"
            >
              <option value={30}>30 mins (Quick photo / coffee)</option>
              <option value={45}>45 mins</option>
              <option value={60}>1 hour (Standard stop)</option>
              <option value={90}>1.5 hours</option>
              <option value={120}>2 hours (Major visit)</option>
              <option value={180}>3 hours (Extended museum)</option>
              <option value={240}>4 hours (Half Day visit)</option>
              <option value={300}>5 hours</option>
              <option value={360}>6 hours</option>
              <option value={480}>8 hours (Full Day excursion)</option>
              <option value={600}>10 hours</option>
              <option value={660}>11 hours (All Day visit)</option>
            </select>

            {/* Slider */}
            <div className="pt-1">
              <input
                type="range"
                min="15"
                max="660"
                step="15"
                value={duration}
                onChange={(e) => setDuration(parseInt(e.target.value, 10))}
                className="w-full accent-blue-600 cursor-pointer h-1.5 bg-neutral-200 rounded-lg"
              />
            </div>
          </div>

          {/* Timing of Operations */}
          <div className="p-2.5 bg-neutral-50 rounded-xl border border-neutral-200/80 space-y-2">
            <div className="flex items-center justify-between">
              <label className="font-semibold text-neutral-800 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-neutral-600" />
                <span>Timing of Operations</span>
              </label>
              <span className="text-[10px] text-neutral-500 font-medium">
                {is24Hours ? 'Always open (24/7)' : 'Specific hours'}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-1.5 bg-neutral-200/60 p-1 rounded-lg">
              <button
                type="button"
                onClick={() => setIs24Hours(false)}
                className={`py-1.5 px-2 rounded-md font-bold text-center transition-all cursor-pointer ${
                  !is24Hours
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-neutral-600 hover:text-neutral-900'
                }`}
              >
                Timed Hours
              </button>
              <button
                type="button"
                onClick={() => setIs24Hours(true)}
                className={`py-1.5 px-2 rounded-md font-bold text-center transition-all cursor-pointer ${
                  is24Hours
                    ? 'bg-emerald-600 text-white shadow-2xs'
                    : 'text-neutral-600 hover:text-neutral-900'
                }`}
              >
                Open 24 Hours
              </button>
            </div>

            {!is24Hours ? (
              <div className="space-y-1.5 pt-0.5">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] font-medium text-neutral-500 block mb-0.5">
                      Opens At
                    </label>
                    <input
                      type="time"
                      value={openTime}
                      onChange={(e) => setOpenTime(e.target.value)}
                      className="w-full px-2 py-1 bg-white border border-neutral-300 rounded-md text-xs font-mono font-medium"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-medium text-neutral-500 block mb-0.5">
                      Closes At
                    </label>
                    <input
                      type="time"
                      value={closeTime}
                      onChange={(e) => setCloseTime(e.target.value)}
                      className="w-full px-2 py-1 bg-white border border-neutral-300 rounded-md text-xs font-mono font-medium"
                    />
                  </div>
                </div>
                {openTime && closeTime && timeToMinutes(closeTime) <= timeToMinutes(openTime) && (
                  <p className="text-[10px] text-indigo-800 bg-indigo-50 px-2 py-1 rounded border border-indigo-200 font-medium">
                    Overnight hours: closes at {formatTime12(closeTime)} the following calendar day.
                  </p>
                )}
              </div>
            ) : (
              <p className="text-[10px] text-emerald-700 bg-emerald-50 px-2 py-1 rounded border border-emerald-100 font-medium">
                ✨ Open 24/7 (parks, viewpoints, public landmarks, beaches).
              </p>
            )}
          </div>

          {/* What time do you want to start this destination? (Timing Logical) */}
          <div className="p-3 bg-sky-50/70 border border-sky-200 rounded-xl space-y-2.5">
            <div className="flex items-center justify-between">
              <label className="font-bold text-sky-950 flex items-center gap-1.5 text-xs">
                <Clock className="w-3.5 h-3.5 text-sky-700" />
                <span>What time do you want to start this destination?</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer text-[11px] text-sky-900 font-semibold select-none">
                <input
                  type="checkbox"
                  checked={hasSpecificStartTime}
                  onChange={(e) => setHasSpecificStartTime(e.target.checked)}
                  className="rounded text-sky-600 focus:ring-sky-500"
                />
                <span>Specific Start Time</span>
              </label>
            </div>

            {hasSpecificStartTime ? (
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <input
                    type="time"
                    value={desiredStartTime}
                    onChange={(e) => setDesiredStartTime(e.target.value)}
                    required
                    className="px-2.5 py-1.5 border border-sky-300 rounded-lg text-xs font-mono font-bold bg-white"
                  />

                  {/* Preset quick buttons */}
                  <div className="flex items-center gap-1 overflow-x-auto">
                    {PRESET_START_TIMES.map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setDesiredStartTime(t)}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-mono transition-colors cursor-pointer ${
                          desiredStartTime === t
                            ? 'bg-sky-700 text-white font-bold'
                            : 'bg-white hover:bg-sky-100 text-sky-900 border border-sky-200'
                        }`}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Hard-Fixed Timed Ticket / Commitment Checkbox */}
                <label className="flex items-center gap-2 cursor-pointer text-[11px] font-semibold text-sky-950 bg-white p-2 rounded-lg border border-sky-200">
                  <input
                    type="checkbox"
                    checked={isHardFixedEvent}
                    onChange={(e) => setIsHardFixedEvent(e.target.checked)}
                    className="rounded text-sky-600"
                  />
                  <Lock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  <span>Hard-fixed timed ticket, tour, or immovable reservation (never auto-move)</span>
                </label>

                {/* Before Arrival Impossibility Alert */}
                {isBeforeArrival && dayArrivalReadyTime && (
                  <div className="p-2.5 bg-rose-50 border border-rose-300 rounded-xl text-[11px] text-rose-950 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <div>
                      <strong className="block text-rose-900">
                        Impossible Timing: Starts Before Arrival Completes ({formatTime12(dayArrivalReadyTime)})
                      </strong>
                      <span>
                        Your arrival &amp; airport/station processing concludes at{' '}
                        <strong>{formatTime12(dayArrivalReadyTime)}</strong>. Choose a later start time or assign this spot to another day.
                      </span>
                    </div>
                  </div>
                )}

                {/* Before Hotel Check-In Notice */}
                {!isBeforeArrival && isBeforeCheckIn && dayCheckInTime && (
                  <div className="p-2.5 bg-sky-100/80 border border-sky-300 rounded-xl text-[11px] text-sky-950 flex items-start gap-2">
                    <Clock className="w-4 h-4 text-sky-700 shrink-0 mt-0.5" />
                    <div>
                      <strong className="block text-sky-950">
                        Pre-Check-In Activity (Earliest hotel check-in: {formatTime12(dayCheckInTime)})
                      </strong>
                      <span>
                        Check-in cannot happen before {formatTime12(dayCheckInTime)}. Fixed-time events or timed tickets stay at their scheduled start time, and unlocked hotel check-in automatically adjusts right afterward once you arrive at the hotel.
                      </span>
                    </div>
                  </div>
                )}

                {/* Transport Travel & Logical Timing Information */}
                {!isCheckInDay && !isBeforeArrival && hasValidCoords ? (
                  <div className="flex items-center gap-2 text-[11px] text-sky-900 bg-white p-2 rounded-lg border border-sky-200">
                    <Car className="w-3.5 h-3.5 text-sky-700 shrink-0" />
                    <span>
                      Transport travel from hotel takes ~<strong>{transportTravelMin} mins</strong> (
                      {effectiveDist.toFixed(1)} km). Hotel departure will adjust to{' '}
                      <strong>{formatTime12(neededDepartureTime)}</strong> to arrive for{' '}
                      {formatTime12(desiredStartTime)} start.
                    </span>
                  </div>
                ) : !isCheckInDay && !isBeforeArrival ? (
                  <div className="flex items-center gap-2 text-[11px] text-amber-900 bg-amber-50 p-2 rounded-lg border border-amber-200">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    <span>
                      Select a verified address to calculate accurate transport travel time from hotel.
                    </span>
                  </div>
                ) : null}

                {/* TIMING LOGICAL VALIDATION BANNER */}
                {isBeforeHotelDeparture && (
                  <div className="p-2.5 bg-amber-50 border border-amber-300 rounded-xl space-y-1.5 text-xs text-amber-950 shadow-2xs animate-in fade-in">
                    <div className="flex items-start gap-1.5">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <div className="flex-1 leading-relaxed text-[11px]">
                        <strong className="block text-amber-900 font-bold">
                          Departure of Hotel Adjusted for {formatTime12(desiredStartTime)} Start
                        </strong>
                        <span>
                          Starting at <strong>{formatTime12(desiredStartTime)}</strong> requires departing hotel at{' '}
                          <strong>{formatTime12(neededDepartureTime)}</strong> (taking into account {transportTravelMin} mins transport travel).
                        </span>
                      </div>
                    </div>

                    <div className="pt-1.5 border-t border-amber-200">
                      <label className="flex items-start gap-2 cursor-pointer text-[11px] text-neutral-800 font-semibold bg-white p-2 rounded-lg border border-amber-200 shadow-2xs">
                        <input
                          type="checkbox"
                          checked={autoAdvanceDeparture}
                          onChange={(e) => setAutoAdvanceDeparture(e.target.checked)}
                          className="mt-0.5 text-amber-600 rounded"
                        />
                        <span>
                          Adjust hotel departure on Day {targetDay} to{' '}
                          <strong className="text-amber-900 font-bold">
                            {formatTime12(neededDepartureTime)}
                          </strong>{' '}
                          taking into account {transportTravelMin}m transport travel to start at {formatTime12(desiredStartTime)}{' '}
                          (Timing Logical).
                        </span>
                      </label>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <p className="text-[11px] text-neutral-500">
                Flexible timing (AI and sequence will determine the best time to visit based on your route).
              </p>
            )}
          </div>

          <div className="pt-2 border-t border-neutral-100 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 text-neutral-600 hover:text-neutral-900 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!name.trim()}
              className="px-4 py-1.5 bg-slate-900 text-white font-bold rounded-lg cursor-pointer disabled:opacity-50"
            >
              Add to Day {targetDay}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
