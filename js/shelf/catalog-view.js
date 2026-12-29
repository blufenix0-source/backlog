import { FORMATS, STATUS_MAP } from '../core/config.js';
import {
  appState,
  uiState,
  getWorkById,
  getItemGotyPodium
} from '../core/state.js';
import { saveStateToDB } from '../core/db.js';
import {
  esc,
  cleanYear,
  build10StarsHTML,
  computeProgressStats,
  renderFanStackHTML,
  showToast
} from '../core/utils.js';
import { openSearchModal } from './cover-search.js';
import { openDetailsModal } from './work-modal.js';

const PAGE_SIZE = 60;
const NATURAL_COLLATOR = new Intl.Collator('es', { numeric: true, sensitivity: 'base' });

const SORT_OPTIONS = [
  { id: 'recent',      label: '🕒 Recientes primero' },
  { id: 'rating_desc', label: '★ Nota: Mayor a menor' },
  { id: 'rating_asc',  label: '★ Nota: Menor a mayor' },
  { id: 'year_desc',   label: '📅 Año: Más nuevos' },
  { id: 'year_asc',    label: '📅 Año: Cronológico' },
  { id: 'alpha_asc',   label: '🔤 Nombre: A → Z' },
  { id: 'alpha_desc',  label: '🔤 Nombre: Z → A' }
];

let homeSearchQuery = '';
let homeSearchLimit = PAGE_SIZE;

let formatSearchQuery = '';
let formatSortBy = 'recent'; // Siempre inicia en Recientes primero por defecto
let currentDisplayedList = [];
let renderedCount = 0;
let activeFormatScrollKey = null;
let gridObserver = null;

function disconnectGridObserver() {
  if (gridObserver) {
    gridObserver.disconnect();
    gridObserver = null;
  }
}

/**
 * Ordena cualquier lista de obras ignorando antiguos índices manuales (.order)
 * para que escalar a 800+ fichas sea predecible y limpio.
 */
export function sortWorksList(list, sortKey = 'recent') {
  const indexMap = new Map();
  (appState.items || []).forEach((it, idx) => indexMap.set(it.id, idx));

  const arr = [...list];

  arr.sort((a, b) => {
    if (sortKey === 'alpha_asc') {
      return NATURAL_COLLATOR.compare((a.title || '').trim(), (b.title || '').trim());
    }
    if (sortKey === 'alpha_desc') {
      return NATURAL_COLLATOR.compare((b.title || '').trim(), (a.title || '').trim());
    }

    if (sortKey === 'rating_desc') {
      const ra = Number(a.rating || 0);
      const rb = Number(b.rating || 0);
      if (rb !== ra) return rb - ra;
      return NATURAL_COLLATOR.compare((a.title || '').trim(), (b.title || '').trim());
    }
    if (sortKey === 'rating_asc') {
      const ra = Number(a.rating || 0);
      const rb = Number(b.rating || 0);
      const aHas = ra > 0;
      const bHas = rb > 0;
      if (aHas && !bHas) return -1; // Obras sin calificar siempre al final
      if (!aHas && bHas) return 1;
      if (ra !== rb) return ra - rb;
      return NATURAL_COLLATOR.compare((a.title || '').trim(), (b.title || '').trim());
    }

    if (sortKey === 'year_desc' || sortKey === 'year_asc') {
      const ya = parseInt(cleanYear(a.gotyYear), 10) || 0;
      const yb = parseInt(cleanYear(b.gotyYear), 10) || 0;
      const aHas = ya > 0;
      const bHas = yb > 0;
      if (aHas && !bHas) return -1; // Obras "Sin año" siempre al final
      if (!aHas && bHas) return 1;
      if (ya !== yb) return sortKey === 'year_desc' ? (yb - ya) : (ya - yb);
      return NATURAL_COLLATOR.compare((a.title || '').trim(), (b.title || '').trim());
    }

    // Por defecto: 'recent' (Recientes primero)
    const ca = Number(a.createdAt || 0);
    const cb = Number(b.createdAt || 0);
    if (cb !== ca) return cb - ca;
    return (indexMap.get(a.id) ?? 0) - (indexMap.get(b.id) ?? 0);
  });

  return arr;
}

export function getOrderedFormatItems(formatId, sortKey = formatSortBy) {
  const raw = (appState.items || []).filter((i) => i.format === formatId);
  return sortWorksList(raw, sortKey);
}

export function renderCatalogView() {
  const host = document.getElementById('view-catalog');
  if (!host) return;

  if (uiState.currentFormatId) {
    renderFormatInterior(host);
  } else {
    disconnectGridObserver();
    activeFormatScrollKey = null;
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
  formatSearchQuery = '';
  renderedCount = 0;
  activeFormatScrollKey = formatId;
  renderCatalogView();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

export function backToShelfHome() {
  disconnectGridObserver();
  uiState.currentFormatId = null;
  uiState.reorderMode = false;
  uiState.inlineYearEditItemId = null;
  formatSearchQuery = '';
  renderedCount = 0;
  activeFormatScrollKey = null;
  renderCatalogView();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/* --------------------------------------------------------------------------
 * 1. PORTADA DE ESTANTERÍA (6 FORMATOS + BUSCADOR GLOBAL PAGINADO)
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
            <strong class="text-white mv-tabular">${gStats.backlog}</strong>
          </div>
          <span class="text-lb-border">|</span>
          <div class="flex items-center gap-1">
            <span class="w-2 h-2 rounded-full bg-lb-orange"></span>
            <span class="text-lb-text">En curso:</span>
            <strong class="text-white mv-tabular">${gStats.playing}</strong>
          </div>
          <span class="text-lb-border">|</span>
          <div class="flex items-center gap-1">
            <span class="w-2 h-2 rounded-full bg-lb-green"></span>
            <span class="text-lb-text">Completadas:</span>
            <strong class="text-white mv-tabular">${gStats.completed}</strong>
          </div>
          <span class="text-lb-border">|</span>
          <div class="flex items-center gap-1">
            <span class="text-lb-text">Total:</span>
            <strong class="text-white mv-tabular">${gStats.total}</strong>
          </div>
        </div>
      </div>

      <div class="relative w-full">
        <input id="home-global-search-input"
               type="text"
               value="${esc(homeSearchQuery)}"
               oninput="ShelfCatalog.onGlobalSearch(this.value)"
               placeholder="Buscar cualquier obra por título, año, plataforma, edición, idioma o notas..."
               class="w-full h-9 pl-9 pr-8 rounded-xl bg-[#14181c]/90 border border-lb-border text-white text-xs sm:text-sm placeholder:text-lb-text/60 focus:outline-none focus:border-lb-green" />
        <i class="fa-solid fa-magnifying-glass absolute left-3 top-2.5 text-lb-text text-xs"></i>
        <button type="button" id="home-global-search-clear"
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

function matchesWorkQuery(item, q) {
  if (!q) return true;
  return (
    (item.title || '').toLowerCase().includes(q) ||
    (item.platform || '').toLowerCase().includes(q) ||
    (item.version || '').toLowerCase().includes(q) ||
    (item.language || '').toLowerCase().includes(q) ||
    (item.gotyYear || '').toLowerCase().includes(q) ||
    (item.notes || '').toLowerCase().includes(q)
  );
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
  const matches = sortWorksList(
    (appState.items || []).filter((it) => matchesWorkQuery(it, q)),
    formatSortBy
  );
  const visible = matches.slice(0, homeSearchLimit);

  resultsSec.classList.remove('hidden');
  resultsSec.innerHTML = `
    <div class="flex items-center justify-between">
      <h2 class="text-xs sm:text-sm font-extrabold text-white">Resultados para "${esc(homeSearchQuery.trim())}" (${matches.length})</h2>
      <button type="button" onclick="ShelfCatalog.clearGlobalSearch()" class="text-xs font-semibold text-lb-blue hover:underline">Limpiar búsqueda</button>
    </div>
    ${matches.length === 0
      ? `<div class="py-6 text-center text-xs text-lb-text bg-lb-surface/40 rounded-xl border border-dashed border-lb-border">No hay coincidencias en tu colección.</div>`
      : `<div class="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-3 w-full">
           ${visible.map((item) => renderLetterboxdCardHTML(item)).join('')}
         </div>
         ${matches.length > homeSearchLimit ? `
           <div class="pt-2 text-center">
             <button type="button" onclick="ShelfCatalog.loadMoreGlobalSearch()"
                     class="px-4 py-2 rounded-xl bg-lb-surface hover:bg-lb-elevated border border-lb-border text-xs font-bold text-white">
               Mostrar más (${matches.length - homeSearchLimit} restantes)
             </button>
           </div>
         ` : ''}`
    }
  `;
}

/* --------------------------------------------------------------------------
 * 2. INTERIOR DE CATEGORÍA (ORDEN AUTOMÁTICO + BUSCADOR + CARGA 60 EN 60)
 * -------------------------------------------------------------------------- */
function computeFilteredFormatData(fmtId) {
  let baseItems = (appState.items || []).filter((i) => i.format === fmtId);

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

  const q = formatSearchQuery.trim().toLowerCase();
  if (q) {
    displayed = displayed.filter((i) => matchesWorkQuery(i, q));
  }

  displayed = sortWorksList(displayed, formatSortBy);

  return { stats, statusCounts, sortedYears, hasNoYear, displayed };
}

function renderFormatInterior(host) {
  const fmtObj = FORMATS.find((f) => f.id === uiState.currentFormatId) || FORMATS[0];
  const { stats, statusCounts, sortedYears, hasNoYear, displayed } = computeFilteredFormatData(fmtObj.id);
  const preserveDepth = activeFormatScrollKey === fmtObj.id && renderedCount > PAGE_SIZE;
  activeFormatScrollKey = fmtObj.id;

  host.innerHTML = `
    <!-- Cabecera -->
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
        <span id="format-header-count" class="text-xs px-2 py-0.5 rounded-full bg-lb-elevated text-lb-text font-semibold mv-tabular">${displayed.length}</span>
      </div>

      <button type="button" onclick="ShelfCatalog.addWorkInCurrentFormat()"
              class="px-3.5 py-2 rounded-xl bg-lb-green hover:bg-[#00c84b] text-black font-extrabold text-xs flex items-center gap-1.5 shadow flex-shrink-0">
        <i class="fa-solid fa-plus"></i><span>Agregar Obra</span>
      </button>
    </div>

    <!-- Barra de Progreso -->
    <div class="bg-lb-surface/80 p-3 rounded-2xl border border-lb-border space-y-1.5 w-full">
      <div class="flex items-center justify-between gap-2 text-xs">
        <span class="text-lb-text font-medium truncate">${stats.backlog} en espera · ${stats.playing} en curso · ${stats.completed} completadas</span>
        <span class="font-extrabold text-lb-green flex-shrink-0 mv-tabular">${stats.percent}%</span>
      </div>
      <div class="progress-track">
        <div class="progress-fill" style="width:${stats.percent}%;"></div>
      </div>
    </div>

    <!-- Buscador Interno + Selector de Orden + Filtro de Año -->
    <div class="grid grid-cols-1 md:grid-cols-12 gap-2 w-full">
      <div class="md:col-span-6 relative">
        <input id="format-internal-search"
               type="text"
               value="${esc(formatSearchQuery)}"
               oninput="ShelfCatalog.onFormatSearch(this.value)"
               placeholder="Filtrar en ${esc(fmtObj.name)} por título, plataforma, idioma..."
               class="w-full h-9 pl-9 pr-8 rounded-xl bg-lb-surface border border-lb-border text-white text-xs placeholder:text-lb-text/60 focus:outline-none focus:border-lb-green" />
        <i class="fa-solid fa-magnifying-glass absolute left-3 top-2.5 text-lb-text text-xs"></i>
        <button type="button" id="format-internal-search-clear"
                onclick="ShelfCatalog.clearFormatSearch()"
                class="${formatSearchQuery.trim() ? '' : 'hidden'} absolute right-2.5 top-2 text-lb-text hover:text-white text-xs px-1">✕</button>
      </div>

      <div class="md:col-span-3">
        <select id="format-sort-select"
                onchange="ShelfCatalog.setSortBy(this.value)"
                aria-label="Ordenar obras"
                class="w-full h-9 px-2.5 rounded-xl text-xs font-bold bg-lb-surface text-white border border-lb-border focus:outline-none focus:border-lb-green cursor-pointer">
          ${SORT_OPTIONS.map((opt) => `
            <option value="${opt.id}" ${formatSortBy === opt.id ? 'selected' : ''}>${esc(opt.label)}</option>
          `).join('')}
        </select>
      </div>

      <div class="md:col-span-3">
        <select id="format-year-select"
                onchange="ShelfCatalog.setYearFilter(this.value)"
                aria-label="Filtrar por año"
                class="w-full h-9 px-2.5 rounded-xl text-xs font-semibold bg-lb-surface text-white border border-lb-border focus:outline-none focus:border-lb-green cursor-pointer">
          <option value="all" ${uiState.formatYearFilter === 'all' ? 'selected' : ''}>📅 Todos los años</option>
          ${sortedYears.map((y) => `<option value="${y}" ${uiState.formatYearFilter === y ? 'selected' : ''}>Año ${y}</option>`).join('')}
          ${hasNoYear ? `<option value="__none__" ${uiState.formatYearFilter === '__none__' ? 'selected' : ''}>Sin año asignado</option>` : ''}
        </select>
      </div>
    </div>

    <!-- Píldoras de Estado + Ocultar Agrupadas -->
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
      </div>

      <label class="flex items-center gap-2 text-xs text-lb-text cursor-pointer select-none bg-lb-surface px-3 py-1.5 rounded-xl border border-lb-border self-start lg:self-auto flex-shrink-0">
        <input type="checkbox"
               ${appState.settings.hideOrganizedInFormatGrid ? 'checked' : ''}
               onchange="ShelfCatalog.toggleHideOrganized(this.checked)"
               class="rounded bg-lb-elevated border-lb-border accent-[#00e054]" />
        <span>Ocultar agrupadas</span>
      </label>
    </div>

    <!-- Contenedor Dinámico de Resultados (No destruye el buscador al escribir) -->
    <div id="format-results-container" class="space-y-2 w-full"></div>
  `;

  mountFormatResultsGrid(displayed, !preserveDepth);
}

function mountFormatResultsGrid(displayed, resetLimit = true) {
  disconnectGridObserver();
  currentDisplayedList = displayed;

  const container = document.getElementById('format-results-container');
  const countBadge = document.getElementById('format-header-count');
  if (countBadge) countBadge.textContent = String(displayed.length);
  if (!container) return;

  const hasFilters =
    uiState.formatStatusFilter !== 'all' ||
    uiState.formatYearFilter !== 'all' ||
    Boolean(formatSearchQuery.trim());

  if (displayed.length === 0) {
    renderedCount = 0;
    container.innerHTML = `
      <div class="text-center py-12 px-4 bg-lb-surface/40 rounded-2xl border border-dashed border-lb-border space-y-2.5">
        <div class="w-11 h-11 rounded-full bg-lb-elevated mx-auto flex items-center justify-center text-lb-text">
          <i class="fa-solid fa-images text-base"></i>
        </div>
        <h4 class="text-sm font-bold text-white">No hay portadas visibles con estos filtros</h4>
        <p class="text-xs text-lb-text max-w-md mx-auto">Cambia la búsqueda o el filtro activo, o agrega una nueva obra a esta categoría.</p>
        <div class="flex flex-wrap justify-center gap-2 pt-1">
          ${hasFilters ? `
            <button type="button" onclick="ShelfCatalog.resetFilters()" class="px-3.5 py-2 rounded-xl bg-lb-elevated hover:bg-lb-border text-white font-bold text-xs">
              Limpiar filtros
            </button>
          ` : ''}
          <button type="button" onclick="ShelfCatalog.addWorkInCurrentFormat()" class="px-4 py-2 rounded-xl bg-lb-green text-black font-extrabold text-xs inline-flex items-center gap-1.5">
            <i class="fa-solid fa-plus"></i><span>Agregar obra y portada</span>
          </button>
        </div>
      </div>
    `;
    return;
  }

  const targetCount = resetLimit
    ? Math.min(PAGE_SIZE, displayed.length)
    : Math.min(Math.max(PAGE_SIZE, renderedCount), displayed.length);

  const initialSlice = displayed.slice(0, targetCount);
  renderedCount = initialSlice.length;
  const sortMeta = SORT_OPTIONS.find((s) => s.id === formatSortBy) || SORT_OPTIONS[0];

  container.innerHTML = `
    <div class="flex items-center justify-between text-[11px] text-lb-text px-0.5">
      <span id="format-visible-hint" class="mv-tabular">${buildVisibleHintText(renderedCount, displayed.length)}</span>
      <span class="text-lb-text/80">${esc(sortMeta.label)}</span>
    </div>

    <div id="format-poster-grid" class="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-3 w-full">
      ${initialSlice.map((item) => renderLetterboxdCardHTML(item)).join('')}
    </div>

    <div id="format-scroll-sentinel" class="${renderedCount < displayed.length ? '' : 'hidden'} py-4 text-center">
      <button type="button" id="format-load-more-btn"
              onclick="ShelfCatalog.loadMoreFormatCards()"
              class="px-4 py-2 rounded-xl bg-lb-surface hover:bg-lb-elevated border border-lb-border text-xs font-bold text-lb-text hover:text-white transition-colors mv-tabular">
        Cargar más (${displayed.length - renderedCount} restantes)
      </button>
    </div>
  `;

  if (renderedCount < displayed.length) {
    setupProgressiveScrollObserver();
  }

  if (uiState.inlineYearEditItemId) {
    focusInlineYearInput(uiState.inlineYearEditItemId);
  }
}

function buildVisibleHintText(shown, total) {
  if (total === 1) return 'Mostrando 1 obra';
  if (shown >= total) return `Mostrando las ${total} obras`;
  return `Mostrando ${shown} de ${total} obras`;
}

function appendNextFormatBatch() {
  if (renderedCount >= currentDisplayedList.length) {
    disconnectGridObserver();
    const sentinel = document.getElementById('format-scroll-sentinel');
    if (sentinel) sentinel.classList.add('hidden');
    return;
  }

  const grid = document.getElementById('format-poster-grid');
  if (!grid) return;

  const nextSlice = currentDisplayedList.slice(renderedCount, renderedCount + PAGE_SIZE);
  if (!nextSlice.length) return;

  grid.insertAdjacentHTML(
    'beforeend',
    nextSlice.map((item) => renderLetterboxdCardHTML(item)).join('')
  );
  renderedCount += nextSlice.length;

  const hint = document.getElementById('format-visible-hint');
  if (hint) hint.textContent = buildVisibleHintText(renderedCount, currentDisplayedList.length);

  const sentinel = document.getElementById('format-scroll-sentinel');
  const btn = document.getElementById('format-load-more-btn');

  if (renderedCount >= currentDisplayedList.length) {
    if (sentinel) sentinel.classList.add('hidden');
    disconnectGridObserver();
  } else if (btn) {
    btn.textContent = `Cargar más (${currentDisplayedList.length - renderedCount} restantes)`;
  }
}

function setupProgressiveScrollObserver() {
  disconnectGridObserver();
  const sentinel = document.getElementById('format-scroll-sentinel');
  if (!sentinel || typeof IntersectionObserver === 'undefined') return;

  gridObserver = new IntersectionObserver(
    (entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        appendNextFormatBatch();
      }
    },
    { root: null, rootMargin: '360px 0px', threshold: 0.01 }
  );

  gridObserver.observe(sentinel);
}

/* --------------------------------------------------------------------------
 * 3. TARJETA LETTERBOXD UNIFICADA (10 ESTRELLAS + AÑO INLINE + TROFEO PODIO)
 * -------------------------------------------------------------------------- */
export function renderLetterboxdCardHTML(item) {
  const statusCfg = STATUS_MAP[item.status] || STATUS_MAP.backlog;
  const stars10Html = build10StarsHTML(item.rating);
  const hasNotes = Boolean(item.notes && item.notes.trim().length > 0);

  const tagParts = [];
  if (item.platform) tagParts.push(item.platform);
  if (item.version) tagParts.push(item.version);
  if (item.language) tagParts.push(item.language);
  const metaTag = tagParts.join(' · ');

  const year = cleanYear(item.gotyYear);
  const isEditingYear = uiState.inlineYearEditItemId === item.id;
  const podium = getItemGotyPodium(item);

  const extras = Array.isArray(item.extras) ? item.extras : [];
  const doneExtras = extras.filter((e) => e.status === 'completed').length;
  const allExtrasDone = extras.length > 0 && doneExtras === extras.length;
  const charsCount = Array.isArray(item.characters) ? item.characters.length : 0;

  return `
    <article class="lb-poster-item group"
             data-id="${item.id}"
             onclick="ShelfCatalog.onCardClick('${item.id}')">

      <div class="poster-card cursor-pointer">
        <img src="${item.coverData || ''}" alt="${esc(item.title)}" loading="lazy" decoding="async" />
        <span title="${esc(statusCfg.label)}" class="absolute top-1.5 right-1.5 w-2.5 h-2.5 rounded-full ${statusCfg.dot} ring-2 ring-[#14181c] shadow"></span>
      </div>

      <div class="pt-1.5 px-0.5 flex flex-col gap-1 min-w-0">
        <h4 class="text-[11px] sm:text-xs font-bold text-slate-100 truncate leading-snug" title="${esc(item.title)}">
          ${esc(item.title)}
        </h4>

        ${stars10Html ? `<div>${stars10Html}</div>` : ''}

        ${(hasNotes || metaTag) ? `
          <div class="flex items-center flex-wrap gap-1.5 min-w-0">
            ${hasNotes ? `<i class="fa-solid fa-align-left text-[9px] text-lb-text flex-shrink-0" title="Tiene notas o reseña"></i>` : ''}
            ${metaTag ? `<span class="text-[9px] sm:text-[10px] font-semibold px-1.5 py-[1px] rounded bg-lb-surface text-lb-text border border-lb-border truncate max-w-full" title="${esc(metaTag)}">${esc(metaTag)}</span>` : ''}
          </div>
        ` : ''}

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
                    title="${charsCount} ${charsCount === 1 ? 'personaje favorito' : 'personajes favoritos'}">
                <i class="fa-solid fa-users text-[8px]"></i><span>${charsCount}</span>
              </span>
            ` : ''}
          </div>
        `}
      </div>
    </article>
  `;
}

function focusInlineYearInput(itemId) {
  setTimeout(() => {
    const inp = document.getElementById(`mv-inline-year-inp-${itemId}`);
    if (inp) {
      inp.focus();
      inp.select();
    }
  }, 15);
}

function replaceSingleCardInDOM(itemId) {
  const item = getWorkById(itemId);
  if (!item) return false;
  const nodes = document.querySelectorAll(`.lb-poster-item[data-id="${itemId}"]`);
  if (!nodes.length) return false;
  nodes.forEach((node) => {
    node.outerHTML = renderLetterboxdCardHTML(item);
  });
  return true;
}

/* --------------------------------------------------------------------------
 * 4. CONTROLADOR PÚBLICO DE ESTANTERÍA
 * -------------------------------------------------------------------------- */
export const ShelfCatalog = {
  openFormat: openFormatFolder,
  backHome: backToShelfHome,

  // Búsqueda global desde Portada
  onGlobalSearch(val) {
    homeSearchQuery = val || '';
    homeSearchLimit = PAGE_SIZE;
    updateGlobalSearchResults();
  },
  clearGlobalSearch() {
    homeSearchQuery = '';
    homeSearchLimit = PAGE_SIZE;
    const inp = document.getElementById('home-global-search-input');
    if (inp) inp.value = '';
    updateGlobalSearchResults();
  },
  loadMoreGlobalSearch() {
    homeSearchLimit += PAGE_SIZE;
    updateGlobalSearchResults();
  },

  addWorkInCurrentFormat() {
    openSearchModal(uiState.currentFormatId);
  },

  // Búsqueda interna y Orden dentro de Categoría
  onFormatSearch(val) {
    formatSearchQuery = val || '';
    const clearBtn = document.getElementById('format-internal-search-clear');
    if (clearBtn) clearBtn.classList.toggle('hidden', !formatSearchQuery.trim());
    if (!uiState.currentFormatId) return;
    const { displayed } = computeFilteredFormatData(uiState.currentFormatId);
    mountFormatResultsGrid(displayed, true);
  },
  clearFormatSearch() {
    formatSearchQuery = '';
    const inp = document.getElementById('format-internal-search');
    if (inp) {
      inp.value = '';
      inp.focus();
    }
    const clearBtn = document.getElementById('format-internal-search-clear');
    if (clearBtn) clearBtn.classList.add('hidden');
    if (!uiState.currentFormatId) return;
    const { displayed } = computeFilteredFormatData(uiState.currentFormatId);
    mountFormatResultsGrid(displayed, true);
  },
  setSortBy(sortKey) {
    formatSortBy = SORT_OPTIONS.some((o) => o.id === sortKey) ? sortKey : 'recent';
    if (!uiState.currentFormatId) return;
    const { displayed } = computeFilteredFormatData(uiState.currentFormatId);
    mountFormatResultsGrid(displayed, true);
  },
  setStatusFilter(statusKey) {
    uiState.formatStatusFilter = statusKey;
    renderedCount = 0;
    renderCatalogView();
  },
  setYearFilter(yearVal) {
    uiState.formatYearFilter = yearVal || 'all';
    renderedCount = 0;
    renderCatalogView();
  },
  resetFilters() {
    uiState.formatStatusFilter = 'all';
    uiState.formatYearFilter = 'all';
    formatSearchQuery = '';
    renderedCount = 0;
    renderCatalogView();
  },
  async toggleHideOrganized(checked) {
    appState.settings.hideOrganizedInFormatGrid = !!checked;
    renderedCount = 0;
    await saveStateToDB();
    renderCatalogView();
  },
  loadMoreFormatCards() {
    appendNextFormatBatch();
  },

  onCardClick(itemId) {
    openDetailsModal(itemId);
  },

  // Edición rápida de + Año sin saltar el scroll en listas largas
  startInlineYear(e, itemId) {
    e.stopPropagation();
    e.preventDefault();
    const prevId = uiState.inlineYearEditItemId;
    uiState.inlineYearEditItemId = itemId;

    if (prevId && prevId !== itemId) replaceSingleCardInDOM(prevId);
    if (replaceSingleCardInDOM(itemId)) {
      focusInlineYearInput(itemId);
    } else if (uiState.currentFormatId) {
      renderCatalogView();
    } else {
      updateGlobalSearchResults();
    }
  },
  cancelInlineYear(e) {
    if (e) { e.stopPropagation(); e.preventDefault(); }
    const prevId = uiState.inlineYearEditItemId;
    uiState.inlineYearEditItemId = null;
    if (!prevId || !replaceSingleCardInDOM(prevId)) {
      if (uiState.currentFormatId) renderCatalogView();
      else updateGlobalSearchResults();
    }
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

    if (uiState.currentFormatId) {
      const needsFullListRecalc =
        uiState.formatYearFilter !== 'all' ||
        formatSortBy === 'year_desc' ||
        formatSortBy === 'year_asc';

      if (needsFullListRecalc) {
        renderCatalogView();
      } else {
        replaceSingleCardInDOM(itemId);
        // Actualizar opciones del selector de años sin mover el scroll
        const yearSel = document.getElementById('format-year-select');
        if (yearSel) {
          const { sortedYears, hasNoYear } = computeFilteredFormatData(uiState.currentFormatId);
          yearSel.innerHTML = `
            <option value="all" ${uiState.formatYearFilter === 'all' ? 'selected' : ''}>📅 Todos los años</option>
            ${sortedYears.map((y) => `<option value="${y}" ${uiState.formatYearFilter === y ? 'selected' : ''}>Año ${y}</option>`).join('')}
            ${hasNoYear ? `<option value="__none__" ${uiState.formatYearFilter === '__none__' ? 'selected' : ''}>Sin año asignado</option>` : ''}
          `;
        }
      }
    } else {
      replaceSingleCardInDOM(itemId) || updateGlobalSearchResults();
    }
  }
};

window.ShelfCatalog = ShelfCatalog;
