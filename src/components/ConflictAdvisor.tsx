import React, { useState } from 'react';
import { DaySchedule, TransportMode } from '../types/itinerary';
import {
  AlertTriangle,
  Sparkles,
  Check,
  ArrowRight,
  ShieldAlert,
  HelpCircle,
  Clock,
  Compass,
} from 'lucide-react';

interface ConflictAdvisorProps {
  daySchedule: DaySchedule;
  destination: string;
  onApplyAction: (actionType: string, payload: any) => void;
  onClose?: () => void;
}

export const ConflictAdvisor: React.FC<ConflictAdvisorProps> = ({
  daySchedule,
  destination,
  onApplyAction,
  onClose,
}) => {
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [aiRationale, setAiRationale] = useState<any | null>(null);
  const [appliedRecIds, setAppliedRecIds] = useState<Set<string>>(new Set());

  // Call Gemini Agent for deep plain-English route explanation & actionable recommendations
  const handleRequestAgentAudit = async () => {
    setIsAnalyzing(true);
    try {
      const res = await fetch('/api/agent/explain-route', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          destination,
          dayPlan: {
            dayNumber: daySchedule.dayNumber,
            date: daySchedule.dateStr,
            stops: daySchedule.stops.map((s) => ({
              title: s.title,
              kind: s.kind,
              arrivalTime: s.arrivalTime,
              departureTime: s.departureTime,
              durationMinutes: s.durationMinutes,
            })),
            totalTravelMinutes: daySchedule.totalTravelMinutes,
            totalVisitMinutes: daySchedule.totalVisitMinutes,
          },
          conflicts: daySchedule.conflicts,
          outliers: daySchedule.outliers.map((o) => ({
            name: o.name,
            priority: o.priority,
            category: o.category,
          })),
        }),
      });

      const data = await res.json();
      setAiRationale(data);
    } catch (err) {
      console.error(err);
      alert('Could not generate agent explanation.');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleApplyRec = (rec: any) => {
    onApplyAction(rec.type, {
      placeId: rec.targetPlaceId,
      targetDay: rec.suggestedDay,
      targetMode: rec.targetMode || 'taxi',
    });
    setAppliedRecIds((prev) => new Set([...prev, rec.id]));
  };

  return (
    <div className="bg-white border border-neutral-200 rounded-xl p-4 shadow-sm space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
        <div>
          <h3 className="font-bold text-neutral-900 text-sm flex items-center gap-2">
            <Compass className="w-4 h-4 text-slate-800" />
            <span>Explainable Route & Conflict Resolution</span>
          </h3>
          <p className="text-xs text-neutral-500 mt-0.5">
            Transparent breakdown of visit order, detected conflicts, and traveler approval options
          </p>
        </div>

        <button
          onClick={handleRequestAgentAudit}
          disabled={isAnalyzing}
          className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
        >
          <Sparkles className="w-3.5 h-3.5 text-amber-400" />
          <span>{isAnalyzing ? 'Auditing Route...' : 'Deep AI Audit'}</span>
        </button>
      </div>

      {/* Detected Conflicts Summary */}
      <div className="space-y-2">
        <h4 className="text-xs font-bold text-neutral-800 uppercase tracking-wider">
          Detected Scheduling Factors ({daySchedule.conflicts.length})
        </h4>

        {daySchedule.conflicts.length === 0 ? (
          <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800 flex items-center gap-2 font-medium">
            <Check className="w-4 h-4 text-emerald-600" />
            <span>No conflicts detected! All stops fit cleanly within operating hours and travel buffers.</span>
          </div>
        ) : (
          daySchedule.conflicts.map((conf) => (
            <div
              key={conf.id}
              className={`p-3 rounded-lg border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                conf.severity === 'critical'
                  ? 'bg-rose-50/60 border-rose-200 text-rose-950'
                  : 'bg-amber-50/60 border-amber-200 text-amber-950'
              }`}
            >
              <div className="space-y-1">
                <div className="flex items-center gap-1.5 font-bold">
                  <AlertTriangle
                    className={`w-3.5 h-3.5 ${
                      conf.severity === 'critical' ? 'text-rose-600' : 'text-amber-600'
                    }`}
                  />
                  <span>{conf.title}</span>
                </div>
                <p className="text-neutral-700 text-[11px] leading-relaxed">
                  {conf.description}
                </p>
              </div>

              {conf.suggestedAction && (
                <button
                  onClick={() =>
                    onApplyAction(conf.suggestedAction!.actionType, {
                      placeId: conf.suggestedAction!.targetPlaceId,
                      targetDay: conf.suggestedAction!.targetDay,
                      targetMode: conf.suggestedAction!.targetMode,
                    })
                  }
                  className="px-3 py-1.5 bg-white border border-neutral-300 hover:border-neutral-400 text-neutral-800 font-semibold rounded-md text-xs transition-colors shrink-0 cursor-pointer shadow-2xs"
                >
                  {conf.suggestedAction.label}
                </button>
              )}
            </div>
          ))
        )}
      </div>

      {/* AI Agent Narrative & Actionable Recommendations */}
      {aiRationale && (
        <div className="p-3.5 bg-neutral-50 border border-neutral-200 rounded-xl space-y-3">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-amber-600" />
            <span className="text-xs font-bold text-neutral-900">
              Agent Explanation & Pacing Analysis ({aiRationale.pacingScore})
            </span>
          </div>

          <p className="text-xs text-neutral-700 leading-relaxed font-medium">
            {aiRationale.summary}
          </p>

          <div className="text-xs text-neutral-600 bg-white p-2.5 rounded-lg border border-neutral-200 space-y-1">
            <span className="font-semibold text-neutral-800 block text-[11px] uppercase tracking-wider">
              Route Sequencing Logic:
            </span>
            <p className="leading-relaxed">{aiRationale.orderRationale}</p>
          </div>

          {aiRationale.comfortNotes && (
            <p className="text-xs text-neutral-600 italic">
              Traveler Comfort: {aiRationale.comfortNotes}
            </p>
          )}

          {/* Actionable Recommendations with 1-click Approval */}
          {aiRationale.actionableRecommendations &&
            aiRationale.actionableRecommendations.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-neutral-200">
                <span className="text-xs font-bold text-neutral-900 block">
                  Recommended Adjustments for Traveler Approval:
                </span>
                {aiRationale.actionableRecommendations.map((rec: any) => {
                  const isApplied = appliedRecIds.has(rec.id);
                  return (
                    <div
                      key={rec.id}
                      className="p-2.5 bg-white border border-neutral-200 rounded-lg flex items-center justify-between gap-3 text-xs"
                    >
                      <div>
                        <div className="font-bold text-neutral-900">{rec.title}</div>
                        <p className="text-neutral-600 text-[11px] mt-0.5">{rec.description}</p>
                        {rec.impact && (
                          <span className="inline-block mt-1 text-[10px] font-semibold text-emerald-800 bg-emerald-50 px-1.5 py-0.5 rounded">
                            {rec.impact}
                          </span>
                        )}
                      </div>

                      <button
                        onClick={() => handleApplyRec(rec)}
                        disabled={isApplied}
                        className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer shrink-0 ${
                          isApplied
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 cursor-default'
                            : 'bg-slate-900 hover:bg-slate-800 text-white'
                        }`}
                      >
                        {isApplied ? 'Applied' : 'Approve & Apply'}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
        </div>
      )}
    </div>
  );
};
