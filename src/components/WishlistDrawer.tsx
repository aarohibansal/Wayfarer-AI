import React, { useState } from 'react';
import { Place, PlaceCategory, Priority } from '../types/itinerary';
import {
  Plus,
  Sparkles,
  ClipboardPaste,
  CheckCircle2,
  Clock,
  Trash2,
  MapPin,
  ExternalLink,
  Search,
  Filter,
} from 'lucide-react';

interface WishlistDrawerProps {
  places: Place[];
  destination: string;
  numDays: number;
  onAddPlace: (place: Place) => void;
  onUpdatePlace: (place: Place) => void;
  onRemovePlace: (placeId: string) => void;
  onAllocatePlace: (placeId: string, day: number | null) => void;
}

export const WishlistDrawer: React.FC<WishlistDrawerProps> = ({
  places,
  destination,
  numDays,
  onAddPlace,
  onUpdatePlace,
  onRemovePlace,
  onAllocatePlace,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [filterCategory, setFilterCategory] = useState<string>('all');
  const [filterAllocation, setFilterAllocation] = useState<string>('all'); // all, unassigned, assigned

  // Single Add Form State
  const [isAddingOpen, setIsAddingOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState<PlaceCategory>('attraction');
  const [newAddress, setNewAddress] = useState('');
  const [newLat, setNewLat] = useState<number>(0);
  const [newLng, setNewLng] = useState<number>(0);
  const [newDuration, setNewDuration] = useState<number>(60);
  const [newPriority, setNewPriority] = useState<Priority>('preferred');
  const [newTimePref, setNewTimePref] = useState<'anytime' | 'morning' | 'afternoon' | 'evening'>('anytime');
  const [newSource, setNewSource] = useState('');
  const [newOpenTime, setNewOpenTime] = useState('09:00');
  const [newCloseTime, setNewCloseTime] = useState('18:00');
  const [newAssignDay, setNewAssignDay] = useState<number | null>(null);
  const [isResearching, setIsResearching] = useState(false);
  const [researchMessage, setResearchMessage] = useState<string | null>(null);

  // Batch Parser Modal State
  const [isBatchOpen, setIsBatchOpen] = useState(false);
  const [batchText, setBatchText] = useState('');
  const [isParsingBatch, setIsParsingBatch] = useState(false);
  const [parsedCandidates, setParsedCandidates] = useState<any[]>([]);

  // Filtered Places
  const filteredPlaces = places.filter((p) => {
    const matchesSearch =
      p.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      p.address.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (p.source && p.source.toLowerCase().includes(searchTerm.toLowerCase()));

    const matchesCat = filterCategory === 'all' || p.category === filterCategory;

    let matchesAlloc = true;
    if (filterAllocation === 'unassigned') matchesAlloc = p.assignedDay === null;
    if (filterAllocation === 'assigned') matchesAlloc = p.assignedDay !== null;

    return matchesSearch && matchesCat && matchesAlloc;
  });

  // Call Agentic Research for single place
  const handleAgenticResearch = async () => {
    if (!newName.trim()) return;
    setIsResearching(true);
    setResearchMessage('Searching verified hours, coordinates, and typical duration...');

    try {
      const res = await fetch('/api/agent/research-place', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ placeName: newName, destination }),
      });
      const data = await res.json();
      if (data && !data.error) {
        if (data.address) setNewAddress(data.address);
        if (data.lat) setNewLat(data.lat);
        if (data.lng) setNewLng(data.lng);
        if (data.category) setNewCategory(data.category);
        if (data.typicalDurationMin) setNewDuration(data.typicalDurationMin);
        if (data.openHours) {
          if (data.openHours.open) setNewOpenTime(data.openHours.open);
          if (data.openHours.close) setNewCloseTime(data.openHours.close);
        }
        setResearchMessage(`Research completed: ${data.verificationNotes || 'Found verified details'}`);
      } else {
        setResearchMessage('Could not find specific place online. Using manual values.');
      }
    } catch (err) {
      console.error(err);
      setResearchMessage('Agent research temporarily unavailable; manual entry active.');
    } finally {
      setIsResearching(false);
    }
  };

  const handleSaveSinglePlace = () => {
    if (!newName.trim()) return;
    const newPlace: Place = {
      id: `custom-place-${Date.now()}`,
      name: newName.trim(),
      category: newCategory,
      address: newAddress.trim() || `${newName}, ${destination}`,
      lat: newLat,
      lng: newLng,
      expectedDurationMin: newDuration,
      openHours: { open: newOpenTime, close: newCloseTime },
      preferredTimeOfDay: newTimePref,
      priority: newPriority,
      source: newSource.trim() || 'Manual traveler entry',
      verification: newLat !== 0 ? 'verified' : 'estimated',
      verificationNotes: newLat !== 0 ? 'Researched online' : 'Estimated location',
      assignedDay: newAssignDay,
    };

    onAddPlace(newPlace);
    // Reset form
    setNewName('');
    setNewAddress('');
    setNewLat(0);
    setNewLng(0);
    setNewDuration(60);
    setNewSource('');
    setResearchMessage(null);
    setIsAddingOpen(false);
  };

  // Call Agentic Batch Parser
  const handleParseBatch = async () => {
    if (!batchText.trim()) return;
    setIsParsingBatch(true);
    try {
      const res = await fetch('/api/agent/parse-places', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rawText: batchText, destination }),
      });
      const data = await res.json();
      if (data.extractedPlaces && data.extractedPlaces.length > 0) {
        setParsedCandidates(data.extractedPlaces);
      } else {
        alert('No distinct places could be extracted from text. Try pasting specific place names or captions.');
      }
    } catch (err) {
      console.error(err);
      alert('Error extracting places from text');
    } finally {
      setIsParsingBatch(false);
    }
  };

  const handleConfirmBatchAdd = () => {
    parsedCandidates.forEach((cand, idx) => {
      const place: Place = {
        id: `extracted-${Date.now()}-${idx}`,
        name: cand.name,
        category: cand.category || 'attraction',
        address: cand.address || `${cand.name}, ${destination}`,
        lat: cand.lat || 0,
        lng: cand.lng || 0,
        expectedDurationMin: cand.expectedDurationMin || 45,
        preferredTimeOfDay: cand.preferredTimeOfDay || 'anytime',
        priority: cand.priority || 'preferred',
        source: cand.sourceNote || 'Social media batch paste',
        verification: cand.lat !== 0 ? 'verified' : 'unverified',
        verificationNotes: cand.whyExtracted || 'Extracted by AI agent',
        assignedDay: null, // by default goes to unassigned wishlist
      };
      onAddPlace(place);
    });

    setParsedCandidates([]);
    setBatchText('');
    setIsBatchOpen(false);
  };

  return (
    <div className="space-y-4">
      {/* Top Action Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-3 bg-white border border-neutral-200 rounded-xl">
        <div className="flex items-center gap-2 flex-1 min-w-[260px]">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search places, categories, or notes..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 text-xs bg-neutral-50 border border-neutral-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
          </div>

          <select
            value={filterAllocation}
            onChange={(e) => setFilterAllocation(e.target.value)}
            className="text-xs py-1.5 px-2 bg-neutral-50 border border-neutral-200 rounded-lg text-neutral-700"
          >
            <option value="all">All Places ({places.length})</option>
            <option value="unassigned">
              Unassigned Wishlist ({places.filter((p) => p.assignedDay === null).length})
            </option>
            <option value="assigned">
              Scheduled ({places.filter((p) => p.assignedDay !== null).length})
            </option>
          </select>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setIsBatchOpen(true)}
            className="px-3 py-1.5 text-xs font-medium text-neutral-700 bg-neutral-100 hover:bg-neutral-200 rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            <ClipboardPaste className="w-3.5 h-3.5 text-neutral-600" />
            <span>Batch Paste Links / Notes</span>
          </button>

          <button
            onClick={() => setIsAddingOpen(!isAddingOpen)}
            className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer shadow-xs"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Single Place</span>
          </button>
        </div>
      </div>

      {/* Single Place Add Form Modal / Drawer */}
      {isAddingOpen && (
        <div className="p-4 bg-white border border-blue-200 rounded-xl shadow-sm space-y-3">
          <div className="flex items-center justify-between border-b border-neutral-100 pb-2">
            <h3 className="text-sm font-bold text-neutral-900 flex items-center gap-2">
              <span>Add Place or Custom Attraction</span>
            </h3>
            <button
              onClick={() => setIsAddingOpen(false)}
              className="text-xs text-neutral-400 hover:text-neutral-700 cursor-pointer"
            >
              Cancel
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2 space-y-1">
              <label className="text-[11px] font-semibold text-neutral-600 block">
                Place Name / Landmark
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="e.g. Blue Bottle Aoyama, Louvre, TeamLab"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="flex-1 px-3 py-1.5 text-xs border border-neutral-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500"
                />
                <button
                  type="button"
                  onClick={handleAgenticResearch}
                  disabled={isResearching || !newName.trim()}
                  className="px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 font-semibold text-xs rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Sparkles className="w-3.5 h-3.5 text-blue-600" />
                  <span>{isResearching ? 'Searching...' : 'AI Research'}</span>
                </button>
              </div>
              {researchMessage && (
                <p className="text-[11px] text-blue-800 bg-blue-50/70 p-1.5 rounded mt-1">
                  {researchMessage}
                </p>
              )}
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-neutral-600 block">
                Category
              </label>
              <select
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value as PlaceCategory)}
                className="w-full px-2.5 py-1.5 text-xs border border-neutral-300 rounded-lg bg-white"
              >
                <option value="attraction">Attraction / Sight</option>
                <option value="cafe">Café / Coffee</option>
                <option value="restaurant">Restaurant / Dining</option>
                <option value="museum">Museum / Gallery</option>
                <option value="shopping">Shopping Area</option>
                <option value="viewpoint">Viewpoint / Observation</option>
                <option value="park">Park / Nature</option>
                <option value="neighborhood">Neighborhood</option>
              </select>
            </div>

            <div className="sm:col-span-2 space-y-1">
              <label className="text-[11px] font-semibold text-neutral-600 block">
                Address / Location
              </label>
              <input
                type="text"
                placeholder="Street address in destination"
                value={newAddress}
                onChange={(e) => setNewAddress(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-neutral-300 rounded-lg"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-neutral-600 block">
                Expected Visit Duration
              </label>
              <select
                value={newDuration}
                onChange={(e) => setNewDuration(parseInt(e.target.value, 10))}
                className="w-full px-2.5 py-1.5 text-xs border border-neutral-300 rounded-lg bg-white"
              >
                <option value={30}>30 minutes (Quick stop)</option>
                <option value={45}>45 minutes</option>
                <option value={60}>1 hour (Standard)</option>
                <option value={90}>1.5 hours</option>
                <option value={120}>2 hours (Major visit)</option>
                <option value={180}>3 hours</option>
                <option value={240}>4 hours (Half Day visit)</option>
                <option value={300}>5 hours</option>
                <option value={360}>6 hours</option>
                <option value={480}>8 hours (Full Day excursion)</option>
                <option value={600}>10 hours</option>
                <option value={660}>11 hours (All Day visit)</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-neutral-600 block">
                Traveler Priority
              </label>
              <select
                value={newPriority}
                onChange={(e) => setNewPriority(e.target.value as Priority)}
                className="w-full px-2.5 py-1.5 text-xs border border-neutral-300 rounded-lg bg-white font-medium"
              >
                <option value="must_visit">Must Visit (Preserve rigidly)</option>
                <option value="preferred">Preferred (Try to fit)</option>
                <option value="optional">Optional (Can recommend removal)</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-neutral-600 block">
                Time Preference
              </label>
              <select
                value={newTimePref}
                onChange={(e) => setNewTimePref(e.target.value as any)}
                className="w-full px-2.5 py-1.5 text-xs border border-neutral-300 rounded-lg bg-white"
              >
                <option value="anytime">Anytime during day</option>
                <option value="morning">Morning (Early)</option>
                <option value="afternoon">Afternoon</option>
                <option value="evening">Evening / Sunset</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-neutral-600 block">
                Initial Allocation
              </label>
              <select
                value={newAssignDay ?? ''}
                onChange={(e) =>
                  setNewAssignDay(e.target.value ? parseInt(e.target.value, 10) : null)
                }
                className="w-full px-2.5 py-1.5 text-xs border border-neutral-300 rounded-lg bg-white"
              >
                <option value="">Unassigned (Wishlist)</option>
                {Array.from({ length: numDays }, (_, i) => i + 1).map((d) => (
                  <option key={d} value={d}>
                    Assign to Day {d}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-3 space-y-1">
              <label className="text-[11px] font-semibold text-neutral-600 block">
                Discovery Source / Note (Instagram, TikTok, YouTube, Friend)
              </label>
              <input
                type="text"
                placeholder="e.g. TikTok @tokyocafes reel, Google Maps saved pin"
                value={newSource}
                onChange={(e) => setNewSource(e.target.value)}
                className="w-full px-3 py-1.5 text-xs border border-neutral-300 rounded-lg"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-neutral-100">
            <button
              onClick={() => setIsAddingOpen(false)}
              className="px-3 py-1.5 text-xs text-neutral-600 hover:text-neutral-900 cursor-pointer"
            >
              Cancel
            </button>
            <button
              onClick={handleSaveSinglePlace}
              disabled={!newName.trim()}
              className="px-4 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer disabled:opacity-50"
            >
              Save Place to Wishlist
            </button>
          </div>
        </div>
      )}

      {/* Batch Paste Extraction Modal */}
      {isBatchOpen && (
        <div className="p-4 bg-white border border-purple-200 rounded-xl shadow-sm space-y-3">
          <div className="flex items-center justify-between border-b border-neutral-100 pb-2">
            <h3 className="text-sm font-bold text-neutral-900 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-purple-600" />
              <span>Extract Places from Social Media / Text Paste</span>
            </h3>
            <button
              onClick={() => setIsBatchOpen(false)}
              className="text-xs text-neutral-400 hover:text-neutral-700 cursor-pointer"
            >
              Cancel
            </button>
          </div>

          <p className="text-xs text-neutral-600">
            Paste raw captions, TikTok/Reel descriptions, itinerary notes, or a list of places. Wayfarer’s research agent will extract each spot with categories, durations, and priorities for your review.
          </p>

          <textarea
            rows={4}
            value={batchText}
            onChange={(e) => setBatchText(e.target.value)}
            placeholder="Paste text here, e.g.:
1. Blue Bottle Café Aoyama for early morning coffee
2. Nezu Museum Japanese garden
3. Shibuya Sky deck at sunset (must visit!)
4. Omoide Yokocho for evening yakitori"
            className="w-full p-2.5 text-xs border border-neutral-300 rounded-lg font-mono focus:ring-1 focus:ring-purple-500 focus:outline-none"
          />

          <div className="flex justify-between items-center">
            <span className="text-[11px] text-neutral-500">
              Destination context: <span className="font-semibold text-neutral-800">{destination}</span>
            </span>
            <button
              onClick={handleParseBatch}
              disabled={isParsingBatch || !batchText.trim()}
              className="px-4 py-1.5 text-xs font-semibold text-white bg-purple-700 hover:bg-purple-800 rounded-lg flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{isParsingBatch ? 'Analyzing Text...' : 'Parse Places'}</span>
            </button>
          </div>

          {/* Parsed Candidates Confirmation List */}
          {parsedCandidates.length > 0 && (
            <div className="mt-3 p-3 bg-purple-50/60 rounded-xl border border-purple-200 space-y-2">
              <div className="flex items-center justify-between text-xs font-bold text-purple-950">
                <span>Extracted Places ({parsedCandidates.length}) - Review Before Adding:</span>
              </div>
              <div className="space-y-1.5 max-h-[220px] overflow-y-auto pr-1">
                {parsedCandidates.map((cand, idx) => (
                  <div
                    key={idx}
                    className="p-2 bg-white rounded-lg border border-purple-100 flex items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <span className="font-bold text-neutral-900">{cand.name}</span>
                      <span className="text-neutral-400 mx-1">·</span>
                      <span className="text-neutral-500 capitalize">{cand.category}</span>
                      <span className="text-neutral-400 mx-1">·</span>
                      <span className="text-neutral-500 font-mono">{cand.expectedDurationMin}m</span>
                    </div>
                    <span className="text-[11px] text-purple-700 bg-purple-50 px-2 py-0.5 rounded font-medium">
                      {cand.priority}
                    </span>
                  </div>
                ))}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  onClick={() => setParsedCandidates([])}
                  className="px-3 py-1 text-xs text-neutral-600 hover:text-neutral-900 cursor-pointer"
                >
                  Clear
                </button>
                <button
                  onClick={handleConfirmBatchAdd}
                  className="px-4 py-1 text-xs font-semibold text-white bg-purple-700 hover:bg-purple-800 rounded-lg cursor-pointer"
                >
                  Confirm & Add to Wishlist
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Places Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
        {filteredPlaces.length === 0 ? (
          <div className="col-span-full p-8 text-center bg-white border border-dashed border-neutral-300 rounded-xl">
            <p className="text-xs text-neutral-500">No places match the selected filters.</p>
          </div>
        ) : (
          filteredPlaces.map((place) => (
            <div
              key={place.id}
              className={`p-3.5 bg-white border rounded-xl flex flex-col justify-between transition-all ${
                place.assignedDay === null
                  ? 'border-neutral-200 hover:border-neutral-300 shadow-2xs'
                  : 'border-blue-200/90 bg-blue-50/10 hover:border-blue-300'
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-2 mb-1.5">
                  <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
                    <span className="capitalize font-semibold text-neutral-700">
                      {place.category}
                    </span>
                    <span className="text-neutral-300">·</span>
                    <span className="font-mono text-neutral-500">{place.expectedDurationMin}m</span>
                    <span className="text-neutral-300">·</span>
                    <span
                      className={`font-semibold ${
                        place.priority === 'must_visit'
                          ? 'text-emerald-700'
                          : place.priority === 'preferred'
                          ? 'text-blue-700'
                          : 'text-amber-700'
                      }`}
                    >
                      {place.priority === 'must_visit'
                        ? 'Must Visit'
                        : place.priority === 'preferred'
                        ? 'Preferred'
                        : 'Optional'}
                    </span>
                  </div>

                  <button
                    type="button"
                    aria-label={`Delete ${place.name}`}
                    onMouseDown={(e) => e.stopPropagation()}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemovePlace(place.id);
                    }}
                    className="text-neutral-300 hover:text-rose-600 transition-colors cursor-pointer"
                    title="Remove place"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                <h4 className="font-bold text-neutral-900 text-sm">{place.name}</h4>
                <p className="text-xs text-neutral-500 mt-0.5 line-clamp-1">{place.address}</p>

                {place.openHours && (
                  <p className="text-[11px] text-neutral-600 mt-1 flex items-center gap-1 font-mono">
                    <Clock className="w-3 h-3 text-neutral-400" />
                    <span>
                      {place.openHours.open} - {place.openHours.close}
                    </span>
                  </p>
                )}

                {place.source && (
                  <p className="text-[11px] text-neutral-500 mt-1 italic">
                    Source: {place.source}
                  </p>
                )}

                {place.verification === 'verified' && (
                  <div className="mt-1 flex items-center gap-1 text-[11px] text-emerald-700">
                    <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                    <span>Verified hours & location</span>
                  </div>
                )}
              </div>

              {/* Day Assignment Quick Switcher Bar */}
              <div className="mt-3 pt-2.5 border-t border-neutral-100 flex items-center justify-between gap-2">
                <span className="text-[11px] text-neutral-500 font-medium">Assignment:</span>
                <select
                  value={place.assignedDay ?? ''}
                  onChange={(e) => {
                    const val = e.target.value;
                    onAllocatePlace(place.id, val ? parseInt(val, 10) : null);
                  }}
                  className={`text-xs py-1 px-2 rounded-md border font-medium cursor-pointer ${
                    place.assignedDay !== null
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-neutral-50 text-neutral-700 border-neutral-200'
                  }`}
                >
                  <option value="">Unassigned (Wishlist)</option>
                  {Array.from({ length: numDays }, (_, i) => i + 1).map((d) => (
                    <option key={d} value={d}>
                      Day {d}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
