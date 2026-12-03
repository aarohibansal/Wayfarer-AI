import { OpenHours, Place, TripConfig, WeekdayIndex } from '../types/itinerary';
import {
  formatTime12,
  getISODateForDay,
  getTimezoneOffsetString,
  timeToMinutes,
} from './geo';

export const WEEKDAY_NAMES: readonly string[] = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

export interface ResolvedDayOperatingHours {
  isClosed: boolean;
  is24Hours: boolean;
  openTime?: string; // "11:00"
  closeTime?: string; // "01:00"
  isOvernight: boolean; // True when close occurs on following calendar day (closeMin <= openMin)
  weekday: WeekdayIndex;
  weekdayName: string;
}

export interface OperatingSession {
  sourceDateISO: string;
  weekday: WeekdayIndex;
  weekdayName: string;
  openTime: string;
  closeTime: string;
  is24Hours: boolean;
  isOvernight: boolean;
  belongsToPreviousDay: boolean;
  openMs: number;
  closeMs: number;
}

export type OperatingHoursStatus =
  | 'open'
  | 'before_opening'
  | 'closes_before_visit_ends'
  | 'after_closing'
  | 'closed_day'
  | 'unverified';

export interface OperatingHoursEvaluation {
  isValid: boolean;
  status: OperatingHoursStatus;
  visitStartMs: number;
  visitEndMs: number;
  waitMinutes?: number;
  overtimeMinutes?: number;
  relevantSession?: OperatingSession;
  closedWeekdayName?: string;
  belongsToPreviousDaySession?: boolean;
  messageSummary: string;
}

/**
 * Adds deltaDays calendar days to a YYYY-MM-DD date string cleanly using UTC calendar math.
 */
export function addDaysToISODate(dateISO: string, deltaDays: number): string {
  const parts = (dateISO || '').split('-').map(Number);
  if (parts.length === 3 && !parts.some(isNaN)) {
    const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + deltaDays));
    return d.toISOString().split('T')[0];
  }
  const fallback = new Date(Date.now() + deltaDays * 86400000);
  return fallback.toISOString().split('T')[0];
}

/**
 * Returns JS weekday index (0 = Sunday ... 6 = Saturday) for a YYYY-MM-DD calendar date.
 */
export function getWeekdayFromISODate(dateISO: string): WeekdayIndex {
  const parts = (dateISO || '').split('-').map(Number);
  if (parts.length === 3 && !parts.some(isNaN)) {
    const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
    return d.getUTCDay() as WeekdayIndex;
  }
  return new Date().getUTCDay() as WeekdayIndex;
}

/**
 * Converts a local trip calendar date + minutes-from-midnight (which may be < 0 or >= 1440)
 * in the destination IANA timezone to exact UTC epoch milliseconds.
 */
export function zonedDateTimeToEpochMs(
  baseDateISO: string,
  minutesFromBaseMidnight: number,
  timeZone?: string
): number {
  const dayOffset = Math.floor(minutesFromBaseMidnight / 1440);
  const minuteInDay = ((minutesFromBaseMidnight % 1440) + 1440) % 1440;
  const targetDateISO = addDaysToISODate(baseDateISO, dayOffset);
  const hh = Math.floor(minuteInDay / 60)
    .toString()
    .padStart(2, '0');
  const mm = (minuteInDay % 60).toString().padStart(2, '0');

  if (timeZone) {
    const offset = getTimezoneOffsetString(timeZone, targetDateISO);
    const parsed = Date.parse(`${targetDateISO}T${hh}:${mm}:00${offset}`);
    if (!Number.isNaN(parsed)) {
      return parsed;
    }
  }

  return Date.parse(`${targetDateISO}T${hh}:${mm}:00Z`);
}

function normalizeTimeHHmm(raw?: string): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  const match = trimmed.match(/^(\d{1,2}):(\d{2})/);
  if (!match) return undefined;
  const h = parseInt(match[1], 10);
  const m = parseInt(match[2], 10);
  if (Number.isNaN(h) || Number.isNaN(m)) return undefined;
  if (h === 24 && m === 0) return '24:00';
  return `${Math.min(23, Math.max(0, h)).toString().padStart(2, '0')}:${Math.min(59, Math.max(0, m))
    .toString()
    .padStart(2, '0')}`;
}

/**
 * Resolves the operating schedule for a specific calendar date, honoring:
 * - weeklyHours[weekday] (including explicit closed days or weekday-specific hours)
 * - closedDays[]
 * - isOpen24Hours / openHours.is24Hours
 * - overnight intervals where close <= open
 */
export function resolveOperatingHoursForDate(
  openHours: OpenHours | undefined,
  isOpen24Hours: boolean | undefined,
  dateISO: string
): ResolvedDayOperatingHours {
  const weekday = getWeekdayFromISODate(dateISO);
  const weekdayName = WEEKDAY_NAMES[weekday];

  if (openHours?.weeklyHours && Object.prototype.hasOwnProperty.call(openHours.weeklyHours, weekday)) {
    const entry = openHours.weeklyHours[weekday];
    if (entry === null || entry?.isClosed) {
      return {
        isClosed: true,
        is24Hours: false,
        isOvernight: false,
        weekday,
        weekdayName,
      };
    }
    if (entry?.is24Hours) {
      return {
        isClosed: false,
        is24Hours: true,
        openTime: '00:00',
        closeTime: '23:59',
        isOvernight: false,
        weekday,
        weekdayName,
      };
    }
    if (entry && entry.open && entry.close) {
      const openNorm = normalizeTimeHHmm(entry.open) || entry.open;
      const closeNorm = normalizeTimeHHmm(entry.close) || entry.close;
      const openMin = timeToMinutes(openNorm);
      const closeMin = closeNorm === '24:00' ? 1440 : timeToMinutes(closeNorm);
      return {
        isClosed: false,
        is24Hours: openNorm === '00:00' && closeNorm === '24:00',
        openTime: openNorm,
        closeTime: closeNorm === '24:00' ? '00:00' : closeNorm,
        isOvernight: closeMin <= openMin,
        weekday,
        weekdayName,
      };
    }
  }

  if (openHours?.closedDays?.includes(weekday)) {
    return {
      isClosed: true,
      is24Hours: false,
      isOvernight: false,
      weekday,
      weekdayName,
    };
  }

  if (
    isOpen24Hours ||
    openHours?.is24Hours ||
    (openHours?.open === '00:00' && openHours?.close === '24:00')
  ) {
    return {
      isClosed: false,
      is24Hours: true,
      openTime: '00:00',
      closeTime: '23:59',
      isOvernight: false,
      weekday,
      weekdayName,
    };
  }

  if (!openHours || !openHours.open || !openHours.close) {
    return {
      isClosed: false,
      is24Hours: false,
      isOvernight: false,
      weekday,
      weekdayName,
    };
  }

  const openNorm = normalizeTimeHHmm(openHours.open) || openHours.open;
  const closeNorm = normalizeTimeHHmm(openHours.close) || openHours.close;
  const openMin = timeToMinutes(openNorm);
  const closeMin = closeNorm === '24:00' ? 1440 : timeToMinutes(closeNorm);

  return {
    isClosed: false,
    is24Hours: openNorm === '00:00' && closeNorm === '24:00',
    openTime: openNorm,
    closeTime: closeNorm === '24:00' ? '00:00' : closeNorm,
    isOvernight: closeMin <= openMin,
    weekday,
    weekdayName,
  };
}

function buildSessionForDate(
  openHours: OpenHours | undefined,
  isOpen24Hours: boolean | undefined,
  sessionDateISO: string,
  belongsToPreviousDay: boolean,
  timeZone?: string
): OperatingSession | null {
  const sched = resolveOperatingHoursForDate(openHours, isOpen24Hours, sessionDateISO);
  if (sched.isClosed) return null;

  if (sched.is24Hours) {
    const openMs = zonedDateTimeToEpochMs(sessionDateISO, 0, timeZone);
    const closeMs = zonedDateTimeToEpochMs(sessionDateISO, 1440, timeZone);
    return {
      sourceDateISO: sessionDateISO,
      weekday: sched.weekday,
      weekdayName: sched.weekdayName,
      openTime: '00:00',
      closeTime: '23:59',
      is24Hours: true,
      isOvernight: false,
      belongsToPreviousDay,
      openMs,
      closeMs,
    };
  }

  if (!sched.openTime || !sched.closeTime) return null;

  const openMin = timeToMinutes(sched.openTime);
  const rawCloseMin =
    sched.closeTime === '00:00' && sched.isOvernight ? 1440 : timeToMinutes(sched.closeTime);
  const effectiveCloseMin = rawCloseMin <= openMin ? rawCloseMin + 1440 : rawCloseMin;

  const openMs = zonedDateTimeToEpochMs(sessionDateISO, openMin, timeZone);
  const closeMs = zonedDateTimeToEpochMs(sessionDateISO, effectiveCloseMin, timeZone);

  return {
    sourceDateISO: sessionDateISO,
    weekday: sched.weekday,
    weekdayName: sched.weekdayName,
    openTime: sched.openTime,
    closeTime: sched.closeTime,
    is24Hours: false,
    isOvernight: effectiveCloseMin > 1440,
    belongsToPreviousDay,
    openMs,
    closeMs,
  };
}

/**
 * Builds discrete & continuous operating sessions around a target visit date:
 * - Previous calendar day (if open overnight into target date or contiguous 24h)
 * - Target calendar date
 * - Following calendar day (for late visits extending past midnight into next day's 24h window)
 */
export function getOperatingSessionsNearDate(
  openHours: OpenHours | undefined,
  isOpen24Hours: boolean | undefined,
  targetDateISO: string,
  timeZone?: string
): {
  discreteSessions: OperatingSession[];
  mergedSessions: OperatingSession[];
  prevSession: OperatingSession | null;
  currSession: OperatingSession | null;
} {
  const prevDateISO = addDaysToISODate(targetDateISO, -1);
  const nextDateISO = addDaysToISODate(targetDateISO, 1);

  const prevSession = buildSessionForDate(openHours, isOpen24Hours, prevDateISO, true, timeZone);
  const currSession = buildSessionForDate(openHours, isOpen24Hours, targetDateISO, false, timeZone);
  const nextSession = buildSessionForDate(openHours, isOpen24Hours, nextDateISO, false, timeZone);

  const discreteSessions: OperatingSession[] = [prevSession, currSession, nextSession].filter(
    (s): s is OperatingSession => s !== null
  );

  // Merge contiguous intervals (within 1 minute, e.g. consecutive 24/7 days)
  const mergedSessions: OperatingSession[] = [];
  for (const s of discreteSessions) {
    const last = mergedSessions[mergedSessions.length - 1];
    if (last && s.openMs <= last.closeMs + 60_000) {
      mergedSessions[mergedSessions.length - 1] = {
        ...last,
        closeMs: Math.max(last.closeMs, s.closeMs),
        closeTime: s.closeMs > last.closeMs ? s.closeTime : last.closeTime,
        is24Hours: last.is24Hours && s.is24Hours,
        isOvernight: last.isOvernight || s.isOvernight,
      };
    } else {
      mergedSessions.push({ ...s });
    }
  }

  return {
    discreteSessions,
    mergedSessions,
    prevSession,
    currSession,
  };
}

export interface EvaluateOperatingHoursInput {
  openHours?: OpenHours;
  isOpen24Hours?: boolean;
  visitDateISO: string;
  visitStartMin: number;
  visitEndMin: number;
  timeZone?: string;
}

/**
 * Formats an opening or closing time string with a "(next day)" suffix when overnight.
 */
export function formatClosingTimeLabel(closeTime: string, isOvernight: boolean): string {
  const formatted = formatTime12(closeTime === '24:00' ? '00:00' : closeTime);
  return isOvernight && closeTime !== '00:00' ? `${formatted} (next day)` : formatted;
}

/**
 * Formats full operating hours for badge & recommendation UI labels.
 */
export function formatOperatingHoursLabel(
  openHours?: OpenHours,
  isOpen24Hours?: boolean,
  dateISO?: string
): string {
  if (isOpen24Hours || openHours?.is24Hours) {
    if (dateISO) {
      const sched = resolveOperatingHoursForDate(openHours, isOpen24Hours, dateISO);
      if (sched.isClosed) return `Closed ${sched.weekdayName}s`;
    }
    return 'Open 24 Hours (24/7)';
  }
  if (!openHours || !openHours.open || !openHours.close) {
    return 'Opening hours unverified';
  }
  if (dateISO) {
    const sched = resolveOperatingHoursForDate(openHours, isOpen24Hours, dateISO);
    if (sched.isClosed) {
      return `Closed on ${sched.weekdayName}`;
    }
    if (sched.is24Hours) return 'Open 24 Hours (24/7)';
    if (sched.openTime && sched.closeTime) {
      return `${formatTime12(sched.openTime)} – ${formatClosingTimeLabel(
        sched.closeTime,
        sched.isOvernight
      )}`;
    }
  }
  const openMin = timeToMinutes(openHours.open);
  const closeMin = openHours.close === '24:00' ? 1440 : timeToMinutes(openHours.close);
  const isOvernight = closeMin <= openMin;
  return `${formatTime12(openHours.open)} – ${formatClosingTimeLabel(openHours.close, isOvernight)}`;
}

/**
 * Full date-time comparison engine for attractions, restaurants, and scheduled visits.
 * Handles:
 * - Standard daytime hours (e.g. 09:00–17:00)
 * - Overnight past-midnight hours (e.g. 11:00–01:00)
 * - Early-morning post-midnight visits belonging to previous day's overnight session
 * - Visits whose schedule runs past midnight (>= 1440 minutes or endMin < startMin)
 * - 24-hour locations
 * - Closed weekdays (closedDays) & per-weekday schedules (weeklyHours)
 */
export function evaluateOperatingHours(
  input: EvaluateOperatingHoursInput
): OperatingHoursEvaluation {
  const { openHours, isOpen24Hours, visitDateISO, visitStartMin, visitEndMin, timeZone } = input;
  const effectiveEndMin = visitEndMin < visitStartMin ? visitEndMin + 1440 : visitEndMin;

  const visitStartMs = zonedDateTimeToEpochMs(visitDateISO, visitStartMin, timeZone);
  const visitEndMs = zonedDateTimeToEpochMs(visitDateISO, effectiveEndMin, timeZone);

  if (!openHours && !isOpen24Hours) {
    return {
      isValid: true,
      status: 'unverified',
      visitStartMs,
      visitEndMs,
      messageSummary: 'Opening hours unverified',
    };
  }

  // Anchor day lookup on the calendar date when the visit actually starts
  const startDayOffset = Math.floor(visitStartMin / 1440);
  const startDateISO = addDaysToISODate(visitDateISO, startDayOffset);

  const hasPerDayRestrictions = Boolean(
    (openHours?.closedDays && openHours.closedDays.length > 0) || openHours?.weeklyHours
  );

  // Fast path: 24/7 everywhere unless specific weekdays have closures/overrides
  if ((isOpen24Hours || openHours?.is24Hours) && !hasPerDayRestrictions) {
    return {
      isValid: true,
      status: 'open',
      visitStartMs,
      visitEndMs,
      messageSummary: 'Open 24 Hours (24/7)',
    };
  }

  const { discreteSessions, mergedSessions, prevSession, currSession } =
    getOperatingSessionsNearDate(openHours, isOpen24Hours, startDateISO, timeZone);

  // 1. Check if visit falls completely inside a discrete session (preferring current or prev overnight session)
  const containingDiscrete = discreteSessions.find(
    (s) => visitStartMs >= s.openMs && visitEndMs <= s.closeMs
  );
  if (containingDiscrete) {
    return {
      isValid: true,
      status: 'open',
      visitStartMs,
      visitEndMs,
      relevantSession: containingDiscrete,
      belongsToPreviousDaySession: containingDiscrete.belongsToPreviousDay,
      messageSummary: containingDiscrete.is24Hours
        ? 'Open 24 Hours'
        : `Open ${formatTime12(containingDiscrete.openTime)} – ${formatClosingTimeLabel(
            containingDiscrete.closeTime,
            containingDiscrete.isOvernight
          )}`,
    };
  }

  // 2. Check if visit crosses a continuous boundary between merged open sessions (e.g. 24/7 across midnight)
  const containingMerged = mergedSessions.find(
    (s) => visitStartMs >= s.openMs && visitEndMs <= s.closeMs
  );
  if (containingMerged) {
    return {
      isValid: true,
      status: 'open',
      visitStartMs,
      visitEndMs,
      relevantSession: containingMerged,
      messageSummary: containingMerged.is24Hours
        ? 'Open 24 Hours'
        : `Open ${formatTime12(containingMerged.openTime)} – ${formatClosingTimeLabel(
            containingMerged.closeTime,
            containingMerged.isOvernight
          )}`,
    };
  }

  // 3. Check overlapping session to distinguish early arrival vs closing-time overrun
  const overlappingSession =
    discreteSessions.find((s) => visitEndMs > s.openMs && visitStartMs < s.closeMs) ||
    mergedSessions.find((s) => visitEndMs > s.openMs && visitStartMs < s.closeMs);

  if (overlappingSession) {
    if (visitStartMs < overlappingSession.openMs) {
      const waitMinutes = Math.max(1, Math.round((overlappingSession.openMs - visitStartMs) / 60000));
      return {
        isValid: false,
        status: 'before_opening',
        visitStartMs,
        visitEndMs,
        waitMinutes,
        relevantSession: overlappingSession,
        messageSummary: `Opens at ${formatTime12(overlappingSession.openTime)} (${waitMinutes} mins early)`,
      };
    }

    const overtimeMinutes = Math.max(
      1,
      Math.round((visitEndMs - overlappingSession.closeMs) / 60000)
    );
    return {
      isValid: false,
      status: 'closes_before_visit_ends',
      visitStartMs,
      visitEndMs,
      overtimeMinutes,
      relevantSession: overlappingSession,
      belongsToPreviousDaySession: overlappingSession.belongsToPreviousDay,
      messageSummary: `Closes at ${formatClosingTimeLabel(
        overlappingSession.closeTime,
        overlappingSession.isOvernight
      )} (${overtimeMinutes} mins past closing)`,
    };
  }

  // 4. Visit falls strictly outside all open sessions
  const startDaySched = resolveOperatingHoursForDate(openHours, isOpen24Hours, startDateISO);
  const startMidnightMs = zonedDateTimeToEpochMs(startDateISO, 0, timeZone);

  // If previous day's overnight session ended past midnight on startDateISO and visit arrived within 4h after close
  if (
    prevSession &&
    prevSession.closeMs > startMidnightMs &&
    visitStartMs >= prevSession.closeMs &&
    visitStartMs - prevSession.closeMs <= 4 * 3600_000
  ) {
    const overtimeMinutes = Math.max(1, Math.round((visitEndMs - prevSession.closeMs) / 60000));
    return {
      isValid: false,
      status: 'after_closing',
      visitStartMs,
      visitEndMs,
      overtimeMinutes,
      relevantSession: prevSession,
      belongsToPreviousDaySession: true,
      messageSummary: `Closed at ${formatClosingTimeLabel(
        prevSession.closeTime,
        prevSession.isOvernight
      )}`,
    };
  }

  if (startDaySched.isClosed) {
    return {
      isValid: false,
      status: 'closed_day',
      visitStartMs,
      visitEndMs,
      closedWeekdayName: startDaySched.weekdayName,
      messageSummary: `Closed on ${startDaySched.weekdayName}`,
    };
  }

  if (currSession) {
    if (visitStartMs < currSession.openMs) {
      const waitMinutes = Math.max(1, Math.round((currSession.openMs - visitStartMs) / 60000));
      return {
        isValid: false,
        status: 'before_opening',
        visitStartMs,
        visitEndMs,
        waitMinutes,
        relevantSession: currSession,
        messageSummary: `Opens at ${formatTime12(currSession.openTime)} (${waitMinutes} mins early)`,
      };
    }
    const overtimeMinutes = Math.max(1, Math.round((visitEndMs - currSession.closeMs) / 60000));
    return {
      isValid: false,
      status: 'after_closing',
      visitStartMs,
      visitEndMs,
      overtimeMinutes,
      relevantSession: currSession,
      messageSummary: `Closes at ${formatClosingTimeLabel(
        currSession.closeTime,
        currSession.isOvernight
      )}`,
    };
  }

  return {
    isValid: false,
    status: 'closed_day',
    visitStartMs,
    visitEndMs,
    closedWeekdayName: startDaySched.weekdayName,
    messageSummary: `Closed on ${startDaySched.weekdayName}`,
  };
}

/**
 * Picks an alternative trip day where a place is actually open for a closing-time or closed-day conflict.
 * Returns null if no other day is open/viable so we never suggest moving to another closed day.
 */
export function findBestAlternativeOpenDay(
  place: Place,
  currentDayNumber: number,
  tripConfig: TripConfig,
  visitStartMin: number,
  visitEndMin: number,
  timeZone?: string
): number | null {
  const numDays = Math.max(1, tripConfig.numDays || 1);
  if (numDays <= 1) return null;

  const candidates: number[] = [];
  for (let d = currentDayNumber + 1; d <= numDays; d++) candidates.push(d);
  for (let d = currentDayNumber - 1; d >= 1; d--) candidates.push(d);

  for (const d of candidates) {
    const candidateDateISO = getISODateForDay(tripConfig.startDate, d);
    const sched = resolveOperatingHoursForDate(place.openHours, place.isOpen24Hours, candidateDateISO);
    if (sched.isClosed) continue;

    // When it's a daytime/closing check, also verify the candidate day's schedule supports the time window (or daytime availability)
    if (place.desiredStartTime || place.timedEntryTicket) {
      const ev = evaluateOperatingHours({
        openHours: place.openHours,
        isOpen24Hours: place.isOpen24Hours,
        visitDateISO: candidateDateISO,
        visitStartMin,
        visitEndMin,
        timeZone,
      });
      if (ev.isValid) return d;
    } else {
      return d;
    }
  }

  return null;
}
