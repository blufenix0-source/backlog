import { DB_CONFIG } from './config.js';
import { appState, setAppState, syncFranchiseMirrors } from './state.js';
import { createStylizedOfflinePoster, showToast, uid } from './utils.js';

export function openVaultDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_CONFIG.NAME, DB_CONFIG.VERSION);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(DB_CONFIG.STORE)) {
        db.createObjectStore(DB_CONFIG.STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveStateToDB() {
  syncFranchiseMirrors();
  try {
    const db = await openVaultDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(DB_CONFIG.STORE, 'readwrite');
      tx.objectStore(DB_CONFIG.STORE).put(appState, DB_CONFIG.KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    console.error('Error guardando en IndexedDB:', err);
  }
  try {
    localStorage.setItem(DB_CONFIG.LS_BACKUP, JSON.stringify(appState));
  } catch (_) {}
}

export async function loadStateFromDB() {
  try {
    const db = await openVaultDB();
    const data = await new Promise((resolve, reject) => {
      const tx = db.transaction(DB_CONFIG.STORE, 'readonly');
      const req = tx.objectStore(DB_CONFIG.STORE).get(DB_CONFIG.KEY);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    if (data && (Array.isArray(data.items) || data.settings)) {
      setAppState(data);
      return true;
    }
  } catch (err) {
    console.warn('Error leyendo IndexedDB, probando respaldo en localStorage...', err);
  }

  try {
    const raw = localStorage.getItem(DB_CONFIG.LS_BACKUP);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && (Array.isArray(parsed.items) || parsed.settings)) {
        setAppState(parsed);
        return true;
      }
    }
  } catch (_) {}

  return false;
}

export function seedInitialDemoCatalog() {
  const draculaId = 'item_dracula_book';
  const sotnId = 'item_castlevania_sotn';

  const demoRaw = {
    items: [
      {
        id: draculaId,
        title: 'Drácula — Bram Stoker',
        format: 'libros',
        coverData: createStylizedOfflinePoster('Drácula', 'Bram Stoker · 1897', '#2b0912', '#0d0407', '#ff2a55', '🧛'),
        status: 'backlog',
        rating: 9.0,
        date: '2026-02-15',
        gotyYear: '1897',
        platform: 'Físico',
        version: 'Original',
        language: 'Español',
        notes: 'Edición clásica ilustrada. Toca "Cambiar Portada" para buscar carátulas reales.',
        createdAt: Date.now() - 40000
      },
      {
        id: sotnId,
        title: 'Castlevania: Symphony of the Night',
        format: 'videojuegos',
        coverData: createStylizedOfflinePoster('Castlevania', 'Symphony of the Night', '#0f172a', '#090d16', '#40bcf4', '🏰'),
        status: 'completed',
        rating: 9.6,
        date: '2026-01-20',
        gotyYear: '1997',
        consumptionYear: '2026',
        consumptionMonth: '01',
        platform: 'PS1 / Emulador',
        version: 'Original',
        language: 'Voces JP / Texto ES',
        notes: 'Castillo invertido completado al 200.6%.',
        createdAt: Date.now() - 30000
      }
    ],
    settings: {
      franchiseHubV3: {
        migrated: true,
        list: [
          {
            id: uid('frn'),
            name: 'Universo Castlevania & Drácula',
            subtitle: 'Horror Gótico',
            status: 'active',
            formatScope: 'mixed',
            entries: [
              { entryId: uid('fre'), itemId: draculaId, releaseOrder: 1, chronoOrder: 1, canonStatus: 'main', editionRule: 'standard' },
              { entryId: uid('fre'), itemId: sotnId, releaseOrder: 2, chronoOrder: 2, canonStatus: 'main', editionRule: 'standard' }
            ]
          }
        ]
      }
    }
  };
  setAppState(demoRaw);
}

export function exportFullDatabaseJson() {
  const dataStr = JSON.stringify(appState, null, 2);
  const blob = new Blob([dataStr], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `mediavault_respaldo_${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
  showToast('Respaldo .JSON descargado');
}

export function importFullDatabaseJson(file, onSuccessRender) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async (e) => {
    try {
      const parsed = JSON.parse(e.target.result);
      if (parsed && (Array.isArray(parsed.items) || parsed.settings)) {
        setAppState(parsed);
        await saveStateToDB();
        closeBackupModal();
        if (onSuccessRender) onSuccessRender();
        showToast('Catálogo restaurado con éxito');
      } else {
        showToast('El archivo JSON no tiene un formato válido.', 'error');
      }
    } catch (_) {
      showToast('Error al leer el archivo JSON.', 'error');
    }
  };
  reader.readAsText(file);
}

export function openBackupModal(onImportDone) {
  const host = document.getElementById('modal-backup');
  if (!host) return;
  const rawJson = JSON.stringify(appState);
  const kb = Math.round(rawJson.length / 1024);
  const sizeLabel = kb > 1024 ? `${(kb / 1024).toFixed(2)} MB` : `${kb} KB`;
  const frCount = (appState.settings?.franchiseHubV3?.list || []).length;
  const tlCount = (appState.tierLists || []).length;
  const customImgCount = (appState.settings?.tierCustomImages || []).length;

  host.innerHTML = `
    <div class="mv-anim-in bg-lb-surface border border-lb-border rounded-2xl max-w-lg w-full p-5 space-y-4 shadow-2xl">
      <div class="flex items-center justify-between border-b border-lb-border pb-3">
        <div class="flex items-center gap-2">
          <i class="fa-solid fa-shield-halved text-lb-blue text-lg"></i>
          <h3 class="text-base font-extrabold text-white">Respaldo Offline y Almacenamiento</h3>
        </div>
        <button type="button" id="mv-backup-close" class="text-lb-text hover:text-white"><i class="fa-solid fa-xmark"></i></button>
      </div>

      <div class="bg-[#14181c] p-3.5 rounded-xl border border-lb-border space-y-1.5 text-xs">
        <div class="flex items-center justify-between">
          <span class="text-lb-text">Base de datos local:</span>
          <span class="font-bold text-lb-green">${DB_CONFIG.NAME} (v${DB_CONFIG.VERSION})</span>
        </div>
        <div class="flex items-center justify-between">
          <span class="text-lb-text">Obras guardadas:</span>
          <span class="font-bold text-white">${appState.items.length}</span>
        </div>
        <div class="flex items-center justify-between">
          <span class="text-lb-text">Franquicias / Sagas:</span>
          <span class="font-bold text-white">${frCount}</span>
        </div>
        <div class="flex items-center justify-between">
          <span class="text-lb-text">Tier Lists (${(appState.settings?.tierGroups || []).length} categorías):</span>
          <span class="font-bold text-white">${tlCount}</span>
        </div>
        <div class="flex items-center justify-between">
          <span class="text-lb-text">Imágenes propias en Tier Lists:</span>
          <span class="font-bold text-white">${customImgCount}</span>
        </div>
        <div class="flex items-center justify-between pt-1.5 border-t border-lb-border/60">
          <span class="text-lb-text">Peso total en tu dispositivo:</span>
          <span class="font-bold text-lb-blue">${sizeLabel}</span>
        </div>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
        <button type="button" id="mv-backup-export" class="py-2.5 px-4 rounded-xl bg-lb-blue hover:opacity-90 text-black font-extrabold text-xs flex items-center justify-center gap-2">
          <i class="fa-solid fa-file-export"></i><span>Exportar Respaldo (.JSON)</span>
        </button>
        <label class="cursor-pointer py-2.5 px-4 rounded-xl bg-lb-elevated hover:bg-lb-border text-white font-semibold text-xs flex items-center justify-center gap-2">
          <i class="fa-solid fa-file-import text-lb-green"></i><span>Importar Respaldo (.JSON)</span>
          <input type="file" id="mv-backup-import" accept=".json" class="hidden" />
        </label>
      </div>
    </div>
  `;
  host.classList.remove('hidden');
  host.onclick = (e) => { if (e.target === host) closeBackupModal(); };
  document.getElementById('mv-backup-close').onclick = closeBackupModal;
  document.getElementById('mv-backup-export').onclick = exportFullDatabaseJson;
  document.getElementById('mv-backup-import').onchange = (e) => {
    importFullDatabaseJson(e.target.files?.[0], onImportDone);
  };
}

export function closeBackupModal() {
  const host = document.getElementById('modal-backup');
  if (host) {
    host.classList.add('hidden');
    host.innerHTML = '';
  }
}
