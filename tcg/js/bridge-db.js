/* ==========================================================================
 * MÓDULO 1A — PUENTE SOLO-LECTURA CON MEDIAVAULT + BASE DE DATOS MV_TCG_DB
 * ========================================================================== */
(function () {
  'use strict';

  const TCG_DB_NAME = 'MV_TCG_DB';
  const TCG_STORE   = 'tcg_state_store';
  const TCG_KEY     = 'root_state';
  const LOCATOR_KEY = 'mv_tcg_vault_locator_v1';

  const DEFAULT_TCG_STATE = () => ({
    meta: { version: 1, updatedAt: Date.now() },
    cards: [],
    emergencyTechs: [],
    decks: [],
    towerProgress: { currentFloor: 1, bestFloor: 1, runsCompleted: 0 },
    settings: { defaultAiProfile: 'balanced' },
    cachedVaultSnapshot: null // Solo se usa si importas manualmente un .JSON de MediaVault en otro equipo
  });

  const Bridge = {
    tcgState: DEFAULT_TCG_STATE(),
    vaultRaw: null,
    vaultSource: 'none', // 'live-idb' | 'json-cache' | 'none'
    vaultDbName: '',
    catalog: {
      characters: [],
      units: [],
      equipments: [],
      systems: [],
      franchises: [],
      codexFolders: [],
      worksById: {}
    }
  };

  /* ------------------------------------------------------------------------
   * 1. BASE DE DATOS PROPIA DEL TCG (AISLADA DE MEDIAVAULT)
   * ------------------------------------------------------------------------ */
  function openOwnTcgDB() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(TCG_DB_NAME, 1);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(TCG_STORE)) {
          db.createObjectStore(TCG_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function loadOwnTcgState() {
    try {
      const db = await openOwnTcgDB();
      const saved = await new Promise((resolve) => {
        const tx = db.transaction(TCG_STORE, 'readonly');
        const req = tx.objectStore(TCG_STORE).get(TCG_KEY);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      });
      db.close();
      if (saved && typeof saved === 'object') {
        Bridge.tcgState = Object.assign(DEFAULT_TCG_STATE(), saved);
      }
    } catch (err) {
      console.warn('[TCGBridge] Usando estado inicial en memoria:', err);
    }
    return Bridge.tcgState;
  }

  async function saveOwnTcgState() {
    Bridge.tcgState.meta.updatedAt = Date.now();
    const db = await openOwnTcgDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(TCG_STORE, 'readwrite');
      tx.objectStore(TCG_STORE).put(Bridge.tcgState, TCG_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  }

  /* ------------------------------------------------------------------------
   * 2. DETECTOR NO DESTRUCTIVO (SOLO LECTURA) DE LA INDEXEDDB DE MEDIAVAULT
   * ------------------------------------------------------------------------ */
  function looksLikeMediaVaultState(obj) {
    if (!obj || typeof obj !== 'object') return null;
    if (Array.isArray(obj.items) || obj.settings?.charVault) return obj;
    if (obj.data && (Array.isArray(obj.data.items) || obj.data.settings?.charVault)) return obj.data;
    if (obj.state && (Array.isArray(obj.state.items) || obj.state.settings?.charVault)) return obj.state;
    return null;
  }

  function inspectDatabaseReadOnly(dbName) {
    return new Promise((resolve) => {
      if (!dbName || dbName === TCG_DB_NAME) { resolve(null); return; }
      let req;
      try {
        // Sin número de versión: jamás dispara onupgradeneeded ni altera esquemas ajenos
        req = indexedDB.open(dbName);
      } catch (e) {
        resolve(null);
        return;
      }

      req.onerror = () => resolve(null);
      req.onsuccess = () => {
        const db = req.result;
        const storeNames = Array.from(db.objectStoreNames || []);
        if (!storeNames.length) {
          db.close();
          resolve(null);
          return;
        }

        let idx = 0;
        const checkNextStore = () => {
          if (idx >= storeNames.length) {
            db.close();
            resolve(null);
            return;
          }
          const sName = storeNames[idx++];
          try {
            const tx = db.transaction(sName, 'readonly');
            const store = tx.objectStore(sName);
            const allReq = store.getAll();
            allReq.onsuccess = () => {
              const records = allReq.result || [];
              // Caso A: appState guardado como un objeto raíz
              for (const rec of records) {
                const match = looksLikeMediaVaultState(rec);
                if (match) {
                  db.close();
                  resolve({ dbName, storeName: sName, state: match });
                  return;
                }
              }
              // Caso B: Claves separadas ('items', 'settings') en un key-value store
              const keysReq = store.getAllKeys();
              keysReq.onsuccess = () => {
                const keys = keysReq.result || [];
                const map = {};
                keys.forEach((k, i) => { map[String(k)] = records[i]; });
                if (Array.isArray(map.items) || map.settings?.charVault) {
                  db.close();
                  resolve({ dbName, storeName: sName, state: { items: map.items || [], settings: map.settings || {} } });
                  return;
                }
                checkNextStore();
              };
              keysReq.onerror = () => checkNextStore();
            };
            allReq.onerror = () => checkNextStore();
          } catch (err) {
            checkNextStore();
          }
        };

        checkNextStore();
      };
    });
  }

  async function discoverLiveMediaVault() {
    const candidates = new Set();

    // 1. Última DB exitosa recordada
    const cachedName = localStorage.getItem(LOCATOR_KEY);
    if (cachedName) candidates.add(cachedName);

    // 2. Descubrimiento nativo en Android Chrome / Chromium (indexedDB.databases)
    if (typeof indexedDB.databases === 'function') {
      try {
        const dbs = await indexedDB.databases();
        dbs.forEach(d => { if (d.name && d.name !== TCG_DB_NAME) candidates.add(d.name); });
      } catch (e) {}
    }

    // 3. Nombres habituales de respaldo por si el navegador oculta databases()
    [
      'MediaVaultDB', 'mediavault', 'MediaVault', 'BacklogDB', 'backlog_db',
      'GameBacklogDB', 'PersonalBacklogDB', 'keyval-store', 'appDB'
    ].forEach(n => candidates.add(n));

    for (const name of candidates) {
      const found = await inspectDatabaseReadOnly(name);
      if (found && found.state) {
        localStorage.setItem(LOCATOR_KEY, found.dbName);
        Bridge.vaultRaw = found.state;
        Bridge.vaultSource = 'live-idb';
        Bridge.vaultDbName = `${found.dbName} → ${found.storeName}`;
        normalizeVaultCatalog(found.state);
        return true;
      }
    }

    // 4. Si no hay DB en este navegador, usar copia JSON importada previamente si existe
    if (Bridge.tcgState.cachedVaultSnapshot) {
      Bridge.vaultRaw = Bridge.tcgState.cachedVaultSnapshot;
      Bridge.vaultSource = 'json-cache';
      Bridge.vaultDbName = 'Respaldo JSON importado';
      normalizeVaultCatalog(Bridge.vaultRaw);
      return true;
    }

    Bridge.vaultRaw = null;
    Bridge.vaultSource = 'none';
    Bridge.vaultDbName = '';
    normalizeVaultCatalog(null);
    return false;
  }

  /* ------------------------------------------------------------------------
   * 3. NORMALIZADOR DE BÓVEDA + FRANQUICIAS + CÓDICE PARA LA FORJA Y MAZOS
   * ------------------------------------------------------------------------ */
  function normalizeVaultCatalog(raw) {
    const empty = { characters: [], units: [], equipments: [], systems: [], franchises: [], codexFolders: [], worksById: {} };
    if (!raw) { Bridge.catalog = empty; return empty; }

    const works = Array.isArray(raw.items) ? raw.items : [];
    const worksById = {};
    works.forEach(w => { if (w && w.id) worksById[w.id] = w; });

    const vault = raw.settings?.charVault || {};
    const masters = Array.isArray(vault.masters) ? vault.masters : [];
    const arsenal = Array.isArray(vault.arsenal) ? vault.arsenal : [];
    const systems = Array.isArray(vault.boveda?.systems) ? vault.boveda.systems : [];
    const folders = Array.isArray(vault.boveda?.folders) ? vault.boveda.folders : [];

    // 1. Franquicias (desde Módulo 3 franchiseHubV3 o respaldo clásico)
    const rawFrList = Array.isArray(raw.settings?.franchiseHubV3?.list)
      ? raw.settings.franchiseHubV3.list
      : (Array.isArray(raw.franchises) ? raw.franchises : []);

    const franchises = rawFrList.map(fr => ({
      id: fr.id || fr.name,
      name: fr.name || fr.title || 'Franquicia',
      cover: fr.cover || '',
      workIds: new Set((fr.entries || []).map(e => e.itemId || e).concat(fr.itemIds || []).filter(Boolean)),
      manualCharIds: new Set(fr.vaultLinks?.characterIds || []),
      manualUnitIds: new Set(fr.vaultLinks?.unitIds || []),
      manualGearIds: new Set(fr.vaultLinks?.gearIds || []),
      manualSysIds:  new Set(fr.vaultLinks?.systemIds || [])
    }));

    // 2. Mapa inverso de Códice (ej: quién está dentro de "Vampiros", "Mechas", etc.)
    const codexFolders = folders.filter(f => f.pillar === 'codex').map(f => ({
      id: f.id,
      name: f.name,
      refs: Array.isArray(f.codexRefs) ? f.codexRefs : []
    }));

    const codexByRefKey = {};
    codexFolders.forEach(cf => {
      cf.refs.forEach(r => {
        const key = `${r.kind}::${r.id}`;
        if (!codexByRefKey[key]) codexByRefKey[key] = [];
        codexByRefKey[key].push({ id: cf.id, name: cf.name });
      });
    });

    const getMasterFranchises = (m, isUnit) => {
      const mWorkIds = [];
      (m.versions || []).forEach(v => {
        if (v.sourceItemId) mWorkIds.push(v.sourceItemId);
        if (Array.isArray(v.sourceItemIds)) mWorkIds.push(...v.sourceItemIds);
      });
      return franchises
        .filter(fr => (isUnit ? fr.manualUnitIds.has(m.id) : fr.manualCharIds.has(m.id)) || mWorkIds.some(wid => fr.workIds.has(wid)))
        .map(fr => ({ id: fr.id, name: fr.name }));
    };

    const mapMaster = (m, isUnit) => {
      const versions = (m.versions || []).map(v => {
        const photos = Array.isArray(v.photos) ? v.photos : [];
        return {
          id: v.id,
          label: v.label || 'Base',
          avatar: photos[v.avatarIdx || 0] || photos[0] || '',
          forms: (v.forms || []).map(fm => ({
            id: fm.id,
            name: fm.name,
            image: fm.image || photos[v.avatarIdx || 0] || photos[0] || '',
            powerTierTag: fm.powerTierTag || ''
          })),
          systemIds: Array.isArray(v.systemIds) ? v.systemIds : []
        };
      });
      const mainAvatar = versions[0]?.avatar || '';
      return {
        id: m.id,
        name: m.name || 'Sin nombre',
        alias: m.alias || '',
        entityType: m.entityType || (isUnit ? 'unit' : 'character'),
        avatar: mainAvatar,
        versions,
        franchises: getMasterFranchises(m, isUnit),
        codexTags: codexByRefKey[`master::${m.id}`] || []
      };
    };

    const normChars = masters.filter(m => m.bovedaPillar !== 'armaments').map(m => mapMaster(m, false));
    const normUnits = masters.filter(m => m.bovedaPillar === 'armaments').map(m => mapMaster(m, true));

    const masterFranchiseLookup = {};
    [...normChars, ...normUnits].forEach(m => { masterFranchiseLookup[m.id] = m.franchises; });

    const sysLegacyIds = new Set(systems.map(s => s.legacyArsenalId).filter(Boolean));
    const normEquipments = arsenal
      .filter(a => !sysLegacyIds.has(a.id) || a.forceArmament)
      .map(a => {
        const frs = franchises.filter(fr => fr.manualGearIds.has(a.id)).map(f => ({ id: f.id, name: f.name }));
        const inherited = a.originMasterId ? (masterFranchiseLookup[a.originMasterId] || []) : [];
        const merged = Array.from(new Map([...frs, ...inherited].map(x => [x.id, x])).values());
        return {
          id: a.id,
          name: a.name || 'Equipo',
          description: a.description || '',
          image: a.image || '',
          franchises: merged,
          codexTags: codexByRefKey[`arsenal::${a.id}`] || []
        };
      });

    const normSystems = systems.map(s => {
      const frs = franchises.filter(fr => fr.manualSysIds.has(s.id)).map(f => ({ id: f.id, name: f.name }));
      const inherited = s.originMasterId ? (masterFranchiseLookup[s.originMasterId] || []) : [];
      const merged = Array.from(new Map([...frs, ...inherited].map(x => [x.id, x])).values());
      return {
        id: s.id,
        name: s.name || 'Sistema',
        systemClass: s.systemClass || 'Sistema Raíz',
        description: s.description || '',
        image: s.image || '',
        derivatives: Array.isArray(s.derivatives) ? s.derivatives : [],
        franchises: merged,
        codexTags: codexByRefKey[`system::${s.id}`] || []
      };
    });

    Bridge.catalog = {
      characters: normChars,
      units: normUnits,
      equipments: normEquipments,
      systems: normSystems,
      franchises: franchises.map(f => ({ id: f.id, name: f.name, cover: f.cover })),
      codexFolders: codexFolders.map(c => ({ id: c.id, name: c.name, count: c.refs.length })),
      worksById
    };
    return Bridge.catalog;
  }

  /* ------------------------------------------------------------------------
   * 4. RESPALDOS .JSON (IMPORTAR SNAPSHOT DE BÓVEDA Y EXPORTAR/IMPORTAR TCG)
   * ------------------------------------------------------------------------ */
  async function importVaultJsonFile(file) {
    const text = await file.text();
    const parsed = JSON.parse(text);
    const valid = looksLikeMediaVaultState(parsed);
    if (!valid) throw new Error('El archivo JSON no parece un respaldo válido de MediaVault.');
    Bridge.tcgState.cachedVaultSnapshot = valid;
    await saveOwnTcgState();
    Bridge.vaultRaw = valid;
    Bridge.vaultSource = 'json-cache';
    Bridge.vaultDbName = `Archivo: ${file.name}`;
    normalizeVaultCatalog(valid);
    return Bridge.catalog;
  }

  function exportTcgJsonFile() {
    const payload = Object.assign({}, Bridge.tcgState, { cachedVaultSnapshot: null });
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `vault-tcg-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  async function importTcgJsonFile(file) {
    const text = await file.text();
    const parsed = JSON.parse(text);
    if (!parsed || !Array.isArray(parsed.cards)) {
      throw new Error('El archivo no es un respaldo válido de Vault TCG.');
    }
    const keepSnap = Bridge.tcgState.cachedVaultSnapshot;
    Bridge.tcgState = Object.assign(DEFAULT_TCG_STATE(), parsed, { cachedVaultSnapshot: keepSnap });
    await saveOwnTcgState();
    return Bridge.tcgState;
  }

  window.TCGBridge = {
    async init() {
      await loadOwnTcgState();
      await discoverLiveMediaVault();
      return Bridge;
    },
    rescanVault: discoverLiveMediaVault,
    getState: () => Bridge.tcgState,
    saveState: saveOwnTcgState,
    getCatalog: () => Bridge.catalog,
    getSyncInfo: () => ({
      source: Bridge.vaultSource,
      dbName: Bridge.vaultDbName,
      counts: {
        characters: Bridge.catalog.characters.length,
        units:      Bridge.catalog.units.length,
        equipments: Bridge.catalog.equipments.length,
        systems:    Bridge.catalog.systems.length,
        franchises: Bridge.catalog.franchises.length,
        codex:      Bridge.catalog.codexFolders.length,
        forgedCards: Bridge.tcgState.cards.length,
        decks:       Bridge.tcgState.decks.length
      }
    }),
    importVaultJsonFile,
    exportTcgJsonFile,
    importTcgJsonFile
  };
})();
