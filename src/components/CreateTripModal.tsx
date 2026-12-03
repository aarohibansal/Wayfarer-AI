import React, { useState, useEffect, useRef } from 'react';
import {
  TripConfig,
  Place,
  BlockedPeriod,
  ArrivalMode,
  LuggageHandlingOption,
  FoodPreferences,
} from '../types/itinerary';
import { inferTimezoneFromDestination } from '../utils/geo';
import { resolveEffectiveFoodPreferences } from '../utils/dietaryFilter';
import { FoodPreferencesPanel } from './FoodPreferencesPanel';
import {
  Compass,
  Sparkles,
  MapPin,
  Building,
  Plus,
  Trash2,
  Calendar,
  Loader2,
  ListPlus,
  Check,
  CheckCircle2,
  Plane,
  Train,
  Car,
  Clock,
  ChevronDown,
  ChevronUp,
  Utensils,
} from 'lucide-react';

interface CreateTripModalProps {
  onClose: () => void;
  onCreateTrip: (newConfig: TripConfig, places: Place[], blockedPeriods: BlockedPeriod[]) => void;
}

const CITY_PRESETS = [
  { city: 'Rome, Italy', hotel: 'Hotel Artemide Roma', days: 3 },
  { city: 'Barcelona, Spain', hotel: 'Hotel Arts Barcelona', days: 3 },
  { city: 'Kyoto, Japan', hotel: 'Kyoto Granbell Hotel', days: 3 },
  { city: 'New York, USA', hotel: 'Arlo NoMad Hotel', days: 4 },
  { city: 'London, UK', hotel: 'The Hoxton Holborn', days: 4 },
];

export const CreateTripModal: React.FC<CreateTripModalProps> = ({
  onClose,
  onCreateTrip,
}) => {
  const [destination, setDestination] = useState('');
  const [numDays, setNumDays] = useState(3);
  const [hotelName, setHotelName] = useState('');
  const [hotelAddress, setHotelAddress] = useState('');
  const [hotelLat, setHotelLat] = useState(0);
  const [hotelLng, setHotelLng] = useState(0);
  const [isRecognizingHotel, setIsRecognizingHotel] = useState(false);

  // Spots state
  const [currentSpotInput, setCurrentSpotInput] = useState('');
  const [spotsList, setSpotsList] = useState<Array<{ name: string; address?: string; lat?: number; lng?: number; category?: string }>>([]);
  const [bulkMode, setBulkMode] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [isPlanning, setIsPlanning] = useState(false);
  const [planStatus, setPlanStatus] = useState<string>('');

  // Live recognition for current spot input
  const [spotRecognizedAddress, setSpotRecognizedAddress] = useState('');
  const [spotRecognizedCategory, setSpotRecognizedCategory] = useState('landmark');
  const [spotRecognizedLat, setSpotRecognizedLat] = useState(0);
  const [spotRecognizedLng, setSpotRecognizedLng] = useState(0);
  const [isRecognizingSpot, setIsRecognizingSpot] = useState(false);

  // Day 1 Check-In & Arrival Details
  const defaultCheckInDate = new Date(Date.now() + 86400000 * 14).toISOString().split('T')[0];
  const [checkInDate, setCheckInDate] = useState(defaultCheckInDate);
  const [earliestCheckInTime, setEarliestCheckInTime] = useState('14:00');
  const [freshenUpDurationMin, setFreshenUpDurationMin] = useState(90);
  const [day1ExplorePreference, setDay1ExplorePreference] = useState<
    'direct_to_hotel' | 'explore_before_checkin'
  >('direct_to_hotel');
  const [acceptsEarlyLuggageStorage, setAcceptsEarlyLuggageStorage] = useState(false);

  // Optional Day 1 Arrival & Flight Details
  const [showArrivalSection, setShowArrivalSection] = useState(false);
  const [arrivalMode, setArrivalMode] = useState<ArrivalMode>('already_here');
  const [arrivalTime, setArrivalTime] = useState('11:00');
  const [arrivalLocationName, setArrivalLocationName] = useState('');
  const [arrivalLocationAddress, setArrivalLocationAddress] = useState('');
  const [arrivalLocationLat, setArrivalLocationLat] = useState(0);
  const [arrivalLocationLng, setArrivalLocationLng] = useState(0);
  const [arrivalProcessingDurationMin, setArrivalProcessingDurationMin] = useState(60);
  const [luggageHandling, setLuggageHandling] = useState<LuggageHandlingOption | undefined>(
    undefined
  );

  // Optional Food Preferences & Dietary Restrictions
  const [showFoodSection, setShowFoodSection] = useState(false);
  const [foodPreferences, setFoodPreferences] = useState<FoodPreferences>(() =>
    resolveEffectiveFoodPreferences([], undefined)
  );

  const hotelDebounceRef = useRef<any>(null);
  const spotDebounceRef = useRef<any>(null);

  // Quick preset click
  const handleSelectCityPreset = (preset: typeof CITY_PRESETS[0]) => {
    setDestination(preset.city);
    setHotelName(preset.hotel);
    setHotelAddress(`${preset.hotel}, ${preset.city}`);
    setNumDays(preset.days);
  };

  // Live address recognition for Hotel as user types
  useEffect(() => {
    if (!hotelName.trim() || hotelName.length < 3) return;

    if (hotelDebounceRef.current) clearTimeout(hotelDebounceRef.current);
    hotelDebounceRef.current = setTimeout(async () => {
      setIsRecognizingHotel(true);
      try {
        const res = await fetch('/api/agent/recognize-place', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query: hotelName.trim(), destination }),
        });
        const data = await res.json();
        if (data && data.address) {
          setHotelAddress(data.address);
          if (data.lat) setHotelLat(data.lat);
          if (data.lng) setHotelLng(data.lng);
        }
      } catch (err) {
        console.error(err);
      } finally {
        setIsRecognizingHotel(false);
      }
    }, 450);

    return () => {
      if (hotelDebounceRef.current) clearTimeout(hotelDebounceRef.current);
    };
  }, [hotelName, destination]);

  // Live address recognition for Spot as user types
  useEffect(() => {
    if (!currentSpotInput.trim() || currentSpotInput.length < 3) {
      setSpotRecognizedAddress('');
      return;
    }

    if (spotDebounceRef.current) clearTimeout(spotDebounceRef.current);
    spotDebounceRef.current = setTimeout(async () => {
      setIsRecognizingSpot(true);
      try {
        const res = await fetch('/api/agent/recognize-place', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query: currentSpotInput.trim(), destination }),
        });
        const data = await res.json();
        if (data && data.address) {
          setSpotRecognizedAddress(data.address);
          setSpotRecognizedCategory(data.category || 'landmark');
          setSpotRecognizedLat(data.lat || 0);
          setSpotRecognizedLng(data.lng || 0);
        }
      } catch (err) {
        console.error(err);
      } finally {
        setIsRecognizingSpot(false);
      }
    }, 400);

    return () => {
      if (spotDebounceRef.current) clearTimeout(spotDebounceRef.current);
    };
  }, [currentSpotInput, destination]);

  const handleAddSingleSpot = () => {
    if (!currentSpotInput.trim()) return;
    setSpotsList([
      ...spotsList,
      {
        name: currentSpotInput.trim(),
        address: spotRecognizedAddress || `${currentSpotInput.trim()}, ${destination}`,
        lat: spotRecognizedLat,
        lng: spotRecognizedLng,
        category: spotRecognizedCategory,
      },
    ]);
    setCurrentSpotInput('');
    setSpotRecognizedAddress('');
  };

  const handleRemoveSpot = (index: number) => {
    setSpotsList(spotsList.filter((_, i) => i !== index));
  };

  const handleApplyBulkText = () => {
    if (!bulkText.trim()) return;
    const lines = bulkText
      .split(/\r?\n/)
      .map((l) => l.replace(/^[-*•\d.\s]+/, '').trim())
      .filter((l) => l.length > 1);

    const newItems = lines.map((name) => ({
      name,
      address: `${name}, ${destination}`,
    }));

    setSpotsList([...spotsList, ...newItems]);
    setBulkText('');
    setBulkMode(false);
  };

  // Run AI Planner: Automatically categorizes spots into days and timings
  const handleAutoPlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!destination.trim()) return;

    let spotsToPlan = spotsList.map((s) => s.name);
    if (spotsToPlan.length === 0) {
      spotsToPlan = [
        'Central Historic Landmark',
        'Iconic Morning Café',
        'Cultural Museum & Art Gallery',
        'Famous Scenic Viewpoint',
        'Traditional Evening Trattoria / Restaurant',
      ];
    }

    setIsPlanning(true);
    setPlanStatus('Recognizing addresses and clustering nearby locations into days...');

    try {
      const res = await fetch('/api/agent/auto-plan-trip', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          destination: destination.trim(),
          numDays,
          hotel: {
            name: hotelName.trim() || `Central Hotel, ${destination}`,
            address: hotelAddress.trim() || destination,
          },
          spots: spotsToPlan,
        }),
      });

      setPlanStatus('Scheduling morning-to-night visit timings and travel buffers...');
      const data = await res.json();

      const finalHotelLat = data.hotel?.lat || hotelLat || 0;
      const finalHotelLng = data.hotel?.lng || hotelLng || 0;

      const hotelPoint = {
        name: data.hotel?.name || hotelName || `Hotel Base, ${destination}`,
        address: data.hotel?.address || hotelAddress || destination,
        lat: finalHotelLat,
        lng: finalHotelLng,
        placeId: data.hotel?.placeId,
        useHotel: true,
      };

      const cityName = destination.split(',')[0].trim();
      const timezone = inferTimezoneFromDestination(destination);

      let finalArrivalLat = arrivalLocationLat;
      let finalArrivalLng = arrivalLocationLng;
      let finalArrivalAddr = arrivalLocationAddress;
      if (
        arrivalMode !== 'already_here' &&
        arrivalLocationName.trim() &&
        finalArrivalLat === 0 &&
        finalArrivalLng === 0
      ) {
        try {
          const arrRes = await fetch('/api/agent/recognize-place', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ query: arrivalLocationName.trim(), destination }),
          });
          const arrData = await arrRes.json();
          if (arrData?.lat && arrData?.lng) {
            finalArrivalLat = arrData.lat;
            finalArrivalLng = arrData.lng;
            finalArrivalAddr = arrData.address || arrivalLocationName.trim();
          }
        } catch {
          // Ignore lookup error
        }
      }

      const dayLogistics =
        arrivalMode !== 'already_here'
          ? {
              1: {
                day: 1,
                arrivalMode,
                arrivalDate: checkInDate,
                arrivalTime,
                arrivalLocation: arrivalLocationName.trim()
                  ? {
                      name: arrivalLocationName.trim(),
                      address: finalArrivalAddr || destination,
                      lat: finalArrivalLat,
                      lng: finalArrivalLng,
                    }
                  : undefined,
                arrivalProcessingDurationMin,
                travelToHotelBeforeActivities: day1ExplorePreference === 'direct_to_hotel',
                hasLuggage: luggageHandling !== 'no_luggage',
                luggageHandling,
              },
            }
          : luggageHandling
          ? {
              1: {
                day: 1,
                arrivalMode: 'already_here' as ArrivalMode,
                hasLuggage: luggageHandling !== 'no_luggage',
                luggageHandling,
              },
            }
          : undefined;

      const tripConfig: TripConfig = {
        id: `trip-${Date.now()}`,
        title: `${cityName} ${numDays}-Day Itinerary`,
        destination: destination.trim(),
        timezone,
        startDate: checkInDate,
        numDays,
        hotel: hotelPoint,
        dailyStartLocation: hotelPoint,
        dailyEndLocation: hotelPoint,
        dailyStartTime: '09:30',
        dailyEndTime: '21:30',
        checkInDate,
        checkInTime: earliestCheckInTime,
        earliestCheckInTime,
        plannedCheckInTime: undefined,
        checkInDurationMin: 15,
        checkInIsUserLocked: false,
        isExactCheckInAppointment: false,
        acceptsEarlyLuggageStorage,
        day1ExplorePreference,
        checkOutTime: numDays > 1 ? '11:00' : undefined,
        freshenUpDurationMin,
        hasCheckInOnDay1: true,
        enableHotelBreak: false,
        hotelBreakStartTime: '15:00',
        hotelBreakDurationMin: 60,
        dayLogistics,
        preferences: {
          maxWalkingMinutesPerLeg: 15, // 15 min walk rule
          defaultTransportMode: 'walking',
          nightModePreference: 'taxi',
          nightStartTime: '19:30',
          dietaryPreferences: Array.from(
            new Set([
              ...(foodPreferences.strictDietaryRestrictions || []),
              ...(foodPreferences.generalDietaryPreferences || []),
            ])
          ),
          foodPreferences,
        },
      };

      const convertedPlaces: Place[] = [];

      if (data.plannedDays && Array.isArray(data.plannedDays)) {
        data.plannedDays.forEach((dayObj: any) => {
          const dayNum = dayObj.dayNumber || 1;
          (dayObj.spots || []).forEach((sp: any, sIdx: number) => {
            const matchedSpot = spotsList.find(
              (s) => s.name.toLowerCase().trim() === (sp.name || '').toLowerCase().trim()
            );
            const spotLat =
              matchedSpot?.lat && matchedSpot.lat !== 0
                ? matchedSpot.lat
                : sp.lat && sp.lat !== 0
                ? sp.lat
                : finalHotelLat;
            const spotLng =
              matchedSpot?.lng && matchedSpot.lng !== 0
                ? matchedSpot.lng
                : sp.lng && sp.lng !== 0
                ? sp.lng
                : finalHotelLng;

            convertedPlaces.push({
              id: `place-${Date.now()}-${dayNum}-${sIdx}`,
              name: sp.name,
              category: matchedSpot?.category || sp.category || 'landmark',
              address: matchedSpot?.address || sp.address || destination,
              lat: spotLat,
              lng: spotLng,
              expectedDurationMin: sp.durationMinutes || 60,
              openHours: { open: '09:00', close: '21:00' },
              preferredTimeOfDay: 'anytime',
              priority: 'preferred',
              source: sp.whyThisDay || 'AI Clustered Itinerary',
              verification: 'verified',
              verificationNotes: sp.whyThisDay || `Scheduled for Day ${dayNum}`,
              assignedDay: dayNum,
            });
          });
        });
      }

      const blockedPeriods: BlockedPeriod[] = [];

      onCreateTrip(tripConfig, convertedPlaces, blockedPeriods);
      setIsPlanning(false);
      onClose();
    } catch (err) {
      console.error(err);
      alert('Error creating plan. Please check inputs.');
      setIsPlanning(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-neutral-900/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-neutral-200 shadow-2xl max-w-xl w-full max-h-[92vh] flex flex-col overflow-hidden animate-fade-in">
        {/* Header */}
        <div className="px-5 py-4 border-b border-neutral-100 flex items-center justify-between">
          <div>
            <h3 className="font-bold text-neutral-900 text-base flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-amber-500" />
              <span>Create New Trip</span>
            </h3>
            <p className="text-xs text-neutral-500 mt-0.5">
              Enter your destination, hotel, and spots. Addresses are recognized from Google Maps so they can be grouped easily.
            </p>
          </div>
          <button
            onClick={onClose}
            className="text-neutral-400 hover:text-neutral-700 text-sm font-semibold p-1 cursor-pointer"
          >
            ✕
          </button>
        </div>

        <form onSubmit={handleAutoPlan} className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {/* 1. Destination & Duration */}
          <div className="space-y-2">
            <label className="font-bold text-neutral-900 block text-xs">
              1. Where are you traveling to?
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div className="sm:col-span-2 relative">
                <MapPin className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="e.g. Rome, Italy or Barcelona, Spain"
                  value={destination}
                  onChange={(e) => setDestination(e.target.value)}
                  required
                  className="w-full pl-9 pr-3 py-2 border border-neutral-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-slate-900 bg-white font-medium text-xs"
                />
              </div>

              <div>
                <select
                  value={numDays}
                  onChange={(e) => setNumDays(parseInt(e.target.value, 10))}
                  className="w-full px-3 py-2 border border-neutral-300 rounded-lg bg-white font-bold text-xs cursor-pointer"
                >
                  {[1, 2, 3, 4, 5, 6, 7, 8, 10, 14].map((d) => (
                    <option key={d} value={d}>
                      {d} {d === 1 ? 'Day' : 'Days'}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Quick Suggestions */}
            <div className="flex flex-wrap gap-1.5 pt-1">
              <span className="text-[11px] text-neutral-400 self-center mr-1">Suggestions:</span>
              {CITY_PRESETS.map((p) => (
                <button
                  type="button"
                  key={p.city}
                  onClick={() => handleSelectCityPreset(p)}
                  className={`px-2.5 py-1 rounded-md text-[11px] border transition-colors cursor-pointer ${
                    destination === p.city
                      ? 'bg-slate-900 text-white border-slate-900 font-semibold'
                      : 'bg-neutral-50 hover:bg-neutral-100 border-neutral-200 text-neutral-600'
                  }`}
                >
                  {p.city}
                </button>
              ))}
            </div>
          </div>

          {/* 2. Hotel / Base with Google Address Recognition */}
          <div className="pt-2 border-t border-neutral-100 space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="font-bold text-neutral-900 block text-xs">
                2. Hotel or Accommodation (Daily Start & Return Point)
              </label>
              {isRecognizingHotel && (
                <span className="text-[11px] text-blue-600 flex items-center gap-1">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  <span>Looking up address...</span>
                </span>
              )}
            </div>

            <div className="relative">
              <Building className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Type hotel name (e.g. Hotel Artemide, Hotel Arts, or neighborhood)"
                value={hotelName}
                onChange={(e) => setHotelName(e.target.value)}
                className="w-full pl-9 pr-3 py-2 border border-neutral-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-slate-900 bg-white text-xs font-medium"
              />
            </div>

            {hotelAddress && hotelAddress !== hotelName && (
              <div className="p-2 bg-emerald-50 border border-emerald-200 rounded-lg text-[11px] text-emerald-950 flex items-start gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-1 mb-0.5">
                    <span className="font-semibold">Verified Hotel Location:</span>
                    {hotelLat !== 0 && (
                      <span className="font-mono text-[10px] text-emerald-700 font-bold bg-emerald-100 px-1.5 py-0.5 rounded shrink-0">
                        GPS: {hotelLat.toFixed(5)}, {hotelLng.toFixed(5)}
                      </span>
                    )}
                  </div>
                  <span className="text-emerald-800 break-words">{hotelAddress}</span>
                </div>
              </div>
            )}

            {/* Hotel Check-In Details */}
            <div className="mt-2 p-3 bg-sky-50/60 border border-sky-200 rounded-xl space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div>
                  <label className="text-[11px] font-semibold text-neutral-700 block mb-0.5">
                    Hotel check-in date
                  </label>
                  <input
                    type="date"
                    value={checkInDate}
                    onChange={(e) => setCheckInDate(e.target.value)}
                    className="w-full px-2 py-1.5 border border-sky-300 rounded-lg bg-white font-mono text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-neutral-700 block mb-0.5">
                    Earliest check-in time
                  </label>
                  <input
                    type="time"
                    value={earliestCheckInTime}
                    onChange={(e) => setEarliestCheckInTime(e.target.value)}
                    className="w-full px-2 py-1.5 border border-sky-300 rounded-lg bg-white font-mono text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-neutral-700 block mb-0.5">
                    Check-in &amp; freshen-up
                  </label>
                  <select
                    value={freshenUpDurationMin}
                    onChange={(e) => setFreshenUpDurationMin(parseInt(e.target.value, 10))}
                    className="w-full px-2 py-1.5 border border-sky-300 rounded-lg bg-white text-xs font-semibold cursor-pointer"
                  >
                    <option value={60}>1 hour</option>
                    <option value={90}>1.5 hours</option>
                    <option value={120}>2 hours</option>
                    <option value={180}>3 hours</option>
                    <option value={240}>4 hours</option>
                    <option value={300}>5 hours</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-neutral-700 block">
                  After arriving, would you like to go directly to the hotel or explore before checking in?
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setDay1ExplorePreference('direct_to_hotel')}
                    className={`py-1.5 px-2 rounded-lg border text-[11px] font-semibold cursor-pointer transition-colors ${
                      day1ExplorePreference === 'direct_to_hotel'
                        ? 'bg-sky-700 text-white border-sky-700'
                        : 'bg-white text-neutral-700 border-sky-200 hover:bg-sky-50'
                    }`}
                  >
                    Go directly to hotel
                  </button>
                  <button
                    type="button"
                    onClick={() => setDay1ExplorePreference('explore_before_checkin')}
                    className={`py-1.5 px-2 rounded-lg border text-[11px] font-semibold cursor-pointer transition-colors ${
                      day1ExplorePreference === 'explore_before_checkin'
                        ? 'bg-sky-700 text-white border-sky-700'
                        : 'bg-white text-neutral-700 border-sky-200 hover:bg-sky-50'
                    }`}
                  >
                    Explore before check-in
                  </button>
                </div>
              </div>

              <label className="flex items-center gap-1.5 text-[11px] text-neutral-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={acceptsEarlyLuggageStorage}
                  onChange={(e) => setAcceptsEarlyLuggageStorage(e.target.checked)}
                  className="rounded text-sky-600"
                />
                <span>Hotel accepts early luggage storage before check-in</span>
              </label>
            </div>

            {/* Optional Day 1 Arrival & Flight Details */}
            <div className="mt-2 border border-neutral-200 rounded-xl overflow-hidden">
              <button
                type="button"
                onClick={() => setShowArrivalSection(!showArrivalSection)}
                className="w-full px-3 py-2 bg-neutral-50 hover:bg-neutral-100 flex items-center justify-between text-xs font-bold text-neutral-800 cursor-pointer"
              >
                <span className="flex items-center gap-1.5">
                  <Plane className="w-3.5 h-3.5 text-sky-600" />
                  <span>Day 1 Arrival &amp; Flight Details (Optional)</span>
                </span>
                {showArrivalSection ? (
                  <ChevronUp className="w-4 h-4 text-neutral-500" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-neutral-500" />
                )}
              </button>

              {showArrivalSection && (
                <div className="p-3 bg-white space-y-2.5 border-t border-neutral-200">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                    {[
                      { id: 'flight' as ArrivalMode, label: 'Flight', icon: Plane },
                      { id: 'train' as ArrivalMode, label: 'Train', icon: Train },
                      { id: 'car' as ArrivalMode, label: 'Car', icon: Car },
                      { id: 'already_here' as ArrivalMode, label: 'Already There', icon: MapPin },
                    ].map((opt) => {
                      const Icon = opt.icon;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            setArrivalMode(opt.id);
                            if (opt.id === 'flight') setArrivalProcessingDurationMin(60);
                            else if (opt.id === 'train') setArrivalProcessingDurationMin(15);
                            else setArrivalProcessingDurationMin(0);
                          }}
                          className={`py-1.5 px-2 rounded-lg border text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer ${
                            arrivalMode === opt.id
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-neutral-50 text-neutral-700 border-neutral-200'
                          }`}
                        >
                          <Icon className="w-3 h-3" />
                          <span>{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  {arrivalMode !== 'already_here' && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <div>
                        <label className="text-[11px] font-semibold text-neutral-700 block mb-0.5">
                          Arrival time
                        </label>
                        <input
                          type="time"
                          value={arrivalTime}
                          onChange={(e) => setArrivalTime(e.target.value)}
                          className="w-full px-2 py-1.5 border border-neutral-300 rounded-lg font-mono text-xs font-bold"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] font-semibold text-neutral-700 block mb-0.5">
                          Baggage / exit reserve
                        </label>
                        <select
                          value={arrivalProcessingDurationMin}
                          onChange={(e) =>
                            setArrivalProcessingDurationMin(parseInt(e.target.value, 10))
                          }
                          className="w-full px-2 py-1.5 border border-neutral-300 rounded-lg text-xs font-semibold bg-white"
                        >
                          <option value={0}>0 mins</option>
                          <option value={15}>15 mins</option>
                          <option value={30}>30 mins</option>
                          <option value={45}>45 mins</option>
                          <option value={60}>1 hour (60m)</option>
                          <option value={90}>1.5 hours (90m)</option>
                          <option value={120}>2 hours (120m)</option>
                        </select>
                      </div>
                      <div>
                        <label className="text-[11px] font-semibold text-neutral-700 block mb-0.5">
                          Airport / station
                        </label>
                        <input
                          type="text"
                          value={arrivalLocationName}
                          onChange={(e) => {
                            setArrivalLocationName(e.target.value);
                            setArrivalLocationLat(0);
                            setArrivalLocationLng(0);
                            setArrivalLocationAddress('');
                          }}
                          placeholder="e.g. OGG Airport"
                          className="w-full px-2 py-1.5 border border-neutral-300 rounded-lg text-xs"
                        />
                      </div>
                    </div>
                  )}

                  {day1ExplorePreference === 'explore_before_checkin' && (
                    <div>
                      <label className="text-[11px] font-semibold text-neutral-700 block mb-1">
                        Luggage plan if exploring before check-in
                      </label>
                      <select
                        value={luggageHandling || ''}
                        onChange={(e) =>
                          setLuggageHandling(
                            (e.target.value || undefined) as LuggageHandlingOption | undefined
                          )
                        }
                        className="w-full px-2 py-1.5 border border-neutral-300 rounded-lg text-xs bg-white"
                      >
                        <option value="">Ask me later if pre-check-in activity exists</option>
                        <option value="hotel_drop">Drop luggage at hotel before check-in</option>
                        <option value="storage_service">Use a luggage storage service</option>
                        <option value="carry_along">Bring luggage along (if permitted)</option>
                        <option value="no_luggage">No luggage / already stored</option>
                      </select>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* 3. Add Spots with Live Google Address Recognition */}
          <div className="pt-2 border-t border-neutral-100 space-y-2">
            <div className="flex items-center justify-between">
              <div>
                <label className="font-bold text-neutral-900 block text-xs">
                  3. Add Destinations & Spots ({spotsList.length} added)
                </label>
                <span className="text-[11px] text-neutral-500">
                  Landmarks, cafés, restaurants, museums, viewpoints, etc.
                </span>
              </div>

              <button
                type="button"
                onClick={() => setBulkMode(!bulkMode)}
                className="text-[11px] font-semibold text-neutral-600 hover:text-slate-900 flex items-center gap-1 cursor-pointer"
              >
                <ListPlus className="w-3.5 h-3.5" />
                <span>{bulkMode ? 'Single Add' : 'Paste List'}</span>
              </button>
            </div>

            {bulkMode ? (
              <div className="space-y-2 bg-neutral-50 p-2.5 rounded-xl border border-neutral-200">
                <textarea
                  rows={4}
                  placeholder={`Paste spots line by line, e.g.:
Colosseum
Pantheon
Roscioli Bakery
Trevi Fountain
Trastevere Dinner`}
                  value={bulkText}
                  onChange={(e) => setBulkText(e.target.value)}
                  className="w-full p-2 text-xs border border-neutral-300 rounded-lg font-mono bg-white focus:outline-none focus:ring-1 focus:ring-slate-900"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setBulkMode(false)}
                    className="px-2.5 py-1 text-neutral-500 text-[11px]"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleApplyBulkText}
                    className="px-3 py-1 bg-slate-900 text-white rounded-md font-semibold text-[11px] cursor-pointer"
                  >
                    Add All Lines
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-1">
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <input
                      type="text"
                      placeholder="Type landmark, café, or restaurant name (e.g. Colosseum, Sagrada Familia)..."
                      value={currentSpotInput}
                      onChange={(e) => setCurrentSpotInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddSingleSpot();
                        }
                      }}
                      className="w-full px-3 py-2 border border-neutral-300 rounded-lg text-xs bg-white focus:outline-none focus:ring-1 focus:ring-slate-900 font-medium"
                    />
                    {isRecognizingSpot && (
                      <Loader2 className="w-3.5 h-3.5 text-blue-600 animate-spin absolute right-2.5 top-1/2 -translate-y-1/2" />
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={handleAddSingleSpot}
                    disabled={!currentSpotInput.trim()}
                    className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white font-semibold rounded-lg flex items-center gap-1 cursor-pointer disabled:opacity-40"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add</span>
                  </button>
                </div>

                {spotRecognizedAddress && (
                  <div className="p-2 bg-emerald-50 border border-emerald-200 rounded-lg text-[11px] text-emerald-950 flex items-start gap-1.5">
                    <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-1 mb-0.5">
                        <span className="font-semibold">Verified Location:</span>
                        {spotRecognizedLat !== 0 && (
                          <span className="font-mono text-[10px] text-emerald-700 font-bold bg-emerald-100 px-1.5 py-0.5 rounded shrink-0">
                            GPS: {spotRecognizedLat.toFixed(5)}, {spotRecognizedLng.toFixed(5)}
                          </span>
                        )}
                      </div>
                      <span className="text-emerald-800 break-words">{spotRecognizedAddress}</span>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* List of Added Spots */}
            {spotsList.length > 0 && (
              <div className="p-3 bg-neutral-50 rounded-xl border border-neutral-200 space-y-1.5 max-h-[160px] overflow-y-auto">
                <div className="flex flex-wrap gap-1.5">
                  {spotsList.map((spot, idx) => (
                    <span
                      key={idx}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-white border border-neutral-200 rounded-md text-xs text-neutral-800 shadow-2xs font-medium"
                    >
                      <span>{spot.name}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveSpot(idx)}
                        className="text-neutral-400 hover:text-rose-600 transition-colors ml-0.5 cursor-pointer font-bold"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Optional Food Preferences & Dietary Restrictions */}
          <div className="border border-neutral-200 rounded-xl overflow-hidden bg-white">
            <button
              type="button"
              onClick={() => setShowFoodSection((prev) => !prev)}
              className="w-full px-3.5 py-2.5 flex items-center justify-between text-left bg-neutral-50/70 hover:bg-neutral-100/70 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2">
                <Utensils className="w-3.5 h-3.5 text-neutral-700" />
                <div>
                  <span className="font-bold text-neutral-900 text-xs">
                    Food Preferences &amp; Dietary Restrictions (Optional)
                  </span>
                  <span className="block text-[11px] text-neutral-500">
                    Dietary restrictions, food allergies, cuisines, budget &amp; dining style for meal suggestions
                  </span>
                </div>
              </div>
              {showFoodSection ? (
                <ChevronUp className="w-4 h-4 text-neutral-500" />
              ) : (
                <ChevronDown className="w-4 h-4 text-neutral-500" />
              )}
            </button>
            {showFoodSection && (
              <div className="p-3.5 border-t border-neutral-200">
                <FoodPreferencesPanel
                  value={foodPreferences}
                  onChange={setFoodPreferences}
                  compact
                />
              </div>
            )}
          </div>

          {/* Planning Loading Status */}
          {isPlanning && (
            <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl flex items-center gap-3 text-amber-950 animate-pulse">
              <Loader2 className="w-5 h-5 text-amber-600 animate-spin shrink-0" />
              <div>
                <span className="font-bold block text-xs">AI Planner Categorizing Itinerary...</span>
                <span className="text-[11px] text-amber-800">{planStatus}</span>
              </div>
            </div>
          )}

          {/* Footer Submit */}
          <div className="pt-3 border-t border-neutral-100 flex items-center justify-between">
            <span className="text-[11px] text-neutral-500">
              {spotsList.length} spots across {numDays} days
            </span>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-1.5 text-neutral-600 hover:text-neutral-900 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isPlanning || !destination.trim()}
                className="px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-lg flex items-center gap-2 cursor-pointer shadow-md disabled:opacity-50 text-xs"
              >
                {isPlanning ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Planning Itinerary...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4 text-amber-400" />
                    <span>Plan Days & Timings</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
