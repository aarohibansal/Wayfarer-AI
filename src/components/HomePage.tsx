import React from 'react';
import { TripConfig, Place, BlockedPeriod, TransportMode } from '../types/itinerary';
import {
  Compass,
  Plus,
  MapPin,
  Building,
  Calendar,
  ArrowRight,
  Trash2,
  Sparkles,
  Footprints,
  RotateCcw,
} from 'lucide-react';

export interface TripItem {
  id: string;
  config: TripConfig;
  places: Place[];
  blockedPeriods: BlockedPeriod[];
  legModeOverrides?: Record<string, TransportMode>;
  createdAt?: number;
}

interface HomePageProps {
  trips: TripItem[];
  onSelectTrip: (tripId: string) => void;
  onCreateNewTrip: () => void;
  onDeleteTrip: (tripId: string, e: React.MouseEvent) => void;
  onRestoreSamples: () => void;
}

export const HomePage: React.FC<HomePageProps> = ({
  trips,
  onSelectTrip,
  onCreateNewTrip,
  onDeleteTrip,
  onRestoreSamples,
}) => {
  return (
    <div className="flex-1 flex flex-col">
      {/* 1. Inviting Hero Section */}
      <section className="bg-gradient-to-b from-white to-neutral-50/50 border-b border-neutral-200/80 px-6 py-12 sm:py-16 text-center">
        <div className="max-w-3xl mx-auto space-y-4">
          <div className="inline-flex items-center gap-2 px-3 py-1 bg-amber-50 border border-amber-200/80 rounded-full text-xs font-semibold text-amber-900 shadow-2xs">
            <Sparkles className="w-3.5 h-3.5 text-amber-600" />
            <span>Smart Route Optimization · DBSCAN Clustering</span>
          </div>

          <h1 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold text-neutral-950 tracking-tight leading-tight">
            Your Personal Travel Planner
          </h1>

          <p className="text-sm sm:text-base text-neutral-600 leading-relaxed max-w-2xl mx-auto">
            Organize traveler-selected places into feasible, personalized daily routes. Pick your spots, cafés, and hotels—the engine clusters them geographically, schedules timings, and lets you drag and drop visit order.
          </p>

          <div className="pt-2 flex items-center justify-center gap-3">
            <button
              onClick={onCreateNewTrip}
              className="px-6 py-3 bg-slate-900 hover:bg-slate-800 text-white font-bold text-sm rounded-xl transition-all shadow-md hover:shadow-lg flex items-center gap-2 cursor-pointer transform hover:-translate-y-0.5"
            >
              <Plus className="w-4 h-4" />
              <span>Create New Trip</span>
            </button>
          </div>
        </div>
      </section>

      {/* 2. Itinerary Boxes Grid (Newer itineraries added from left) */}
      <section className="max-w-6xl w-full mx-auto p-6 sm:p-8 flex-1">
        <div className="flex items-center justify-between mb-6">
          <div>
            <h2 className="text-lg font-extrabold text-neutral-900 tracking-tight">
              Your Itineraries
            </h2>
            <p className="text-xs text-neutral-500 mt-0.5">
              Select any trip to view its daily routes, editable destinations, and drag-and-drop schedule.
            </p>
          </div>

          {trips.length > 0 && (
            <button
              onClick={onCreateNewTrip}
              className="text-xs font-bold text-neutral-900 hover:text-blue-600 flex items-center gap-1 cursor-pointer transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>+ New Itinerary</span>
            </button>
          )}
        </div>

        {/* The Grid of Boxes */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {/* Box 1: Create New Trip Card (always at top-left so new trips appear from left) */}
          <div
            onClick={onCreateNewTrip}
            className="group rounded-2xl border-2 border-dashed border-neutral-300 hover:border-slate-900 bg-white/70 hover:bg-white p-6 flex flex-col items-center justify-center text-center transition-all cursor-pointer min-h-[220px] shadow-2xs hover:shadow-md"
          >
            <div className="w-12 h-12 rounded-xl bg-neutral-100 group-hover:bg-slate-900 group-hover:text-white flex items-center justify-center text-neutral-600 transition-colors mb-3">
              <Plus className="w-6 h-6" />
            </div>
            <h3 className="font-bold text-sm text-neutral-900 group-hover:text-slate-900">
              Create New Trip
            </h3>
            <p className="text-xs text-neutral-500 mt-1 max-w-[200px]">
              Add destination, duration, and spots. AI groups them into days & timings.
            </p>
          </div>

          {/* Existing Trip Boxes (newest trips listed first from the left) */}
          {trips.map((trip) => {
            const spotCount = trip.places.length;
            const hotelName = trip.config.hotel?.name || 'Hotel Base';
            const sampleSpots = trip.places.slice(0, 3).map((p) => p.name);

            return (
              <div
                key={trip.id}
                onClick={() => onSelectTrip(trip.id)}
                className="group relative rounded-2xl border border-neutral-200/90 bg-white hover:border-neutral-400 p-5 flex flex-col justify-between transition-all cursor-pointer shadow-xs hover:shadow-md"
              >
                <div>
                  {/* Top Pill / Badge row */}
                  <div className="flex items-center justify-between gap-2 mb-2.5">
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-700 bg-blue-50 px-2.5 py-0.5 rounded-full">
                      <MapPin className="w-3 h-3 text-blue-600" />
                      <span>{trip.config.destination}</span>
                    </span>

                    <span className="text-xs font-mono font-bold text-neutral-700 bg-neutral-100 px-2 py-0.5 rounded-md">
                      {trip.config.numDays} Days
                    </span>
                  </div>

                  {/* Trip Title */}
                  <h3 className="text-base font-extrabold text-neutral-900 group-hover:text-blue-600 transition-colors leading-snug">
                    {trip.config.title}
                  </h3>

                  {/* Hotel Base */}
                  <div className="flex items-center gap-1.5 text-xs text-neutral-500 mt-2">
                    <Building className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                    <span className="truncate">{hotelName}</span>
                  </div>

                  {/* Sample Spots preview */}
                  {sampleSpots.length > 0 && (
                    <div className="mt-3 pt-2.5 border-t border-neutral-100">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-400 block mb-1">
                        Destinations Included ({spotCount}):
                      </span>
                      <div className="flex flex-wrap gap-1">
                        {sampleSpots.map((spot, sIdx) => (
                          <span
                            key={sIdx}
                            className="text-[11px] bg-neutral-50 text-neutral-700 border border-neutral-200 px-2 py-0.5 rounded-md truncate max-w-[170px]"
                          >
                            {spot}
                          </span>
                        ))}
                        {spotCount > 3 && (
                          <span className="text-[11px] text-neutral-400 self-center">
                            +{spotCount - 3} more
                          </span>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* Card Footer Actions */}
                <div className="mt-4 pt-3 border-t border-neutral-100 flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-900 flex items-center gap-1 group-hover:translate-x-0.5 transition-transform">
                    <span>View Daily Schedule</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </span>

                  {/* Delete Button */}
                  <button
                    type="button"
                    aria-label={`Delete trip ${trip.config.title}`}
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => onDeleteTrip(trip.id, e)}
                    title="Delete this itinerary"
                    className="p-1.5 text-neutral-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Empty state if all trips deleted */}
        {trips.length === 0 && (
          <div className="mt-8 text-center p-8 bg-white border border-neutral-200 rounded-2xl max-w-md mx-auto space-y-3">
            <div className="w-10 h-10 rounded-full bg-neutral-100 flex items-center justify-center text-neutral-500 mx-auto">
              <Compass className="w-5 h-5" />
            </div>
            <h3 className="font-bold text-sm text-neutral-900">No trips yet</h3>
            <p className="text-xs text-neutral-500">
              Create your first custom trip or restore the sample itineraries.
            </p>
            <div className="pt-2 flex justify-center gap-2">
              <button
                onClick={onCreateNewTrip}
                className="px-4 py-2 bg-slate-900 text-white font-bold text-xs rounded-lg cursor-pointer"
              >
                + Create Trip
              </button>
              <button
                onClick={onRestoreSamples}
                className="px-4 py-2 bg-neutral-100 hover:bg-neutral-200 text-neutral-800 font-semibold text-xs rounded-lg cursor-pointer flex items-center gap-1"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Restore Tokyo & Spain</span>
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
