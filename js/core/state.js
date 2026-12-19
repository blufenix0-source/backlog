import { FORMATS, DEFAULT_TIER_ROWS } from './config.js';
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
      goty: { subcategories: {}, rankings: {}, bestLimit: {} },
      consumedAwards: { rankings: {}, subcategories: {}, customYears: [], monthly: {} },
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
  return '';
}

export function getItemConsumptionMonth(item, expectedYear = null) {
  if (!item) return '';
  const explicitM = cleanMonth(item.consumptionMonth);
  if (explicitM) {
    if (!expectedYear) return explicitM;
    const y = getItemConsumptionYear(item);
    return (!y || y === String(expectedYear)) ? explicitM : '';
  }
  const candidates = [
    item.consumptionDate, item.completedDate, item.dateCompleted,
    item.finishDate, item.finishedDate, item.watchedDate,
    item.playedDate, item.logDate, item.endDate, item.date
  ];
  for (const val of candidates) {
    const y = extractYearFromDate(val);
    const m = extractMonthFromDate(val);
    if (m && (!expectedYear || !y || y === String(expectedYear))) {
      return m;
    }
  }
  return '';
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
        consumptionYear: cleanYear(it.consumptionYear),
        consumptionMonth: cleanMonth(it.consumptionMonth),
        extras: Array.isArray(it.extras) ? it.extras : [],
        characters: Array.isArray(it.characters) ? it.characters : []
      }))
    : [];

  const itemsMap = new Map(items.map((i) => [i.id, i]));
  const rawSettings = (rawData.settings && typeof rawData.settings === 'object') ? rawData.settings : {};

  const goty = {
    subcategories: { ...(rawSettings.goty?.subcategories || {}) },
    rankings: { ...(rawSettings.goty?.rankings || {}) },
    bestLimit: { ...(rawSettings.goty?.bestLimit || {}) }
  };
  FORMATS.forEach((f) => {
    if (!Array.isArray(goty.subcategories[f.id])) goty.subcategories[f.id] = [];
  });

  const consumedAwards = {
    rankings: { ...(rawSettings.consumedAwards?.rankings || {}) },
    subcategories: { ...(rawSettings.consumedAwards?.subcategories || {}) },
    customYears: Array.isArray(rawSettings.consumedAwards?.customYears) ? [...rawSettings.consumedAwards.customYears] : [],
    monthly: (rawSettings.consumedAwards?.monthly && typeof rawSettings.consumedAwards.monthly === 'object')
      ? { ...rawSettings.consumedAwards.monthly }
      : {}
  };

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

  let tierLists = Array.isArray(rawData.tierLists) && rawData.tierLists.length
    ? rawData.tierLists.map((t) => ({
        ...t,
        group: (t.group && String(t.group).trim()) ? String(t.group).trim() : 'General',
        rows: Array.isArray(t.rows) && t.rows.length
          ? t.rows.map((r) => ({ ...r, itemIds: Array.isArray(r.itemIds) ? [...r.itemIds] : [] }))
          : makeDefaultTierRows()
      }))
    : base.tierLists;

  if (Array.isArray(rawSettings.tierVaultV2?.boards) && !rawSettings.tierVaultV2MergedBack) {
    const existingIds = new Set(tierLists.map((t) => t.id));
    rawSettings.tierVaultV2.boards.forEach((b) => {
      if (!b || existingIds.has(b.id)) return;
      const groupName = 'General';
      if (!tierGroups.includes(groupName)) tierGroups.push(groupName);
      const boardId = b.id || uid('tier');
      const tokenToItemId = {};

      Object.values(b.tokens || {}).forEach((tok) => {
        if (!tok) return;
        if (String(tok.refKey || '').startsWith('work::')) {
          const wId = tok.refKey.slice(6);
          if (itemsMap.has(wId)) tokenToItemId[tok.id] = wId;
        } else if (tok.image) {
          const customId = uid('timg');
          tierCustomImages.push({
            id: customId,
            title: tok.name || 'Imagen',
            coverData: tok.image,
            group: groupName,
            tierListId: boardId,
            createdAt: Date.now()
          });
          tokenToItemId[tok.id] = customId;
        }
      });

      const rows = Array.isArray(b.rows) && b.rows.length
        ? b.rows.map((r) => ({
            id: r.id || uid('row'),
            label: r.label || 'A',
            color: r.color || '#feca57',
            itemIds: (r.tokenIds || []).map((tid) => tokenToItemId[tid]).filter(Boolean)
          }))
        : makeDefaultTierRows();

      tierLists.push({ id: boardId, name: b.title || 'Tier List', group: groupName, rows });
    });
  }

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
