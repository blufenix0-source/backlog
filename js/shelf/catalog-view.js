import { FORMATS, STATUS_MAP } from '../core/config.js';
import {
  appState,
  uiState,
  getWorkById,
  getItemGotyPodium,
  syncFranchiseMirrors
} from '../core/state.js';
import { saveStateToDB } from '../core/db.js';
import {
  esc,
  uid,
  cleanYear,
  build10StarsHTML,
  computeProgressStats,
  renderFanStackHTML,
  showToast
} from '../core/utils.js';
import { openSearchModal } from './cover-search.js';
import { openDetailsModal } from './work-modal.js';

let homeSearchQuery = '';
let dragCardId = null;
let touchPressTimer = null;
let touchStartPos = { x: 0, y: 0 };
let isTouchDraggingCard = false;

export function renderCatalogView() {
  const host = document.getElementById('view-catalog');
  if (!host) return;

  if (uiState.currentFormatId) {
    renderFormatInterior(host);
  } else {
    renderHomeFormats(host);
  }
}

export function openFormatFolder(formatId) {
  uiState.activeTab = 'catalog';
  uiState.currentFormatId = formatId;
  uiState.formatStatusFilter = 'all';
  uiState.formatYearFilter = 'all';
  uiState.reorderMode = false;
  uiState.inlineYearEditItemId = null;
  renderCatalogView();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

export function backToShelfHome() {
  uiState.currentFormatId = null;
  uiState.reorderMode = false;
  uiState.inlineYearEditItemId = null;
  renderCatalogView();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/* --------------------------------------------------------------------------
 * 1. PORTADA DE ESTANTERÍA (6 FORMATOS + BUSCADOR GLOBAL SIN PERDER FOCO)
 * -------------------------------------------------------------------------- */
function renderHomeFormats(host) {
  const gStats = computeProgressStats(appState.items);

  host.innerHTML = `
    <div class="bg-gradient-to-r from-lb-surface via-[#232b35] to-lb-surface p-4 rounded-2xl border border-lb-border space-y-3 w-full">
      <div class="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div class="min-w-0">
          <h1 class="text-lg sm:text-xl font-extrabold text-white tracking-tight">Tu Estantería por Formatos</h1>
          <p class="text-xs text-lb-text mt-0.5">Accede a cada formato por separado o busca al instante cualquier obra de tu colección.</p>
        </div>
        <div class="flex flex-wrap items-center gap-2 bg-[#14181c]/80 px-3 py-2 rounded-xl border border-white/5 text-xs flex-shrink-0">
          <div class="flex items-center gap-1">
            <span class="w-2 h-2 rounded-full bg-lb-blue"></span>
            <span class="text-lb-text">En espera:</span>
            <strong class="text-white">${gStats.backlog}</strong>
          </div>
          <span class="text-lb-border">|</span>
          <div class="flex items-center gap-1">
            <span class="w-2 h-2 rounded-full bg-lb-orange"></span>
            <span class="text-lb-text">En curso:</span>
            <strong class="text-white">${gStats.playing}</strong>
          </div>
          <span class="text-lb-border">|</span>
          <div class="flex items-center gap-1">
            <span class="w-2 h-2 rounded-full bg-lb-green"></span>
            <span class="text-lb-text">Completadas:</span>
            <strong class="text-white">${gStats.completed}</strong>
          </div>
          <span class="text-lb-border">|</span>
          <div class="flex items-center gap-1">
            <span class="text-lb-text">Total:</span>
            <strong class="text-white">${gStats.total}</strong>
          </div>
        </div>
      </div>

      <div class="relative w-full">
        <input id="home-global-search-input"
               type="text"
               value="${esc(homeSearchQuery)}"
               oninput="ShelfCatalog.onGlobalSearch(this.value)"
               placeholder="Buscar cualquier obra por título, año, plataforma, edición o notas..."
               class="w-full h-9 pl-9 pr-8 rounded-xl bg-[#14181c]/90 border border-lb-border text-white text-xs sm:text-sm placeholder:text-lb-text/60 focus:outline-none focus:border-lb-green" />
        <i class="fa-solid fa-magnifying-glass absolute left-3 top-2.5 text-lb-text text-xs"></i>
        <button id="home-global-search-clear"
                onclick="ShelfCatalog.clearGlobalSearch()"
                class="${homeSearchQuery.trim() ? '' : 'hidden'} absolute right-2.5 top-2 text-lb-text hover:text-white text-xs px-1">✕</button>
      </div>
    </div>

    <div id="home-global-results-section" class="${homeSearchQuery.trim() ? '' : 'hidden'} space-y-3 w-full"></div>

    <div class="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4 w-full">
      ${FORMATS.map((fmt) => {
        const fmtItems = appState.items.filter((i) => i.format === fmt.id);
        const stats = computeProgressStats(fmtItems);
        return `
          <div onclick="ShelfCatalog.openFormat('${fmt.id}')"
               class="folder-card cursor-pointer group bg-lb-surface hover:bg-[#252c35] rounded-2xl p-3 sm:p-4 border border-lb-border hover:border-white/25 transition-all flex flex-col justify-between shadow-lg min-w-0">
            <div class="flex items-center justify-between gap-1.5 mb-2">
              <div class="flex items-center gap-2 min-w-0">
                <div class="w-7 h-7 sm:w-8 sm:h-8 rounded-xl flex items-center justify-center bg-[#14181c] border border-white/10 flex-shrink-0" style="color:${fmt.accent}">
                  <i class="fa-solid ${fmt.icon} text-xs sm:text-sm"></i>
                </div>
                <div class="min-w-0">
                  <h3 class="text-xs sm:text-base font-extrabold text-white group-hover:text-lb-green transition-colors truncate">${esc(fmt.name)}</h3>
                  <span class="text-[10px] sm:text-[11px] text-lb-text block">${stats.total} ${stats.total === 1 ? 'obra' : 'obras'}</span>
                </div>
              </div>
              <i class="fa-solid fa-chevron-right text-[10px] text-lb-text group-hover:text-white flex-shrink-0"></i>
            </div>

            <div class="my-1 py-1.5 rounded-xl bg-[#14181c]/75 border border-white/5 overflow-hidden">
              ${renderFanStackHTML(fmtItems, fmt.icon, false)}
            </div>

            <div class="mt-2 pt-2 border-t border-lb-border/70 space-y-1.5">
              <div class="flex items-center justify-between gap-1 text-[10px] sm:text-[11px]">
                <span class="text-lb-text truncate">
                  <strong class="text-lb-blue">${stats.backlog}</strong> En espera · <strong class="text-lb-green">${stats.completed}</strong> Compl.
                </span>
                <span class="font-extrabold text-lb-green flex-shrink-0">${stats.percent}%</span>
              </div>
              <div class="progress-track">
                <div class="progress-fill" style="width:${stats.percent}%;"></div>
              </div>
            </div>
          </div>
        `;
      }).join('')}
    </div>
  `;

  if (homeSearchQuery.trim()) {
    updateGlobalSearchResults();
  }
}

function updateGlobalSearchResults() {
  const resultsSec = document.getElementById('home-global-results-section');
  const clearBtn = document.getElementById('home-global-search-clear');
  if (!resultsSec) return;

  const q = homeSearchQuery.trim().toLowerCase();
  if (!q) {
    resultsSec.classList.add('hidden');
    resultsSec.innerHTML = '';
    if (clearBtn) clearBtn.classList.add('hidden');
    return;
  }

  if (clearBtn) clearBtn.classList.remove('hidden');
  const matches = appState.items.filter((it) =>
    (it.title || '').toLowerCase().includes(q) ||
    (it.platform || '').toLowerCase().includes(q) ||
    (it.version || '').toLowerCase().includes(q) ||
    (it.gotyYear || '').toLowerCase().includes(q) ||
    (it.notes || '').toLowerCase().includes(q)
  );

  resultsSec.classList.remove('hidden');
  resultsSec.innerHTML = `
    <div class="flex items-center justify-between">
      <h2 class="text-xs sm:text-sm font-extrabold text-white">Resultados para "${esc(homeSearchQuery.trim())}" (${matches.length})</h2>
      <button type="button" onclick="ShelfCatalog.clearGlobalSearch()" class="text-xs font-semibold text-lb-blue hover:underline">Limpiar búsqueda</button>
    </div>
    ${matches.length === 0
      ? `<div class="py-6 text-center text-xs text-lb-text bg-lb-surface/40 rounded-xl border border-dashed border-lb-border">No hay coincidencias en tu colección.</div>`
      : `<div class="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-3 w-full">
           ${matches.map((item, idx) => renderLetterboxdCardHTML(item, idx, false)).join('')}
         </div>`
    }
  `;
}

/* --------------------------------------------------------------------------
 * 2. INTERIOR DE FORMATO (FILTROS DE ESTADO + AÑO + SAGAS UNIFICADAS)
 * -------------------------------------------------------------------------- */
export function getOrderedFormatItems(formatId) {
  return appState.items
    .filter((i) => i.format === formatId)
    .sort((a, b) => {
      const aHas = typeof a.order === 'number';
      const bHas = typeof b.order === 'number';
      if (aHas && bHas) return a.order - b.order;
      if (aHas) return -1;
      if (bHas) return 1;
      return (b.createdAt || 0) - (a.createdAt || 0);
    });
}

function getFormatFranchises(formatId) {
  const list = appState.settings?.franchiseHubV3?.list || [];
  return list.filter((fr) => {
    if (fr.formatScope === formatId) return true;
    const entries = fr.entries || [];
    return entries.length > 0 && entries.some((e) => getWorkById(e.itemId)?.format === formatId);
  });
}

function renderFormatInterior(host) {
  const fmtObj = FORMATS.find((f) => f.id === uiState.currentFormatId) || FORMATS[0];
  const formatFranchises = getFormatFranchises(fmtObj.id);

  let baseItems = getOrderedFormatItems(fmtObj.id);
  if (appState.settings.hideOrganizedInFormatGrid) {
    const groupedIds = new Set();
    (appState.settings?.franchiseHubV3?.list || []).forEach((fr) => {
      (fr.entries || []).forEach((e) => groupedIds.add(e.itemId));
    });
    baseItems = baseItems.filter((i) => !groupedIds.has(i.id));
  }

  const stats = computeProgressStats(baseItems);
  const statusCounts = {
    all: baseItems.length,
    backlog: stats.backlog,
    playing: stats.playing,
    completed: stats.completed,
    dropped: stats.dropped
  };

  // Años disponibles en este formato para el selector de año
  const yearSet = new Set();
  let hasNoYear = false;
  baseItems.forEach((it) => {
    const y = cleanYear(it.gotyYear);
    if (y) yearSet.add(y);
    else hasNoYear = true;
  });
  const sortedYears = Array.from(yearSet).sort((a, b) => Number(b) - Number(a));
  if (
    uiState.formatYearFilter !== 'all' &&
    uiState.formatYearFilter !== '__none__' &&
    !yearSet.has(uiState.formatYearFilter)
  ) {
    uiState.formatYearFilter = 'all';
  }

  let displayed = baseItems;
  if (uiState.formatStatusFilter !== 'all') {
    displayed = displayed.filter((i) => i.status === uiState.formatStatusFilter);
  }
  if (uiState.formatYearFilter === '__none__') {
    displayed = displayed.filter((i) => !cleanYear(i.gotyYear));
  } else if (uiState.formatYearFilter !== 'all') {
    displayed = displayed.filter((i) => cleanYear(i.gotyYear) === uiState.formatYearFilter);
  }

  const canReorderHere =
    uiState.formatStatusFilter === 'all' &&
    uiState.formatYearFilter === 'all' &&
    !appState.settings.hideOrganizedInFormatGrid;

  host.innerHTML = `
    <!-- Cabecera del Formato -->
    <div class="flex flex-wrap items-center justify-between gap-2.5 pb-3.5 border-b border-lb-border">
      <div class="flex items-center gap-2 flex-wrap min-w-0">
        <button type="button" onclick="ShelfCatalog.backHome()"
                class="px-2.5 py-1.5 rounded-xl bg-lb-surface hover:bg-lb-elevated text-lb-text hover:text-white text-xs font-semibold border border-lb-border flex items-center gap-1.5 transition-colors">
          <i class="fa-solid fa-arrow-left"></i><span>Estantería</span>
        </button>
        <span class="text-lb-text/50">/</span>
        <div class="flex items-center gap-2 text-base sm:text-lg font-extrabold text-white truncate">
          <i class="fa-solid ${fmtObj.icon}" style="color:${fmtObj.accent}"></i>
          <span class="truncate">${esc(fmtObj.name)}</span>
        </div>
        <span class="text-xs px-2 py-0.5 rounded-full bg-lb-elevated text-lb-text font-semibold mv-tabular">${displayed.length}</span>
      </div>

      <div class="flex items-center gap-1.5 flex-shrink-0">
        <button type="button" onclick="ShelfCatalog.toggleReorder()"
                ${!canReorderHere ? 'title="Quita los filtros activos para reordenar"' : ''}
                class="px-3 py-2 rounded-xl border text-xs flex items-center gap-1.5 transition-colors ${
                  uiState.reorderMode
                    ? 'bg-lb-orange text-black border-lb-orange font-extrabold shadow'
                    : 'bg-lb-surface hover:bg-lb-elevated text-lb-text hover:text-white border-lb-border font-bold'
                }">
          <i class="fa-solid fa-arrows-left-right ${uiState.reorderMode ? 'text-black' : 'text-lb-orange'}"></i>
          <span>Ordenar (◀ ▶)</span>
        </button>
        <button type="button" onclick="ShelfCatalog.addWorkInCurrentFormat()"
                class="px-3.5 py-2 rounded-xl bg-lb-green hover:bg-[#00c84b] text-black font-extrabold text-xs flex items-center gap-1.5 shadow">
          <i class="fa-solid fa-plus"></i><span>Agregar Obra</span>
        </button>
      </div>
    </div>

    <!-- Progreso del Formato -->
    <div class="bg-lb-surface/80 p-3 rounded-2xl border border-lb-border space-y-1.5 w-full">
      <div class="flex items-center justify-between gap-2 text-xs">
        <span class="text-lb-text font-medium truncate">${stats.backlog} en espera · ${stats.playing} en curso · ${stats.completed} completadas</span>
        <span class="font-extrabold text-lb-green flex-shrink-0">${stats.percent}%</span>
      </div>
      <div class="progress-track">
        <div class="progress-fill" style="width:${stats.percent}%;"></div>
      </div>
    </div>

    <!-- Barra de Filtros: Estados + Año + Ocultar Agrupadas -->
    <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 w-full">
      <div class="flex flex-wrap items-center gap-1.5">
        ${Object.entries(STATUS_MAP).map(([key, cfg]) => {
          const active = uiState.formatStatusFilter === key;
          return `
            <button type="button" onclick="ShelfCatalog.setStatusFilter('${key}')"
                    class="px-2.5 py-1.5 rounded-xl text-xs font-semibold transition-all flex items-center gap-1.5 border ${
                      active
                        ? 'bg-lb-elevated text-white border-lb-green shadow'
                        : 'bg-lb-surface text-lb-text hover:text-white border-lb-border'
                    }">
              <i class="fa-solid ${cfg.icon} ${cfg.color}"></i>
              <span>${cfg.label}</span>
              <span class="text-[10px] px-1.5 rounded-full bg-[#14181c] text-lb-text font-bold mv-tabular">${statusCounts[key]}</span>
            </button>
          `;
        }).join('')}

        <select onchange="ShelfCatalog.setYearFilter(this.value)"
                class="px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-lb-surface text-white border border-lb-border focus:outline-none focus:border-lb-green cursor-pointer">
          <option value="all" ${uiState.formatYearFilter === 'all' ? 'selected' : ''}>📅 Todos los años</option>
          ${sortedYears.map((y) => `<option value="${y}" ${uiState.formatYearFilter === y ? 'selected' : ''}>${y}</option>`).join('')}
          ${hasNoYear ? `<option value="__none__" ${uiState.formatYearFilter === '__none__' ? 'selected' : ''}>Sin año</option>` : ''}
        </select>
      </div>

      <label class="flex items-center gap-2 text-xs text-lb-text cursor-pointer select-none bg-lb-surface px-3 py-1.5 rounded-xl border border-lb-border self-start lg:self-auto flex-shrink-0">
        <input type="checkbox"
               ${appState.settings.hideOrganizedInFormatGrid ? 'checked' : ''}
               onchange="ShelfCatalog.toggleHideOrganized(this.checked)"
               class="rounded bg-lb-elevated border-lb-border accent-[#00e054]" />
        <span>Ocultar agrupadas</span>
      </label>
    </div>

    <!-- Sección Plegable de Sagas / Franquicias en este Formato -->
    <div class="bg-lb-surface/65 rounded-2xl p-3 sm:p-4 border border-lb-border/80 space-y-3 w-full">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <button type="button" onclick="ShelfCatalog.toggleSagasCollapsed()" class="flex items-center gap-2 text-left group focus:outline-none">
          <i class="fa-solid fa-chevron-down text-[11px] text-lb-text group-hover:text-white transition-transform ${uiState.formatSagasCollapsed ? '-rotate-90' : ''}"></i>
          <i class="fa-solid fa-sitemap text-lb-blue text-xs sm:text-sm"></i>
          <h3 class="text-xs sm:text-sm font-extrabold text-white">Sagas y Franquicias en ${esc(fmtObj.name)}</h3>
          <span class="text-[11px] px-2 py-0.5 rounded-full bg-lb-elevated text-lb-text font-semibold">${formatFranchises.length}</span>
        </button>
        <button type="button" onclick="ShelfCatalog.openQuickSagaModal()"
                class="text-xs font-bold px-3 py-1.5 rounded-lg bg-lb-elevated hover:bg-lb-border text-white flex items-center gap-1.5 transition-colors">
          <i class="fa-solid fa-plus text-lb-blue"></i><span>+ Nueva Saga</span>
        </button>
      </div>

      ${uiState.formatSagasCollapsed ? '' : `
        <div class="organizers-grid-3">
          ${formatFranchises.length === 0
            ? `<div class="col-span-3 text-xs text-lb-text py-1.5 text-center">No hay sagas vinculadas a ${esc(fmtObj.name)} todavía.</div>`
            : formatFranchises.map((fr) => renderFormatFranchiseMiniCard(fr, fmtObj)).join('')
          }
        </div>
      `}
    </div>

    <!-- Cuadrícula de Pósters Letterboxd -->
    <div class="space-y-2 w-full">
      <div class="flex items-center justify-between text-[11px] text-lb-text px-0.5">
        <span>${displayed.length === 1 ? 'Mostrando 1 obra' : `Mostrando ${displayed.length} obras`}</span>
        ${canReorderHere ? `<span class="hidden sm:inline">Arrastra con el mouse o mantén pulsado (250 ms) en móvil para reordenar</span>` : ''}
      </div>

      ${displayed.length === 0 ? `
        <div class="text-center py-12 px-4 bg-lb-surface/40 rounded-2xl border border-dashed border-lb-border space-y-2.5">
          <div class="w-11 h-11 rounded-full bg-lb-elevated mx-auto flex items-center justify-center text-lb-text">
            <i class="fa-solid fa-images text-base"></i>
          </div>
          <h4 class="text-sm font-bold text-white">No hay portadas visibles con estos filtros</h4>
          <p class="text-xs text-lb-text max-w-md mx-auto">Cambia el filtro de estado/año o agrega una nueva obra para elegir su portada offline.</p>
          <div class="flex flex-wrap justify-center gap-2 pt-1">
            ${(uiState.formatStatusFilter !== 'all' || uiState.formatYearFilter !== 'all') ? `
              <button type="button" onclick="ShelfCatalog.resetFilters()" class="px-3.5 py-2 rounded-xl bg-lb-elevated hover:bg-lb-border text-white font-bold text-xs">
                Limpiar filtros
              </button>
            ` : ''}
            <button type="button" onclick="ShelfCatalog.addWorkInCurrentFormat()" class="px-4 py-2 rounded-xl bg-lb-green text-black font-extrabold text-xs inline-flex items-center gap-1.5">
              <i class="fa-solid fa-magnifying-glass"></i><span>Buscar y elegir portada</span>
            </button>
          </div>
        </div>
      ` : `
        <div id="format-poster-grid" class="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-3 w-full">
          ${displayed.map((item, idx) => renderLetterboxdCardHTML(item, idx, canReorderHere)).join('')}
        </div>
      `}
    </div>
  `;

  if (uiState.inlineYearEditItemId) {
    setTimeout(() => {
      const inp = document.getElementById(`mv-inline-year-inp-${uiState.inlineYearEditItemId}`);
      if (inp) { inp.focus(); inp.select(); }
    }, 20);
  }
}

function renderFormatFranchiseMiniCard(fr, fmtObj) {
  const uniqueIds = Array.from(new Set((fr.entries || []).map((e) => e.itemId)));
  const validItems = uniqueIds.map((id) => getWorkById(id)).filter(Boolean);
  const stats = computeProgressStats(validItems);
  const isMixed = !fr.formatScope || fr.formatScope === 'mixed';

  return `
    <div onclick="ShelfCatalog.openFranchise('${fr.id}')"
         class="org-card cursor-pointer group bg-lb-surface hover:bg-lb-elevated p-2 sm:p-3 rounded-xl border border-lb-border hover:border-lb-orange/70 transition-all flex flex-col justify-between gap-2 shadow min-w-0">
      <div class="w-full py-1 rounded-lg bg-[#14181c]/85 border border-white/5 overflow-hidden">
        ${renderFanStackHTML(validItems, fmtObj.icon, true)}
      </div>
      <div class="min-w-0 space-y-1">
        <h4 class="text-[11px] sm:text-xs font-extrabold text-white truncate group-hover:text-lb-orange transition-colors" title="${esc(fr.name)}">
          ${esc(fr.name)}
        </h4>
        <div>
          <span class="inline-flex items-center gap-1 text-[9px] font-bold px-1.5 py-0.5 rounded bg-[#14181c] border border-white/10 text-lb-text max-w-full truncate">
            <i class="fa-solid ${isMixed ? 'fa-sitemap text-lb-orange' : fmtObj.icon}" style="${isMixed ? '' : `color:${fmtObj.accent}`}"></i>
            <span class="truncate">${isMixed ? 'Universo Mixto' : esc(fmtObj.name)}</span>
          </span>
        </div>
        <div class="flex items-center justify-between gap-1 text-[10px]">
          <span class="text-lb-text truncate">${stats.total} ${stats.total === 1 ? 'obra' : 'obras'}</span>
          <span class="font-extrabold text-lb-green flex-shrink-0">${stats.percent}%</span>
        </div>
        <div class="progress-track">
          <div class="progress-fill" style="width:${stats.percent}%;"></div>
        </div>
      </div>
    </div>
  `;
}

/* --------------------------------------------------------------------------
 * 3. TARJETA LETTERBOXD UNIFICADA (10 ESTRELLAS + AÑO INLINE + TROFEO PODIO)
 * -------------------------------------------------------------------------- */
export function renderLetterboxdCardHTML(item, index, allowReorder = true) {
  const statusCfg = STATUS_MAP[item.status] || STATUS_MAP.backlog;
  const stars10Html = build10StarsHTML(item.rating);
  const hasNotes = Boolean(item.notes && item.notes.trim().length > 0);

  const tagParts = [];
  if (item.platform) tagParts.push(item.platform);
  if (item.version) tagParts.push(item.version);
  const metaTag = tagParts.join(' · ');

  const year = cleanYear(item.gotyYear);
  const isEditingYear = uiState.inlineYearEditItemId === item.id;
  const podium = getItemGotyPodium(item);

  const extras = Array.isArray(item.extras) ? item.extras : [];
  const doneExtras = extras.filter((e) => e.status === 'completed').length;
  const allExtrasDone = extras.length > 0 && doneExtras === extras.length;
  const charsCount = Array.isArray(item.characters) ? item.characters.length : 0;

  const reorderAttrs = allowReorder
    ? `draggable="true"
       ondragstart="ShelfCatalog.onDragStart(event, '${item.id}')"
       ondragover="ShelfCatalog.onDragOver(event)"
       ondragleave="ShelfCatalog.onDragLeave(event)"
       ondrop="ShelfCatalog.onDrop(event, '${item.id}')"
       ondragend="ShelfCatalog.onDragEnd(event)"
       ontouchstart="ShelfCatalog.onTouchStart(event, '${item.id}')"
       ontouchmove="ShelfCatalog.onTouchMove(event)"
       ontouchend="ShelfCatalog.onTouchEnd()"`
    : '';

  return `
    <article class="lb-poster-item group"
             data-id="${item.id}"
             ${reorderAttrs}
             onclick="ShelfCatalog.onCardClick('${item.id}')">

      <div class="poster-card cursor-pointer">
        <img src="${item.coverData || ''}" alt="${esc(item.title)}" loading="lazy" />
        <span title="${esc(statusCfg.label)}" class="absolute top-1.5 right-1.5 w-2.5 h-2.5 rounded-full ${statusCfg.dot} ring-2 ring-[#14181c] shadow"></span>

        ${(allowReorder && uiState.reorderMode) ? `
          <div class="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/95 via-black/75 to-transparent p-1.5 flex items-center justify-between gap-1" onclick="event.stopPropagation()">
            <button type="button" onclick="ShelfCatalog.moveStep('${item.id}', -1)"
                    class="flex-1 h-7 rounded-lg bg-lb-elevated hover:bg-lb-green hover:text-black text-white text-xs font-black border border-white/15 flex items-center justify-center transition-colors">◀</button>
            <span class="text-[10px] font-extrabold text-white/90 px-0.5 mv-tabular">#${index + 1}</span>
            <button type="button" onclick="ShelfCatalog.moveStep('${item.id}', 1)"
                    class="flex-1 h-7 rounded-lg bg-lb-elevated hover:bg-lb-green hover:text-black text-white text-xs font-black border border-white/15 flex items-center justify-center transition-colors">▶</button>
          </div>
        ` : ''}
      </div>

      <div class="pt-1.5 px-0.5 flex flex-col gap-1 min-w-0">
        <h4 class="text-[11px] sm:text-xs font-bold text-slate-100 truncate leading-snug" title="${esc(item.title)}">
          ${esc(item.title)}
        </h4>

        ${stars10Html ? `<div>${stars10Html}</div>` : ''}

        ${(hasNotes || metaTag) ? `
          <div class="flex items-center flex-wrap gap-1.5 min-w-0">
            ${hasNotes ? `<i class="fa-solid fa-align-left text-[9px] text-lb-text flex-shrink-0" title="Tiene notas o reseña"></i>` : ''}
            ${metaTag ? `<span class="text-[9px] sm:text-[10px] font-semibold px-1.5 py-[1px] rounded bg-lb-surface text-lb-text border border-lb-border truncate max-w-full">${esc(metaTag)}</span>` : ''}
          </div>
        ` : ''}

        <!-- Fila de Año GOTY + Trofeo Podio + Progreso de Extras/Personajes -->
        ${isEditingYear ? `
          <div class="flex items-center gap-1 w-full pt-0.5" onclick="event.stopPropagation()">
            <input id="mv-inline-year-inp-${item.id}" type="number" min="1900" max="2100"
                   value="${esc(year)}" placeholder="2026"
                   onclick="event.stopPropagation()"
                   onkeydown="event.stopPropagation(); if(event.key==='Enter') ShelfCatalog.saveInlineYear(event, '${item.id}'); if(event.key==='Escape') ShelfCatalog.cancelInlineYear(event);"
                   class="w-full min-w-0 h-6 px-1.5 rounded bg-[#14181c] border border-amber-400 text-white text-[10px] font-bold text-center focus:outline-none mv-tabular" />
            <button type="button" onclick="ShelfCatalog.saveInlineYear(event, '${item.id}')" class="h-6 px-1.5 rounded bg-[#00e054] text-black text-[10px] font-black flex-shrink-0">✓</button>
            <button type="button" onclick="ShelfCatalog.cancelInlineYear(event)" class="h-6 px-1.5 rounded bg-[#2c3440] text-white text-[10px] font-bold flex-shrink-0">✕</button>
          </div>
        ` : `
          <div class="flex flex-wrap items-center gap-1 pt-0.5">
            <button type="button"
                    onclick="ShelfCatalog.startInlineYear(event, '${item.id}')"
                    title="${year ? `Año: ${year} (toca para editar)` : 'Asignar año para El GOTY'}"
                    class="mv-clean-year-btn ${year ? 'mv-clean-year-has' : 'mv-clean-year-empty'}">
              <span>${year ? esc(year) : '+ Año'}</span>
            </button>

            ${podium ? `
              <span class="mv-podium-trophy ${podium.rank === 1 ? 'mv-podium-gold' : podium.rank === 2 ? 'mv-podium-silver' : 'mv-podium-bronze'}"
                    title="El GOTY ${esc(podium.year)} · #${podium.rank} en ${esc(podium.label)}">
                <i class="fa-solid fa-trophy text-[8.5px]"></i><span>#${podium.rank}</span>
              </span>
            ` : ''}

            ${extras.length > 0 ? `
              <span class="mv-extra-pill ${allExtrasDone ? 'bg-[#00e054]/15 text-[#00e054] border border-[#00e054]/30' : 'bg-white/[0.06] text-[#9ab] border border-white/[0.08]'}"
                    title="${doneExtras} de ${extras.length} elementos adicionales completados">
                <i class="fa-solid fa-layer-group text-[8px]"></i><span>${doneExtras}/${extras.length}</span>
              </span>
            ` : ''}

            ${charsCount > 0 ? `
              <span class="mv-extra-pill bg-white/[0.05] text-[#9ab] border border-white/[0.08]"
                    title="${charsCount} ${charsCount === 1 ? 'personaje' : 'personajes'}">
                <i class="fa-solid fa-users text-[8px]"></i><span>${charsCount}</span>
              </span>
            ` : ''}
          </div>
        `}
      </div>
    </article>
  `;
}

/* --------------------------------------------------------------------------
 * 4. REORDENAMIENTO Y MODAL RÁPIDO DE NUEVA SAGA
 * -------------------------------------------------------------------------- */
async function reorderFormatItems(fromId, toId) {
  if (!fromId || !toId || fromId === toId || !uiState.currentFormatId) return;
  const ordered = getOrderedFormatItems(uiState.currentFormatId);
  const fromIdx = ordered.findIndex((i) => i.id === fromId);
  const toIdx = ordered.findIndex((i) => i.id === toId);
  if (fromIdx < 0 || toIdx < 0) return;

  const [moved] = ordered.splice(fromIdx, 1);
  ordered.splice(toIdx, 0, moved);
  ordered.forEach((it, idx) => { it.order = idx; });

  await saveStateToDB();
  renderCatalogView();
  showToast('Orden guardado');
}

function openQuickSagaModal() {
  const host = document.getElementById('modal-sub');
  const fmtObj = FORMATS.find((f) => f.id === uiState.currentFormatId) || FORMATS[0];
  if (!host) return;

  host.innerHTML = `
    <div class="bg-lb-surface border border-lb-border rounded-2xl max-w-md w-full p-5 space-y-4 shadow-2xl">
      <div class="flex items-center justify-between">
        <h3 class="text-base font-extrabold text-white">Nueva Saga o Franquicia</h3>
        <button type="button" onclick="ShelfCatalog.closeQuickSagaModal()" class="text-lb-text hover:text-white"><i class="fa-solid fa-xmark"></i></button>
      </div>
      <div class="space-y-3">
        <div>
          <label class="block text-xs font-semibold text-lb-text mb-1">Nombre</label>
          <input id="mv-quick-saga-name" type="text"
                 onkeydown="if(event.key==='Enter') ShelfCatalog.confirmQuickSaga()"
                 placeholder="Ej: Saga Persona, Universo Castlevania, Dune..."
                 class="w-full px-3.5 py-2.5 rounded-xl bg-[#14181c] border border-lb-border text-white text-sm focus:outline-none focus:border-lb-orange" />
        </div>
        <div>
          <label class="block text-xs font-semibold text-lb-text mb-1">Alcance</label>
          <select id="mv-quick-saga-scope" class="w-full px-3 py-2 rounded-xl bg-[#14181c] border border-lb-border text-white text-xs font-semibold focus:outline-none">
            <option value="${fmtObj.id}">Solo ${esc(fmtObj.name)}</option>
            <option value="mixed">🌐 Franquicia Mixta (todos los formatos)</option>
          </select>
        </div>
      </div>
      <div class="flex justify-end gap-2 pt-1">
        <button type="button" onclick="ShelfCatalog.closeQuickSagaModal()" class="px-4 py-2 rounded-xl bg-lb-elevated text-white text-xs font-semibold">Cancelar</button>
        <button type="button" onclick="ShelfCatalog.confirmQuickSaga()" class="px-4 py-2 rounded-xl bg-lb-orange text-black font-extrabold text-xs">Crear</button>
      </div>
    </div>
  `;
  host.classList.remove('hidden');
  host.onclick = (e) => { if (e.target === host) closeQuickSagaModal(); };
  setTimeout(() => document.getElementById('mv-quick-saga-name')?.focus(), 40);
}

function closeQuickSagaModal() {
  const host = document.getElementById('modal-sub');
  if (host) {
    host.classList.add('hidden');
    host.innerHTML = '';
  }
}

export const ShelfCatalog = {
  openFormat: openFormatFolder,
  backHome: backToShelfHome,

  onGlobalSearch(val) {
    homeSearchQuery = val || '';
    updateGlobalSearchResults();
  },
  clearGlobalSearch() {
    homeSearchQuery = '';
    const inp = document.getElementById('home-global-search-input');
    if (inp) inp.value = '';
    updateGlobalSearchResults();
  },

  addWorkInCurrentFormat() {
    openSearchModal(uiState.currentFormatId);
  },

  setStatusFilter(statusKey) {
    uiState.formatStatusFilter = statusKey;
    uiState.reorderMode = false;
    renderCatalogView();
  },
  setYearFilter(yearVal) {
    uiState.formatYearFilter = yearVal || 'all';
    uiState.reorderMode = false;
    renderCatalogView();
  },
  resetFilters() {
    uiState.formatStatusFilter = 'all';
    uiState.formatYearFilter = 'all';
    renderCatalogView();
  },
  async toggleHideOrganized(checked) {
    appState.settings.hideOrganizedInFormatGrid = !!checked;
    uiState.reorderMode = false;
    await saveStateToDB();
    renderCatalogView();
  },
  toggleSagasCollapsed() {
    uiState.formatSagasCollapsed = !uiState.formatSagasCollapsed;
    renderCatalogView();
  },
  toggleReorder() {
    if (
      uiState.formatStatusFilter !== 'all' ||
      uiState.formatYearFilter !== 'all' ||
      appState.settings.hideOrganizedInFormatGrid
    ) {
      showToast('Muestra todas las obras sin filtros para reordenar el formato.', 'info');
      return;
    }
    uiState.reorderMode = !uiState.reorderMode;
    renderCatalogView();
  },

  onCardClick(itemId) {
    if (isTouchDraggingCard) return;
    openDetailsModal(itemId);
  },

  // Edición rápida de año en la tarjeta
  startInlineYear(e, itemId) {
    e.stopPropagation();
    e.preventDefault();
    uiState.inlineYearEditItemId = itemId;
    if (uiState.currentFormatId) renderCatalogView();
    else updateGlobalSearchResults();
  },
  cancelInlineYear(e) {
    if (e) { e.stopPropagation(); e.preventDefault(); }
    uiState.inlineYearEditItemId = null;
    if (uiState.currentFormatId) renderCatalogView();
    else updateGlobalSearchResults();
  },
  async saveInlineYear(e, itemId) {
    if (e) { e.stopPropagation(); e.preventDefault(); }
    const inp = document.getElementById(`mv-inline-year-inp-${itemId}`);
    const raw = inp ? inp.value.trim() : '';
    const valid = raw ? cleanYear(raw) : '';
    if (raw && !valid) {
      showToast('Escribe un año válido de 4 dígitos (ej: 2026) o déjalo vacío.', 'info');
      return;
    }
    const item = getWorkById(itemId);
    if (item) {
      item.gotyYear = valid;
      await saveStateToDB();
      showToast(valid ? `"${item.title}" asignada al año ${valid}` : 'Año quitado de la obra', valid ? 'success' : 'info');
    }
    uiState.inlineYearEditItemId = null;
    if (uiState.currentFormatId) renderCatalogView();
    else updateGlobalSearchResults();
  },

  // Reordenamiento por botones ◀ ▶, Mouse Drag y Touch Long-Press 250ms
  async moveStep(itemId, delta) {
    if (!uiState.currentFormatId) return;
    const ordered = getOrderedFormatItems(uiState.currentFormatId);
    const idx = ordered.findIndex((i) => i.id === itemId);
    const targetIdx = idx + delta;
    if (idx < 0 || targetIdx < 0 || targetIdx >= ordered.length) return;
    const [moved] = ordered.splice(idx, 1);
    ordered.splice(targetIdx, 0, moved);
    ordered.forEach((it, i) => { it.order = i; });
    await saveStateToDB();
    renderCatalogView();
  },
  onDragStart(e, itemId) {
    dragCardId = itemId;
    e.dataTransfer.effectAllowed = 'move';
    const el = e.currentTarget;
    setTimeout(() => el?.classList.add('dragging-source'), 0);
  },
  onDragOver(e) {
    e.preventDefault();
    if (e.currentTarget.dataset.id !== dragCardId) {
      e.currentTarget.classList.add('drag-target-hover');
    }
  },
  onDragLeave(e) {
    e.currentTarget.classList.remove('drag-target-hover');
  },
  async onDrop(e, targetId) {
    e.preventDefault();
    e.currentTarget.classList.remove('drag-target-hover');
    if (dragCardId && dragCardId !== targetId) {
      await reorderFormatItems(dragCardId, targetId);
    }
  },
  onDragEnd(e) {
    e.currentTarget.classList.remove('dragging-source');
    document.querySelectorAll('.drag-target-hover').forEach((el) => el.classList.remove('drag-target-hover'));
    dragCardId = null;
  },
  onTouchStart(e, itemId) {
    if (e.touches.length !== 1) return;
    const card = e.currentTarget;
    touchStartPos = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    isTouchDraggingCard = false;

    touchPressTimer = setTimeout(() => {
      isTouchDraggingCard = true;
      dragCardId = itemId;
      card.classList.add('touch-lifted');
      if (navigator.vibrate) navigator.vibrate(25);
      showToast('Tarjeta levantada: suéltala sobre otra para moverla', 'info');
    }, 250);
  },
  onTouchMove(e) {
    const t = e.touches[0];
    if (!isTouchDraggingCard) {
      if (Math.abs(t.clientX - touchStartPos.x) > 10 || Math.abs(t.clientY - touchStartPos.y) > 10) {
        clearTimeout(touchPressTimer);
      }
      return;
    }
    e.preventDefault();
    const el = document.elementFromPoint(t.clientX, t.clientY);
    const targetCard = el ? el.closest('.lb-poster-item') : null;
    document.querySelectorAll('.drag-target-hover').forEach((c) => c.classList.remove('drag-target-hover'));
    if (targetCard && targetCard.dataset.id && targetCard.dataset.id !== dragCardId) {
      targetCard.classList.add('drag-target-hover');
    }
  },
  async onTouchEnd() {
    clearTimeout(touchPressTimer);
    if (!isTouchDraggingCard) return;
    const hoverCard = document.querySelector('.drag-target-hover');
    const targetId = hoverCard ? hoverCard.dataset.id : null;
    document.querySelectorAll('.touch-lifted, .drag-target-hover').forEach((c) => {
      c.classList.remove('touch-lifted', 'drag-target-hover');
    });
    if (dragCardId && targetId && dragCardId !== targetId) {
      await reorderFormatItems(dragCardId, targetId);
    }
    setTimeout(() => {
      isTouchDraggingCard = false;
      dragCardId = null;
    }, 80);
  },

  // Sagas / Franquicias conectadas a franchiseHubV3
  openQuickSagaModal,
  closeQuickSagaModal,
  async confirmQuickSaga() {
    const name = (document.getElementById('mv-quick-saga-name')?.value || '').trim();
    const scope = document.getElementById('mv-quick-saga-scope')?.value || 'mixed';
    if (!name) {
      showToast('Escribe un nombre para la saga o franquicia.', 'info');
      return;
    }
    const list = appState.settings.franchiseHubV3.list;
    list.unshift({
      id: uid('frn'),
      name,
      subtitle: '',
      cover: '',
      status: 'active',
      formatScope: scope,
      notes: '',
      entries: [],
      vaultLinks: { characterIds: [], unitIds: [], gearIds: [], systemIds: [], orgIds: [] },
      createdAt: Date.now()
    });
    syncFranchiseMirrors();
    await saveStateToDB();
    closeQuickSagaModal();
    renderCatalogView();
    showToast(`"${name}" creada con éxito`);
  },
  openFranchise(frId) {
    if (window.App?.openFranchiseHub) {
      window.App.openFranchiseHub(frId);
    }
  }
};

window.ShelfCatalog = ShelfCatalog;
