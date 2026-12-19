import { FORMATS, STATUS_MAP, STATUS_CYCLE } from '../core/config.js';
import {
  appState,
  getWorkById,
  syncMultiWorkVaultToShelf,
  syncFranchiseMirrors,
  defaultRadarStats
} from '../core/state.js';
import { saveStateToDB } from '../core/db.js';
import {
  esc,
  uid,
  cleanYear,
  getTrafficColor,
  compressImageFile,
  convertUrlToOfflineBase64,
  showToast,
  openConfirmModal
} from '../core/utils.js';
import { openSearchModal } from './cover-search.js';

const modalState = {
  itemId: null,
  activeTab: 'info', // 'info' | 'extras' | 'characters'
  draftRating: 0,
  expandedExtraId: null,
  draggedExtraId: null,
  activeCharId: null,
  lightbox: null     // { photos: [], idx: 0, title: '' }
};

export function openDetailsModal(itemId, initialTab = 'info') {
  syncMultiWorkVaultToShelf();
  const item = getWorkById(itemId);
  if (!item) return;

  if (!Array.isArray(item.extras)) item.extras = [];
  if (!Array.isArray(item.characters)) item.characters = [];

  modalState.itemId = item.id;
  modalState.activeTab = initialTab || 'info';
  modalState.draftRating = Math.max(0, Math.min(10, Math.round(Number(item.rating || 0) * 10) / 10));
  modalState.expandedExtraId = null;
  modalState.activeCharId = item.characters[0]?.id || null;

  renderWorkModal();
}

export function closeDetailsModal() {
  modalState.itemId = null;
  const host = document.getElementById('modal-details');
  if (host) {
    host.classList.add('hidden');
    host.innerHTML = '';
  }
}

function renderWorkModal() {
  const host = document.getElementById('modal-details');
  const item = getWorkById(modalState.itemId);
  if (!host || !item) {
    closeDetailsModal();
    return;
  }

  const fmt = FORMATS.find((f) => f.id === item.format) || FORMATS[0];
  const isBase64 = Boolean(item.coverData && item.coverData.startsWith('data:image'));
  const sizeKb = isBase64 ? Math.round((item.coverData.length * 0.75) / 1024) : 0;
  const isInfo = modalState.activeTab === 'info';

  host.innerHTML = `
    <div class="mv-ui-modal-card">
      <!-- Cabecera fija -->
      <div class="px-4 sm:px-6 py-3 bg-[#14181c] border-b border-white/[0.06] flex items-center justify-between gap-2 flex-shrink-0">
        <div class="flex items-center gap-2 min-w-0 flex-wrap">
          <span class="text-[11px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded bg-lb-elevated text-lb-green">${esc(fmt.singular)}</span>
          <span class="text-[11px] font-medium px-2 py-0.5 rounded bg-lb-blue/15 text-lb-blue flex items-center gap-1">
            ${isBase64
              ? `<i class="fa-solid fa-bolt text-[10px]"></i> Offline (${sizeKb} KB)`
              : `<i class="fa-solid fa-link text-[10px]"></i> Enlace Web`}
          </span>
          <span id="mv-modal-header-title" class="text-xs sm:text-sm font-extrabold text-white truncate max-w-[180px] sm:max-w-[360px] ml-1">
            ${esc(item.title)}
          </span>
        </div>
        <button type="button" onclick="ShelfWorkModal.close()" class="w-8 h-8 rounded-lg bg-lb-elevated hover:bg-lb-border text-lb-text hover:text-white flex items-center justify-center flex-shrink-0">
          <i class="fa-solid fa-xmark"></i>
        </button>
      </div>

      <!-- Barra de 3 Pestañas -->
      <div class="flex items-center gap-1 sm:gap-2 px-4 sm:px-6 bg-[#14181c] border-b border-white/[0.07] overflow-x-auto mv-no-scrollbar flex-shrink-0">
        <button type="button" onclick="ShelfWorkModal.selectTab('info')"
                class="mv-modal-tab-btn ${modalState.activeTab === 'info' ? 'is-active border-b-[#00e054]' : ''}">
          <i class="fa-solid fa-sliders text-[#00e054]"></i><span>Ficha y Reseña</span>
        </button>
        <button type="button" onclick="ShelfWorkModal.selectTab('extras')"
                class="mv-modal-tab-btn ${modalState.activeTab === 'extras' ? 'is-active border-b-[#40bcf4]' : ''}">
          <i class="fa-solid fa-layer-group text-[#40bcf4]"></i>
          <span>DLCs / Temporadas</span>
          <span class="text-[10px] font-extrabold px-1.5 py-0.5 rounded-full bg-white/10 text-white mv-tabular">${item.extras.length}</span>
        </button>
        <button type="button" onclick="ShelfWorkModal.selectTab('characters')"
                class="mv-modal-tab-btn ${modalState.activeTab === 'characters' ? 'is-active border-b-[#feca57]' : ''}">
          <i class="fa-solid fa-users text-[#feca57]"></i>
          <span>Personajes y Galerías</span>
          <span class="text-[10px] font-extrabold px-1.5 py-0.5 rounded-full bg-white/10 text-white mv-tabular">${item.characters.length}</span>
        </button>
      </div>

      <!-- Contenido Scrollable -->
      <div class="flex-1 min-h-0 overflow-y-auto overflow-x-hidden p-4 sm:p-6">
        ${modalState.activeTab === 'info'       ? renderInfoTabHTML(item)       : ''}
        ${modalState.activeTab === 'extras'     ? renderExtrasTabHTML(item)     : ''}
        ${modalState.activeTab === 'characters' ? renderCharactersTabHTML(item) : ''}
      </div>

      <!-- Pie Fijo -->
      <div class="px-4 sm:px-6 py-3 bg-[#14181c] border-t border-white/[0.08] flex items-center justify-between gap-3 flex-shrink-0">
        ${isInfo ? `
          <button type="button" onclick="ShelfWorkModal.requestDeleteWork()"
                  class="px-3 py-2 rounded-xl bg-red-500/15 hover:bg-red-500/30 text-red-300 text-xs font-semibold flex items-center gap-1.5">
            <i class="fa-solid fa-trash-can"></i><span>Eliminar</span>
          </button>
          <div class="flex items-center gap-2">
            <button type="button" onclick="ShelfWorkModal.close()" class="px-3.5 py-2 rounded-xl bg-lb-elevated hover:bg-lb-border text-white text-xs font-semibold">Cancelar</button>
            <button type="button" onclick="ShelfWorkModal.saveInfo()" class="px-4 py-2 rounded-xl bg-lb-green hover:bg-[#00c84b] text-black font-extrabold text-xs shadow">Guardar</button>
          </div>
        ` : `
          <span class="text-[11px] text-[#8c9baa] inline-flex items-center gap-1.5">
            <i class="fa-solid fa-bolt text-[#00e054]"></i><span>Cambios guardados automáticamente offline</span>
          </span>
          <button type="button" onclick="ShelfWorkModal.close()" class="px-4 py-2 rounded-xl bg-lb-elevated hover:bg-lb-border text-white text-xs font-bold">Cerrar</button>
        `}
      </div>
    </div>
  `;

  host.classList.remove('hidden');
  host.onclick = (e) => { if (e.target === host) closeDetailsModal(); };
}

/* --------------------------------------------------------------------------
 * PESTAÑA 1: FICHA Y RESEÑA (NOTA 0-10 SEMÁFORO + FRANQUICIAS UNIFICADAS)
 * -------------------------------------------------------------------------- */
function renderInfoTabHTML(item) {
  const val = modalState.draftRating;
  const col = getTrafficColor(val);
  const eligibleFranchises = (appState.settings?.franchiseHubV3?.list || []).filter(
    (fr) => !fr.formatScope || fr.formatScope === 'mixed' || fr.formatScope === item.format
  );

  return `
    <div class="grid grid-cols-1 sm:grid-cols-12 gap-4 sm:gap-5 items-start">
      <div class="sm:col-span-4 flex flex-col items-center sm:items-stretch gap-2">
        <div class="w-36 sm:w-full poster-card mx-auto pointer-events-none">
          <img src="${item.coverData || ''}" alt="${esc(item.title)}" />
        </div>
        <button type="button" onclick="ShelfWorkModal.changeCover()"
                class="w-36 sm:w-full py-2 px-3 rounded-xl bg-lb-elevated hover:bg-lb-border text-xs font-semibold text-white flex items-center justify-center gap-1.5 transition-colors">
          <i class="fa-solid fa-images text-lb-orange"></i><span>Cambiar Portada</span>
        </button>
        <button type="button" onclick="ShelfWorkModal.downloadCover()"
                class="w-36 sm:w-full py-1.5 px-3 rounded-xl bg-[#14181c] hover:bg-lb-elevated border border-lb-border text-[11px] font-semibold text-lb-text hover:text-white flex items-center justify-center gap-1.5 transition-colors">
          <i class="fa-solid fa-download text-lb-blue"></i><span>Descargar Carátula</span>
        </button>
      </div>

      <div class="sm:col-span-8 space-y-3 min-w-0">
        <div>
          <label class="block text-[11px] font-bold uppercase tracking-wider text-lb-text mb-1">Título de la Obra</label>
          <input id="detail-title-input" type="text" value="${esc(item.title)}"
                 oninput="document.getElementById('mv-modal-header-title').textContent = this.value.trim()"
                 class="w-full px-3 py-2 rounded-xl bg-[#12161a] border border-white/10 text-white font-bold text-sm sm:text-base focus:outline-none focus:border-lb-green" />
        </div>

        <!-- Calificación 0.0 a 10.0 con Semáforo -->
        <div class="bg-[#14181c] p-3 rounded-xl border border-white/10 space-y-2">
          <div class="flex items-center justify-between">
            <label class="text-[11px] font-bold uppercase tracking-wider text-lb-text">Calificación (0.0 – 10.0)</label>
            <div class="flex items-center gap-2.5">
              <span id="detail-rating-number" class="text-xs font-extrabold mv-tabular" style="color:${col}">
                ${val > 0 ? `${val.toFixed(1)} / 10` : 'Sin nota'}
              </span>
              <button type="button" onclick="ShelfWorkModal.setRating(0, false)" class="text-[10px] text-lb-text hover:text-white">Limpiar</button>
            </div>
          </div>

          <div class="flex items-center gap-2 w-full">
            <input id="detail-rating-range" type="range" min="0" max="10" step="0.1" value="${val}"
                   style="accent-color:${col}"
                   oninput="ShelfWorkModal.setRating(this.value, true)"
                   class="flex-1 cursor-pointer h-1.5 rounded-lg bg-[#2c3440]" />
            <input id="detail-rating-num" type="number" min="0" max="10" step="0.1"
                   value="${val > 0 ? val.toFixed(1) : ''}" placeholder="0.0"
                   onchange="ShelfWorkModal.setRating(this.value, false)"
                   class="w-16 px-2 py-1 rounded-lg bg-[#1b2128] border border-white/10 text-white text-xs font-extrabold text-center focus:outline-none focus:border-lb-green mv-tabular" />
          </div>

          <div id="detail-rating-quick-btns" class="flex flex-wrap items-center gap-1">
            ${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => `
              <button type="button" onclick="ShelfWorkModal.setRating(${n}, false)"
                      class="w-6 h-6 rounded-md text-[10px] font-bold transition-colors ${
                        Math.floor(val) === n && val > 0
                          ? 'bg-[#00e054] text-black'
                          : 'bg-[#1b2128] text-[#9ab] hover:text-white border border-white/5'
                      }">${n}</button>
            `).join('')}
            <button type="button" onclick="ShelfWorkModal.stepRating(-0.5)" class="px-1.5 h-6 rounded-md text-[10px] font-bold bg-[#262e38] text-white hover:bg-[#333d4b]">-0.5</button>
            <button type="button" onclick="ShelfWorkModal.stepRating(0.5)" class="px-1.5 h-6 rounded-md text-[10px] font-bold bg-[#262e38] text-white hover:bg-[#333d4b]">+0.5</button>
            ${val > 0 && val <= 5 ? `
              <button type="button" onclick="ShelfWorkModal.setRating(${(val * 2).toFixed(1)}, false)"
                      title="Convertir nota antigua de escala 5 a escala 10"
                      class="ml-auto px-2 h-6 rounded-md text-[10px] font-bold bg-[#ff8000]/15 text-[#ff8000] border border-[#ff8000]/30 hover:bg-[#ff8000] hover:text-black">×2</button>
            ` : ''}
          </div>
        </div>

        <!-- Estado + Plataforma + Versión -->
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div class="bg-[#14181c] p-2.5 rounded-xl border border-white/10">
            <label class="block text-[10px] font-bold uppercase tracking-wider text-lb-text mb-1">Estado</label>
            <select id="detail-status-select" class="w-full bg-lb-surface text-white text-xs font-semibold px-2.5 py-1.5 rounded-lg border border-white/10 focus:outline-none focus:border-lb-green">
              <option value="backlog" ${item.status === 'backlog' ? 'selected' : ''}>⏳ En espera</option>
              <option value="playing" ${item.status === 'playing' ? 'selected' : ''}>🔥 En curso</option>
              <option value="completed" ${item.status === 'completed' ? 'selected' : ''}>✅ Completado</option>
              <option value="dropped" ${item.status === 'dropped' ? 'selected' : ''}>🛑 Abandonado</option>
            </select>
          </div>

          <div class="bg-[#14181c] p-2.5 rounded-xl border border-white/10">
            <label class="block text-[10px] font-bold uppercase tracking-wider text-lb-text mb-1">Plataforma</label>
            <input id="detail-platform-input" type="text" list="detail-platform-list" value="${esc(item.platform || '')}" placeholder="Steam, Switch, PS2..."
                   class="w-full bg-lb-surface text-white text-xs font-semibold px-2.5 py-1.5 rounded-lg border border-white/10 focus:outline-none focus:border-lb-green" />
            <datalist id="detail-platform-list">
              <option value="Steam"></option><option value="PC"></option><option value="PS5"></option>
              <option value="Switch"></option><option value="3DS"></option><option value="Wii U"></option>
              <option value="GBA"></option><option value="PSP"></option><option value="PS2"></option>
              <option value="Nestopia / Emulador"></option><option value="Físico"></option>
              <option value="Digital"></option><option value="4K UHD"></option><option value="Streaming"></option>
            </datalist>
          </div>

          <div class="bg-[#14181c] p-2.5 rounded-xl border border-white/10">
            <label class="block text-[10px] font-bold uppercase tracking-wider text-lb-text mb-1">Versión / Edición</label>
            <input id="detail-version-input" type="text" list="detail-version-list" value="${esc(item.version || '')}" placeholder="Original, Remake..."
                   class="w-full bg-lb-surface text-white text-xs font-semibold px-2.5 py-1.5 rounded-lg border border-white/10 focus:outline-none focus:border-lb-green" />
            <datalist id="detail-version-list">
              <option value="Original"></option><option value="Remake"></option><option value="Remaster"></option>
              <option value="Definitiva"></option><option value="Director's Cut"></option><option value="FES / Portable / Reload"></option>
            </datalist>
          </div>
        </div>

        <!-- Fecha Diario + Año GOTY + Año Consumo -->
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div class="bg-[#14181c] p-2.5 rounded-xl border border-white/10">
            <label class="block text-[10px] font-bold uppercase tracking-wider text-lb-text mb-1">Fecha Diario</label>
            <input id="detail-date-input" type="date" value="${esc(item.date || '')}"
                   class="w-full bg-lb-surface text-white text-xs px-2.5 py-1.5 rounded-lg border border-white/10 focus:outline-none focus:border-lb-green" />
          </div>

          <div class="bg-[#14181c] p-2.5 rounded-xl border border-white/10">
            <label class="block text-[10px] font-bold uppercase tracking-wider text-amber-400 mb-1">
              <i class="fa-solid fa-trophy text-[9px] mr-1"></i>Año Estreno (GOTY)
            </label>
            <input id="detail-goty-year" type="number" min="1900" max="2100" value="${esc(item.gotyYear || '')}" placeholder="Ej: 2026"
                   class="w-full bg-lb-surface text-white font-bold text-xs px-2.5 py-1.5 rounded-lg border border-white/10 focus:outline-none focus:border-amber-400 mv-tabular" />
          </div>

          <div class="bg-[#14181c] p-2.5 rounded-xl border border-white/10">
            <label class="block text-[10px] font-bold uppercase tracking-wider text-[#40bcf4] mb-1">
              <i class="fa-solid fa-calendar-check text-[9px] mr-1"></i>Año Consumo (Mi Año)
            </label>
            <input id="detail-consumed-year" type="number" min="1900" max="2100" value="${esc(item.consumptionYear || '')}" placeholder="Ej: 2026"
                   class="w-full bg-lb-surface text-white font-bold text-xs px-2.5 py-1.5 rounded-lg border border-white/10 focus:outline-none focus:border-[#40bcf4] mv-tabular" />
          </div>
        </div>

        <!-- Notas -->
        <div>
          <label class="block text-[11px] font-bold uppercase tracking-wider text-lb-text mb-1">Notas Personales / Reseña</label>
          <textarea id="detail-notes-input" rows="3" placeholder="Impresiones, rutas completadas, doblaje jugado o comentarios..."
                    class="w-full p-2.5 rounded-xl bg-[#14181c] border border-white/10 text-white text-xs focus:outline-none focus:border-lb-green resize-none">${esc(item.notes || '')}</textarea>
        </div>

        <!-- Franquicias / Sagas Unificadas -->
        <div class="bg-[#14181c] p-2.5 rounded-xl border border-white/10">
          <label class="block text-[11px] font-bold uppercase tracking-wider text-lb-text mb-1.5">En Franquicias / Sagas</label>
          ${eligibleFranchises.length === 0
            ? `<span class="text-xs text-lb-text">No hay franquicias creadas aún para este formato.</span>`
            : `<div class="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                 ${eligibleFranchises.map((fr) => {
                   const checked = (fr.entries || []).some((e) => e.itemId === item.id);
                   return `
                     <label class="cursor-pointer inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-lb-surface border border-white/10 text-xs text-white select-none">
                       <input type="checkbox" value="${fr.id}" ${checked ? 'checked' : ''} class="detail-fr-checkbox accent-[#00e054]" />
                       <span>${esc(fr.name)}</span>
                     </label>
                   `;
                 }).join('')}
               </div>`
          }
        </div>
      </div>
    </div>
  `;
}

/* --------------------------------------------------------------------------
 * PESTAÑA 2: DLCs / TEMPORADAS / CONTENIDO ADICIONAL RANKEABLE
 * -------------------------------------------------------------------------- */
function renderExtrasTabHTML(item) {
  const extras = item.extras || [];
  const doneExtras = extras.filter((e) => e.status === 'completed').length;
  const pct = extras.length ? Math.round((doneExtras / extras.length) * 100) : 0;
  const ratedExtras = extras.filter((e) => Number(e.rating || 0) > 0);
  const avgExtras = ratedExtras.length
    ? Math.round((ratedExtras.reduce((a, b) => a + Number(b.rating), 0) / ratedExtras.length) * 10) / 10
    : 0;

  return `
    <div class="space-y-3.5">
      <div class="flex items-center gap-2">
        <input id="mv-new-extra-name" type="text"
               placeholder="Nombre libre (ej: Iceborne, FES: The Answer, Temporada 2, OVA...)"
               onkeydown="if(event.key==='Enter'){ event.preventDefault(); ShelfWorkModal.addExtra(); }"
               class="flex-1 h-9 px-3 rounded-xl bg-[#14181c] border border-white/10 text-white text-xs placeholder:text-[#6e7d8c] focus:outline-none focus:border-[#00e054]" />
        <button type="button" onclick="ShelfWorkModal.addExtra()"
                class="h-9 px-3.5 rounded-xl bg-[#00e054] hover:bg-[#00c84b] text-black font-extrabold text-xs flex items-center gap-1.5 flex-shrink-0">
          <i class="fa-solid fa-plus"></i><span>Agregar</span>
        </button>
      </div>

      ${extras.length === 0 ? `
        <div class="text-center py-8 px-3 rounded-xl bg-[#14181c]/70 border border-dashed border-white/10 text-xs text-[#8c9baa]">
          Agrega DLCs, expansiones, temporadas o rutas con el nombre que prefieras para puntuarlos y rankearlos aquí dentro.
        </div>
      ` : `
        <div class="bg-[#14181c] rounded-xl p-3 border border-white/[0.07] space-y-2">
          <div class="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span class="text-[#9ab] font-semibold">Progreso: <strong class="text-white">${doneExtras}/${extras.length}</strong> (${pct}%)</span>
            <div class="flex flex-wrap items-center gap-1.5">
              <button type="button" onclick="ShelfWorkModal.sortExtrasByRating()"
                      class="px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-[#dce4ec] text-[10.5px] font-bold">
                <i class="fa-solid fa-arrow-down-wide-short mr-1 text-[#40bcf4]"></i>Ordenar por nota
              </button>
              ${avgExtras > 0 ? `
                <button type="button" onclick="ShelfWorkModal.applyExtrasAvg(${avgExtras})"
                        class="px-2.5 py-1 rounded-lg bg-[#00e054]/15 hover:bg-[#00e054]/25 text-[#00e054] border border-[#00e054]/30 text-[10.5px] font-bold">
                  Aplicar promedio (${avgExtras.toFixed(1)})
                </button>
              ` : ''}
            </div>
          </div>
          <div class="progress-track">
            <div class="progress-fill" style="width:${pct}%;"></div>
          </div>
        </div>

        <div class="space-y-2">
          ${extras.map((ex, idx) => {
            const isOpen = modalState.expandedExtraId === ex.id;
            const stCfg = STATUS_MAP[ex.status] || STATUS_MAP.backlog;
            const val = Number(ex.rating || 0);
            const col = getTrafficColor(val);

            return `
              <div draggable="true"
                   ondragstart="ShelfWorkModal.onExtraDragStart(event, '${ex.id}')"
                   ondragover="event.preventDefault()"
                   ondrop="ShelfWorkModal.onExtraDrop
