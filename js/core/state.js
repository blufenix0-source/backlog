import { FORMATS, DEFAULT_POWER_TIERS, DEFAULT_TIER_ROWS, RADAR_AXES } from './config.js';
import { uid, cleanYear, extractYearFromDate } from './utils.js';

export function defaultRadarStats(seed = null) {
  const base = { ap: 5, spd: 5, dur: 5, rng: 4, biq: 5, hax: 3 };
  if (!seed || typeof seed !== 'object') return base;
  const out = {};
  RADAR_AXES.forEach((a) => {
    const n = Number(seed[a.key]);
    out[a.key] = Number.isFinite(n) ? Math.max(0, Math.min(10, n)) : base[a.key];
  });
  return out;
}

export function createEmptyState() {
  return {
    items: [],
    organizers: [],
    franchises: [],
    tierLists: [],
    apiKeys: {},
    settings: {
      hideOrganizedInFormatGrid: false,
      tierPosterSize: 'compact',
      tierGroups: ['General'],
      tierCustomImages: [],
      goty: { subcategories: {}, rankings: {}, bestLimit: {} },
      consumedAwards: { rankings: {}, subcategories: {}, customYears: [] },
      charVault: {
        cardDensity: 'compact',
        masters: [],
        arsenal: [],
        evolutions: [],
        organizations: [],
        powerScale: { tiers: DEFAULT_POWER_TIERS.map((t) => ({ ...t })), entries: [] },
        vsArena: { history: [] },
        boveda: { migratedV1: true, folders: [], systems: [] }
      },
      tierVaultV2: { migrated: true, boards: [] },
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

/**
 * Hidrata y migra de forma no destructiva cualquier estado previo de MediaVault.
 */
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
        gotyYear: cleanYear(it.gotyYear),
        consumptionYear: cleanYear(it.consumptionYear),
        extras: Array.isArray(it.extras) ? it.extras : [],
        characters: Array.isArray(it.characters) ? it.characters : []
      }))
    : [];

  const itemsMap = new Map(items.map((i) => [i.id, i]));
  const rawSettings = (rawData.settings && typeof rawData.settings === 'object') ? rawData.settings : {};

  // 1. GOTY & Mi Año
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
    customYears: Array.isArray(rawSettings.consumedAwards?.customYears) ? rawSettings.consumedAwards.customYears : []
  };

  // 2. Bóveda (charVault + boveda 1A + formas/radar 1B + multi-obra 2.4b + evoluciones unificadas)
  const rawVault = (rawSettings.charVault && typeof rawSettings.charVault === 'object') ? rawSettings.charVault : {};
  const masters = Array.isArray(rawVault.masters) ? rawVault.masters.map((m) => {
    const versions = Array.isArray(m.versions) ? m.versions.map((v) => {
      const idSet = new Set();
      if (Array.isArray(v.sourceItemIds)) v.sourceItemIds.forEach((id) => { if (itemsMap.has(id)) idSet.add(id); });
      if (v.sourceItemId && itemsMap.has(v.sourceItemId)) idSet.add(v.sourceItemId);
      const sourceItemIds = Array.from(idSet);

      const radarStats = defaultRadarStats(v.radarStats);
      const systemIds = Array.isArray(v.systemIds) ? v.systemIds : [];
      const forms = Array.isArray(v.forms) ? v.forms.map((f) => ({
        ...f,
        radarStats: defaultRadarStats(f.radarStats || radarStats),
        systemIds: Array.isArray(f.systemIds) ? f.systemIds : [...systemIds],
        combatRole: f.combatRole || v.combatRole || '',
        affinity: f.affinity || v.affinity || ''
      })) : [];

      return {
        ...v,
        sourceItemIds,
        sourceItemId: sourceItemIds[0] || '',
        photos: Array.isArray(v.photos) ? v.photos : [],
        arsenalIds: Array.isArray(v.arsenalIds) ? v.arsenalIds : [],
        systemIds,
        radarStats,
        combatRole: v.combatRole || '',
        affinity: v.affinity || '',
        qualityNotes: (v.qualityNotes && typeof v.qualityNotes === 'object') ? v.qualityNotes : {},
        forms,
        linkedItemCharRefs: Array.isArray(v.linkedItemCharRefs)
          ? v.linkedItemCharRefs
          : (v.linkedItemCharRef ? [v.linkedItemCharRef] : [])
      };
    }) : [];

    return {
      ...m,
      versions,
      definitiveVersionId: m.definitiveVersionId || versions[0]?.id || ''
    };
  }) : [];

  const arsenal = Array.isArray(rawVault.arsenal) ? rawVault.arsenal : [];
  const organizations = Array.isArray(rawVault.organizations) ? rawVault.organizations : [];

  // Unificar evoluciones (soporta tanto steps[] de 1.2 como nodes[] de 1B)
  const evolutions = Array.isArray(rawVault.evolutions) ? rawVault.evolutions.map((ev) => ({
    ...ev,
    title: ev.title || ev.name || 'Cadena Evolutiva',
    name: ev.name || ev.title || 'Cadena Evolutiva',
    steps: Array.isArray(ev.steps) ? ev.steps : [],
    nodes: Array.isArray(ev.nodes) ? ev.nodes : []
  })) : [];

  const powerScale = {
    tiers: (Array.isArray(rawVault.powerScale?.tiers) && rawVault.powerScale.tiers.length)
      ? rawVault.powerScale.tiers
      : DEFAULT_POWER_TIERS.map((t) => ({ ...t })),
    entries: Array.isArray(rawVault.powerScale?.entries) ? rawVault.powerScale.entries : []
  };

  const vsArena = {
    history: Array.isArray(rawVault.vsArena?.history) ? rawVault.vsArena.history : []
  };

  const rawBoveda = (rawVault.boveda && typeof rawVault.boveda === 'object') ? rawVault.boveda : {};
  const bovedaSystems = Array.isArray(rawBoveda.systems) ? [...rawBoveda.systems] : [];

  if (!rawBoveda.migratedV1) {
    const sysCats = new Set(['ability', 'power', 'transformation', 'stand', 'magic']);
    arsenal.forEach((item) => {
      if (sysCats.has(item.category) && !bovedaSystems.some((s) => s.legacyArsenalId === item.id)) {
        bovedaSystems.push({
          id: uid('sys'),
          legacyArsenalId: item.id,
          name: item.name || 'Sistema / Poder',
          folderId: null,
          image: item.image || '',
          originMasterId: item.originMasterId || '',
          originOwnerName: item.originOwnerName || '',
          systemClass: item.category === 'transformation' ? 'Transformación / Estado' : 'Habilidad / Sistema',
          description: item.description || '',
          derivatives: [],
          createdAt: item.createdAt || Date.now()
        });
      }
    });
  }

  // 3. Unificar Franquicias Hub v3 con Organizers / Sagas de formato
  const rawHubList = Array.isArray(rawSettings.franchiseHubV3?.list) ? rawSettings.franchiseHubV3.list : [];
  const hubList = rawHubList.map((fr) => ({
    ...fr,
    formatScope: fr.formatScope || 'mixed',
    entries: (Array.isArray(fr.entries) ? fr.entries : [])
      .map((e, idx) => normalizeFranchiseEntry(e, idx, itemsMap))
      .filter((e) => itemsMap.has(e.itemId)),
    vaultLinks: {
      characterIds: Array.isArray(fr.vaultLinks?.characterIds) ? fr.vaultLinks.characterIds : [],
      unitIds:      Array.isArray(fr.vaultLinks?.unitIds)      ? fr.vaultLinks.unitIds      : [],
      gearIds:      Array.isArray(fr.vaultLinks?.gearIds)      ? fr.vaultLinks.gearIds      : [],
      systemIds:    Array.isArray(fr.vaultLinks?.systemIds)    ? fr.vaultLinks.systemIds    : [],
      orgIds:       Array.isArray(fr.vaultLinks?.orgIds)       ? fr.vaultLinks.orgIds       : []
    }
  }));

  const hubByName = new Map(hubList.map((f) => [f.name.trim().toLowerCase(), f]));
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
        vaultLinks: { characterIds: [], unitIds: [], gearIds: [], systemIds: [], orgIds: [] },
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

  // Mantener espejos sincronizados en organizers y franchises para compatibilidad total
  const organizersMirror = hubList.map((f) => ({
    id: f.id,
    name: f.name,
    title: f.name,
    format: f.formatScope || 'mixed',
    itemIds: Array.from(new Set(f.entries.map((e) => e.itemId)))
  }));

  // 4. Unificar Tier Lists V2 con listas y sub-listas previas + imágenes propias
  const rawBoards = Array.isArray(rawSettings.tierVaultV2?.boards) ? [...rawSettings.tierVaultV2.boards] : [];
  if (!rawSettings.tierVaultV2?.migrated && Array.isArray(rawData.tierLists)) {
    const customImgs = Array.isArray(rawSettings.tierCustomImages) ? rawSettings.tierCustomImages : [];
    rawData.tierLists.forEach((old) => {
      if (!old || typeof old !== 'object') return;
      const tokens = {};
      const rows = Array.isArray(old.rows) ? old.rows.map((r) => {
        const tokenIds = [];
        (r.itemIds || r.items || []).forEach((rawRef) => {
          const id = typeof rawRef === 'string' ? rawRef : rawRef?.id;
          const work = itemsMap.get(id);
          const custom = !work ? customImgs.find((c) => c.id === id) : null;
          const srcObj = work || custom;
          if (srcObj) {
            const tid = uid('tok');
            tokens[tid] = {
              id: tid,
              refKey: work ? `work::${work.id}` : `custom::${custom.id}`,
              name: srcObj.title || srcObj.name || 'Imagen',
              sub: work ? (work.format || '') : 'Imagen subida',
              image: srcObj.coverData || srcObj.cover || ''
            };
            tokenIds.push(tid);
          }
        });
        return { id: r.id || uid('row'), label: r.label || 'A', color: r.color || '#feca57', tokenIds };
      }) : DEFAULT_TIER_ROWS.map((t) => ({ id: uid('row'), label: t.label, color: t.color, tokenIds: [] }));

      const poolIds = [];
      customImgs.filter((c) => c.tierListId === old.id).forEach((c) => {
        const refKey = `custom::${c.id}`;
        if (!Object.values(tokens).some((t) => t.refKey === refKey)) {
          const tid = uid('tok');
          tokens[tid] = { id: tid, refKey, name: c.title || 'Imagen', sub: 'Imagen subida', image: c.coverData || '' };
          poolIds.push(tid);
        }
      });

      rawBoards.push({
        id: old.id || uid('tlb'),
        title: old.group && old.group !== 'General' ? `${old.group} — ${old.name}` : (old.name || 'Tier List'),
        division: old.division || 'franchises',
        thumbRatio: 'poster',
        thumbSize: 'md',
        rows,
        poolIds,
        tokens,
        createdAt: Date.now()
      });
    });
  }

  return {
    ...base,
    ...rawData,
    items,
    organizers: organizersMirror,
    franchises: organizersMirror,
    tierLists: Array.isArray(rawData.tierLists) ? rawData.tierLists : [],
    apiKeys: (rawData.apiKeys && typeof rawData.apiKeys === 'object') ? rawData.apiKeys : {},
    settings: {
      ...base.settings,
      ...rawSettings,
      goty,
      consumedAwards,
      charVault: {
        cardDensity: rawVault.cardDensity || 'compact',
        masters,
        arsenal,
        evolutions,
        organizations,
        powerScale,
        vsArena,
        boveda: {
          migratedV1: true,
          folders: Array.isArray(rawBoveda.folders) ? rawBoveda.folders : [],
          systems: bovedaSystems
        }
      },
      tierVaultV2: { migrated: true, boards: rawBoards },
      franchiseHubV3: { migrated: true, list: hubList }
    }
  };
}

export function setAppState(nextRawState) {
  appState = hydrateAndMigrateState(nextRawState);
  syncMultiWorkVaultToShelf();
  syncFranchiseMirrors();
  return appState;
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

/**
 * Sincronización directa Multi-Obra: 1 Versión en Bóveda <-> N Obras en Estantería.
 */
export function syncMultiWorkVaultToShelf() {
  const masters = appState.settings?.charVault?.masters;
  const items = appState.items;
  if (!Array.isArray(masters) || !Array.isArray(items) || !items.length) return false;

  let changed = false;
  const validPairs = new Set();

  masters.forEach((master) => {
    const versions = Array.isArray(master.versions) ? master.versions : [];
    const workVerCount = {};

    versions.forEach((v) => {
      const ids = Array.isArray(v.sourceItemIds) ? v.sourceItemIds.filter((id) => !!getWorkById(id)) : [];
      if (v.sourceItemId && getWorkById(v.sourceItemId) && !ids.includes(v.sourceItemId)) {
        ids.push(v.sourceItemId);
      }
      v.sourceItemIds = ids;
      v.sourceItemId = ids[0] || '';
      ids.forEach((wId) => { workVerCount[wId] = (workVerCount[wId] || 0) + 1; });
    });

    versions.forEach((v) => {
      const workIds = v.sourceItemIds || [];
      const vPhotos = Array.isArray(v.photos) ? v.photos : [];
      const vAv = (v.avatarIdx >= 0 && v.avatarIdx < vPhotos.length) ? v.avatarIdx : 0;
      if (!Array.isArray(v.linkedItemCharRefs)) v.linkedItemCharRefs = [];

      v.linkedItemCharRefs = v.linkedItemCharRefs.filter((ref) => {
        if (!ref?.itemId) return false;
        if (workIds.includes(ref.itemId)) return true;
        const oldWork = getWorkById(ref.itemId);
        if (oldWork && Array.isArray(oldWork.characters)) {
          const idx = oldWork.characters.findIndex((c) => c.id === ref.charId && (c.syncedFromVault || c.vaultMasterId === master.id));
          if (idx > -1) { oldWork.characters.splice(idx, 1); changed = true; }
        }
        changed = true;
        return false;
      });

      workIds.forEach((wId) => {
        const targetItem = getWorkById(wId);
        if (!targetItem) return;
        if (!Array.isArray(targetItem.characters)) targetItem.characters = [];

        let ref = v.linkedItemCharRefs.find((r) => r.itemId === wId) || null;
        let shelfChar = ref ? targetItem.characters.find((c) => c.id === ref.charId) : null;
        if (!shelfChar) {
          shelfChar = targetItem.characters.find((c) => c.vaultMasterId === master.id && c.vaultVersionId === v.id) || null;
        }

        const desiredName = (workVerCount[wId] > 1 && v.label) ? `${master.name} (${v.label})` : master.name;
        const desiredRole = [
          master.bovedaPillar === 'armaments' ? 'Unidad / Mecha' : (master.entityType === 'bestiary' ? (master.threatTag || 'Bestiario') : ''),
          v.label && v.label !== targetItem.title ? v.label : '',
          master.alias || ''
        ].filter(Boolean).join(' · ');

        if (!shelfChar) {
          shelfChar = {
            id: uid('chr'),
            name: desiredName,
            role: desiredRole,
            avatarIdx: vAv,
            photos: [...vPhotos],
            syncedFromVault: true,
            vaultMasterId: master.id,
            vaultVersionId: v.id
          };
          targetItem.characters.push(shelfChar);
          v.linkedItemCharRefs.push({ itemId: wId, charId: shelfChar.id });
          changed = true;
        } else {
          if (!ref) { v.linkedItemCharRefs.push({ itemId: wId, charId: shelfChar.id }); changed = true; }
          else if (ref.charId !== shelfChar.id) { ref.charId = shelfChar.id; changed = true; }

          shelfChar.vaultMasterId = master.id;
          shelfChar.vaultVersionId = v.id;
          if (shelfChar.name !== desiredName) { shelfChar.name = desiredName; changed = true; }
          if (desiredRole && shelfChar.role !== desiredRole) { shelfChar.role = desiredRole; changed = true; }

          const sPhotos = Array.isArray(shelfChar.photos) ? shelfChar.photos : [];
          if (vPhotos.length > 0 && (sPhotos.length !== vPhotos.length || sPhotos[0] !== vPhotos[0] || shelfChar.avatarIdx !== vAv)) {
            shelfChar.photos = [...vPhotos];
            shelfChar.avatarIdx = vAv;
            changed = true;
          } else if (vPhotos.length === 0 && sPhotos.length > 0) {
            v.photos = [...sPhotos];
            v.avatarIdx = shelfChar.avatarIdx || 0;
            changed = true;
          }
        }
        validPairs.add(`${wId}::${shelfChar.id}`);
      });

      v.linkedItemCharRef = v.linkedItemCharRefs[0] || null;
    });
  });

  items.forEach((item) => {
    if (!Array.isArray(item.characters)) return;
    const before = item.characters.length;
    item.characters = item.characters.filter((ch) => !ch.syncedFromVault || validPairs.has(`${item.id}::${ch.id}`));
    if (item.characters.length !== before) changed = true;
  });

  return changed;
}
