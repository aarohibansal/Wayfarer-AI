import React, { useState } from 'react';
import {
  BudgetTier,
  DiningStylePreference,
  FoodPreferences,
  MealWindowConfig,
} from '../types/itinerary';
import {
  ALLERGY_OPTIONS,
  CUISINE_OPTIONS,
  DIETARY_OPTIONS,
} from '../utils/dietaryFilter';
import { DEFAULT_MEAL_WINDOWS } from '../utils/mealWindows';
import { AlertTriangle, Check, Plus, ShieldAlert, Utensils } from 'lucide-react';

interface FoodPreferencesPanelProps {
  value: FoodPreferences;
  onChange: (next: FoodPreferences) => void;
  compact?: boolean;
}

const BUDGET_OPTIONS: Array<{ id: BudgetTier; label: string; hint: string }> = [
  { id: 'budget', label: 'Budget-friendly', hint: '$' },
  { id: 'moderate', label: 'Moderate', hint: '$$' },
  { id: 'upscale', label: 'Upscale', hint: '$$$' },
  { id: 'fine_dining', label: 'Fine dining', hint: '$$$$' },
  { id: 'custom', label: 'Custom range', hint: 'Exact min/max' },
];

const DINING_STYLE_OPTIONS: Array<{ id: DiningStylePreference; label: string }> = [
  { id: 'quick_meals', label: 'Quick meals' },
  { id: 'sit_down', label: 'Sit-down restaurants' },
  { id: 'cafes', label: 'Cafés' },
  { id: 'bakeries', label: 'Bakeries' },
  { id: 'local_specialties', label: 'Local specialties' },
  { id: 'popular_highly_rated', label: 'Popular / highly rated' },
  { id: 'hidden_gems', label: 'Hidden gems' },
];

export const FoodPreferencesPanel: React.FC<FoodPreferencesPanelProps> = ({
  value,
  onChange,
  compact = false,
}) => {
  const [customDietaryInput, setCustomDietaryInput] = useState('');
  const [customDietaryKind, setCustomDietaryKind] = useState<'strict' | 'general'>('strict');
  const [customAllergyInput, setCustomAllergyInput] = useState('');
  const [customCuisineInput, setCustomCuisineInput] = useState('');
  const [cuisineMode, setCuisineMode] = useState<'prefer' | 'exclude'>('prefer');

  const toggleArrayItem = (arr: string[] = [], item: string): string[] => {
    return arr.includes(item) ? arr.filter((x) => x !== item) : [...arr, item];
  };

  const handleSetDietaryMode = (item: string, target: 'strict' | 'general' | 'off') => {
    const nextStrict = (value.strictDietaryRestrictions || []).filter((x) => x !== item);
    const nextGeneral = (value.generalDietaryPreferences || []).filter((x) => x !== item);
    if (target === 'strict') nextStrict.push(item);
    if (target === 'general') nextGeneral.push(item);
    onChange({
      ...value,
      strictDietaryRestrictions: nextStrict,
      generalDietaryPreferences: nextGeneral,
    });
  };

  const addCustomDietary = () => {
    const clean = customDietaryInput.trim();
    if (!clean) return;
    handleSetDietaryMode(clean, customDietaryKind);
    setCustomDietaryInput('');
  };

  const addCustomAllergy = () => {
    const clean = customAllergyInput.trim();
    if (!clean) return;
    if (!(value.allergies || []).includes(clean)) {
      onChange({
        ...value,
        allergies: [...(value.allergies || []), clean],
      });
    }
    setCustomAllergyInput('');
  };

  const addCustomCuisine = () => {
    const clean = customCuisineInput.trim();
    if (!clean) return;
    if (cuisineMode === 'prefer') {
      const nextPreferred = Array.from(new Set([...(value.preferredCuisines || []), clean]));
      const nextExcluded = (value.excludedCuisines || []).filter((c) => c !== clean);
      onChange({ ...value, preferredCuisines: nextPreferred, excludedCuisines: nextExcluded });
    } else {
      const nextExcluded = Array.from(new Set([...(value.excludedCuisines || []), clean]));
      const nextPreferred = (value.preferredCuisines || []).filter((c) => c !== clean);
      onChange({ ...value, excludedCuisines: nextExcluded, preferredCuisines: nextPreferred });
    }
    setCustomCuisineInput('');
  };

  const toggleBudget = (tier: BudgetTier) => {
    const curr = value.budgetTiers || [];
    const next = curr.includes(tier) ? curr.filter((b) => b !== tier) : [...curr, tier];
    onChange({ ...value, budgetTiers: next });
  };

  const toggleDiningStyle = (style: DiningStylePreference) => {
    const curr = value.diningStyles || [];
    const next = curr.includes(style) ? curr.filter((s) => s !== style) : [...curr, style];
    onChange({ ...value, diningStyles: next });
  };

  const updateMealWindow = (
    meal: keyof MealWindowConfig,
    field: 'start' | 'end',
    newVal: string
  ) => {
    const base = value.mealWindows || DEFAULT_MEAL_WINDOWS;
    onChange({
      ...value,
      mealWindows: {
        ...base,
        [meal]: {
          ...base[meal],
          [field]: newVal,
        },
      },
    });
  };

  const customStrictExtras = (value.strictDietaryRestrictions || []).filter(
    (x) => !DIETARY_OPTIONS.includes(x)
  );
  const customGeneralExtras = (value.generalDietaryPreferences || []).filter(
    (x) => !DIETARY_OPTIONS.includes(x)
  );
  const customAllergyExtras = (value.allergies || []).filter(
    (x) => !ALLERGY_OPTIONS.includes(x)
  );
  const customCuisineExtras = Array.from(
    new Set([
      ...(value.preferredCuisines || []).filter((c) => !CUISINE_OPTIONS.includes(c)),
      ...(value.excludedCuisines || []).filter((c) => !CUISINE_OPTIONS.includes(c)),
    ])
  );

  const mealWindows = value.mealWindows || DEFAULT_MEAL_WINDOWS;

  return (
    <div className="space-y-4 text-xs">
      {/* 1. Dietary Preferences: Strict vs General */}
      <div className="p-3.5 bg-neutral-50 border border-neutral-200 rounded-xl space-y-2.5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h4 className="font-bold text-neutral-900 flex items-center gap-1.5">
              <Utensils className="w-3.5 h-3.5 text-neutral-700" />
              <span>Dietary Restrictions & Preferences</span>
            </h4>
            <p className="text-[11px] text-neutral-600 mt-0.5 leading-relaxed">
              Click once for <strong>Strict Requirement</strong> (blocks conflicting venues), twice for <strong>Preference</strong> (boosts matches), or third time to clear. Vegetarian is never treated as Vegan or egg-free.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {[...DIETARY_OPTIONS, ...customStrictExtras, ...customGeneralExtras].map((option) => {
            const isStrict = (value.strictDietaryRestrictions || []).includes(option);
            const isGeneral = (value.generalDietaryPreferences || []).includes(option);

            const handleCycle = () => {
              if (!isStrict && !isGeneral) handleSetDietaryMode(option, 'strict');
              else if (isStrict) handleSetDietaryMode(option, 'general');
              else handleSetDietaryMode(option, 'off');
            };

            return (
              <button
                key={option}
                type="button"
                onClick={handleCycle}
                className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer flex items-center gap-1.5 ${
                  isStrict
                    ? 'bg-slate-900 text-white border-slate-900'
                    : isGeneral
                    ? 'bg-emerald-50 text-emerald-900 border-emerald-400'
                    : 'bg-white text-neutral-700 border-neutral-300 hover:bg-neutral-100'
                }`}
              >
                {isStrict && <Check className="w-3 h-3 text-emerald-400" />}
                <span>{option}</span>
                {isStrict && (
                  <span className="text-[10px] font-normal text-neutral-300">· Strict</span>
                )}
                {isGeneral && (
                  <span className="text-[10px] font-normal text-emerald-700">· Preferred</span>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <input
            type="text"
            value={customDietaryInput}
            onChange={(e) => setCustomDietaryInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addCustomDietary();
              }
            }}
            placeholder="Other dietary requirement (e.g. Low-FODMAP, Sattvic)"
            className="flex-1 min-w-[180px] px-2.5 py-1.5 bg-white border border-neutral-300 rounded-lg text-[11px]"
          />
          <select
            value={customDietaryKind}
            onChange={(e) => setCustomDietaryKind(e.target.value as 'strict' | 'general')}
            className="px-2 py-1.5 bg-white border border-neutral-300 rounded-lg text-[11px]"
          >
            <option value="strict">Strict rule</option>
            <option value="general">General preference</option>
          </select>
          <button
            type="button"
            onClick={addCustomDietary}
            disabled={!customDietaryInput.trim()}
            className="px-2.5 py-1.5 bg-slate-900 text-white rounded-lg text-[11px] font-semibold cursor-pointer disabled:opacity-40 flex items-center gap-1"
          >
            <Plus className="w-3 h-3" />
            <span>Add</span>
          </button>
        </div>
      </div>

      {/* 2. Food Allergies & Special Precautions */}
      <div className="p-3.5 bg-amber-50/60 border border-amber-200 rounded-xl space-y-2.5">
        <div>
          <h4 className="font-bold text-amber-950 flex items-center gap-1.5">
            <ShieldAlert className="w-3.5 h-3.5 text-amber-700" />
            <span>Food Allergies & Cross-Contact Precautions</span>
          </h4>
          <p className="text-[11px] text-amber-900 mt-0.5 leading-relaxed">
            When allergen info is missing from venue data, Wayfarer will never falsely mark a kitchen safe and will surface cross-contact verification warnings.
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {[...ALLERGY_OPTIONS, ...customAllergyExtras].map((allergy) => {
            const active = (value.allergies || []).includes(allergy);
            return (
              <button
                key={allergy}
                type="button"
                onClick={() =>
                  onChange({
                    ...value,
                    allergies: toggleArrayItem(value.allergies, allergy),
                  })
                }
                className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer flex items-center gap-1 ${
                  active
                    ? 'bg-amber-900 text-white border-amber-900'
                    : 'bg-white text-amber-950 border-amber-300 hover:bg-amber-100/60'
                }`}
              >
                {active && <AlertTriangle className="w-3 h-3 text-amber-300" />}
                <span>{allergy}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 pt-0.5">
          <input
            type="text"
            value={customAllergyInput}
            onChange={(e) => setCustomAllergyInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addCustomAllergy();
              }
            }}
            placeholder="Add other allergy or restriction (e.g. Mustard, Sulfites)"
            className="flex-1 px-2.5 py-1.5 bg-white border border-amber-300 rounded-lg text-[11px]"
          />
          <button
            type="button"
            onClick={addCustomAllergy}
            disabled={!customAllergyInput.trim()}
            className="px-2.5 py-1.5 bg-amber-900 text-white rounded-lg text-[11px] font-semibold cursor-pointer disabled:opacity-40"
          >
            Add Allergy
          </button>
        </div>
      </div>

      {/* 3. Cuisine Preferences & Excluded Cuisines */}
      <div className="p-3.5 bg-white border border-neutral-200 rounded-xl space-y-2.5">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div>
            <h4 className="font-bold text-neutral-900">Cuisine Preferences & Exclusions</h4>
            <p className="text-[11px] text-neutral-500">
              Boost preferred cuisines or exclude cuisines you want filtered out.
            </p>
          </div>
          <div className="flex items-center gap-1 bg-neutral-100 p-0.5 rounded-lg border border-neutral-200 text-[11px]">
            <button
              type="button"
              onClick={() => setCuisineMode('prefer')}
              className={`px-2 py-1 rounded-md font-semibold cursor-pointer ${
                cuisineMode === 'prefer'
                  ? 'bg-slate-900 text-white'
                  : 'text-neutral-600 hover:text-neutral-900'
              }`}
            >
              Prefer
            </button>
            <button
              type="button"
              onClick={() => setCuisineMode('exclude')}
              className={`px-2 py-1 rounded-md font-semibold cursor-pointer ${
                cuisineMode === 'exclude'
                  ? 'bg-rose-700 text-white'
                  : 'text-neutral-600 hover:text-neutral-900'
              }`}
            >
              Exclude
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {[...CUISINE_OPTIONS.filter((c) => c !== 'Other'), ...customCuisineExtras].map(
            (cuisine) => {
              const isPref = (value.preferredCuisines || []).includes(cuisine);
              const isExcl = (value.excludedCuisines || []).includes(cuisine);

              const handleClick = () => {
                if (cuisineMode === 'prefer') {
                  onChange({
                    ...value,
                    preferredCuisines: toggleArrayItem(value.preferredCuisines, cuisine),
                    excludedCuisines: (value.excludedCuisines || []).filter((c) => c !== cuisine),
                  });
                } else {
                  onChange({
                    ...value,
                    excludedCuisines: toggleArrayItem(value.excludedCuisines, cuisine),
                    preferredCuisines: (value.preferredCuisines || []).filter((c) => c !== cuisine),
                  });
                }
              };

              return (
                <button
                  key={cuisine}
                  type="button"
                  onClick={handleClick}
                  className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer ${
                    isPref
                      ? 'bg-emerald-700 text-white border-emerald-700'
                      : isExcl
                      ? 'bg-rose-50 text-rose-800 border-rose-300 line-through'
                      : 'bg-neutral-50 text-neutral-700 border-neutral-200 hover:bg-neutral-100'
                  }`}
                >
                  {cuisine}
                </button>
              );
            }
          )}
        </div>

        <div className="flex items-center gap-2 pt-0.5">
          <input
            type="text"
            value={customCuisineInput}
            onChange={(e) => setCustomCuisineInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addCustomCuisine();
              }
            }}
            placeholder={`Add another cuisine to ${cuisineMode} (e.g. Vietnamese, tapas)`}
            className="flex-1 px-2.5 py-1.5 bg-white border border-neutral-300 rounded-lg text-[11px]"
          />
          <button
            type="button"
            onClick={addCustomCuisine}
            disabled={!customCuisineInput.trim()}
            className="px-2.5 py-1.5 bg-slate-900 text-white rounded-lg text-[11px] font-semibold cursor-pointer disabled:opacity-40"
          >
            Add
          </button>
        </div>
      </div>

      {/* 4. Budget & Dining Style */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="p-3.5 bg-white border border-neutral-200 rounded-xl space-y-2">
          <h4 className="font-bold text-neutral-900">Budget Preference</h4>
          <div className="flex flex-wrap gap-1.5">
            {BUDGET_OPTIONS.map((b) => {
              const active = (value.budgetTiers || []).includes(b.id);
              return (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => toggleBudget(b.id)}
                  className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer transition-colors ${
                    active
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-neutral-50 text-neutral-700 border-neutral-200 hover:bg-neutral-100'
                  }`}
                >
                  {b.label}{' '}
                  <span className={`font-mono ${active ? 'text-neutral-300' : 'text-neutral-500'}`}>
                    {b.hint}
                  </span>
                </button>
              );
            })}
          </div>

          {(value.budgetTiers || []).includes('custom') && (
            <div className="grid grid-cols-3 gap-1.5 pt-1.5 border-t border-neutral-100">
              <input
                type="number"
                placeholder="Min"
                value={value.customPriceRange?.min ?? ''}
                onChange={(e) =>
                  onChange({
                    ...value,
                    customPriceRange: {
                      ...(value.customPriceRange || { currency: 'USD' }),
                      min: e.target.value ? Number(e.target.value) : undefined,
                    },
                  })
                }
                className="px-2 py-1 border border-neutral-300 rounded text-[11px] font-mono tabular-nums"
              />
              <input
                type="number"
                placeholder="Max"
                value={value.customPriceRange?.max ?? ''}
                onChange={(e) =>
                  onChange({
                    ...value,
                    customPriceRange: {
                      ...(value.customPriceRange || { currency: 'USD' }),
                      max: e.target.value ? Number(e.target.value) : undefined,
                    },
                  })
                }
                className="px-2 py-1 border border-neutral-300 rounded text-[11px] font-mono tabular-nums"
              />
              <input
                type="text"
                placeholder="USD / EUR"
                value={value.customPriceRange?.currency || 'USD'}
                onChange={(e) =>
                  onChange({
                    ...value,
                    customPriceRange: {
                      ...(value.customPriceRange || {}),
                      currency: e.target.value,
                    },
                  })
                }
                className="px-2 py-1 border border-neutral-300 rounded text-[11px]"
              />
            </div>
          )}
        </div>

        <div className="p-3.5 bg-white border border-neutral-200 rounded-xl space-y-2">
          <h4 className="font-bold text-neutral-900">Dining Style</h4>
          <div className="flex flex-wrap gap-1.5">
            {DINING_STYLE_OPTIONS.map((style) => {
              const active = (value.diningStyles || []).includes(style.id);
              return (
                <button
                  key={style.id}
                  type="button"
                  onClick={() => toggleDiningStyle(style.id)}
                  className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer transition-colors ${
                    active
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-neutral-50 text-neutral-700 border-neutral-200 hover:bg-neutral-100'
                  }`}
                >
                  {style.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* 5. Meal Windows Configuration (hidden in compact mode unless needed) */}
      {!compact && (
        <div className="p-3.5 bg-white border border-neutral-200 rounded-xl space-y-2.5">
          <div>
            <h4 className="font-bold text-neutral-900">Typical Meal Time Windows</h4>
            <p className="text-[11px] text-neutral-500">
              Used to gently suggest breakfast, lunch, or dinner inside matching Available Time blocks without crowding your schedule.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {(['breakfast', 'lunch', 'dinner'] as const).map((meal) => (
              <div key={meal} className="p-2.5 bg-neutral-50 border border-neutral-200 rounded-lg space-y-1.5">
                <span className="font-semibold text-neutral-800 capitalize block">{meal}</span>
                <div className="flex items-center gap-1.5">
                  <input
                    type="time"
                    value={mealWindows[meal].start}
                    onChange={(e) => updateMealWindow(meal, 'start', e.target.value)}
                    className="flex-1 px-1.5 py-1 border border-neutral-300 rounded bg-white font-mono text-[11px] tabular-nums"
                  />
                  <span className="text-neutral-400">–</span>
                  <input
                    type="time"
                    value={mealWindows[meal].end}
                    onChange={(e) => updateMealWindow(meal, 'end', e.target.value)}
                    className="flex-1 px-1.5 py-1 border border-neutral-300 rounded bg-white font-mono text-[11px] tabular-nums"
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
