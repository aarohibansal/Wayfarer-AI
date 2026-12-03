import React, { useState } from 'react';
import { DaySchedule, TripConfig, Place, BlockedPeriod } from '../types/itinerary';
import { Download, FileText, Copy, Check, Share2 } from 'lucide-react';
import { formatTime12 } from '../utils/geo';

interface ExportModalProps {
  tripConfig: TripConfig;
  allDaysSchedules: DaySchedule[];
  places: Place[];
  blockedPeriods: BlockedPeriod[];
  onClose: () => void;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  tripConfig,
  allDaysSchedules,
  places,
  blockedPeriods,
  onClose,
}) => {
  const [copied, setCopied] = useState(false);

  // Generate CSV string
  const generateCSV = (): string => {
    const headers = [
      'Day',
      'Date',
      'Arrival Time',
      'Departure Time',
      'Stop Name',
      'Type',
      'Priority',
      'Duration (min)',
      'Travel Mode From Prior',
      'Travel Time (min)',
      'Distance (km)',
      'Address',
    ];

    const rows: string[][] = [];

    allDaysSchedules.forEach((day) => {
      day.stops.forEach((stop) => {
        rows.push([
          `Day ${day.dayNumber}`,
          day.dateStr,
          formatTime12(stop.arrivalTime),
          formatTime12(stop.departureTime),
          `"${stop.title.replace(/"/g, '""')}"`,
          stop.category || stop.kind,
          stop.place?.priority || (stop.kind === 'blocked_period' ? 'Hard Lock' : ''),
          stop.durationMinutes.toString(),
          stop.legBefore ? stop.legBefore.chosenMode : '',
          stop.legBefore ? stop.legBefore.durationMinutes.toString() : '0',
          stop.legBefore ? stop.legBefore.distanceKm.toString() : '0',
          `"${(stop.place?.address || '').replace(/"/g, '""')}"`,
        ]);
      });
    });

    return [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
  };

  const handleDownloadCSV = () => {
    const csvContent = generateCSV();
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `${tripConfig.title.replace(/\s+/g, '_')}_Itinerary.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleDownloadJSON = () => {
    const tripBundle = {
      tripConfig,
      places,
      blockedPeriods,
      exportedAt: new Date().toISOString(),
    };
    const jsonStr = JSON.stringify(tripBundle, null, 2);
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `${tripConfig.title.replace(/\s+/g, '_')}_Backup.json`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const generateMarkdown = (): string => {
    let md = `# ${tripConfig.title}\n`;
    md += `**Destination:** ${tripConfig.destination}\n`;
    md += `**Dates:** ${tripConfig.startDate} (${tripConfig.numDays} Days)\n`;
    md += `**Hotel Base:** ${tripConfig.hotel.name} (${tripConfig.hotel.address})\n\n`;

    allDaysSchedules.forEach((day) => {
      md += `## Day ${day.dayNumber} - ${day.dateStr}\n`;
      md += `*Pacing:* ${day.pacing} | *Transit:* ${day.totalTravelMinutes}m | *Distance:* ${day.totalDistanceKm} km\n\n`;

      day.stops.forEach((s, idx) => {
        if (s.legBefore) {
          md += `  ↓ *${s.legBefore.chosenMode} (${s.legBefore.durationMinutes}m, ${s.legBefore.distanceKm} km)*\n`;
        }
        md += `- **${formatTime12(s.arrivalTime)} - ${formatTime12(s.departureTime)}**: ${s.title}`;
        if (s.place?.priority) md += ` [${s.place.priority}]`;
        if (s.kind === 'blocked_period') md += ` [LOCKED BOOKING]`;
        md += '\n';
      });
      md += '\n';
    });

    return md;
  };

  const handleCopyMarkdown = () => {
    const md = generateMarkdown();
    navigator.clipboard.writeText(md);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="fixed inset-0 z-50 bg-neutral-900/40 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-neutral-200 shadow-xl max-w-md w-full p-5 space-y-4">
        <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
          <div className="flex items-center gap-2">
            <Share2 className="w-4 h-4 text-slate-800" />
            <h3 className="font-bold text-neutral-900 text-sm">Export & Share Itinerary</h3>
          </div>
          <button
            onClick={onClose}
            className="text-neutral-400 hover:text-neutral-700 text-sm font-semibold cursor-pointer"
          >
            ✕
          </button>
        </div>

        <p className="text-xs text-neutral-600 leading-relaxed">
          Export your explainable daily routes, complete with calculated transit legs, operating hours, and hard bookings.
        </p>

        <div className="space-y-2">
          {/* CSV Download Button */}
          <button
            onClick={handleDownloadCSV}
            className="w-full p-3 bg-neutral-50 hover:bg-neutral-100 border border-neutral-200 rounded-xl flex items-center justify-between text-left transition-colors cursor-pointer group"
          >
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-700">
                <FileText className="w-4 h-4" />
              </div>
              <div>
                <span className="font-bold text-xs text-neutral-900 block group-hover:text-emerald-700">
                  Export Itinerary CSV
                </span>
                <span className="text-[11px] text-neutral-500">
                  Spreadsheet format for Google Sheets / Excel
                </span>
              </div>
            </div>
            <Download className="w-4 h-4 text-neutral-400 group-hover:text-neutral-700" />
          </button>

          {/* Copy Markdown */}
          <button
            onClick={handleCopyMarkdown}
            className="w-full p-3 bg-neutral-50 hover:bg-neutral-100 border border-neutral-200 rounded-xl flex items-center justify-between text-left transition-colors cursor-pointer group"
          >
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-700">
                <Copy className="w-4 h-4" />
              </div>
              <div>
                <span className="font-bold text-xs text-neutral-900 block group-hover:text-blue-700">
                  {copied ? 'Copied to Clipboard!' : 'Copy Formatted Markdown'}
                </span>
                <span className="text-[11px] text-neutral-500">
                  Ready to paste into Notion, Notes, or Email
                </span>
              </div>
            </div>
            {copied ? (
              <Check className="w-4 h-4 text-emerald-600" />
            ) : (
              <Copy className="w-4 h-4 text-neutral-400 group-hover:text-neutral-700" />
            )}
          </button>

          {/* Full JSON Backup */}
          <button
            onClick={handleDownloadJSON}
            className="w-full p-3 bg-neutral-50 hover:bg-neutral-100 border border-neutral-200 rounded-xl flex items-center justify-between text-left transition-colors cursor-pointer group"
          >
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-purple-50 border border-purple-200 flex items-center justify-center text-purple-700">
                <Download className="w-4 h-4" />
              </div>
              <div>
                <span className="font-bold text-xs text-neutral-900 block group-hover:text-purple-700">
                  Download Full JSON Backup
                </span>
                <span className="text-[11px] text-neutral-500">
                  Preserves all constraints, coordinates, and preferences
                </span>
              </div>
            </div>
            <Download className="w-4 h-4 text-neutral-400 group-hover:text-neutral-700" />
          </button>
        </div>
      </div>
    </div>
  );
};
