import React, { useState } from 'react';
import { BlockedPeriod } from '../types/itinerary';
import { Coffee, Clock, X, Sparkles, Building, Check, Moon, ShoppingBag, Shirt } from 'lucide-react';
import { formatDuration } from '../utils/geo';

interface AddHotelBreakModalProps {
  hotelName: string;
  numDays: number;
  activeDay: number;
  existingBreak?: BlockedPeriod | null;
  onSaveBreak: (breakData: {
    id?: string;
    day: number;
    startTime: string;
    durationMin: number;
    title: string;
    notes?: string;
  }) => void;
  onClose: () => void;
}

const DURATION_PRESETS = [
  { label: '1 hr', value: 60 },
  { label: '1.5 hrs', value: 90 },
  { label: '2 hrs', value: 120 },
  { label: '2.5 hrs', value: 150 },
  { label: '3 hrs', value: 180 },
  { label: '4 hrs', value: 240 },
  { label: '5 hrs', value: 300 },
];

const PURPOSE_TEMPLATES = [
  { label: 'Shower & Freshen Up', icon: Sparkles, text: 'Hotel Break: Freshen Up & Rest' },
  { label: 'Afternoon Nap', icon: Moon, text: 'Hotel Break: Afternoon Nap & Recharge' },
  { label: 'Coffee & Relax', icon: Coffee, text: 'Hotel Break: Coffee & Relax' },
  { label: 'Drop Shopping Bags', icon: ShoppingBag, text: 'Hotel Break: Drop Bags & Unwind' },
  { label: 'Change for Dinner', icon: Shirt, text: 'Hotel Break: Change Clothes for Evening' },
];

export const AddHotelBreakModal: React.FC<AddHotelBreakModalProps> = ({
  hotelName,
  numDays,
  activeDay,
  existingBreak,
  onSaveBreak,
  onClose,
}) => {
  const [day, setDay] = useState(existingBreak?.day || activeDay);
  const [startTime, setStartTime] = useState(existingBreak?.startTime || '14:30');

  // Compute duration if existing break has startTime & endTime
  const initialDuration = existingBreak
    ? Math.max(
        60,
        Math.min(
          300,
          (() => {
            const [sh, sm] = existingBreak.startTime.split(':').map(Number);
            const [eh, em] = existingBreak.endTime.split(':').map(Number);
            return (eh * 60 + em) - (sh * 60 + sm);
          })()
        )
      )
    : 120; // Default 2 hours

  const [durationMin, setDurationMin] = useState(initialDuration);
  const [title, setTitle] = useState(
    existingBreak?.title || 'Hotel Break: Freshen Up & Rest'
  );
  const [notes, setNotes] = useState(existingBreak?.notes || '');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveBreak({
      id: existingBreak?.id,
      day,
      startTime,
      durationMin,
      title: title.trim() || 'Hotel Break: Freshen Up & Rest',
      notes: notes.trim(),
    });
  };

  return (
    <div className="fixed inset-0 z-50 bg-neutral-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white border border-neutral-200 rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="p-5 border-b border-neutral-100 flex items-center justify-between bg-amber-50/60">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-100 flex items-center justify-center text-amber-800">
              <Coffee className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-extrabold text-base text-neutral-950">
                {existingBreak ? 'Edit Hotel Break' : 'Add Hotel Break & Freshen Up'}
              </h3>
              <p className="text-xs text-neutral-500">
                Scheduled rest window at {hotelName}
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
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {/* Day & Start Time */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-bold text-neutral-700 block mb-1">
                Target Day
              </label>
              <select
                value={day}
                onChange={(e) => setDay(parseInt(e.target.value, 10))}
                className="w-full px-3 py-2 border border-neutral-300 rounded-xl text-xs font-semibold bg-white cursor-pointer"
              >
                {Array.from({ length: numDays }, (_, i) => i + 1).map((d) => (
                  <option key={d} value={d}>
                    Day {d} {d === activeDay ? '(Current Active Day)' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-xs font-bold text-neutral-700 block mb-1 flex items-center gap-1">
                <Clock className="w-3.5 h-3.5 text-neutral-400" />
                <span>Break Start Time</span>
              </label>
              <input
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                required
                className="w-full px-3 py-2 border border-neutral-300 rounded-xl text-xs font-mono font-bold"
              />
            </div>
          </div>

          {/* Freshen Up / Break Duration (1 hr to 5 hrs) */}
          <div className="space-y-2 pt-1 border-t border-neutral-100">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-neutral-700">
                Break / Freshen-Up Duration
              </label>
              <span className="font-mono text-xs font-bold text-amber-900 bg-amber-100 px-2 py-0.5 rounded-md">
                {formatDuration(durationMin)} ({durationMin} min)
              </span>
            </div>

            {/* Quick Duration Chips (1h to 5h) */}
            <div className="flex flex-wrap gap-1.5">
              {DURATION_PRESETS.map((p) => {
                const isSelected = durationMin === p.value;
                return (
                  <button
                    key={p.value}
                    type="button"
                    onClick={() => setDurationMin(p.value)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-amber-600 text-white shadow-xs font-bold'
                        : 'bg-neutral-100 hover:bg-amber-50 text-neutral-700 border border-neutral-200'
                    }`}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>

            {/* Range Slider for Fine-Tuning Duration from 1 hr to 5 hrs */}
            <div className="pt-2 px-1">
              <input
                type="range"
                min={60}
                max={300}
                step={15}
                value={durationMin}
                onChange={(e) => setDurationMin(parseInt(e.target.value, 10))}
                className="w-full accent-amber-600 cursor-pointer"
              />
              <div className="flex justify-between text-[10px] text-neutral-400 font-mono mt-0.5">
                <span>1 hr (Min)</span>
                <span>2 hrs</span>
                <span>3 hrs</span>
                <span>4 hrs</span>
                <span>5 hrs (Max)</span>
              </div>
            </div>
          </div>

          {/* Purpose Templates */}
          <div className="space-y-1.5 pt-1 border-t border-neutral-100">
            <label className="text-xs font-bold text-neutral-700 block">
              Quick Break Purpose
            </label>
            <div className="flex flex-wrap gap-1.5">
              {PURPOSE_TEMPLATES.map((tmpl) => {
                const Icon = tmpl.icon;
                const isSelected = title === tmpl.text;
                return (
                  <button
                    key={tmpl.label}
                    type="button"
                    onClick={() => setTitle(tmpl.text)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors flex items-center gap-1 cursor-pointer ${
                      isSelected
                        ? 'bg-neutral-900 text-white font-bold'
                        : 'bg-neutral-50 hover:bg-neutral-100 text-neutral-700 border border-neutral-200'
                    }`}
                  >
                    <Icon className="w-3 h-3 text-amber-600" />
                    <span>{tmpl.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Break Title */}
          <div className="space-y-1">
            <label className="text-xs font-bold text-neutral-700 block">
              Timeline Label
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Hotel Break: Freshen Up & Rest"
              className="w-full px-3 py-2 border border-neutral-300 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-500 font-medium"
            />
          </div>

          {/* Hotel Location Reminder */}
          <div className="p-3 bg-neutral-50 rounded-xl border border-neutral-200 text-xs text-neutral-600 flex items-center gap-2">
            <Building className="w-4 h-4 text-blue-600 shrink-0" />
            <span className="truncate">
              Base Accommodation: <strong>{hotelName}</strong>
            </span>
          </div>

          {/* Actions */}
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
              className="px-5 py-2 bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs rounded-xl shadow-xs transition-colors cursor-pointer flex items-center gap-1.5"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{existingBreak ? 'Save Changes' : 'Add Hotel Break'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
