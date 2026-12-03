import React, { useState } from 'react';
import {
  RestaurantCandidate,
  ScoredRestaurantRecommendation,
} from '../types/itinerary';
import { formatDuration } from '../utils/geo';
import { formatOperatingHoursLabel } from '../utils/operatingHours';
import {
  AlertTriangle,
  Bookmark,
  Check,
  Clock,
  ExternalLink,
  MapPin,
  Navigation,
  Phone,
  Plus,
  ShieldAlert,
  Star,
} from 'lucide-react';

interface RestaurantDetailModalProps {
  recommendation: ScoredRestaurantRecommendation;
  isSaved?: boolean;
  isMustVisit?: boolean;
  defaultDurationMin?: number;
  onAddToItinerary: (candidate: RestaurantCandidate, durationMin: number) => void;
  onSaveForLater?: (candidate: RestaurantCandidate, markMustVisit?: boolean) => void;
  onClose: () => void;
}

const DURATION_PRESETS = [
  { label: '30m Coffee / Café', min: 30 },
  { label: '45m Quick Meal', min: 45 },
  { label: '60m Sit-Down', min: 60 },
  { label: '75m Dining', min: 75 },
  { label: '90m Slow Meal', min: 90 },
];

export const RestaurantDetailModal: React.FC<RestaurantDetailModalProps> = ({
  recommendation,
  isSaved = false,
  isMustVisit = false,
  defaultDurationMin,
  onAddToItinerary,
  onSaveForLater,
  onClose,
}) => {
  const { candidate, dietaryResult, scoreBreakdown } = recommendation;
  const [durationMin, setDurationMin] = useState<number>(
    defaultDurationMin || recommendation.suggestedDurationMin || 60
  );

  return (
    <div className="fixed inset-0 z-50 bg-neutral-900/45 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-neutral-200 shadow-xl max-w-xl w-full max-h-[90vh] flex flex-col overflow-hidden text-xs">
        {/* Header */}
        <div className="p-4 border-b border-neutral-100 flex items-start justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-base font-bold text-neutral-900 truncate">{candidate.name}</h3>
              <span className="font-mono text-[11px] font-semibold text-neutral-700 bg-neutral-100 px-1.5 py-0.5 rounded tabular-nums">
                Score {recommendation.totalScore}/100
              </span>
            </div>
            <p className="text-neutral-600 font-medium">
              {candidate.cuisineLabel}
              {candidate.priceTier ? ` · ${candidate.priceTier}` : ''}
              {candidate.rating ? ` · ★ ${candidate.rating.toFixed(1)}` : ''}
              {` · Source: ${candidate.source}`}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-neutral-400 hover:text-neutral-800 font-semibold p-1 cursor-pointer"
          >
            ✕
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* Location & Links */}
          <div className="p-3 bg-neutral-50 border border-neutral-200 rounded-xl space-y-2">
            <div className="flex items-start gap-2 text-neutral-800">
              <MapPin className="w-3.5 h-3.5 text-neutral-500 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="font-medium">{candidate.address}</p>
                <p className="text-[11px] font-mono text-neutral-500 tabular-nums">
                  GPS {candidate.lat.toFixed(5)}, {candidate.lng.toFixed(5)}
                  {recommendation.clusterId >= 0
                    ? ` · DBSCAN Cluster #${recommendation.clusterId + 1} (${recommendation.clusterSize} venues nearby)`
                    : ' · Standalone spot (DBSCAN noise preserved)'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4 pt-1 text-[11px] text-neutral-600">
              <span className="flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-neutral-500" />
                <span>
                  {candidate.openHours
                    ? formatOperatingHoursLabel(candidate.openHours, candidate.openHours.is24Hours)
                    : candidate.openingHoursRaw
                    ? `Hours (verify): ${candidate.openingHoursRaw}`
                    : 'Opening hours unverified'}
                </span>
              </span>
              {candidate.phone && (
                <span className="flex items-center gap-1">
                  <Phone className="w-3.5 h-3.5 text-neutral-500" />
                  <span>{candidate.phone}</span>
                </span>
              )}
              {(candidate.menuUrl || candidate.website) && (
                <a
                  href={candidate.menuUrl || candidate.website}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sky-700 hover:underline font-semibold flex items-center gap-1"
                >
                  <span>{candidate.menuUrl ? 'View Menu / Website' : 'Visit Website'}</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          </div>

          {/* Route Convenience & Detour */}
          <div className="p-3 bg-white border border-neutral-200 rounded-xl space-y-2">
            <h4 className="font-bold text-neutral-900 flex items-center gap-1.5">
              <Navigation className="w-3.5 h-3.5 text-neutral-600" />
              <span>Route Convenience & Detour Impact</span>
            </h4>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="p-2 bg-neutral-50 rounded-lg border border-neutral-200">
                <span className="text-[10px] text-neutral-500 block">From Anchor</span>
                <span className="font-mono font-bold text-neutral-900 tabular-nums">
                  {recommendation.travelToRestaurantMin !== null
                    ? `${recommendation.travelToRestaurantMin} min (${recommendation.distanceFromAnchorKm.toFixed(2)} km)`
                    : 'Distance unverified'}
                </span>
              </div>
              <div className="p-2 bg-neutral-50 rounded-lg border border-neutral-200">
                <span className="text-[10px] text-neutral-500 block">To Next Stop</span>
                <span className="font-mono font-bold text-neutral-900 tabular-nums">
                  {recommendation.travelToNextMin !== null
                    ? `${recommendation.travelToNextMin} min`
                    : '—'}
                </span>
              </div>
              <div className="p-2 bg-neutral-50 rounded-lg border border-neutral-200">
                <span className="text-[10px] text-neutral-500 block">Added Detour</span>
                <span className="font-mono font-bold text-neutral-900 tabular-nums">
                  {recommendation.detourAdditionalMinutes !== null
                    ? `+${recommendation.detourAdditionalMinutes} min`
                    : '—'}
                </span>
              </div>
            </div>
            <p className="text-[11px] text-neutral-600 leading-relaxed">
              {recommendation.reasonSummary} · {recommendation.fitMessage}
            </p>
          </div>

          {/* Dietary & Allergy Transparency */}
          <div
            className={`p-3 rounded-xl border space-y-1.5 ${
              dietaryResult.allergenCrossContactRisk || dietaryResult.suitabilityStatus === 'unverified'
                ? 'bg-amber-50/70 border-amber-200'
                : 'bg-emerald-50/60 border-emerald-200'
            }`}
          >
            <div className="flex items-center gap-1.5 font-bold text-neutral-900">
              {dietaryResult.allergenCrossContactRisk ? (
                <ShieldAlert className="w-3.5 h-3.5 text-amber-700" />
              ) : (
                <Check className="w-3.5 h-3.5 text-emerald-700" />
              )}
              <span>Dietary & Allergy Disclosure: {dietaryResult.statusLabel}</span>
            </div>

            {dietaryResult.matchedTags.length > 0 && (
              <p className="text-[11px] text-neutral-700">
                Recorded venue tags: {dietaryResult.matchedTags.join(' · ')}
              </p>
            )}

            {dietaryResult.warnings.length > 0 && (
              <ul className="space-y-1 pt-0.5">
                {dietaryResult.warnings.map((w, i) => (
                  <li key={i} className="text-[11px] text-amber-950 flex items-start gap-1.5">
                    <AlertTriangle className="w-3 h-3 text-amber-700 shrink-0 mt-0.5" />
                    <span>{w}</span>
                  </li>
                ))}
              </ul>
            )}

            <p className="text-[10px] text-neutral-500 pt-0.5">
              Scoring breakdown (normalized for available fields): Dietary{' '}
              <span className="font-mono tabular-nums">{scoreBreakdown.dietary}%</span> · Convenience{' '}
              <span className="font-mono tabular-nums">{scoreBreakdown.travelConvenience}%</span> · Cuisine{' '}
              <span className="font-mono tabular-nums">{scoreBreakdown.cuisine}%</span> · Hours{' '}
              <span className="font-mono tabular-nums">{scoreBreakdown.openingHours}%</span>
              {candidate.priceTier && (
                <>
                  {' '}
                  · Budget <span className="font-mono tabular-nums">{scoreBreakdown.budget}%</span>
                </>
              )}
              {candidate.rating && (
                <>
                  {' '}
                  · Rating <span className="font-mono tabular-nums">{scoreBreakdown.rating}%</span>
                </>
              )}
            </p>
          </div>

          {/* Configurable Meal Duration */}
          <div className="p-3 bg-neutral-50 border border-neutral-200 rounded-xl space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-bold text-neutral-900">Planned Dining Duration</span>
              <span className="font-mono font-bold text-neutral-900 tabular-nums">
                {formatDuration(durationMin)}
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {DURATION_PRESETS.map((preset) => (
                <button
                  key={preset.min}
                  type="button"
                  onClick={() => setDurationMin(preset.min)}
                  className={`px-2 py-1 rounded-md border text-[11px] font-semibold cursor-pointer ${
                    durationMin === preset.min
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-neutral-700 border-neutral-300 hover:bg-neutral-100'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
              <div className="flex items-center gap-1 ml-auto">
                <input
                  type="number"
                  min={15}
                  max={240}
                  step={5}
                  value={durationMin}
                  onChange={(e) => setDurationMin(Math.max(15, parseInt(e.target.value, 10) || 45))}
                  className="w-16 px-2 py-1 border border-neutral-300 rounded-md bg-white font-mono text-[11px] tabular-nums"
                />
                <span className="text-[11px] text-neutral-500">min</span>
              </div>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="p-4 border-t border-neutral-100 bg-neutral-50/70 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {onSaveForLater && (
              <>
                <button
                  type="button"
                  onClick={() => onSaveForLater(candidate, false)}
                  className={`px-3 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                    isSaved
                      ? 'bg-sky-50 border-sky-300 text-sky-900'
                      : 'bg-white border-neutral-300 text-neutral-700 hover:bg-neutral-100'
                  }`}
                >
                  <Bookmark className="w-3.5 h-3.5" />
                  <span>{isSaved ? 'Saved to Trip' : 'Save for Later'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onSaveForLater(candidate, true)}
                  className={`px-3 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                    isMustVisit
                      ? 'bg-amber-100 border-amber-400 text-amber-950'
                      : 'bg-white border-neutral-300 text-neutral-700 hover:bg-amber-50'
                  }`}
                >
                  <Star className="w-3.5 h-3.5" />
                  <span>{isMustVisit ? 'Must-Visit' : 'Mark Must-Visit'}</span>
                </button>
              </>
            )}
          </div>

          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 text-neutral-600 hover:text-neutral-900 cursor-pointer"
            >
              Close
            </button>
            <button
              type="button"
              onClick={() => {
                onAddToItinerary(candidate, durationMin);
                onClose();
              }}
              className="px-4 py-1.5 bg-slate-900 hover:bg-slate-800 text-white font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add to Itinerary ({durationMin}m)</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
