import { FORMATS } from '../core/config.js';
import { appState, uiState, getWorkById, syncFranchiseMirrors } from '../core/state.js';
import { saveStateToDB } from '../core/db.js';
import {
  esc,
  uid,
  createStylizedOfflinePoster,
  convertUrlToOfflineBase64,
  showToast
} from '../core/utils.js';
import { openDetailsModal } from './work-modal.js';

const manualCtx = {
  reselectItemId: null,
  targetFranchiseId: null,
  draftCoverData: '',
  draftTitle: '',
  draftFormat: 'videojuegos',
  draftStatus: 'backlog'
};

/**
 * Recorta y comprime cualquier imagen local a proporción póster 2:3 (400x600 WebP ~30 KB) 100% offline.
 */
function compressLocalFileToPosterWebP(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Error leyendo archivo'));
    reader.onload = (e) => {
      const img = new Image();
      img.onerror = () => reject(new Error('Formato de imagen no válido'));
      img.onload = () => {
        const targetW = 400;
        const targetH = 600;
        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#14181c';
        ctx.fillRect(0, 0, targetW, targetH);

        const scale = Math.max(targetW / img.width, targetH / img.height);
        const w = img.width * scale;
        const h = img.height * scale;
        ctx.drawImage(img, (targetW - w) / 2, (targetH - h) / 2, w, h);
        resolve(canvas.toDataURL('image/webp', 0.82));
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  });
}

export function openSearchModal(presetFormat = null, options = {}) {
  const host = document.getElementById('modal-search');
  if (!host) return;

  manualCtx.reselectItemId = options.reselectItemId || null;
  manualCtx.targetFranchiseId = options.targetFranchiseId || null;

  const existingItem = manualCtx.reselectItemId ? getWorkById(manualCtx.reselectItemId) : null;

  manualCtx.draftFormat =
    (existingItem && existingItem.format) ||
    (presetFormat && presetFormat !== 'mixed' ? presetFormat : null) ||
    (uiState.currentFormatId && uiState.currentFormatId !== 'mixed' ? uiState.currentFormatId : 'videojuegos');

  manualCtx.draftTitle = existingItem ? existingItem.title : '';
  manualCtx.draftStatus = existingItem ? existingItem.status : 'backlog';
  manualCtx.draftCoverData = existingItem ? (existingItem.coverData || '') : '';

  renderManualWorkModal();
}

export function closeSearchModal() {
  const host = document.getElementById('modal-search');
  if (host) {
    host.classList.add('hidden');
    host.innerHTML = '';
  }
  manualCtx.reselectItemId = null;
  manualCtx.targetFranchiseId = null;
  manualCtx.draftCoverData = '';
}

function renderManualWorkModal() {
  const host = document.getElementById('modal-search');
  if (!host) return;

  const isReselect = Boolean(manualCtx.reselectItemId);
  const existingItem = isReselect ? getWorkById(manualCtx.reselectItemId) : null;
  const targetFr = manualCtx.targetFranchiseId
    ? (appState.settings?.franchiseHubV3?.list || []).find((f) => f.id === manualCtx.targetFranchiseId)
    : null;

  const heading = isReselect
    ? `Cambiar Portada: ${existingItem?.title || 'Obra'}`
    : targetFr
      ? `Nueva Obra en: ${targetFr.name}`
      : 'Agregar Nueva Obra';

  host.innerHTML = `
    <div class="mv-anim-in bg-lb-surface border border-lb-border rounded-2xl max-w-2xl w-full max-h-[92vh] flex flex-col shadow-2xl overflow-hidden my-auto">
      <!-- Cabecera -->
      <div class="px-4 sm:px-5 py-3.5 bg-lb-elevated/60 border-b border-lb-border flex items-center justify-between gap-2">
        <div class="flex items-center gap-2.5 min-w-0">
          <i class="fa-solid fa-image text-lb-green text-base flex-shrink-0"></i>
          <div class="min-w-0">
            <h2 class="text-sm sm:text-base font-extrabold text-white truncate">${esc(heading)}</h2>
            <p class="text-[11px] text-lb-text truncate">Sube tu imagen, arrástrala, pégala con Ctrl+V o usa un enlace directo.</p>
          </div>
        </div>
        <button type="button" onclick="ShelfSearch.close()" class="w-8 h-8 rounded-lg bg-lb-elevated hover:bg-lb-border text-lb-text hover:text-white flex items-center justify-center flex-shrink-0">
          <i class="fa-solid fa-xmark"></i>
        </button>
      </div>

      <!-- Cuerpo -->
      <div class="p-4 sm:p-5 overflow-y-auto grid grid-cols-1 sm:grid-cols-12 gap-4 sm:gap-5 items-start">
        <!-- Vista Previa 2:3 / Zona Drag & Drop -->
        <div class="sm:col-span-5 flex flex-col items-center gap-2">
          <label ondragover="event.preventDefault(); this.classList.add('border-lb-green');"
                 ondragleave="this.classList.remove('border-lb-green');"
                 ondrop="ShelfSearch.onDropFile(event)"
                 class="w-40 sm:w-full aspect-[2/3] rounded-xl overflow-hidden bg-[#14181c] border-2 border-dashed border-white/15 hover:border-lb-green transition-colors cursor-pointer relative flex flex-col items-center justify-center text-center p-3 group shadow-xl">
            ${manualCtx.draftCoverData ? `
              <img src="${manualCtx.draftCoverData}" alt="Vista previa" class="absolute inset-0 w-full h-full object-cover" />
              <div class="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center p-2">
                <span class="px-3 py-1.5 rounded-xl bg-lb-green text-black font-extrabold text-xs">Cambiar imagen</span>
              </div>
            ` : `
              <i class="fa-solid fa-cloud-arrow-up text-2xl text-lb-blue mb-2 group-hover:scale-110 transition-transform"></i>
              <span class="text-xs font-extrabold text-white">Toca para elegir foto</span>
              <span class="text-[10.5px] text-lb-text mt-1">o arrastra / pega (Ctrl+V) aquí</span>
            `}
            <input type="file" accept="image/*" onchange="ShelfSearch.onFilePicked(event)" class="hidden" />
          </label>

          ${manualCtx.draftCoverData ? `
            <button type="button" onclick="ShelfSearch.clearDraftCover()"
                    class="text-[11px] font-semibold text-lb-text hover:text-red-300">
              Quitar imagen seleccionada
            </button>
          ` : ''}
        </div>

        <!-- Formulario -->
        <div class="sm:col-span-7 space-y-3.5 min-w-0 w-full">
          ${!isReselect ? `
            <div>
              <label class="block text-[11px] font-bold uppercase tracking-wider text-lb-text mb-1">Título de la Obra *</label>
              <input id="manual-work-title" type="text" value="${esc(manualCtx.draftTitle)}"
                     oninput="ShelfSearch.syncField('draftTitle', this.value)"
                     onkeydown="if(event.key==='Enter') ShelfSearch.save()"
                     placeholder="Ej: Persona 3 FES, Ni no Kuni, JoJo Parte 7..."
                     class="w-full h-10 px-3 rounded-xl bg-[#14181c] border border-lb-border text-white text-xs sm:text-sm font-bold focus:outline-none focus:border-lb-green" />
            </div>

            <div class="grid grid-cols-2 gap-2.5">
              <div>
                <label class="block text-[11px] font-bold uppercase tracking-wider text-lb-text mb-1">Formato</label>
                <select onchange="ShelfSearch.syncField('draftFormat', this.value)"
                        class="w-full h-10 px-2.5 rounded-xl bg-[#14181c] border border-lb-border text-white text-xs font-bold focus:outline-none focus:border-lb-green">
                  ${FORMATS.map((f) => `
                    <option value="${f.id}" ${manualCtx.draftFormat === f.id ? 'selected' : ''}>${esc(f.name)}</option>
                  `).join('')}
                </select>
              </div>

              <div>
                <label class="block text-[11px] font-bold uppercase tracking-wider text-lb-text mb-1">Estado Inicial</label>
                <select onchange="ShelfSearch.syncField('draftStatus', this.value)"
                        class="w-full h-10 px-2.5 rounded-xl bg-[#14181c] border border-lb-border text-white text-xs font-bold focus:outline-none focus:border-lb-green">
                  <option value="backlog" ${manualCtx.draftStatus === 'backlog' ? 'selected' : ''}>⏳ En espera</option>
                  <option value="playing" ${manualCtx.draftStatus === 'playing' ? 'selected' : ''}>🔥 En curso</option>
                  <option value="completed" ${manualCtx.draftStatus === 'completed' ? 'selected' : ''}>✅ Completado</option>
                </select>
              </div>
            </div>
          ` : ''}

          <!-- Subir desde archivo -->
          <div class="p-3 rounded-xl bg-[#14181c] border border-lb-border space-y-2.5">
            <label class="cursor-pointer w-full py-2 px-3 rounded-xl bg-lb-elevated hover:bg-lb-border text-white text-xs font-bold flex items-center justify-center gap-2 transition-colors">
              <i class="fa-solid fa-folder-open text-lb-green"></i>
              <span>Seleccionar archivo de mi dispositivo</span>
              <input type="file" accept="image/*" onchange="ShelfSearch.onFilePicked(event)" class="hidden" />
            </label>

            <!-- Pegar URL directa -->
            <div class="pt-2 border-t border-white/[0.06] space-y-1.5">
              <label class="block text-[10.5px] font-bold uppercase tracking-wider text-lb-text">O pegar enlace directo (URL)</label>
              <div class="flex items-center gap-1.5">
                <input id="manual-cover-url" type="url" placeholder="https://... (.jpg, .png, .webp)"
                       onkeydown="if(event.key==='Enter'){ event.preventDefault(); ShelfSearch.loadFromUrl(); }"
                       class="flex-1 h-9 px-3 rounded-lg bg-lb-surface border border-lb-border text-white text-xs focus:outline-none focus:border-lb-blue" />
                <button type="button" onclick="ShelfSearch.loadFromUrl()"
                        class="h-9 px-3 rounded-lg bg-lb-blue hover:opacity-90 text-black font-extrabold text-xs flex-shrink-0">
                  Cargar
                </button>
              </div>
            </div>

            <!-- Póster tipográfico provisional -->
            <div class="pt-2 border-t border-white/[0.06] flex items-center justify-between gap-2">
              <span class="text-[11px] text-lb-text">¿Aún no tienes la imagen?</span>
              <button type="button" onclick="ShelfSearch.generatePlaceholderPoster()"
                      class="text-[11px] font-bold text-lb-orange hover:underline">
                Generar carátula provisional
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- Pie de guardado -->
      <div class="px-4 sm:px-5 py-3 bg-[#14181c] border-t border-lb-border flex items-center justify-end gap-2">
        <button type="button" onclick="ShelfSearch.close()"
                class="px-4 py-2 rounded-xl bg-lb-elevated hover:bg-lb-border text-white text-xs font-semibold">
          Cancelar
        </button>
        <button type="button" id="manual-save-btn" onclick="ShelfSearch.save()"
                class="px-5 py-2 rounded-xl bg-lb-green hover:bg-[#00c84b] text-black font-extrabold text-xs shadow flex items-center gap-1.5">
          <i class="fa-solid fa-check"></i>
          <span>${isReselect ? 'Guardar Portada' : 'Guardar Obra'}</span>
        </button>
      </div>
    </div>
  `;

  host.classList.remove('hidden');
  host.onclick = (e) => { if (e.target === host) closeSearchModal(); };

  if (!isReselect) {
    setTimeout(() => document.getElementById('manual-work-title')?.focus(), 40);
  }
}

async function processLocalImageFile(file) {
  if (!file || !file.type.startsWith('image/')) {
    showToast('Selecciona un archivo de imagen válido.', 'info');
    return;
  }
  try {
    if (!manualCtx.draftTitle && !manualCtx.reselectItemId) {
      const inp = document.getElementById('manual-work-title');
      const cleanName = file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim();
      if (cleanName && (!inp || !inp.value.trim())) {
        manualCtx.draftTitle = cleanName;
      }
    }
    manualCtx.draftCoverData = await compressLocalFileToPosterWebP(file);
    renderManualWorkModal();
    showToast('Portada lista en memoria offline');
  } catch (_) {
    showToast('No se pudo procesar esa imagen.', 'error');
  }
}

export const ShelfSearch = {
  open: openSearchModal,
  close: closeSearchModal,

  syncField(key, val) {
    manualCtx[key] = val;
  },

  clearDraftCover() {
    manualCtx.draftCoverData = '';
    renderManualWorkModal();
  },

  async onFilePicked(event) {
    const file = event.target.files?.[0];
    if (file) await processLocalImageFile(file);
  },

  async onDropFile(event) {
    event.preventDefault();
    event.currentTarget.classList.remove('border-lb-green');
    const file = event.dataTransfer?.files?.[0];
    if (file) await processLocalImageFile(file);
  },

  async loadFromUrl() {
    const url = (document.getElementById('manual-cover-url')?.value || '').trim();
    if (!url) {
      showToast('Pega primero un enlace directo de imagen.', 'info');
      return;
    }
    showToast('Cargando y comprimiendo imagen...', 'info');
    const converted = await convertUrlToOfflineBase64(url, 400, 600);
    manualCtx.draftCoverData = converted;
    renderManualWorkModal();
    showToast('Imagen cargada');
  },

  generatePlaceholderPoster() {
    const isReselect = Boolean(manualCtx.reselectItemId);
    const existingItem = isReselect ? getWorkById(manualCtx.reselectItemId) : null;
    const title = isReselect
      ? (existingItem?.title || 'Obra')
      : ((document.getElementById('manual-work-title')?.value || manualCtx.draftTitle || '').trim() || 'Nueva Obra');
    const fmt = FORMATS.find((f) => f.id === manualCtx.draftFormat) || FORMATS[0];

    manualCtx.draftTitle = title;
    manualCtx.draftCoverData = createStylizedOfflinePoster(title, fmt.singular, '#1e293b', '#0f172a', fmt.accent, '✦');
    renderManualWorkModal();
  },

  async save() {
    const isReselect = Boolean(manualCtx.reselectItemId);

    // Si pegó un URL en la caja pero no pulsó "Cargar", convertirlo automáticamente
    const pendingUrl = (document.getElementById('manual-cover-url')?.value || '').trim();
    if (pendingUrl && !manualCtx.draftCoverData) {
      manualCtx.draftCoverData = await convertUrlToOfflineBase64(pendingUrl, 400, 600);
    }

    if (isReselect) {
      const existing = getWorkById(manualCtx.reselectItemId);
      if (!existing) {
        closeSearchModal();
        return;
      }
      if (!manualCtx.draftCoverData) {
        showToast('Elige una imagen o genera una carátula antes de guardar.', 'info');
        return;
      }
      existing.coverData = manualCtx.draftCoverData;
      await saveStateToDB();
      const id = existing.id;
      closeSearchModal();
      window.App?.refreshCurrentView?.();
      openDetailsModal(id);
      showToast('Portada actualizada offline');
      return;
    }

    const titleInput = document.getElementById('manual-work-title');
    const finalTitle = (titleInput ? titleInput.value : manualCtx.draftTitle).trim();
    if (!finalTitle) {
      showToast('Escribe el título de la obra.', 'info');
      titleInput?.focus();
      return;
    }

    const fmt = FORMATS.find((f) => f.id === manualCtx.draftFormat) || FORMATS[0];
    const finalCover = manualCtx.draftCoverData ||
      createStylizedOfflinePoster(finalTitle, fmt.singular, '#1e293b', '#0f172a', fmt.accent, '✦');

    const newItem = {
      id: uid('item'),
      title: finalTitle,
      format: fmt.id,
      coverData: finalCover,
      status: manualCtx.draftStatus || 'backlog',
      rating: 0,
      date: new Date().toISOString().slice(0, 10),
      gotyYear: '',
      consumptionYear: '',
      consumptionMonth: '',
      platform: '',
      version: '',
      language: '',
      notes: '',
      extras: [],
      characters: [],
      createdAt: Date.now()
    };

    appState.items.unshift(newItem);

    if (manualCtx.targetFranchiseId) {
      const fr = (appState.settings?.franchiseHubV3?.list || []).find((f) => f.id === manualCtx.targetFranchiseId);
      if (fr && !fr.entries.some((e) => e.itemId === newItem.id)) {
        const nextOrder = fr.entries.length + 1;
        fr.entries.push({
          entryId: uid('fre'),
          itemId: newItem.id,
          releaseDate: '',
          releaseOrder: nextOrder,
          chronoOrder: nextOrder,
          branch: '',
          canonStatus: 'main',
          editionRule: 'standard',
          replayReasons: [],
          segmentRange: '',
          bridgeNote: '',
          platformNote: '',
          manualDone: newItem.status === 'completed'
        });
        syncFranchiseMirrors();
      }
    }

    await saveStateToDB();
    closeSearchModal();
    window.App?.refreshCurrentView?.();
    showToast(`"${finalTitle}" guardada en tu estantería`);
    openDetailsModal(newItem.id);
  }
};

// Soporte global para pegar una imagen copiada (Ctrl+V) mientras el modal está abierto
document.addEventListener('paste', async (e) => {
  const host = document.getElementById('modal-search');
  if (!host || host.classList.contains('hidden')) return;
  const items = Array.from(e.clipboardData?.items || []);
  const imgItem = items.find((it) => it.type.startsWith('image/'));
  if (imgItem) {
    e.preventDefault();
    const file = imgItem.getAsFile();
    if (file) await processLocalImageFile(file);
  }
});

window.ShelfSearch = ShelfSearch;
