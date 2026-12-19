import { FORMATS, CANON_TAGS, EDITION_RULES, REPLAY_REASONS, FR_STATUS } from '../core/config.js';
import { appState, getWorkById, syncFranchiseMirrors } from '../core/state.js';
import { saveStateToDB } from '../core/db.js';
import {
  esc,
  uid,
  getTrafficColor,
  compressImageFile,
  convertUrlToOfflineBase64,
  renderFanStackHTML,
  showToast,
  openConfirmModal
} from '../core/utils.js';
import { openDetailsModal } from '../shelf/work-modal.js';
import { openSearchModal } from '../shelf/cover-search.js';

const SHORT_FMT_LABELS = {
  libros:      { one: 'Libro', two: 'Libros' },
  videojuegos: { one: 'Juego', two: 'Juegos' },
  peliculas:   { one: 'Peli',  two: 'Pelis' },
  series:      { one: 'Serie', two: 'Series' },
  anime:       { one: 'Anime', two: 'Anime' },
  comics:      { one: 'Cómic', two: 'Cómics' }
};

const stFR = {
  activeFranchiseId: null,
  sortMode: 'release',    // 'release' | 'chrono'
  branchFilter: 'all',
  canonFilter: 'all',
  searchGrid: '',
  statusFilterGrid: 'all',
  scopeFilterGrid: 'all', // 'all' | 'mixed' | 'format'
  dragEntryId: null,
  modal: null
};

function getHubList() {
  if (!appState.settings.franchiseHubV3) {
    appState.settings.franchiseHubV3 = { migrated: true, list: [] };
  }
  return appState.settings.franchiseHubV3.list;
}

function getFranchiseById(id) {
  return id ? (getHubList().find((f) => f.id === id) || null) : null;
}

function isWorkDone(work) {
  return Boolean(work && work.status === 'completed');
}

function computeFranchiseStats(fr) {
  const workMap = new Map((appState.items || []).map((i) => [i.id, i]));
  const validEntries = (fr.entries || []).filter((e) => workMap.has(e.itemId));
  const countable = validEntries.filter((e) => e.editionRule !== 'redundant');
  const omittedCount = validEntries.length - countable.length;

  let completedCount = 0;
  const ratings = [];
  let nextEntry = null;

  const sortedRelease = countable.slice().sort((a, b) => (a.releaseOrder || 0) - (b.releaseOrder || 0));
  sortedRelease.forEach((e) => {
    const w = workMap.get(e.itemId);
    const done = e.manualDone || isWorkDone(w);
    if (done) completedCount++;
    else if (!nextEntry) nextEntry = { entry: e, work: w };

    const r = Number(w?.rating || 0);
    if (r > 0) ratings.push(r);
  });

  const uniqueWorks = Array.from(new Set(validEntries.map((e) => e.itemId)))
    .map((id) => workMap.get(id))
    .filter(Boolean);

  const fmtCounts = {};
  uniqueWorks.forEach((w) => {
    if (w.format) fmtCounts[w.format] = (fmtCounts[w.format] || 0) + 1;
  });
  const formatBreakdown = FORMATS
    .filter((f) => fmtCounts[f.id] > 0)
    .map((f) => {
      const count = fmtCounts[f.id];
      const lbl = SHORT_FMT_LABELS[f.id] || { one: f.singular, two: f.name };
      return { ...f, count, shortText: count === 1 ? lbl.one : lbl.two };
    });

  const pct = countable.length > 0 ? Math.round((completedCount / countable.length) * 100) : 0;
  const avg = ratings.length > 0 ? (ratings.reduce((a, b) => a + b, 0) / ratings.length).toFixed(1) : '—';

  return {
    totalAll: validEntries.length,
    totalCountable: countable.length,
    completedCount,
    omittedCount,
    pct,
    avg,
    nextEntry,
    uniqueWorks,
    formatBreakdown
  };
}

function renderFormatBreakdownPills(formatBreakdown, compact = true) {
  if (!formatBreakdown.length) {
    return `<span class="text-[10px] text-[#6e7d8c]">Sin obras vinculadas aún</span>`;
  }
  return formatBreakdown.map((fb) => `
    <span title="${fb.count} ${esc(fb.count === 1 ? fb.singular : fb.name)}"
          class="inline-flex items-center gap-1 ${compact ? 'px-1.5 py-0.5 text-[9.5px] sm:text-[10px]' : 'px-2 py-0.5 text-[10.5px]'} rounded-md bg-[#0c1016] border border-white/[0.08] font-extrabold text-[#e2e8f0] mv-tabular">
      <i class="fa-solid ${fb.icon} text-[9px]" style="color:${fb.accent}"></i>
      <span>${fb.count} ${esc(fb.shortText)}</span>
    </span>
  `).join('');
}

export function openFranchiseHubById(frId) {
  stFR.activeFranchiseId = frId;
  stFR.branchFilter = 'all';
  stFR.canonFilter = 'all';
  renderFranchisesView();
}

export function resetFranchiseSubView() {
  stFR.activeFranchiseId = null;
}

export function renderFranchisesView() {
  const host = document.getElementById('view-franchises');
  if (!host) return;

  const activeFr = stFR.activeFranchiseId ? getFranchiseById(stFR.activeFranchiseId) : null;
  if (stFR.activeFranchiseId && !activeFr) stFR.activeFranchiseId = null;

  host.innerHTML = activeFr
    ? renderSingleHubHTML(activeFr)
    : renderFranchisesGridHTML(getHubList());
}

function renderFranchisesGridHTML(list) {
  const q = stFR.searchGrid.trim().toLowerCase();
  const filtered = list.filter((fr) => {
    if (stFR.statusFilterGrid !== 'all' && fr.status !== stFR.statusFilterGrid) return false;
    const isMixed = !fr.formatScope || fr.formatScope === 'mixed';
    if (stFR.scopeFilterGrid === 'mixed' && !isMixed) return false;
    if (stFR.scopeFilterGrid === 'format' && isMixed) return false;
    if (q && !`${fr.name} ${fr.subtitle || ''} ${fr.notes || ''}`.toLowerCase().includes(q)) return false;
    return true;
  });

  return `
    <div class="space-y-4">
      <div class="flex flex-wrap items-center justify-between gap-3 bg-gradient-to-r from-lb-surface via-[#232b35] to-lb-surface p-4 rounded-2xl border border-lb-border w-full">
        <div class="min-w-0">
          <div class="flex items-center gap-2 flex-wrap">
            <i class="fa-solid fa-sitemap text-lb-orange text-lg"></i>
            <h1 class="text-lg sm:text-xl font-extrabold text-white tracking-tight">Franquicias y Sagas</h1>
            <span class="text-xs px-2.5 py-0.5 rounded-full bg-lb-elevated text-lb-light font-bold mv-tabular">${filtered.length}</span>
          </div>
          <p class="text-xs text-lb-text mt-0.5">Líneas de lanzamiento vs. cronología interna, desglose por formatos, canon y rejugabilidad.</p>
        </div>
        <button type="button" onclick="FranchisesHub.openFranchiseModal(null)"
                class="px-3.5 py-2 rounded-xl bg-lb-orange hover:opacity-95 text-black font-extrabold text-xs flex items-center gap-1.5 shadow flex-shrink-0">
          <i class="fa-solid fa-plus"></i><span>+ Nueva Franquicia</span>
        </button>
      </div>

      <div class="p-3 rounded-2xl bg-[#181e25] border border-white/[0.08] space-y-2.5">
        <div class="flex flex-col sm:flex-row gap-2">
          <div class="relative flex-1">
            <i class="fa-solid fa-magnifying-glass text-[#6c7a89] text-xs absolute left-3.5 top-1/2 -translate-y-1/2"></i>
            <input id="mv-fr3-grid-q" type="text" value="${esc(stFR.searchGrid)}"
                   placeholder="Buscar franquicia, autor o saga..."
                   oninput="FranchisesHub.setGridSearch(this.value)"
                   class="w-full h-9 pl-9 pr-3 rounded-xl bg-[#101419] border border-white/10 text-white text-xs focus:outline-none focus:border-lb-orange" />
          </div>

          <div class="inline-flex bg-[#101419] p-1 rounded-xl border border-white/[0.08] self-start sm:self-auto">
            ${[
              { id: 'all', label: 'Todas' },
              { id: 'mixed', label: 'Mixtas' },
              { id: 'format', label: 'Por Formato' }
            ].map((sc) => `
              <button type="button" onclick="FranchisesHub.setGridScope('${sc.id}')"
                      class="px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                        stFR.scopeFilterGrid === sc.id ? 'bg-[#262f3a] text-white' : 'text-[#8c9baa] hover:text-white'
                      }">${sc.label}</button>
            `).join('')}
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-1.5">
          <button type="button" onclick="FranchisesHub.setGridStatus('all')"
                  class="px-2.5 py-1 rounded-lg text-[11px] font-extrabold ${stFR.statusFilterGrid === 'all' ? 'bg-[#252e3a] text-white' : 'bg-[#101419] text-[#8c9baa] hover:text-white'}">
            Todos los estados (${list.length})
          </button>
          ${FR_STATUS.map((s) => `
            <button type="button" onclick="FranchisesHub.setGridStatus('${s.id}')"
                    class="px-2.5 py-1 rounded-lg text-[11px] font-extrabold transition-colors ${
                      stFR.statusFilterGrid === s.id ? 'text-black' : 'bg-[#101419] text-[#8c9baa] hover:text-white'
                    }" style="${stFR.statusFilterGrid === s.id ? `background:${s.color}` : ''}">
              ${esc(s.label)}
            </button>
          `).join('')}
        </div>
      </div>

      ${filtered.length === 0 ? `
        <div class="py-14 px-4 rounded-2xl bg-[#181d23]/60 border border-dashed border-white/15 text-center space-y-3">
          <i class="fa-solid fa-sitemap text-2xl text-lb-text/50"></i>
          <p class="text-xs sm:text-sm font-bold text-white">No hay franquicias visibles con este filtro</p>
          <button type="button" onclick="FranchisesHub.openFranchiseModal(null)"
                  class="px-4 py-2 rounded-xl bg-lb-orange text-black font-extrabold text-xs inline-flex items-center gap-1.5">
            <i class="fa-solid fa-plus"></i><span>Crear Franquicia</span>
          </button>
        </div>
      ` : `
        <!-- Cuadrícula compacta: 2 por fila en móvil, 3 en tablet, 4 en escritorio -->
        <div class="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-2.5 sm:gap-3.5">
          ${filtered.map((fr) => renderFranchiseCardHTML(fr)).join('')}
        </div>
      `}
    </div>
  `;
}

function renderFranchiseCardHTML(fr) {
  const st = computeFranchiseStats(fr);
  const stMeta = FR_STATUS.find((x) => x.id === fr.status) || FR_STATUS[1];
  const fmtObj = fr.formatScope && fr.formatScope !== 'mixed'
    ? FORMATS.find((f) => f.id === fr.formatScope)
    : null;

  return `
    <div onclick="FranchisesHub.openHub('${fr.id}')" class="mv-fr3-card cursor-pointer flex flex-col min-w-0">
      <!-- Cabecera Visual Compacta -->
      <div class="h-24 sm:h-28 bg-[#0d1117] relative overflow-hidden flex items-center justify-center border-b border-white/[0.06]">
        ${fr.cover
          ? `<img src="${fr.cover}" loading="lazy" decoding="async" class="w-full h-full object-cover opacity-85" />
             <div class="absolute inset-0 bg-gradient-to-t from-[#131820] via-transparent to-black/30"></div>`
          : `<div class="w-full py-1.5">${renderFanStackHTML(st.uniqueWorks, fmtObj ? fmtObj.icon : 'fa-sitemap', true)}</div>`
        }

        <span class="absolute top-2 left-2 z-40 px-1.5 py-0.5 rounded-md text-[9px] sm:text-[10px] font-black text-black shadow"
              style="background:${stMeta.color}">
          ${esc(stMeta.label)}
        </span>

        ${st.avg !== '—' ? `
          <span class="absolute top-2 right-2 z-40 px-1.5 py-0.5 rounded-md bg-black/80 border border-white/15 text-[10px] font-black mv-tabular"
                style="color:${getTrafficColor(st.avg)}">
            ★ ${st.avg}
          </span>
        ` : ''}
      </div>

      <!-- Cuerpo con Título, Iconos por Formato y Barra de Progreso -->
      <div class="p-2.5 sm:p-3.5 flex-1 flex flex-col justify-between gap-2.5 min-w-0">
        <div class="space-y-2 min-w-0">
          <div>
            <h3 class="text-xs sm:text-sm font-black text-white truncate leading-snug" title="${esc(fr.name)}">
              ${esc(fr.name)}
            </h3>
            ${fr.subtitle ? `<div class="text-[10px] text-[#8c9baa] truncate">${esc(fr.subtitle)}</div>` : ''}
          </div>

          <!-- Iconos de conteo por formato (ej: 3 Pelis · 5 Juegos) -->
          <div class="flex flex-wrap items-center gap-1">
            ${renderFormatBreakdownPills(st.formatBreakdown, true)}
          </div>
        </div>

        <div class="space-y-1.5 pt-2 border-t border-white/[0.06]">
          <div class="flex items-center justify-between text-[10px] sm:text-[11px] font-bold">
            <span class="text-[#9ab] mv-tabular">${st.completedCount}/${st.totalCountable} compl.</span>
            <span class="text-lb-green font-black mv-tabular">${st.pct}%</span>
          </div>
          <div class="progress-track">
            <div class="progress-fill" style="width:${st.pct}%"></div>
          </div>
          ${st.nextEntry ? `
            <div class="text-[10px] text-[#40bcf4] font-bold truncate pt-0.5" title="Siguiente: ${esc(st.nextEntry.work?.title || '')}">
              ▶ ${esc(st.nextEntry.work?.title || '')}
            </div>
          ` : ''}
        </div>
      </div>
    </div>
  `;
}

function renderSingleHubHTML(fr) {
  const st = computeFranchiseStats(fr);
  const stMeta = FR_STATUS.find((x) => x.id === fr.status) || FR_STATUS[1];
  const autoCover = fr.cover || st.uniqueWorks[0]?.coverData || '';
  const validEntries = (fr.entries || []).filter((e) => !!getWorkById(e.itemId));
  const branches = Array.from(new Set(validEntries.map((e) => (e.branch || '').trim()).filter(Boolean)));

  const filtered = validEntries.filter((e) => {
    if (stFR.branchFilter !== 'all' && (e.branch || '') !== stFR.branchFilter) return false;
    if (stFR.canonFilter !== 'all' && (e.canonStatus || 'main') !== stFR.canonFilter) return false;
    return true;
  }).sort((a, b) => {
    if (stFR.sortMode === 'chrono') return (a.chronoOrder || 999) - (b.chronoOrder || 999);
    return (a.releaseOrder || 999) - (b.releaseOrder || 999);
  });

  return `
    <div class="space-y-4">
      <!-- Hero Banner -->
      <div class="rounded-2xl bg-[#141922] border border-white/10 overflow-hidden shadow-xl">
        <div class="p-4 sm:p-5 relative flex flex-col md:flex-row md:items-center justify-between gap-4"
             style="${autoCover ? `background: linear-gradient(90deg, rgba(14,18,24,0.96) 0%, rgba(14,18,24,0.86) 60%, rgba(14,18,24,0.95) 100%), url('${autoCover}') center/cover;` : ''}">
          <div class="space-y-2.5 min-w-0">
            <div class="flex flex-wrap items-center gap-2">
              <button type="button" onclick="FranchisesHub.closeHub()"
                      class="h-8 px-3 rounded-xl bg-white/[0.08] hover:bg-white/[0.16] text-white text-xs font-extrabold flex items-center gap-1.5">
                <i class="fa-solid fa-arrow-left"></i><span>Todas las Franquicias</span>
              </button>
              <span class="px-2.5 py-0.5 rounded-lg text-[10.5px] font-black text-black" style="background:${stMeta.color}">
                ${esc(stMeta.label)}
              </span>
              ${st.avg !== '—' ? `
                <span class="px-2.5 py-0.5 rounded-lg bg-black/60 border border-white/15 text-xs font-black mv-tabular"
                      style="color:${getTrafficColor(st.avg)}">
                  Media ★ ${st.avg}
                </span>
              ` : ''}
            </div>

            <div>
              <h1 class="text-xl sm:text-2xl font-black text-white tracking-tight">${esc(fr.name)}</h1>
              ${fr.subtitle ? `<div class="text-xs font-bold text-[#9ab]">${esc(fr.subtitle)}</div>` : ''}
              ${fr.notes ? `<p class="text-xs text-[#8c9baa] mt-1 max-w-2xl leading-relaxed">${esc(fr.notes)}</p>` : ''}
            </div>

            <!-- Desglose por formatos dentro del Hub -->
            <div class="flex flex-wrap items-center gap-1.5">
              ${renderFormatBreakdownPills(st.formatBreakdown, false)}
            </div>

            ${st.nextEntry ? `
              <div class="inline-flex items-center gap-2 px-3 py-1 rounded-xl bg-[#40bcf4]/15 border border-[#40bcf4]/40 text-xs text-[#e0f2fe] font-bold">
                <i class="fa-solid fa-play text-[#40bcf4] text-[10px]"></i>
                <span>Siguiente en orden: <strong>${esc(st.nextEntry.work?.title || '')}</strong></span>
              </div>
            ` : ''}
          </div>

          <div class="flex flex-col sm:items-end gap-2.5 flex-shrink-0">
            <div class="flex flex-wrap items-center gap-1.5">
              <button type="button" onclick="FranchisesHub.sendToTierList('${fr.id}')"
                      class="h-8 px-3 rounded-xl bg-[#00e054]/15 hover:bg-[#00e054] text-[#00e054] hover:text-black border border-[#00e054]/40 text-[11px] font-extrabold transition-colors">
                <i class="fa-solid fa-ranking-star mr-1"></i>Rankear en Tier List
              </button>
              <button type="button" onclick="FranchisesHub.openFranchiseModal('${fr.id}')"
                      class="h-8 px-3 rounded-xl bg-white/[0.08] hover:bg-white/[0.16] text-white text-[11px] font-bold">
                <i class="fa-solid fa-pen mr-1"></i>Editar Universo
              </button>
              <button type="button" onclick="FranchisesHub.requestDeleteFranchise('${fr.id}')"
                      class="h-8 px-2.5 rounded-xl bg-red-500/15 hover:bg-red-500/30 text-red-300 text-[11px] font-bold">
                <i class="fa-solid fa-trash-can"></i>
              </button>
            </div>

            <div class="w-full sm:w-64 p-2.5 rounded-xl bg-black/55 border border-white/10 space-y-1">
              <div class="flex justify-between text-[10.5px] font-extrabold">
                <span class="text-[#cbd5e1]">${st.completedCount} / ${st.totalCountable} completadas</span>
                <span class="text-[#00e054] mv-tabular">${st.pct}%</span>
              </div>
              <div class="progress-track">
                <div class="progress-fill" style="width:${st.pct}%"></div>
              </div>
              ${st.omittedCount ? `<div class="text-[9.5px] text-[#8c9baa]">${st.omittedCount} edición(es) redundante(s) excluida(s) del %</div>` : ''}
            </div>
          </div>
        </div>
      </div>

      <!-- Controles de Orden Dual + Filtros + Añadir Obras -->
      <div class="p-3.5 rounded-2xl bg-[#14181f] border border-white/[0.08] flex flex-wrap items-center justify-between gap-2.5">
        <div class="flex flex-wrap items-center gap-2">
          <div class="inline-flex p-1 rounded-xl bg-[#0c1015] border border-white/10">
            <button type="button" onclick="FranchisesHub.setSortMode('release')"
                    class="px-3 py-1 rounded-lg text-[11px] font-black transition-colors ${
                      stFR.sortMode === 'release' ? 'bg-[#00e054] text-black' : 'text-[#8c9baa] hover:text-white'
                    }">
              <i class="fa-solid fa-calendar-days mr-1"></i>Lanzamiento Estricto
            </button>
            <button type="button" onclick="FranchisesHub.setSortMode('chrono')"
                    class="px-3 py-1 rounded-lg text-[11px] font-black transition-colors ${
                      stFR.sortMode === 'chrono' ? 'bg-[#c084fc] text-black' : 'text-[#8c9baa] hover:text-white'
                    }">
              <i class="fa-solid fa-hourglass-half mr-1"></i>Cronología Interna
            </button>
          </div>

          ${branches.length > 0 ? `
            <select onchange="FranchisesHub.setBranchFilter(this.value)"
                    class="h-8 px-2.5 rounded-xl bg-[#0c1015] border border-white/10 text-white text-xs font-bold">
              <option value="all">Todas las Ramas (${branches.length})</option>
              ${branches.map((b) => `<option value="${esc(b)}" ${stFR.branchFilter === b ? 'selected' : ''}>🌿 ${esc(b)}</option>`).join('')}
            </select>
          ` : ''}

          <select onchange="FranchisesHub.setCanonFilter(this.value)"
                  class="h-8 px-2.5 rounded-xl bg-[#0c1015] border border-white/10 text-white text-xs font-bold">
            <option value="all">Todo el Canon</option>
            ${CANON_TAGS.map((c) => `<option value="${c.id}" ${stFR.canonFilter === c.id ? 'selected' : ''}>${esc(c.label)}</option>`).join('')}
          </select>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <button type="button" onclick="FranchisesHub.openAddWorksModal('${fr.id}')"
                  class="h-9 px-3 rounded-xl bg-lb-blue hover:opacity-95 text-black text-xs font-black flex items-center gap-1.5">
            <i class="fa-solid fa-check-double"></i><span>+ Vincular de Estantería</span>
          </button>
          <button type="button" onclick="FranchisesHub.searchNewWorkHere('${fr.id}')"
                  class="h-9 px-3 rounded-xl bg-[#00e054] hover:brightness-105 text-black text-xs font-black flex items-center gap-1.5">
            <i class="fa-solid fa-plus"></i><span>+ Nueva Obra aquí</span>
          </button>
        </div>
      </div>

      <!-- Lista Secuencial de Entregas -->
      ${filtered.length === 0 ? `
        <div class="py-12 px-4 rounded-2xl bg-[#131820] border border-dashed border-white/12 text-center space-y-3">
          <p class="text-xs text-[#8c9baa]">No hay entregas visibles en esta línea de tiempo.</p>
          <div class="flex flex-wrap justify-center gap-2">
            <button type="button" onclick="FranchisesHub.openAddWorksModal('${fr.id}')" class="px-4 py-2 rounded-xl bg-lb-blue text-black text-xs font-extrabold">
              Vincular de Estantería
            </button>
            <button type="button" onclick="FranchisesHub.searchNewWorkHere('${fr.id}')" class="px-4 py-2 rounded-xl bg-lb-green text-black text-xs font-extrabold">
              + Agregar Nueva Obra
            </button>
          </div>
        </div>
      ` : `
        <div class="space-y-2.5">
          ${filtered.map((entry, idx) => {
            const w = getWorkById(entry.itemId);
            if (!w) return '';
            const cov = w.coverData || '';
            const rating = Number(w.rating || 0);
            const done = entry.manualDone || isWorkDone(w);
            const canonMeta = CANON_TAGS.find((c) => c.id === (entry.canonStatus || 'main')) || CANON_TAGS[0];
            const edMeta = EDITION_RULES.find((r) => r.id === (entry.editionRule || 'standard')) || EDITION_RULES[0];
            const orderNum = stFR.sortMode === 'chrono' ? (entry.chronoOrder || idx + 1) : (entry.releaseOrder || idx + 1);
            const fmtObj = FORMATS.find((f) => f.id === w.format);
            const platInfo = [entry.platformNote || w.platform || '', w.version || '', w.language || ''].filter(Boolean).join(' · ');

            return `
              <div draggable="true"
                   ondragstart="FranchisesHub.onEntryDragStart(event, '${entry.entryId}')"
                   ondragover="event.preventDefault()"
                   ondrop="FranchisesHub.onEntryDrop(event, '${fr.id}', '${entry.entryId}')"
                   class="mv-fr3-entry p-3 flex flex-col sm:flex-row sm:items-center gap-3 ${entry.editionRule === 'redundant' ? 'is-redundant' : ''}">
                <div class="flex sm:flex-col items-center justify-between sm:justify-center gap-1 sm:w-12 flex-shrink-0">
                  <span class="px-2 py-0.5 rounded-lg bg-[#0b0f14] border border-white/10 text-xs font-black mv-tabular ${stFR.sortMode === 'chrono' ? 'text-[#c084fc]' : 'text-[#00e054]'}">
                    #${orderNum}
                  </span>
                  <div class="flex sm:flex-row gap-1">
                    <button type="button" onclick="FranchisesHub.nudgeEntry('${fr.id}', '${entry.entryId}', -1)"
                            title="Subir posición" class="w-5 h-5 rounded bg-white/[0.06] hover:bg-white/15 text-[9px] text-[#9ab] hover:text-white">▲</button>
                    <button type="button" onclick="FranchisesHub.nudgeEntry('${fr.id}', '${entry.entryId}', 1)"
                            title="Bajar posición" class="w-5 h-5 rounded bg-white/[0.06] hover:bg-white/15 text-[9px] text-[#9ab] hover:text-white">▼</button>
                  </div>
                </div>

                <div onclick="FranchisesHub.openWork('${w.id}')"
                     class="w-12 h-16 rounded-lg overflow-hidden bg-[#0c1015] border border-white/10 flex items-center justify-center flex-shrink-0 cursor-pointer">
                  ${cov ? `<img src="${cov}" loading="lazy" decoding="async" class="w-full h-full object-cover" />` : `<i class="fa-solid fa-film text-xs text-[#4a5664]"></i>`}
                </div>

                <div class="min-w-0 flex-1 space-y-1">
                  <div class="flex flex-wrap items-center gap-1.5">
                    <span onclick="FranchisesHub.openWork('${w.id}')"
                          class="text-sm font-black text-white hover:text-[#40bcf4] cursor-pointer truncate">
                      ${esc(w.title)}
                    </span>
                    ${entry.segmentRange ? `
                      <span class="px-2 py-0.5 rounded-md bg-[#feca57]/20 border border-[#feca57]/45 text-[#feca57] text-[10px] font-black">
                        ${esc(entry.segmentRange)}
                      </span>
                    ` : ''}
                    <span class="px-2 py-0.5 rounded-md text-[10px] font-extrabold border"
                          style="color:${canonMeta.color}; border-color:${canonMeta.color}55; background:${canonMeta.color}15;">
                      ${esc(canonMeta.label)}
                    </span>
                    ${entry.branch ? `
                      <span class="px-2 py-0.5 rounded-md bg-white/[0.07] text-[#cbd5e1] text-[10px] font-bold">
                        🌿 ${esc(entry.branch)}
                      </span>
                    ` : ''}
                  </div>

                  <div class="flex flex-wrap items-center gap-2 text-[11px] text-[#8c9baa]">
                    <span>${esc([fmtObj ? fmtObj.singular : w.format, entry.releaseDate || w.gotyYear || ''].filter(Boolean).join(' · '))}</span>
                    ${platInfo ? `<span class="text-[#40bcf4] font-semibold">· 🎮 ${esc(platInfo)}</span>` : ''}
                    ${entry.editionRule !== 'standard' ? `
                      <span class="font-bold" style="color:${edMeta.color}">· ${esc(edMeta.label)}</span>
                    ` : ''}
                  </div>

                  ${entry.replayReasons?.length ? `
                    <div class="flex flex-wrap gap-1 pt-0.5">
                      ${entry.replayReasons.map((r) => `
                        <span class="px-1.5 py-0.5 rounded bg-[#40bcf4]/15 text-[#93c5fd] text-[9.5px] font-bold">${esc(r)}</span>
                      `).join('')}
                    </div>
                  ` : ''}

                  ${entry.bridgeNote ? `
                    <div class="text-[11px] text-[#e2e8f0] bg-[#0c1016] border-l-2 border-[#feca57] px-2.5 py-1 rounded-r-lg mt-1">
                      <i class="fa-solid fa-route text-[#feca57] text-[10px] mr-1"></i>${esc(entry.bridgeNote)}
                    </div>
                  ` : ''}
                </div>

                <div class="flex items-center gap-2 self-end sm:self-center flex-shrink-0">
                  ${rating > 0 ? `
                    <span class="px-2 py-1 rounded-lg bg-[#0c1015] border border-white/10 text-xs font-black mv-tabular"
                          style="color:${getTrafficColor(rating)}">★ ${rating.toFixed(1)}</span>
                  ` : ''}

                  <button type="button" onclick="FranchisesHub.toggleEntryDone('${fr.id}', '${entry.entryId}')"
                          class="h-8 px-2.5 rounded-xl border text-[11px] font-extrabold transition-colors ${
                            done ? 'bg-[#00e054]/20 border-[#00e054]/50 text-[#00e054]' : 'bg-[#0c1015] border-white/10 text-[#8c9baa] hover:text-white'
                          }">
                    ${done ? '✓ Completada' : 'Pendiente'}
                  </button>

                  <button type="button" onclick="FranchisesHub.openEntryMetaModal('${fr.id}', '${entry.entryId}')"
                          title="Configurar Canon, Orden Cronológico, Tramo o Edición"
                          class="h-8 px-2.5 rounded-xl bg-white/[0.07] hover:bg-white/[0.16] text-white text-xs">
                    <i class="fa-solid fa-sliders"></i>
                  </button>

                  <button type="button" onclick="FranchisesHub.removeEntry('${fr.id}', '${entry.entryId}')"
                          title="Quitar de esta franquicia"
                          class="h-8 px-2 rounded-xl text-[#6e7d8c] hover:text-red-400 text-xs">✕</button>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      `}
    </div>
  `;
}

export function closeFranchiseSubModals() {
  stFR.modal = null;
  const host = document.getElementById('modal-sub');
  if (host) {
    host.classList.add('hidden');
    host.innerHTML = '';
  }
}

function renderFranchiseEditModal() {
  const host = document.getElementById('modal-sub');
  const d = stFR.modal;
  if (!host || !d || d.kind !== 'franchise') return;

  host.innerHTML = `
    <div class="mv-anim-in w-full max-w-lg bg-[#181d24] border border-white/12 rounded-t-2xl sm:rounded-2xl p-5 space-y-4 shadow-2xl">
      <div class="flex items-center justify-between">
        <h3 class="text-sm font-black text-white">${d.id ? 'Editar Franquicia / Universo' : 'Nueva Franquicia / Universo'}</h3>
        <button type="button" onclick="FranchisesHub.closeModal()" class="text-[#8c9baa] hover:text-white"><i class="fa-solid fa-xmark"></i></button>
      </div>

      <div class="flex items-start gap-3.5">
        <label class="w-24 h-24 rounded-2xl overflow-hidden bg-[#0e1218] border border-dashed border-[#00e054]/50 flex flex-col items-center justify-center cursor-pointer flex-shrink-0">
          ${d.cover ? `<img src="${d.cover}" class="w-full h-full object-cover" />` : `<i class="fa-solid fa-image text-[#00e054]"></i><span class="text-[9px] text-[#9ab] mt-1">Banner</span>`}
          <input type="file" accept="image/*" class="hidden" onchange="FranchisesHub.uploadFrCover(this)" />
        </label>
        <div class="flex-1 space-y-2">
          <input type="text" value="${esc(d.name)}" placeholder="Nombre (ej: JoJo's Bizarre Adventure, Persona, Zelda)..."
                 oninput="FranchisesHub.syncModalField('name', this.value)"
                 class="w-full h-9 px-3 rounded-xl bg-[#0e1218] border border-white/12 text-white text-xs font-black focus:outline-none focus:border-[#00e054]" />
          <input type="text" value="${esc(d.subtitle)}" placeholder="Autor / Estudio / Nombre nativo (opcional)..."
                 oninput="FranchisesHub.syncModalField('subtitle', this.value)"
                 class="w-full h-9 px-3 rounded-xl bg-[#0e1218] border border-white/12 text-white text-xs focus:outline-none" />
          <div class="grid grid-cols-2 gap-2">
            <select onchange="FranchisesHub.syncModalField('status', this.value)"
                    class="w-full h-9 px-2.5 rounded-xl bg-[#0e1218] border border-white/12 text-white text-xs font-bold">
              ${FR_STATUS.map((s) => `<option value="${s.id}" ${d.status === s.id ? 'selected' : ''}>${esc(s.label)}</option>`).join('')}
            </select>
            <select onchange="FranchisesHub.syncModalField('formatScope', this.value)"
                    class="w-full h-9 px-2.5 rounded-xl bg-[#0e1218] border border-white/12 text-white text-xs font-bold">
              <option value="mixed" ${d.formatScope === 'mixed' ? 'selected' : ''}>🌐 Mixta</option>
              ${FORMATS.map((f) => `<option value="${f.id}" ${d.formatScope === f.id ? 'selected' : ''}>Solo ${esc(f.name)}</option>`).join('')}
            </select>
          </div>
        </div>
      </div>

      <div class="flex items-center gap-2">
        <input type="url" placeholder="O pega enlace de imagen para el banner y presiona Enter..."
               onkeydown="if(event.key==='Enter'){ event.preventDefault(); FranchisesHub.setCoverUrl(this.value); }"
               class="flex-1 h-8 px-3 rounded-xl bg-[#0e1218] border border-white/10 text-white text-xs focus:outline-none" />
        ${d.cover ? `<button type="button" onclick="FranchisesHub.clearCover()" class="h-8 px-2.5 rounded-xl bg-white/[0.06] text-xs text-[#9ab] hover:text-white">Quitar banner</button>` : ''}
      </div>

      <textarea rows="2" placeholder="Reglas personales de consumo, orden recomendado o notas de continuidad..."
                oninput="FranchisesHub.syncModalField('notes', this.value)"
                class="w-full p-3 rounded-xl bg-[#0e1218] border border-white/12 text-white text-xs focus:outline-none resize-none">${esc(d.notes)}</textarea>

      <div class="flex justify-end gap-2">
        <button type="button" onclick="FranchisesHub.closeModal()" class="h-9 px-4 rounded-xl bg-white/[0.06] text-[#cbd5e1] text-xs font-bold">Cancelar</button>
        <button type="button" onclick="FranchisesHub.saveFranchise()" class="h-9 px-5 rounded-xl bg-[#00e054] text-black text-xs font-black">Guardar</button>
      </div>
    </div>
  `;
  host.classList.remove('hidden');
  host.onclick = (e) => { if (e.target === host) closeFranchiseSubModals(); };
}

function renderAddWorksModal() {
  const host = document.getElementById('modal-sub');
  const md = stFR.modal;
  const fr = md ? getFranchiseById(md.frId) : null;
  if (!host || !fr) return;

  const q = (md.q || '').trim().toLowerCase();
  const linkedCounts = {};
  (fr.entries || []).forEach((e) => { linkedCounts[e.itemId] = (linkedCounts[e.itemId] || 0) + 1; });

  const candidates = appState.items
    .filter((w) => !fr.formatScope || fr.formatScope === 'mixed' || w.format === fr.formatScope)
    .filter((w) => !q || `${w.title || ''} ${w.format || ''} ${w.gotyYear || ''}`.toLowerCase().includes(q))
    .sort((a, b) => (Number(a.gotyYear) || 9999) - (Number(b.gotyYear) || 9999));

  host.innerHTML = `
    <div class="mv-anim-in w-full max-w-xl max-h-[86vh] bg-[#181d24] border border-white/12 rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden">
      <div class="px-5 py-3.5 bg-[#13171d] border-b border-white/[0.08] flex items-center justify-between">
        <div>
          <h3 class="text-sm font-black text-white">Vincular Obras a "${esc(fr.name)}"</h3>
          <p class="text-[11px] text-[#8c9baa]">Puedes añadir una obra más de una vez si la divides por tramos (ej. Eps 1–12 → Película → Eps 13+).</p>
        </div>
        <button type="button" onclick="FranchisesHub.closeModal()" class="text-[#8c9baa] hover:text-white"><i class="fa-solid fa-xmark"></i></button>
      </div>

      <div class="p-3.5 bg-[#13171d]/80 border-b border-white/[0.06]">
        <input id="mv-fr3-aw-q" type="text" value="${esc(md.q)}" placeholder="Buscar en tu estantería por título o año..."
               oninput="FranchisesHub.setAddWorkQuery(this.value)"
               class="w-full h-9 px-3 rounded-xl bg-[#0c1015] border border-white/12 text-white text-xs focus:outline-none focus:border-[#00e054]" />
      </div>

      <div class="flex-1 overflow-y-auto p-4 space-y-1.5">
        ${candidates.length === 0
          ? `<div class="py-8 text-center text-xs text-[#8c9baa]">No se encontraron obras disponibles en tu Estantería.</div>`
          : candidates.map((w) => {
              const cnt = linkedCounts[w.id] || 0;
              return `
                <div class="p-2 rounded-xl bg-[#11151c] border border-white/[0.07] flex items-center gap-3">
                  <div class="w-9 h-12 rounded overflow-hidden bg-[#19202a] flex items-center justify-center flex-shrink-0">
                    ${w.coverData ? `<img src="${w.coverData}" loading="lazy" decoding="async" class="w-full h-full object-cover" />` : `<i class="fa-solid fa-film text-xs text-[#53606e]"></i>`}
                  </div>
                  <div class="min-w-0 flex-1">
                    <div class="text-xs font-black text-white truncate">${esc(w.title)}</div>
                    <div class="text-[10px] text-[#8c9baa]">${esc([w.format || '', w.gotyYear || ''].filter(Boolean).join(' · '))}</div>
                  </div>
                  <div class="flex items-center gap-1.5 flex-shrink-0">
                    ${cnt > 0 ? `<span class="px-2 py-0.5 rounded bg-[#00e054]/20 text-[#00e054] text-[10px] font-black">${cnt}x</span>` : ''}
                    <button type="button" onclick="FranchisesHub.addWorkEntry('${fr.id}', '${w.id}')"
                            class="h-8 px-3 rounded-lg bg-[#00e054] text-black text-[11px] font-black">
                      + ${cnt > 0 ? 'Tramo' : 'Añadir'}
                    </button>
                  </div>
                </div>
              `;
            }).join('')
        }
      </div>

      <div class="px-5 py-3 bg-[#13171d] border-t border-white/[0.08] flex justify-end">
        <button type="button" onclick="FranchisesHub.closeModal()" class="h-9 px-5 rounded-xl bg-[#40bcf4] text-black text-xs font-black">Listo</button>
      </div>
    </div>
  `;
  host.classList.remove('hidden');
  host.onclick = (e) => { if (e.target === host) closeFranchiseSubModals(); };
}

function renderEntryMetaModal() {
  const host = document.getElementById('modal-sub');
  const md = stFR.modal;
  if (!host || !md || md.kind !== 'entry-meta') return;
  const d = md.data;
  const w = getWorkById(d.itemId);

  host.innerHTML = `
    <div class="mv-anim-in w-full max-w-xl max-h-[90vh] bg-[#181d24] border border-white/12 rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden">
      <div class="px-5 py-3.5 bg-[#13171d] border-b border-white/[0.08] flex items-center justify-between">
        <div class="min-w-0">
          <h3 class="text-sm font-black text-white truncate">Configurar Entrega: ${esc(w?.title || 'Obra')}</h3>
          <p class="text-[11px] text-[#8c9baa]">Ajusta orden dual, estatus de canon, tramos y criterio de versión/rejugabilidad.</p>
        </div>
        <button type="button" onclick="FranchisesHub.closeModal()" class="text-[#8c9baa] hover:text-white"><i class="fa-solid fa-xmark"></i></button>
      </div>

      <div class="flex-1 overflow-y-auto p-5 space-y-4">
        <div class="grid grid-cols-3 gap-2.5">
          <div>
            <label class="block text-[10px] font-bold uppercase text-[#8c9baa] mb-1">Orden Lanzamiento</label>
            <input type="number" min="1" value="${d.releaseOrder || 1}"
                   oninput="FranchisesHub.syncEntryField('releaseOrder', Number(this.value))"
                   class="w-full h-9 px-3 rounded-xl bg-[#0e1218] border border-white/12 text-white text-xs font-black" />
          </div>
          <div>
            <label class="block text-[10px] font-bold uppercase text-[#8c9baa] mb-1">Orden Cronológico</label>
            <input type="number" min="1" value="${d.chronoOrder || 1}"
                   oninput="FranchisesHub.syncEntryField('chronoOrder', Number(this.value))"
                   class="w-full h-9 px-3 rounded-xl bg-[#0e1218] border border-white/12 text-white text-xs font-black" />
          </div>
          <div>
            <label class="block text-[10px] font-bold uppercase text-[#8c9baa] mb-1">Fecha / Año</label>
            <input type="text" value="${esc(d.releaseDate || '')}" placeholder="Ej: 2006-07"
                   oninput="FranchisesHub.syncEntryField('releaseDate', this.value)"
                   class="w-full h-9 px-3 rounded-xl bg-[#0e1218] border border-white/12 text-white text-xs" />
          </div>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <label class="block text-[10px] font-bold uppercase text-[#8c9baa] mb-1">Estatus de Canon</label>
            <select onchange="FranchisesHub.syncEntryField('canonStatus', this.value)"
                    class="w-full h-9 px-3 rounded-xl bg-[#0e1218] border border-white/12 text-white text-xs font-bold">
              ${CANON_TAGS.map((c) => `<option value="${c.id}" ${d.canonStatus === c.id ? 'selected' : ''}>${esc(c.label)}</option>`).join('')}
            </select>
          </div>
          <div>
            <label class="block text-[10px] font-bold uppercase text-[#8c9baa] mb-1">Rama / Sub-saga (Opcional)</label>
            <input type="text" value="${esc(d.branch || '')}" placeholder="Ej: Mainline, Spin-off Arena..."
                   oninput="FranchisesHub.syncEntryField('branch', this.value)"
                   class="w-full h-9 px-3 rounded-xl bg-[#0e1218] border border-white/12 text-white text-xs" />
          </div>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <label class="block text-[10px] font-bold uppercase text-[#8c9baa] mb-1">Tramo / Rango (Opcional)</label>
            <input type="text" value="${esc(d.segmentRange || '')}" placeholder="Ej: Tomos 1-8 · Eps 1-14"
                   oninput="FranchisesHub.syncEntryField('segmentRange', this.value)"
                   class="w-full h-9 px-3 rounded-xl bg-[#0e1218] border border-white/12 text-white text-xs" />
          </div>
          <div>
            <label class="block text-[10px] font-bold uppercase text-[#8c9baa] mb-1">Nota de Plataforma / Voces</label>
            <input type="text" value="${esc(d.platformNote || '')}" placeholder="Ej: Steam · PS2 JP · Nestopia"
                   oninput="FranchisesHub.syncEntryField('platformNote', this.value)"
                   class="w-full h-9 px-3 rounded-xl bg-[#0e1218] border border-white/12 text-white text-xs" />
          </div>
        </div>

        <div class="p-3.5 rounded-2xl bg-[#10141b] border border-white/10 space-y-2.5">
          <label class="block text-[10px] font-black uppercase text-[#40bcf4]">Veredicto de Versión / Rejugabilidad</label>
          <select onchange="FranchisesHub.syncEntryField('editionRule', this.value); FranchisesHub.rerenderMeta();"
                  class="w-full h-9 px-3 rounded-xl bg-[#171d26] border border-white/12 text-white text-xs font-bold">
            ${EDITION_RULES.map((r) => `<option value="${r.id}" ${d.editionRule === r.id ? 'selected' : ''}>${esc(r.label)}</option>`).join('')}
          </select>

          ${d.editionRule === 'separate' ? `
            <div class="flex flex-wrap gap-1.5 pt-1">
              ${REPLAY_REASONS.map((reason) => {
                const on = (d.replayReasons || []).includes(reason);
                return `
                  <button type="button" onclick="FranchisesHub.toggleReplayReason('${esc(reason)}')"
                          class="px-2.5 py-1 rounded-lg border text-[10.5px] font-extrabold ${
                            on ? 'bg-[#40bcf4] text-black border-[#40bcf4]' : 'bg-[#0c1015] text-[#8c9baa] border-white/10'
                          }">${esc(reason)}</button>
                `;
              }).join('')}
            </div>
          ` : ''}
        </div>

        <div>
          <label class="block text-[10px] font-bold uppercase text-[#8c9baa] mb-1">Nota de Continuidad / Puente</label>
          <textarea rows="2" oninput="FranchisesHub.syncEntryField('bridgeNote', this.value)"
                    placeholder="Ej: Final canónico Ruta Verdadera · Jugar expansión directo · Ver OVA al terminar..."
                    class="w-full p-3 rounded-xl bg-[#0e1218] border border-white/12 text-white text-xs focus:outline-none resize-none">${esc(d.bridgeNote || '')}</textarea>
        </div>
      </div>

      <div class="px-5 py-3.5 bg-[#13171d] border-t border-white/[0.08] flex justify-end gap-2">
        <button type="button" onclick="FranchisesHub.closeModal()" class="h-9 px-4 rounded-xl bg-white/[0.06] text-[#cbd5e1] text-xs font-bold">Cancelar</button>
        <button type="button" onclick="FranchisesHub.saveEntryMeta()" class="h-9 px-5 rounded-xl bg-[#00e054] text-black text-xs font-black">Guardar Cambios</button>
      </div>
    </div>
  `;
  host.classList.remove('hidden');
  host.onclick = (e) => { if (e.target === host) closeFranchiseSubModals(); };
}

export const FranchisesHub = {
  openHub: openFranchiseHubById,
  closeHub() {
    stFR.activeFranchiseId = null;
    renderFranchisesView();
  },
  closeModal: closeFranchiseSubModals,

  setGridSearch(val) {
    stFR.searchGrid = val || '';
    const pos = document.getElementById('mv-fr3-grid-q')?.selectionStart || stFR.searchGrid.length;
    renderFranchisesView();
    const inp = document.getElementById('mv-fr3-grid-q');
    if (inp) { inp.focus(); inp.setSelectionRange(pos, pos); }
  },
  setGridStatus(st) {
    stFR.statusFilterGrid = st;
    renderFranchisesView();
  },
  setGridScope(sc) {
    stFR.scopeFilterGrid = sc;
    renderFranchisesView();
  },

  setSortMode(mode) { stFR.sortMode = mode; renderFranchisesView(); },
  setBranchFilter(b) { stFR.branchFilter = b; renderFranchisesView(); },
  setCanonFilter(c) { stFR.canonFilter = c; renderFranchisesView(); },

  openWork(workId) {
    openDetailsModal(workId);
  },
  searchNewWorkHere(frId) {
    const fr = getFranchiseById(frId);
    const presetFmt = fr && fr.formatScope && fr.formatScope !== 'mixed' ? fr.formatScope : null;
    openSearchModal(presetFmt, { targetFranchiseId: frId });
  },

  openFranchiseModal(frId = null) {
    const ex = frId ? getFranchiseById(frId) : null;
    stFR.modal = {
      kind: 'franchise',
      id: ex?.id || '',
      name: ex?.name || '',
      subtitle: ex?.subtitle || '',
      status: ex?.status || 'active',
      formatScope: ex?.formatScope || 'mixed',
      cover: ex?.cover || '',
      notes: ex?.notes || ''
    };
    renderFranchiseEditModal();
  },
  syncModalField(k, v) {
    if (stFR.modal) stFR.modal[k] = v;
  },
  async uploadFrCover(input) {
    const file = input?.files?.[0];
    if (!file || !stFR.modal) return;
    stFR.modal.cover = await compressImageFile(file, 860, 0.82);
    renderFranchiseEditModal();
  },
  async setCoverUrl(url) {
    const clean = (url || '').trim();
    if (!clean || !stFR.modal) return;
    stFR.modal.cover = await convertUrlToOfflineBase64(clean, 800, 450);
    renderFranchiseEditModal();
  },
  clearCover() {
    if (!stFR.modal) return;
    stFR.modal.cover = '';
    renderFranchiseEditModal();
  },
  async saveFranchise() {
    const d = stFR.modal;
    if (!d || !d.name.trim()) {
      showToast('Escribe el nombre de la franquicia.', 'info');
      return;
    }
    const list = getHubList();
    if (d.id) {
      const fr = getFranchiseById(d.id);
      if (fr) {
        Object.assign(fr, {
          name: d.name.trim(),
          subtitle: d.subtitle.trim(),
          status: d.status,
          formatScope: d.formatScope || 'mixed',
          cover: d.cover || '',
          notes: d.notes.trim()
        });
      }
    } else {
      const created = {
        id: uid('frn'),
        name: d.name.trim(),
        subtitle: d.subtitle.trim(),
        status: d.status,
        formatScope: d.formatScope || 'mixed',
        cover: d.cover || '',
        notes: d.notes.trim(),
        entries: [],
        createdAt: Date.now()
      };
      list.unshift(created);
      stFR.activeFranchiseId = created.id;
    }
    syncFranchiseMirrors();
    await saveStateToDB();
    closeFranchiseSubModals();
    renderFranchisesView();
    showToast('Franquicia guardada');
  },
  requestDeleteFranchise(frId) {
    const fr = getFranchiseById(frId);
    if (!fr) return;
    openConfirmModal({
      title: `Eliminar "${fr.name}"`,
      message: 'Se eliminará esta franquicia, pero todas tus obras seguirán intactas en tu Estantería.',
      confirmLabel: 'Eliminar',
      onConfirm: async () => {
        appState.settings.franchiseHubV3.list = getHubList().filter((f) => f.id !== frId);
        stFR.activeFranchiseId = null;
        syncFranchiseMirrors();
        await saveStateToDB();
        renderFranchisesView();
        showToast('Franquicia eliminada', 'info');
      }
    });
  },

  openAddWorksModal(frId) {
    stFR.modal = { kind: 'add-works', frId, q: '' };
    renderAddWorksModal();
  },
  setAddWorkQuery(val) {
    if (!stFR.modal) return;
    stFR.modal.q = val || '';
    const pos = document.getElementById('mv-fr3-aw-q')?.selectionStart || stFR.modal.q.length;
    renderAddWorksModal();
    const inp = document.getElementById('mv-fr3-aw-q');
    if (inp) { inp.focus(); inp.setSelectionRange(pos, pos); }
  },
  async addWorkEntry(frId, workId) {
    const fr = getFranchiseById(frId);
    const w = getWorkById(workId);
    if (!fr || !w) return;
    const nextOrder = (fr.entries || []).length + 1;
    fr.entries.push({
      entryId: uid('fre'),
      itemId: workId,
      releaseDate: w.gotyYear || '',
      releaseOrder: nextOrder,
      chronoOrder: nextOrder,
      branch: '',
      canonStatus: 'main',
      editionRule: 'standard',
      replayReasons: [],
      segmentRange: '',
      bridgeNote: '',
      platformNote: w.platform || '',
      manualDone: w.status === 'completed'
    });
    syncFranchiseMirrors();
    await saveStateToDB();
    renderAddWorksModal();
    renderFranchisesView();
  },
  async removeEntry(frId, entryId) {
    const fr = getFranchiseById(frId);
    if (!fr) return;
    fr.entries = (fr.entries || []).filter((e) => e.entryId !== entryId);
    syncFranchiseMirrors();
    await saveStateToDB();
    renderFranchisesView();
  },
  async toggleEntryDone(frId, entryId) {
    const fr = getFranchiseById(frId);
    const entry = fr?.entries?.find((e) => e.entryId === entryId);
    if (!entry) return;
    const w = getWorkById(entry.itemId);
    const currentlyDone = entry.manualDone || isWorkDone(w);
    entry.manualDone = !currentlyDone;
    if (w) w.status = entry.manualDone ? 'completed' : (w.status === 'completed' ? 'backlog' : w.status);
    await saveStateToDB();
    renderFranchisesView();
  },
  async nudgeEntry(frId, entryId, delta) {
    const fr = getFranchiseById(frId);
    if (!fr) return;
    const key = stFR.sortMode === 'chrono' ? 'chronoOrder' : 'releaseOrder';
    const sorted = (fr.entries || []).slice().sort((a, b) => (a[key] || 0) - (b[key] || 0));
    sorted.forEach((e, i) => { e[key] = i + 1; });
    const idx = sorted.findIndex((e) => e.entryId === entryId);
    const target = idx + delta;
    if (idx === -1 || target < 0 || target >= sorted.length) return;
    const tmp = sorted[idx][key];
    sorted[idx][key] = sorted[target][key];
    sorted[target][key] = tmp;
    await saveStateToDB();
    renderFranchisesView();
  },
  onEntryDragStart(e, entryId) {
    stFR.dragEntryId = entryId;
  },
  async onEntryDrop(e, frId, targetEntryId) {
    e.preventDefault();
    const fromId = stFR.dragEntryId;
    stFR.dragEntryId = null;
    if (!fromId || fromId === targetEntryId) return;
    const fr = getFranchiseById(frId);
    if (!fr) return;
    const key = stFR.sortMode === 'chrono' ? 'chronoOrder' : 'releaseOrder';
    const sorted = (fr.entries || []).slice().sort((a, b) => (a[key] || 0) - (b[key] || 0));
    const fromIdx = sorted.findIndex((x) => x.entryId === fromId);
    const toIdx = sorted.findIndex((x) => x.entryId === targetEntryId);
    if (fromIdx > -1 && toIdx > -1) {
      const [moved] = sorted.splice(fromIdx, 1);
      sorted.splice(toIdx, 0, moved);
      sorted.forEach((x, i) => { x[key] = i + 1; });
      await saveStateToDB();
      renderFranchisesView();
    }
  },

  openEntryMetaModal(frId, entryId) {
    const fr = getFranchiseById(frId);
    const entry = fr?.entries?.find((e) => e.entryId === entryId);
    if (!fr || !entry) return;
    stFR.modal = { kind: 'entry-meta', frId, entryId, data: JSON.parse(JSON.stringify(entry)) };
    renderEntryMetaModal();
  },
  rerenderMeta: renderEntryMetaModal,
  syncEntryField(k, v) {
    if (stFR.modal?.data) stFR.modal.data[k] = v;
  },
  toggleReplayReason(reason) {
    const d = stFR.modal?.data;
    if (!d) return;
    if (!Array.isArray(d.replayReasons)) d.replayReasons = [];
    const idx = d.replayReasons.indexOf(reason);
    if (idx > -1) d.replayReasons.splice(idx, 1);
    else d.replayReasons.push(reason);
    renderEntryMetaModal();
  },
  async saveEntryMeta() {
    const md = stFR.modal;
    const fr = md ? getFranchiseById(md.frId) : null;
    const target = fr?.entries?.find((e) => e.entryId === md.entryId);
    if (!target) return;
    Object.assign(target, md.data);
    await saveStateToDB();
    closeFranchiseSubModals();
    renderFranchisesView();
    showToast('Entrega actualizada');
  },

  async sendToTierList(frId) {
    if (window.TierListsModule?.createFromFranchise) {
      await window.TierListsModule.createFromFranchise(frId);
    }
  }
};

window.FranchisesHub = FranchisesHub;
