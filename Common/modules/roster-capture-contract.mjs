/** Shared roster-portal capture contract (Desktop Electron + Capacitor native). */

const ROSTER_PORTAL_LIMIT_BYTES = 8 * 1024 * 1024;

export const ROSTER_PORTAL_HUBS = [
  {id: 'aeroline-mac', label: 'AeroLINE MAC', url: 'https://cesarmaroc.airarabia.com/#/login'},
  {id: 'aeroline-aby', label: 'AeroLINE ABY', url: 'https://cesar.airarabia.com/#/login'},
  {id: 'aeroline-rbg', label: 'AeroLINE RBG', url: 'https://cesaregypt.airarabia.com/#/login'}
];

export const ROSTER_PORTAL_PENDING = [
  {id: 'ETD', label: 'Etihad Airways (ETD)'},
  {id: 'UAE', label: 'Emirates (UAE)'}
];

export function portalUrl(value) {
  const url = new URL(String(value || ''));
  if (url.protocol !== 'https:' || url.username || url.password) {
    throw new Error('Enter an HTTPS portal address without embedded credentials.');
  }
  return url;
}

export function startAddress(value) {
  const url = portalUrl(value);
  if (url.search || (url.hash && !/^#\/[a-zA-Z0-9_/-]*$/.test(url.hash))) {
    throw new Error('Use the portal start address or a login route such as #/login, without query parameters.');
  }
  return url.href;
}

/** Locate AeroLINE root (may have empty list). Unknown format → null. */
export function rosterRoot(payload) {
  const candidates = [payload, payload?.data, payload?.result, payload?.response, payload?.body];
  return candidates.find(item => item && typeof item === 'object' && Array.isArray(item.mainCrewScheduleInfoList)) || null;
}

export function rosterSummary(payload) {
  const root = rosterRoot(payload);
  // Preserve prior contract: summary only when the schedule list is non-empty.
  if (!root?.mainCrewScheduleInfoList.length) return null;
  return {
    start: String(root.schStartDate || '').slice(0, 10),
    end: String(root.schEndDate || '').slice(0, 10),
    crew: String(root.crewName || ''),
    rows: root.mainCrewScheduleInfoList.length
  };
}

export function rosterSummaryMatchesMonth(summary, month) {
  return !!summary?.start && String(summary.start).slice(0, 7) === String(month || '');
}

function utf8Bytes(text) {
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(text).length;
  return Buffer.byteLength(text);
}

/**
 * RA-01: distinct capture outcomes. Empty list, unknown format, and wrong month
 * are separate codes. None authorize deletions.
 */
export function inspectRosterCapture(jsonText, month, limit = ROSTER_PORTAL_LIMIT_BYTES) {
  const text = String(jsonText || '');
  if (!text || utf8Bytes(text) > limit) {
    return {ok: false, code: 'unknown_format', message: 'Roster capture is empty or exceeds size limit.', authorizeDeletes: false};
  }
  let payload;
  try { payload = JSON.parse(text); }
  catch {
    return {ok: false, code: 'unknown_format', message: 'Roster capture is not valid JSON.', authorizeDeletes: false};
  }
  const root = rosterRoot(payload);
  if (!root) {
    return {
      ok: false,
      code: 'unknown_format',
      message: 'Roster format not supported yet',
      authorizeDeletes: false,
      payload
    };
  }
  const summary = {
    start: String(root.schStartDate || '').slice(0, 10),
    end: String(root.schEndDate || '').slice(0, 10),
    crew: String(root.crewName || ''),
    rows: root.mainCrewScheduleInfoList.length
  };
  if (!summary.rows) {
    return {
      ok: false,
      code: 'empty',
      message: 'AeroLINE schedule list is empty.',
      authorizeDeletes: false,
      summary,
      payload,
      json: text
    };
  }
  if (!rosterSummaryMatchesMonth(summary, month)) {
    return {
      ok: false,
      code: 'wrong_month',
      message: `Roster period ${summary.start || '(missing)'} does not match requested month ${month || ''}.`,
      authorizeDeletes: false,
      summary,
      payload,
      json: text
    };
  }
  return {
    ok: true,
    code: 'ok',
    authorizeDeletes: false,
    summary,
    payload,
    json: text
  };
}

export function acceptRosterCapture(jsonText, month, limit = ROSTER_PORTAL_LIMIT_BYTES) {
  const inspected = inspectRosterCapture(jsonText, month, limit);
  if (!inspected.ok) return null;
  return {json: inspected.json, summary: inspected.summary, payload: inspected.payload};
}

function hubByValue(value) {
  const raw = String(value || '');
  return ROSTER_PORTAL_HUBS.find(h => h.url === raw || h.id === raw)
    || ROSTER_PORTAL_PENDING.find(h => h.id === raw)
    || null;
}

export function captureConfirmMessage(summary) {
  const period = [summary?.start, summary?.end].filter(Boolean).join(' – ') || 'Period unavailable';
  return [summary?.crew, period, (summary?.rows ?? 0) + ' source rows'].filter(Boolean).join('\n');
}
