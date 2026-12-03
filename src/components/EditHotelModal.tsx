import React, { useState } from 'react';
import { LocationPoint, GeocodeSuggestion } from '../types/itinerary';
import { Building, Search, Sparkles, X, Clock, Check, Coffee, AlertCircle, CheckCircle2, MapPin } from 'lucide-react';
import { formatDuration, formatTime12, isValidCoordinate, timeToMinutes } from '../utils/geo';

export interface HotelTimingConfig {
  checkInDate: string;
  earliestCheckInTime: string;
  latestCheckInTime?: string;
  plannedCheckInTime?: string;
  checkInTime: string;
  checkInDurationMin: number;
  checkInIsUserLocked: boolean;
  isExactCheckInAppointment: boolean;
  earlyCheckInConfirmed: boolean;
  acceptsEarlyLuggageStorage: boolean;
  day1ExplorePreference: 'direct_to_hotel' | 'explore_before_checkin';
  checkOutTime: string;
  freshenUpDurationMin: number;
  hasCheckInOnDay1: boolean;
  enableHotelBreak: boolean;
  hotelBreakStartTime: string;
  hotelBreakDurationMin: number;
}

interface EditHotelModalProps {
  destination: string;
  hotel: LocationPoint;
  startDate?: string;
  dailyStartTime: string;
  dailyEndTime?: string;
  checkInDate?: string;
  checkInTime?: string;
  earliestCheckInTime?: string;
  latestCheckInTime?: string;
  plannedCheckInTime?: string;
  checkInDurationMin?: number;
  checkInIsUserLocked?: boolean;
  isExactCheckInAppointment?: boolean;
  earlyCheckInConfirmed?: boolean;
  acceptsEarlyLuggageStorage?: boolean;
  day1ExplorePreference?: 'direct_to_hotel' | 'explore_before_checkin';
  checkOutTime?: string;
  freshenUpDurationMin?: number;
  hasCheckInOnDay1?: boolean;
  enableHotelBreak?: boolean;
  hotelBreakStartTime?: string;
  hotelBreakDurationMin?: number;
  onSave: (
    updatedHotel: LocationPoint,
    startTime: string,
    endTime: string,
    hotelTiming?: HotelTimingConfig
  ) => void;
  onClose: () => void;
}

const FRESHEN_UP_PRESETS = [
  { label: '1 hr', value: 60 },
  { label: '1.5 hrs', value: 90 },
  { label: '2 hrs', value: 120 },
  { label: '2.5 hrs', value: 150 },
  { label: '3 hrs', value: 180 },
  { label: '4 hrs', value: 240 },
  { label: '5 hrs', value: 300 },
];

const CHECKIN_TIME_PRESETS = ['13:00', '14:00', '15:00', '16:00', '17:00'];
const CHECKIN_DURATION_PRESETS = [10, 15, 20, 30];

export const EditHotelModal: React.FC<EditHotelModalProps> = ({
  destination,
  hotel,
  startDate,
  dailyStartTime,
  dailyEndTime,
  checkInDate: initCheckInDate,
  checkInTime: initCheckInTime = '15:00',
  earliestCheckInTime: initEarliestCheckIn,
  latestCheckInTime: initLatestCheckIn,
  plannedCheckInTime: initPlannedCheckIn,
  checkInDurationMin: initCheckInDurationMin = 15,
  checkInIsUserLocked: initCheckInIsUserLocked,
  isExactCheckInAppointment: initExactAppt = false,
  earlyCheckInConfirmed: initEarlyConfirmed = false,
  acceptsEarlyLuggageStorage: initEarlyBagDrop = false,
  day1ExplorePreference: initExplorePref = 'direct_to_hotel',
  checkOutTime: initCheckOutTime = '11:00',
  freshenUpDurationMin: initFreshenUp = 120,
  hasCheckInOnDay1: initHasCheckIn = true,
  enableHotelBreak: initEnableBreak = false,
  hotelBreakStartTime: initBreakStart = '14:30',
  hotelBreakDurationMin: initBreakDur = 90,
  onSave,
  onClose,
}) => {
  const [name, setName] = useState(hotel.name);
  const [address, setAddress] = useState(hotel.address);
  const [lat, setLat] = useState(hotel.lat);
  const [lng, setLng] = useState(hotel.lng);
  const [placeId, setPlaceId] = useState<string | undefined>(hotel.placeId);
  const [startTime, setStartTime] = useState(dailyStartTime || '09:00');
  const [endTime, setEndTime] = useState(dailyEndTime || '21:30');

  // Hotel check-in details & constraints
  const [checkInDate, setCheckInDate] = useState(initCheckInDate || startDate || new Date().toISOString().split('T')[0]);
  const [earliestCheckInTime, setEarliestCheckInTime] = useState(initEarliestCheckIn || initCheckInTime || '15:00');
  const [latestCheckInTime, setLatestCheckInTime] = useState(initLatestCheckIn || '');
  const [plannedCheckInTime, setPlannedCheckInTime] = useState(initPlannedCheckIn || '');
  const [checkInDurationMin, setCheckInDurationMin] = useState(Math.max(5, initCheckInDurationMin || 15));
  const [checkInIsUserLocked, setCheckInIsUserLocked] = useState(
    Boolean(initCheckInIsUserLocked ?? initExactAppt)
  );
  const [earlyCheckInConfirmed, setEarlyCheckInConfirmed] = useState(initEarlyConfirmed);
  const [acceptsEarlyLuggageStorage, setAcceptsEarlyLuggageStorage] = useState(initEarlyBagDrop);
  const [day1ExplorePreference, setDay1ExplorePreference] = useState<'direct_to_hotel' | 'explore_before_checkin'>(initExplorePref);
  const [checkOutTime, setCheckOutTime] = useState(initCheckOutTime);
  const [freshenUpDurationMin, setFreshenUpDurationMin] = useState(initFreshenUp);
  const [hasCheckInOnDay1, setHasCheckInOnDay1] = useState(initHasCheckIn);

  // Hotel break settings
  const [enableHotelBreak, setEnableHotelBreak] = useState(initEnableBreak);
  const [hotelBreakStartTime, setHotelBreakStartTime] = useState(initBreakStart);
  const [hotelBreakDurationMin, setHotelBreakDurationMin] = useState(initBreakDur);

  const [isSearching, setIsSearching] = useState(false);
  const [suggestions, setSuggestions] = useState<GeocodeSuggestion[]>([]);
  const [selectedPlaceId, setSelectedPlaceId] = useState<string | null>(hotel.placeId || null);
  const [isVerifiedGPS, setIsVerifiedGPS] = useState<boolean>(isValidCoordinate(hotel.lat, hotel.lng));
  const [lookupFeedback, setLookupFeedback] = useState<string | null>(
    isValidCoordinate(hotel.lat, hotel.lng)
      ? `Verified GPS: ${hotel.lat.toFixed(5)}, ${hotel.lng.toFixed(5)}`
      : null
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Look up hotel suggestions constrained to destination
  const handleLookupAddress = async () => {
    if (!name.trim()) return;
    setIsSearching(true);
    setLookupFeedback(null);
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
        // Do not auto-verify: require the user to select the correct result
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

  const handleSelectSuggestion = (suggestion: GeocodeSuggestion) => {
    setName(suggestion.name);
    setAddress(suggestion.formattedAddress);
    setLat(suggestion.lat);
    setLng(suggestion.lng);
    setPlaceId(suggestion.placeId);
    setSelectedPlaceId(suggestion.placeId);

    if (suggestion.matchesDestination) {
      setIsVerifiedGPS(true);
      setLookupFeedback(`Verified GPS: ${suggestion.lat.toFixed(5)}, ${suggestion.lng.toFixed(5)}`);
      setErrorMessage(null);
    } else {
      setIsVerifiedGPS(false);
      setLookupFeedback(null);
      setErrorMessage(
        `Selected location is outside "${destination}". Please select a location within your trip destination.`
      );
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    const updated: LocationPoint = {
      name: name.trim(),
      address: address.trim() || `${name.trim()}, ${destination}`,
      lat: typeof lat === 'number' && !isNaN(lat) ? lat : 0,
      lng: typeof lng === 'number' && !isNaN(lng) ? lng : 0,
      placeId: placeId,
      useHotel: true,
    };

    // Enforce earliest permitted check-in unless explicitly confirmed
    const trimmedPlanned = plannedCheckInTime.trim();
    const safePlannedCheckIn =
      trimmedPlanned &&
      !earlyCheckInConfirmed &&
      timeToMinutes(trimmedPlanned) < timeToMinutes(earliestCheckInTime)
        ? earliestCheckInTime
        : trimmedPlanned || undefined;
    const trimmedLatest = latestCheckInTime.trim() || undefined;

    onSave(updated, startTime, endTime, {
      checkInDate,
      earliestCheckInTime,
      latestCheckInTime: trimmedLatest,
      plannedCheckInTime: safePlannedCheckIn,
      checkInTime: earliestCheckInTime,
      checkInDurationMin: Math.max(5, checkInDurationMin || 15),
      checkInIsUserLocked,
      isExactCheckInAppointment: checkInIsUserLocked,
      earlyCheckInConfirmed,
      acceptsEarlyLuggageStorage,
      day1ExplorePreference,
      checkOutTime,
      freshenUpDurationMin,
      hasCheckInOnDay1,
      enableHotelBreak,
      hotelBreakStartTime,
      hotelBreakDurationMin,
    });
  };

  return (
    <div className="fixed inset-0 z-50 bg-neutral-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white border border-neutral-200 rounded-2xl w-full max-w-xl shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150 my-6">
        {/* Header */}
        <div className="p-5 border-b border-neutral-100 flex items-center justify-between bg-neutral-50/70">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-100 flex items-center justify-center text-blue-700">
              <Building className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-extrabold text-base text-neutral-950">
                Edit Hotel Base & Timing Options
              </h3>
              <p className="text-xs text-neutral-500">
                Manage hotel address, check-in, freshen up, and daily operating window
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
        <form onSubmit={handleSave} className="p-6 space-y-5 max-h-[80vh] overflow-y-auto">
          {/* Section 1: Hotel Identification & Address */}
          <div className="space-y-3">
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-neutral-700">
                Hotel or Accommodation Name
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Hotel Arts Barcelona, W Barcelona"
                  required
                  className="flex-1 px-3 py-2 border border-neutral-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
                />
                <button
                  type="button"
                  onClick={handleLookupAddress}
                  disabled={isSearching || !name.trim()}
                  className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shrink-0 disabled:opacity-50 cursor-pointer shadow-xs"
                >
                  {isSearching ? (
                    <Sparkles className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Search className="w-3.5 h-3.5" />
                  )}
                  <span>Lookup Address</span>
                </button>
              </div>

              {/* Verified GPS Pill (only displayed after selection of a valid geocoding result matching destination) */}
              {isVerifiedGPS && lookupFeedback && (
                <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center justify-between text-xs text-emerald-950 mt-2">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <div>
                      <span className="font-bold block">{lookupFeedback}</span>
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
                <div className="mt-3 p-3 bg-neutral-50 border border-neutral-200 rounded-xl space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-neutral-800 flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-blue-600" />
                      <span>Matching Location Suggestions ({suggestions.length})</span>
                    </span>
                    <span className="text-[10px] text-neutral-500 font-medium">
                      Select the correct result below
                    </span>
                  </div>

                  <div className="space-y-1.5 max-h-48 overflow-y-auto">
                    {suggestions.map((s: GeocodeSuggestion) => {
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

            {/* Address */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-neutral-700">
                Hotel Full Address
              </label>
              <input
                type="text"
                value={address}
                onChange={(e) => {
                  setAddress(e.target.value);
                  setIsVerifiedGPS(false);
                  setLookupFeedback(null);
                }}
                placeholder="e.g. Marina 19-21, 08005 Barcelona, Spain"
                className="w-full px-3 py-2 border border-neutral-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
              />
            </div>
          </div>

          {/* Section 2: Hotel Check-In Details, Constraints & Freshen-Up Window */}
          <div className="bg-sky-50/60 border border-sky-200 rounded-2xl p-4 space-y-3.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="text-base">🏨</span>
                <div>
                  <h4 className="text-xs font-bold text-sky-950">
                    Hotel Check-In Constraints & Freshen-Up
                  </h4>
                  <p className="text-[11px] text-sky-800">
                    Check-in is treated as a real constraint — never moved silently before permitted hours
                  </p>
                </div>
              </div>

              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  checked={hasCheckInOnDay1}
                  onChange={(e) => setHasCheckInOnDay1(e.target.checked)}
                  className="sr-only peer"
                />
                <div className="w-9 h-5 bg-neutral-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-neutral-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-sky-600"></div>
              </label>
            </div>

            {hasCheckInOnDay1 && (
              <div className="space-y-3.5 pt-2 border-t border-sky-200/80">
                {/* Check-In Date & Check-Out Time */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-semibold text-neutral-800 block mb-1">
                      What is your hotel check-in date?
                    </label>
                    <input
                      type="date"
                      value={checkInDate}
                      onChange={(e) => setCheckInDate(e.target.value)}
                      className="w-full px-3 py-1.5 border border-sky-300 rounded-xl text-xs font-mono font-bold bg-white"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-neutral-800 block mb-1">
                      Hotel Checkout Deadline (Latest Permitted)
                    </label>
                    <input
                      type="time"
                      value={checkOutTime}
                      onChange={(e) => setCheckOutTime(e.target.value)}
                      className="w-full px-3 py-1.5 border border-sky-300 rounded-xl text-xs font-mono font-bold bg-white"
                    />
                    <span className="text-[10px] text-neutral-500 block mt-0.5">
                      Latest permitted hotel checkout (auto-adjusted earlier for early departures)
                    </span>
                  </div>
                </div>

                {/* Earliest Permitted Check-In Time */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-semibold text-neutral-800 flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-sky-700" />
                      <span>Hotel's Earliest Permitted Check-In Time</span>
                    </label>
                    <span className="text-xs font-mono font-bold text-sky-900 bg-sky-100 px-2 py-0.5 rounded">
                      From {formatTime12(earliestCheckInTime)}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <input
                      type="time"
                      value={earliestCheckInTime}
                      onChange={(e) => {
                        const val = e.target.value;
                        setEarliestCheckInTime(val);
                        if (
                          plannedCheckInTime &&
                          !earlyCheckInConfirmed &&
                          timeToMinutes(plannedCheckInTime) < timeToMinutes(val)
                        ) {
                          setPlannedCheckInTime(val);
                        }
                      }}
                      className="px-3 py-1.5 border border-sky-300 rounded-xl text-xs font-mono font-bold bg-white"
                    />

                    <div className="flex items-center gap-1 overflow-x-auto">
                      {CHECKIN_TIME_PRESETS.map((t) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => {
                            setEarliestCheckInTime(t);
                            if (
                              plannedCheckInTime &&
                              !earlyCheckInConfirmed &&
                              timeToMinutes(plannedCheckInTime) < timeToMinutes(t)
                            ) {
                              setPlannedCheckInTime(t);
                            }
                          }}
                          className={`px-2 py-1 rounded-md text-[11px] font-mono transition-colors cursor-pointer ${
                            earliestCheckInTime === t
                              ? 'bg-sky-600 text-white font-bold'
                              : 'bg-white hover:bg-sky-100 text-neutral-700 border border-sky-200'
                          }`}
                        >
                          {formatTime12(t)}
                        </button>
                      ))}
                    </div>
                  </div>
                  <span className="text-[10px] text-sky-800 block mt-1">
                    Check-in is available FROM this time onward — unlocked schedules automatically adjust later if an earlier timed activity finishes past {formatTime12(earliestCheckInTime)}.
                  </span>
                </div>

                {/* Optional Latest Permitted Check-In Deadline & Check-In Duration */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-semibold text-neutral-800">
                        Latest Check-In Deadline (Optional)
                      </label>
                      {latestCheckInTime && (
                        <button
                          type="button"
                          onClick={() => setLatestCheckInTime('')}
                          className="text-[10px] font-semibold text-sky-700 hover:underline cursor-pointer"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                    <input
                      type="time"
                      value={latestCheckInTime}
                      onChange={(e) => setLatestCheckInTime(e.target.value)}
                      className="w-full px-3 py-1.5 border border-sky-300 rounded-xl text-xs font-mono font-bold bg-white"
                    />
                    <span className="text-[10px] text-neutral-500 block mt-0.5">
                      Leave blank unless your hotel reception closes or has a strict late cutoff.
                    </span>
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-neutral-800 block mb-1">
                      Check-In Duration
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        min={5}
                        max={60}
                        step={5}
                        value={checkInDurationMin}
                        onChange={(e) =>
                          setCheckInDurationMin(Math.max(5, parseInt(e.target.value, 10) || 15))
                        }
                        className="w-16 px-2.5 py-1.5 border border-sky-300 rounded-xl text-xs font-mono font-bold bg-white"
                      />
                      <div className="flex items-center gap-1 flex-wrap">
                        {CHECKIN_DURATION_PRESETS.map((dur) => (
                          <button
                            key={dur}
                            type="button"
                            onClick={() => setCheckInDurationMin(dur)}
                            className={`px-2 py-1 rounded-md text-[11px] font-mono cursor-pointer transition-colors ${
                              checkInDurationMin === dur
                                ? 'bg-sky-600 text-white font-bold'
                                : 'bg-white hover:bg-sky-100 text-neutral-700 border border-sky-200'
                            }`}
                          >
                            {dur}m
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Traveler's Planned Check-In Time (Auto or Locked) */}
                <div className="bg-white/80 p-3 rounded-xl border border-sky-200 space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-neutral-800">
                      Planned Check-In Time (Optional Override)
                    </label>
                    <span className="text-xs font-mono font-bold text-sky-900">
                      {plannedCheckInTime
                        ? formatTime12(plannedCheckInTime)
                        : `Auto (>= ${formatTime12(earliestCheckInTime)})`}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="flex items-center gap-1.5">
                      <input
                        type="time"
                        value={plannedCheckInTime}
                        onChange={(e) => setPlannedCheckInTime(e.target.value)}
                        className="px-3 py-1.5 border border-sky-300 rounded-xl text-xs font-mono font-bold bg-white"
                      />
                      {plannedCheckInTime && (
                        <button
                          type="button"
                          onClick={() => {
                            setPlannedCheckInTime('');
                            setCheckInIsUserLocked(false);
                          }}
                          className="px-2 py-1 text-[11px] font-semibold bg-neutral-100 hover:bg-neutral-200 text-neutral-700 rounded-lg cursor-pointer"
                        >
                          Auto
                        </button>
                      )}
                    </div>

                    <label className="flex items-center gap-1.5 text-[11px] font-semibold text-neutral-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={checkInIsUserLocked}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setCheckInIsUserLocked(checked);
                          if (checked && !plannedCheckInTime) {
                            setPlannedCheckInTime(earliestCheckInTime);
                          }
                        }}
                        className="rounded text-sky-600"
                      />
                      <span>Keep my planned check-in time fixed</span>
                    </label>
                  </div>

                  {plannedCheckInTime &&
                    timeToMinutes(plannedCheckInTime) < timeToMinutes(earliestCheckInTime) &&
                    !earlyCheckInConfirmed && (
                      <div className="p-2 bg-amber-50 border border-amber-300 rounded-lg text-[11px] text-amber-950">
                        Planned check-in ({formatTime12(plannedCheckInTime)}) is earlier than the hotel's permitted{' '}
                        {formatTime12(earliestCheckInTime)}. Check-in will stay at {formatTime12(earliestCheckInTime)}{' '}
                        unless you confirm an early check-in arrangement below.
                      </div>
                    )}

                  <div className="space-y-1.5 pt-1 border-t border-sky-100">
                    <label className="flex items-center gap-2 text-[11px] text-neutral-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={earlyCheckInConfirmed}
                        onChange={(e) => setEarlyCheckInConfirmed(e.target.checked)}
                        className="rounded text-sky-600"
                      />
                      <span>Hotel explicitly confirmed an early check-in arrangement</span>
                    </label>

                    <label className="flex items-center gap-2 text-[11px] text-neutral-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={acceptsEarlyLuggageStorage}
                        onChange={(e) => setAcceptsEarlyLuggageStorage(e.target.checked)}
                        className="rounded text-sky-600"
                      />
                      <span>Hotel confirmed it accepts early luggage storage before check-in</span>
                    </label>
                  </div>
                </div>

                {/* Go Directly vs Explore Before Check-In */}
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-neutral-800 block">
                    Would you like to go directly to the hotel after arriving, or explore before checking in?
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setDay1ExplorePreference('direct_to_hotel')}
                      className={`p-2.5 rounded-xl border text-left text-xs transition-all cursor-pointer ${
                        day1ExplorePreference === 'direct_to_hotel'
                          ? 'bg-sky-700 text-white border-sky-700 font-bold shadow-xs'
                          : 'bg-white text-neutral-700 border-sky-200 hover:bg-sky-50'
                      }`}
                    >
                      Go directly to hotel after arriving
                    </button>
                    <button
                      type="button"
                      onClick={() => setDay1ExplorePreference('explore_before_checkin')}
                      className={`p-2.5 rounded-xl border text-left text-xs transition-all cursor-pointer ${
                        day1ExplorePreference === 'explore_before_checkin'
                          ? 'bg-sky-700 text-white border-sky-700 font-bold shadow-xs'
                          : 'bg-white text-neutral-700 border-sky-200 hover:bg-sky-50'
                      }`}
                    >
                      Explore before checking in
                    </button>
                  </div>
                </div>

                {/* Freshen Up Duration: 1 hr to 5 hrs */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-semibold text-neutral-800">
                      How long to reserve for check-in, unpacking, showering, or resting?
                    </label>
                    <span className="text-xs font-mono font-bold text-sky-900 bg-sky-100 px-2 py-0.5 rounded">
                      {formatDuration(freshenUpDurationMin)} ({freshenUpDurationMin} mins)
                    </span>
                  </div>

                  {/* Quick Preset Chips for Freshen Up Duration */}
                  <div className="flex flex-wrap gap-1.5 mb-2">
                    {FRESHEN_UP_PRESETS.map((p) => (
                      <button
                        key={p.value}
                        type="button"
                        onClick={() => setFreshenUpDurationMin(p.value)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                          freshenUpDurationMin === p.value
                            ? 'bg-sky-700 text-white shadow-xs font-bold'
                            : 'bg-white hover:bg-sky-100 text-neutral-700 border border-sky-200'
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>

                  {/* Range Slider for Freshen Up: 60m to 300m */}
                  <div className="px-1">
                    <input
                      type="range"
                      min={60}
                      max={300}
                      step={15}
                      value={freshenUpDurationMin}
                      onChange={(e) => setFreshenUpDurationMin(parseInt(e.target.value, 10))}
                      className="w-full accent-sky-600 cursor-pointer"
                    />
                    <div className="flex justify-between text-[10px] text-sky-800 font-mono mt-0.5">
                      <span>1 hr (60m)</span>
                      <span>2 hrs</span>
                      <span>3 hrs</span>
                      <span>4 hrs</span>
                      <span>5 hrs (300m)</span>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Section 3: Midday Hotel Break Option */}
          <div className="bg-amber-50/60 border border-amber-200 rounded-2xl p-4 space-y-3.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Coffee className="w-4 h-4 text-amber-700" />
                <div>
                  <h4 className="text-xs font-bold text-amber-950">
                    Daily Midday Hotel Break (Optional)
                  </h4>
                  <p className="text-[11px] text-amber-800">
                    Pause touring to return to hotel for nap, shower, or recharge
                  </p>
                </div>
              </div>

              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  checked={enableHotelBreak}
                  onChange={(e) => setEnableHotelBreak(e.target.checked)}
                  className="sr-only peer"
                />
                <div className="w-9 h-5 bg-neutral-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-neutral-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-amber-600"></div>
              </label>
            </div>

            {enableHotelBreak && (
              <div className="space-y-3 pt-2 border-t border-amber-200/80">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-semibold text-neutral-800 block mb-1">
                      Break Start Time
                    </label>
                    <input
                      type="time"
                      value={hotelBreakStartTime}
                      onChange={(e) => setHotelBreakStartTime(e.target.value)}
                      className="w-full px-3 py-1.5 border border-amber-300 rounded-xl text-xs font-mono font-bold bg-white"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-neutral-800 block mb-1">
                      Duration: {formatDuration(hotelBreakDurationMin)}
                    </label>
                    <select
                      value={hotelBreakDurationMin}
                      onChange={(e) => setHotelBreakDurationMin(parseInt(e.target.value, 10))}
                      className="w-full px-3 py-1.5 border border-amber-300 rounded-xl text-xs font-semibold bg-white cursor-pointer"
                    >
                      <option value={60}>1 hour (60 min)</option>
                      <option value={90}>1.5 hours (90 min)</option>
                      <option value={120}>2 hours (120 min)</option>
                      <option value={150}>2.5 hours (150 min)</option>
                      <option value={180}>3 hours (180 min)</option>
                      <option value={240}>4 hours (240 min)</option>
                      <option value={300}>5 hours (300 min)</option>
                    </select>
                  </div>
                </div>

                {/* Range Slider for Hotel Break: 1h to 5h */}
                <div className="px-1">
                  <input
                    type="range"
                    min={60}
                    max={300}
                    step={15}
                    value={hotelBreakDurationMin}
                    onChange={(e) => setHotelBreakDurationMin(parseInt(e.target.value, 10))}
                    className="w-full accent-amber-600 cursor-pointer"
                  />
                  <div className="flex justify-between text-[10px] text-amber-800 font-mono mt-0.5">
                    <span>1 hr</span>
                    <span>2 hrs</span>
                    <span>3 hrs</span>
                    <span>4 hrs</span>
                    <span>5 hrs</span>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Section 4: Daily Morning Departure (No set target end time on hotel) */}
          <div className="pt-2 border-t border-neutral-100 space-y-2">
            <div>
              <label className="text-xs font-bold text-neutral-800 block">
                Daily Morning Hotel Departure
              </label>
              <p className="text-[11px] text-neutral-500 leading-relaxed">
                Standard time to set out from your hotel. Note: There is <strong>no set target end time</strong> on the hotel — your day naturally concludes whenever your sightseeing, dinner, and activities finish.
              </p>
            </div>
            <div className="max-w-xs">
              <label className="text-[11px] text-neutral-600 font-semibold block mb-1 flex items-center gap-1">
                <Clock className="w-3.5 h-3.5 text-blue-600" />
                <span>Standard Departure Time</span>
              </label>
              <input
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="w-full px-3 py-1.5 border border-neutral-300 rounded-lg text-xs font-mono font-bold bg-white"
              />
            </div>
          </div>

          {/* Actions */}
          <div className="pt-4 border-t border-neutral-100 flex items-center justify-end gap-2">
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
              Save Hotel & Update Schedule
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
