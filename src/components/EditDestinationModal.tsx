import React, { useState } from 'react';
import { Place, PlaceCategory, Priority, GeocodeSuggestion } from '../types/itinerary';
import {
  formatDurationWithLabel,
  timeToMinutes,
  minutesToTime,
  formatTime12,
  haversineDistance,
  computeLegAlternatives,
  isValidCoordinate,
} from '../utils/geo';
import {
  MapPin,
  Search,
  Sparkles,
  X,
  Clock,
  Check,
  CheckCircle2,
  Tag,
  Coffee,
  Landmark,
  UtensilsCrossed,
  ShoppingBag,
  Eye,
  Building,
  Trees,
  Compass,
  AlertTriangle,
  Car,
  AlertCircle,
  Lock,
} from 'lucide-react';

interface EditDestinationModalProps {
  destination: string;
  place: Place;
  hotelDepartureTime?: string; // e.g. "09:30"
  dayCheckInTime?: string;
  dayArrivalReadyTime?: string;
  hotelLocation?: { name: string; lat: number; lng: number };
  onSave: (
    updatedPlace: Place,
    autoAdjustDeparture?: { day: number; newDepartureTime: string }
  ) => void;
  onClose: () => void;
}

const CATEGORIES: { id: PlaceCategory; label: string; icon: React.ReactNode }[] = [
  { id: 'attraction', label: 'Landmark', icon: <Landmark className="w-3.5 h-3.5" /> },
  { id: 'cafe', label: 'Café', icon: <Coffee className="w-3.5 h-3.5" /> },
  { id: 'restaurant', label: 'Restaurant', icon: <UtensilsCrossed className="w-3.5 h-3.5" /> },
  { id: 'museum', label: 'Museum', icon: <Building className="w-3.5 h-3.5" /> },
  { id: 'viewpoint', label: 'Viewpoint', icon: <Eye className="w-3.5 h-3.5" /> },
  { id: 'park', label: 'Park', icon: <Trees className="w-3.5 h-3.5" /> },
  { id: 'neighborhood', label: 'Neighborhood', icon: <Compass className="w-3.5 h-3.5" /> },
  { id: 'shopping', label: 'Shopping', icon: <ShoppingBag className="w-3.5 h-3.5" /> },
  { id: 'other', label: 'Other', icon: <Tag className="w-3.5 h-3.5" /> },
];

const PRESET_START_TIMES = ['07:00', '08:00', '09:30', '10:00', '11:30', '14:00', '18:00'];

export const EditDestinationModal: React.FC<EditDestinationModalProps> = ({
  destination,
  place,
  hotelDepartureTime = '09:30',
  dayCheckInTime,
  dayArrivalReadyTime,
  hotelLocation,
  onSave,
  onClose,
}) => {
  const [name, setName] = useState(place.name);
  const [category, setCategory] = useState<PlaceCategory>(place.category || 'attraction');
  const [address, setAddress] = useState(place.address || '');
  const [lat, setLat] = useState(place.lat);
  const [lng, setLng] = useState(place.lng);
  const [placeId, setPlaceId] = useState<string | undefined>(place.placeId);
  const [durationMin, setDurationMin] = useState(place.expectedDurationMin || 60);
  const [priority, setPriority] = useState<Priority>(place.priority || 'preferred');
  const [preferredTime, setPreferredTime] = useState<'morning' | 'afternoon' | 'evening' | 'anytime'>(
    place.preferredTimeOfDay || 'anytime'
  );

  // Desired Start Time (Timing Logical feature)
  const [hasDesiredStartTime, setHasDesiredStartTime] = useState(
    Boolean(place.hasSpecificStartTime || place.desiredStartTime || place.ticketTime)
  );
  const [desiredStartTime, setDesiredStartTime] = useState(
    place.desiredStartTime || place.ticketTime || '09:00'
  );

  // Timing of Operations: Timed Hours vs 24 Hours Open
  const [is24Hours, setIs24Hours] = useState<boolean>(
    Boolean(place.isOpen24Hours || place.openHours?.is24Hours)
  );
  const [openTime, setOpenTime] = useState<string>(
    place.openHours && !place.openHours.is24Hours ? place.openHours.open : '09:00'
  );
  const [closeTime, setCloseTime] = useState<string>(
    place.openHours && !place.openHours.is24Hours ? place.openHours.close : '21:00'
  );

  const [hasTimedTicket, setHasTimedTicket] = useState(
    Boolean(place.timedEntryTicket || place.constraintType === 'hard_fixed')
  );
  const [highlights, setHighlights] = useState(place.highlights || '');
  const [isSearching, setIsSearching] = useState(false);
  const [suggestions, setSuggestions] = useState<GeocodeSuggestion[]>([]);
  const [selectedPlaceId, setSelectedPlaceId] = useState<string | null>(place.placeId || null);
  const [isVerifiedGPS, setIsVerifiedGPS] = useState<boolean>(isValidCoordinate(place.lat, place.lng));
  const [searchFeedback, setSearchFeedback] = useState<string | null>(
    isValidCoordinate(place.lat, place.lng)
      ? `Verified GPS: ${place.lat.toFixed(5)}, ${place.lng.toFixed(5)}`
      : null
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Validate both hotel and destination coordinates before calculating distances
  const hasValidCoords =
    isValidCoordinate(hotelLocation?.lat, hotelLocation?.lng) &&
    isValidCoordinate(lat, lng);

  let rawDist = -1;
  let transportTravelMin = 0;
  let effectiveDist = 0;

  if (hasValidCoords) {
    rawDist = haversineDistance(
      hotelLocation!.lat,
      hotelLocation!.lng,
      lat,
      lng
    );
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

  // Check timing logical precedence between hotel departure, check-in & arrival
  const currentDepartureMin = timeToMinutes(hotelDepartureTime);
  const chosenStartMin = timeToMinutes(desiredStartTime);
  const isCheckInDay = Boolean(dayCheckInTime);
  const isBeforeCheckIn =
    hasDesiredStartTime && isCheckInDay && chosenStartMin < timeToMinutes(dayCheckInTime!);
  const isBeforeArrival =
    hasDesiredStartTime &&
    Boolean(dayArrivalReadyTime) &&
    chosenStartMin < timeToMinutes(dayArrivalReadyTime!);
  const isBeforeHotelDeparture =
    hasDesiredStartTime && !isCheckInDay && !isBeforeArrival && chosenStartMin < currentDepartureMin;

  // Auto-calculated hotel departure adjusted taking exact transport travel time into account
  const neededDepartureMin = Math.max(0, chosenStartMin - transportTravelMin);
  const neededDepartureTime = minutesToTime(neededDepartureMin);

  const [autoAdvanceDeparture, setAutoAdvanceDeparture] = useState(true);

  // Address lookup via geocoding service constrained to destination
  const handleLookupAddress = async () => {
    if (!name.trim()) return;
    setIsSearching(true);
    setSearchFeedback(null);
    setErrorMessage(null);
    setSuggestions([]);

    try {
      const res = await fetch('/api/agent/geocode-suggestions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: name.trim(),
          address: address.trim(),
          destination,
        }),
      });

      const data = await res.json();
      if (data.found && Array.isArray(data.suggestions) && data.suggestions.length > 0) {
        setSuggestions(data.suggestions);
      } else {
        setSuggestions([]);
        setLat(0);
        setLng(0);
        setPlaceId(undefined);
        setIsVerifiedGPS(false);
        setErrorMessage('Location not found — please select a valid address');
      }
    } catch (err) {
      console.error(err);
      setSuggestions([]);
      setLat(0);
      setLng(0);
      setIsVerifiedGPS(false);
      setErrorMessage('Location not found — please select a valid address');
    } finally {
      setIsSearching(false);
    }
  };

  const handleSelectSuggestion = (s: GeocodeSuggestion) => {
    setName(s.name);
    setAddress(s.formattedAddress);
    setLat(s.lat);
    setLng(s.lng);
    setPlaceId(s.placeId);
    setSelectedPlaceId(s.placeId);

    if (s.matchesDestination) {
      setIsVerifiedGPS(true);
      setSearchFeedback(`Verified GPS: ${s.lat.toFixed(5)}, ${s.lng.toFixed(5)}`);
      setErrorMessage(null);
    } else {
      setIsVerifiedGPS(false);
      setSearchFeedback(null);
      setErrorMessage(
        `Selected location is outside "${destination}". Please select a location within your trip destination.`
      );
    }

    if (s.category && CATEGORIES.some((c) => c.id === s.category)) {
      setCategory(s.category as PlaceCategory);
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

    const nextBeforeCheckIn =
      dayCheckInTime && hasDesiredStartTime
        ? timeToMinutes(desiredStartTime) < timeToMinutes(dayCheckInTime)
        : place.beforeCheckIn;

    const updated: Place = {
      ...place,
      name: name.trim(),
      category,
      address: address.trim() || `${name.trim()}, ${destination}`,
      lat: typeof lat === 'number' && !isNaN(lat) ? lat : 0,
      lng: typeof lng === 'number' && !isNaN(lng) ? lng : 0,
      placeId: placeId,
      expectedDurationMin: durationMin,
      priority,
      preferredTimeOfDay: preferredTime,
      isOpen24Hours: is24Hours,
      openHours: is24Hours
        ? { open: '00:00', close: '23:59', is24Hours: true }
        : { open: openTime, close: closeTime, is24Hours: false },
      hasSpecificStartTime: hasDesiredStartTime,
      desiredStartTime: hasDesiredStartTime ? desiredStartTime : undefined,
      constraintType: hasTimedTicket ? 'hard_fixed' : 'user_planned',
      timedEntryTicket: hasTimedTicket,
      ticketTime: hasDesiredStartTime && hasTimedTicket ? desiredStartTime : hasTimedTicket ? place.ticketTime || desiredStartTime : undefined,
      highlights: highlights.trim() || undefined,
      verification: isVerifiedGPS ? 'verified' : 'unverified',
      beforeCheckIn: nextBeforeCheckIn,
    };

    const autoAdjust =
      isBeforeHotelDeparture && autoAdvanceDeparture && place.assignedDay && hasValidCoords
        ? {
            day: place.assignedDay,
            newDepartureTime: neededDepartureTime,
          }
        : undefined;

    onSave(updated, autoAdjust);
  };

  return (
    <div className="fixed inset-0 z-50 bg-neutral-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white border border-neutral-200 rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150 my-6">
        {/* Header */}
        <div className="p-5 border-b border-neutral-100 flex items-center justify-between bg-neutral-50/50">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-slate-900 flex items-center justify-center text-white">
              <MapPin className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-extrabold text-base text-neutral-950">
                Edit Destination Details
              </h3>
              <p className="text-xs text-neutral-500">
                Customize timing, desired start time, and visit preferences
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-neutral-400 hover:text-neutral-700 rounded-lg hover:bg-neutral-100 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4 max-h-[80vh] overflow-y-auto text-xs">
          {/* Destination Name + Online Search */}
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-neutral-700">
              Place / Destination Name
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setIsVerifiedGPS(false);
                  setSearchFeedback(null);
                  setErrorMessage(null);
                }}
                placeholder="e.g. Road to Hana, Sagrada Família, Park Güell"
                required
                className="flex-1 px-3 py-2 border border-neutral-300 rounded-xl text-xs font-medium focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
              <button
                type="button"
                onClick={handleLookupAddress}
                disabled={isSearching || !name.trim()}
                className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold text-xs transition-colors flex items-center gap-1.5 shrink-0 disabled:opacity-50 cursor-pointer shadow-xs"
              >
                {isSearching ? (
                  <Sparkles className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Search className="w-3.5 h-3.5" />
                )}
                <span>Lookup Address</span>
              </button>
            </div>

            {/* Verified GPS Pill (only after successful selection) */}
            {isVerifiedGPS && lat !== 0 && searchFeedback && (
              <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center justify-between text-xs text-emerald-950 mt-2">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <div>
                    <span className="font-bold block">{searchFeedback}</span>
                    <span className="text-[11px] text-emerald-700 font-mono">
                      {placeId ? `Place ID: ${placeId}` : 'Verified Location'}
                    </span>
                  </div>
                </div>
                <span className="bg-emerald-100 text-emerald-900 font-bold px-2 py-0.5 rounded text-[10px] uppercase tracking-wider">
                  Verified GPS
                </span>
              </div>
            )}

            {/* Error Message when geocoding fails */}
            {errorMessage && (
              <div className="p-3 bg-rose-50 border border-rose-300 rounded-xl text-xs text-rose-950 flex items-start gap-2 mt-2 animate-in fade-in">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold block">{errorMessage}</span>
                  <span className="text-[11px] text-rose-700">
                    Travel times will not be calculated until a verified location is selected.
                  </span>
                </div>
              </div>
            )}

            {/* Suggestions List: user must explicitly select the correct result */}
            {suggestions.length > 0 && (
              <div className="mt-2.5 p-3 bg-neutral-50 border border-neutral-200 rounded-xl space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-neutral-800 flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-blue-600" />
                    <span>Matching Location Suggestions ({suggestions.length})</span>
                  </span>
                  <span className="text-[10px] text-neutral-500 font-medium">
                    Click to select correct location
                  </span>
                </div>

                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                  {suggestions.map((s) => {
                    const isSelected = selectedPlaceId === s.placeId;
                    return (
                      <div
                        key={s.placeId}
                        onClick={() => handleSelectSuggestion(s)}
                        className={`p-2.5 rounded-xl border text-xs transition-all cursor-pointer flex items-start justify-between gap-3 ${
                          isSelected
                            ? 'bg-blue-50/80 border-blue-500 ring-1 ring-blue-500 shadow-xs'
                            : 'bg-white hover:bg-neutral-100 border-neutral-200'
                        }`}
                      >
                        <div className="space-y-1 flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-bold text-neutral-900">{s.name}</span>
                            {s.matchesDestination ? (
                              <span className="bg-emerald-100 text-emerald-800 text-[10px] font-bold px-1.5 py-0.2 rounded">
                                ✓ In {destination}
                              </span>
                            ) : (
                              <span className="bg-amber-100 text-amber-900 text-[10px] font-semibold px-1.5 py-0.2 rounded">
                                Outside destination
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-neutral-600 line-clamp-1">
                            {s.formattedAddress}
                          </p>
                          <span className="text-[10px] font-mono text-neutral-500 block">
                            GPS: {s.lat.toFixed(5)}, {s.lng.toFixed(5)} · ID: {s.placeId}
                          </span>
                        </div>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleSelectSuggestion(s);
                          }}
                          className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all shrink-0 cursor-pointer ${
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

          {/* Category */}
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-neutral-700">Category</label>
            <div className="flex flex-wrap gap-1.5">
              {CATEGORIES.map((c) => {
                const isSelected = category === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setCategory(c.id)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors flex items-center gap-1.5 cursor-pointer ${
                      isSelected
                        ? 'bg-slate-900 text-white font-bold'
                        : 'bg-neutral-100 hover:bg-neutral-200 text-neutral-700'
                    }`}
                  >
                    {c.icon}
                    <span>{c.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Address */}
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-neutral-700">
              Address / Location
            </label>
            <input
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="e.g. Hana Hwy, Paia, HI 96779"
              className="w-full px-3 py-2 border border-neutral-300 rounded-xl text-xs font-medium focus:outline-none focus:ring-2 focus:ring-slate-900"
            />
          </div>

          {/* SECTION: Desired Start Time & Timing Logic (Road to Hana at 7am vs 9:30am hotel departure) */}
          <div className="p-3.5 bg-sky-50/70 border-2 border-sky-200 rounded-2xl space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-sky-950 flex items-center gap-1.5">
                <Clock className="w-4 h-4 text-sky-700" />
                <span>What time do you want to start this destination?</span>
              </label>
              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  checked={hasDesiredStartTime}
                  onChange={(e) => setHasDesiredStartTime(e.target.checked)}
                  className="sr-only peer"
                />
                <div className="w-8 h-4.5 bg-neutral-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-neutral-300 after:border after:rounded-full after:h-3.5 after:w-3.5 after:transition-all peer-checked:bg-sky-600"></div>
              </label>
            </div>

            {hasDesiredStartTime ? (
              <div className="space-y-3 pt-1">
                <p className="text-[11px] text-sky-900 leading-relaxed">
                  Specify your target visit start time (e.g. 7:00 AM for early excursion, or booked entry):
                </p>

                <div className="flex items-center gap-2">
                  <input
                    type="time"
                    value={desiredStartTime}
                    onChange={(e) => setDesiredStartTime(e.target.value)}
                    required
                    className="px-3 py-2 border border-sky-300 rounded-xl text-xs font-mono font-bold bg-white"
                  />

                  {/* Quick Preset Buttons */}
                  <div className="flex items-center gap-1 overflow-x-auto">
                    {PRESET_START_TIMES.map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setDesiredStartTime(t)}
                        className={`px-2 py-1 rounded-md text-[11px] font-mono transition-colors cursor-pointer ${
                          desiredStartTime === t
                            ? 'bg-sky-700 text-white font-bold'
                            : 'bg-white hover:bg-sky-100 text-sky-950 border border-sky-200'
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
                    checked={hasTimedTicket}
                    onChange={(e) => setHasTimedTicket(e.target.checked)}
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
                        <strong>{formatTime12(dayArrivalReadyTime)}</strong>. Choose another start time or move this event to another day.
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
                        Pre-Check-In Event (Earliest hotel check-in: {formatTime12(dayCheckInTime)})
                      </strong>
                      <span>
                        Check-in cannot happen before {formatTime12(dayCheckInTime)}. Fixed-time events or timed tickets remain at their ticket time, and unlocked hotel check-in automatically shifts afterward once you reach the hotel.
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
                  <div className="p-3 bg-amber-50 border border-amber-300 rounded-xl space-y-2 text-xs text-amber-950 shadow-2xs animate-in fade-in">
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <div className="flex-1 leading-relaxed">
                        <strong className="block text-amber-900 font-bold">
                          Departure of Hotel Adjusted for {formatTime12(desiredStartTime)} Start
                        </strong>
                        <span>
                          Starting at <strong>{formatTime12(desiredStartTime)}</strong> requires departing the hotel
                          at <strong>{formatTime12(neededDepartureTime)}</strong> (taking into account {transportTravelMin} mins for transport travel).
                        </span>
                      </div>
                    </div>

                    <div className="pt-2 border-t border-amber-200">
                      <label className="flex items-start gap-2 cursor-pointer text-[11px] text-neutral-800 font-semibold bg-white p-2 rounded-lg border border-amber-200 shadow-2xs">
                        <input
                          type="checkbox"
                          checked={autoAdvanceDeparture}
                          onChange={(e) => setAutoAdvanceDeparture(e.target.checked)}
                          className="mt-0.5 text-amber-600 rounded"
                        />
                        <span>
                          Adjust hotel departure on Day {place.assignedDay || 1} to{' '}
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

          {/* Visit Duration (30m to 11 hrs, half day, full day) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-neutral-700">Visit Duration</label>
              <span className="font-mono text-xs font-bold text-neutral-900 bg-neutral-100 px-2 py-0.5 rounded">
                {formatDurationWithLabel(durationMin)} ({durationMin} min)
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {[
                { label: '30m', val: 30 },
                { label: '1 hr', val: 60 },
                { label: '1.5 hrs', val: 90 },
                { label: '2 hrs', val: 120 },
                { label: '3 hrs', val: 180 },
                { label: 'Half Day (4h)', val: 240 },
                { label: '6 hrs', val: 360 },
                { label: 'Full Day (8h)', val: 480 },
                { label: '11 hrs', val: 660 },
              ].map((d) => (
                <button
                  key={d.val}
                  type="button"
                  onClick={() => setDurationMin(d.val)}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer transition-all ${
                    durationMin === d.val
                      ? 'bg-slate-900 text-white font-bold'
                      : 'bg-neutral-100 hover:bg-neutral-200 text-neutral-700'
                  }`}
                >
                  {d.label}
                </button>
              ))}
            </div>
          </div>

          {/* Timing of Operations: Timed vs 24 Hours Open */}
          <div className="p-3.5 bg-neutral-50 rounded-xl border border-neutral-200/80 space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-neutral-800 flex items-center gap-1.5">
                <Clock className="w-4 h-4 text-slate-800" />
                <span>Operating Hours</span>
              </label>
              <span className="text-[10px] text-neutral-500 font-medium">
                {is24Hours ? 'Always accessible' : 'Restricted operating hours'}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 bg-neutral-200/60 p-1 rounded-xl">
              <button
                type="button"
                onClick={() => setIs24Hours(false)}
                className={`py-2 px-3 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                  !is24Hours
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-neutral-600 hover:text-neutral-900'
                }`}
              >
                <Clock className="w-3.5 h-3.5 text-blue-600" />
                <span>Timed Hours</span>
              </button>

              <button
                type="button"
                onClick={() => setIs24Hours(true)}
                className={`py-2 px-3 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                  is24Hours
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-neutral-600 hover:text-neutral-900'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5 text-emerald-200" />
                <span>Open 24 Hours (24/7)</span>
              </button>
            </div>

            {!is24Hours ? (
              <div className="space-y-2 pt-1">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-[10px] font-bold uppercase tracking-wider text-neutral-500 block mb-1">
                      Opens At
                    </label>
                    <input
                      type="time"
                      value={openTime}
                      onChange={(e) => setOpenTime(e.target.value)}
                      className="w-full px-2.5 py-1.5 bg-white border border-neutral-300 rounded-lg text-xs font-mono font-medium focus:ring-1 focus:ring-slate-900"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold uppercase tracking-wider text-neutral-500 block mb-1">
                      Closes At
                    </label>
                    <input
                      type="time"
                      value={closeTime}
                      onChange={(e) => setCloseTime(e.target.value)}
                      className="w-full px-2.5 py-1.5 bg-white border border-neutral-300 rounded-lg text-xs font-mono font-medium focus:ring-1 focus:ring-slate-900"
                    />
                  </div>
                </div>
                {openTime && closeTime && timeToMinutes(closeTime) <= timeToMinutes(openTime) && (
                  <p className="text-[11px] text-indigo-900 bg-indigo-50 px-2.5 py-1.5 rounded-lg border border-indigo-200 font-medium">
                    Overnight schedule: closes at {formatTime12(closeTime)} the following calendar day.
                  </p>
                )}
              </div>
            ) : (
              <div className="p-2 bg-emerald-50 border border-emerald-200 rounded-lg text-[11px] text-emerald-900 flex items-center gap-2">
                <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span>Open 24/7 (parks, beaches, viewpoints). No closing conflicts will occur.</span>
              </div>
            )}
          </div>

          {/* Form Actions */}
          <div className="pt-3 border-t border-neutral-100 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 border border-neutral-300 hover:bg-neutral-50 text-neutral-700 font-semibold text-xs rounded-xl transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs rounded-xl shadow-xs transition-colors cursor-pointer"
            >
              Save Destination
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
