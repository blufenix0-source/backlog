import {
  FORMATS,
  DEFAULT_TIER_ROWS,
  SEASONS_ES,
  DEFAULT_UNIT_BY_FORMAT,
  VAULT_KINDS,
  VAULT_COMBAT_AXES,
  VAULT_QUALITY_AXES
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

export function makeEmptyCombatStats() {
  const obj = {};
  VAULT_COMBAT_AXES.forEach((a) => { obj[a.id] = 0; });
  return obj;
}

export function makeEmptyQualityStats() {
  const obj = {};
  VAULT_QUALITY_AXES.forEach((a) => { obj[a.id] = 0; });
  return obj;
}

export function createEmptyVaultStore() {
  return {
    migratedLegacyChars: true,
    folders: [],
    codex: [],
    entities: [],
    links: []
  };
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
      franchiseHubV3: { migrated: true, list: [] },
      vaultV1: createEmptyVaultStore()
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

/* --------------------------------------------------------------------------
 * HELPERS DE LA BÓVEDA (HERENCIA EN CASCADA, ANCLAS Y RESOLUTOR TIER LISTS)
 * -------------------------------------------------------------------------- */
export function ensureVaultStore() {
  if (!appState.settings.vaultV1 || typeof appState.settings.vaultV1 !== 'object') {
    appState.settings.vaultV1 = createEmptyVaultStore();
  }
  const v = appState.settings.vaultV1;
  if (!Array.isArray(v.folders)) v.folders = [];
  if (!Array.isArray(v.codex)) v.codex = [];
  if (!Array.isArray(v.entities)) v.entities = [];
  if (!Array.isArray(v.links)) v.links = [];
  return v;
}

export function getVaultEntityById(entityId) {
  if (!entityId) return null;
  const v = ensureVaultStore();
  return v.entities.find((e) => e.id === entityId) || null;
}

export function getVaultKindMeta(kindId) {
  return VAULT_KINDS.find((k) => k.id === kindId) || VAULT_KINDS[0];
}

export function getDefinitiveVersion(entity) {
  if (!entity || !Array.isArray(entity.versions) || !entity.versions.length) return null;
  return entity.versions.find((v) => v.isDefinitive) || entity.versions[0];
}

export function getFranchiseIdsForWorkIds(workIds = []) {
  if (!workIds.length) return [];
  const wSet = new Set(workIds);
  const frList = appState.settings?.franchiseHubV3?.list || [];
  const out = new Set();
  frList.forEach((fr) => {
    if ((fr.entries || []).some((e) => wSet.has(e.itemId))) {
      out.add(fr.id);
    }
  });
  return Array.from(out);
}

/**
 * Devuelve todos los IDs de obras asociados a una entidad (directos + versiones + franquicia anclada).
 */
export function getEffectiveWorkIdsForEntity(entity) {
  if (!entity) return [];
  const set = new Set(Array.isArray(entity.workIds) ? entity.workIds : []);
  (entity.versions || []).forEach((ver) => {
    (ver.workIds || []).forEach((wid) => set.add(wid));
  });

  if (set.size === 0 && Array.isArray(entity.franchiseIds) && entity.franchiseIds.length > 0) {
    const frList = appState.settings?.franchiseHubV3?.list || [];
    entity.franchiseIds.forEach((fid) => {
      const fr = frList.find((x) => x.id === fid);
      (fr?.entries || []).forEach((e) => {
        if (e.itemId) set.add(e.itemId);
      });
    });
  }
  return Array.from(set).filter((wid) => Boolean(getWorkById(wid)));
}

export function getEffectiveFranchiseIdsForEntity(entity) {
  if (!entity) return [];
  const set = new Set(Array.isArray(entity.franchiseIds) ? entity.franchiseIds : []);
  const workIds = getEffectiveWorkIdsForEntity(entity);
  getFranchiseIdsForWorkIds(workIds).forEach((fid) => set.add(fid));
  return Array.from(set);
}

export function syncEntityWorkUnion(entity) {
  if (!entity) return;
  const set = new Set(Array.isArray(entity.workIds) ? entity.workIds : []);
  (entity.versions || []).forEach((v) => {
    (v.workIds || []).forEach((w) => set.add(w));
  });
  entity.workIds = Array.from(set).filter((w) => Boolean(getWorkById(w)));
}

export function getVaultEntitiesForWork(workId) {
  if (!workId) return [];
  const v = ensureVaultStore();
  const workFrIds = new Set(getFranchiseIdsForWorkIds([workId]));

  return v.entities.filter((ent) => {
    if ((ent.workIds || []).includes(workId)) return true;
    if ((ent.versions || []).some((ver) => (ver.workIds || []).includes(workId))) return true;
    // Si es un sistema o arma anclado a toda la franquicia sin obra individual específica
    if (
      (!ent.workIds || ent.workIds.length === 0) &&
      (ent.franchiseIds || []).some((fid) => workFrIds.has(fid))
    ) {
      return true;
    }
    return false;
  });
}

/**
 * Herencia visual en cascada:
 * 1) Foto propia de la Forma / Técnica / Versión
 * 2) Foto de la Versión Definitiva del Maestro
 * 3) Foto del Usuario / Portador principal o Sistema padre
 * 4) Portada de la Obra anclada (o primera obra de su Franquicia)
 */
export function resolveEntityVisual(entity, opts = {}) {
  if (!entity) return { coverData: '', inherited: true, sourceLabel: '' };

  const defVer = getDefinitiveVersion(entity);
  const targetVer = opts.versionId
    ? (entity.versions || []).find((v) => v.id === opts.versionId) || defVer
    : defVer;

  if (opts.formId && targetVer) {
    const form = (targetVer.forms || []).find((f) => f.id === opts.formId);
    if (form?.coverData) return { coverData: form.coverData, inherited: false, sourceLabel: 'Propia' };
  }

  if (opts.techId) {
    const tech = (entity.techniques || []).find((t) => t.id === opts.techId);
    if (tech?.coverData) return { coverData: tech.coverData, inherited: false, sourceLabel: 'Propia' };
  }

  if (targetVer && Array.isArray(targetVer.photos) && targetVer.photos.length > 0) {
    const idx = (targetVer.avatarIdx >= 0 && targetVer.avatarIdx < targetVer.photos.length) ? targetVer.avatarIdx : 0;
    return { coverData: targetVer.photos[idx], inherited: false, sourceLabel: 'Propia' };
  }

  if (defVer && defVer !== targetVer && Array.isArray(defVer.photos) && defVer.photos.length > 0) {
    const idx = (defVer.avatarIdx >= 0 && defVer.avatarIdx < defVer.photos.length) ? defVer.avatarIdx : 0;
    return { coverData: defVer.photos[idx], inherited: true, sourceLabel: entity.name };
  }

  // Buscar foto en Usuario / Portador vinculado (evitando recursión circular)
  if (!opts._visited) {
    const visited = new Set([entity.id]);
    const v = ensureVaultStore();
    const incomingLink = v.links.find((l) => l.targetId === entity.id && !visited.has(l.sourceId));
    if (incomingLink) {
      const bearer = getVaultEntityById(incomingLink.sourceId);
      if (bearer) {
        const bVis = resolveEntityVisual(bearer, {
          versionId: incomingLink.sourceVersionId || null,
          _visited: true
        });
        if (bVis.coverData && !bVis.inherited) {
          return { coverData: bVis.coverData, inherited: true, sourceLabel: bearer.name };
        }
      }
    }

    if (entity.parentSystemId && !visited.has(entity.parentSystemId)) {
      const sys = getVaultEntityById(entity.parentSystemId);
      if (sys) {
        const sVis = resolveEntityVisual(sys, { _visited: true });
        if (sVis.coverData && !sVis.inherited) {
          return { coverData: sVis.coverData, inherited: true, sourceLabel: sys.name };
        }
      }
    }
  }

  // Respaldo final: Portada de la Obra de origen
  const verWorkId = targetVer?.workIds?.[0];
  const firstWork = getWorkById(verWorkId) || getWorkById(getEffectiveWorkIdsForEntity(entity)[0]);
  if (firstWork?.coverData) {
    return { coverData: firstWork.coverData, inherited: true, sourceLabel: firstWork.title };
  }

  return { coverData: '', inherited: true, sourceLabel: '' };
}

/**
 * Resolutor Universal para fichas de Tier Lists (Obras, Imágenes subidas y Tokens vlt:: de La Bóveda).
 */
export function resolveTierItemDisplay(token) {
  if (!token) return null;
  const str = String(token);

  // 1. Ficha de La Bóveda: vlt::<layer>::<entityId>[::<subId1>[::<subId2>]]
  if (str.startsWith('vlt::')) {
    const parts = str.split('::');
    const layer = parts[1];
    const entityId = parts[2];
    const ent = getVaultEntityById(entityId);
    if (!ent) return null;
    const kindMeta = getVaultKindMeta(ent.kind);

    if (layer === 'master') {
      const defVer = getDefinitiveVersion(ent);
      const vis = resolveEntityVisual(ent);
      return {
        id: str,
        sourceType: 'vault',
        entityId: ent.id,
        title: ent.name,
        shortLabel: ent.name,
        subBadge: kindMeta.short,
        accent: kindMeta.color,
        coverData: vis.coverData,
        inheritedCover: vis.inherited,
        rating: Number(defVer?.rating || ent.rating || 0),
        showOverlayLabel: true
      };
    }

    if (layer === 'ver') {
      const verId = parts[3];
      const ver = (ent.versions || []).find((v) => v.id === verId);
      if (!ver) return null;
      const vis = resolveEntityVisual(ent, { versionId: ver.id });
      const label = ent.versions.length > 1 ? `${ent.name} (${ver.name})` : ent.name;
      return {
        id: str,
        sourceType: 'vault',
        entityId: ent.id,
        title: label,
        shortLabel: label,
        subBadge: ver.name,
        accent: kindMeta.color,
        coverData: vis.coverData,
        inheritedCover: vis.inherited,
        rating: Number(ver.rating || ent.rating || 0),
        showOverlayLabel: true
      };
    }

    if (layer === 'form') {
      const verId = parts[3];
      const formId = parts[4];
      const ver = (ent.versions || []).find((v) => v.id === verId);
      const form = (ver?.forms || []).find((f) => f.id === formId);
      if (!ver || !form) return null;
      const vis = resolveEntityVisual(ent, { versionId: ver.id, formId: form.id });
      const label = `${ent.name} — ${form.name}`;
      return {
        id: str,
        sourceType: 'vault',
        entityId: ent.id,
        title: label,
        shortLabel: `${form.name} (${ent.name})`,
        subBadge: 'Forma',
        accent: '#feca57',
        coverData: vis.coverData,
        inheritedCover: vis.inherited,
        rating: Number(form.rating || ver.rating || 0),
        showOverlayLabel: true
      };
    }

    if (layer === 'tech') {
      const techId = parts[3];
      const tech = (ent.techniques || []).find((t) => t.id === techId);
      if (!tech) return null;
      const vis = resolveEntityVisual(ent, { techId: tech.id });
      const label = `${tech.name} (${ent.name})`;
      return {
        id: str,
        sourceType: 'vault',
        entityId: ent.id,
        title: label,
        shortLabel: tech.name,
        subBadge: ent.name,
        accent: '#00e054',
        coverData: vis.coverData,
        inheritedCover: vis.inherited,
        rating: Number(tech.rating || ent.rating || 0),
        showOverlayLabel: true
      };
    }
    return null;
  }

  // 2. Obra del Catálogo
  const work = getWorkById(str);
  if (work) {
    return {
      id: work.id,
      sourceType: 'work',
      title: work.title,
      shortLabel: work.title,
      subBadge: work.gotyYear || '',
      accent: '#00e054',
      coverData: work.coverData || '',
      inheritedCover: false,
      rating: Number(work.rating || 0),
      showOverlayLabel: false
    };
  }

  // 3. Imagen Personalizada de Tier List
  const rawId = str.startsWith('custom::') ? str.slice(8) : str;
  const customList = appState.settings?.tierCustomImages || [];
  const cImg = customList.find((c) => c.id === str || c.id === rawId);
  if (cImg) {
    const label = cImg.name || cImg.title || 'Imagen';
    return {
      id: cImg.id,
      sourceType: 'custom',
      title: label,
      shortLabel: label,
      subBadge: 'Img',
      accent: '#40bcf4',
      coverData: cImg.coverData || cImg.data || cImg.src || cImg.url || '',
      inheritedCover: false,
      rating: 0,
      showOverlayLabel: Boolean(cImg.showLabel)
    };
  }

  return null;
}

/* --------------------------------------------------------------------------
 * CONSUMO Y PREMIOS
 * -------------------------------------------------------------------------- */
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

function normalizeVaultVersion(rawVer, idx, fallbackWorkIds = []) {
  const cStats = makeEmptyCombatStats();
  if (rawVer?.combatStats && typeof rawVer.combatStats === 'object') {
    VAULT_COMBAT_AXES.forEach((a) => {
      cStats[a.id] = Math.max(0, Math.min(10, Number(rawVer.combatStats[a.id] || 0)));
    });
  }
  const qStats = makeEmptyQualityStats();
  if (rawVer?.qualityStats && typeof rawVer.qualityStats === 'object') {
    VAULT_QUALITY_AXES.forEach((a) => {
      qStats[a.id] = Math.max(0, Math.min(10, Number(rawVer.qualityStats[a.id] || 0)));
    });
  }

  return {
    id: rawVer?.id || uid('vvr'),
    name: (typeof rawVer?.name === 'string' && rawVer.name.trim()) ? rawVer.name.trim() : (idx === 0 ? 'Base' : `Versión #${idx + 1}`),
    isDefinitive: Boolean(rawVer?.isDefinitive),
    workIds: Array.isArray(rawVer?.workIds) ? [...new Set(rawVer.workIds.filter(Boolean))] : [...fallbackWorkIds],
    rating: Math.max(0, Math.min(10, Number(rawVer?.rating || 0))),
    notes: typeof rawVer?.notes === 'string' ? rawVer.notes : '',
    avatarIdx: Math.max(0, Number(rawVer?.avatarIdx || 0)),
    photos: Array.isArray(rawVer?.photos) ? rawVer.photos.filter(Boolean) : [],
    combatStats: cStats,
    qualityStats: qStats,
    forms: Array.isArray(rawVer?.forms)
      ? rawVer.forms.map((f, fIdx) => {
          const fc = makeEmptyCombatStats();
          if (f?.combatStats && typeof f.combatStats === 'object') {
            VAULT_COMBAT_AXES.forEach((a) => {
              fc[a.id] = Math.max(0, Math.min(10, Number(f.combatStats[a.id] || 0)));
            });
          }
          return {
            id: f.id || uid('vfm'),
            name: (typeof f.name === 'string' && f.name.trim()) ? f.name.trim() : `Forma #${fIdx + 1}`,
            rating: Math.max(0, Math.min(10, Number(f.rating || 0))),
            coverData: typeof f.coverData === 'string' ? f.coverData : '',
            note: typeof f.note === 'string' ? f.note : '',
            combatStats: fc
          };
        })
      : []
  };
}

function normalizeVaultEntity(rawEnt) {
  const validKind = VAULT_KINDS.some((k) => k.id === rawEnt?.kind) ? rawEnt.kind : 'character';
  const workIds = Array.isArray(rawEnt?.workIds) ? [...new Set(rawEnt.workIds.filter(Boolean))] : [];
  const versions = Array.isArray(rawEnt?.versions) && rawEnt.versions.length > 0
    ? rawEnt.versions.map((v, i) => normalizeVaultVersion(v, i, workIds))
    : [normalizeVaultVersion({ name: 'Base', isDefinitive: true, workIds }, 0, workIds)];

  if (!versions.some((v) => v.isDefinitive)) {
    versions[0].isDefinitive = true;
  }

  const unionWorks = new Set(workIds);
  versions.forEach((v) => (v.workIds || []).forEach((w) => unionWorks.add(w)));

  return {
    id: rawEnt?.id || uid('ven'),
    kind: validKind,
    name: (typeof rawEnt?.name === 'string' && rawEnt.name.trim()) ? rawEnt.name.trim() : 'Sin nombre',
    alias: typeof rawEnt?.alias === 'string' ? rawEnt.alias : '',
    folderId: rawEnt?.folderId || null,
    codexIds: Array.isArray(rawEnt?.codexIds) ? [...new Set(rawEnt.codexIds.filter(Boolean))] : [],
    workIds: Array.from(unionWorks),
    franchiseIds: Array.isArray(rawEnt?.franchiseIds) ? [...new Set(rawEnt.franchiseIds.filter(Boolean))] : [],
    parentSystemId: rawEnt?.parentSystemId || '',
    rating: Math.max(0, Math.min(10, Number(rawEnt?.rating || 0))),
    notes: typeof rawEnt?.notes === 'string' ? rawEnt.notes : '',
    techniques: Array.isArray(rawEnt?.techniques)
      ? rawEnt.techniques.map((t, tIdx) => ({
          id: t.id || uid('vtc'),
          name: (typeof t.name === 'string' && t.name.trim()) ? t.name.trim() : `Técnica #${tIdx + 1}`,
          tag: typeof t.tag === 'string' ? t.tag : '',
          rating: Math.max(0, Math.min(10, Number(t.rating || 0))),
          coverData: typeof t.coverData === 'string' ? t.coverData : '',
          note: typeof t.note === 'string' ? t.note : ''
        }))
      : [],
    versions,
    legacyCharRef: rawEnt?.legacyCharRef || '',
    createdAt: rawEnt?.createdAt || Date.now()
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

  // Hidratar y migrar La Bóveda (vaultV1) + importar personajes previos de item.characters sin duplicar
  const rawVault = (rawSettings.vaultV1 && typeof rawSettings.vaultV1 === 'object') ? rawSettings.vaultV1 : {};
  const vaultEntities = Array.isArray(rawVault.entities)
    ? rawVault.entities.map((e) => normalizeVaultEntity(e))
    : [];

  const migratedLegacyRefs = new Set(vaultEntities.map((e) => e.legacyCharRef).filter(Boolean));
  items.forEach((it) => {
    (it.characters || []).forEach((ch) => {
      const refKey = `${it.id}::${ch.id || ch.name}`;
      if (migratedLegacyRefs.has(refKey)) return;
      migratedLegacyRefs.add(refKey);
      vaultEntities.push(normalizeVaultEntity({
        id: uid('ven'),
        kind: 'character',
        name: ch.name || 'Personaje',
        alias: ch.role || '',
        workIds: [it.id],
        legacyCharRef: refKey,
        versions: [{
          id: uid('vvr'),
          name: 'Base',
          isDefinitive: true,
          workIds: [it.id],
          notes: ch.role || '',
          avatarIdx: Number(ch.avatarIdx || 0),
          photos: Array.isArray(ch.photos) ? [...ch.photos] : []
        }]
      }));
    });
  });

  const entityIdSet = new Set(vaultEntities.map((e) => e.id));
  const vaultV1 = {
    migratedLegacyChars: true,
    folders: Array.isArray(rawVault.folders)
      ? rawVault.folders.map((f) => ({
          id: f.id || uid('vfd'),
          name: (typeof f.name === 'string' && f.name.trim()) ? f.name.trim() : 'Carpeta',
          parentId: f.parentId || null,
          color: f.color || '#feca57'
        }))
      : [],
    codex: Array.isArray(rawVault.codex)
      ? rawVault.codex.map((c) => ({
          id: c.id || uid('vcd'),
          name: (typeof c.name === 'string' && c.name.trim()) ? c.name.trim() : 'Colección',
          color: c.color || '#c084fc',
          description: typeof c.description === 'string' ? c.description : ''
        }))
      : [],
    entities: vaultEntities,
    links: Array.isArray(rawVault.links)
      ? rawVault.links
          .filter((l) => entityIdSet.has(l.sourceId) && entityIdSet.has(l.targetId))
          .map((l) => ({
            id: l.id || uid('vlk'),
            sourceId: l.sourceId,
            sourceVersionId: l.sourceVersionId || '',
            targetId: l.targetId,
            targetVersionId: l.targetVersionId || '',
            relation: l.relation || 'Usuario',
            techIds: Array.isArray(l.techIds) ? l.techIds : [],
            note: typeof l.note === 'string' ? l.note : ''
          }))
      : []
  };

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
      franchiseHubV3: { migrated: true, list: hubList },
      vaultV1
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
