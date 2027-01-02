import {
  FORMATS,
  STATUS_MAP,
  STATUS_CYCLE,
  MONTHS_ES,
  SEASONS_ES,
  LANGUAGE_PRESETS,
  EXTRA_TIER_ROWS
} from '../core/config.js';
import {
  appState,
  getWorkById,
  getSeasonByMonth,
  getWorkTotalMinutes,
  formatDurationHM,
  formatClockHMS,
  syncFranchiseMirrors
} from '../core/state.js';
import { saveStateToDB } from '../core/db.js';
import {
  getActiveTimerForWork,
  getActiveTimerElapsedMs,
  PlayTimer
} from '../core/play-timer.js';
import {
  esc,
  uid,
  cleanYear,
  cleanMonth,
  getTrafficColor,
  compressImageFile,
  convertUrlToOfflineBase64,
  showToast,
  openConfirmModal
} from '../core/utils.js';
import { openSearchModal } from './cover-search.js';

const modalState = {
  itemId: null,
  activeTab: 'info',        // 'info' | 'extras' | 'sessions' | 'characters'
  draftRating: 0,
  extrasViewMode: 'list',   // 'list' | 'tier'
  selectedTierExtraId: null,
  expandedExtraId: null,
  draggedExtraId: null,
  manualSessionBoxOpen: false,
  activeCharId: null,
  lightbox: null
};

export function openDetailsModal(itemId, initialTab = 'info') {
  const item = getWorkById(itemId);
  if (!item) return;

  if (!Array.isArray(item.extras)) item.extras = [];
  if (!Array.isArray(item.sessions)) item.sessions = [];
  if (!Array.isArray(item.characters)) item.characters = [];

  modalState.itemId = item.id;
  modalState.activeTab = initialTab || 'info';
  modalState.draftRating = Math.max(0, Math.min(10, Math.round(Number(item.rating || 0) * 10) / 10));
  modalState.expandedExtraId = null;
  modalState.selectedTierExtraId = null;
  modalState.manualSessionBoxOpen = false;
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
  const totalMins = getWorkTotalMinutes(item);
  const activeTimer = getActiveTimerForWork(item.id);

  host.innerHTML = `
    <div class="mv-ui-modal-card">
      <!-- Cabecera -->
      <div class="px-4 sm:px-6 py-3 bg-[#14181c] border-b border-white/[0.06] flex items-center justify-between gap-2 flex-shrink-0">
        <div class="flex items-center gap-2 min-w-0 flex-wrap">
          <span class="text-[11px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded bg-lb-elevated text-lb-green">${esc(fmt.singular)}</span>
          <span class="text-[11px] font-medium px-2 py-0.5 rounded bg-lb-blue/15 text-lb-blue flex items-center gap-1">
            ${isBase64
              ? `<i class="fa-solid fa-bolt text-[10px]"></i> Offline (${sizeKb} KB)`
              : `<i class="fa-solid fa-link text-[10px]"></i> Enlace Web`}
          </span>
          <span id="mv-modal-header-title" class="text-xs sm:text-sm font-extrabold text-white truncate max-w-[170px] sm:max-w-[340px] ml-1">
            ${esc(item.title)}
          </span>
        </div>
        <button type="button" onclick="ShelfWorkModal.close()" class="w-8 h-8 rounded-lg bg-lb-elevated hover:bg-lb-border text-lb-text hover:text-white flex items-center justify-center flex-shrink-0">
          <i class="fa-solid fa-xmark"></i>
        </button>
      </div>

      <!-- 4 Pestañas -->
      <div class="flex items-center gap-1 sm:gap-1.5 px-4 sm:px-6 bg-[#14181c] border-b border-white/[0.07] overflow-x-auto mv-no-scrollbar flex-shrink-0">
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
        <button type="button" onclick="ShelfWorkModal.selectTab('sessions')"
                class="mv-modal-tab-btn ${modalState.activeTab === 'sessions' ? 'is-active border-b-[#fb923c]' : ''}">
          <i class="fa-solid fa-stopwatch ${activeTimer ? 'text-[#00e054] animate-pulse' : 'text-[#fb923c]'}"></i>
          <span>Horas y Sesiones</span>
          <span class="text-[10px] font-extrabold px-1.5 py-0.5 rounded-full bg-white/10 text-white mv-tabular">${formatDurationHM(totalMins, true)}</span>
        </button>
        <button type="button" onclick="ShelfWorkModal.selectTab('characters')"
                class="mv-modal-tab-btn ${modalState.activeTab === 'characters' ? 'is-active border-b-[#feca57]' : ''}">
          <i class="fa-solid fa-users text-[#feca57]"></i>
          <span>Personajes</span>
          <span class="text-[10px] font-extrabold px-1.5 py-0.5 rounded-full bg-white/10 text-white mv-tabular">${item.characters.length}</span>
        </button>
      </div>

      <!-- Contenido -->
      <div class="flex-1 min-h-0 overflow-y-auto overflow-x-hidden p-4 sm:p-6">
        ${modalState.activeTab === 'info'       ? renderInfoTabHTML(item)       : ''}
        ${modalState.activeTab === 'extras'     ? renderExtrasTabHTML(item)     : ''}
        ${modalState.activeTab === 'sessions'   ? renderSessionsTabHTML(item)   : ''}
        ${modalState.activeTab === 'characters' ? renderCharactersTabHTML(item) : ''}
      </div>

      <!-- Pie -->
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
 * PESTAÑA 1: FICHA Y RESEÑA (CON MES Y TEMPORADA DE SALIDA GOTY)
 * -------------------------------------------------------------------------- */
function renderInfoTabHTML(item) {
  const val = modalState.draftRating;
  const col = getTrafficColor(val);
  const releaseSeason = getSeasonByMonth(item.gotyMonth);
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

          <div class="flex flex-wrap items-center gap-1">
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
          </div>
        </div>

        <!-- Estado + Plataforma + Versión + Idioma -->
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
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
            <input id="detail-platform-input" type="text" list="detail-platform-list" value="${esc(item.platform || '')}" placeholder="Steam, Switch, PS2, Emulador..."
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
            <input id="detail-version-input" type="text" list="detail-version-list" value="${esc(item.version || '')}" placeholder="Original, Remake, FES, Reload..."
                   class="w-full bg-lb-surface text-white text-xs font-semibold px-2.5 py-1.5 rounded-lg border border-white/10 focus:outline-none focus:border-lb-green" />
            <datalist id="detail-version-list">
              <option value="Original"></option><option value="Remake"></option><option value="Remaster"></option>
              <option value="Definitiva"></option><option value="Director's Cut"></option><option value="FES"></option>
              <option value="Portable"></option><option value="Reload"></option>
            </datalist>
          </div>

          <div class="bg-[#14181c] p-2.5 rounded-xl border border-white/10">
            <label class="block text-[10px] font-bold uppercase tracking-wider text-lb-blue mb-1">
              <i class="fa-solid fa-language mr-1"></i>Idioma / Voces
            </label>
            <input id="detail-language-input" type="text" list="detail-language-list" value="${esc(item.language || '')}" placeholder="Voces JP / Texto ES, Japonés..."
                   class="w-full bg-lb-surface text-white text-xs font-semibold px-2.5 py-1.5 rounded-lg border border-white/10 focus:outline-none focus:border-lb-blue" />
            <datalist id="detail-language-list">
              ${LANGUAGE_PRESETS.map((lp) => `<option value="${esc(lp)}"></option>`).join('')}
            </datalist>
          </div>
        </div>

        <!-- Bloque de Lanzamiento (GOTY + Temporada Automática) -->
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div class="bg-[#14181c] p-2.5 rounded-xl border border-amber-400/20 space-y-1.5">
            <div class="flex items-center justify-between">
              <label class="text-[10px] font-bold uppercase tracking-wider text-amber-400">
                <i class="fa-solid fa-trophy text-[9px] mr-1"></i>Salida (El GOTY + Temporada)
              </label>
              <span id="detail-goty-season-badge" class="text-[10px] font-extrabold" style="color:${releaseSeason ? releaseSeason.color : '#6e7d8c'}">
                ${releaseSeason ? `${releaseSeason.emoji} ${releaseSeason.name}` : 'Sin temporada'}
              </span>
            </div>
            <div class="grid grid-cols-2 gap-1.5">
              <input id="detail-goty-year" type="number" min="1900" max="2100" value="${esc(item.gotyYear || '')}" placeholder="Año (2026)"
                     class="w-full bg-lb-surface text-white font-bold text-xs px-2.5 py-1.5 rounded-lg border border-white/10 focus:outline-none focus:border-amber-400 mv-tabular" />
              <select id="detail-goty-month"
                      onchange="ShelfWorkModal.previewReleaseSeason(this.value)"
                      class="w-full bg-lb-surface text-white font-semibold text-xs px-2 py-1.5 rounded-lg border border-white/10 focus:outline-none focus:border-amber-400">
                <option value="">Mes (Opc.)</option>
                ${MONTHS_ES.map((m) => {
                  const sea = SEASONS_ES.find((s) => s.id === m.seasonId);
                  return `<option value="${m.id}" ${item.gotyMonth === m.id ? 'selected' : ''}>${m.short} (${sea ? sea.emoji : ''})</option>`;
                }).join('')}
              </select>
            </div>
          </div>

          <!-- Bloque de Consumo (Mi Año) -->
          <div class="bg-[#14181c] p-2.5 rounded-xl border border-[#40bcf4]/20 space-y-1.5">
            <div class="flex items-center justify-between">
              <label class="text-[10px] font-bold uppercase tracking-wider text-[#40bcf4]">
                <i class="fa-solid fa-calendar-check text-[9px] mr-1"></i>Consumo (Mi Año)
              </label>
              <input id="detail-date-input" type="date" value="${esc(item.date || '')}" title="Fecha de diario"
                     class="bg-transparent text-[#9ab] text-[10px] focus:outline-none" />
            </div>
            <div class="grid grid-cols-2 gap-1.5">
              <input id="detail-consumed-year" type="number" min="1900" max="2100" value="${esc(item.consumptionYear || '')}" placeholder="Año (2026)"
                     class="w-full bg-lb-surface text-white font-bold text-xs px-2.5 py-1.5 rounded-lg border border-white/10 focus:outline-none focus:border-[#40bcf4] mv-tabular" />
              <select id="detail-consumed-month"
                      class="w-full bg-lb-surface text-white font-semibold text-xs px-2 py-1.5 rounded-lg border border-white/10 focus:outline-none focus:border-[#40bcf4]">
                <option value="">Mes (Auto)</option>
                ${MONTHS_ES.map((m) => `<option value="${m.id}" ${item.consumptionMonth === m.id ? 'selected' : ''}>${m.short} - ${m.name}</option>`).join('')}
              </select>
            </div>
          </div>
        </div>

        <!-- Notas -->
        <div>
          <label class="block text-[11px] font-bold uppercase tracking-wider text-lb-text mb-1">Notas Personales / Reseña</label>
          <textarea id="detail-notes-input" rows="3" placeholder="Impresiones, rutas completadas, doblaje jugado o comentarios..."
                    class="w-full p-2.5 rounded-xl bg-[#14181c] border border-white/10 text-white text-xs focus:outline-none focus:border-lb-green resize-none">${esc(item.notes || '')}</textarea>
        </div>

        <!-- Franquicias / Sagas -->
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
 * PESTAÑA 2: DLCs / TEMPORADAS (LISTA + MINI TIER LIST S–D CON PORTADA BASE)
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
      <!-- Alta rápida sin pedir imagen (toma la portada base automáticamente) -->
      <div class="flex flex-wrap sm:flex-nowrap items-center gap-2">
        <input id="mv-new-extra-name" type="text"
               placeholder="Nombre (ej: Temporada 1, Iceborne, The Answer, OVA...)"
               onkeydown="if(event.key==='Enter'){ event.preventDefault(); ShelfWorkModal.addExtra(); }"
               class="flex-1 min-w-[170px] h-9 px-3 rounded-xl bg-[#14181c] border border-white/10 text-white text-xs placeholder:text-[#6e7d8c] focus:outline-none focus:border-[#00e054]" />
        <input id="mv-new-extra-rating" type="number" min="0" max="10" step="0.1"
               placeholder="Nota (opc.)"
               onkeydown="if(event.key==='Enter'){ event.preventDefault(); ShelfWorkModal.addExtra(); }"
               class="w-24 h-9 px-2.5 rounded-xl bg-[#14181c] border border-white/10 text-white text-xs font-bold text-center mv-tabular focus:outline-none focus:border-[#00e054]" />
        <button type="button" onclick="ShelfWorkModal.addExtra()"
                class="h-9 px-3.5 rounded-xl bg-[#00e054] hover:bg-[#00c84b] text-black font-extrabold text-xs flex items-center gap-1.5 flex-shrink-0">
          <i class="fa-solid fa-plus"></i><span>Agregar</span>
        </button>
      </div>

      ${extras.length === 0 ? `
        <div class="text-center py-8 px-3 rounded-xl bg-[#14181c]/70 border border-dashed border-white/10 text-xs text-[#8c9baa]">
          Agrega temporadas, DLCs, arcos o expansiones. Usarán automáticamente la carátula de <strong>${esc(item.title)}</strong> (puedes cambiarla opcionalmente si quieres) y podrás puntuarlas o acomodarlas en su propia <strong>Mini Tier List</strong>.
        </div>
      ` : `
        <!-- Conmutador Lista vs Mini Tier List + Progreso -->
        <div class="bg-[#14181c] rounded-xl p-3 border border-white/[0.07] space-y-2.5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="inline-flex bg-[#0d1116] p-1 rounded-xl border border-white/10">
              <button type="button" onclick="ShelfWorkModal.setExtrasView('list')"
                      class="px-3 py-1 rounded-lg text-xs font-extrabold transition-colors flex items-center gap-1.5 ${
                        modalState.extrasViewMode === 'list' ? 'bg-[#262f3a] text-white shadow' : 'text-[#8c9baa] hover:text-white'
                      }">
                <i class="fa-solid fa-list-check text-[#40bcf4]"></i><span>Lista y Notas</span>
              </button>
              <button type="button" onclick="ShelfWorkModal.setExtrasView('tier')"
                      class="px-3 py-1 rounded-lg text-xs font-extrabold transition-colors flex items-center gap-1.5 ${
                        modalState.extrasViewMode === 'tier' ? 'bg-[#262f3a] text-amber-300 shadow' : 'text-[#8c9baa] hover:text-white'
                      }">
                <i class="fa-solid fa-ranking-star text-amber-400"></i><span>Mini Tier List (S–D)</span>
              </button>
            </div>

            <div class="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span class="text-[#9ab] font-semibold mr-1">Compl: <strong class="text-white mv-tabular">${doneExtras}/${extras.length}</strong></span>
              ${modalState.extrasViewMode === 'tier' ? `
                <button type="button" onclick="ShelfWorkModal.autoTierExtrasByRating()"
                        class="px-2.5 py-1 rounded-lg bg-amber-400/15 hover:bg-amber-400 text-amber-300 hover:text-black border border-amber-400/35 text-[10.5px] font-extrabold transition-colors">
                  <i class="fa-solid fa-wand-magic-sparkles mr-1"></i>Auto-acomodar por nota
                </button>
              ` : `
                <button type="button" onclick="ShelfWorkModal.sortExtrasByRating()"
                        class="px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-[#dce4ec] text-[10.5px] font-bold">
                  <i class="fa-solid fa-arrow-down-wide-short mr-1 text-[#40bcf4]"></i>Ordenar por nota
                </button>
              `}
              ${avgExtras > 0 ? `
                <button type="button" onclick="ShelfWorkModal.applyExtrasAvg(${avgExtras})"
                        class="px-2.5 py-1 rounded-lg bg-[#00e054]/15 hover:bg-[#00e054]/25 text-[#00e054] border border-[#00e054]/30 text-[10.5px] font-bold">
                  Usar promedio (${avgExtras.toFixed(1)})
                </button>
              ` : ''}
            </div>
          </div>

          <div class="progress-track">
            <div class="progress-fill" style="width:${pct}%;"></div>
          </div>
        </div>

        ${modalState.extrasViewMode === 'tier'
          ? renderExtrasMiniTierBoardHTML(item, extras)
          : renderExtrasListHTML(item, extras)}
      `}
    </div>
  `;
}

function renderExtrasMiniTierBoardHTML(item, extras) {
  const selectedEx = modalState.selectedTierExtraId
    ? extras.find((e) => e.id === modalState.selectedTierExtraId) || null
    : null;

  const getTierItems = (tierId) =>
    extras
      .filter((e) => (e.tier || '') === tierId)
      .sort((a, b) => (a.tierOrder ?? 0) - (b.tierOrder ?? 0));

  const unranked = getTierItems('');

  const renderExtraPosterCard = (ex) => {
    const coverSrc = ex.coverData || item.coverData || '';
    const isSel = selectedEx && selectedEx.id === ex.id;
    const val = Number(ex.rating || 0);
    const col = getTrafficColor(val);

    return `
      <div draggable="true"
           ondragstart="ShelfWorkModal.onExtraTierDragStart(event, '${ex.id}')"
           ondragover="event.preventDefault(); event.stopPropagation();"
           ondrop="ShelfWorkModal.onExtraTierDropOnCard(event, '${ex.id}')"
           onclick="ShelfWorkModal.selectTierExtra(event, '${ex.id}')"
           title="${esc(ex.name)}${val > 0 ? ` · ★ ${val.toFixed(1)}` : ''}"
           class="relative w-[68px] sm:w-[76px] aspect-[2/3] rounded-lg overflow-hidden border ${
             isSel ? 'border-[#00e054] ring-2 ring-[#00e054]/40 scale-105 z-10' : 'border-white/20 hover:scale-105'
           } bg-[#1b2128] shadow-md cursor-pointer flex-shrink-0 transition-transform select-none">
        ${coverSrc ? `<img src="${coverSrc}" class="w-full h-full object-cover pointer-events-none" />` : ''}
        ${val > 0 ? `
          <span class="absolute top-1 right-1 px-1 py-[1px] rounded bg-black/85 border border-white/15 text-[8.5px] font-black mv-tabular"
                style="color:${col}">★${val.toFixed(1)}</span>
        ` : ''}
        ${ex.coverData ? `
          <span class="absolute top-1 left-1 w-1.5 h-1.5 rounded-full bg-[#40bcf4]" title="Portada propia"></span>
        ` : ''}
        <div class="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black via-black/85 to-transparent pt-4 pb-1 px-1">
          <div class="text-[9.5px] font-extrabold text-white text-center leading-tight line-clamp-2 drop-shadow">
            ${esc(ex.name)}
          </div>
        </div>
      </div>
    `;
  };

  return `
    <div class="space-y-3">
      <!-- Barra de edición rápida en 1 toque (Fila S–D + Calificación directa) -->
      ${selectedEx ? `
        <div class="bg-[#18202a] border border-[#00e054]/55 rounded-xl p-2.5 flex flex-wrap items-center justify-between gap-2 shadow-lg">
          <div class="flex items-center gap-2 min-w-0">
            <img src="${selectedEx.coverData || item.coverData || ''}" class="w-7 h-10 rounded object-cover border border-white/20 flex-shrink-0" />
            <div class="min-w-0">
              <div class="text-xs font-extrabold text-white truncate max-w-[160px] sm:max-w-[220px]">${esc(selectedEx.name)}</div>
              <div class="flex items-center gap-1.5 mt-0.5">
                <span class="text-[10px] text-[#9ab]">Nota:</span>
                <input type="number" min="0" max="10" step="0.1"
                       value="${Number(selectedEx.rating || 0) > 0 ? Number(selectedEx.rating).toFixed(1) : ''}"
                       placeholder="0.0"
                       onchange="ShelfWorkModal.updateExtraField('${selectedEx.id}', 'rating', Math.max(0, Math.min(10, parseFloat(this.value) || 0)))"
                       class="w-14 h-6 px-1.5 rounded bg-[#101419] border border-white/15 text-white text-[11px] font-extrabold text-center mv-tabular focus:outline-none focus:border-[#00e054]" />
              </div>
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-1">
            ${selectedEx.tier ? `
              <button type="button" onclick="ShelfWorkModal.moveExtraWithinTier('${selectedEx.id}', -1)"
                      class="w-7 h-7 rounded-lg bg-white/[0.07] hover:bg-white/[0.15] text-white text-[11px] font-black">◀</button>
              <button type="button" onclick="ShelfWorkModal.moveExtraWithinTier('${selectedEx.id}', 1)"
                      class="w-7 h-7 rounded-lg bg-white/[0.07] hover:bg-white/[0.15] text-white text-[11px] font-black mr-0.5">▶</button>
            ` : ''}
            ${EXTRA_TIER_ROWS.map((r) => `
              <button type="button" onclick="ShelfWorkModal.assignExtraTier('${selectedEx.id}', '${r.id}')"
                      style="background:${r.color}"
                      class="w-7 h-7 rounded-lg text-black font-black text-xs shadow hover:opacity-90">
                ${r.label}
              </button>
            `).join('')}
            <button type="button" onclick="ShelfWorkModal.assignExtraTier('${selectedEx.id}', '')"
                    class="h-7 px-2 rounded-lg bg-[#2a333e] hover:bg-[#35404d] text-white text-[11px] font-semibold">
              Bandeja
            </button>
            <button type="button" onclick="ShelfWorkModal.clearTierSelection()"
                    class="w-7 h-7 rounded-lg text-[#9ab] hover:text-white text-xs">✕</button>
          </div>
        </div>
      ` : `
        <div class="text-[11px] text-[#8c9baa] px-1">
          Arrastra cada temporada/DLC a una fila o tócala para asignarle fila (<strong>S – D</strong>) y calificación.
        </div>
      `}

      <!-- Tablero Mini Tier List S-D -->
      <div class="rounded-xl overflow-hidden border border-white/10 bg-[#101418] divide-y divide-white/[0.07]">
        ${EXTRA_TIER_ROWS.map((row) => {
          const rowExtras = getTierItems(row.id);
          return `
            <div class="flex min-h-[96px] bg-[#151a20]">
              <div onclick="ShelfWorkModal.onTapTierRow('${row.id}')"
                   style="background:${row.color}"
                   class="w-12 sm:w-16 flex-shrink-0 flex items-center justify-center text-black font-black text-base sm:text-lg cursor-pointer select-none">
                ${row.label}
              </div>
              <div onclick="ShelfWorkModal.onTapTierRow('${row.id}')"
                   ondragover="event.preventDefault()"
                   ondrop="ShelfWorkModal.onExtraTierDropToRow(event, '${row.id}')"
                   class="flex-1 p-2 flex flex-wrap items-center gap-2 min-h-[96px] cursor-pointer hover:bg-white/[0.015]">
                ${rowExtras.map(renderExtraPosterCard).join('')}
              </div>
            </div>
          `;
        }).join('')}
      </div>

      <!-- Bandeja Sin Clasificar -->
      <div ondragover="event.preventDefault()"
           ondrop="ShelfWorkModal.onExtraTierDropToRow(event, '')"
           onclick="ShelfWorkModal.onTapTierRow('')"
           class="rounded-xl bg-[#14181c] border border-white/[0.07] p-3 space-y-2">
        <div class="flex items-center justify-between text-[11px]">
          <span class="font-bold uppercase tracking-wider text-[#8c9baa]">Sin clasificar (${unranked.length})</span>
          <span class="text-[#6e7d8c]">Portada base aplicada automáticamente</span>
        </div>
        <div class="min-h-[76px] flex flex-wrap items-center gap-2">
          ${unranked.length === 0
            ? `<span class="text-xs text-[#6e7d8c]">Todas las temporadas/DLCs están clasificadas arriba.</span>`
            : unranked.map(renderExtraPosterCard).join('')}
        </div>
      </div>
    </div>
  `;
}

function renderExtrasListHTML(item, extras) {
  return `
    <div class="space-y-2">
      ${extras.map((ex, idx) => {
        const isOpen = modalState.expandedExtraId === ex.id;
        const stCfg = STATUS_MAP[ex.status] || STATUS_MAP.backlog;
        const val = Number(ex.rating || 0);
        const col = getTrafficColor(val);
        const displayCover = ex.coverData || item.coverData || '';
        const tierObj = EXTRA_TIER_ROWS.find((r) => r.id === ex.tier);

        return `
          <div draggable="true"
               ondragstart="ShelfWorkModal.onExtraDragStart(event, '${ex.id}')"
               ondragover="event.preventDefault()"
               ondrop="ShelfWorkModal.onExtraDrop(event, '${ex.id}')"
               class="bg-[#14181c] border ${isOpen ? 'border-[#40bcf4]/50' : 'border-white/[0.07]'} rounded-xl overflow-hidden transition-colors">
            <div class="p-2.5 flex items-center gap-2.5">
              <span class="text-[11px] font-black text-[#6e7d8c] w-5 text-center flex-shrink-0 cursor-grab mv-tabular">#${idx + 1}</span>
              <div onclick="ShelfWorkModal.toggleExpandExtra('${ex.id}')"
                   class="w-9 h-12 rounded-md overflow-hidden border border-white/15 bg-[#1f252c] flex-shrink-0 flex items-center justify-center cursor-pointer relative">
                ${displayCover
                  ? `<img src="${displayCover}" class="w-full h-full object-cover" />`
                  : `<i class="fa-regular fa-image text-[#5b6877] text-xs"></i>`}
              </div>
              <div onclick="ShelfWorkModal.toggleExpandExtra('${ex.id}')" class="flex-1 min-w-0 cursor-pointer">
                <div class="flex items-center gap-1.5">
                  <span class="text-xs font-bold text-white truncate">${esc(ex.name)}</span>
                  ${tierObj ? `
                    <span class="px-1.5 py-[1px] rounded text-[9px] font-black text-black flex-shrink-0" style="background:${tierObj.color}">
                      Tier ${tierObj.label}
                    </span>
                  ` : ''}
                </div>
                <div class="flex flex-wrap items-center gap-1.5 mt-0.5">
                  <button type="button" onclick="event.stopPropagation(); ShelfWorkModal.cycleExtraStatus('${ex.id}')"
                          class="px-1.5 py-0.5 rounded border text-[9.5px] font-bold flex items-center gap-1 ${stCfg.pillCls}">
                    <i class="fa-solid ${stCfg.icon} text-[8px]"></i><span>${esc(stCfg.label)}</span>
                  </button>
                  ${val > 0
                    ? `<span class="text-[10.5px] font-extrabold mv-tabular" style="color:${col}">★ ${val.toFixed(1)}</span>`
                    : `<span class="text-[10px] text-[#6e7d8c]">Sin nota</span>`}
                  ${!ex.coverData ? `<span class="text-[9.5px] text-[#5e6d7c]">· Portada base</span>` : `<span class="text-[9.5px] text-[#40bcf4]">· Portada propia</span>`}
                </div>
              </div>
              <div class="flex items-center gap-1 flex-shrink-0">
                <button type="button" onclick="ShelfWorkModal.moveExtra('${ex.id}', -1)" ${idx === 0 ? 'disabled' : ''}
                        class="w-6 h-6 rounded-md bg-white/[0.04] hover:bg-white/[0.1] disabled:opacity-30 text-[#9ab] hover:text-white text-[10px]">
                  <i class="fa-solid fa-chevron-up"></i>
                </button>
                <button type="button" onclick="ShelfWorkModal.moveExtra('${ex.id}', 1)" ${idx === extras.length - 1 ? 'disabled' : ''}
                        class="w-6 h-6 rounded-md bg-white/[0.04] hover:bg-white/[0.1] disabled:opacity-30 text-[#9ab] hover:text-white text-[10px]">
                  <i class="fa-solid fa-chevron-down"></i>
                </button>
                <button type="button" onclick="ShelfWorkModal.toggleExpandExtra('${ex.id}')"
                        class="w-6 h-6 rounded-md bg-white/[0.06] hover:bg-white/[0.14] text-white text-[10px]">
                  <i class="fa-solid ${isOpen ? 'fa-chevron-up' : 'fa-pen'}"></i>
                </button>
              </div>
            </div>

            ${isOpen ? `
              <div class="px-3 pb-3 pt-2.5 border-t border-white/[0.06] bg-[#101418]/70 space-y-2.5">
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label class="block text-[10px] font-bold uppercase text-[#8c9baa] mb-1">Nombre</label>
                    <input type="text" value="${esc(ex.name)}"
                           onchange="ShelfWorkModal.updateExtraField('${ex.id}', 'name', this.value)"
                           class="w-full h-8 px-2.5 rounded-lg bg-[#1b2128] border border-white/10 text-white text-xs font-semibold focus:outline-none focus:border-[#00e054]" />
                  </div>
                  <div>
                    <div class="flex items-center justify-between mb-1">
                      <label class="text-[10px] font-bold uppercase text-[#8c9baa]">Calificación (0 – 10)</label>
                      <span id="mv-ext-rate-lbl-${ex.id}" class="text-[11px] font-extrabold mv-tabular" style="color:${col}">${val > 0 ? val.toFixed(1) + ' / 10' : 'Sin nota'}</span>
                    </div>
                    <div class="flex items-center gap-2">
                      <input type="range" min="0" max="10" step="0.1" value="${val}" style="accent-color:${col}"
                             oninput="ShelfWorkModal.previewExtraRate('${ex.id}', this)"
                             onchange="ShelfWorkModal.updateExtraField('${ex.id}', 'rating', parseFloat(this.value))"
                             class="flex-1 h-1.5 cursor-pointer" />
                      <input type="number" min="0" max="10" step="0.1" value="${val > 0 ? val.toFixed(1) : ''}" placeholder="0.0"
                             onchange="ShelfWorkModal.updateExtraField('${ex.id}', 'rating', Math.max(0, Math.min(10, parseFloat(this.value) || 0)))"
                             class="w-14 h-7 px-1.5 rounded-lg bg-[#1b2128] border border-white/10 text-white text-xs font-bold text-center focus:outline-none" />
                    </div>
                  </div>
                </div>

                <!-- Fila en Mini Tier List + Portada Personalizada Opcional -->
                <div class="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div class="flex items-center gap-1">
                    <span class="text-[10px] font-bold uppercase text-[#8c9baa] mr-1">Fila Tier:</span>
                    ${EXTRA_TIER_ROWS.map((r) => `
                      <button type="button" onclick="ShelfWorkModal.assignExtraTier('${ex.id}', '${r.id}')"
                              style="${ex.tier === r.id ? `background:${r.color};color:#000` : ''}"
                              class="w-6 h-6 rounded text-[10px] font-black ${ex.tier === r.id ? '' : 'bg-[#1b2128] text-[#9ab] hover:text-white border border-white/10'}">
                        ${r.label}
                      </button>
                    `).join('')}
                    ${ex.tier ? `
                      <button type="button" onclick="ShelfWorkModal.assignExtraTier('${ex.id}', '')"
                              class="px-1.5 h-6 rounded bg-white/[0.05] text-[10px] text-[#9ab] hover:text-white">Quitar</button>
                    ` : ''}
                  </div>

                  <div class="flex flex-wrap items-center gap-1.5">
                    <label class="cursor-pointer h-7 px-2.5 rounded-lg bg-[#262f3a] hover:bg-[#333d4b] text-white text-[10.5px] font-semibold flex items-center gap-1.5">
                      <i class="fa-solid fa-image text-[#40bcf4]"></i>
                      <span>${ex.coverData ? 'Cambiar portada propia' : 'Portada propia (opcional)'}</span>
                      <input type="file" accept="image/*" onchange="ShelfWorkModal.uploadExtraCover(event, '${ex.id}')" class="hidden" />
                    </label>
                    ${ex.coverData ? `
                      <button type="button" onclick="ShelfWorkModal.updateExtraField('${ex.id}', 'coverData', '')"
                              class="h-7 px-2 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-[#9ab] text-[10.5px]">
                        Usar portada base
                      </button>
                    ` : ''}
                  </div>
                </div>

                <textarea rows="2" placeholder="Notas o comentarios de esta temporada/DLC..."
                          onchange="ShelfWorkModal.updateExtraField('${ex.id}', 'notes', this.value)"
                          class="w-full p-2 rounded-lg bg-[#1b2128] border border-white/10 text-white text-xs focus:outline-none resize-none">${esc(ex.notes || '')}</textarea>

                <div class="flex justify-end">
                  <button type="button" onclick="ShelfWorkModal.deleteExtra('${ex.id}')"
                          class="px-2.5 py-1 rounded-lg bg-red-500/15 hover:bg-red-500/30 text-red-300 text-[11px] font-semibold">
                    <i class="fa-solid fa-trash-can mr-1"></i>Eliminar
                  </button>
                </div>
              </div>
            ` : ''}
          </div>
        `;
      }).join('')}
    </div>
  `;
}

/* --------------------------------------------------------------------------
 * PESTAÑA 3: CRONÓMETRO EN VIVO E HISTORIAL DE SESIONES
 * -------------------------------------------------------------------------- */
function renderSessionsTabHTML(item) {
  const sessions = Array.isArray(item.sessions) ? item.sessions : [];
  const extras = Array.isArray(item.extras) ? item.extras : [];
  const activeTimer = getActiveTimerForWork(item.id);
  const elapsedMs = activeTimer ? getActiveTimerElapsedMs() : 0;

  const totalMins = getWorkTotalMinutes(item);
  const manualHoursVal = item.manualMinutes ? Math.round((item.manualMinutes / 60) * 10) / 10 : '';
  const sessionsSumMins = sessions.reduce((acc, s) => acc + Number(s.durationMinutes || 0), 0);
  const avgSessionMins = sessions.length > 0 ? Math.round(sessionsSumMins / sessions.length) : 0;

  // Desglose de tiempo por DLC / Temporada si existen sesiones asignadas
  const extraMinsMap = {};
  let baseSessionMins = 0;
  sessions.forEach((s) => {
    if (s.extraId && extras.some((e) => e.id === s.extraId)) {
      extraMinsMap[s.extraId] = (extraMinsMap[s.extraId] || 0) + Number(s.durationMinutes || 0);
    } else {
      baseSessionMins += Number(s.durationMinutes || 0);
    }
  });
  const hasExtraBreakdown = Object.keys(extraMinsMap).length > 0;

  return `
    <div class="space-y-4">
      <!-- Panel del Cronómetro en Vivo -->
      <div class="p-4 rounded-2xl bg-gradient-to-r from-[#141920] via-[#19212b] to-[#141920] border ${
        activeTimer ? (activeTimer.isRunning ? 'border-[#00e054]/50' : 'border-amber-400/50') : 'border-white/10'
      } flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div class="space-y-1.5">
          <div class="flex items-center gap-2">
            <span class="w-2.5 h-2.5 rounded-full ${
              activeTimer ? (activeTimer.isRunning ? 'bg-[#00e054] animate-pulse' : 'bg-amber-400') : 'bg-[#4b5868]'
            }"></span>
            <span class="text-[11px] font-extrabold uppercase tracking-wider ${
              activeTimer ? (activeTimer.isRunning ? 'text-[#00e054]' : 'text-amber-300') : 'text-[#8c9baa]'
            }">
              ${activeTimer ? (activeTimer.isRunning ? 'Sesión en curso' : 'Sesión en pausa') : 'Cronómetro listo'}
            </span>
          </div>

          <div id="mv-modal-live-clock" data-item-id="${item.id}"
               class="text-3xl sm:text-4xl font-black text-white tracking-tight mv-tabular">
            ${formatClockHMS(elapsedMs)}
          </div>

          ${extras.length > 0 ? `
            <div class="flex items-center gap-2 pt-0.5">
              <span class="text-[10.5px] text-[#8c9baa]">Jugando / viendo:</span>
              <select id="mv-timer-target-extra"
                      onchange="ShelfWorkModal.onTimerTargetChange(this.value)"
                      class="h-7 px-2 rounded-lg bg-[#0f1318] border border-white/10 text-white text-[11px] font-semibold focus:outline-none">
                <option value="">Obra Principal / Base</option>
                ${extras.map((ex) => `<option value="${ex.id}" ${activeTimer?.extraId === ex.id ? 'selected' : ''}>${esc(ex.name)}</option>`).join('')}
              </select>
            </div>
          ` : ''}
        </div>

        <div class="flex flex-wrap items-center gap-2">
          ${!activeTimer ? `
            <button type="button" onclick="ShelfWorkModal.startLiveSession()"
                    class="h-10 px-5 rounded-xl bg-[#00e054] hover:bg-[#00c84b] text-black font-extrabold text-xs flex items-center gap-2 shadow-lg">
              <i class="fa-solid fa-play"></i><span>Iniciar Sesión</span>
            </button>
          ` : `
            <button type="button" onclick="PlayTimer.togglePause()"
                    class="h-10 px-4 rounded-xl ${
                      activeTimer.isRunning
                        ? 'bg-amber-400/15 hover:bg-amber-400 text-amber-300 hover:text-black border border-amber-400/45'
                        : 'bg-[#00e054] text-black'
                    } font-extrabold text-xs flex items-center gap-1.5 transition-colors">
              <i class="fa-solid ${activeTimer.isRunning ? 'fa-pause' : 'fa-play'}"></i>
              <span>${activeTimer.isRunning ? 'Pausar' : 'Reanudar'}</span>
            </button>
            <button type="button" onclick="PlayTimer.openFinishModal()"
                    class="h-10 px-4 rounded-xl bg-lb-blue hover:opacity-95 text-black font-extrabold text-xs flex items-center gap-1.5 shadow">
              <i class="fa-solid fa-stop"></i><span>Terminar y Guardar</span>
            </button>
          `}
        </div>
      </div>

      <!-- Estadísticas Acumuladas + Horas Previas -->
      <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div class="p-3 rounded-xl bg-[#14181c] border border-white/[0.07]">
          <span class="block text-[10px] font-bold uppercase text-[#8c9baa]">Tiempo Total</span>
          <span class="text-base sm:text-lg font-black text-white mv-tabular">${formatDurationHM(totalMins, false)}</span>
        </div>
        <div class="p-3 rounded-xl bg-[#14181c] border border-white/[0.07]">
          <span class="block text-[10px] font-bold uppercase text-[#8c9baa]">Sesiones</span>
          <span class="text-base sm:text-lg font-black text-white mv-tabular">${sessions.length}</span>
        </div>
        <div class="p-3 rounded-xl bg-[#14181c] border border-white/[0.07]">
          <span class="block text-[10px] font-bold uppercase text-[#8c9baa]">Media / Sesión</span>
          <span class="text-base sm:text-lg font-black text-[#40bcf4] mv-tabular">${avgSessionMins > 0 ? formatDurationHM(avgSessionMins, false) : '—'}</span>
        </div>
        <div class="p-2.5 rounded-xl bg-[#14181c] border border-white/[0.07]">
          <label class="block text-[10px] font-bold uppercase text-[#fb923c] mb-1" title="Horas acumuladas antes de usar el cronómetro">
            Horas previas (h)
          </label>
          <input type="number" min="0" max="9999" step="0.5"
                 value="${manualHoursVal}" placeholder="0.0"
                 onchange="ShelfWorkModal.saveManualHours(this.value)"
                 class="w-full h-7 px-2 rounded-lg bg-[#1b2128] border border-white/10 text-white text-xs font-extrabold mv-tabular focus:outline-none focus:border-[#fb923c]" />
        </div>
      </div>

      ${hasExtraBreakdown ? `
        <div class="flex flex-wrap items-center gap-1.5 px-1">
          <span class="text-[10.5px] font-bold text-[#8c9baa]">Desglose:</span>
          <span class="px-2 py-0.5 rounded-md bg-[#14181c] border border-white/10 text-[10.5px] font-bold text-white mv-tabular">
            Base: ${formatDurationHM(baseSessionMins + Number(item.manualMinutes || 0), true)}
          </span>
          ${Object.entries(extraMinsMap).map(([exId, mins]) => {
            const exObj = extras.find((e) => e.id === exId);
            return exObj ? `
              <span class="px-2 py-0.5 rounded-md bg-[#14181c] border border-[#40bcf4]/30 text-[10.5px] font-bold text-[#7dd3fc] mv-tabular">
                ${esc(exObj.name)}: ${formatDurationHM(mins, true)}
              </span>
            ` : '';
          }).join('')}
        </div>
      ` : ''}

      <!-- Historial de Sesiones + Registro Manual de Sesión Pasada -->
      <div class="bg-[#14181c] rounded-xl border border-white/[0.07] p-3.5 space-y-3">
        <div class="flex items-center justify-between gap-2">
          <h4 class="text-xs font-extrabold uppercase tracking-wider text-white flex items-center gap-1.5">
            <i class="fa-solid fa-clock-rotate-left text-[#fb923c]"></i>
            <span>Registro Histórico de Sesiones</span>
          </h4>
          <button type="button" onclick="ShelfWorkModal.toggleManualSessionBox()"
                  class="px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-white text-[11px] font-bold">
            ${modalState.manualSessionBoxOpen ? 'Cerrar' : '+ Registrar sesión manual'}
          </button>
        </div>

        ${modalState.manualSessionBoxOpen ? `
          <div class="p-3 rounded-xl bg-[#0e1217] border border-white/10 space-y-2.5">
            <div class="grid grid-cols-3 gap-2">
              <div>
                <label class="block text-[10px] font-bold text-[#8c9baa] mb-1">Fecha</label>
                <input id="mv-ms-date" type="date" value="${new Date().toISOString().slice(0, 10)}"
                       class="w-full h-8 px-2 rounded-lg bg-[#181e26] border border-white/10 text-white text-[11px]" />
              </div>
              <div>
                <label class="block text-[10px] font-bold text-[#8c9baa] mb-1">Horas</label>
                <input id="mv-ms-hours" type="number" min="0" max="999" value="1"
                       class="w-full h-8 px-2 rounded-lg bg-[#181e26] border border-white/10 text-white text-xs font-bold text-center mv-tabular" />
              </div>
              <div>
                <label class="block text-[10px] font-bold text-[#8c9baa] mb-1">Minutos</label>
                <input id="mv-ms-mins" type="number" min="0" max="59" value="30"
                       class="w-full h-8 px-2 rounded-lg bg-[#181e26] border border-white/10 text-white text-xs font-bold text-center mv-tabular" />
              </div>
            </div>
            <div class="flex flex-wrap sm:flex-nowrap items-center gap-2">
              ${extras.length > 0 ? `
                <select id="mv-ms-extra" class="h-8 px-2.5 rounded-lg bg-[#181e26] border border-white/10 text-white text-xs">
                  <option value="">Obra Base</option>
                  ${extras.map((ex) => `<option value="${ex.id}">${esc(ex.name)}</option>`).join('')}
                </select>
              ` : ''}
              <input id="mv-ms-note" type="text" placeholder="Nota opcional de lo jugado/visto..."
                     onkeydown="if(event.key==='Enter'){ event.preventDefault(); ShelfWorkModal.addManualSession(); }"
                     class="flex-1 h-8 px-2.5 rounded-lg bg-[#181e26] border border-white/10 text-white text-xs focus:outline-none" />
              <button type="button" onclick="ShelfWorkModal.addManualSession()"
                      class="h-8 px-3 rounded-lg bg-[#00e054] text-black text-xs font-extrabold flex-shrink-0">
                Guardar
              </button>
            </div>
          </div>
        ` : ''}

        ${sessions.length === 0 ? `
          <div class="py-6 text-center text-xs text-[#7c8a99]">
            Aún no hay sesiones registradas. Pulsa <strong>Iniciar Sesión</strong> cuando empieces a jugar o registra una sesión manual.
          </div>
        ` : `
          <div class="space-y-1.5 max-h-64 overflow-y-auto pr-1">
            ${sessions.map((ses) => {
              const exObj = ses.extraId ? extras.find((e) => e.id === ses.extraId) : null;
              return `
                <div class="px-3 py-2 rounded-xl bg-[#101419] border border-white/[0.06] flex items-center justify-between gap-2.5">
                  <div class="min-w-0 flex-1">
                    <div class="flex flex-wrap items-center gap-2">
                      <span class="text-xs font-black text-[#00e054] mv-tabular">${formatDurationHM(ses.durationMinutes, false)}</span>
                      <span class="text-[10.5px] font-semibold text-[#8c9baa] mv-tabular">${esc(ses.date || '')}</span>
                      ${exObj ? `
                        <span class="px-1.5 py-0.5 rounded bg-[#40bcf4]/15 text-[#7dd3fc] text-[9.5px] font-bold">
                          ${esc(exObj.name)}
                        </span>
                      ` : ''}
                    </div>
                    ${ses.note ? `<p class="text-[11px] text-[#dce4ec] truncate mt-0.5">${esc(ses.note)}</p>` : ''}
                  </div>
                  <button type="button" onclick="ShelfWorkModal.deleteSession('${ses.id}')"
                          title="Eliminar sesión"
                          class="w-7 h-7 rounded-lg text-[#6e7d8c] hover:text-red-400 hover:bg-red-500/10 text-xs flex items-center justify-center flex-shrink-0">
                    ✕
                  </button>
                </div>
              `;
            }).join('')}
          </div>
        `}
      </div>
    </div>
  `;
}

/* --------------------------------------------------------------------------
 * PESTAÑA 4: PERSONAJES Y GALERÍAS
 * -------------------------------------------------------------------------- */
function renderCharactersTabHTML(item) {
  const chars = item.characters || [];
  const activeChar = chars.find((c) => c.id === modalState.activeCharId) || chars[0] || null;
  if (activeChar) modalState.activeCharId = activeChar.id;

  return `
    <div class="space-y-3.5">
      <div class="flex flex-wrap items-center gap-2">
        <input id="mv-new-char-name" type="text" placeholder="Nombre del personaje favorito..."
               onkeydown="if(event.key==='Enter'){ event.preventDefault(); ShelfWorkModal.addChar(); }"
               class="flex-1 min-w-[150px] h-9 px-3 rounded-xl bg-[#14181c] border border-white/10 text-white text-xs placeholder:text-[#6e7d8c] focus:outline-none focus:border-[#feca57]" />
        <input id="mv-new-char-role" type="text" placeholder="Rol / nota corta (opcional)"
               onkeydown="if(event.key==='Enter'){ event.preventDefault(); ShelfWorkModal.addChar(); }"
               class="w-40 sm:w-52 h-9 px-3 rounded-xl bg-[#14181c] border border-white/10 text-white text-xs placeholder:text-[#6e7d8c] focus:outline-none" />
        <button type="button" onclick="ShelfWorkModal.addChar()"
                class="h-9 px-3.5 rounded-xl bg-[#feca57] hover:brightness-105 text-black font-extrabold text-xs flex items-center gap-1.5">
          <i class="fa-solid fa-user-plus"></i><span>Añadir</span>
        </button>
      </div>

      ${chars.length === 0 ? `
        <div class="text-center py-8 px-3 rounded-xl bg-[#14181c]/70 border border-dashed border-white/10 text-xs text-[#8c9baa]">
          Aún no hay personajes favoritos registrados en esta obra. Añade uno arriba para guardar su galería de imágenes offline.
        </div>
      ` : `
        <div class="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-2.5">
          ${chars.map((ch) => {
            const photos = Array.isArray(ch.photos) ? ch.photos : [];
            const avIdx = (ch.avatarIdx >= 0 && ch.avatarIdx < photos.length) ? ch.avatarIdx : 0;
            const avatar = photos[avIdx] || photos[0] || '';
            const isSel = activeChar && ch.id === activeChar.id;

            return `
              <div onclick="ShelfWorkModal.selectChar('${ch.id}')"
                   class="bg-[#14181c] border ${isSel ? 'border-[#feca57] ring-2 ring-[#feca57]/25' : 'border-white/[0.08] hover:border-white/25'} rounded-xl overflow-hidden cursor-pointer flex flex-col transition-all group">
                <div class="relative aspect-[4/5] bg-[#0f1318] overflow-hidden flex items-center justify-center">
                  ${avatar
                    ? `<img src="${avatar}" class="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />`
                    : `<i class="fa-solid fa-user text-2xl text-[#3b4654]"></i>`}
                  <div class="absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-black/85 to-transparent pointer-events-none"></div>
                  <span class="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded-full bg-black/75 text-[#dce4ec] border border-white/10 text-[8px] font-extrabold">
                    <i class="fa-regular fa-images text-[7.5px] mr-0.5"></i>${photos.length}
                  </span>
                </div>
                <div class="p-2">
                  <div class="text-[11px] font-extrabold text-white truncate leading-tight">${esc(ch.name)}</div>
                  <div class="text-[9.5px] text-[#8c9baa] truncate mt-0.5">${esc(ch.role || `${photos.length} fotos`)}</div>
                </div>
              </div>
            `;
          }).join('')}
        </div>

        ${activeChar ? renderActiveCharGalleryHTML(activeChar) : ''}
      `}
    </div>
  `;
}

function renderActiveCharGalleryHTML(charObj) {
  const photos = Array.isArray(charObj.photos) ? charObj.photos : [];
  const avIdx = (charObj.avatarIdx >= 0 && charObj.avatarIdx < photos.length) ? charObj.avatarIdx : 0;

  return `
    <div class="bg-[#14181c] border border-white/[0.08] rounded-xl p-3.5 space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-white/[0.06]">
        <div class="flex items-center gap-2.5 min-w-0">
          <div class="w-10 h-10 rounded-xl overflow-hidden bg-[#1f252c] border border-white/15 flex items-center justify-center flex-shrink-0">
            ${photos[avIdx] ? `<img src="${photos[avIdx]}" class="w-full h-full object-cover" />` : `<i class="fa-solid fa-user text-[#6e7d8c]"></i>`}
          </div>
          <div class="min-w-0">
            <h4 class="text-sm font-extrabold text-white truncate">${esc(charObj.name)}</h4>
            ${charObj.role ? `<p class="text-[11px] text-[#9ab] truncate">${esc(charObj.role)}</p>` : ''}
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-1.5">
          <label class="cursor-pointer h-8 px-3 rounded-lg bg-[#40bcf4] hover:opacity-95 text-black font-extrabold text-[11px] flex items-center gap-1.5">
            <i class="fa-solid fa-cloud-arrow-up"></i><span>Subir fotos</span>
            <input type="file" accept="image/*" multiple onchange="ShelfWorkModal.uploadCharPhotos(event, '${charObj.id}')" class="hidden" />
          </label>
          <button type="button" onclick="ShelfWorkModal.deleteChar('${charObj.id}')" title="Eliminar personaje"
                  class="h-8 px-2.5 rounded-lg bg-red-500/15 hover:bg-red-500/30 text-red-300 text-xs border border-red-500/25">
            <i class="fa-solid fa-trash-can"></i>
          </button>
        </div>
      </div>

      ${photos.length === 0 ? `
        <div class="py-6 text-center text-xs text-[#7c8a99]">
          Sin fotos aún. Pulsa <strong>Subir fotos</strong> para añadir capturas o ilustraciones de ${esc(charObj.name)}.
        </div>
      ` : `
        <div class="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-2">
          ${photos.map((src, idx) => `
            <div onclick="ShelfWorkModal.openCharGalleryLightbox('${charObj.id}', ${idx})"
                 class="group relative aspect-square rounded-lg overflow-hidden border ${idx === avIdx ? 'border-[#feca57]' : 'border-white/15'} bg-[#1f252c] cursor-pointer">
              <img src="${src}" class="w-full h-full object-cover group-hover:scale-105 transition-transform" />
              ${idx === avIdx ? `<span class="absolute top-1 left-1 px-1.5 py-0.5 rounded bg-black/80 text-[#feca57] text-[9px] font-extrabold">Avatar</span>` : ''}
              <div class="absolute inset-x-0 bottom-0 p-1 bg-gradient-to-t from-black/85 to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-between" onclick="event.stopPropagation()">
                <button type="button" onclick="ShelfWorkModal.setCharAvatar('${charObj.id}', ${idx})" title="Usar como avatar"
                        class="px-1.5 py-0.5 rounded bg-black/75 hover:bg-[#feca57] hover:text-black text-white text-[9px] font-bold">★</button>
                <button type="button" onclick="ShelfWorkModal.deleteCharPhoto('${charObj.id}', ${idx})" title="Eliminar foto"
                        class="px-1.5 py-0.5 rounded bg-black/75 hover:bg-red-500 text-white text-[9px] font-bold">✕</button>
              </div>
            </div>
          `).join('')}
        </div>
      `}
    </div>
  `;
}

export function openCharLightbox(photos = [], idx = 0, title = '') {
  if (!Array.isArray(photos) || !photos.length) return;
  modalState.lightbox = { photos, idx: ((idx % photos.length) + photos.length) % photos.length, title };
  renderGlobalLightbox();
}

export function closeCharLightbox() {
  modalState.lightbox = null;
  const host = document.getElementById('modal-lightbox');
  if (host) {
    host.classList.add('hidden');
    host.innerHTML = '';
  }
}

export function stepCharLightbox(delta) {
  if (!modalState.lightbox) return;
  const len = modalState.lightbox.photos.length;
  modalState.lightbox.idx = ((modalState.lightbox.idx + delta) % len + len) % len;
  renderGlobalLightbox();
}

function renderGlobalLightbox() {
  const host = document.getElementById('modal-lightbox');
  if (!host || !modalState.lightbox) return;
  const { photos, idx, title } = modalState.lightbox;

  host.innerHTML = `
    <div class="w-full max-w-3xl flex items-center justify-between text-white mb-3">
      <div class="text-sm font-extrabold truncate">${esc(title)} <span class="text-xs text-[#9ab] font-semibold ml-1 mv-tabular">${idx + 1} / ${photos.length}</span></div>
      <button type="button" onclick="ShelfWorkModal.closeLightbox()" class="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center">
        <i class="fa-solid fa-xmark"></i>
      </button>
    </div>
    <div class="relative flex items-center justify-center w-full max-w-3xl max-h-[78vh]">
      ${photos.length > 1 ? `
        <button type="button" onclick="ShelfWorkModal.stepLightbox(-1)" class="absolute left-2 z-10 w-10 h-10 rounded-full bg-black/70 hover:bg-black text-white flex items-center justify-center border border-white/20">
          <i class="fa-solid fa-chevron-left"></i>
        </button>
      ` : ''}
      <img src="${photos[idx]}" class="max-h-[76vh] max-w-full rounded-xl object-contain shadow-2xl border border-white/15" />
      ${photos.length > 1 ? `
        <button type="button" onclick="ShelfWorkModal.stepLightbox(1)" class="absolute right-2 z-10 w-10 h-10 rounded-full bg-black/70 hover:bg-black text-white flex items-center justify-center border border-white/20">
          <i class="fa-solid fa-chevron-right"></i>
        </button>
      ` : ''}
    </div>
  `;
  host.classList.remove('hidden');
  host.onclick = (e) => { if (e.target === host) closeCharLightbox(); };
}

export const ShelfWorkModal = {
  open: openDetailsModal,
  close: closeDetailsModal,
  openLightbox: openCharLightbox,
  closeLightbox: closeCharLightbox,
  stepLightbox: stepCharLightbox,

  refreshIfOpen() {
    const host = document.getElementById('modal-details');
    if (modalState.itemId && host && !host.classList.contains('hidden')) {
      renderWorkModal();
    }
  },

  selectTab(tabName) {
    modalState.activeTab = tabName;
    renderWorkModal();
  },

  previewReleaseSeason(monthVal) {
    const sea = getSeasonByMonth(monthVal);
    const badge = document.getElementById('detail-goty-season-badge');
    if (badge) {
      badge.style.color = sea ? sea.color : '#6e7d8c';
      badge.textContent = sea ? `${sea.emoji} ${sea.name}` : 'Sin temporada';
    }
  },

  setRating(rawVal, fromRange = false) {
    let n = parseFloat(String(rawVal).replace(',', '.'));
    if (isNaN(n) || n < 0) n = 0;
    if (n > 10) n = 10;
    modalState.draftRating = Math.round(n * 10) / 10;
    const col = getTrafficColor(modalState.draftRating);

    const lbl = document.getElementById('detail-rating-number');
    const numInp = document.getElementById('detail-rating-num');
    const rangeInp = document.getElementById('detail-rating-range');

    if (lbl) {
      lbl.style.color = col;
      lbl.textContent = modalState.draftRating > 0 ? `${modalState.draftRating.toFixed(1)} / 10` : 'Sin nota';
    }
    if (rangeInp) {
      rangeInp.style.accentColor = col;
      if (!fromRange) rangeInp.value = String(modalState.draftRating);
    }
    if (numInp && fromRange) {
      numInp.value = modalState.draftRating > 0 ? modalState.draftRating.toFixed(1) : '';
    } else if (!fromRange) {
      renderWorkModal();
    }
  },

  stepRating(delta) {
    const next = Math.max(0, Math.min(10, Math.round((modalState.draftRating + delta) * 10) / 10));
    this.setRating(next, false);
  },

  async saveInfo() {
    const item = getWorkById(modalState.itemId);
    if (!item) return;

    const rawGoty = (document.getElementById('detail-goty-year')?.value || '').trim();
    const rawGotyMonth = document.getElementById('detail-goty-month')?.value || '';
    const rawCons = (document.getElementById('detail-consumed-year')?.value || '').trim();
    const rawMonth = document.getElementById('detail-consumed-month')?.value || '';

    const validGoty = rawGoty ? cleanYear(rawGoty) : '';
    const validGotyMonth = rawGotyMonth ? cleanMonth(rawGotyMonth) : '';
    const validCons = rawCons ? cleanYear(rawCons) : '';
    const validMonth = rawMonth ? cleanMonth(rawMonth) : '';

    if ((rawGoty && !validGoty) || (rawCons && !validCons)) {
      showToast('Usa años válidos de 4 dígitos (ej: 2026).', 'info');
      return;
    }

    item.title = (document.getElementById('detail-title-input')?.value || '').trim() || item.title;
    item.rating = modalState.draftRating;
    item.status = document.getElementById('detail-status-select')?.value || item.status;
    item.platform = (document.getElementById('detail-platform-input')?.value || '').trim();
    item.version = (document.getElementById('detail-version-input')?.value || '').trim();
    item.language = (document.getElementById('detail-language-input')?.value || '').trim();
    item.date = document.getElementById('detail-date-input')?.value || '';
    item.gotyYear = validGoty;
    item.gotyMonth = validGotyMonth;

    if (validCons) item.consumptionYear = validCons;
    else delete item.consumptionYear;

    if (validMonth) item.consumptionMonth = validMonth;
    else delete item.consumptionMonth;

    item.notes = (document.getElementById('detail-notes-input')?.value || '').trim();

    document.querySelectorAll('.detail-fr-checkbox').forEach((cb) => {
      const fr = (appState.settings?.franchiseHubV3?.list || []).find((f) => f.id === cb.value);
      if (!fr) return;
      if (!Array.isArray(fr.entries)) fr.entries = [];
      const hasIt = fr.entries.some((e) => e.itemId === item.id);
      if (cb.checked && !hasIt) {
        const nextIdx = fr.entries.length + 1;
        fr.entries.push({
          entryId: uid('fre'),
          itemId: item.id,
          releaseDate: item.gotyYear || '',
          releaseOrder: nextIdx,
          chronoOrder: nextIdx,
          branch: '',
          canonStatus: 'main',
          editionRule: 'standard',
          replayReasons: [],
          segmentRange: '',
          bridgeNote: '',
          platformNote: item.platform || '',
          manualDone: item.status === 'completed'
        });
      } else if (!cb.checked && hasIt) {
        fr.entries = fr.entries.filter((e) => e.itemId !== item.id);
      }
    });

    syncFranchiseMirrors();
    await saveStateToDB();
    closeDetailsModal();
    window.App?.refreshCurrentView?.();
    showToast('Ficha guardada');
  },

  changeCover() {
    const item = getWorkById(modalState.itemId);
    if (!item) return;
    const id = item.id;
    const fmt = item.format;
    closeDetailsModal();
    openSearchModal(fmt, { reselectItemId: id });
  },

  downloadCover() {
    const item = getWorkById(modalState.itemId);
    if (!item?.coverData) return;
    const link = document.createElement('a');
    link.download = `portada_${item.title.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.webp`;
    link.href = item.coverData;
    link.click();
    showToast('Carátula descargada');
  },

  requestDeleteWork() {
    const item = getWorkById(modalState.itemId);
    if (!item) return;
    openConfirmModal({
      title: `Eliminar "${item.title}"`,
      message: 'Esta obra se quitará de tu Estantería, Franquicias, Premios y Tier Lists.',
      confirmLabel: 'Eliminar obra',
      onConfirm: async () => {
        const removeId = item.id;
        appState.items = appState.items.filter((i) => i.id !== removeId);

        if (appState.settings?.activeTimer?.itemId === removeId) {
          appState.settings.activeTimer = null;
          PlayTimer.refreshBar();
        }

        (appState.settings?.franchiseHubV3?.list || []).forEach((fr) => {
          fr.entries = (fr.entries || []).filter((e) => e.itemId !== removeId);
        });

        (appState.tierLists || []).forEach((tl) => {
          (tl.rows || []).forEach((r) => {
            r.itemIds = (r.itemIds || []).filter((id) => id !== removeId);
          });
        });

        Object.keys(appState.settings?.goty?.rankings || {}).forEach((k) => {
          appState.settings.goty.rankings[k] = (appState.settings.goty.rankings[k] || []).map((id) => (id === removeId ? null : id));
        });

        Object.keys(appState.settings?.goty?.seasonal || {}).forEach((k) => {
          const rec = appState.settings.goty.seasonal[k];
          if (rec && typeof rec === 'object') {
            if (rec.first === removeId) rec.first = '';
            if (rec.second === removeId) rec.second = '';
            if (rec.third === removeId) rec.third = '';
          }
        });

        Object.keys(appState.settings?.consumedAwards?.rankings || {}).forEach((k) => {
          appState.settings.consumedAwards.rankings[k] = (appState.settings.consumedAwards.rankings[k] || []).map((id) => (id === removeId ? null : id));
        });

        Object.keys(appState.settings?.goats?.rankings || {}).forEach((k) => {
          appState.settings.goats.rankings[k] = (appState.settings.goats.rankings[k] || []).map((id) => (id === removeId ? null : id));
        });

        syncFranchiseMirrors();
        await saveStateToDB();
        closeDetailsModal();
        window.App?.refreshCurrentView?.();
        showToast('Obra eliminada', 'info');
      }
    });
  },

  // Extras: Lista + Mini Tier List
  setExtrasView(mode) {
    modalState.extrasViewMode = mode === 'tier' ? 'tier' : 'list';
    modalState.selectedTierExtraId = null;
    renderWorkModal();
  },
  async addExtra() {
    const item = getWorkById(modalState.itemId);
    const name = (document.getElementById('mv-new-extra-name')?.value || '').trim();
    const rawRate = parseFloat(document.getElementById('mv-new-extra-rating')?.value || '0');
    if (!item || !name) return;

    const rating = isNaN(rawRate) ? 0 : Math.max(0, Math.min(10, Math.round(rawRate * 10) / 10));
    const newEx = {
      id: uid('ext'),
      name,
      status: 'backlog',
      rating,
      coverData: '', // Vacío = hereda automáticamente item.coverData
      notes: '',
      tier: '',
      tierOrder: item.extras.length
    };
    item.extras.push(newEx);
    await saveStateToDB();
    renderWorkModal();
    window.App?.refreshCurrentView?.();
  },
  toggleExpandExtra(extId) {
    modalState.expandedExtraId = modalState.expandedExtraId === extId ? null : extId;
    renderWorkModal();
  },
  async cycleExtraStatus(extId) {
    const item = getWorkById(modalState.itemId);
    const ex = item?.extras?.find((e) => e.id === extId);
    if (!ex) return;
    const idx = STATUS_CYCLE.indexOf(ex.status);
    ex.status = STATUS_CYCLE[(idx + 1) % STATUS_CYCLE.length];
    await saveStateToDB();
    renderWorkModal();
    window.App?.refreshCurrentView?.();
  },
  previewExtraRate(extId, rangeEl) {
    const val = parseFloat(rangeEl.value || '0');
    const col = getTrafficColor(val);
    rangeEl.style.accentColor = col;
    const lbl = document.getElementById(`mv-ext-rate-lbl-${extId}`);
    if (lbl) {
      lbl.style.color = col;
      lbl.textContent = val > 0 ? `${val.toFixed(1)} / 10` : 'Sin nota';
    }
  },
  async updateExtraField(extId, field, value) {
    const item = getWorkById(modalState.itemId);
    const ex = item?.extras?.find((e) => e.id === extId);
    if (!ex) return;
    ex[field] = field === 'rating' ? Math.round((Number(value) || 0) * 10) / 10 : value;
    await saveStateToDB();
    renderWorkModal();
    window.App?.refreshCurrentView?.();
  },
  async uploadExtraCover(event, extId) {
    const file = event.target.files?.[0];
    if (!file) return;
    const b64 = await compressImageFile(file, 360, 0.82);
    await this.updateExtraField(extId, 'coverData', b64);
    showToast('Portada personalizada guardada offline');
  },
  async setExtraCoverUrl(extId, url) {
    const clean = (url || '').trim();
    if (!clean) return;
    const b64 = await convertUrlToOfflineBase64(clean);
    await this.updateExtraField(extId, 'coverData', b64);
    showToast('Portada actualizada');
  },
  async moveExtra(extId, delta) {
    const item = getWorkById(modalState.itemId);
    if (!item) return;
    const idx = item.extras.findIndex((e) => e.id === extId);
    const to = idx + delta;
    if (idx < 0 || to < 0 || to >= item.extras.length) return;
    const [moved] = item.extras.splice(idx, 1);
    item.extras.splice(to, 0, moved);
    await saveStateToDB();
    renderWorkModal();
  },
  onExtraDragStart(e, extId) {
    modalState.draggedExtraId = extId;
  },
  async onExtraDrop(e, targetId) {
    e.preventDefault();
    const fromId = modalState.draggedExtraId;
    modalState.draggedExtraId = null;
    if (!fromId || fromId === targetId) return;
    const item = getWorkById(modalState.itemId);
    if (!item) return;
    const fromIdx = item.extras.findIndex((x) => x.id === fromId);
    const toIdx = item.extras.findIndex((x) => x.id === targetId);
    if (fromIdx > -1 && toIdx > -1) {
      const [moved] = item.extras.splice(fromIdx, 1);
      item.extras.splice(toIdx, 0, moved);
      await saveStateToDB();
      renderWorkModal();
    }
  },
  async sortExtrasByRating() {
    const item = getWorkById(modalState.itemId);
    if (!item) return;
    item.extras.sort((a, b) => Number(b.rating || 0) - Number(a.rating || 0));
    await saveStateToDB();
    renderWorkModal();
    showToast('Ordenado por calificación');
  },

  // Mini Tier List de Extras
  selectTierExtra(e, extId) {
    e.stopPropagation();
    modalState.selectedTierExtraId = modalState.selectedTierExtraId === extId ? null : extId;
    renderWorkModal();
  },
  clearTierSelection() {
    modalState.selectedTierExtraId = null;
    renderWorkModal();
  },
  async assignExtraTier(extId, tierId) {
    const item = getWorkById(modalState.itemId);
    const ex = item?.extras?.find((e) => e.id === extId);
    if (!item || !ex) return;
    const siblings = item.extras.filter((e) => e.id !== extId && (e.tier || '') === tierId);
    ex.tier = tierId;
    ex.tierOrder = siblings.length;
    await saveStateToDB();
    renderWorkModal();
  },
  async onTapTierRow(tierId) {
    if (!modalState.selectedTierExtraId) return;
    await this.assignExtraTier(modalState.selectedTierExtraId, tierId);
  },
  onExtraTierDragStart(e, extId) {
    e.stopPropagation();
    modalState.draggedExtraId = extId;
    e.dataTransfer.setData('text/plain', extId);
  },
  async onExtraTierDropToRow(e, tierId) {
    e.preventDefault();
    const extId = modalState.draggedExtraId || e.dataTransfer.getData('text/plain');
    modalState.draggedExtraId = null;
    if (!extId) return;
    await this.assignExtraTier(extId, tierId);
  },
  async onExtraTierDropOnCard(e, targetExtId) {
    e.preventDefault();
    e.stopPropagation();
    const fromId = modalState.draggedExtraId || e.dataTransfer.getData('text/plain');
    modalState.draggedExtraId = null;
    if (!fromId || fromId === targetExtId) return;
    const item = getWorkById(modalState.itemId);
    const fromEx = item?.extras?.find((x) => x.id === fromId);
    const targetEx = item?.extras?.find((x) => x.id === targetExtId);
    if (!item || !fromEx || !targetEx) return;

    const targetTier = targetEx.tier || '';
    const rowList = item.extras
      .filter((x) => x.id !== fromId && (x.tier || '') === targetTier)
      .sort((a, b) => (a.tierOrder ?? 0) - (b.tierOrder ?? 0));
    const insertIdx = rowList.findIndex((x) => x.id === targetExtId);
    fromEx.tier = targetTier;
    rowList.splice(insertIdx >= 0 ? insertIdx : rowList.length, 0, fromEx);
    rowList.forEach((x, i) => { x.tierOrder = i; });

    await saveStateToDB();
    renderWorkModal();
  },
  async moveExtraWithinTier(extId, delta) {
    const item = getWorkById(modalState.itemId);
    const ex = item?.extras?.find((x) => x.id === extId);
    if (!item || !ex) return;
    const rowList = item.extras
      .filter((x) => (x.tier || '') === (ex.tier || ''))
      .sort((a, b) => (a.tierOrder ?? 0) - (b.tierOrder ?? 0));
    const idx = rowList.findIndex((x) => x.id === extId);
    const to = idx + delta;
    if (idx < 0 || to < 0 || to >= rowList.length) return;
    const [moved] = rowList.splice(idx, 1);
    rowList.splice(to, 0, moved);
    rowList.forEach((x, i) => { x.tierOrder = i; });
    await saveStateToDB();
    renderWorkModal();
  },
  async autoTierExtrasByRating() {
    const item = getWorkById(modalState.itemId);
    if (!item || !item.extras.length) return;
    const sorted = [...item.extras].sort((a, b) => Number(b.rating || 0) - Number(a.rating || 0));
    const counters = { S: 0, A: 0, B: 0, C: 0, D: 0, '': 0 };

    sorted.forEach((ex) => {
      const r = Number(ex.rating || 0);
      let t = '';
      if (r >= 9.0) t = 'S';
      else if (r >= 7.5) t = 'A';
      else if (r >= 6.0) t = 'B';
      else if (r >= 4.0) t = 'C';
      else if (r > 0) t = 'D';
      ex.tier = t;
      ex.tierOrder = counters[t]++;
    });

    await saveStateToDB();
    renderWorkModal();
    showToast('Temporadas/DLCs acomodados en Tiers según su nota');
  },
  async applyExtrasAvg(avg) {
    const item = getWorkById(modalState.itemId);
    if (!item) return;
    item.rating = avg;
    modalState.draftRating = avg;
    await saveStateToDB();
    renderWorkModal();
    window.App?.refreshCurrentView?.();
    showToast(`Nota principal actualizada a ${avg.toFixed(1)} / 10`);
  },
  async deleteExtra(extId) {
    const item = getWorkById(modalState.itemId);
    if (!item) return;
    item.extras = item.extras.filter((e) => e.id !== extId);
    if (modalState.expandedExtraId === extId) modalState.expandedExtraId = null;
    if (modalState.selectedTierExtraId === extId) modalState.selectedTierExtraId = null;
    await saveStateToDB();
    renderWorkModal();
    window.App?.refreshCurrentView?.();
  },

  // Acciones de Horas y Sesiones
  startLiveSession() {
    const item = getWorkById(modalState.itemId);
    if (!item) return;
    const extraId = document.getElementById('mv-timer-target-extra')?.value || '';
    PlayTimer.start(item.id, extraId);
  },
  onTimerTargetChange(extraId) {
    const active = getActiveTimerForWork(modalState.itemId);
    if (active) PlayTimer.setTargetExtra(extraId);
  },
  async saveManualHours(rawHours) {
    const item = getWorkById(modalState.itemId);
    if (!item) return;
    const h = Math.max(0, parseFloat(String(rawHours || '0').replace(',', '.')) || 0);
    item.manualMinutes = Math.round(h * 60);
    await saveStateToDB();
    renderWorkModal();
    window.App?.refreshCurrentView?.();
    showToast('Horas previas actualizadas');
  },
  toggleManualSessionBox() {
    modalState.manualSessionBoxOpen = !modalState.manualSessionBoxOpen;
    renderWorkModal();
  },
  async addManualSession() {
    const item = getWorkById(modalState.itemId);
    if (!item) return;
    const h = Math.max(0, parseInt(document.getElementById('mv-ms-hours')?.value || '0', 10) || 0);
    const m = Math.max(0, parseInt(document.getElementById('mv-ms-mins')?.value || '0', 10) || 0);
    const totalMins = h * 60 + m;
    if (totalMins <= 0) {
      showToast('Ingresa al menos 1 minuto.', 'info');
      return;
    }
    const dateVal = document.getElementById('mv-ms-date')?.value || new Date().toISOString().slice(0, 10);
    const extraId = document.getElementById('mv-ms-extra')?.value || '';
    const note = (document.getElementById('mv-ms-note')?.value || '').trim();

    item.sessions.unshift({
      id: uid('ses'),
      date: dateVal,
      durationMinutes: totalMins,
      extraId,
      note,
      createdAt: Date.now()
    });
    modalState.manualSessionBoxOpen = false;
    await saveStateToDB();
    renderWorkModal();
    window.App?.refreshCurrentView?.();
    showToast('Sesión añadida al historial');
  },
  async deleteSession(sesId) {
    const item = getWorkById(modalState.itemId);
    if (!item) return;
    item.sessions = (item.sessions || []).filter((s) => s.id !== sesId);
    await saveStateToDB();
    renderWorkModal();
    window.App?.refreshCurrentView?.();
  },

  // Personajes
  async addChar() {
    const item = getWorkById(modalState.itemId);
    const name = (document.getElementById('mv-new-char-name')?.value || '').trim();
    const role = (document.getElementById('mv-new-char-role')?.value || '').trim();
    if (!item || !name) return;
    const ch = { id: uid('chr'), name, role, avatarIdx: 0, photos: [] };
    item.characters.push(ch);
    modalState.activeCharId = ch.id;
    await saveStateToDB();
    renderWorkModal();
    window.App?.refreshCurrentView?.();
  },
  selectChar(charId) {
    modalState.activeCharId = charId;
    renderWorkModal();
  },
  async uploadCharPhotos(event, charId) {
    const files = Array.from(event.target.files || []);
    const item = getWorkById(modalState.itemId);
    const ch = item?.characters?.find((c) => c.id === charId);
    if (!ch || !files.length) return;
    if (!Array.isArray(ch.photos)) ch.photos = [];
    showToast(`Guardando ${files.length} foto(s)...`, 'info');
    for (const f of files) {
      const b64 = await compressImageFile(f, 720, 0.82);
      ch.photos.push(b64);
    }
    await saveStateToDB();
    renderWorkModal();
    showToast(`${files.length} foto(s) añadidas`);
  },
  async setCharAvatar(charId, idx) {
    const item = getWorkById(modalState.itemId);
    const ch = item?.characters?.find((c) => c.id === charId);
    if (!ch) return;
    ch.avatarIdx = idx;
    await saveStateToDB();
    renderWorkModal();
  },
  async deleteCharPhoto(charId, idx) {
    const item = getWorkById(modalState.itemId);
    const ch = item?.characters?.find((c) => c.id === charId);
    if (!ch || !Array.isArray(ch.photos)) return;
    ch.photos.splice(idx, 1);
    if (ch.avatarIdx >= ch.photos.length) ch.avatarIdx = 0;
    await saveStateToDB();
    renderWorkModal();
  },
  async deleteChar(charId) {
    const item = getWorkById(modalState.itemId);
    if (!item) return;
    item.characters = item.characters.filter((c) => c.id !== charId);
    if (modalState.activeCharId === charId) modalState.activeCharId = item.characters[0]?.id || null;
    await saveStateToDB();
    renderWorkModal();
    window.App?.refreshCurrentView?.();
  },
  openCharGalleryLightbox(charId, idx) {
    const item = getWorkById(modalState.itemId);
    const ch = item?.characters?.find((c) => c.id === charId);
    if (!ch || !Array.isArray(ch.photos) || !ch.photos.length) return;
    openCharLightbox(ch.photos, idx, `${ch.name} — ${item.title}`);
  }
};

window.ShelfWorkModal = ShelfWorkModal;
