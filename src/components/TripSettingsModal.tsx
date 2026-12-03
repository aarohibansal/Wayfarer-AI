import React, { useState } from 'react';
import { TripConfig, BlockedPeriod, TransportMode, FoodPreferences } from '../types/itinerary';
import { resolveEffectiveFoodPreferences } from '../utils/dietaryFilter';
import { FoodPreferencesPanel } from './FoodPreferencesPanel';
import {
  Settings,
  Building,
  Clock,
  Lock,
  Plus,
  Trash2,
  Sliders,
  Moon,
  Footprints,
  Plane,
  Utensils,
} from 'lucide-react';

interface TripSettingsModalProps {
  config: TripConfig;
  blockedPeriods: BlockedPeriod[];
  initialTab?: 'accommodation' | 'timing' | 'blocked' | 'comfort' | 'food';
  onSaveConfig: (newConfig: TripConfig) => void;
  onSaveBlockedPeriods: (newPeriods: BlockedPeriod[]) => void;
  onClose: () => void;
}

export const TripSettingsModal: React.FC<TripSettingsModalProps> = ({
  config,
  blockedPeriods,
  initialTab = 'accommodation',
  onSaveConfig,
  onSaveBlockedPeriods,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<'accommodation' | 'timing' | 'blocked' | 'comfort' | 'food'>(initialTab);

  // Local Config copy
  const [title, setTitle] = useState(config.title);
  const [destination, setDestination] = useState(config.destination);
  const [startDate, setStartDate] = useState(config.startDate);
  const [numDays, setNumDays] = useState(config.numDays);

  const [hotelName, setHotelName] = useState(config.hotel.name);
  const [hotelAddress, setHotelAddress] = useState(config.hotel.address);
  const [hotelLat, setHotelLat] = useState(config.hotel.lat);
  const [hotelLng, setHotelLng] = useState(config.hotel.lng);

  const [dailyStartTime, setDailyStartTime] = useState(config.dailyStartTime);
  const [dailyEndTime, setDailyEndTime] = useState(config.dailyEndTime);

  const [enableHotelBreak, setEnableHotelBreak] = useState(config.enableHotelBreak);
  const [hotelBreakStartTime, setHotelBreakStartTime] = useState(config.hotelBreakStartTime || '14:30');
  const [hotelBreakDurationMin, setHotelBreakDurationMin] = useState(config.hotelBreakDurationMin || 60);

  // Comfort & food preferences
  const [maxWalking, setMaxWalking] = useState(config.preferences.maxWalkingMinutesPerLeg);
  const [defaultMode, setDefaultMode] = useState<TransportMode>(config.preferences.defaultTransportMode);
  const [nightMode, setNightMode] = useState<TransportMode>(config.preferences.nightModePreference);
  const [nightStartTime, setNightStartTime] = useState(config.preferences.nightStartTime || '19:00');
  const [foodPreferences, setFoodPreferences] = useState<FoodPreferences>(() =>
    resolveEffectiveFoodPreferences(config.preferences.dietaryPreferences, config.preferences.foodPreferences)
  );

  // Blocked Periods
  const [periods, setPeriods] = useState<BlockedPeriod[]>([...blockedPeriods]);

  // New Blocked Period State
  const [newTitle, setNewTitle] = useState('');
  const [newType, setNewType] = useState<any>('tour');
  const [newDay, setNewDay] = useState(1);
  const [newStart, setNewStart] = useState('14:00');
  const [newEnd, setNewEnd] = useState('16:00');
  const [newLocation, setNewLocation] = useState('');
  const [newBufferBefore, setNewBufferBefore] = useState(15);
  const [newBufferAfter, setNewBufferAfter] = useState(15);
  const [newNotes, setNewNotes] = useState('');
  const [isAddingPeriod, setIsAddingPeriod] = useState(false);

  const handleAddBlockedPeriod = () => {
    if (!newTitle.trim()) return;
    const newBp: BlockedPeriod = {
      id: `block-${Date.now()}`,
      title: newTitle.trim(),
      type: newType,
      day: newDay,
      startTime: newStart,
      endTime: newEnd,
      location: newLocation.trim(),
      bufferMinBefore: newBufferBefore,
      bufferMinAfter: newBufferAfter,
      notes: newNotes.trim(),
    };
    setPeriods([...periods, newBp]);
    setNewTitle('');
    setNewLocation('');
    setNewNotes('');
    setIsAddingPeriod(false);
  };

  const handleDeletePeriod = (id: string) => {
    setPeriods(periods.filter((p) => p.id !== id));
  };

  const handleSaveAll = () => {
    const updatedConfig: TripConfig = {
      ...config,
      title,
      destination,
      startDate,
      numDays,
      hotel: {
        name: hotelName,
        address: hotelAddress,
        lat: hotelLat,
        lng: hotelLng,
        useHotel: true,
      },
      dailyStartLocation: {
        name: hotelName,
        address: hotelAddress,
        lat: hotelLat,
        lng: hotelLng,
        useHotel: true,
      },
      dailyEndLocation: {
        name: hotelName,
        address: hotelAddress,
        lat: hotelLat,
        lng: hotelLng,
        useHotel: true,
      },
      dailyStartTime,
      dailyEndTime,
      enableHotelBreak,
      hotelBreakStartTime,
      hotelBreakDurationMin,
      preferences: {
        ...config.preferences,
        maxWalkingMinutesPerLeg: maxWalking,
        defaultTransportMode: defaultMode,
        nightModePreference: nightMode,
        nightStartTime,
        dietaryPreferences: Array.from(
          new Set([
            ...(foodPreferences.strictDietaryRestrictions || []),
            ...(foodPreferences.generalDietaryPreferences || []),
          ])
        ),
        foodPreferences,
      },
    };

    onSaveConfig(updatedConfig);
    onSaveBlockedPeriods(periods);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-neutral-900/40 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-neutral-200 shadow-xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="p-4 border-b border-neutral-100 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Settings className="w-4 h-4 text-slate-800" />
            <div>
              <h3 className="font-bold text-neutral-900 text-sm">Trip Setup & Hard Constraints</h3>
              <p className="text-xs text-neutral-500">
                Accommodation base, daily operating hours, hotel breaks, and locked commitments
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-neutral-400 hover:text-neutral-700 text-sm font-semibold p-1 cursor-pointer"
          >
            ✕
          </button>
        </div>

        {/* Tab Switcher */}
        <div className="flex items-center gap-1 px-4 pt-3 border-b border-neutral-100 bg-neutral-50/60">
          <button
            onClick={() => setActiveTab('accommodation')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-t-lg transition-colors cursor-pointer border-b-2 ${
              activeTab === 'accommodation'
                ? 'border-slate-900 text-slate-900 bg-white'
                : 'border-transparent text-neutral-500 hover:text-neutral-900'
            }`}
          >
            Base & Dates
          </button>
          <button
            onClick={() => setActiveTab('timing')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-t-lg transition-colors cursor-pointer border-b-2 ${
              activeTab === 'timing'
                ? 'border-slate-900 text-slate-900 bg-white'
                : 'border-transparent text-neutral-500 hover:text-neutral-900'
            }`}
          >
            Daily Windows & Breaks
          </button>
          <button
            onClick={() => setActiveTab('blocked')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-t-lg transition-colors cursor-pointer border-b-2 ${
              activeTab === 'blocked'
                ? 'border-slate-900 text-slate-900 bg-white'
                : 'border-transparent text-neutral-500 hover:text-neutral-900'
            }`}
          >
            Fixed Bookings ({periods.length})
          </button>
          <button
            onClick={() => setActiveTab('comfort')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-t-lg transition-colors cursor-pointer border-b-2 ${
              activeTab === 'comfort'
                ? 'border-slate-900 text-slate-900 bg-white'
                : 'border-transparent text-neutral-500 hover:text-neutral-900'
            }`}
          >
            Comfort & Transport
          </button>
          <button
            onClick={() => setActiveTab('food')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-t-lg transition-colors cursor-pointer border-b-2 flex items-center gap-1.5 ${
              activeTab === 'food'
                ? 'border-slate-900 text-slate-900 bg-white'
                : 'border-transparent text-neutral-500 hover:text-neutral-900'
            }`}
          >
            <Utensils className="w-3.5 h-3.5" />
            <span>Food & Dietary</span>
          </button>
        </div>

        {/* Tab Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* TAB 1: Accommodation & Dates */}
          {activeTab === 'accommodation' && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-neutral-700 block">
                    Trip Title
                  </label>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs border border-neutral-300 rounded-lg"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-neutral-700 block">
                    Destination City / Country
                  </label>
                  <input
                    type="text"
                    value={destination}
                    onChange={(e) => setDestination(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs border border-neutral-300 rounded-lg"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-neutral-700 block">
                    Start Date
                  </label>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs border border-neutral-300 rounded-lg"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-neutral-700 block">
                    Number of Days
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={14}
                    value={numDays}
                    onChange={(e) => setNumDays(parseInt(e.target.value, 10) || 1)}
                    className="w-full px-3 py-1.5 text-xs border border-neutral-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="pt-2 border-t border-neutral-100">
                <h4 className="text-xs font-bold text-neutral-900 mb-2 flex items-center gap-1.5">
                  <Building className="w-3.5 h-3.5 text-neutral-600" />
                  <span>Hotel / Accommodation Base</span>
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-neutral-700 block">
                      Hotel Name
                    </label>
                    <input
                      type="text"
                      value={hotelName}
                      onChange={(e) => setHotelName(e.target.value)}
                      className="w-full px-3 py-1.5 text-xs border border-neutral-300 rounded-lg"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-neutral-700 block">
                      Hotel Address
                    </label>
                    <input
                      type="text"
                      value={hotelAddress}
                      onChange={(e) => setHotelAddress(e.target.value)}
                      className="w-full px-3 py-1.5 text-xs border border-neutral-300 rounded-lg"
                    />
                  </div>
                </div>
                <p className="text-[11px] text-neutral-500 mt-2">
                  The hotel is used as the daily start point and final return point for routing calculations.
                </p>
              </div>
            </div>
          )}

          {/* TAB 2: Timing & Hotel Breaks */}
          {activeTab === 'timing' && (
            <div className="space-y-4">
              <div className="space-y-2">
                <div className="max-w-xs space-y-1">
                  <label className="text-[11px] font-semibold text-neutral-700 block">
                    Preferred Daily Start Time
                  </label>
                  <input
                    type="time"
                    value={dailyStartTime}
                    onChange={(e) => setDailyStartTime(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs border border-neutral-300 rounded-lg font-mono"
                  />
                </div>
                <p className="text-[11px] text-neutral-500">
                  ✨ No set target end time on hotel — your day concludes naturally when your sightseeing, dinner, and activities finish.
                </p>
              </div>


              {/* Hotel Break in Afternoon */}
              <div className="p-3 bg-amber-50/60 border border-amber-200 rounded-xl space-y-2">
                <div className="flex items-center justify-between">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={enableHotelBreak}
                      onChange={(e) => setEnableHotelBreak(e.target.checked)}
                      className="rounded text-amber-600 focus:ring-amber-500"
                    />
                    <span className="text-xs font-bold text-amber-950">
                      Enable Afternoon Hotel Refresh Break
                    </span>
                  </label>
                </div>
                <p className="text-[11px] text-amber-900 leading-relaxed">
                  Automatically schedules a round-trip pause at your hotel during mid-afternoon to rest, drop bags, or recharge before evening outings.
                </p>

                {enableHotelBreak && (
                  <div className="grid grid-cols-2 gap-3 pt-2">
                    <div className="space-y-1">
                      <label className="text-[11px] font-semibold text-neutral-700 block">
                        Break Start Time
                      </label>
                      <input
                        type="time"
                        value={hotelBreakStartTime}
                        onChange={(e) => setHotelBreakStartTime(e.target.value)}
                        className="w-full px-3 py-1.5 text-xs border border-neutral-300 rounded-lg font-mono bg-white"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] font-semibold text-neutral-700 block">
                        Duration (Minutes)
                      </label>
                      <input
                        type="number"
                        min={30}
                        max={180}
                        step={15}
                        value={hotelBreakDurationMin}
                        onChange={(e) => setHotelBreakDurationMin(parseInt(e.target.value, 10) || 60)}
                        className="w-full px-3 py-1.5 text-xs border border-neutral-300 rounded-lg font-mono bg-white"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 3: Blocked Periods / Fixed Bookings */}
          {activeTab === 'blocked' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-xs font-bold text-neutral-900">
                    Hard Fixed Commitments ({periods.length})
                  </h4>
                  <p className="text-[11px] text-neutral-500">
                    Hard constraints. The route optimizer guarantees zero overlapping attractions.
                  </p>
                </div>
                <button
                  onClick={() => setIsAddingPeriod(!isAddingPeriod)}
                  className="px-2.5 py-1 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Booking</span>
                </button>
              </div>

              {/* Add Booking Sub-form */}
              {isAddingPeriod && (
                <div className="p-3 bg-neutral-50 border border-neutral-200 rounded-xl space-y-2 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div className="sm:col-span-2 space-y-0.5">
                      <label className="text-[10px] font-semibold text-neutral-600 block">
                        Booking Title
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. Shibuya Sky sunset ticket, booked dinner"
                        value={newTitle}
                        onChange={(e) => setNewTitle(e.target.value)}
                        className="w-full px-2.5 py-1 border border-neutral-300 rounded-md bg-white"
                      />
                    </div>
                    <div className="space-y-0.5">
                      <label className="text-[10px] font-semibold text-neutral-600 block">
                        Assigned Day
                      </label>
                      <select
                        value={newDay}
                        onChange={(e) => setNewDay(parseInt(e.target.value, 10))}
                        className="w-full px-2 py-1 border border-neutral-300 rounded-md bg-white"
                      >
                        {Array.from({ length: numDays }, (_, i) => i + 1).map((d) => (
                          <option key={d} value={d}>
                            Day {d}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-0.5">
                      <label className="text-[10px] font-semibold text-neutral-600 block">
                        Start Time
                      </label>
                      <input
                        type="time"
                        value={newStart}
                        onChange={(e) => setNewStart(e.target.value)}
                        className="w-full px-2 py-1 border border-neutral-300 rounded-md bg-white font-mono"
                      />
                    </div>
                    <div className="space-y-0.5">
                      <label className="text-[10px] font-semibold text-neutral-600 block">
                        End Time
                      </label>
                      <input
                        type="time"
                        value={newEnd}
                        onChange={(e) => setNewEnd(e.target.value)}
                        className="w-full px-2 py-1 border border-neutral-300 rounded-md bg-white font-mono"
                      />
                    </div>
                    <div className="space-y-0.5">
                      <label className="text-[10px] font-semibold text-neutral-600 block">
                        Required Buffer Before (min)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={60}
                        value={newBufferBefore}
                        onChange={(e) => setNewBufferBefore(parseInt(e.target.value, 10) || 0)}
                        className="w-full px-2 py-1 border border-neutral-300 rounded-md bg-white font-mono"
                      />
                    </div>

                    <div className="sm:col-span-3 space-y-0.5">
                      <label className="text-[10px] font-semibold text-neutral-600 block">
                        Location / Address
                      </label>
                      <input
                        type="text"
                        placeholder="Street or venue address"
                        value={newLocation}
                        onChange={(e) => setNewLocation(e.target.value)}
                        className="w-full px-2.5 py-1 border border-neutral-300 rounded-md bg-white"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end gap-2 pt-1 border-t border-neutral-200">
                    <button
                      onClick={() => setIsAddingPeriod(false)}
                      className="px-2.5 py-1 text-neutral-600 hover:text-neutral-900 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      onClick={handleAddBlockedPeriod}
                      disabled={!newTitle.trim()}
                      className="px-3 py-1 bg-slate-900 text-white rounded-md font-semibold cursor-pointer disabled:opacity-50"
                    >
                      Save Booking
                    </button>
                  </div>
                </div>
              )}

              {/* List of Periods */}
              <div className="space-y-2">
                {periods.map((p) => (
                  <div
                    key={p.id}
                    className="p-3 bg-white border border-rose-200 rounded-xl flex items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <Lock className="w-3.5 h-3.5 text-rose-600" />
                        <span className="font-bold text-neutral-900">{p.title}</span>
                        <span className="text-neutral-400">·</span>
                        <span className="font-semibold text-rose-700 bg-rose-50 px-1.5 py-0.5 rounded text-[11px]">
                          Day {p.day}
                        </span>
                        <span className="text-neutral-400">·</span>
                        <span className="font-mono text-neutral-700">
                          {p.startTime} - {p.endTime}
                        </span>
                      </div>
                      {p.location && (
                        <p className="text-[11px] text-neutral-500 mt-0.5">{p.location}</p>
                      )}
                      {p.bufferMinBefore ? (
                        <p className="text-[10px] text-neutral-500 mt-0.5">
                          Requires {p.bufferMinBefore} min buffer before arrival
                        </p>
                      ) : null}
                    </div>

                    <button
                      onClick={() => handleDeletePeriod(p.id)}
                      className="text-neutral-300 hover:text-rose-600 transition-colors cursor-pointer"
                      title="Delete booking"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 4: Comfort & Transport Modes */}
          {activeTab === 'comfort' && (
            <div className="space-y-4">
              <div className="space-y-2">
                <label className="text-xs font-bold text-neutral-900 block">
                  Maximum Preferred Walking Minutes Per Leg
                </label>
                <div className="flex items-center gap-3">
                  <input
                    type="range"
                    min={5}
                    max={40}
                    step={1}
                    value={maxWalking}
                    onChange={(e) => setMaxWalking(parseInt(e.target.value, 10))}
                    className="flex-1 accent-slate-900"
                  />
                  <span className="font-mono font-bold text-xs text-neutral-900 min-w-[50px] tabular-nums">
                    {maxWalking} min
                  </span>
                </div>
                <p className="text-[11px] text-neutral-500">
                  When walking between two consecutive stops exceeds {maxWalking} minutes, the engine will recommend transit or taxi instead.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-neutral-100">
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-neutral-700 block">
                    Default Transport Mode
                  </label>
                  <select
                    value={defaultMode}
                    onChange={(e) => setDefaultMode(e.target.value as TransportMode)}
                    className="w-full px-3 py-1.5 text-xs border border-neutral-300 rounded-lg bg-white"
                  >
                    <option value="transit">Public Transit (Metro / Bus)</option>
                    <option value="walking">Walking First</option>
                    <option value="taxi">Taxi / Uber</option>
                    <option value="driving">Rental Car / Driving</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-neutral-700 block">
                    Evening / Night Preference
                  </label>
                  <select
                    value={nightMode}
                    onChange={(e) => setNightMode(e.target.value as TransportMode)}
                    className="w-full px-3 py-1.5 text-xs border border-neutral-300 rounded-lg bg-white font-medium"
                  >
                    <option value="taxi">Prefer Taxi / Uber after dark</option>
                    <option value="transit">Public Transit</option>
                    <option value="walking">Walking</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-neutral-700 block">
                    Night Cutoff Time
                  </label>
                  <input
                    type="time"
                    value={nightStartTime}
                    onChange={(e) => setNightStartTime(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs border border-neutral-300 rounded-lg font-mono bg-white"
                  />
                </div>
              </div>
            </div>
          )}

          {/* TAB 5: Food Preferences & Dietary Restrictions */}
          {activeTab === 'food' && (
            <FoodPreferencesPanel value={foodPreferences} onChange={setFoodPreferences} />
          )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-neutral-100 flex items-center justify-end gap-2 bg-neutral-50/60">
          <button
            onClick={onClose}
            className="px-3 py-1.5 text-xs text-neutral-600 hover:text-neutral-900 cursor-pointer"
          >
            Cancel
          </button>
          <button
            onClick={handleSaveAll}
            className="px-4 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer"
          >
            Save Changes & Re-optimize
          </button>
        </div>
      </div>
    </div>
  );
};
