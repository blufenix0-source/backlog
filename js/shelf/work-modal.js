import {
  FORMATS,
  STATUS_MAP,
  STATUS_CYCLE,
  MONTHS_ES,
  SEASONS_ES,
  LANGUAGE_PRESETS,
  EXTRA_TIER_ROWS,
  UNIT_PRESETS,
  REPLAY_PRESET_LABELS,
  VAULT_KINDS,
  VAULT_LINK_RELATIONS
} from '../core/config.js';
import {
  appState,
  getWorkById,
  getSeasonByMonth,
  getWorkTotalMinutes,
  getRunTotalMinutes,
  getWorkUnitMeta,
  getDefaultUnitForFormat,
  formatDurationHM,
  formatClockHMS,
  syncFranchiseMirrors,
  ensureVaultStore,
  getVaultEntityById,
  getVaultKindMeta,
  getDefinitiveVersion,
  getEffectiveWorkIdsForEntity,
  syncEntityWorkUnion,
  getVaultEntitiesForWork,
  resolveEntityVisual,
  makeEmptyCombatStats,
  makeEmptyQualityStats
} from '../core/state.js';
import { saveStateToDB } from '../core/db.js';
import {
  getActiveTimerForWork,
  getActiveTimerElapsedMs,
  encodeTimerContextValue,
  parseTimerContextValue,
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
  activeTab: 'info',          // 'info' | 'extras' | 'sessions' | 'replays' | 'vault'
  draftRating: 0,
  extrasViewMode: 'list',     // 'list' | 'tier'
  selectedTierExtraId: null,
  expandedExtraId: null,
  expandedRunId: null,
  draggedExtraId: null,
  manualSessionBoxOpen: false,

  // Estado de la pestaña La Bóveda dentro de la obra
  vaultKindFilter: 'all',
  vaultSelectedEntityId: null,
  vaultNewKind: 'character',
  vaultLinkExistingOpen: false,
  vaultLinkQuery: '',

  lightbox: null
};

export function openDetailsModal(itemId, initialTab = 'info') {
  const item = getWorkById(itemId);
  if (!item) return;

  if (!Array.isArray(item.extras)) item.extras = [];
  if (!Array.isArray(item.sessions)) item.sessions = [];
  if (!Array.isArray(item.playthroughs)) item.playthroughs = [];
  if (!Array.isArray(item.characters)) item.characters = [];

  const normalizedTab = initialTab === 'characters' ? 'vault' : (initialTab || 'info');

  modalState.itemId = item.id;
  modalState.activeTab = normalizedTab;
  modalState.draftRating = Math.max(0, Math.min(10, Math.round(Number(item.rating || 0) * 10) / 10));
  modalState.expandedExtraId = null;
  modalState.expandedRunId = null;
  modalState.selectedTierExtraId = null;
  modalState.manualSessionBoxOpen = false;

  modalState.vaultKindFilter = 'all';
  modalState.vaultLinkExistingOpen = false;
  modalState.vaultLinkQuery = '';
  const workEntities = getVaultEntitiesForWork(item.id);
  modalState.vaultSelectedEntityId = workEntities[0]?.id || null;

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
  const runsCount = (item.playthroughs || []).length;
  const vaultEntitiesCount = getVaultEntitiesForWork(item.id).length;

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

      <!-- 5 Pestañas -->
      <div class="flex items-center gap-1 px-4 sm:px-6 bg-[#14181c] border-b border-white/[0.07] overflow-x-auto mv-no-scrollbar flex-shrink-0">
        <button type="button" onclick="ShelfWorkModal.selectTab('info')"
                class="mv-modal-tab-btn ${modalState.activeTab === 'info' ? 'is-active border-b-[#00e054]' : ''}">
          <i class="fa-solid fa-sliders text-[#00e054]"></i><span>Ficha</span>
        </button>
        <button type="button" onclick="ShelfWorkModal.selectTab('extras')"
                class="mv-modal-tab-btn ${modalState.activeTab === 'extras' ? 'is-active border-b-[#40bcf4]' : ''}">
          <i class="fa-solid fa-layer-group text-[#40bcf4]"></i>
          <span>DLCs / Temp.</span>
          <span class="text-[10px] font-extrabold px-1.5 py-0.5 rounded-full bg-white/10 text-white mv-tabular">${item.extras.length}</span>
        </button>
        <button type="button" onclick="ShelfWorkModal.selectTab('sessions')"
                class="mv-modal-tab-btn ${modalState.activeTab === 'sessions' ? 'is-active border-b-[#fb923c]' : ''}">
          <i class="fa-solid fa-stopwatch ${activeTimer ? 'text-[#00e054] animate-pulse' : 'text-[#fb923c]'}"></i>
          <span>Horas</span>
          <span class="text-[10px] font-extrabold px-1.5 py-0.5 rounded-full bg-white/10 text-white mv-tabular">${formatDurationHM(totalMins, true)}</span>
        </button>
        <button type="button" onclick="ShelfWorkModal.selectTab('replays')"
                class="mv-modal-tab-btn ${modalState.activeTab === 'replays' ? 'is-active border-b-[#c084fc]' : ''}">
          <i class="fa-solid fa-rotate-right text-[#c084fc]"></i>
          <span>Rejugadas</span>
          <span class="text-[10px] font-extrabold px-1.5 py-0.5 rounded-full bg-white/10 text-white mv-tabular">${runsCount}</span>
        </button>
        <button type="button" onclick="ShelfWorkModal.selectTab('vault')"
                class="mv-modal-tab-btn ${modalState.activeTab === 'vault' ? 'is-active border-b-[#feca57]' : ''}">
          <i class="fa-solid fa-vault text-[#feca57]"></i>
          <span>La Bóveda</span>
          <span class="text-[10px] font-extrabold px-1.5 py-0.5 rounded-full bg-white/10 text-white mv-tabular">${vaultEntitiesCount}</span>
        </button>
      </div>

      <!-- Contenido -->
      <div class="flex-1 min-h-0 overflow-y-auto overflow-x-hidden p-4 sm:p-6">
        ${modalState.activeTab === 'info'     ? renderInfoTabHTML(item)     : ''}
        ${modalState.activeTab === 'extras'   ? renderExtrasTabHTML(item)   : ''}
        ${modalState.activeTab === 'sessions' ? renderSessionsTabHTML(item) : ''}
        ${modalState.activeTab === 'replays'  ? renderReplaysTabHTML(item)  : ''}
        ${modalState.activeTab === 'vault'    ? renderWorkVaultTabHTML(item) : ''}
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
            <i class="fa-solid fa-bolt text-[#00e054]"></i><span>Cambios sincronizados automáticamente offline</span>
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
 * BLOQUE INTERACTIVO DE CAPÍTULOS / EPISODIOS + RITMO
 * -------------------------------------------------------------------------- */
function buildUnitCounterPanelInnerHTML(item) {
  const u = getWorkUnitMeta(item);
  const hasKnownPreset = UNIT_PRESETS.some((p) => p.id === u.unitType);

  return `
    <div class="flex flex-wrap items-center justify-between gap-2">
      <label class="text-[10.5px] font-bold uppercase tracking-wider text-[#40bcf4] flex items-center gap-1.5">
        <i class="fa-solid fa-book-bookmark text-[10px]"></i>
        <span>Contador de Avance (${esc(u.unitType)})</span>
      </label>

      ${u.minsPerUnit > 0 ? `
        <span class="text-[10.5px] font-bold text-[#9ab] mv-tabular">
          Ritmo: <strong class="text-white">~${formatDurationHM(u.minsPerUnit, true)}/${esc(u.unitType)}</strong>
          ${u.estRemainingMins > 0 ? ` · Faltan <strong class="text-[#00e054]">~${formatDurationHM(u.estRemainingMins, true)}</strong>` : ''}
        </span>
      ` : u.total > 0 ? `
        <span class="text-[10.5px] font-extrabold text-[#00e054] mv-tabular">${u.pct}%</span>
      ` : `<span class="text-[10px] text-[#6e7d8c]">Deja el total vacío si sigue en emisión</span>`}
    </div>

    <div class="flex flex-wrap sm:flex-nowrap items-center gap-2">
      <select id="detail-unit-type"
              onchange="ShelfWorkModal.onUnitFieldsChanged()"
              class="h-8 px-2 rounded-lg bg-lb-surface border border-white/10 text-white text-xs font-bold focus:outline-none focus:border-[#40bcf4]">
        ${!hasKnownPreset ? `<option value="${esc(u.unitType)}" selected>${esc(u.unitType)}</option>` : ''}
        ${UNIT_PRESETS.map((p) => `<option value="${esc(p.id)}" ${u.unitType === p.id ? 'selected' : ''}>${esc(p.id)}</option>`).join('')}
      </select>

      <div class="flex items-center gap-1 flex-1 min-w-[180px]">
        <button type="button" onclick="ShelfWorkModal.stepUnit(-1)"
                class="w-8 h-8 rounded-lg bg-[#1b2128] hover:bg-[#262f3a] border border-white/10 text-white text-xs font-black flex-shrink-0">−</button>
        <input id="detail-unit-current" type="number" min="0" step="0.5"
               value="${u.current > 0 ? u.current : ''}" placeholder="0"
               onchange="ShelfWorkModal.onUnitFieldsChanged()"
               class="w-full min-w-[54px] h-8 px-2 rounded-lg bg-lb-surface border border-white/10 text-white text-xs font-extrabold text-center mv-tabular focus:outline-none focus:border-[#40bcf4]" />
        <span class="text-xs font-bold text-[#6e7d8c]">/</span>
        <input id="detail-unit-total" type="number" min="0" step="0.5"
               value="${u.total > 0 ? u.total : ''}" placeholder="Total (∞)"
               onchange="ShelfWorkModal.onUnitFieldsChanged()"
               class="w-full min-w-[64px] h-8 px-2 rounded-lg bg-lb-surface border border-white/10 text-white text-xs font-bold text-center mv-tabular focus:outline-none focus:border-[#40bcf4]" />
      </div>

      <div class="flex items-center gap-1 flex-shrink-0">
        <button type="button" onclick="ShelfWorkModal.stepUnit(1)"
                class="h-8 px-2.5 rounded-lg bg-[#40bcf4]/20 hover:bg-[#40bcf4] text-[#7dd3fc] hover:text-black border border-[#40bcf4]/35 text-xs font-black transition-colors">+1</button>
        <button type="button" onclick="ShelfWorkModal.stepUnit(5)"
                class="h-8 px-2 rounded-lg bg-[#1b2128] hover:bg-[#262f3a] border border-white/10 text-[#dce4ec] text-[11px] font-extrabold">+5</button>
      </div>
    </div>

    ${u.total > 0 ? `
      <div class="progress-track">
        <div class="progress-fill" style="width:${u.pct}%;"></div>
      </div>
    ` : ''}
  `;
}

/* --------------------------------------------------------------------------
 * PESTAÑA 1: FICHA Y RESEÑA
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

        <!-- Contador de Capítulos / Episodios con Ritmo -->
        <div id="mv-unit-progress-panel" class="bg-[#14181c] p-3 rounded-xl border border-[#40bcf4]/25 space-y-2">
          ${buildUnitCounterPanelInnerHTML(item)}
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

        <!-- Salida (GOTY + Temporada) y Consumo (Mi Año) -->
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
 * PESTAÑA 3: CRONÓMETRO EN VIVO, RITMO E HISTORIAL DE SESIONES
 * -------------------------------------------------------------------------- */
function renderSessionsTabHTML(item) {
  const sessions = Array.isArray(item.sessions) ? item.sessions : [];
  const extras = Array.isArray(item.extras) ? item.extras : [];
  const runs = Array.isArray(item.playthroughs) ? item.playthroughs : [];
  const activeTimer = getActiveTimerForWork(item.id);
  const elapsedMs = activeTimer ? getActiveTimerElapsedMs() : 0;
  const activeCtx = activeTimer ? encodeTimerContextValue(activeTimer.extraId, activeTimer.runId) : '';

  const totalMins = getWorkTotalMinutes(item);
  const manualHoursVal = item.manualMinutes ? Math.round((item.manualMinutes / 60) * 10) / 10 : '';
  const sessionsSumMins = sessions.reduce((acc, s) => acc + Number(s.durationMinutes || 0), 0);
  const avgSessionMins = sessions.length > 0 ? Math.round(sessionsSumMins / sessions.length) : 0;
  const uMeta = getWorkUnitMeta(item);

  return `
    <div class="space-y-4">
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

          ${(extras.length > 0 || runs.length > 0) ? `
            <div class="flex items-center gap-2 pt-0.5">
              <span class="text-[10.5px] text-[#8c9baa]">Destino:</span>
              <select id="mv-timer-target-ctx"
                      onchange="ShelfWorkModal.onTimerTargetChange(this.value)"
                      class="h-7 px-2 rounded-lg bg-[#0f1318] border border-white/10 text-white text-[11px] font-semibold focus:outline-none max-w-[230px]">
                <option value="">Obra Principal / Base</option>
                ${runs.map((r, i) => `
                  <option value="run::${r.id}" ${activeCtx === `run::${r.id}` ? 'selected' : ''}>↻ Pasada #${i + 1}: ${esc(r.label)}</option>
                `).join('')}
                ${extras.map((ex) => `
                  <option value="extra::${ex.id}" ${activeCtx === `extra::${ex.id}` ? 'selected' : ''}>↳ DLC / Temp: ${esc(ex.name)}</option>
                `).join('')}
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
          <label class="block text-[10px] font-bold uppercase text-[#fb923c] mb-1" title="Horas acumuladas en la obra base antes de usar el cronómetro">
            Horas base previas
          </label>
          <input type="number" min="0" max="9999" step="0.5"
                 value="${manualHoursVal}" placeholder="0.0"
                 onchange="ShelfWorkModal.saveManualHours(this.value)"
                 class="w-full h-7 px-2 rounded-lg bg-[#1b2128] border border-white/10 text-white text-xs font-extrabold mv-tabular focus:outline-none focus:border-[#fb923c]" />
        </div>
      </div>

      ${uMeta.minsPerUnit > 0 ? `
        <div class="px-3.5 py-2.5 rounded-xl bg-[#14181c] border border-[#40bcf4]/25 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span class="text-[#9ab]">
            <i class="fa-solid fa-gauge-high text-[#40bcf4] mr-1.5"></i>
            Ritmo actual: <strong class="text-white mv-tabular">${formatDurationHM(uMeta.minsPerUnit, false)}</strong> por cada <strong>${esc(uMeta.unitType)}</strong> (${uMeta.currentStr}${uMeta.total > 0 ? '/' + uMeta.totalStr : ''})
          </span>
          ${uMeta.estRemainingMins > 0 ? `
            <span class="font-extrabold text-[#00e054] mv-tabular">
              Faltan ~${formatDurationHM(uMeta.estRemainingMins, false)} (${uMeta.remainingStr} ${esc(uMeta.unitType)})
            </span>
          ` : ''}
        </div>
      ` : ''}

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
              ${(extras.length > 0 || runs.length > 0) ? `
                <select id="mv-ms-context" class="h-8 px-2.5 rounded-lg bg-[#181e26] border border-white/10 text-white text-xs max-w-[190px]">
                  <option value="">Obra Base</option>
                  ${runs.map((r, i) => `<option value="run::${r.id}">↻ Pasada #${i + 1}: ${esc(r.label)}</option>`).join('')}
                  ${extras.map((ex) => `<option value="extra::${ex.id}">↳ ${esc(ex.name)}</option>`).join('')}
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
              const runObj = ses.runId ? runs.find((r) => r.id === ses.runId) : null;
              return `
                <div class="px-3 py-2 rounded-xl bg-[#101419] border border-white/[0.06] flex items-center justify-between gap-2.5">
                  <div class="min-w-0 flex-1">
                    <div class="flex flex-wrap items-center gap-2">
                      <span class="text-xs font-black text-[#00e054] mv-tabular">${formatDurationHM(ses.durationMinutes, false)}</span>
                      <span class="text-[10.5px] font-semibold text-[#8c9baa] mv-tabular">${esc(ses.date || '')}</span>
                      ${runObj ? `
                        <span class="px-1.5 py-0.5 rounded bg-[#c084fc]/15 text-[#e9d5ff] text-[9.5px] font-bold">
                          ↻ ${esc(runObj.label)}
                        </span>
                      ` : ''}
                      ${exObj ? `
                        <span class="px-1.5 py-0.5 rounded bg-[#40bcf4]/15 text-[#7dd3fc] text-[9.5px] font-bold">
                          ↳ ${esc(exObj.name)}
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
 * PESTAÑA 4: HISTORIAL DE PASADAS / REJUGADAS
 * -------------------------------------------------------------------------- */
function renderReplaysTabHTML(item) {
  const runs = Array.isArray(item.playthroughs) ? item.playthroughs : [];
  const activeTimer = getActiveTimerForWork(item.id);
  const completedRuns = runs.filter((r) => r.status === 'completed').length;

  return `
    <div class="space-y-3.5">
      <div class="p-3.5 rounded-2xl bg-[#14181f] border border-white/[0.08] flex flex-wrap items-center justify-between gap-2.5">
        <div class="min-w-0">
          <h3 class="text-xs sm:text-sm font-black text-white flex items-center gap-2">
            <i class="fa-solid fa-rotate-right text-[#c084fc]"></i>
            <span>Historial de Pasadas / Rejugadas</span>
          </h3>
          <p class="text-[11px] text-[#8c9baa] mt-0.5">
            Guarda cada vuelta con su propio año, plataforma, edición, idioma, horas y nota sin duplicar la portada. Cada año registrado entra en <strong>Mi Año</strong>.
          </p>
        </div>

        <div class="flex flex-wrap items-center gap-2 flex-shrink-0">
          ${runs.length === 0 ? `
            <button type="button" onclick="ShelfWorkModal.snapshotCurrentAsFirstRun()"
                    class="h-8 px-3 rounded-xl bg-white/[0.07] hover:bg-white/[0.14] border border-white/10 text-white text-xs font-bold flex items-center gap-1.5">
              <i class="fa-solid fa-camera text-[#40bcf4]"></i><span>Archivar actual como Pasada #1</span>
            </button>
          ` : ''}
          <button type="button" onclick="ShelfWorkModal.addPlaythrough()"
                  class="h-8 px-3.5 rounded-xl bg-[#c084fc] hover:brightness-105 text-black text-xs font-extrabold flex items-center gap-1.5 shadow">
            <i class="fa-solid fa-plus"></i><span>+ Nueva Pasada</span>
          </button>
        </div>
      </div>

      ${runs.length === 0 ? `
        <div class="py-10 px-4 rounded-2xl bg-[#14181c]/70 border border-dashed border-white/10 text-center space-y-2.5">
          <div class="w-10 h-10 rounded-full bg-[#c084fc]/15 text-[#c084fc] mx-auto flex items-center justify-center">
            <i class="fa-solid fa-rotate-right"></i>
          </div>
          <p class="text-xs text-[#9ab] max-w-md mx-auto">
            Aún no has registrado pasadas adicionales. Si vas a rejugar o releer <strong>${esc(item.title)}</strong> (por ejemplo en otro idioma, ruta NG+ o consola), puedes archivar tus datos actuales como <strong>Pasada #1</strong> y crear la <strong>Pasada #2</strong>.
          </p>
        </div>
      ` : `
        <div class="flex items-center justify-between text-[11px] text-[#8c9baa] px-1">
          <span>Total: <strong class="text-white mv-tabular">${runs.length}</strong> ${runs.length === 1 ? 'pasada' : 'pasadas'} (${completedRuns} compl.)</span>
          <span>Toca el lápiz para editar idioma, año, horas o nota</span>
        </div>

        <div class="space-y-2.5">
          ${runs.map((run, idx) => {
            const isOpen = modalState.expandedRunId === run.id;
            const stCfg = STATUS_MAP[run.status] || STATUS_MAP.completed;
            const val = Number(run.rating || 0);
            const col = getTrafficColor(val);
            const runTotalMins = getRunTotalMinutes(item, run.id);
            const manualHoursVal = run.manualMinutes ? Math.round((run.manualMinutes / 60) * 10) / 10 : '';
            const sessionMinsOnly = Math.max(0, runTotalMins - Number(run.manualMinutes || 0));
            const isTimingThisRun = Boolean(activeTimer && activeTimer.runId === run.id);
            const metaPills = [run.platform, run.version, run.language].filter(Boolean);
            const mObj = MONTHS_ES.find((m) => m.id === cleanMonth(run.month));

            return `
              <div class="rounded-xl bg-[#14181c] border ${
                isTimingThisRun ? 'border-[#00e054]/60' : isOpen ? 'border-[#c084fc]/55' : 'border-white/[0.08]'
              } overflow-hidden transition-colors">
                <div class="p-3 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5">
                  <div onclick="ShelfWorkModal.toggleExpandRun('${run.id}')" class="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer">
                    <span class="px-2 py-1 rounded-lg bg-[#0d1116] border border-white/10 text-xs font-black text-[#c084fc] mv-tabular flex-shrink-0">
                      #${idx + 1}
                    </span>

                    <div class="min-w-0 flex-1 space-y-1">
                      <div class="flex flex-wrap items-center gap-1.5">
                        <span class="text-xs sm:text-sm font-extrabold text-white truncate">${esc(run.label || `Pasada #${idx + 1}`)}</span>
                        <button type="button"
                                onclick="event.stopPropagation(); ShelfWorkModal.cycleRunStatus('${run.id}')"
                                class="px-1.5 py-0.5 rounded border text-[9.5px] font-bold flex items-center gap-1 ${stCfg.pillCls}">
                          <i class="fa-solid ${stCfg.icon} text-[8px]"></i><span>${esc(stCfg.label)}</span>
                        </button>
                        ${run.year ? `
                          <span class="px-1.5 py-0.5 rounded bg-[#40bcf4]/15 border border-[#40bcf4]/30 text-[#7dd3fc] text-[10px] font-extrabold mv-tabular">
                            📅 ${esc(run.year)}${mObj ? ' · ' + esc(mObj.short) : ''}
                          </span>
                        ` : ''}
                        ${val > 0 ? `
                          <span class="text-[11px] font-black mv-tabular" style="color:${col}">★ ${val.toFixed(1)}</span>
                        ` : ''}
                        ${runTotalMins > 0 ? `
                          <span class="px-1.5 py-0.5 rounded bg-[#fb923c]/15 text-[#fdba74] text-[10px] font-bold mv-tabular">
                            ⏱ ${formatDurationHM(runTotalMins, true)}
                          </span>
                        ` : ''}
                      </div>

                      ${metaPills.length > 0 ? `
                        <div class="text-[10.5px] text-[#9ab] truncate">
                          ${esc(metaPills.join(' · '))}
                        </div>
                      ` : ''}
                      ${(!isOpen && run.notes) ? `
                        <p class="text-[11px] text-[#7c8a99] truncate">${esc(run.notes)}</p>
                      ` : ''}
                    </div>
                  </div>

                  <div class="flex items-center gap-1 flex-shrink-0 ml-auto">
                    ${isTimingThisRun ? `
                      <span class="px-2 py-1 rounded-lg bg-[#00e054]/15 border border-[#00e054]/40 text-[#00e054] text-[10px] font-black">
                        ⏱ Activa
                      </span>
                    ` : `
                      <button type="button" onclick="ShelfWorkModal.startRunTimer('${run.id}')"
                              title="Cronometrar sesión en esta pasada"
                              class="h-7 px-2.5 rounded-lg bg-[#00e054]/15 hover:bg-[#00e054] text-[#00e054] hover:text-black border border-[#00e054]/35 text-[10.5px] font-extrabold transition-colors flex items-center gap-1">
                        <i class="fa-solid fa-play text-[9px]"></i><span class="hidden sm:inline">Cronometrar</span>
                      </button>
                    `}
                    <button type="button" onclick="ShelfWorkModal.moveRun('${run.id}', -1)" ${idx === 0 ? 'disabled' : ''}
                            class="w-7 h-7 rounded-lg bg-white/[0.04] hover:bg-white/[0.1] disabled:opacity-30 text-[#9ab] hover:text-white text-[10px]">▲</button>
                    <button type="button" onclick="ShelfWorkModal.moveRun('${run.id}', 1)" ${idx === runs.length - 1 ? 'disabled' : ''}
                            class="w-7 h-7 rounded-lg bg-white/[0.04] hover:bg-white/[0.1] disabled:opacity-30 text-[#9ab] hover:text-white text-[10px]">▼</button>
                    <button type="button" onclick="ShelfWorkModal.toggleExpandRun('${run.id}')"
                            class="w-7 h-7 rounded-lg bg-white/[0.07] hover:bg-white/[0.15] text-white text-[10px]">
                      <i class="fa-solid ${isOpen ? 'fa-chevron-up' : 'fa-pen'}"></i>
                    </button>
                  </div>
                </div>

                ${isOpen ? `
                  <div class="p-3.5 border-t border-white/[0.07] bg-[#0f1318] space-y-3">
                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label class="block text-[10px] font-bold uppercase text-[#8c9baa] mb-1">Etiqueta / Motivo de la Pasada</label>
                        <input type="text" list="mv-replay-presets" value="${esc(run.label)}"
                               onchange="ShelfWorkModal.updateRunField('${run.id}', 'label', this.value)"
                               placeholder="Ej: NG+, Ruta Femenina, Voces JP..."
                               class="w-full h-8 px-2.5 rounded-lg bg-[#1b2128] border border-white/10 text-white text-xs font-bold focus:outline-none focus:border-[#c084fc]" />
                        <datalist id="mv-replay-presets">
                          ${REPLAY_PRESET_LABELS.map((lbl) => `<option value="${esc(lbl)}"></option>`).join('')}
                        </datalist>
                      </div>

                      <div>
                        <div class="flex items-center justify-between mb-1">
                          <label class="text-[10px] font-bold uppercase text-[#8c9baa]">Nota de esta pasada (0 – 10)</label>
                          <span id="mv-run-rate-lbl-${run.id}" class="text-[11px] font-extrabold mv-tabular" style="color:${col}">
                            ${val > 0 ? `${val.toFixed(1)} / 10` : 'Sin nota propia'}
                          </span>
                        </div>
                        <div class="flex items-center gap-2">
                          <input type="range" min="0" max="10" step="0.1" value="${val}" style="accent-color:${col}"
                                 oninput="ShelfWorkModal.previewRunRate('${run.id}', this)"
                                 onchange="ShelfWorkModal.updateRunField('${run.id}', 'rating', parseFloat(this.value))"
                                 class="flex-1 h-1.5 cursor-pointer" />
                          <input type="number" min="0" max="10" step="0.1" value="${val > 0 ? val.toFixed(1) : ''}" placeholder="0.0"
                                 onchange="ShelfWorkModal.updateRunField('${run.id}', 'rating', Math.max(0, Math.min(10, parseFloat(this.value) || 0)))"
                                 class="w-14 h-7 px-1.5 rounded-lg bg-[#1b2128] border border-white/10 text-white text-xs font-bold text-center mv-tabular focus:outline-none" />
                        </div>
                      </div>
                    </div>

                    <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      <div>
                        <label class="block text-[10px] font-bold uppercase text-[#40bcf4] mb-1">Año (Mi Año)</label>
                        <input type="number" min="1900" max="2100" value="${esc(run.year || '')}" placeholder="2027"
                               onchange="ShelfWorkModal.updateRunField('${run.id}', 'year', this.value)"
                               class="w-full h-8 px-2.5 rounded-lg bg-[#1b2128] border border-white/10 text-white text-xs font-bold mv-tabular focus:outline-none focus:border-[#40bcf4]" />
                      </div>
                      <div>
                        <label class="block text-[10px] font-bold uppercase text-[#40bcf4] mb-1">Mes Consumo</label>
                        <select onchange="ShelfWorkModal.updateRunField('${run.id}', 'month', this.value)"
                                class="w-full h-8 px-2 rounded-lg bg-[#1b2128] border border-white/10 text-white text-xs font-semibold focus:outline-none">
                          <option value="">Opcional</option>
                          ${MONTHS_ES.map((m) => `<option value="${m.id}" ${run.month === m.id ? 'selected' : ''}>${m.short} - ${m.name}</option>`).join('')}
                        </select>
                      </div>
                      <div>
                        <label class="block text-[10px] font-bold uppercase text-[#fb923c] mb-1">Horas manuales</label>
                        <input type="number" min="0" max="9999" step="0.5" value="${manualHoursVal}" placeholder="0.0"
                               onchange="ShelfWorkModal.updateRunHours('${run.id}', this.value)"
                               class="w-full h-8 px-2.5 rounded-lg bg-[#1b2128] border border-white/10 text-white text-xs font-bold mv-tabular focus:outline-none focus:border-[#fb923c]" />
                      </div>
                      <div>
                        <label class="block text-[10px] font-bold uppercase text-[#8c9baa] mb-1">Por Cronómetro</label>
                        <div class="h-8 px-2.5 rounded-lg bg-[#14181f] border border-white/[0.06] flex items-center text-xs font-bold text-[#00e054] mv-tabular">
                          ${sessionMinsOnly > 0 ? `+${formatDurationHM(sessionMinsOnly, false)}` : '0m'}
                        </div>
                      </div>
                    </div>

                    <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <div>
                        <label class="block text-[10px] font-bold uppercase text-[#8c9baa] mb-1">Plataforma</label>
                        <input type="text" list="detail-platform-list" value="${esc(run.platform || '')}" placeholder="Steam, PS2, Switch..."
                               onchange="ShelfWorkModal.updateRunField('${run.id}', 'platform', this.value)"
                               class="w-full h-8 px-2.5 rounded-lg bg-[#1b2128] border border-white/10 text-white text-xs font-semibold focus:outline-none" />
                      </div>
                      <div>
                        <label class="block text-[10px] font-bold uppercase text-[#8c9baa] mb-1">Versión / Edición</label>
                        <input type="text" list="detail-version-list" value="${esc(run.version || '')}" placeholder="FES, Portable, Reload..."
                               onchange="ShelfWorkModal.updateRunField('${run.id}', 'version', this.value)"
                               class="w-full h-8 px-2.5 rounded-lg bg-[#1b2128] border border-white/10 text-white text-xs font-semibold focus:outline-none" />
                      </div>
                      <div>
                        <label class="block text-[10px] font-bold uppercase text-lb-blue mb-1">Idioma / Voces</label>
                        <input type="text" list="detail-language-list" value="${esc(run.language || '')}" placeholder="Japonés, Voces JP..."
                               onchange="ShelfWorkModal.updateRunField('${run.id}', 'language', this.value)"
                               class="w-full h-8 px-2.5 rounded-lg bg-[#1b2128] border border-white/10 text-white text-xs font-semibold focus:outline-none" />
                      </div>
                    </div>

                    <textarea rows="2" placeholder="Notas de esta pasada (equipo usado, dificultad, ruta, comentarios del doblaje)..."
                              onchange="ShelfWorkModal.updateRunField('${run.id}', 'notes', this.value)"
                              class="w-full p-2.5 rounded-lg bg-[#1b2128] border border-white/10 text-white text-xs focus:outline-none resize-none">${esc(run.notes || '')}</textarea>

                    <div class="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <button type="button" onclick="ShelfWorkModal.applyRunToMainFicha('${run.id}')"
                              class="px-2.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-[#dce4ec] text-[11px] font-semibold">
                        <i class="fa-solid fa-arrow-up-from-bracket text-[#40bcf4] mr-1"></i>Copiar plataforma/idioma/nota a ficha principal
                      </button>
                      <button type="button" onclick="ShelfWorkModal.deleteRun('${run.id}')"
                              class="px-2.5 py-1.5 rounded-lg bg-red-500/15 hover:bg-red-500/30 text-red-300 text-[11px] font-semibold">
                        <i class="fa-solid fa-trash-can mr-1"></i>Eliminar pasada
                      </button>
                    </div>
                  </div>
                ` : ''}
              </div>
            `;
          }).join('')}
        </div>
      `}
    </div>
  `;
}

/* --------------------------------------------------------------------------
 * PESTAÑA 5: LA BÓVEDA ANCLADA A ESTA OBRA (SINCRONIZACIÓN BIDIRECCIONAL)
 * -------------------------------------------------------------------------- */
function renderWorkVaultTabHTML(item) {
  const store = ensureVaultStore();
  const workEntities = getVaultEntitiesForWork(item.id);

  const kindCounts = { all: workEntities.length };
  VAULT_KINDS.forEach((k) => { kindCounts[k.id] = 0; });
  workEntities.forEach((e) => {
    if (kindCounts[e.kind] !== undefined) kindCounts[e.kind]++;
  });

  const filtered = modalState.vaultKindFilter === 'all'
    ? workEntities
    : workEntities.filter((e) => e.kind === modalState.vaultKindFilter);

  const activeEntity = filtered.find((e) => e.id === modalState.vaultSelectedEntityId)
    || workEntities.find((e) => e.id === modalState.vaultSelectedEntityId)
    || filtered[0]
    || null;
  if (activeEntity) modalState.vaultSelectedEntityId = activeEntity.id;

  // Usuarios/Portadores potenciales en esta obra para vincular rápido al crear arma/habilidad/mecha
  const workBearers = workEntities.filter((e) => ['character', 'bestiary', 'mecha'].includes(e.kind));
  const workSystems = store.entities.filter((e) => e.kind === 'system');

  // Candidatos externos para el panel "Traer existente de La Bóveda"
  const anchoredIdSet = new Set(workEntities.map((e) => e.id));
  const lq = modalState.vaultLinkQuery.trim().toLowerCase();
  const externalCandidates = modalState.vaultLinkExistingOpen
    ? store.entities
        .filter((e) => !anchoredIdSet.has(e.id))
        .filter((e) => !lq || `${e.name} ${e.alias || ''}`.toLowerCase().includes(lq))
        .slice(0, 24)
    : [];

  return `
    <div class="space-y-3.5">
      <!-- Alta Rápida Anclada Automáticamente a esta Obra -->
      <div class="bg-[#14181f] border border-white/[0.08] rounded-2xl p-3.5 space-y-2.5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <span class="text-[11px] font-extrabold uppercase tracking-wider text-[#feca57] flex items-center gap-1.5">
            <i class="fa-solid fa-anchor text-[#00e054]"></i>
            <span>Crear en La Bóveda (Hereda "${esc(item.title)}" automáticamente)</span>
          </span>

          <button type="button" onclick="ShelfWorkModal.toggleVaultLinkExisting()"
                  class="px-2.5 py-1 rounded-lg border text-[11px] font-bold transition-colors flex items-center gap-1.5 ${
                    modalState.vaultLinkExistingOpen
                      ? 'bg-[#40bcf4] text-black border-[#40bcf4]'
                      : 'bg-white/[0.05] hover:bg-white/[0.12] text-[#dce4ec] border-white/10'
                  }">
            <i class="fa-solid fa-link text-[10px]"></i>
            <span>${modalState.vaultLinkExistingOpen ? 'Cerrar buscador' : 'Traer existente de Bóveda'}</span>
          </button>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-12 gap-2">
          <div class="sm:col-span-3">
            <select id="mv-wv-new-kind"
                    onchange="ShelfWorkModal.onChangeNewVaultKind(this.value)"
                    class="w-full h-9 px-2.5 rounded-xl bg-[#0e1217] border border-white/10 text-white text-xs font-extrabold focus:outline-none focus:border-[#feca57]">
              ${VAULT_KINDS.map((k) => `<option value="${k.id}" ${modalState.vaultNewKind === k.id ? 'selected' : ''}>${esc(k.singular)}</option>`).join('')}
            </select>
          </div>

          <div class="sm:col-span-4">
            <input id="mv-wv-new-name" type="text"
                   placeholder="Nombre (ej: Personaje, Arma, Habilidad...)"
                   onkeydown="if(event.key==='Enter'){ event.preventDefault(); ShelfWorkModal.quickCreateVaultEntity(); }"
                   class="w-full h-9 px-3 rounded-xl bg-[#0e1217] border border-white/10 text-white text-xs font-bold placeholder:text-[#6e7d8c] focus:outline-none focus:border-[#00e054]" />
          </div>

          <div class="sm:col-span-3">
            ${(workBearers.length > 0 && modalState.vaultNewKind !== 'system') ? `
              <select id="mv-wv-new-bearer"
                      class="w-full h-9 px-2.5 rounded-xl bg-[#0e1217] border border-white/10 text-[#7dd3fc] text-xs font-semibold focus:outline-none">
                <option value="">Usuario / Portador (Opc.)</option>
                ${workBearers.map((b) => `<option value="${b.id}">↳ ${esc(b.name)}</option>`).join('')}
              </select>
            ` : `
              <input id="mv-wv-new-alias" type="text"
                     placeholder="Rol o alias (opc.)"
                     onkeydown="if(event.key==='Enter'){ event.preventDefault(); ShelfWorkModal.quickCreateVaultEntity(); }"
                     class="w-full h-9 px-3 rounded-xl bg-[#0e1217] border border-white/10 text-white text-xs placeholder:text-[#6e7d8c] focus:outline-none" />
            `}
          </div>

          <div class="sm:col-span-2">
            <button type="button" onclick="ShelfWorkModal.quickCreateVaultEntity()"
                    class="w-full h-9 px-3 rounded-xl bg-[#feca57] hover:brightness-105 text-black font-extrabold text-xs flex items-center justify-center gap-1.5 shadow">
              <i class="fa-solid fa-plus"></i><span>Añadir</span>
            </button>
          </div>
        </div>

        ${(modalState.vaultNewKind === 'ability' && workSystems.length > 0) ? `
          <div class="flex items-center gap-2 pt-0.5">
            <span class="text-[10.5px] font-bold text-[#c084fc]">Sistema padre (opc.):</span>
            <select id="mv-wv-new-system"
                    class="h-7 px-2.5 rounded-lg bg-[#0e1217] border border-white/10 text-white text-[11px] font-semibold focus:outline-none">
              <option value="">Independiente</option>
              ${workSystems.map((s) => `<option value="${s.id}">⚛ ${esc(s.name)}</option>`).join('')}
            </select>
          </div>
        ` : ''}
      </div>

      <!-- Panel Desplegable: Traer Ficha Existente de Otra Obra / Saga -->
      ${modalState.vaultLinkExistingOpen ? `
        <div class="bg-[#11161d] border border-[#40bcf4]/40 rounded-2xl p-3.5 space-y-2.5">
          <div class="flex items-center justify-between gap-2">
            <span class="text-xs font-extrabold text-[#7dd3fc]">Anclar entrada existente de La Bóveda a "${esc(item.title)}"</span>
          </div>
          <input id="mv-wv-link-q" type="text" value="${esc(modalState.vaultLinkQuery)}"
                 oninput="ShelfWorkModal.setVaultLinkQuery(this.value)"
                 placeholder="Buscar personaje, arma, sistema o habilidad de otras entregas..."
                 class="w-full h-8 px-3 rounded-xl bg-[#0b0e13] border border-white/10 text-white text-xs focus:outline-none focus:border-[#40bcf4]" />

          ${externalCandidates.length === 0 ? `
            <p class="text-xs text-[#7c8a99] py-2">No hay otras entradas fuera de esta obra que coincidan.</p>
          ` : `
            <div class="space-y-1.5 max-h-48 overflow-y-auto pr-1">
              ${externalCandidates.map((cand) => {
                const km = getVaultKindMeta(cand.kind);
                return `
                  <div class="p-2 rounded-xl bg-[#161c24] border border-white/[0.06] flex flex-wrap items-center justify-between gap-2">
                    <div class="flex items-center gap-2 min-w-0">
                      <span class="px-1.5 py-0.5 rounded bg-black/45 text-[9.5px] font-black uppercase" style="color:${km.color}">${esc(km.short)}</span>
                      <span class="text-xs font-bold text-white truncate">${esc(cand.name)}</span>
                    </div>
                    <div class="flex items-center gap-1.5 flex-shrink-0">
                      <button type="button" onclick="ShelfWorkModal.anchorExistingVaultEntity('${cand.id}', 'same')"
                              class="px-2.5 py-1 rounded-lg bg-white/[0.08] hover:bg-[#00e054] text-white hover:text-black text-[10.5px] font-extrabold transition-colors">
                        + Misma versión
                      </button>
                      <button type="button" onclick="ShelfWorkModal.anchorExistingVaultEntity('${cand.id}', 'new_ver')"
                              class="px-2.5 py-1 rounded-lg bg-[#40bcf4]/20 hover:bg-[#40bcf4] text-[#7dd3fc] hover:text-black text-[10.5px] font-extrabold transition-colors">
                        + Nueva versión aquí
                      </button>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          `}
        </div>
      ` : ''}

      <!-- Filtro por los 6 Pilares dentro de la Obra -->
      ${workEntities.length > 0 ? `
        <div class="flex items-center gap-1.5 overflow-x-auto mv-no-scrollbar pb-0.5">
          <button type="button" onclick="ShelfWorkModal.setVaultKindFilter('all')"
                  class="flex-shrink-0 px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold border ${
                    modalState.vaultKindFilter === 'all'
                      ? 'bg-[#262f3a] text-white border-white/25'
                      : 'bg-[#14181c] text-[#8c9baa] hover:text-white border-white/[0.06]'
                  }">
            Todos (${kindCounts.all})
          </button>
          ${VAULT_KINDS.map((k) => {
            if (!kindCounts[k.id]) return '';
            const isAct = modalState.vaultKindFilter === k.id;
            return `
              <button type="button" onclick="ShelfWorkModal.setVaultKindFilter('${k.id}')"
                      class="flex-shrink-0 px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold border flex items-center gap-1.5 ${
                        isAct
                          ? 'bg-[#262f3a] text-white border-white/25'
                          : 'bg-[#14181c] text-[#8c9baa] hover:text-white border-white/[0.06]'
                      }">
                <i class="fa-solid ${k.icon} text-[10px]" style="color:${k.color}"></i>
                <span>${esc(k.name)}</span>
                <span class="text-[10px] opacity-80 mv-tabular">${kindCounts[k.id]}</span>
              </button>
            `;
          }).join('')}
        </div>
      ` : ''}

      ${filtered.length === 0 ? `
        <div class="text-center py-8 px-3 rounded-xl bg-[#14181c]/70 border border-dashed border-white/10 text-xs text-[#8c9baa]">
          Aún no hay entradas de La Bóveda registradas en <strong>${esc(item.title)}</strong>. Añade personajes, criaturas, mechas, armas, sistemas o habilidades arriba.
        </div>
      ` : `
        <!-- Cuadrícula de Entradas de esta Obra -->
        <div class="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-2.5">
          ${filtered.map((ent) => {
            const km = getVaultKindMeta(ent.kind);
            const workVer = (ent.versions || []).find((v) => (v.workIds || []).includes(item.id)) || getDefinitiveVersion(ent);
            const vis = resolveEntityVisual(ent, { versionId: workVer?.id || null });
            const isSel = activeEntity && ent.id === activeEntity.id;
            const linksCnt = store.links.filter((l) => l.sourceId === ent.id || l.targetId === ent.id).length;

            return `
              <div onclick="ShelfWorkModal.selectWorkVaultEntity('${ent.id}')"
                   class="bg-[#14181c] border ${isSel ? 'border-[#feca57] ring-2 ring-[#feca57]/25' : 'border-white/[0.08] hover:border-white/25'} rounded-xl overflow-hidden cursor-pointer flex flex-col transition-all group">
                <div class="relative aspect-[4/5] bg-[#0f1318] overflow-hidden flex items-center justify-center">
                  ${vis.coverData
                    ? `<img src="${vis.coverData}" class="w-full h-full object-cover ${vis.inherited ? 'opacity-80' : ''} group-hover:scale-105 transition-transform duration-300" />`
                    : `<i class="fa-solid ${km.icon} text-2xl opacity-40" style="color:${km.color}"></i>`}
                  <span class="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/80 text-[8.5px] font-black uppercase" style="color:${km.color}">
                    ${esc(km.short)}
                  </span>
                  ${linksCnt > 0 ? `
                    <span class="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded-full bg-black/80 text-[#7dd3fc] border border-white/10 text-[8px] font-extrabold">
                      <i class="fa-solid fa-link text-[7px] mr-0.5"></i>${linksCnt}
                    </span>
                  ` : ''}
                </div>
                <div class="p-2">
                  <div class="text-[11px] font-extrabold text-white truncate leading-tight">${esc(ent.name)}</div>
                  <div class="text-[9.5px] text-[#8c9baa] truncate mt-0.5">
                    ${esc(ent.versions.length > 1 && workVer ? `Ver: ${workVer.name}` : (ent.alias || km.singular))}
                  </div>
                </div>
              </div>
            `;
          }).join('')}
        </div>

        ${activeEntity ? renderSelectedWorkVaultEntityDetailHTML(item, activeEntity, store) : ''}
      `}
    </div>
  `;
}

function renderSelectedWorkVaultEntityDetailHTML(item, ent, store) {
  const km = getVaultKindMeta(ent.kind);
  const workVer = (ent.versions || []).find((v) => (v.workIds || []).includes(item.id)) || getDefinitiveVersion(ent);
  const photos = Array.isArray(workVer?.photos) ? workVer.photos : [];
  const avIdx = (workVer && workVer.avatarIdx >= 0 && workVer.avatarIdx < photos.length) ? workVer.avatarIdx : 0;
  const vis = resolveEntityVisual(ent, { versionId: workVer?.id || null });

  const relatedLinks = store.links.filter((l) => l.sourceId === ent.id || l.targetId === ent.id);
  const allAnchoredWorks = getEffectiveWorkIdsForEntity(ent);
  const canJustUnlink = allAnchoredWorks.length > 1 || (ent.franchiseIds || []).length > 0;

  return `
    <div class="bg-[#14181c] border border-white/[0.09] rounded-2xl p-3.5 space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-white/[0.06]">
        <div class="flex items-center gap-2.5 min-w-0">
          <div class="w-11 h-14 rounded-xl overflow-hidden bg-[#1f252c] border border-white/15 flex items-center justify-center flex-shrink-0">
            ${vis.coverData
              ? `<img src="${vis.coverData}" class="w-full h-full object-cover" />`
              : `<i class="fa-solid ${km.icon}" style="color:${km.color}"></i>`}
          </div>
          <div class="min-w-0">
            <div class="flex items-center gap-1.5 flex-wrap">
              <span class="text-[9.5px] font-black uppercase px-1.5 py-0.5 rounded bg-black/50" style="color:${km.color}">${esc(km.singular)}</span>
              ${workVer ? `<span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-white/[0.06] text-[#cbd5e1]">Versión: ${esc(workVer.name)}</span>` : ''}
            </div>
            <h4 class="text-sm font-extrabold text-white truncate mt-0.5">${esc(ent.name)}</h4>
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-1.5">
          <button type="button" onclick="ShelfWorkModal.openFullVaultProfile('${ent.id}')"
                  class="h-8 px-3 rounded-lg bg-[#feca57] hover:brightness-105 text-black font-extrabold text-[11px] flex items-center gap-1.5 shadow">
            <i class="fa-solid fa-up-right-from-square text-[10px]"></i><span>Perfil Maestro</span>
          </button>

          ${workVer ? `
            <label class="cursor-pointer h-8 px-3 rounded-lg bg-[#40bcf4] hover:opacity-95 text-black font-extrabold text-[11px] flex items-center gap-1.5">
              <i class="fa-solid fa-cloud-arrow-up"></i><span>Subir fotos</span>
              <input type="file" accept="image/*" multiple onchange="ShelfWorkModal.uploadVaultEntityPhotos(event, '${ent.id}', '${workVer.id}')" class="hidden" />
            </label>
          ` : ''}

          <button type="button" onclick="ShelfWorkModal.unlinkOrDeleteVaultEntity('${ent.id}')"
                  title="${canJustUnlink ? 'Desvincular de esta obra' : 'Eliminar de La Bóveda'}"
                  class="h-8 px-2.5 rounded-lg bg-red-500/15 hover:bg-red-500/30 text-red-300 text-xs border border-red-500/25">
            <i class="fa-solid ${canJustUnlink ? 'fa-link-slash' : 'fa-trash-can'}"></i>
          </button>
        </div>
      </div>

      ${relatedLinks.length > 0 ? `
        <div class="flex flex-wrap items-center gap-1.5">
          <span class="text-[10px] font-bold uppercase text-[#8c9baa] mr-1">Vínculos:</span>
          ${relatedLinks.map((lk) => {
            const otherId = lk.sourceId === ent.id ? lk.targetId : lk.sourceId;
            const other = getVaultEntityById(otherId);
            if (!other) return '';
            const okm = getVaultKindMeta(other.kind);
            return `
              <button type="button" onclick="ShelfWorkModal.openFullVaultProfile('${other.id}')"
                      class="px-2 py-0.5 rounded-lg bg-[#1b222c] hover:bg-[#252f3d] border border-white/10 text-[10.5px] font-bold text-white flex items-center gap-1.5">
                <i class="fa-solid ${okm.icon} text-[9px]" style="color:${okm.color}"></i>
                <span>${esc(other.name)}</span>
                <span class="text-[9.5px] text-[#8c9baa]">(${esc(lk.relation)})</span>
              </button>
            `;
          }).join('')}
        </div>
      ` : ''}

      ${photos.length === 0 ? `
        <div class="py-4 text-center text-xs text-[#7c8a99]">
          Sin fotos propias en esta versión (${vis.coverData ? `usando imagen heredada de ${esc(vis.sourceLabel)}` : 'sin imagen'}). Pulsa <strong>Subir fotos</strong> o abre su <strong>Perfil Maestro</strong> para editar formas, técnicas y combate.
        </div>
      ` : `
        <div class="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-2">
          ${photos.map((src, idx) => `
            <div onclick="ShelfWorkModal.openVaultGalleryLightbox('${ent.id}', '${workVer.id}', ${idx})"
                 class="group relative aspect-square rounded-lg overflow-hidden border ${idx === avIdx ? 'border-[#feca57]' : 'border-white/15'} bg-[#1f252c] cursor-pointer">
              <img src="${src}" class="w-full h-full object-cover group-hover:scale-105 transition-transform" />
              ${idx === avIdx ? `<span class="absolute top-1 left-1 px-1.5 py-0.5 rounded bg-black/80 text-[#feca57] text-[9px] font-extrabold">Avatar</span>` : ''}
              <div class="absolute inset-x-0 bottom-0 p-1 bg-gradient-to-t from-black/85 to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-between" onclick="event.stopPropagation()">
                <button type="button" onclick="ShelfWorkModal.setVaultEntityAvatar('${ent.id}', '${workVer.id}', ${idx})" title="Usar como avatar"
                        class="px-1.5 py-0.5 rounded bg-black/75 hover:bg-[#feca57] hover:text-black text-white text-[9px] font-bold">★</button>
                <button type="button" onclick="ShelfWorkModal.deleteVaultEntityPhoto('${ent.id}', '${workVer.id}', ${idx})" title="Eliminar foto"
                        class="px-1.5 py-0.5 rounded bg-black/75 hover:bg-red-500 text-white text-[9px] font-bold">✕</button>
              </div>
            </div>
          `).join('')}
        </div>
      `}
    </div>
  `;
}

/* --------------------------------------------------------------------------
 * VISOR LIGHTBOX GLOBAL
 * -------------------------------------------------------------------------- */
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

/* --------------------------------------------------------------------------
 * CONTROLADOR PÚBLICO DEL MODAL DE OBRA
 * -------------------------------------------------------------------------- */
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
    modalState.activeTab = tabName === 'characters' ? 'vault' : tabName;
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

  // Contador de Capítulos / Episodios en Ficha
  async onUnitFieldsChanged() {
    const item = getWorkById(modalState.itemId);
    if (!item) return;
    const typeEl = document.getElementById('detail-unit-type');
    const curEl = document.getElementById('detail-unit-current');
    const totEl = document.getElementById('detail-unit-total');

    item.unitType = (typeEl?.value || '').trim() || getDefaultUnitForFormat(item.format);
    item.unitCurrent = Math.max(0, Math.round((parseFloat(curEl?.value || '0') || 0) * 10) / 10);
    item.unitTotal = Math.max(0, Math.round((parseFloat(totEl?.value || '0') || 0) * 10) / 10);

    const panel = document.getElementById('mv-unit-progress-panel');
    if (panel) panel.innerHTML = buildUnitCounterPanelInnerHTML(item);

    await saveStateToDB();
    window.App?.refreshCurrentView?.();
  },

  async stepUnit(delta) {
    const item = getWorkById(modalState.itemId);
    if (!item) return;

    const typeEl = document.getElementById('detail-unit-type');
    const curEl = document.getElementById('detail-unit-current');
    const totEl = document.getElementById('detail-unit-total');

    const unitType = (typeEl?.value || item.unitType || getDefaultUnitForFormat(item.format)).trim();
    const prevCur = curEl ? (parseFloat(curEl.value || '0') || 0) : Number(item.unitCurrent || 0);
    const total = totEl ? Math.max(0, parseFloat(totEl.value || '0') || 0) : Number(item.unitTotal || 0);

    let nextCur = Math.max(0, Math.round((prevCur + delta) * 10) / 10);
    if (total > 0 && nextCur > total) nextCur = total;

    item.unitType = unitType;
    item.unitTotal = Math.round(total * 10) / 10;
    item.unitCurrent = nextCur;

    const statusSel = document.getElementById('detail-status-select');
    if (item.unitTotal > 0 && nextCur >= item.unitTotal && prevCur < item.unitTotal) {
      item.status = 'completed';
      if (statusSel) statusSel.value = 'completed';
      showToast(`¡Meta alcanzada! (${nextCur}/${item.unitTotal} ${unitType})`);
    } else if (nextCur > 0 && item.status === 'backlog') {
      item.status = 'playing';
      if (statusSel) statusSel.value = 'playing';
    }

    const panel = document.getElementById('mv-unit-progress-panel');
    if (panel) panel.innerHTML = buildUnitCounterPanelInnerHTML(item);

    await saveStateToDB();
    window.App?.refreshCurrentView?.();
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

    const typeEl = document.getElementById('detail-unit-type');
    const curEl = document.getElementById('detail-unit-current');
    const totEl = document.getElementById('detail-unit-total');
    if (typeEl) item.unitType = typeEl.value || getDefaultUnitForFormat(item.format);
    if (curEl) item.unitCurrent = Math.max(0, Math.round((parseFloat(curEl.value || '0') || 0) * 10) / 10);
    if (totEl) item.unitTotal = Math.max(0, Math.round((parseFloat(totEl.value || '0') || 0) * 10) / 10);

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

        const vStore = ensureVaultStore();
        vStore.entities.forEach((ent) => {
          ent.workIds = (ent.workIds || []).filter((id) => id !== removeId);
          (ent.versions || []).forEach((v) => {
            v.workIds = (v.workIds || []).filter((id) => id !== removeId);
          });
        });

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
      coverData: '',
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
    if (appState.settings?.activeTimer?.extraId === extId) {
      appState.settings.activeTimer.extraId = '';
      PlayTimer.refreshBar();
    }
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
    const rawCtx = document.getElementById('mv-timer-target-ctx')?.value || '';
    const { extraId, runId } = parseTimerContextValue(rawCtx);
    PlayTimer.start(item.id, extraId, runId);
  },
  onTimerTargetChange(encodedVal) {
    const active = getActiveTimerForWork(modalState.itemId);
    if (active) PlayTimer.setTargetContext(encodedVal);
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
    const rawCtx = document.getElementById('mv-ms-context')?.value || '';
    const { extraId, runId } = parseTimerContextValue(rawCtx);
    const note = (document.getElementById('mv-ms-note')?.value || '').trim();

    item.sessions.unshift({
      id: uid('ses'),
      date: dateVal,
      durationMinutes: totalMins,
      extraId,
      runId,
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

  // Acciones de Pasadas / Rejugadas
  async snapshotCurrentAsFirstRun() {
    const item = getWorkById(modalState.itemId);
    if (!item) return;
    if (!Array.isArray(item.playthroughs)) item.playthroughs = [];

    const firstRunId = uid('run');
    const transferredManual = Math.max(0, Number(item.manualMinutes || 0));
    item.manualMinutes = 0;

    (item.sessions || []).forEach((s) => {
      if (!s.runId && !s.extraId) s.runId = firstRunId;
    });

    item.playthroughs.push({
      id: firstRunId,
      label: 'Pasada #1 (Original)',
      status: item.status === 'playing' ? 'playing' : 'completed',
      year: cleanYear(item.consumptionYear) || (item.date ? item.date.slice(0, 4) : ''),
      month: cleanMonth(item.consumptionMonth) || (item.date ? cleanMonth(item.date.slice(5, 7)) : ''),
      date: item.date || '',
      platform: item.platform || '',
      version: item.version || '',
      language: item.language || '',
      rating: Number(item.rating || 0),
      manualMinutes: transferredManual,
      notes: item.notes || '',
      createdAt: Date.now()
    });

    modalState.expandedRunId = firstRunId;
    await saveStateToDB();
    renderWorkModal();
    window.App?.refreshCurrentView?.();
    showToast('Datos actuales archivados como Pasada #1');
  },

  async addPlaythrough() {
    const item = getWorkById(modalState.itemId);
    if (!item) return;
    if (!Array.isArray(item.playthroughs)) item.playthroughs = [];

    const nextNum = item.playthroughs.length + 1;
    const now = new Date();
    const curYear = String(now.getFullYear());
    const curMonth = cleanMonth(now.getMonth() + 1);
    const newRun = {
      id: uid('run'),
      label: nextNum === 1 ? 'Pasada #1 (Original)' : `Pasada #${nextNum}`,
      status: 'playing',
      year: curYear,
      month: curMonth,
      date: now.toISOString().slice(0, 10),
      platform: item.platform || '',
      version: item.version || '',
      language: item.language || '',
      rating: 0,
      manualMinutes: 0,
      notes: '',
      createdAt: Date.now()
    };

    item.playthroughs.push(newRun);
    modalState.expandedRunId = newRun.id;
    await saveStateToDB();
    renderWorkModal();
    window.App?.refreshCurrentView?.();
  },

  toggleExpandRun(runId) {
    modalState.expandedRunId = modalState.expandedRunId === runId ? null : runId;
    renderWorkModal();
  },

  async cycleRunStatus(runId) {
    const item = getWorkById(modalState.itemId);
    const run = item?.playthroughs?.find((r) => r.id === runId);
    if (!run) return;
    const cycle = ['playing', 'completed', 'dropped'];
    const idx = cycle.indexOf(run.status);
    run.status = cycle[(idx + 1) % cycle.length];
    await saveStateToDB();
    renderWorkModal();
    window.App?.refreshCurrentView?.();
  },

  previewRunRate(runId, rangeEl) {
    const val = parseFloat(rangeEl.value || '0');
    const col = getTrafficColor(val);
    rangeEl.style.accentColor = col;
    const lbl = document.getElementById(`mv-run-rate-lbl-${runId}`);
    if (lbl) {
      lbl.style.color = col;
      lbl.textContent = val > 0 ? `${val.toFixed(1)} / 10` : 'Sin nota propia';
    }
  },

  async updateRunField(runId, field, value) {
    const item = getWorkById(modalState.itemId);
    const run = item?.playthroughs?.find((r) => r.id === runId);
    if (!run) return;

    if (field === 'rating') {
      run.rating = Math.round((Number(value) || 0) * 10) / 10;
    } else if (field === 'year') {
      const raw = String(value || '').trim();
      const valid = raw ? cleanYear(raw) : '';
      if (raw && !valid) {
        showToast('Usa un año válido de 4 dígitos (ej: 2027).', 'info');
        return;
      }
      run.year = valid;
    } else if (field === 'month') {
      run.month = cleanMonth(value);
    } else {
      run[field] = String(value || '').trim();
    }

    await saveStateToDB();
    renderWorkModal();
    window.App?.refreshCurrentView?.();
  },

  async updateRunHours(runId, rawHours) {
    const item = getWorkById(modalState.itemId);
    const run = item?.playthroughs?.find((r) => r.id === runId);
    if (!run) return;
    const h = Math.max(0, parseFloat(String(rawHours || '0').replace(',', '.')) || 0);
    run.manualMinutes = Math.round(h * 60);
    await saveStateToDB();
    renderWorkModal();
    window.App?.refreshCurrentView?.();
  },

  async moveRun(runId, delta) {
    const item = getWorkById(modalState.itemId);
    if (!item || !Array.isArray(item.playthroughs)) return;
    const idx = item.playthroughs.findIndex((r) => r.id === runId);
    const to = idx + delta;
    if (idx < 0 || to < 0 || to >= item.playthroughs.length) return;
    const [moved] = item.playthroughs.splice(idx, 1);
    item.playthroughs.splice(to, 0, moved);
    await saveStateToDB();
    renderWorkModal();
  },

  startRunTimer(runId) {
    const item = getWorkById(modalState.itemId);
    if (!item) return;
    PlayTimer.start(item.id, '', runId);
  },

  async applyRunToMainFicha(runId) {
    const item = getWorkById(modalState.itemId);
    const run = item?.playthroughs?.find((r) => r.id === runId);
    if (!item || !run) return;

    if (run.platform) item.platform = run.platform;
    if (run.version) item.version = run.version;
    if (run.language) item.language = run.language;
    if (run.year) item.consumptionYear = run.year;
    if (run.month) item.consumptionMonth = run.month;
    if (Number(run.rating || 0) > 0) {
      item.rating = Number(run.rating);
      modalState.draftRating = Number(run.rating);
    }

    await saveStateToDB();
    renderWorkModal();
    window.App?.refreshCurrentView?.();
    showToast('Ficha principal actualizada con los datos de esta pasada');
  },

  async deleteRun(runId) {
    const item = getWorkById(modalState.itemId);
    if (!item || !Array.isArray(item.playthroughs)) return;
    item.playthroughs = item.playthroughs.filter((r) => r.id !== runId);
    (item.sessions || []).forEach((s) => {
      if (s.runId === runId) s.runId = '';
    });
    if (appState.settings?.activeTimer?.runId === runId) {
      appState.settings.activeTimer.runId = '';
      PlayTimer.refreshBar();
    }
    if (modalState.expandedRunId === runId) modalState.expandedRunId = null;
    await saveStateToDB();
    renderWorkModal();
    window.App?.refreshCurrentView?.();
    showToast('Pasada eliminada', 'info');
  },

  /* ------------------------------------------------------------------------
   * ACCIONES DE LA BÓVEDA DESDE LA OBRA (HERENCIA AUTOMÁTICA)
   * ------------------------------------------------------------------------ */
  onChangeNewVaultKind(kindId) {
    const prevName = document.getElementById('mv-wv-new-name')?.value || '';
    modalState.vaultNewKind = kindId;
    renderWorkModal();
    const inp = document.getElementById('mv-wv-new-name');
    if (inp) inp.value = prevName;
  },

  setVaultKindFilter(kindId) {
    modalState.vaultKindFilter = kindId;
    renderWorkModal();
  },

  selectWorkVaultEntity(entityId) {
    modalState.vaultSelectedEntityId = entityId;
    renderWorkModal();
  },

  toggleVaultLinkExisting() {
    modalState.vaultLinkExistingOpen = !modalState.vaultLinkExistingOpen;
    modalState.vaultLinkQuery = '';
    renderWorkModal();
  },

  setVaultLinkQuery(val) {
    modalState.vaultLinkQuery = val || '';
    const pos = document.getElementById('mv-wv-link-q')?.selectionStart || modalState.vaultLinkQuery.length;
    renderWorkModal();
    const inp = document.getElementById('mv-wv-link-q');
    if (inp) { inp.focus(); inp.setSelectionRange(pos, pos); }
  },

  async quickCreateVaultEntity() {
    const item = getWorkById(modalState.itemId);
    const name = (document.getElementById('mv-wv-new-name')?.value || '').trim();
    if (!item || !name) return;

    const kind = document.getElementById('mv-wv-new-kind')?.value || modalState.vaultNewKind || 'character';
    const alias = (document.getElementById('mv-wv-new-alias')?.value || '').trim();
    const bearerId = document.getElementById('mv-wv-new-bearer')?.value || '';
    const parentSystemId = kind === 'ability' ? (document.getElementById('mv-wv-new-system')?.value || '') : '';

    const store = ensureVaultStore();
    const newEnt = {
      id: uid('ven'),
      kind,
      name,
      alias,
      folderId: null,
      codexIds: [],
      workIds: [item.id],
      franchiseIds: [],
      parentSystemId,
      rating: 0,
      notes: '',
      techniques: [],
      versions: [{
        id: uid('vvr'),
        name: 'Base',
        isDefinitive: true,
        workIds: [item.id],
        rating: 0,
        notes: alias,
        avatarIdx: 0,
        photos: [],
        combatStats: makeEmptyCombatStats(),
        qualityStats: makeEmptyQualityStats(),
        forms: []
      }],
      createdAt: Date.now()
    };

    store.entities.unshift(newEnt);

    if (bearerId) {
      const bearer = getVaultEntityById(bearerId);
      if (bearer) {
        const relation = kind === 'weapon' ? 'Portador Actual' : kind === 'mecha' ? 'Piloto' : 'Usuario';
        const bearerIsSource = !['character'].includes(kind);
        store.links.push({
          id: uid('vlk'),
          sourceId: bearerIsSource ? bearer.id : newEnt.id,
          sourceVersionId: '',
          targetId: bearerIsSource ? newEnt.id : bearer.id,
          targetVersionId: '',
          relation,
          techIds: [],
          note: ''
        });
      }
    }

    modalState.vaultSelectedEntityId = newEnt.id;
    modalState.vaultKindFilter = 'all';
    await saveStateToDB();
    renderWorkModal();
    window.App?.refreshCurrentView?.();
    showToast(`"${name}" añadido a La Bóveda`);
  },

  async anchorExistingVaultEntity(entityId, mode = 'same') {
    const item = getWorkById(modalState.itemId);
    const ent = getVaultEntityById(entityId);
    if (!item || !ent) return;

    if (mode === 'new_ver') {
      const nv = {
        id: uid('vvr'),
        name: item.title,
        isDefinitive: false,
        workIds: [item.id],
        rating: 0,
        notes: '',
        avatarIdx: 0,
        photos: [],
        combatStats: makeEmptyCombatStats(),
        qualityStats: makeEmptyQualityStats(),
        forms: []
      };
      ent.versions.push(nv);
    } else {
      const defVer = getDefinitiveVersion(ent) || ent.versions[0];
      if (defVer) {
        if (!Array.isArray(defVer.workIds)) defVer.workIds = [];
        if (!defVer.workIds.includes(item.id)) defVer.workIds.push(item.id);
      }
    }

    syncEntityWorkUnion(ent);
    modalState.vaultSelectedEntityId = ent.id;
    modalState.vaultLinkExistingOpen = false;
    await saveStateToDB();
    renderWorkModal();
    window.App?.refreshCurrentView?.();
    showToast(mode === 'new_ver' ? `Nueva versión creada para "${item.title}"` : `"${ent.name}" anclado a esta obra`);
  },

  async uploadVaultEntityPhotos(event, entityId, versionId) {
    const files = Array.from(event.target.files || []);
    const ent = getVaultEntityById(entityId);
    const ver = ent?.versions?.find((v) => v.id === versionId) || getDefinitiveVersion(ent);
    if (!ver || !files.length) return;
    if (!Array.isArray(ver.photos)) ver.photos = [];

    showToast(`Guardando ${files.length} foto(s)...`, 'info');
    for (const f of files) {
      ver.photos.push(await compressImageFile(f, 720, 0.82));
    }
    await saveStateToDB();
    renderWorkModal();
    showToast(`${files.length} foto(s) añadidas`);
  },

  async setVaultEntityAvatar(entityId, versionId, idx) {
    const ent = getVaultEntityById(entityId);
    const ver = ent?.versions?.find((v) => v.id === versionId);
    if (!ver) return;
    ver.avatarIdx = idx;
    await saveStateToDB();
    renderWorkModal();
  },

  async deleteVaultEntityPhoto(entityId, versionId, idx) {
    const ent = getVaultEntityById(entityId);
    const ver = ent?.versions?.find((v) => v.id === versionId);
    if (!ver || !Array.isArray(ver.photos)) return;
    ver.photos.splice(idx, 1);
    if (ver.avatarIdx >= ver.photos.length) ver.avatarIdx = 0;
    await saveStateToDB();
    renderWorkModal();
  },

  openVaultGalleryLightbox(entityId, versionId, idx) {
    const item = getWorkById(modalState.itemId);
    const ent = getVaultEntityById(entityId);
    const ver = ent?.versions?.find((v) => v.id === versionId);
    if (!ent || !ver?.photos?.length) return;
    openCharLightbox(ver.photos, idx, `${ent.name} (${ver.name}) — ${item?.title || ''}`);
  },

  async unlinkOrDeleteVaultEntity(entityId) {
    const item = getWorkById(modalState.itemId);
    const ent = getVaultEntityById(entityId);
    if (!item || !ent) return;

    const allWorks = getEffectiveWorkIdsForEntity(ent);
    const canJustUnlink = allWorks.length > 1 || (ent.franchiseIds || []).length > 0;

    if (canJustUnlink) {
      ent.workIds = (ent.workIds || []).filter((w) => w !== item.id);
      (ent.versions || []).forEach((v) => {
        v.workIds = (v.workIds || []).filter((w) => w !== item.id);
      });
      syncEntityWorkUnion(ent);
      const rem = getVaultEntitiesForWork(item.id);
      modalState.vaultSelectedEntityId = rem[0]?.id || null;
      await saveStateToDB();
      renderWorkModal();
      window.App?.refreshCurrentView?.();
      showToast(`"${ent.name}" desvinculado de esta obra`, 'info');
      return;
    }

    openConfirmModal({
      title: `Eliminar "${ent.name}" de La Bóveda`,
      message: 'Esta obra es su única ancla de origen. ¿Deseas eliminar esta entrada por completo de La Bóveda?',
      confirmLabel: 'Eliminar',
      onConfirm: async () => {
        const store = ensureVaultStore();
        store.entities = store.entities.filter((e) => e.id !== entityId);
        store.entities.forEach((e) => { if (e.parentSystemId === entityId) e.parentSystemId = ''; });
        store.links = store.links.filter((l) => l.sourceId !== entityId && l.targetId !== entityId);

        (appState.tierLists || []).forEach((tl) => {
          (tl.rows || []).forEach((r) => {
            r.itemIds = (r.itemIds || []).filter((tok) => !String(tok).includes(`::${entityId}`));
          });
        });

        const rem = getVaultEntitiesForWork(item.id);
        modalState.vaultSelectedEntityId = rem[0]?.id || null;
        await saveStateToDB();
        renderWorkModal();
        window.App?.refreshCurrentView?.();
        showToast('Entrada eliminada de La Bóveda', 'info');
      }
    });
  },

  openFullVaultProfile(entityId) {
    closeDetailsModal();
    if (window.App?.openVaultEntity) {
      window.App.openVaultEntity(entityId);
    } else {
      window.App?.switchTab?.('vault', false);
      window.VaultHub?.openEntity?.(entityId);
    }
  }
};

window.ShelfWorkModal = ShelfWorkModal;
