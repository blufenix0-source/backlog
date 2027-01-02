import { FORMATS, MONTHS_ES, SEASONS_ES } from '../core/config.js';
import { appState, getWorkById, getSeasonByMonth } from '../core/state.js';
import { saveStateToDB } from '../core/db.js';
import {
  esc,
  uid,
  cleanYear,
  cleanMonth,
  getTrafficColor,
  loadCanvasImage,
  drawCoverFit,
  showToast
} from '../core/utils.js';

const BEST_SUB_ID = '__best__';

const gotyUI = {
  activeYear: null,
  subView: 'annual',         // 'annual' | 'seasons'
  seasonalScope: 'all',      // 'all' (Multimedia) | 'active_format'
  activeCategory: 'videojuegos',
  activeSubId: BEST_SUB_ID,
  onlyFilled50: false,
  pickerSlotIndex: null,
  pickerQuery: '',
  seasonPicker: null,        // { seasonId, slot: 'first' | 'second' | 'third', q: '', assignMonth: '' }
  monthBatchOpen: false,
  monthBatchQuery: '',
  draggedSlotIndex: null,
  openSubMenu: false,
  dialog: null
};

function ensureGotyStore() {
  if (!appState.settings.goty || typeof appState.settings.goty !== 'object') {
    appState.settings.goty = { subcategories: {}, rankings: {}, bestLimit: {}, seasonal: {} };
  }
  const g = appState.settings.goty;
  if (!g.subcategories) g.subcategories = {};
  if (!g.rankings) g.rankings = {};
  if (!g.bestLimit) g.bestLimit = {};
  if (!g.seasonal || typeof g.seasonal !== 'object') g.seasonal = {};
  FORMATS.forEach((f) => {
    if (!Array.isArray(g.subcategories[f.id])) g.subcategories[f.id] = [];
  });
  return g;
}

function getAvailableYears() {
  const g = ensureGotyStore();
  const set = new Set();
  (appState.items || []).forEach((it) => {
    const y = cleanYear(it.gotyYear);
    if (y) set.add(y);
  });
  Object.keys(g.rankings).forEach((k) => {
    const y = cleanYear(k.split('::')[0]);
    const arr = g.rankings[k];
    if (y && Array.isArray(arr) && arr.some(Boolean)) set.add(y);
  });
  Object.keys(g.seasonal).forEach((k) => {
    const y = cleanYear(k.split('::')[0]);
    const rec = g.seasonal[k];
    if (y && rec && (rec.first || rec.second || rec.third)) set.add(y);
  });
  return Array.from(set).sort((a, b) => Number(b) - Number(a));
}

function getYearItems(year, categoryFilter = 'all') {
  if (!year) return [];
  return (appState.items || []).filter(
    (it) =>
      cleanYear(it.gotyYear) === String(year) &&
      (categoryFilter === 'all' || it.format === categoryFilter)
  );
}

function getEligibleItems(year, categoryId) {
  return getYearItems(year, categoryId);
}

function getCategorySubs(categoryId) {
  const g = ensureGotyStore();
  return [{ id: BEST_SUB_ID, name: 'Lo Mejor', fixed: true }, ...(g.subcategories[categoryId] || [])];
}

function getRankKey(year, categoryId, subId) {
  return `${year}::${categoryId}::${subId}`;
}

function getActiveLimit(year, categoryId, subId) {
  if (subId !== BEST_SUB_ID) return 10;
  const g = ensureGotyStore();
  return g.bestLimit[`${year}::${categoryId}`] === 50 ? 50 : 10;
}

function getRankingSlots(year, categoryId, subId) {
  const g = ensureGotyStore();
  const limit = getActiveLimit(year, categoryId, subId);
  const key = getRankKey(year, categoryId, subId);
  const raw = Array.isArray(g.rankings[key]) ? g.rankings[key] : [];
  const eligibleIds = new Set(getEligibleItems(year, categoryId).map((i) => i.id));
  const slots = new Array(limit).fill(null);
  for (let i = 0; i < Math.min(raw.length, limit); i++) {
    if (raw[i] && eligibleIds.has(raw[i])) slots[i] = raw[i];
  }
  return slots;
}

function saveRankingSlots(year, categoryId, subId, slots) {
  const g = ensureGotyStore();
  g.rankings[getRankKey(year, categoryId, subId)] = slots.slice();
}

function getSeasonalScopeKey(activeFmtId) {
  return gotyUI.seasonalScope === 'all' ? 'all' : activeFmtId;
}

function getSeasonRecord(year, scopeKey, seasonId) {
  const g = ensureGotyStore();
  const key = `${year}::${scopeKey}::${seasonId}`;
  if (!g.seasonal[key] || typeof g.seasonal[key] !== 'object') {
    g.seasonal[key] = { first: '', second: '', third: '' };
  }
  const rec = g.seasonal[key];
  ['first', 'second', 'third'].forEach((slot) => {
    const w = rec[slot] ? getWorkById(rec[slot]) : null;
    if (!w || cleanYear(w.gotyYear) !== String(year) || (scopeKey !== 'all' && w.format !== scopeKey)) {
      rec[slot] = '';
    }
  });
  return rec;
}

export function closeGotyModals() {
  gotyUI.pickerSlotIndex = null;
  gotyUI.seasonPicker = null;
  gotyUI.monthBatchOpen = false;
  gotyUI.dialog = null;
  gotyUI.openSubMenu = false;

  const pHost = document.getElementById('modal-picker');
  if (pHost) { pHost.classList.add('hidden'); pHost.innerHTML = ''; }
  const sHost = document.getElementById('modal-sub');
  if (sHost) { sHost.classList.add('hidden'); sHost.innerHTML = ''; }
}

export function renderGotyView() {
  ensureGotyStore();
  const host = document.getElementById('view-goty');
  if (!host) return;

  const years = getAvailableYears();
  if (!years.includes(gotyUI.activeYear)) {
    gotyUI.activeYear = years[0] || null;
  }

  if (!FORMATS.some((f) => f.id === gotyUI.activeCategory)) {
    gotyUI.activeCategory = 'videojuegos';
  }
  const subs = getCategorySubs(gotyUI.activeCategory);
  if (!subs.some((s) => s.id === gotyUI.activeSubId)) {
    gotyUI.activeSubId = BEST_SUB_ID;
  }

  const activeFmt = FORMATS.find((f) => f.id === gotyUI.activeCategory) || FORMATS[0];
  const activeSub = subs.find((s) => s.id === gotyUI.activeSubId) || subs[0];

  const modeSwitcherHTML = `
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div class="inline-flex bg-[#14181c] p-1 rounded-xl border border-white/[0.09] overflow-x-auto mv-no-scrollbar max-w-full">
        <button type="button" class="px-3 py-1.5 rounded-lg text-xs font-extrabold bg-[#262f3a] text-[#feca57] flex items-center gap-1.5 shadow-sm whitespace-nowrap">
          <i class="fa-solid fa-trophy"></i><span>El GOTY (Estreno)</span>
        </button>
        <button type="button" onclick="App.switchTab('consumed', false)"
                class="px-3 py-1.5 rounded-lg text-xs font-bold text-[#9ab] hover:text-white flex items-center gap-1.5 transition-colors whitespace-nowrap">
          <i class="fa-solid fa-calendar-check text-[#40bcf4]"></i><span>Mi Año (Consumo)</span>
        </button>
        <button type="button" onclick="App.switchTab('goats', false)"
                class="px-3 py-1.5 rounded-lg text-xs font-bold text-[#9ab] hover:text-white flex items-center gap-1.5 transition-colors whitespace-nowrap">
          <i class="fa-solid fa-crown text-[#c084fc]"></i><span>Los GOATs (Histórico)</span>
        </button>
      </div>

      ${gotyUI.activeYear ? `
        <button type="button" onclick="GotyRelease.openMonthBatchModal()"
                class="h-8 px-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs font-bold text-[#dce4ec] flex items-center gap-1.5">
          <i class="fa-solid fa-calendar-days text-amber-400"></i>
          <span>Asignar meses de ${esc(gotyUI.activeYear)}</span>
        </button>
      ` : ''}
    </div>
  `;

  if (!gotyUI.activeYear) {
    host.innerHTML = `
      ${modeSwitcherHTML}
      <div class="bg-[#1b2128] rounded-2xl border border-white/[0.08] p-8 sm:p-12 text-center space-y-4 shadow-xl">
        <div class="w-14 h-14 rounded-2xl bg-amber-400/10 border border-amber-400/30 text-amber-400 mx-auto flex items-center justify-center text-2xl">
          <i class="fa-solid fa-trophy"></i>
        </div>
        <div class="space-y-1.5 max-w-md mx-auto">
          <h1 class="text-xl font-extrabold text-white tracking-tight">El GOTY — Premios Anuales y por Temporada</h1>
          <p class="text-xs sm:text-sm text-[#9ab] leading-relaxed">
            Aún no has asignado año de lanzamiento a ninguna obra. Entra a tu <strong class="text-white">Estantería</strong> y toca <span class="px-1.5 py-0.5 rounded bg-white/10 text-amber-400 font-bold text-[11px]">+ Año</span> debajo de cualquier portada para elegir su año y mes opcional.
          </p>
        </div>
        <button type="button" onclick="App.switchTab('catalog', false)"
                class="px-4 py-2.5 rounded-xl bg-[#00e054] hover:bg-[#00c84b] text-black font-bold text-xs inline-flex items-center gap-2 shadow">
          <i class="fa-solid fa-layer-group"></i><span>Ir a mi Estantería</span>
        </button>
      </div>
    `;
    return;
  }

  const year = gotyUI.activeYear;
  const scopeKey = getSeasonalScopeKey(activeFmt.id);
  const crownedSeasonsCount = SEASONS_ES.filter((s) => !!getSeasonRecord(year, scopeKey, s.id).first).length;

  host.innerHTML = `
    <div class="space-y-4 w-full">
      ${modeSwitcherHTML}

      <!-- Barra de Años + Conmutador Anual vs 4 Temporadas -->
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div class="flex items-center gap-2 overflow-x-auto mv-no-scrollbar pb-0.5">
          ${years.map((y) => {
            const isAct = y === year;
            const yTotal = getYearItems(y, 'all').length;
            return `
              <button type="button" onclick="GotyRelease.setYear('${y}')"
                      class="flex-shrink-0 px-3.5 py-2 rounded-xl text-xs font-extrabold transition-all flex items-center gap-2 border mv-tabular ${
                        isAct
                          ? 'bg-amber-400/15 text-amber-300 border-amber-400/45 shadow-sm'
                          : 'bg-[#1b2128] text-[#9ab] hover:text-white border-white/[0.06]'
                      }">
                <i class="fa-solid fa-trophy text-[10px] ${isAct ? 'text-amber-400' : 'text-[#5b6877]'}"></i>
                <span>${y}</span>
                <span class="text-[10px] px-1.5 py-0.5 rounded-md ${isAct ? 'bg-black/30 text-amber-200' : 'bg-white/[0.04] text-[#7c8a99]'}">${yTotal}</span>
              </button>
            `;
          }).join('')}
        </div>

        <div class="inline-flex bg-[#14181c] p-1 rounded-xl border border-white/10 self-start sm:self-auto flex-shrink-0">
          <button type="button" onclick="GotyRelease.setSubView('annual')"
                  class="px-3 py-1.5 rounded-lg text-xs font-extrabold transition-colors flex items-center gap-1.5 ${
                    gotyUI.subView === 'annual' ? 'bg-amber-400 text-black shadow' : 'text-[#9ab] hover:text-white'
                  }">
            <i class="fa-solid fa-medal"></i><span>Ranking Anual</span>
          </button>
          <button type="button" onclick="GotyRelease.setSubView('seasons')"
                  class="px-3 py-1.5 rounded-lg text-xs font-extrabold transition-colors flex items-center gap-1.5 ${
                    gotyUI.subView === 'seasons' ? 'bg-[#fb923c] text-black shadow' : 'text-[#9ab] hover:text-white'
                  }">
            <i class="fa-solid fa-leaf"></i><span>Por Temporadas (${crownedSeasonsCount}/4)</span>
          </button>
        </div>
      </div>

      <!-- Selector de las 6 Categorías -->
      <div class="grid grid-cols-3 sm:grid-cols-6 gap-2">
        ${FORMATS.map((fmt) => {
          const isAct = fmt.id === activeFmt.id;
          const cnt = getEligibleItems(year, fmt.id).length;
          return `
            <button type="button" onclick="GotyRelease.setCategory('${fmt.id}')"
                    class="p-2.5 rounded-xl border text-left transition-all flex flex-col justify-between gap-1.5 min-w-0 ${
                      isAct ? 'bg-[#232b35] border-white/20 shadow-md' : 'bg-[#181e25] border-white/[0.06] hover:bg-[#1e252e]'
                    }">
              <div class="flex items-center justify-between gap-1">
                <i class="fa-solid ${fmt.icon} text-xs" style="color:${isAct ? fmt.accent : '#6e7d8c'}"></i>
                <span class="text-[10px] font-bold px-1.5 py-0.5 rounded-md mv-tabular ${cnt > 0 ? 'bg-black/35 text-white' : 'bg-white/[0.03] text-[#5b6877]'}">${cnt}</span>
              </div>
              <span class="text-[11px] font-bold truncate ${isAct ? 'text-white' : 'text-[#8c9baa]'}">${esc(fmt.name)}</span>
            </button>
          `;
        }).join('')}
      </div>

      ${gotyUI.subView === 'seasons'
        ? renderSeasonalGotyBoardHTML(year, activeFmt)
        : renderAnnualGotyBoardHTML(year, activeFmt, activeSub, subs)}
    </div>
  `;

  renderGotyModalsIfOpen(year, activeFmt, activeSub);
}

/* --------------------------------------------------------------------------
 * VISTA A: EL GOTY POR TEMPORADAS (INVIERNO · PRIMAVERA · VERANO · OTOÑO)
 * -------------------------------------------------------------------------- */
function renderSeasonalGotyBoardHTML(year, activeFmt) {
  const scopeKey = getSeasonalScopeKey(activeFmt.id);
  const scopeItems = getYearItems(year, scopeKey);
  const withoutMonthCount = scopeItems.filter((it) => !cleanMonth(it.gotyMonth)).length;
  const scopeTitle = scopeKey === 'all' ? 'Multimedia (6 Formatos)' : activeFmt.name;
  const anyCrowned = SEASONS_ES.some((s) => {
    const r = getSeasonRecord(year, scopeKey, s.id);
    return Boolean(r.first || r.second || r.third);
  });

  return `
    <div class="space-y-4">
      <!-- Barra de Control de Temporadas -->
      <div class="bg-[#1b2128] rounded-2xl border border-white/[0.08] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 shadow-lg">
        <div class="space-y-1">
          <div class="flex flex-wrap items-center gap-2">
            <h2 class="text-base sm:text-lg font-black text-white">
              Temporadas ${esc(year)} — ${esc(scopeTitle)}
            </h2>
            ${withoutMonthCount > 0 ? `
              <button type="button" onclick="GotyRelease.openMonthBatchModal()"
                      class="px-2 py-0.5 rounded-md bg-amber-400/15 hover:bg-amber-400/25 text-amber-300 border border-amber-400/30 text-[10.5px] font-extrabold mv-tabular">
                ${withoutMonthCount} sin mes asignado → Asignar
              </button>
            ` : ''}
          </div>
          <p class="text-xs text-[#8c9baa]">
            Tus obras con mes de salida se agrupan solas en Invierno (Ene–Mar), Primavera (Abr–Jun), Verano (Jul–Sep) y Otoño (Oct–Dic).
          </p>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <!-- Conmutador Multimedia vs Solo Categoría -->
          <div class="inline-flex bg-[#12161b] p-0.5 rounded-xl border border-white/10 text-[11px]">
            <button type="button" onclick="GotyRelease.setSeasonalScope('all')"
                    class="px-2.5 py-1.5 rounded-lg font-bold transition-colors ${
                      gotyUI.seasonalScope === 'all' ? 'bg-[#262f3a] text-white' : 'text-[#8c9baa] hover:text-white'
                    }">🌐 Multimedia</button>
            <button type="button" onclick="GotyRelease.setSeasonalScope('active_format')"
                    class="px-2.5 py-1.5 rounded-lg font-bold transition-colors ${
                      gotyUI.seasonalScope !== 'all' ? 'bg-[#262f3a] text-white' : 'text-[#8c9baa] hover:text-white'
                    }">Solo ${esc(activeFmt.name)}</button>
          </div>

          <button type="button" onclick="GotyRelease.autoCrownSeasons()"
                  class="h-8 px-3 rounded-xl bg-[#fb923c]/15 hover:bg-[#fb923c] text-[#fdba74] hover:text-black border border-[#fb923c]/40 text-xs font-extrabold transition-colors">
            <i class="fa-solid fa-wand-magic-sparkles mr-1"></i>Auto-coronar
          </button>
          <button type="button" onclick="GotyRelease.sendSeasonsToAnnual()"
                  class="h-8 px-3 rounded-xl bg-white/[0.07] hover:bg-white/[0.14] text-white text-xs font-bold border border-white/10">
            <i class="fa-solid fa-trophy text-amber-400 mr-1"></i>Enviar al Anual
          </button>
          <button type="button" onclick="GotyRelease.exportSeasonalPNG()" ${!anyCrowned ? 'disabled' : ''}
                  class="h-8 px-3 rounded-xl bg-[#00e054] hover:bg-[#00c84b] disabled:opacity-35 text-black text-xs font-extrabold flex items-center gap-1.5">
            <i class="fa-solid fa-download text-[11px]"></i><span>PNG</span>
          </button>
        </div>
      </div>

      <!-- Cuadrícula 2x2 de las 4 Temporadas -->
      <div class="grid grid-cols-1 md:grid-cols-2 gap-3.5">
        ${SEASONS_ES.map((sea) => {
          const rec = getSeasonRecord(year, scopeKey, sea.id);
          const w1 = rec.first ? getWorkById(rec.first) : null;
          const w2 = rec.second ? getWorkById(rec.second) : null;
          const w3 = rec.third ? getWorkById(rec.third) : null;
          const seasonPool = scopeItems.filter((it) => sea.months.includes(cleanMonth(it.gotyMonth)));

          return `
            <div class="rounded-2xl bg-[#181e26] border border-white/[0.09] overflow-hidden flex flex-col shadow-lg">
              <!-- Cabecera de la Temporada -->
              <div class="px-4 py-3 bg-[#13171e] border-b border-white/[0.07] flex items-center justify-between gap-2">
                <div class="flex items-center gap-2.5">
                  <span class="w-8 h-8 rounded-xl bg-black/40 border border-white/10 flex items-center justify-center text-base">
                    ${sea.emoji}
                  </span>
                  <div>
                    <h3 class="text-sm font-black text-white leading-tight" style="color:${sea.color}">
                      ${esc(sea.name)} ${esc(year)}
                    </h3>
                    <span class="text-[10.5px] font-semibold text-[#8c9baa]">${esc(sea.rangeLabel)}</span>
                  </div>
                </div>
                <span class="px-2.5 py-1 rounded-lg bg-black/35 border border-white/[0.07] text-[11px] font-extrabold text-[#dce4ec] mv-tabular">
                  ${seasonPool.length} ${seasonPool.length === 1 ? 'estreno' : 'estrenos'}
                </span>
              </div>

              <!-- Cuerpo: Campeón #1 + Podio #2 y #3 -->
              <div class="p-3.5 space-y-2.5 flex-1 flex flex-col justify-between">
                ${w1 ? renderSeasonWinnerSlotHTML(sea, 'first', 1, w1) : `
                  <button type="button" onclick="GotyRelease.openSeasonPicker('${sea.id}', 'first')"
                          class="h-28 rounded-xl border-2 border-dashed border-white/15 hover:border-amber-400/60 bg-[#11151b] text-[#8c9baa] hover:text-white text-xs font-extrabold flex flex-col items-center justify-center gap-1.5 transition-colors">
                    <i class="fa-solid fa-crown text-amber-400 text-base"></i>
                    <span>Elegir Campeón #1 de ${esc(sea.name)}</span>
                  </button>
                `}

                <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  ${w2 ? renderSeasonRunnerSlotHTML(sea, 'second', 2, w2) : `
                    <button type="button" onclick="GotyRelease.openSeasonPicker('${sea.id}', 'second')"
                            class="h-12 px-3 rounded-xl border border-dashed border-white/12 hover:border-white/30 bg-[#12171e] text-[#7c8a99] hover:text-white text-[11px] font-bold flex items-center justify-center gap-1.5">
                      <span>🥈 Elegir #2</span>
                    </button>
                  `}
                  ${w3 ? renderSeasonRunnerSlotHTML(sea, 'third', 3, w3) : `
                    <button type="button" onclick="GotyRelease.openSeasonPicker('${sea.id}', 'third')"
                            class="h-12 px-3 rounded-xl border border-dashed border-white/12 hover:border-white/30 bg-[#12171e] text-[#7c8a99] hover:text-white text-[11px] font-bold flex items-center justify-center gap-1.5">
                      <span>🥉 Elegir #3</span>
                    </button>
                  `}
                </div>

                ${seasonPool.length > 0 ? `
                  <div class="pt-2 border-t border-white/[0.06] flex items-center gap-1.5 overflow-x-auto mv-no-scrollbar">
                    <span class="text-[10px] font-bold text-[#6e7d8c] flex-shrink-0">Salieron aquí:</span>
                    ${seasonPool.slice(0, 8).map((it) => {
                      const mObj = MONTHS_ES.find((m) => m.id === cleanMonth(it.gotyMonth));
                      return `
                        <span class="px-2 py-0.5 rounded bg-black/35 border border-white/[0.06] text-[10px] text-[#cbd5e1] truncate max-w-[135px] flex-shrink-0"
                              title="${esc(it.title)} (${mObj ? mObj.name : ''})">
                          ${mObj ? `<strong class="text-amber-300">${mObj.short}</strong> · ` : ''}${esc(it.title)}
                        </span>
                      `;
                    }).join('')}
                    ${seasonPool.length > 8 ? `<span class="text-[10px] text-[#6e7d8c] flex-shrink-0">+${seasonPool.length - 8}</span>` : ''}
                  </div>
                ` : ''}
              </div>
            </div>
          `;
        }).join('')}
      </div>
    </div>
  `;
}

function renderSeasonWinnerSlotHTML(sea, slotKey, rank, work) {
  const fmt = FORMATS.find((f) => f.id === work.format);
  const mObj = MONTHS_ES.find((m) => m.id === cleanMonth(work.gotyMonth));
  const val = Number(work.rating || 0);

  return `
    <div class="p-2.5 rounded-xl bg-gradient-to-r from-amber-400/12 via-[#131820] to-[#131820] border border-amber-400/45 flex items-center gap-3">
      <div onclick="GotyRelease.openSeasonPicker('${sea.id}', '${slotKey}')"
           class="w-16 h-24 rounded-lg overflow-hidden bg-[#0e1217] border border-white/20 flex-shrink-0 cursor-pointer shadow-lg">
        <img src="${work.coverData || ''}" alt="${esc(work.title)}" loading="lazy" decoding="async" class="w-full h-full object-cover" />
      </div>
      <div class="min-w-0 flex-1 space-y-1">
        <div class="flex flex-wrap items-center gap-1.5">
          <span class="px-2 py-0.5 rounded bg-amber-400 text-black text-[9.5px] font-black uppercase">
            <i class="fa-solid fa-crown mr-1"></i>#${rank} ${esc(sea.name)}
          </span>
          ${mObj ? `<span class="px-1.5 py-0.5 rounded bg-white/[0.08] text-[9.5px] font-bold text-[#dce4ec]">${esc(mObj.short)}</span>` : ''}
          ${fmt ? `<i class="fa-solid ${fmt.icon} text-[10px]" style="color:${fmt.accent}" title="${esc(fmt.name)}"></i>` : ''}
        </div>
        <h4 onclick="GotyRelease.openSeasonPicker('${sea.id}', '${slotKey}')"
            class="text-xs sm:text-sm font-black text-white truncate cursor-pointer hover:text-amber-300" title="${esc(work.title)}">
          ${esc(work.title)}
        </h4>
        ${val > 0 ? `
          <span class="inline-block text-xs font-black mv-tabular" style="color:${getTrafficColor(val)}">★ ${val.toFixed(1)} / 10</span>
        ` : `<span class="text-[10.5px] text-[#6e7d8c]">Sin calificación</span>`}
      </div>
      <button type="button" onclick="GotyRelease.clearSeasonSlot('${sea.id}', '${slotKey}')"
              class="w-7 h-7 rounded-lg text-[#7c8a99] hover:text-red-400 hover:bg-red-500/10 text-xs flex items-center justify-center flex-shrink-0">
        ✕
      </button>
    </div>
  `;
}

function renderSeasonRunnerSlotHTML(sea, slotKey, rank, work) {
  const val = Number(work.rating || 0);
  const medal = rank === 2 ? '🥈' : '🥉';
  return `
    <div class="px-2.5 py-1.5 rounded-xl bg-[#12171e] border border-white/12 flex items-center gap-2 min-w-0">
      <span class="text-xs flex-shrink-0">${medal}</span>
      <img src="${work.coverData || ''}" loading="lazy" decoding="async"
           onclick="GotyRelease.openSeasonPicker('${sea.id}', '${slotKey}')"
           class="w-7 h-10 rounded object-cover border border-white/15 flex-shrink-0 cursor-pointer" />
      <div onclick="GotyRelease.openSeasonPicker('${sea.id}', '${slotKey}')" class="min-w-0 flex-1 cursor-pointer">
        <div class="text-[11px] font-bold text-white truncate hover:text-amber-300">${esc(work.title)}</div>
        ${val > 0 ? `<div class="text-[9.5px] font-black mv-tabular" style="color:${getTrafficColor(val)}">★ ${val.toFixed(1)}</div>` : ''}
      </div>
      <button type="button" onclick="GotyRelease.clearSeasonSlot('${sea.id}', '${slotKey}')"
              class="text-[#6e7d8c] hover:text-red-400 text-[10px] px-1">✕</button>
    </div>
  `;
}

/* --------------------------------------------------------------------------
 * VISTA B: RANKING ANUAL CLÁSICO (TOP 10 / TOP 50 POR FORMATO)
 * -------------------------------------------------------------------------- */
function renderAnnualGotyBoardHTML(year, activeFmt, activeSub, subs) {
  const isBestSub = activeSub.id === BEST_SUB_ID;
  const eligible = getEligibleItems(year, activeFmt.id);
  const limit = getActiveLimit(year, activeFmt.id, activeSub.id);
  const slots = getRankingSlots(year, activeFmt.id, activeSub.id);
  const filledCount = slots.filter(Boolean).length;
  const byId = new Map(eligible.map((i) => [i.id, i]));

  const listIndices = [];
  for (let i = 3; i < limit; i++) {
    if (limit === 50 && gotyUI.onlyFilled50 && !slots[i]) continue;
    listIndices.push(i);
  }

  return `
    <div class="bg-[#1b2128] rounded-2xl border border-white/[0.08] shadow-lg overflow-visible">
      <div class="px-4 sm:px-5 pt-4 pb-3 flex flex-wrap items-center justify-between gap-3">
        <div class="min-w-0">
          <div class="flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest text-amber-400">
            <span>Premios ${year}</span>
            <span class="text-white/20">•</span>
            <span class="text-[#9ab]">${eligible.length} ${eligible.length === 1 ? 'elegible' : 'elegibles'}</span>
          </div>
          <div class="flex items-center gap-2 mt-0.5">
            <h2 class="text-lg sm:text-xl font-extrabold text-white tracking-tight truncate">
              ${esc(activeFmt.name)} — ${esc(activeSub.name)}
            </h2>
            ${!isBestSub ? `
              <div class="relative mv-goty-menu-wrap">
                <button type="button" onclick="GotyRelease.toggleSubMenu(event)"
                        class="w-7 h-7 rounded-lg text-[#7c8a99] hover:text-white hover:bg-white/[0.07] flex items-center justify-center">
                  <i class="fa-solid fa-ellipsis text-xs"></i>
                </button>
                ${gotyUI.openSubMenu ? `
                  <div class="mv-anim-in absolute left-0 mt-1.5 w-44 rounded-xl bg-[#222a33] border border-white/10 shadow-2xl py-1.5 z-40 text-xs">
                    <button type="button" onclick="GotyRelease.openDialog('renameSub')" class="w-full px-3.5 py-2 text-left text-white hover:bg-white/[0.07] flex items-center gap-2">
                      <i class="fa-solid fa-pen text-[#9ab] w-3.5"></i><span>Renombrar</span>
                    </button>
                    <div class="my-1 border-t border-white/[0.07]"></div>
                    <button type="button" onclick="GotyRelease.openDialog('deleteSub')" class="w-full px-3.5 py-2 text-left text-red-300 hover:bg-red-500/15 flex items-center gap-2">
                      <i class="fa-solid fa-trash-can w-3.5"></i><span>Eliminar</span>
                    </button>
                  </div>
                ` : ''}
              </div>
            ` : ''}
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-1.5">
          <button type="button" onclick="GotyRelease.autoFill()" ${eligible.length === 0 ? 'disabled' : ''}
                  class="h-8 px-2.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] disabled:opacity-35 text-[#dce4ec] text-xs font-semibold border border-white/[0.08] flex items-center gap-1.5">
            <i class="fa-solid fa-wand-magic-sparkles text-amber-400 text-[11px]"></i>
            <span class="hidden sm:inline">Auto-llenar</span>
          </button>
          <button type="button" onclick="GotyRelease.openDialog('clearBoard')" ${filledCount === 0 ? 'disabled' : ''}
                  class="h-8 px-2.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] disabled:opacity-35 text-[#9ab] hover:text-white text-xs font-semibold border border-white/[0.08]">
            Vaciar
          </button>
          <button type="button" onclick="GotyRelease.exportPNG()" ${filledCount === 0 ? 'disabled' : ''}
                  class="h-8 px-3 rounded-lg bg-[#00e054] hover:bg-[#00c84b] disabled:opacity-35 text-black text-xs font-bold flex items-center gap-1.5 shadow-sm">
            <i class="fa-solid fa-download text-[11px]"></i><span>PNG</span>
          </button>
        </div>
      </div>

      <div class="px-4 sm:px-5 border-t border-white/[0.06] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div class="flex items-center gap-1 overflow-x-auto mv-no-scrollbar -mb-px pt-1">
          ${subs.map((sub) => {
            const isAct = sub.id === activeSub.id;
            const cnt = getRankingSlots(year, activeFmt.id, sub.id).filter(Boolean).length;
            return `
              <button type="button" onclick="GotyRelease.setSub('${sub.id}')"
                      class="flex-shrink-0 px-3 py-2.5 text-xs font-semibold transition-colors flex items-center gap-1.5 border-b-2 ${
                        isAct ? 'text-white border-amber-400' : 'text-[#8c9baa] hover:text-white border-transparent'
                      }">
                ${sub.fixed ? `<i class="fa-solid fa-crown text-[10px] ${isAct ? 'text-amber-400' : 'text-[#6e7d8c]'}"></i>` : ''}
                <span>${esc(sub.name)}</span>
                ${cnt > 0 ? `<span class="text-[10px] mv-tabular ${isAct ? 'text-amber-300' : 'text-[#637180]'}">${cnt}</span>` : ''}
              </button>
            `;
          }).join('')}

          <button type="button" onclick="GotyRelease.openDialog('createSub')"
                  class="flex-shrink-0 ml-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-[#7c8a99] hover:text-white hover:bg-white/[0.05] flex items-center gap-1">
            <i class="fa-solid fa-plus text-[10px]"></i><span>Subcategoría</span>
          </button>
        </div>

        <div class="flex items-center justify-between sm:justify-end gap-2 py-2 sm:py-1.5 border-t sm:border-t-0 border-white/[0.05]">
          ${isBestSub ? `
            <div class="inline-flex bg-[#14181c] p-0.5 rounded-lg border border-white/[0.07] text-[11px]">
              <button type="button" onclick="GotyRelease.setLimit(10)"
                      class="px-2.5 py-1 rounded-md font-bold ${limit === 10 ? 'bg-amber-400 text-black' : 'text-[#8c9baa] hover:text-white'}">Top 10</button>
              <button type="button" onclick="GotyRelease.setLimit(50)"
                      class="px-2.5 py-1 rounded-md font-bold ${limit === 50 ? 'bg-amber-400 text-black' : 'text-[#8c9baa] hover:text-white'}">Top 50</button>
            </div>
          ` : `
            <span class="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-[#14181c] text-[#9ab] border border-white/[0.06]">Top 10</span>
          `}
          <span class="text-[11px] font-semibold text-[#8c9baa] mv-tabular">${filledCount}/${limit}</span>
        </div>
      </div>
    </div>

    ${eligible.length === 0 ? `
      <div class="bg-[#1b2128]/70 border border-dashed border-white/15 rounded-2xl p-6 text-center space-y-2">
        <p class="text-sm font-bold text-white">No tienes obras de ${esc(activeFmt.name)} marcadas en ${year}</p>
        <p class="text-xs text-[#9ab]">Entra a <strong>${esc(activeFmt.name)}</strong> en tu Estantería y asigna el año <strong>${year}</strong> a las obras que quieras nominar.</p>
      </div>
    ` : `
      <div class="space-y-2.5">
        <div class="flex items-center justify-between px-1">
          <h3 class="text-xs font-extrabold uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
            <i class="fa-solid fa-medal"></i><span>Podio Principal</span>
          </h3>
          <span class="text-[11px] text-[#7c8a99]">Arrastra entre puestos para intercambiar</span>
        </div>

        <div class="grid grid-cols-2 md:grid-cols-3 gap-2.5 sm:gap-3.5 items-end">
          ${renderPodiumCard(0, slots[0] ? byId.get(slots[0]) : null, activeFmt, isBestSub)}
          ${renderPodiumCard(1, slots[1] ? byId.get(slots[1]) : null, activeFmt, isBestSub)}
          ${renderPodiumCard(2, slots[2] ? byId.get(slots[2]) : null, activeFmt, isBestSub)}
        </div>
      </div>

      <div class="space-y-2.5 pt-2">
        <div class="flex flex-wrap items-center justify-between gap-2 px-1">
          <h3 class="text-xs font-extrabold uppercase tracking-wider text-[#9ab] flex items-center gap-1.5">
            <i class="fa-solid fa-list-ol text-[#40bcf4]"></i><span>Ranking #4 — #${limit}</span>
          </h3>

          ${limit === 50 ? `
            <div class="inline-flex bg-[#1b2128] p-0.5 rounded-lg border border-white/[0.08] text-[11px]">
              <button type="button" onclick="GotyRelease.setOnlyFilled50(false)"
                      class="px-2.5 py-1 rounded-md font-semibold ${!gotyUI.onlyFilled50 ? 'bg-[#2a333e] text-white' : 'text-[#8c9baa] hover:text-white'}">Todos (4–50)</button>
              <button type="button" onclick="GotyRelease.setOnlyFilled50(true)"
                      class="px-2.5 py-1 rounded-md font-semibold ${gotyUI.onlyFilled50 ? 'bg-[#2a333e] text-white' : 'text-[#8c9baa] hover:text-white'}">Solo ocupados</button>
            </div>
          ` : ''}
        </div>

        <div class="space-y-2">
          ${listIndices.length === 0
            ? `<div class="bg-[#1b2128]/50 border border-dashed border-white/10 rounded-xl p-5 text-center text-xs text-[#8c9baa]">
                 No hay puestos ocupados entre #4 y #50 aún. Cambia a "Todos (4–50)" para añadir obras.
               </div>`
            : listIndices.map((idx) => renderUniformRankRow(idx, slots[idx] ? byId.get(slots[idx]) : null, limit)).join('')
          }
        </div>
      </div>
    `}
  `;
}

function renderPodiumCard(slotIdx, item, fmt, isBestSub) {
  const rank = slotIdx + 1;
  const isFirst = rank === 1;
  const isSecond = rank === 2;

  const layoutCls = isFirst
    ? 'col-span-2 md:col-span-1 order-1 md:order-2 mv-goty-podium-1'
    : isSecond
      ? 'col-span-1 order-2 md:order-1 mv-goty-podium-2'
      : 'col-span-1 order-3 md:order-3 mv-goty-podium-3';

  const badgeBg = isFirst ? 'bg-amber-400 text-black' : isSecond ? 'bg-slate-300 text-black' : 'bg-amber-700 text-white';
  const labelText = isFirst ? (fmt.id === 'videojuegos' && isBestSub ? 'GOTY #1' : 'GANADOR #1') : `#${rank}`;
  const posterSizeCls = isFirst ? 'w-32 sm:w-36 md:w-40' : 'w-24 sm:w-28 md:w-32';
  const sea = item ? getSeasonByMonth(item.gotyMonth) : null;

  return `
    <div data-goty-slot="${slotIdx}"
         ${item ? 'draggable="true"' : ''}
         ondragstart="GotyRelease.onDragStart(event, ${slotIdx})"
         ondragend="GotyRelease.onDragEnd()"
         ondragover="GotyRelease.onDragOver(event)"
         ondragleave="GotyRelease.onDragLeave(event)"
         ondrop="GotyRelease.onDrop(event, ${slotIdx})"
         class="rounded-2xl border p-3 sm:p-4 flex flex-col items-center text-center gap-2.5 transition-all relative ${layoutCls}">
      <div class="w-full flex items-center justify-between gap-1">
        <span class="px-2 py-0.5 rounded-lg text-[10px] font-black uppercase tracking-wider ${badgeBg} mv-tabular">
          ${isFirst ? '<i class="fa-solid fa-crown mr-1"></i>' : ''}${labelText}
        </span>
        ${item ? `
          <div class="flex items-center gap-1">
            <button type="button" onclick="GotyRelease.openPicker(${slotIdx})" title="Cambiar obra"
                    class="w-6 h-6 rounded-md bg-black/35 hover:bg-black/60 text-white/80 hover:text-white text-[10px] flex items-center justify-center">
              <i class="fa-solid fa-arrows-rotate"></i>
            </button>
            <button type="button" onclick="GotyRelease.removeSlot(${slotIdx})" title="Quitar del puesto"
                    class="w-6 h-6 rounded-md bg-black/35 hover:bg-red-500/40 text-white/80 hover:text-red-200 text-[10px] flex items-center justify-center">
              <i class="fa-solid fa-xmark"></i>
            </button>
          </div>
        ` : ''}
      </div>

      ${item ? `
        <div onclick="GotyRelease.openPicker(${slotIdx})"
             class="${posterSizeCls} aspect-[2/3] rounded-xl overflow-hidden border border-white/20 shadow-2xl cursor-pointer bg-[#14181c] flex-shrink-0 hover:scale-[1.02] transition-transform">
          <img src="${item.coverData || ''}" alt="${esc(item.title)}" loading="lazy" decoding="async" class="w-full h-full object-cover pointer-events-none" />
        </div>
        <div class="w-full space-y-1 min-w-0">
          <h4 class="text-xs sm:text-sm font-extrabold text-white line-clamp-2 leading-snug" title="${esc(item.title)}">${esc(item.title)}</h4>
          <div class="flex flex-wrap items-center justify-center gap-1.5">
            ${Number(item.rating || 0) > 0 ? `
              <span class="inline-flex items-center gap-1 text-[11px] font-extrabold px-2 py-0.5 rounded-md bg-black/35 mv-tabular"
                    style="color:${getTrafficColor(item.rating)}">
                ★ ${Number(item.rating).toFixed(1)}<span class="opacity-55 font-semibold">/10</span>
              </span>
            ` : `<span class="text-[10px] text-[#7c8a99]">Sin nota</span>`}
            ${sea ? `<span class="text-[10px] px-1.5 py-0.5 rounded bg-black/35 text-[#dce4ec]" title="${esc(sea.name)}">${sea.emoji}</span>` : ''}
          </div>
        </div>
      ` : `
        <button type="button" onclick="GotyRelease.openPicker(${slotIdx})"
                class="${posterSizeCls} aspect-[2/3] rounded-xl border-2 border-dashed border-white/15 hover:border-amber-400/60 bg-black/25 hover:bg-black/40 flex flex-col items-center justify-center gap-2 text-[#8c9baa] hover:text-white transition-all">
          <i class="fa-solid fa-plus text-base"></i>
          <span class="text-[11px] font-bold px-2">Elegir #${rank}</span>
        </button>
        <span class="text-[11px] text-[#7c8a99]">Puesto vacío</span>
      `}
    </div>
  `;
}

function renderUniformRankRow(slotIdx, item, limit) {
  const rank = slotIdx + 1;
  const rankLabel = rank < 10 ? `#0${rank}` : `#${rank}`;
  const sea = item ? getSeasonByMonth(item.gotyMonth) : null;

  return `
    <div data-goty-slot="${slotIdx}"
         ${item ? 'draggable="true"' : ''}
         ondragstart="GotyRelease.onDragStart(event, ${slotIdx})"
         ondragend="GotyRelease.onDragEnd()"
         ondragover="GotyRelease.onDragOver(event)"
         ondragleave="GotyRelease.onDragLeave(event)"
         ondrop="GotyRelease.onDrop(event, ${slotIdx})"
         class="bg-[#1b2128] hover:bg-[#202730] border border-white/[0.07] rounded-xl px-2.5 sm:px-3.5 py-2 flex items-center gap-3 transition-colors">
      <div class="w-9 sm:w-10 flex-shrink-0 text-center">
        <span class="text-xs sm:text-sm font-black mv-tabular ${item ? 'text-white' : 'text-[#5b6877]'}">${rankLabel}</span>
      </div>

      ${item ? `
        <div onclick="GotyRelease.openPicker(${slotIdx})"
             class="w-11 h-[66px] flex-shrink-0 rounded-md overflow-hidden border border-white/15 bg-[#14181c] cursor-pointer shadow">
          <img src="${item.coverData || ''}" alt="${esc(item.title)}" loading="lazy" decoding="async" class="w-full h-full object-cover pointer-events-none" />
        </div>
        <div class="flex-1 min-w-0">
          <h4 class="text-xs sm:text-sm font-bold text-white truncate">${esc(item.title)}</h4>
          <div class="flex flex-wrap items-center gap-2 mt-1">
            ${Number(item.rating || 0) > 0 ? `
              <span class="text-[11px] font-extrabold mv-tabular" style="color:${getTrafficColor(item.rating)}">
                ★ ${Number(item.rating).toFixed(1)}<span class="opacity-55 font-semibold">/10</span>
              </span>
            ` : `<span class="text-[11px] text-[#6e7d8c]">Sin nota</span>`}
            ${sea ? `<span class="text-[10px] px-1.5 py-0.5 rounded bg-white/[0.06] text-[#dce4ec]">${sea.emoji} ${esc(sea.name)}</span>` : ''}
            ${item.platform ? `<span class="text-[10px] px-1.5 py-0.5 rounded bg-white/[0.06] text-[#9ab]">${esc(item.platform)}</span>` : ''}
          </div>
        </div>
        <div class="flex items-center gap-1 flex-shrink-0">
          <button type="button" onclick="GotyRelease.shiftSlot(${slotIdx}, -1)" title="Subir puesto"
                  class="w-7 h-7 rounded-lg bg-white/[0.04] hover:bg-white/[0.1] text-[#9ab] hover:text-white text-[10px] flex items-center justify-center">
            <i class="fa-solid fa-chevron-up"></i>
          </button>
          <button type="button" onclick="GotyRelease.shiftSlot(${slotIdx}, 1)" ${slotIdx >= limit - 1 ? 'disabled' : ''} title="Bajar puesto"
                  class="w-7 h-7 rounded-lg bg-white/[0.04] hover:bg-white/[0.1] disabled:opacity-30 text-[#9ab] hover:text-white text-[10px] flex items-center justify-center">
            <i class="fa-solid fa-chevron-down"></i>
          </button>
          <button type="button" onclick="GotyRelease.openPicker(${slotIdx})" title="Cambiar obra"
                  class="w-7 h-7 rounded-lg bg-white/[0.04] hover:bg-white/[0.1] text-[#9ab] hover:text-white text-[10px] flex items-center justify-center">
            <i class="fa-solid fa-arrows-rotate"></i>
          </button>
          <button type="button" onclick="GotyRelease.removeSlot(${slotIdx})" title="Quitar"
                  class="w-7 h-7 rounded-lg bg-red-500/10 hover:bg-red-500/25 text-red-300 text-[10px] flex items-center justify-center">
            <i class="fa-solid fa-xmark"></i>
          </button>
        </div>
      ` : `
        <button type="button" onclick="GotyRelease.openPicker(${slotIdx})"
                class="w-11 h-[66px] flex-shrink-0 rounded-md border border-dashed border-white/15 hover:border-[#00e054] bg-[#14181c] text-[#6e7d8c] hover:text-[#00e054] flex items-center justify-center">
          <i class="fa-solid fa-plus text-xs"></i>
        </button>
        <div onclick="GotyRelease.openPicker(${slotIdx})" class="flex-1 min-w-0 cursor-pointer py-2">
          <span class="text-xs text-[#6e7d8c] hover:text-[#9ab]">Puesto #${rank} disponible — Toca para elegir</span>
        </div>
        <button type="button" onclick="GotyRelease.openPicker(${slotIdx})"
                class="px-2.5 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-[#dce4ec] text-[11px] font-semibold flex-shrink-0">
          Elegir
        </button>
      `}
    </div>
  `;
}

/* --------------------------------------------------------------------------
 * MODALES: PICKER ANUAL, PICKER DE TEMPORADA Y ASIGNACIÓN DE MESES EN LOTE
 * -------------------------------------------------------------------------- */
function renderPickerItemsHTML(filtered, slots, targetSlotIdx) {
  if (!filtered.length) {
    return `<div class="col-span-full py-8 text-center text-xs text-[#8c9baa]">No se encontraron obras con ese nombre.</div>`;
  }
  return filtered.map((item) => {
    const currentPos = slots.indexOf(item.id);
    const isHere = currentPos === targetSlotIdx;
    return `
      <button type="button" onclick="GotyRelease.assignItem(${targetSlotIdx}, '${item.id}')"
              class="text-left bg-[#14181c] hover:bg-[#232b35] border ${isHere ? 'border-amber-400' : 'border-white/[0.07]'} rounded-xl p-2 flex flex-col gap-1.5 transition-colors relative">
        ${currentPos > -1 ? `
          <span class="absolute top-2.5 right-2.5 z-10 px-1.5 py-0.5 rounded bg-amber-400 text-black text-[10px] font-black mv-tabular shadow">
            #${currentPos + 1}
          </span>
        ` : ''}
        <div class="w-full aspect-[2/3] rounded-lg overflow-hidden bg-[#1f252c]">
          <img src="${item.coverData || ''}" alt="${esc(item.title)}" loading="lazy" decoding="async" class="w-full h-full object-cover" />
        </div>
        <span class="text-[11px] font-bold text-white line-clamp-2 leading-tight">${esc(item.title)}</span>
        ${Number(item.rating || 0) > 0 ? `
          <span class="text-[10px] font-extrabold mv-tabular" style="color:${getTrafficColor(item.rating)}">★ ${Number(item.rating).toFixed(1)}/10</span>
        ` : ''}
      </button>
    `;
  }).join('');
}

function renderGotyModalsIfOpen(year, fmt, activeSub) {
  const pickerHost = document.getElementById('modal-picker');
  const subHost = document.getElementById('modal-sub');
  const eligible = getEligibleItems(year, fmt.id);
  const slots = getRankingSlots(year, fmt.id, activeSub.id);

  // 1. Selector Anual
  if (gotyUI.pickerSlotIndex !== null && pickerHost) {
    const slotIdx = gotyUI.pickerSlotIndex;
    const q = gotyUI.pickerQuery.trim().toLowerCase();
    const filtered = eligible
      .filter((i) => !q || (i.title || '').toLowerCase().includes(q))
      .sort((a, b) => Number(b.rating || 0) - Number(a.rating || 0));

    pickerHost.innerHTML = `
      <div class="mv-anim-in bg-[#1b2128] border border-white/10 rounded-t-2xl sm:rounded-2xl max-w-xl w-full max-h-[85vh] flex flex-col shadow-2xl overflow-hidden">
        <div class="px-4 py-3.5 border-b border-white/[0.07] flex items-center justify-between gap-2">
          <div>
            <h3 class="text-sm font-extrabold text-white">Elegir para el puesto #${slotIdx + 1}</h3>
            <p class="text-[11px] text-[#9ab]">${esc(fmt.name)} del año ${year} (${eligible.length} disponibles)</p>
          </div>
          <button type="button" onclick="GotyRelease.closeModals()" class="w-7 h-7 rounded-lg text-[#9ab] hover:text-white hover:bg-white/[0.06] flex items-center justify-center">
            <i class="fa-solid fa-xmark"></i>
          </button>
        </div>
        <div class="p-3 border-b border-white/[0.06]">
          <input id="mv-goty-picker-search" type="text" value="${esc(gotyUI.pickerQuery)}"
                 oninput="GotyRelease.setPickerQuery(this.value)"
                 placeholder="Filtrar por título..."
                 class="w-full h-9 px-3 rounded-xl bg-[#14181c] border border-white/10 text-white text-xs focus:outline-none focus:border-amber-400" />
        </div>
        <div id="mv-goty-picker-list" class="p-3 overflow-y-auto flex-1 grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          ${renderPickerItemsHTML(filtered, slots, slotIdx)}
        </div>
      </div>
    `;
    pickerHost.classList.remove('hidden');
    pickerHost.onclick = (e) => { if (e.target === pickerHost) GotyRelease.closeModals(); };
    setTimeout(() => document.getElementById('mv-goty-picker-search')?.focus(), 25);
    return;
  }

  // 2. Selector de Obra para una Temporada (#1, #2 o #3)
  if (gotyUI.seasonPicker && pickerHost) {
    const sp = gotyUI.seasonPicker;
    const sea = SEASONS_ES.find((s) => s.id === sp.seasonId) || SEASONS_ES[0];
    const scopeKey = getSeasonalScopeKey(fmt.id);
    const scopeItems = getYearItems(year, scopeKey);
    const q = (sp.q || '').trim().toLowerCase();
    const seasonMonths = MONTHS_ES.filter((m) => sea.months.includes(m.id));
    const chosenMonth = sea.months.includes(sp.assignMonth) ? sp.assignMonth : sea.defaultMonth;

    const inSeason = scopeItems
      .filter((it) => sea.months.includes(cleanMonth(it.gotyMonth)))
      .filter((it) => !q || (it.title || '').toLowerCase().includes(q))
      .sort((a, b) => Number(b.rating || 0) - Number(a.rating || 0));

    const noMonthYet = scopeItems
      .filter((it) => !cleanMonth(it.gotyMonth))
      .filter((it) => !q || (it.title || '').toLowerCase().includes(q))
      .sort((a, b) => Number(b.rating || 0) - Number(a.rating || 0));

    const rankNum = sp.slot === 'first' ? 1 : sp.slot === 'second' ? 2 : 3;

    const renderSeasonCards = (arr) => arr.map((it) => {
      const mObj = MONTHS_ES.find((m) => m.id === cleanMonth(it.gotyMonth));
      return `
        <button type="button" onclick="GotyRelease.pickSeasonWinner('${it.id}')"
                class="text-left bg-[#12161b] hover:bg-[#222a34] border border-white/[0.08] rounded-xl p-2 flex flex-col gap-1.5 transition-colors">
          <div class="w-full aspect-[2/3] rounded-lg overflow-hidden bg-[#1f252c] relative">
            <img src="${it.coverData || ''}" loading="lazy" decoding="async" class="w-full h-full object-cover" />
            ${mObj ? `<span class="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/80 text-amber-300 text-[9px] font-black">${esc(mObj.short)}</span>` : ''}
          </div>
          <span class="text-[11px] font-bold text-white line-clamp-2 leading-tight">${esc(it.title)}</span>
          ${Number(it.rating || 0) > 0 ? `<span class="text-[10px] font-black mv-tabular" style="color:${getTrafficColor(it.rating)}">★ ${Number(it.rating).toFixed(1)}</span>` : ''}
        </button>
      `;
    }).join('');

    pickerHost.innerHTML = `
      <div class="mv-anim-in w-full max-w-xl max-h-[86vh] bg-[#181d23] border border-white/10 rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        <div class="px-5 py-3.5 bg-[#14181c] border-b border-white/[0.08] flex items-center justify-between">
          <div>
            <h3 class="text-sm font-black text-white">${sea.emoji} Elegir #${rankNum} de ${esc(sea.name)} ${esc(year)}</h3>
            <p class="text-[11px] text-[#8c9baa]">${esc(sea.rangeLabel)} · ${scopeKey === 'all' ? 'Multimedia' : esc(fmt.name)}</p>
          </div>
          <button type="button" onclick="GotyRelease.closeModals()" class="w-8 h-8 rounded-lg bg-white/[0.06] text-[#9ab] hover:text-white flex items-center justify-center">
            <i class="fa-solid fa-xmark"></i>
          </button>
        </div>

        <div class="p-3 bg-[#14181c]/70 border-b border-white/[0.06] flex flex-wrap items-center gap-2">
          <input id="mv-sp-q" type="text" value="${esc(sp.q)}" placeholder="Filtrar obra..."
                 oninput="GotyRelease.setSeasonPickerQ(this.value)"
                 class="flex-1 min-w-[160px] h-8 px-3 rounded-xl bg-[#101418] border border-white/10 text-white text-xs focus:outline-none focus:border-amber-400" />
          <div class="flex items-center gap-1 text-[10.5px]">
            <span class="text-[#8c9baa]">Si no tiene mes, asignar:</span>
            ${seasonMonths.map((m) => `
              <button type="button" onclick="GotyRelease.setSeasonAssignMonth('${m.id}')"
                      class="px-2 py-1 rounded-lg font-bold ${chosenMonth === m.id ? 'bg-amber-400 text-black' : 'bg-[#101418] text-[#9ab] hover:text-white'}">
                ${m.short}
              </button>
            `).join('')}
          </div>
        </div>

        <div class="flex-1 overflow-y-auto p-4 space-y-4">
          <div class="space-y-2">
            <h4 class="text-[10.5px] font-extrabold uppercase tracking-wider" style="color:${sea.color}">
              Estrenos de ${esc(sea.name)} (${inSeason.length})
            </h4>
            ${inSeason.length === 0
              ? `<p class="text-xs text-[#6e7d8c]">Ninguna obra de ${esc(year)} tiene asignado ${esc(sea.rangeLabel)} todavía.</p>`
              : `<div class="grid grid-cols-2 sm:grid-cols-3 gap-2.5">${renderSeasonCards(inSeason)}</div>`}
          </div>

          ${noMonthYet.length > 0 ? `
            <div class="space-y-2 pt-3 border-t border-white/[0.06]">
              <h4 class="text-[10.5px] font-extrabold uppercase tracking-wider text-[#8c9baa]">
                Obras de ${esc(year)} sin mes (${noMonthYet.length}) — Al elegir se marcarán en ${esc(MONTHS_ES.find((m) => m.id === chosenMonth)?.name || '')}
              </h4>
              <div class="grid grid-cols-2 sm:grid-cols-3 gap-2.5">${renderSeasonCards(noMonthYet)}</div>
            </div>
          ` : ''}
        </div>
      </div>
    `;
    pickerHost.classList.remove('hidden');
    pickerHost.onclick = (e) => { if (e.target === pickerHost) GotyRelease.closeModals(); };
    return;
  }

  // 3. Asignador Rápido de Meses de Salida para el Año Activo
  if (gotyUI.monthBatchOpen && pickerHost) {
    const q = gotyUI.monthBatchQuery.trim().toLowerCase();
    const yearWorks = getYearItems(year, 'all')
      .filter((it) => !q || (it.title || '').toLowerCase().includes(q))
      .sort((a, b) => {
        const ma = cleanMonth(a.gotyMonth) ? 1 : 0;
        const mb = cleanMonth(b.gotyMonth) ? 1 : 0;
        if (ma !== mb) return ma - mb;
        return (a.title || '').localeCompare(b.title || '');
      });

    pickerHost.innerHTML = `
      <div class="mv-anim-in w-full max-w-2xl max-h-[88vh] bg-[#181d23] border border-white/10 rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        <div class="px-5 py-3.5 bg-[#14181c] border-b border-white/[0.08] flex items-center justify-between gap-2">
          <div>
            <h3 class="text-sm font-black text-white flex items-center gap-2">
              <i class="fa-solid fa-calendar-days text-amber-400"></i>
              <span>Mes y Temporada de Salida — Año ${esc(year)}</span>
            </h3>
            <p class="text-[11px] text-[#8c9baa]">Elige el mes de lanzamiento y la obra entrará sola a Invierno, Primavera, Verano u Otoño.</p>
          </div>
          <button type="button" onclick="GotyRelease.closeModals()" class="w-8 h-8 rounded-lg bg-white/[0.06] text-[#9ab] hover:text-white flex items-center justify-center">
            <i class="fa-solid fa-xmark"></i>
          </button>
        </div>

        <div class="px-5 py-3 bg-[#14181c]/70 border-b border-white/[0.06]">
          <input id="mv-goty-mb-search" type="text" value="${esc(gotyUI.monthBatchQuery)}" placeholder="Filtrar obras de ${esc(year)}..."
                 oninput="GotyRelease.setMonthBatchQuery(this.value)"
                 class="w-full h-9 px-3 rounded-xl bg-[#101418] border border-white/10 text-white text-xs focus:outline-none focus:border-amber-400" />
        </div>

        <div class="flex-1 overflow-y-auto p-4 space-y-2">
          ${yearWorks.map((it) => {
            const m = cleanMonth(it.gotyMonth);
            const sea = getSeasonByMonth(m);
            const fmtObj = FORMATS.find((f) => f.id === it.format);
            return `
              <div class="p-2 rounded-xl bg-[#12161a] border border-white/[0.07] flex items-center justify-between gap-2.5">
                <div class="flex items-center gap-2.5 min-w-0">
                  <img src="${it.coverData || ''}" loading="lazy" decoding="async" class="w-8 h-11 rounded object-cover bg-[#1b2128] flex-shrink-0" />
                  <div class="min-w-0">
                    <div class="text-xs font-extrabold text-white truncate">${esc(it.title)}</div>
                    <div class="text-[10px] text-[#8c9baa] flex items-center gap-1.5">
                      <span>${esc(fmtObj ? fmtObj.singular : it.format)}</span>
                      ${sea ? `<span class="font-bold" style="color:${sea.color}">· ${sea.emoji} ${esc(sea.name)}</span>` : '<span>· Sin temporada</span>'}
                    </div>
                  </div>
                </div>

                <select onchange="GotyRelease.setWorkReleaseMonth('${it.id}', this.value)"
                        class="h-8 px-2.5 rounded-lg bg-[#1b2128] border border-white/10 text-white text-xs font-semibold focus:outline-none focus:border-amber-400 flex-shrink-0">
                  <option value="">Sin mes</option>
                  ${MONTHS_ES.map((mo) => {
                    const s = SEASONS_ES.find((x) => x.id === mo.seasonId);
                    return `<option value="${mo.id}" ${m === mo.id ? 'selected' : ''}>${mo.short} - ${mo.name} (${s ? s.emoji : ''})</option>`;
                  }).join('')}
                </select>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;
    pickerHost.classList.remove('hidden');
    pickerHost.onclick = (e) => { if (e.target === pickerHost) GotyRelease.closeModals(); };
    return;
  }

  // 4. Diálogos de Subcategorías
  if (gotyUI.dialog && subHost) {
    const d = gotyUI.dialog;
    let title = '';
    let subtitle = '';
    let body = '';
    let btnText = 'Guardar';
    let danger = false;

    if (d.type === 'createSub') {
      title = `Nueva subcategoría en ${fmt.name}`;
      subtitle = 'Las subcategorías personalizadas tienen su propio ranking Top 10.';
      btnText = 'Crear';
      body = `<input id="mv-goty-dialog-inp" type="text" placeholder="Ej: RPG, Acción, Mejor Banda Sonora, Terror..."
                     onkeydown="if(event.key==='Enter') GotyRelease.submitDialog()"
                     class="w-full px-3.5 py-2.5 rounded-xl bg-[#14181c] border border-white/10 text-white text-sm font-semibold focus:outline-none focus:border-amber-400" />`;
    } else if (d.type === 'renameSub') {
      title = 'Renombrar subcategoría';
      body = `<input id="mv-goty-dialog-inp" type="text" value="${esc(activeSub.name)}"
                     onkeydown="if(event.key==='Enter') GotyRelease.submitDialog()"
                     class="w-full px-3.5 py-2.5 rounded-xl bg-[#14181c] border border-white/10 text-white text-sm font-semibold focus:outline-none focus:border-amber-400" />`;
    } else if (d.type === 'deleteSub') {
      title = `¿Eliminar "${activeSub.name}"?`;
      subtitle = 'Se borrarán los rankings de esta subcategoría. Tus obras en Estantería permanecen intactas.';
      btnText = 'Eliminar';
      danger = true;
    } else if (d.type === 'clearBoard') {
      title = '¿Vaciar este ranking?';
      subtitle = 'Todos los puestos de este año y subcategoría quedarán vacíos.';
      btnText = 'Vaciar';
      danger = true;
    }

    subHost.innerHTML = `
      <div class="mv-anim-in bg-[#1b2128] border border-white/10 rounded-2xl max-w-sm w-full p-5 space-y-4 shadow-2xl">
        <div class="space-y-1">
          <h3 class="text-base font-extrabold text-white">${esc(title)}</h3>
          ${subtitle ? `<p class="text-xs text-[#9ab] leading-relaxed">${esc(subtitle)}</p>` : ''}
        </div>
        ${body}
        <div class="flex justify-end gap-2 pt-2 border-t border-white/[0.07]">
          <button type="button" onclick="GotyRelease.closeModals()" class="px-3.5 py-2 rounded-xl bg-white/[0.05] text-white text-xs font-semibold">Cancelar</button>
          <button type="button" onclick="GotyRelease.submitDialog()"
                  class="px-4 py-2 rounded-xl text-xs font-bold ${danger ? 'bg-red-500 hover:bg-red-600 text-white' : 'bg-[#00e054] hover:bg-[#00c84b] text-black'}">
            ${esc(btnText)}
          </button>
        </div>
      </div>
    `;
    subHost.classList.remove('hidden');
    subHost.onclick = (e) => { if (e.target === subHost) GotyRelease.closeModals(); };
    setTimeout(() => {
      const inp = document.getElementById('mv-goty-dialog-inp');
      if (inp) { inp.focus(); inp.select(); }
    }, 25);
  }
}

export const GotyRelease = {
  closeModals() {
    closeGotyModals();
    renderGotyView();
  },

  setYear(y) { gotyUI.activeYear = y; gotyUI.openSubMenu = false; renderGotyView(); },
  setSubView(v) { gotyUI.subView = v === 'seasons' ? 'seasons' : 'annual'; renderGotyView(); },
  setSeasonalScope(sc) { gotyUI.seasonalScope = sc === 'all' ? 'all' : 'active_format'; renderGotyView(); },
  setCategory(cat) { gotyUI.activeCategory = cat; gotyUI.activeSubId = BEST_SUB_ID; gotyUI.openSubMenu = false; renderGotyView(); },
  setSub(subId) { gotyUI.activeSubId = subId; gotyUI.openSubMenu = false; renderGotyView(); },
  setOnlyFilled50(val) { gotyUI.onlyFilled50 = !!val; renderGotyView(); },
  toggleSubMenu(e) { e.stopPropagation(); gotyUI.openSubMenu = !gotyUI.openSubMenu; renderGotyView(); },

  async setLimit(lim) {
    if (gotyUI.activeSubId !== BEST_SUB_ID) return;
    const g = ensureGotyStore();
    g.bestLimit[`${gotyUI.activeYear}::${gotyUI.activeCategory}`] = lim === 50 ? 50 : 10;
    await saveStateToDB();
    renderGotyView();
  },

  // Asignación rápida de Meses en lote
  openMonthBatchModal() {
    closeGotyModals();
    gotyUI.monthBatchOpen = true;
    gotyUI.monthBatchQuery = '';
    renderGotyView();
  },
  setMonthBatchQuery(val) {
    gotyUI.monthBatchQuery = val || '';
    const pos = document.getElementById('mv-goty-mb-search')?.selectionStart || gotyUI.monthBatchQuery.length;
    renderGotyView();
    const inp = document.getElementById('mv-goty-mb-search');
    if (inp) { inp.focus(); inp.setSelectionRange(pos, pos); }
  },
  async setWorkReleaseMonth(itemId, rawMonth) {
    const it = getWorkById(itemId);
    if (!it) return;
    it.gotyMonth = cleanMonth(rawMonth);
    await saveStateToDB();
    renderGotyView();
  },

  // GOTY por Temporadas
  openSeasonPicker(seasonId, slot) {
    closeGotyModals();
    const sea = SEASONS_ES.find((s) => s.id === seasonId) || SEASONS_ES[0];
    gotyUI.seasonPicker = { seasonId, slot, q: '', assignMonth: sea.defaultMonth };
    renderGotyView();
  },
  setSeasonPickerQ(val) {
    if (!gotyUI.seasonPicker) return;
    gotyUI.seasonPicker.q = val || '';
    const pos = document.getElementById('mv-sp-q')?.selectionStart || gotyUI.seasonPicker.q.length;
    renderGotyView();
    const inp = document.getElementById('mv-sp-q');
    if (inp) { inp.focus(); inp.setSelectionRange(pos, pos); }
  },
  setSeasonAssignMonth(monthId) {
    if (!gotyUI.seasonPicker) return;
    gotyUI.seasonPicker.assignMonth = monthId;
    renderGotyView();
  },
  async pickSeasonWinner(itemId) {
    const sp = gotyUI.seasonPicker;
    const item = getWorkById(itemId);
    if (!sp || !item) return;

    const sea = SEASONS_ES.find((s) => s.id === sp.seasonId) || SEASONS_ES[0];
    if (!sea.months.includes(cleanMonth(item.gotyMonth))) {
      item.gotyMonth = sea.months.includes(sp.assignMonth) ? sp.assignMonth : sea.defaultMonth;
    }

    const scopeKey = getSeasonalScopeKey(gotyUI.activeCategory);
    const rec = getSeasonRecord(gotyUI.activeYear, scopeKey, sea.id);
    ['first', 'second', 'third'].forEach((k) => {
      if (rec[k] === itemId) rec[k] = '';
    });
    rec[sp.slot] = itemId;

    closeGotyModals();
    await saveStateToDB();
    renderGotyView();
    showToast(`Coronada en ${sea.emoji} ${sea.name}`);
  },
  async clearSeasonSlot(seasonId, slot) {
    const scopeKey = getSeasonalScopeKey(gotyUI.activeCategory);
    const rec = getSeasonRecord(gotyUI.activeYear, scopeKey, seasonId);
    rec[slot] = '';
    await saveStateToDB();
    renderGotyView();
  },
  async autoCrownSeasons() {
    const year = gotyUI.activeYear;
    const scopeKey = getSeasonalScopeKey(gotyUI.activeCategory);
    const scopeItems = getYearItems(year, scopeKey);
    let crowned = 0;

    SEASONS_ES.forEach((sea) => {
      const pool = scopeItems
        .filter((it) => sea.months.includes(cleanMonth(it.gotyMonth)))
        .sort((a, b) => Number(b.rating || 0) - Number(a.rating || 0));
      if (pool.length > 0) {
        const rec = getSeasonRecord(year, scopeKey, sea.id);
        rec.first = pool[0]?.id || '';
        rec.second = pool[1]?.id || '';
        rec.third = pool[2]?.id || '';
        crowned++;
      }
    });

    if (!crowned) {
      showToast('Asigna primero el mes de salida a tus obras en "Asignar meses".', 'info');
      return;
    }
    await saveStateToDB();
    renderGotyView();
    showToast(`${crowned} temporada(s) coronadas automáticamente por nota`);
  },
  async sendSeasonsToAnnual() {
    const year = gotyUI.activeYear;
    const scopeKey = getSeasonalScopeKey(gotyUI.activeCategory);
    const winners = [];

    SEASONS_ES.forEach((sea) => {
      const rec = getSeasonRecord(year, scopeKey, sea.id);
      ['first', 'second', 'third'].forEach((k) => {
        const w = rec[k] ? getWorkById(rec[k]) : null;
        if (w && !winners.some((x) => x.id === w.id)) winners.push(w);
      });
    });

    if (!winners.length) {
      showToast('Corona primero al menos una obra en alguna temporada.', 'info');
      return;
    }

    // Agrupar ganadores por su formato para colocarlos en su Ranking Anual correspondiente
    const byFormat = {};
    winners.forEach((w) => {
      if (!byFormat[w.format]) byFormat[w.format] = [];
      byFormat[w.format].push(w);
    });

    Object.entries(byFormat).forEach(([fmtId, list]) => {
      list.sort((a, b) => Number(b.rating || 0) - Number(a.rating || 0));
      const limit = getActiveLimit(year, fmtId, BEST_SUB_ID);
      const currentSlots = getRankingSlots(year, fmtId, BEST_SUB_ID);
      const mergedIds = [...list.map((x) => x.id)];
      currentSlots.forEach((id) => {
        if (id && !mergedIds.includes(id)) mergedIds.push(id);
      });
      const nextSlots = new Array(limit).fill(null);
      for (let i = 0; i < Math.min(limit, mergedIds.length); i++) {
        nextSlots[i] = mergedIds[i];
      }
      saveRankingSlots(year, fmtId, BEST_SUB_ID, nextSlots);
    });

    if (scopeKey !== 'all') {
      gotyUI.activeCategory = scopeKey;
    } else if (winners[0]) {
      gotyUI.activeCategory = winners[0].format;
    }
    gotyUI.activeSubId = BEST_SUB_ID;
    gotyUI.subView = 'annual';

    await saveStateToDB();
    renderGotyView();
    showToast('Ganadores de temporada enviados al Ranking Anual');
  },

  // Acciones del Ranking Anual
  openPicker(slotIdx) {
    closeGotyModals();
    gotyUI.pickerSlotIndex = slotIdx;
    gotyUI.pickerQuery = '';
    renderGotyView();
  },
  setPickerQuery(q) {
    gotyUI.pickerQuery = q || '';
    const container = document.getElementById('mv-goty-picker-list');
    if (!container) return;
    const eligible = getEligibleItems(gotyUI.activeYear, gotyUI.activeCategory);
    const slots = getRankingSlots(gotyUI.activeYear, gotyUI.activeCategory, gotyUI.activeSubId);
    const term = gotyUI.pickerQuery.trim().toLowerCase();
    const filtered = eligible
      .filter((i) => !term || (i.title || '').toLowerCase().includes(term))
      .sort((a, b) => Number(b.rating || 0) - Number(a.rating || 0));
    container.innerHTML = renderPickerItemsHTML(filtered, slots, gotyUI.pickerSlotIndex);
  },
  async assignItem(slotIdx, itemId) {
    const slots = getRankingSlots(gotyUI.activeYear, gotyUI.activeCategory, gotyUI.activeSubId);
    const prevIdx = slots.indexOf(itemId);
    if (prevIdx > -1) slots[prevIdx] = null;
    slots[slotIdx] = itemId;
    saveRankingSlots(gotyUI.activeYear, gotyUI.activeCategory, gotyUI.activeSubId, slots);
    closeGotyModals();
    await saveStateToDB();
    renderGotyView();
  },
  async removeSlot(slotIdx) {
    const slots = getRankingSlots(gotyUI.activeYear, gotyUI.activeCategory, gotyUI.activeSubId);
    slots[slotIdx] = null;
    saveRankingSlots(gotyUI.activeYear, gotyUI.activeCategory, gotyUI.activeSubId, slots);
    await saveStateToDB();
    renderGotyView();
  },
  async shiftSlot(slotIdx, delta) {
    const slots = getRankingSlots(gotyUI.activeYear, gotyUI.activeCategory, gotyUI.activeSubId);
    const target = slotIdx + delta;
    if (target < 0 || target >= slots.length) return;
    const tmp = slots[target];
    slots[target] = slots[slotIdx];
    slots[slotIdx] = tmp;
    saveRankingSlots(gotyUI.activeYear, gotyUI.activeCategory, gotyUI.activeSubId, slots);
    await saveStateToDB();
    renderGotyView();
  },
  async autoFill() {
    const eligible = getEligibleItems(gotyUI.activeYear, gotyUI.activeCategory);
    if (!eligible.length) return;
    const limit = getActiveLimit(gotyUI.activeYear, gotyUI.activeCategory, gotyUI.activeSubId);
    const sorted = eligible.slice().sort((a, b) => Number(b.rating || 0) - Number(a.rating || 0));
    const slots = new Array(limit).fill(null);
    for (let i = 0; i < Math.min(limit, sorted.length); i++) {
      slots[i] = sorted[i].id;
    }
    saveRankingSlots(gotyUI.activeYear, gotyUI.activeCategory, gotyUI.activeSubId, slots);
    await saveStateToDB();
    renderGotyView();
    showToast('Ranking llenado automáticamente por nota');
  },

  onDragStart(e, slotIdx) {
    gotyUI.draggedSlotIndex = slotIdx;
    e.dataTransfer.setData('text/plain', String(slotIdx));
    e.currentTarget.classList.add('mv-goty-dragging');
  },
  onDragEnd() {
    gotyUI.draggedSlotIndex = null;
    document.querySelectorAll('.mv-goty-dragging, .mv-goty-drag-over').forEach((el) => {
      el.classList.remove('mv-goty-dragging', 'mv-goty-drag-over');
    });
  },
  onDragOver(e) {
    if (gotyUI.draggedSlotIndex === null) return;
    e.preventDefault();
    e.currentTarget.classList.add('mv-goty-drag-over');
  },
  onDragLeave(e) {
    e.currentTarget.classList.remove('mv-goty-drag-over');
  },
  async onDrop(e, targetIdx) {
    e.preventDefault();
    e.currentTarget.classList.remove('mv-goty-drag-over');
    const fromIdx = gotyUI.draggedSlotIndex;
    gotyUI.draggedSlotIndex = null;
    if (fromIdx === null || fromIdx === targetIdx) return;

    const slots = getRankingSlots(gotyUI.activeYear, gotyUI.activeCategory, gotyUI.activeSubId);
    const tmp = slots[targetIdx];
    slots[targetIdx] = slots[fromIdx];
    slots[fromIdx] = tmp;
    saveRankingSlots(gotyUI.activeYear, gotyUI.activeCategory, gotyUI.activeSubId, slots);
    await saveStateToDB();
    renderGotyView();
  },

  openDialog(type) {
    closeGotyModals();
    gotyUI.dialog = { type };
    renderGotyView();
  },
  async submitDialog() {
    const d = gotyUI.dialog;
    if (!d) return;
    const g = ensureGotyStore();
    const subs = g.subcategories[gotyUI.activeCategory];
    const inp = document.getElementById('mv-goty-dialog-inp');

    if (d.type === 'createSub') {
      const name = (inp?.value || '').trim();
      if (!name) return;
      const newSub = { id: uid('gsub'), name };
      subs.push(newSub);
      gotyUI.activeSubId = newSub.id;
      showToast(`Subcategoría "${name}" creada`);
    } else if (d.type === 'renameSub') {
      const name = (inp?.value || '').trim();
      const target = subs.find((s) => s.id === gotyUI.activeSubId);
      if (target && name) {
        target.name = name;
        showToast(`Renombrada a "${name}"`);
      }
    } else if (d.type === 'deleteSub') {
      const subId = gotyUI.activeSubId;
      g.subcategories[gotyUI.activeCategory] = subs.filter((s) => s.id !== subId);
      Object.keys(g.rankings).forEach((k) => {
        if (k.endsWith(`::${gotyUI.activeCategory}::${subId}`)) delete g.rankings[k];
      });
      gotyUI.activeSubId = BEST_SUB_ID;
      showToast('Subcategoría eliminada', 'info');
    } else if (d.type === 'clearBoard') {
      const limit = getActiveLimit(gotyUI.activeYear, gotyUI.activeCategory, gotyUI.activeSubId);
      saveRankingSlots(gotyUI.activeYear, gotyUI.activeCategory, gotyUI.activeSubId, new Array(limit).fill(null));
      showToast('Ranking vaciado', 'info');
    }

    closeGotyModals();
    await saveStateToDB();
    renderGotyView();
  },

  // Exportar Póster PNG de las 4 Temporadas
  async exportSeasonalPNG() {
    const year = gotyUI.activeYear;
    const fmt = FORMATS.find((f) => f.id === gotyUI.activeCategory) || FORMATS[0];
    const scopeKey = getSeasonalScopeKey(fmt.id);
    const scopeTitle = scopeKey === 'all' ? 'Multimedia (6 Formatos)' : fmt.name;

    showToast('Generando póster PNG de Temporadas...', 'info');

    const canvasW = 1080;
    const canvasH = 820;
    const canvas = document.createElement('canvas');
    canvas.width = canvasW;
    canvas.height = canvasH;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#14181c';
    ctx.fillRect(0, 0, canvasW, canvasH);

    ctx.fillStyle = '#fb923c';
    ctx.font = '800 18px Inter, sans-serif';
    ctx.fillText(`EL GOTY ${year} · PREMIOS POR TEMPORADA`, 40, 42);
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 32px Inter, sans-serif';
    ctx.fillText(scopeTitle, 40, 82);

    const boxW = 490;
    const boxH = 325;
    for (let i = 0; i < SEASONS_ES.length; i++) {
      const sea = SEASONS_ES[i];
      const col = i % 2;
      const row = Math.floor(i / 2);
      const x = 40 + col * (boxW + 20);
      const y = 115 + row * (boxH + 20);

      ctx.fillStyle = '#1b2128';
      ctx.fillRect(x, y, boxW, boxH);
      ctx.strokeStyle = sea.color;
      ctx.lineWidth = 2;
      ctx.strokeRect(x, y, boxW, boxH);

      ctx.fillStyle = sea.color;
      ctx.font = '900 20px Inter, sans-serif';
      ctx.fillText(`${sea.name.toUpperCase()} (${sea.rangeLabel})`, x + 18, y + 34);

      const rec = getSeasonRecord(year, scopeKey, sea.id);
      const w1 = rec.first ? getWorkById(rec.first) : null;
      const w2 = rec.second ? getWorkById(rec.second) : null;
      const w3 = rec.third ? getWorkById(rec.third) : null;

      if (w1) {
        const img1 = await loadCanvasImage(w1.coverData);
        drawCoverFit(ctx, img1, x + 18, y + 52, 140, 210);
        ctx.fillStyle = '#feca57';
        ctx.font = '900 13px Inter, sans-serif';
        ctx.fillText('CAMPEÓN #1', x + 176, y + 72);
        ctx.fillStyle = '#ffffff';
        ctx.font = '800 17px Inter, sans-serif';
        const t1 = w1.title.length > 26 ? w1.title.slice(0, 25) + '…' : w1.title;
        ctx.fillText(t1, x + 176, y + 96);
        if (Number(w1.rating || 0) > 0) {
          ctx.fillStyle = getTrafficColor(w1.rating);
          ctx.font = '800 15px Inter, sans-serif';
          ctx.fillText(`★ ${Number(w1.rating).toFixed(1)} / 10`, x + 176, y + 120);
        }
      } else {
        ctx.fillStyle = '#14181c';
        ctx.fillRect(x + 18, y + 52, 140, 210);
        ctx.fillStyle = '#6e7d8c';
        ctx.font = '700 14px Inter, sans-serif';
        ctx.fillText('Sin #1', x + 64, y + 160);
      }

      const runners = [
        { rank: 2, work: w2, ry: y + 150 },
        { rank: 3, work: w3, ry: y + 212 }
      ];
      for (const r of runners) {
        ctx.fillStyle = '#14181c';
        ctx.fillRect(x + 176, r.ry, 296, 52);
        ctx.fillStyle = r.rank === 2 ? '#cbd5e1' : '#f59e0b';
        ctx.font = '900 14px Inter, sans-serif';
        ctx.fillText(`#${r.rank}`, x + 188, r.ry + 31);
        if (r.work) {
          ctx.fillStyle = '#ffffff';
          ctx.font = '700 14px Inter, sans-serif';
          const rt = r.work.title.length > 25 ? r.work.title.slice(0, 24) + '…' : r.work.title;
          ctx.fillText(rt, x + 218, r.ry + 31);
        } else {
          ctx.fillStyle = '#5b6877';
          ctx.font = '600 13px Inter, sans-serif';
          ctx.fillText('Vacío', x + 218, r.ry + 31);
        }
      }
    }

    const link = document.createElement('a');
    link.download = `goty_temporadas_${year}_${scopeKey}`.toLowerCase().replace(/[^a-z0-9]+/g, '_') + '.png';
    link.href = canvas.toDataURL('image/png');
    link.click();
    showToast('Póster PNG de Temporadas descargado');
  },

  async exportPNG() {
    const year = gotyUI.activeYear;
    const fmt = FORMATS.find((f) => f.id === gotyUI.activeCategory) || FORMATS[0];
    const subs = getCategorySubs(fmt.id);
    const sub = subs.find((s) => s.id === gotyUI.activeSubId) || subs[0];
    const slots = getRankingSlots(year, fmt.id, sub.id);

    const restFilled = [];
    for (let i = 3; i < slots.length; i++) {
      const w = slots[i] ? getWorkById(slots[i]) : null;
      if (w) restFilled.push({ rank: i + 1, item: w });
    }

    showToast('Generando póster PNG de El GOTY...', 'info');

    const twoCols = restFilled.length > 7;
    const canvasW = 1080;
    const headerH = 110;
    const podiumH = 420;
    const rowH = 88;
    const rowGap = 10;
    const rowsCount = twoCols ? Math.ceil(restFilled.length / 2) : restFilled.length;
    const listH = rowsCount > 0 ? (rowsCount * (rowH + rowGap) + 46) : 30;
    const canvasH = headerH + podiumH + listH;

    const canvas = document.createElement('canvas');
    canvas.width = canvasW;
    canvas.height = canvasH;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#14181c';
    ctx.fillRect(0, 0, canvasW, canvasH);

    ctx.fillStyle = '#feca57';
    ctx.font = '800 18px Inter, sans-serif';
    ctx.fillText(`EL GOTY · PREMIOS ${year}`, 40, 42);
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 34px Inter, sans-serif';
    ctx.fillText(`${fmt.name} — ${sub.name}`, 40, 82);

    const podiumSpec = [
      { idx: 1, x: 40, y: headerH + 40, w: 300, h: 350, pw: 144, ph: 216, accent: '#cbd5e1', tag: '#2' },
      { idx: 0, x: 370, y: headerH + 8, w: 340, h: 382, pw: 172, ph: 258, accent: '#feca57', tag: (fmt.id === 'videojuegos' && sub.id === BEST_SUB_ID) ? 'GOTY #1' : 'GANADOR #1' },
      { idx: 2, x: 740, y: headerH + 40, w: 300, h: 350, pw: 144, ph: 216, accent: '#d97706', tag: '#3' }
    ];

    for (const p of podiumSpec) {
      ctx.fillStyle = '#1b2128';
      ctx.fillRect(p.x, p.y, p.w, p.h);
      ctx.strokeStyle = p.accent;
      ctx.lineWidth = p.idx === 0 ? 3 : 1.5;
      ctx.strokeRect(p.x, p.y, p.w, p.h);

      ctx.fillStyle = p.accent;
      ctx.font = '900 16px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(p.tag, p.x + p.w / 2, p.y + 28);

      const item = slots[p.idx] ? getWorkById(slots[p.idx]) : null;
      const px = p.x + (p.w - p.pw) / 2;
      const py = p.y + 42;

      if (item) {
        const img = await loadCanvasImage(item.coverData);
        drawCoverFit(ctx, img, px, py, p.pw, p.ph);
        ctx.fillStyle = '#ffffff';
        ctx.font = '700 15px Inter, sans-serif';
        const shortTitle = item.title.length > 26 ? item.title.slice(0, 25) + '…' : item.title;
        ctx.fillText(shortTitle, p.x + p.w / 2, py + p.ph + 26);
        if (Number(item.rating || 0) > 0) {
          ctx.fillStyle = getTrafficColor(item.rating);
          ctx.font = '800 14px Inter, sans-serif';
          ctx.fillText(`★ ${Number(item.rating).toFixed(1)} / 10`, p.x + p.w / 2, py + p.ph + 48);
        }
      } else {
        ctx.fillStyle = '#14181c';
        ctx.fillRect(px, py, p.pw, p.ph);
        ctx.fillStyle = '#6e7d8c';
        ctx.font = '600 14px Inter, sans-serif';
        ctx.fillText('Vacío', p.x + p.w / 2, py + p.ph / 2);
      }
    }

    ctx.textAlign = 'left';
    const listTop = headerH + podiumH + 14;
    const colW = twoCols ? 492 : 1000;

    for (let i = 0; i < restFilled.length; i++) {
      const entry = restFilled[i];
      const col = twoCols ? (i % 2) : 0;
      const row = twoCols ? Math.floor(i / 2) : i;
      const x = 40 + col * (colW + 16);
      const y = listTop + row * (rowH + rowGap);

      ctx.fillStyle = '#1b2128';
      ctx.fillRect(x, y, colW, rowH);
      ctx.strokeStyle = 'rgba(255,255,255,0.08)';
      ctx.lineWidth = 1;
      ctx.strokeRect(x, y, colW, rowH);

      ctx.fillStyle = '#9ab';
      ctx.font = '900 18px Inter, sans-serif';
      ctx.fillText(entry.rank < 10 ? `#0${entry.rank}` : `#${entry.rank}`, x + 16, y + 50);

      const img = await loadCanvasImage(entry.item.coverData);
      drawCoverFit(ctx, img, x + 70, y + 8, 48, 72);

      ctx.fillStyle = '#ffffff';
      ctx.font = '700 16px Inter, sans-serif';
      const maxChars = twoCols ? 28 : 65;
      const t = entry.item.title.length > maxChars ? entry.item.title.slice(0, maxChars - 1) + '…' : entry.item.title;
      ctx.fillText(t, x + 134, y + 39);

      if (Number(entry.item.rating || 0) > 0) {
        ctx.fillStyle = getTrafficColor(entry.item.rating);
        ctx.font = '800 14px Inter, sans-serif';
        ctx.fillText(`★ ${Number(entry.item.rating).toFixed(1)} / 10`, x + 134, y + 63);
      }
    }

    const link = document.createElement('a');
    link.download = `goty_${year}_${fmt.id}_${sub.name}`.toLowerCase().replace(/[^a-z0-9]+/g, '_') + '.png';
    link.href = canvas.toDataURL('image/png');
    link.click();
    showToast('Póster PNG de El GOTY descargado');
  }
};

document.addEventListener('click', (e) => {
  if (gotyUI.openSubMenu && !e.target.closest('.mv-goty-menu-wrap')) {
    gotyUI.openSubMenu = false;
    const host = document.getElementById('view-goty');
    if (host && !host.classList.contains('hidden')) renderGotyView();
  }
});

window.GotyRelease = GotyRelease;
