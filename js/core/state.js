import {
  FORMATS,
  DEFAULT_TIER_ROWS,
  SEASONS_ES,
  DEFAULT_UNIT_BY_FORMAT
} from './config.js';
import { uid, cleanYear, cleanMonth, extractYearFromDate, extractMonthFromDate } from './utils.js';

export function makeDefaultTierRows() {
  const ts = Date.now().toString(36);
  return DEFAULT_TIER_ROWS.map((r, i) => ({
    id: `row_${i}_${ts}`,
    label: r.label,
    color: r.color,
    itemIds: []
  }));
}

export function createEmptyState() {
  return {
    items: [],
    organizers: [],
    franchises: [],
    tierLists: [
      {
        id: 'tier_default_1',
        name: 'Principal',
        group: 'General',
        rows: makeDefaultTierRows()
      }
    ],
    apiKeys: {},
    settings: {
      hideOrganizedInFormatGrid: false,
      tierPosterSize: 'compact',
      tierGroups: ['General'],
      tierCustomImages: [],
      activeTimer: null,
      goty: { subcategories: {}, rankings: {}, bestLimit: {}, seasonal: {} },
      consumedAwards: { rankings: {}, subcategories: {}, limits: {}, customYears: [], monthly: {} },
      goats: { subcategories: {}, rankings: {}, limits: {} },
      franchiseHubV3: { migrated: true, list: [] }
    }
  };
}

export let appState = createEmptyState();

export const uiState = {
  activeTab: 'catalog',
  currentFormatId: null,
  formatStatusFilter: 'all',
  formatYearFilter: 'all',
  formatSagasCollapsed: false,
  reorderMode: false,
  inlineYearEditItemId: null
};

export function getWorkById(id) {
  if (!id) return null;
  return (appState.items || []).find((i) => i.id === id) || null;
}

export function getSeasonByMonth(rawMonth) {
  const m = cleanMonth(rawMonth);
  if (!m) return null;
  return SEASONS_ES.find((s) => s.months.includes(m)) || null;
}

export function getItemReleaseSeason(item) {
  if (!item) return null;
  return getSeasonByMonth(item.gotyMonth);
}

export function getDefaultUnitForFormat(formatId) {
  return DEFAULT_UNIT_BY_FORMAT[formatId] || 'Cap.';
}

export function formatUnitNumber(rawVal) {
  const n = Math.max(0, Math.round((Number(rawVal) || 0) * 10) / 10);
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

export function getWorkTotalMinutes(item) {
  if (!item) return 0;
  const baseManual = Math.max(0, Number(item.manualMinutes || 0));
  const runsManual = (Array.isArray(item.playthroughs) ? item.playthroughs : []).reduce(
    (acc, r) => acc + Math.max(0, Number(r.manualMinutes || 0)),
    0
  );
  const fromSessions = (Array.isArray(item.sessions) ? item.sessions : []).reduce(
    (acc, s) => acc + Math.max(0, Number(s.durationMinutes || 0)),
    0
  );
  return Math.round(baseManual + runsManual + fromSessions);
}

export function getRunTotalMinutes(item, runId) {
  if (!item || !runId) return 0;
  const run = (item.playthroughs || []).find((r) => r.id === runId);
  const manual = Math.max(0, Number(run?.manualMinutes || 0));
  const fromSessions = (item.sessions || [])
    .filter((s) => s.runId === runId)
    .reduce((acc, s) => acc + Math.max(0, Number(s.durationMinutes || 0)), 0);
  return Math.round(manual + fromSessions);
}

export function getWorkUnitMeta(item) {
  if (!item) return null;
  const unitType = (item.unitType && String(item.unitType).trim()) || getDefaultUnitForFormat(item.format);
  const current = Math.max(0, Math.round((Number(item.unitCurrent) || 0) * 10) / 10);
  const total = Math.max(0, Math.round((Number(item.unitTotal) || 0) * 10) / 10);
  const hasTracking = current > 0 || total > 0;
  const pct = total > 0 ? Math.min(100, Math.round((current / total) * 100)) : 0;
  const isComplete = total > 0 && current >= total;

  const totalMins = getWorkTotalMinutes(item);
  const minsPerUnit = (current > 0 && totalMins > 0) ? (totalMins / current) : 0;
  const remainingUnits = total > current ? Math.round((total - current) * 10) / 10 : 0;
  const estRemainingMins = (remainingUnits > 0 && minsPerUnit > 0)
    ? Math.round(remainingUnits * minsPerUnit)
    : 0;

  return {
    unitType,
    current,
    total,
    currentStr: formatUnitNumber(current),
    totalStr: formatUnitNumber(total),
    hasTracking,
    pct,
    isComplete,
    minsPerUnit,
    remainingUnits,
    remainingStr: formatUnitNumber(remainingUnits),
    estRemainingMins
  };
}

export function formatDurationHM(totalMinutes, compact = false) {
  const mins = Math.max(0, Math.round(Number(totalMinutes || 0)));
  if (mins <= 0) return compact ? '0m' : '0h 00m';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (compact) {
    if (h === 0) return `${m}m`;
    if (m === 0) return `${h}h`;
    return `${(mins / 60).toFixed(1)}h`;
  }
  if (h === 0) return `${m} min`;
  return m > 0 ? `${h}h ${m < 10 ? '0' + m : m}m` : `${h}h`;
}

export function formatClockHMS(totalMs) {
  const totalSec = Math.max(0, Math.floor(Number(totalMs || 0) / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const pad = (n) => (n < 10 ? `0${n}` : `${n}`);
  return `${pad(h)}:${pad(m)}:${pad(s)}`;
}

export function getItemConsumptionYear(item) {
  if (!item) return '';
  const explicit = cleanYear(item.consumptionYear);
  if (explicit) return explicit;
  const candidates = [
    item.consumptionDate, item.completedDate, item.dateCompleted,
    item.finishDate, item.finishedDate, item.watchedDate,
    item.playedDate, item.logDate, item.endDate, item.date
  ];
  for (const val of candidates) {
    const y = extractYearFromDate(val);
    if (y) return y;
  }
  if (Array.isArray(item.playthroughs)) {
    for (const run of item.playthroughs) {
      const ry = cleanYear(run.year) || extractYearFromDate(run.date);
      if (ry) return ry;
    }
  }
  return '';
}

/**
 * Devuelve todos los años en los que se consumió o rejugó la obra (para Mi Año multi-año).
 */
export function getItemConsumptionYears(item) {
  if (!item) return [];
  const set = new Set();
  const baseYear = cleanYear(item.consumptionYear) || (() => {
    const candidates = [
      item.consumptionDate, item.completedDate, item.dateCompleted,
      item.finishDate, item.finishedDate, item.watchedDate,
      item.playedDate, item.logDate, item.endDate, item.date
    ];
    for (const val of candidates) {
      const y = extractYearFromDate(val);
      if (y) return y;
    }
    return '';
  })();

  if (baseYear) set.add(baseYear);

  if (Array.isArray(item.playthroughs)) {
    item.playthroughs.forEach((run) => {
      const ry = cleanYear(run.year) || extractYearFromDate(run.date);
      if (ry) set.add(ry);
    });
  }

  return Array.from(set);
}

export function getItemConsumptionMonth(item, expectedYear = null) {
  const months = getItemConsumptionMonthsForYear(item, expectedYear);
  return months[0] || '';
}

export function getItemConsumptionMonthsForYear(item, expectedYear = null) {
  if (!item) return [];
  const set = new Set();

  const mainY = cleanYear(item.consumptionYear) || extractYearFromDate(item.date);
  const explicitM = cleanMonth(item.consumptionMonth);

  if (explicitM && (!expectedYear || !mainY || mainY === String(expectedYear))) {
    set.add(explicitM);
  } else {
    const candidates = [
      item.consumptionDate, item.completedDate, item.dateCompleted,
      item.finishDate, item.finishedDate, item.watchedDate,
      item.playedDate, item.logDate, item.endDate, item.date
    ];
    for (const val of candidates) {
      const y = extractYearFromDate(val);
      const m = extractMonthFromDate(val);
      if (m && (!expectedYear || !y || y === String(expectedYear))) {
        set.add(m);
        break;
      }
    }
  }

  if (Array.isArray(item.playthroughs)) {
    item.playthroughs.forEach((run) => {
      const ry = cleanYear(run.year) || extractYearFromDate(run.date);
      const rm = cleanMonth(run.month) || extractMonthFromDate(run.date);
      if (rm && (!expectedYear || ry === String(expectedYear))) {
        set.add(rm);
      }
    });
  }

  return Array.from(set);
}

/**
 * Detecta si la presencia de una obra en un año específico de "Mi Año" corresponde a una Rejugada / Pasada.
 */
export function getItemReplayInfoForYear(item, targetYear) {
  if (!item || !targetYear || !Array.isArray(item.playthroughs) || !item.playthroughs.length) {
    return null;
  }
  const yStr = String(targetYear);
  const matchingRuns = item.playthroughs
    .map((r, idx) => ({ run: r, runNumber: idx + 1 }))
    .filter(({ run }) => (cleanYear(run.year) || extractYearFromDate(run.date)) === yStr);

  if (!matchingRuns.length) return null;

  const picked = matchingRuns[matchingRuns.length - 1];
  const mainYear = cleanYear(item.consumptionYear) || extractYearFromDate(item.date);
  const isReplay = picked.runNumber > 1 || (mainYear && mainYear !== yStr) || item.playthroughs.length > 1;

  return {
    isReplay,
    runNumber: picked.runNumber,
    run: picked.run,
    effectiveRating: Number(picked.run.rating || 0) > 0 ? Number(picked.run.rating) : Number(item.rating || 0)
  };
}

export function getItemGotyPodium(item) {
  if (!item) return null;
  const year = cleanYear(item.gotyYear);
  if (!year) return null;
  const goty = appState.settings?.goty;
  if (!goty?.rankings) return null;

  const prefix = `${year}::${item.format}::`;
  const bestKey = `${prefix}__best__`;
  const bestArr = goty.rankings[bestKey];

  if (Array.isArray(bestArr)) {
    const idx = bestArr.indexOf(item.id);
    if (idx >= 0 && idx <= 2) return { rank: idx + 1, label: 'Lo Mejor', year };
  }

  let winner = null;
  const subs = goty.subcategories?.[item.format] || [];
  Object.keys(goty.rankings).forEach((key) => {
    if (!key.startsWith(prefix) || key === bestKey) return;
    const arr = goty.rankings[key];
    if (!Array.isArray(arr)) return;
    const idx = arr.indexOf(item.id);
    if (idx >= 0 && idx <= 2 && (!winner || (idx + 1) < winner.rank)) {
      const subId = key.slice(prefix.length);
      const subObj = subs.find((s) => s.id === subId);
      winner = { rank: idx + 1, label: subObj ? subObj.name : 'Subcategoría', year };
    }
  });
  return winner;
}

function normalizeFranchiseEntry(raw, idx, itemsMap) {
  const itemId = typeof raw === 'string' ? raw : (raw?.itemId || raw?.id || '');
  const w = itemsMap.get(itemId);
  return {
    entryId: raw?.entryId || uid('fre'),
    itemId,
    releaseDate: raw?.releaseDate || (w?.gotyYear ? `${w.gotyYear}` : ''),
    releaseOrder: typeof raw?.releaseOrder === 'number' ? raw.releaseOrder : idx + 1,
    chronoOrder: typeof raw?.chronoOrder === 'number' ? raw.chronoOrder : idx + 1,
    branch: raw?.branch || '',
    canonStatus: raw?.canonStatus || 'main',
    editionRule: raw?.editionRule || 'standard',
    replayReasons: Array.isArray(raw?.replayReasons) ? raw.replayReasons : [],
    segmentRange: raw?.segmentRange || '',
    bridgeNote: raw?.bridgeNote || '',
    platformNote: raw?.platformNote || '',
    manualDone: !!raw?.manualDone
  };
}

export function hydrateAndMigrateState(rawData = {}) {
  const base = createEmptyState();

  const items = Array.isArray(rawData.items)
    ? rawData.items.map((it) => ({
        ...it,
        status: it.status || 'backlog',
        rating: typeof it.rating === 'number' ? it.rating : Number(it.rating || 0),
        notes: typeof it.notes === 'string' ? it.notes : '',
        date: typeof it.date === 'string' ? it.date : '',
        platform: typeof it.platform === 'string' ? it.platform : '',
        version: typeof it.version === 'string' ? it.version : (typeof it.edition === 'string' ? it.edition : ''),
        language: typeof it.language === 'string' ? it.language : '',
        gotyYear: cleanYear(it.gotyYear),
        gotyMonth: cleanMonth(it.gotyMonth),
        consumptionYear: cleanYear(it.consumptionYear),
        consumptionMonth: cleanMonth(it.consumptionMonth),
        unitType: typeof it.unitType === 'string' && it.unitType.trim()
          ? it.unitType.trim()
          : getDefaultUnitForFormat(it.format),
        unitCurrent: Math.max(0, Math.round((Number(it.unitCurrent) || 0) * 10) / 10),
        unitTotal: Math.max(0, Math.round((Number(it.unitTotal) || 0) * 10) / 10),
        manualMinutes: Math.max(0, Number(it.manualMinutes || 0)),
        playthroughs: Array.isArray(it.playthroughs)
          ? it.playthroughs.map((r, idx) => ({
              id: r.id || uid('run'),
              label: typeof r.label === 'string' && r.label.trim() ? r.label.trim() : `Pasada #${idx + 1}`,
              status: r.status || 'completed',
              year: cleanYear(r.year),
              month: cleanMonth(r.month),
              date: typeof r.date === 'string' ? r.date : '',
              platform: typeof r.platform === 'string' ? r.platform : '',
              version: typeof r.version === 'string' ? r.version : '',
              language: typeof r.language === 'string' ? r.language : '',
              rating: typeof r.rating === 'number' ? r.rating : Number(r.rating || 0),
              manualMinutes: Math.max(0, Number(r.manualMinutes || 0)),
              notes: typeof r.notes === 'string' ? r.notes : '',
              createdAt: r.createdAt || Date.now()
            }))
          : [],
        sessions: Array.isArray(it.sessions)
          ? it.sessions.map((s) => ({
              id: s.id || uid('ses'),
              date: s.date || '',
              durationMinutes: Math.max(1, Math.round(Number(s.durationMinutes || 0))),
              extraId: s.extraId || '',
              runId: s.runId || '',
              note: typeof s.note === 'string' ? s.note : '',
              createdAt: s.createdAt || Date.now()
            }))
          : [],
        extras: Array.isArray(it.extras)
          ? it.extras.map((ex, idx) => ({
              ...ex,
              id: ex.id || uid('ext'),
              name: ex.name || `Elemento #${idx + 1}`,
              status: ex.status || 'backlog',
              rating: typeof ex.rating === 'number' ? ex.rating : Number(ex.rating || 0),
              coverData: typeof ex.coverData === 'string' ? ex.coverData : '',
              notes: typeof ex.notes === 'string' ? ex.notes : '',
              tier: ['S', 'A', 'B', 'C', 'D'].includes(ex.tier) ? ex.tier : '',
              tierOrder: typeof ex.tierOrder === 'number' ? ex.tierOrder : idx
            }))
          : [],
        characters: Array.isArray(it.characters) ? it.characters : []
      }))
    : [];

  const itemsMap = new Map(items.map((i) => [i.id, i]));
  const rawSettings = (rawData.settings && typeof rawData.settings === 'object') ? rawData.settings : {};

  const goty = {
    subcategories: { ...(rawSettings.goty?.subcategories || {}) },
    rankings: { ...(rawSettings.goty?.rankings || {}) },
    bestLimit: { ...(rawSettings.goty?.bestLimit || {}) },
    seasonal: (rawSettings.goty?.seasonal && typeof rawSettings.goty.seasonal === 'object')
      ? { ...rawSettings.goty.seasonal }
      : {}
  };
  FORMATS.forEach((f) => {
    if (!Array.isArray(goty.subcategories[f.id])) goty.subcategories[f.id] = [];
  });

  const consumedAwards = {
    rankings: { ...(rawSettings.consumedAwards?.rankings || {}) },
    subcategories: { ...(rawSettings.consumedAwards?.subcategories || {}) },
    limits: { ...(rawSettings.consumedAwards?.limits || {}) },
    customYears: Array.isArray(rawSettings.consumedAwards?.customYears) ? [...rawSettings.consumedAwards.customYears] : [],
    monthly: (rawSettings.consumedAwards?.monthly && typeof rawSettings.consumedAwards.monthly === 'object')
      ? { ...rawSettings.consumedAwards.monthly }
      : {}
  };

  let activeTimer = null;
  if (rawSettings.activeTimer && itemsMap.has(rawSettings.activeTimer.itemId)) {
    activeTimer = {
      itemId: rawSettings.activeTimer.itemId,
      extraId: rawSettings.activeTimer.extraId || '',
      runId: rawSettings.activeTimer.runId || '',
      isRunning: Boolean(rawSettings.activeTimer.isRunning),
      startedAt: rawSettings.activeTimer.startedAt ? Number(rawSettings.activeTimer.startedAt) : null,
      accumulatedMs: Math.max(0, Number(rawSettings.activeTimer.accumulatedMs || 0))
    };
  }

  const rawHubList = Array.isArray(rawSettings.franchiseHubV3?.list) ? rawSettings.franchiseHubV3.list : [];
  const hubList = rawHubList.map((fr) => ({
    ...fr,
    formatScope: fr.formatScope || 'mixed',
    entries: (Array.isArray(fr.entries) ? fr.entries : [])
      .map((e, idx) => normalizeFranchiseEntry(e, idx, itemsMap))
      .filter((e) => itemsMap.has(e.itemId))
  }));

  const hubByName = new Map(hubList.map((f) => [(f.name || '').trim().toLowerCase(), f]));
  const legacyOrgs = Array.isArray(rawData.organizers) ? rawData.organizers : [];

  legacyOrgs.forEach((org) => {
    const cleanName = (org.name || '').trim();
    if (!cleanName) return;
    const existing = hubList.find((f) => f.id === org.id) || hubByName.get(cleanName.toLowerCase());
    if (!existing) {
      const validIds = (org.itemIds || []).filter((id) => itemsMap.has(id));
      const created = {
        id: org.id || uid('frn'),
        name: cleanName,
        subtitle: '',
        cover: '',
        status: 'active',
        formatScope: org.format || 'mixed',
        notes: '',
        entries: validIds.map((id, i) => normalizeFranchiseEntry(id, i, itemsMap)),
        createdAt: Date.now()
      };
      hubList.push(created);
      hubByName.set(cleanName.toLowerCase(), created);
    } else {
      if (org.format && org.format !== 'mixed' && existing.formatScope === 'mixed' && existing.entries.every((e) => itemsMap.get(e.itemId)?.format === org.format)) {
        existing.formatScope = org.format;
      }
      (org.itemIds || []).forEach((id) => {
        if (itemsMap.has(id) && !existing.entries.some((e) => e.itemId === id)) {
          existing.entries.push(normalizeFranchiseEntry(id, existing.entries.length, itemsMap));
        }
      });
    }
  });

  const tierGroups = Array.isArray(rawSettings.tierGroups) && rawSettings.tierGroups.length
    ? [...new Set(rawSettings.tierGroups)]
    : ['General'];
  const tierCustomImages = Array.isArray(rawSettings.tierCustomImages) ? [...rawSettings.tierCustomImages] : [];

  const tierLists = Array.isArray(rawData.tierLists) && rawData.tierLists.length
    ? rawData.tierLists.map((t) => ({
        ...t,
        group: (t.group && String(t.group).trim()) ? String(t.group).trim() : 'General',
        rows: Array.isArray(t.rows) && t.rows.length
          ? t.rows.map((r) => ({ ...r, itemIds: Array.isArray(r.itemIds) ? [...r.itemIds] : [] }))
          : makeDefaultTierRows()
      }))
    : base.tierLists;

  tierLists.forEach((t) => {
    if (!tierGroups.includes(t.group)) tierGroups.push(t.group);
  });

  const organizersMirror = hubList.map((f) => ({
    id: f.id,
    name: f.name,
    title: f.name,
    format: f.formatScope || 'mixed',
    itemIds: Array.from(new Set((f.entries || []).map((e) => e.itemId).filter(Boolean)))
  }));

  return {
    ...base,
    ...rawData,
    items,
    organizers: organizersMirror,
    franchises: organizersMirror,
    tierLists,
    apiKeys: (rawData.apiKeys && typeof rawData.apiKeys === 'object') ? rawData.apiKeys : {},
    settings: {
      ...base.settings,
      ...rawSettings,
      activeTimer,
      tierGroups,
      tierCustomImages,
      tierVaultV2MergedBack: true,
      goty,
      consumedAwards,
      franchiseHubV3: { migrated: true, list: hubList }
    }
  };
}

export function syncFranchiseMirrors() {
  const hubList = appState.settings?.franchiseHubV3?.list || [];
  const mirror = hubList.map((f) => ({
    id: f.id,
    name: f.name,
    title: f.name,
    format: f.formatScope || 'mixed',
    itemIds: Array.from(new Set((f.entries || []).map((e) => e.itemId).filter(Boolean)))
  }));
  appState.organizers = mirror;
  appState.franchises = mirror;
  if (appState.settings) appState.settings.franchises = mirror;
}

export function setAppState(nextRawState) {
  appState = hydrateAndMigrateState(nextRawState);
  syncFranchiseMirrors();
  return appState;
}
