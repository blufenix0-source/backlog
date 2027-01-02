import { FORMATS, MONTHS_ES } from '../core/config.js';
import {
  appState,
  getWorkById,
  getItemConsumptionYear,
  getItemConsumptionYears,
  getItemConsumptionMonth,
  getItemConsumptionMonthsForYear,
  getItemReplayInfoForYear
} from '../core/state.js';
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

const caState = {
  year: String(new Date().getFullYear()),
  subView: 'annual',          // 'annual' | 'monthly'
  category: 'videojuegos',
  subId: BEST_SUB_ID,
  onlyFilled50: false,
  pickerSlotIndex: null,
  pickerQuery: '',
  pickerLimit: 48,
  draggedSlotIndex: null,
  openSubMenu: false,

  assignOpen: false,
  assignQuery: '',
  assignLimit: 60,
  monthPicker: null,          // { monthId: '01'..'12', slot: 'first' | 'second', q: '' }
  dialog: null                // { type: 'addYear' | 'createSub' | 'renameSub' | 'deleteSub' | 'clearBoard' }
};

function ensureConsumedStore() {
  if (!appState.settings.consumedAwards || typeof appState.settings.consumedAwards !== 'object') {
    appState.settings.consumedAwards = {
      rankings: {},
      subcategories: {},
      limits: {},
      customYears: [],
      monthly: {}
    };
  }
  const s = appState.settings.consumedAwards;
  if (!s.rankings) s.rankings = {};
  if (!s.subcategories) s.subcategories = {};
  if (!s.limits || typeof s.limits !== 'object') s.limits = {};
  if (!Array.isArray(s.customYears)) s.customYears = [];
  if (!s.monthly || typeof s.monthly !== 'object') s.monthly = {};

  FORMATS.forEach((f) => {
    if (!Array.isArray(s.subcategories[f.id])) s.subcategories[f.id] = [];
  });
  if (!Array.isArray(s.subcategories.all)) s.subcategories.all = [];
  return s;
}

function getEffectiveRatingForYear(item, year) {
  const rep = getItemReplayInfoForYear(item, year);
  if (rep && Number(rep.effectiveRating || 0) > 0) return Number(rep.effectiveRating);
  return Number(item?.rating || 0);
}

/**
 * Índice multi-año O(N): incluye tanto el año principal de consumo como cualquier año registrado en Rejugadas.
 */
function buildConsumedIndex() {
  const store = ensureConsumedStore();
  const workMap = new Map();
  const primaryYearById = new Map();
  const allYearsById = new Map();
  const itemsByYear = new Map();
  const yearSet = new Set();
  let noDateCount = 0;

  (appState.items || []).forEach((it) => {
    workMap.set(it.id, it);
    const primaryY = cleanYear(it.consumptionYear) || getItemConsumptionYear(it);
    const yearsList = getItemConsumptionYears(it);

    primaryYearById.set(it.id, primaryY);
    allYearsById.set(it.id, yearsList);

    if (yearsList.length > 0) {
      yearsList.forEach((y) => {
        yearSet.add(y);
        if (!itemsByYear.has(y)) itemsByYear.set(y, []);
        itemsByYear.get(y).push(it);
      });
    } else {
      noDateCount++;
    }
  });

  store.customYears.forEach((y) => { const cy = cleanYear(y); if (cy) yearSet.add(cy); });
  Object.keys(store.rankings).forEach((k) => {
    const cy = cleanYear(k.split('::')[0]);
    const arr = store.rankings[k];
    if (cy && Array.isArray(arr) && arr.some(Boolean)) yearSet.add(cy);
  });
  Object.keys(store.monthly).forEach((k) => {
    const cy = cleanYear(k.split('::')[0]);
    if (cy) yearSet.add(cy);
  });
  yearSet.add(String(new Date().getFullYear()));

  const years = Array.from(yearSet).sort((a, b) => Number(b) - Number(a));
  return { store, workMap, primaryYearById, allYearsById, itemsByYear, years, noDateCount };
}

function getCategorySubs(categoryId) {
  const s = ensureConsumedStore();
  return [{ id: BEST_SUB_ID, name: 'Lo Mejor', fixed: true }, ...(s.subcategories[categoryId] || [])];
}

function getRankKey(year, categoryId, subId) {
  return `${year}::${categoryId}::${subId || BEST_SUB_ID}`;
}

function getActiveLimit(year, categoryId, subId) {
  const s = ensureConsumedStore();
  const key = getRankKey(year, categoryId, subId);
  if (s.limits[key] === 10 || s.limits[key] === 50) return s.limits[key];
  const raw = s.rankings[key];
  if (Array.isArray(raw) && raw.length > 10) return 50;
  return 10;
}

function getEligibleForScope(itemsThisYear, categoryId) {
  if (categoryId === 'all') return itemsThisYear;
  return itemsThisYear.filter((it) => it.format === categoryId);
}

function getRankingSlots(year, categoryId, subId, eligibleItems) {
  const s = ensureConsumedStore();
  const limit = getActiveLimit(year, categoryId, subId);
  const key = getRankKey(year, categoryId, subId);
  const raw = Array.isArray(s.rankings[key]) ? s.rankings[key] : [];
  const eligibleIds = new Set(eligibleItems.map((i) => i.id));

  const slots = new Array(limit).fill(null);
  for (let i = 0; i < Math.min(raw.length, limit); i++) {
    if (raw[i] && eligibleIds.has(raw[i])) {
      slots[i] = raw[i];
    }
  }
  return slots;
}

function saveRankingSlots(year, categoryId, subId, slots) {
  const s = ensureConsumedStore();
  s.rankings[getRankKey(year, categoryId, subId)] = slots.slice();
}

function getMonthRecord(year, monthId, categoryId, workMap) {
  const store = ensureConsumedStore();
  const key = `${year}::${monthId}::${categoryId}`;
  const legacyKey = `${year}::${monthId}`;
  if (!store.monthly[key] && categoryId === 'all' && store.monthly[legacyKey]) {
    store.monthly[key] = store.monthly[legacyKey];
  }
  if (!store.monthly[key]) {
    store.monthly[key] = { first: '', second: '' };
  }
  const rec = store.monthly[key];
  if (rec.first && !workMap.has(rec.first)) rec.first = '';
  if (rec.second && !workMap.has(rec.second)) rec.second = '';
  return rec;
}

export function closeConsumedModals() {
  caState.pickerSlotIndex = null;
  caState.assignOpen = false;
  caState.monthPicker = null;
  caState.dialog = null;
  caState.openSubMenu = false;

  const pHost = document.getElementById('modal-picker');
  if (pHost) { pHost.classList.add('hidden'); pHost.innerHTML = ''; }
  const sHost = document.getElementById('modal-sub');
  if (sHost) { sHost.classList.add('hidden'); sHost.innerHTML = ''; }
}

export function renderConsumedView() {
  const host = document.getElementById('view-consumed');
  if (!host) return;

  const idx = buildConsumedIndex();
  if (!idx.years.includes(caState.year)) {
    caState.year = idx.years[0];
  }

  const validCats = [...FORMATS.map((f) => f.id), 'all'];
  if (!validCats.includes(caState.category)) {
    caState.category = 'videojuegos';
  }

  const subs = getCategorySubs(caState.category);
  if (!subs.some((s) => s.id === caState.subId)) {
    caState.subId = BEST_SUB_ID;
  }

  const year = caState.year;
  const itemsThisYear = idx.itemsByYear.get(year) || [];
  const eligible = getEligibleForScope(itemsThisYear, caState.category);
  const activeFmt = caState.category === 'all'
    ? { id: 'all', name: 'Global Mixto', icon: 'fa-globe', accent: '#40bcf4' }
    : (FORMATS.find((f) => f.id === caState.category) || FORMATS[0]);
  const activeSub = subs.find((s) => s.id === caState.subId) || subs[0];

  const effScores = eligible.map((i) => getEffectiveRatingForYear(i, year)).filter((v) => v > 0);
  const avg = effScores.length ? effScores.reduce((a, b) => a + b, 0) / effScores.length : 0;
  const greenCnt = effScores.filter((v) => v >= 7.0).length;
  const yellowCnt = effScores.filter((v) => v >= 4.0 && v < 7.0).length;
  const redCnt = effScores.filter((v) => v > 0 && v < 4.0).length;
  const replaysInYearCount = eligible.filter((i) => getItemReplayInfoForYear(i, year)?.isReplay).length;

  const crownedMonthsCount = MONTHS_ES.filter(
    (m) => !!getMonthRecord(year, m.id, caState.category, idx.workMap).first
  ).length;

  host.innerHTML = `
    <div class="space-y-4 w-full">
      <!-- Conmutador de los 3 Módulos de Premios + Asignar Fechas -->
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="inline-flex bg-[#14181c] p-1 rounded-xl border border-white/[0.09] overflow-x-auto mv-no-scrollbar max-w-full">
          <button type="button" onclick="App.switchTab('goty', false)"
                  class="px-3 py-1.5 rounded-lg text-xs font-bold text-[#9ab] hover:text-white flex items-center gap-1.5 transition-colors whitespace-nowrap">
            <i class="fa-solid fa-trophy text-[#feca57]"></i><span>El GOTY (Estreno)</span>
          </button>
          <button type="button" class="px-3 py-1.5 rounded-lg text-xs font-extrabold bg-[#262f3a] text-[#40bcf4] flex items-center gap-1.5 shadow-sm whitespace-nowrap">
            <i class="fa-solid fa-calendar-check"></i><span>Mi Año (Consumo)</span>
          </button>
          <button type="button" onclick="App.switchTab('goats', false)"
                  class="px-3 py-1.5 rounded-lg text-xs font-bold text-[#9ab] hover:text-white flex items-center gap-1.5 transition-colors whitespace-nowrap">
            <i class="fa-solid fa-crown text-[#c084fc]"></i><span>Los GOATs (Histórico)</span>
          </button>
        </div>

        <button type="button" onclick="ConsumedAwards.openAssignModal()"
                class="h-9 px-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs font-bold text-[#dce4ec] flex items-center gap-1.5">
          <i class="fa-solid fa-calendar-plus text-[#40bcf4]"></i>
          <span>Asignar año / mes</span>
          ${idx.noDateCount > 0 ? `<span class="px-1.5 py-0.5 rounded-full bg-[#40bcf4]/20 text-[#40bcf4] text-[10px] font-black mv-tabular">${idx.noDateCount} sin fecha</span>` : ''}
        </button>
      </div>

      <!-- Barra de Años de Consumo + Botón + Año -->
      <div class="flex items-center justify-between gap-2 flex-wrap">
        <div class="flex items-center gap-2 overflow-x-auto mv-no-scrollbar pb-0.5 flex-1">
          ${idx.years.map((y) => {
            const isAct = y === year;
            const yCnt = (idx.itemsByYear.get(y) || []).length;
            return `
              <button type="button" onclick="ConsumedAwards.setYear('${y}')"
                      class="flex-shrink-0 px-3.5 py-2 rounded-xl text-xs font-extrabold transition-all flex items-center gap-2 border mv-tabular ${
                        isAct
                          ? 'bg-[#40bcf4]/15 text-[#7dd3fc] border-[#40bcf4]/45 shadow-sm'
                          : 'bg-[#1b2128] text-[#9ab] hover:text-white border-white/[0.06]'
                      }">
                <i class="fa-solid fa-calendar-check text-[10px] ${isAct ? 'text-[#40bcf4]' : 'text-[#5b6877]'}"></i>
                <span>${y}</span>
                <span class="text-[10px] px-1.5 py-0.5 rounded-md ${isAct ? 'bg-black/30 text-sky-200' : 'bg-white/[0.04] text-[#7c8a99]'}">${yCnt}</span>
              </button>
            `;
          }).join('')}

          <button type="button" onclick="ConsumedAwards.openDialog('addYear')"
                  class="flex-shrink-0 px-3 py-2 rounded-xl text-xs font-bold bg-white/[0.04] hover:bg-white/[0.1] text-[#9ab] hover:text-white border border-dashed border-white/15">
            + Año
          </button>
        </div>

        <button type="button" onclick="ConsumedAwards.setCategory('all')"
                class="px-3 py-2 rounded-xl text-xs font-extrabold border transition-all flex items-center gap-1.5 ${
                  caState.category === 'all'
                    ? 'bg-[#232b35] text-white border-[#40bcf4]/60 shadow'
                    : 'bg-[#181e25] text-[#8c9baa] hover:text-white border-white/[0.06]'
                }">
          <i class="fa-solid fa-globe text-[#40bcf4] text-[11px]"></i>
          <span>Global (${itemsThisYear.length})</span>
        </button>
      </div>

      <!-- Las 6 Categorías Independientes -->
      <div class="grid grid-cols-3 sm:grid-cols-6 gap-2">
        ${FORMATS.map((fmt) => {
          const isAct = fmt.id === caState.category;
          const cnt = itemsThisYear.filter((i) => i.format === fmt.id).length;
          return `
            <button type="button" onclick="ConsumedAwards.setCategory('${fmt.id}')"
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

      <!-- Resumen Semáforo + Conmutador Ranking Anual vs GOTY Mensual -->
      <div class="rounded-2xl bg-[#181d23] border border-white/[0.08] p-3.5 sm:p-4 space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="inline-flex bg-[#101419] p-1 rounded-xl border border-white/10">
            <button type="button" onclick="ConsumedAwards.setSubView('annual')"
                    class="px-3 py-1.5 rounded-lg text-xs font-extrabold transition-colors flex items-center gap-1.5 ${
                      caState.subView === 'annual' ? 'bg-[#40bcf4] text-black shadow' : 'text-[#9ab] hover:text-white'
                    }">
              <i class="fa-solid fa-medal"></i><span>Ranking Anual (${esc(activeFmt.name)})</span>
            </button>
            <button type="button" onclick="ConsumedAwards.setSubView('monthly')"
                    class="px-3 py-1.5 rounded-lg text-xs font-extrabold transition-colors flex items-center gap-1.5 ${
                      caState.subView === 'monthly' ? 'bg-[#c084fc] text-black shadow' : 'text-[#9ab] hover:text-white'
                    }">
              <i class="fa-solid fa-calendar-days"></i><span>GOTY Mensual (${crownedMonthsCount}/12)</span>
            </button>
          </div>

          <div class="flex flex-wrap items-center gap-2 text-[11px] font-bold">
            ${replaysInYearCount > 0 ? `
              <span class="px-2.5 py-1 rounded-lg bg-[#c084fc]/15 border border-[#c084fc]/30 text-[#e9d5ff] mv-tabular"
                    title="Obras presentes en este año gracias a una rejugada / pasada adicional">
                ↻ ${replaysInYearCount} ${replaysInYearCount === 1 ? 'rejugada' : 'rejugadas'}
              </span>
            ` : ''}
            <span class="px-2.5 py-1 rounded-lg bg-[#12161a] border border-white/[0.06] text-[#9ab]">
              Media: <strong class="mv-tabular" style="color:${getTrafficColor(avg)}">${avg > 0 ? `★ ${avg.toFixed(1)}` : '—'}</strong>
            </span>
            <span class="px-2 py-1 rounded-lg bg-[#12161a] border border-[#00e054]/25 text-[#00e054] mv-tabular">🟢 ${greenCnt}</span>
            <span class="px-2 py-1 rounded-lg bg-[#12161a] border border-[#feca57]/25 text-[#feca57] mv-tabular">🟡 ${yellowCnt}</span>
            <span class="px-2 py-1 rounded-lg bg-[#12161a] border border-[#ff5252]/25 text-[#ff5252] mv-tabular">🔴 ${redCnt}</span>
          </div>
        </div>
      </div>

      ${caState.subView === 'monthly'
        ? renderMonthlyBoardHTML(year, activeFmt, eligible, idx.workMap)
        : renderAnnualSlotsBoardHTML(year, activeFmt, activeSub, subs, eligible)}
    </div>
  `;

  renderConsumedModalsIfOpen(year, activeFmt, activeSub, eligible, idx);
}

function renderAnnualSlotsBoardHTML(year, activeFmt, activeSub, subs, eligible) {
  const isBestSub = activeSub.id === BEST_SUB_ID;
  const limit = getActiveLimit(year, activeFmt.id, activeSub.id);
  const slots = getRankingSlots(year, activeFmt.id, activeSub.id, eligible);
  const filledCount = slots.filter(Boolean).length;
  const byId = new Map(eligible.map((i) => [i.id, i]));

  const listIndices = [];
  for (let i = 3; i < limit; i++) {
    if (limit === 50 && caState.onlyFilled50 && !slots[i]) continue;
    listIndices.push(i);
  }

  return `
    <div class="bg-[#1b2128] rounded-2xl border border-white/[0.08] shadow-lg overflow-visible">
      <div class="px-4 sm:px-5 pt-4 pb-3 flex flex-wrap items-center justify-between gap-3">
        <div class="min-w-0">
          <div class="flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest text-[#40bcf4]">
            <span>Mi Año ${esc(year)}</span>
            <span class="text-white/20">•</span>
            <span class="text-[#9ab]">${eligible.length} ${eligible.length === 1 ? 'consumida' : 'consumidas'}</span>
          </div>
          <div class="flex items-center gap-2 mt-0.5">
            <h2 class="text-lg sm:text-xl font-extrabold text-white tracking-tight truncate">
              ${esc(activeFmt.name)} — ${esc(activeSub.name)}
            </h2>
            ${!isBestSub ? `
              <div class="relative mv-ca-menu-wrap">
                <button type="button" onclick="ConsumedAwards.toggleSubMenu(event)"
                        class="w-7 h-7 rounded-lg text-[#7c8a99] hover:text-white hover:bg-white/[0.07] flex items-center justify-center">
                  <i class="fa-solid fa-ellipsis text-xs"></i>
                </button>
                ${caState.openSubMenu ? `
                  <div class="mv-anim-in absolute left-0 mt-1.5 w-44 rounded-xl bg-[#222a33] border border-white/10 shadow-2xl py-1.5 z-40 text-xs">
                    <button type="button" onclick="ConsumedAwards.openDialog('renameSub')" class="w-full px-3.5 py-2 text-left text-white hover:bg-white/[0.07] flex items-center gap-2">
                      <i class="fa-solid fa-pen text-[#9ab] w-3.5"></i><span>Renombrar</span>
                    </button>
                    <div class="my-1 border-t border-white/[0.07]"></div>
                    <button type="button" onclick="ConsumedAwards.openDialog('deleteSub')" class="w-full px-3.5 py-2 text-left text-red-300 hover:bg-red-500/15 flex items-center gap-2">
                      <i class="fa-solid fa-trash-can w-3.5"></i><span>Eliminar</span>
                    </button>
                  </div>
                ` : ''}
              </div>
            ` : ''}
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-1.5">
          <button type="button" onclick="ConsumedAwards.autoFill()" ${eligible.length === 0 ? 'disabled' : ''}
                  class="h-8 px-2.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] disabled:opacity-35 text-[#dce4ec] text-xs font-semibold border border-white/[0.08] flex items-center gap-1.5">
            <i class="fa-solid fa-wand-magic-sparkles text-[#40bcf4] text-[11px]"></i>
            <span class="hidden sm:inline">Auto-llenar</span>
          </button>
          <button type="button" onclick="ConsumedAwards.openDialog('clearBoard')" ${filledCount === 0 ? 'disabled' : ''}
                  class="h-8 px-2.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] disabled:opacity-35 text-[#9ab] hover:text-white text-xs font-semibold border border-white/[0.08]">
            Vaciar
          </button>
          <button type="button" onclick="ConsumedAwards.exportPNG()" ${filledCount === 0 ? 'disabled' : ''}
                  class="h-8 px-3 rounded-lg bg-[#00e054] hover:bg-[#00c84b] disabled:opacity-35 text-black text-xs font-bold flex items-center gap-1.5 shadow-sm">
            <i class="fa-solid fa-download text-[11px]"></i><span>PNG</span>
          </button>
        </div>
      </div>

      <div class="px-4 sm:px-5 border-t border-white/[0.06] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div class="flex items-center gap-1 overflow-x-auto mv-no-scrollbar -mb-px pt-1">
          ${subs.map((sub) => {
            const isAct = sub.id === activeSub.id;
            const cnt = getRankingSlots(year, activeFmt.id, sub.id, eligible).filter(Boolean).length;
            return `
              <button type="button" onclick="ConsumedAwards.setSub('${sub.id}')"
                      class="flex-shrink-0 px-3 py-2.5 text-xs font-semibold transition-colors flex items-center gap-1.5 border-b-2 ${
                        isAct ? 'text-white border-[#40bcf4]' : 'text-[#8c9baa] hover:text-white border-transparent'
                      }">
                ${sub.fixed ? `<i class="fa-solid fa-crown text-[10px] ${isAct ? 'text-[#feca57]' : 'text-[#6e7d8c]'}"></i>` : ''}
                <span>${esc(sub.name)}</span>
                ${cnt > 0 ? `<span class="text-[10px] mv-tabular ${isAct ? 'text-[#40bcf4]' : 'text-[#637180]'}">${cnt}</span>` : ''}
              </button>
            `;
          }).join('')}

          <button type="button" onclick="ConsumedAwards.openDialog('createSub')"
                  class="flex-shrink-0 ml-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-[#7c8a99] hover:text-white hover:bg-white/[0.05] flex items-center gap-1">
            <i class="fa-solid fa-plus text-[10px]"></i><span>Subcategoría</span>
          </button>
        </div>

        <div class="flex items-center justify-between sm:justify-end gap-2 py-2 sm:py-1.5 border-t sm:border-t-0 border-white/[0.05]">
          <div class="inline-flex bg-[#14181c] p-0.5 rounded-lg border border-white/[0.07] text-[11px]">
            <button type="button" onclick="ConsumedAwards.setLimit(10)"
                    class="px-2.5 py-1 rounded-md font-bold transition-colors ${limit === 10 ? 'bg-[#40bcf4] text-black' : 'text-[#8c9baa] hover:text-white'}">Top 10</button>
            <button type="button" onclick="ConsumedAwards.setLimit(50)"
                    class="px-2.5 py-1 rounded-md font-bold transition-colors ${limit === 50 ? 'bg-[#40bcf4] text-black' : 'text-[#8c9baa] hover:text-white'}">Top 50</button>
          </div>
          <span class="text-[11px] font-semibold text-[#8c9baa] mv-tabular">${filledCount}/${limit}</span>
        </div>
      </div>
    </div>

    ${eligible.length === 0 ? `
      <div class="bg-[#1b2128]/70 border border-dashed border-white/15 rounded-2xl p-6 text-center space-y-3">
        <p class="text-sm font-bold text-white">No tienes obras de ${esc(activeFmt.name)} registradas como consumidas o rejugadas en ${esc(year)}</p>
        <p class="text-xs text-[#9ab]">Asígnales el año de consumo desde la ficha, registra una pasada en <strong>Rejugadas</strong> o usa el botón de abajo.</p>
        <button type="button" onclick="ConsumedAwards.openAssignModal()"
                class="px-4 py-2 rounded-xl bg-[#40bcf4] text-black text-xs font-extrabold">
          Asignar obras a ${esc(year)}
        </button>
      </div>
    ` : `
      <div class="space-y-2.5">
        <div class="flex items-center justify-between px-1">
          <h3 class="text-xs font-extrabold uppercase tracking-wider text-[#40bcf4] flex items-center gap-1.5">
            <i class="fa-solid fa-medal"></i><span>Podio Principal — ${esc(activeFmt.name)}</span>
          </h3>
          <span class="text-[11px] text-[#7c8a99]">Arrastra entre puestos para intercambiar</span>
        </div>

        <div class="grid grid-cols-2 md:grid-cols-3 gap-2.5 sm:gap-3.5 items-end">
          ${renderPodiumCard(0, slots[0] ? byId.get(slots[0]) : null, year)}
          ${renderPodiumCard(1, slots[1] ? byId.get(slots[1]) : null, year)}
          ${renderPodiumCard(2, slots[2] ? byId.get(slots[2]) : null, year)}
        </div>
      </div>

      <div class="space-y-2.5 pt-2">
        <div class="flex flex-wrap items-center justify-between gap-2 px-1">
          <h3 class="text-xs font-extrabold uppercase tracking-wider text-[#9ab] flex items-center gap-1.5">
            <i class="fa-solid fa-list-ol text-[#40bcf4]"></i><span>Ranking #4 — #${limit}</span>
          </h3>

          ${limit === 50 ? `
            <div class="inline-flex bg-[#1b2128] p-0.5 rounded-lg border border-white/[0.08] text-[11px]">
              <button type="button" onclick="ConsumedAwards.setOnlyFilled50(false)"
                      class="px-2.5 py-1 rounded-md font-semibold ${!caState.onlyFilled50 ? 'bg-[#2a333e] text-white' : 'text-[#8c9baa] hover:text-white'}">Todos (4–50)</button>
              <button type="button" onclick="ConsumedAwards.setOnlyFilled50(true)"
                      class="px-2.5 py-1 rounded-md font-semibold ${caState.onlyFilled50 ? 'bg-[#2a333e] text-white' : 'text-[#8c9baa] hover:text-white'}">Solo ocupados</button>
            </div>
          ` : ''}
        </div>

        <div class="space-y-2">
          ${listIndices.length === 0
            ? `<div class="bg-[#1b2128]/50 border border-dashed border-white/10 rounded-xl p-5 text-center text-xs text-[#8c9baa]">
                 No hay puestos ocupados entre #4 y #50 aún. Cambia a "Todos (4–50)" para elegir obras.
               </div>`
            : listIndices.map((slotIdx) => renderUniformRankRow(slotIdx, slots[slotIdx] ? byId.get(slots[slotIdx]) : null, limit, year)).join('')
          }
        </div>
      </div>
    `}
  `;
}

function renderPodiumCard(slotIdx, item, year) {
  const rank = slotIdx + 1;
  const isFirst = rank === 1;
  const isSecond = rank === 2;

  const layoutCls = isFirst
    ? 'col-span-2 md:col-span-1 order-1 md:order-2 mv-goty-podium-1'
    : isSecond
      ? 'col-span-1 order-2 md:order-1 mv-goty-podium-2'
      : 'col-span-1 order-3 md:order-3 mv-goty-podium-3';

  const badgeBg = isFirst ? 'bg-amber-400 text-black' : isSecond ? 'bg-slate-300 text-black' : 'bg-amber-700 text-white';
  const labelText = isFirst ? 'CAMPEÓN #1' : `#${rank}`;
  const posterSizeCls = isFirst ? 'w-32 sm:w-36 md:w-40' : 'w-24 sm:w-28 md:w-32';
  const repInfo = item ? getItemReplayInfoForYear(item, year) : null;
  const effRate = item ? getEffectiveRatingForYear(item, year) : 0;

  return `
    <div data-ca-slot="${slotIdx}"
         ${item ? 'draggable="true"' : ''}
         ondragstart="ConsumedAwards.onDragStart(event, ${slotIdx})"
         ondragend="ConsumedAwards.onDragEnd()"
         ondragover="ConsumedAwards.onDragOver(event)"
         ondragleave="ConsumedAwards.onDragLeave(event)"
         ondrop="ConsumedAwards.onDrop(event, ${slotIdx})"
         class="rounded-2xl border p-3 sm:p-4 flex flex-col items-center text-center gap-2.5 transition-all relative ${layoutCls}">
      <div class="w-full flex items-center justify-between gap-1">
        <span class="px-2 py-0.5 rounded-lg text-[10px] font-black uppercase tracking-wider ${badgeBg} mv-tabular">
          ${isFirst ? '<i class="fa-solid fa-crown mr-1"></i>' : ''}${labelText}
        </span>
        ${item ? `
          <div class="flex items-center gap-1">
            <button type="button" onclick="ConsumedAwards.openPicker(${slotIdx})" title="Cambiar obra"
                    class="w-6 h-6 rounded-md bg-black/35 hover:bg-black/60 text-white/80 hover:text-white text-[10px] flex items-center justify-center">
              <i class="fa-solid fa-arrows-rotate"></i>
            </button>
            <button type="button" onclick="ConsumedAwards.removeSlot(${slotIdx})" title="Quitar del puesto"
                    class="w-6 h-6 rounded-md bg-black/35 hover:bg-red-500/40 text-white/80 hover:text-red-200 text-[10px] flex items-center justify-center">
              <i class="fa-solid fa-xmark"></i>
            </button>
          </div>
        ` : ''}
      </div>

      ${item ? `
        <div onclick="ConsumedAwards.openPicker(${slotIdx})"
             class="${posterSizeCls} aspect-[2/3] rounded-xl overflow-hidden border border-white/20 shadow-2xl cursor-pointer bg-[#14181c] flex-shrink-0 hover:scale-[1.02] transition-transform relative">
          <img src="${item.coverData || ''}" alt="${esc(item.title)}" loading="lazy" decoding="async" class="w-full h-full object-cover pointer-events-none" />
          ${repInfo?.isReplay ? `
            <span class="absolute bottom-1.5 left-1.5 right-1.5 px-1.5 py-0.5 rounded bg-black/85 border border-[#c084fc]/50 text-[#e9d5ff] text-[9px] font-extrabold truncate">
              ↻ Pasada #${repInfo.runNumber}
            </span>
          ` : ''}
        </div>
        <div class="w-full space-y-1 min-w-0">
          <h4 class="text-xs sm:text-sm font-extrabold text-white line-clamp-2 leading-snug" title="${esc(item.title)}">${esc(item.title)}</h4>
          <div class="flex flex-wrap items-center justify-center gap-1.5">
            ${effRate > 0 ? `
              <span class="inline-flex items-center gap-1 text-[11px] font-extrabold px-2 py-0.5 rounded-md bg-black/35 mv-tabular"
                    style="color:${getTrafficColor(effRate)}">
                ★ ${effRate.toFixed(1)}<span class="opacity-55 font-semibold">/10</span>
              </span>
            ` : `<span class="text-[10px] text-[#7c8a99]">Sin nota</span>`}
            ${item.gotyYear ? `<span class="text-[10px] px-1.5 py-0.5 rounded bg-black/35 text-[#cbd5e1] mv-tabular">${esc(item.gotyYear)}</span>` : ''}
          </div>
        </div>
      ` : `
        <button type="button" onclick="ConsumedAwards.openPicker(${slotIdx})"
                class="${posterSizeCls} aspect-[2/3] rounded-xl border-2 border-dashed border-white/15 hover:border-[#40bcf4]/70 bg-black/25 hover:bg-black/40 flex flex-col items-center justify-center gap-2 text-[#8c9baa] hover:text-white transition-all">
          <i class="fa-solid fa-plus text-base"></i>
          <span class="text-[11px] font-bold px-2">Elegir #${rank}</span>
        </button>
        <span class="text-[11px] text-[#7c8a99]">Puesto vacío</span>
      `}
    </div>
  `;
}

function renderUniformRankRow(slotIdx, item, limit, year) {
  const rank = slotIdx + 1;
  const rankLabel = rank < 10 ? `#0${rank}` : `#${rank}`;
  const repInfo = item ? getItemReplayInfoForYear(item, year) : null;
  const effRate = item ? getEffectiveRatingForYear(item, year) : 0;
  const platText = repInfo?.run?.platform || item?.platform || '';
  const langText = repInfo?.run?.language || item?.language || '';

  return `
    <div data-ca-slot="${slotIdx}"
         ${item ? 'draggable="true"' : ''}
         ondragstart="ConsumedAwards.onDragStart(event, ${slotIdx})"
         ondragend="ConsumedAwards.onDragEnd()"
         ondragover="ConsumedAwards.onDragOver(event)"
         ondragleave="ConsumedAwards.onDragLeave(event)"
         ondrop="ConsumedAwards.onDrop(event, ${slotIdx})"
         class="bg-[#1b2128] hover:bg-[#202730] border border-white/[0.07] rounded-xl px-2.5 sm:px-3.5 py-2 flex items-center gap-3 transition-colors">
      <div class="w-9 sm:w-10 flex-shrink-0 text-center">
        <span class="text-xs sm:text-sm font-black mv-tabular ${item ? 'text-white' : 'text-[#5b6877]'}">${rankLabel}</span>
      </div>

      ${item ? `
        <div onclick="ConsumedAwards.openPicker(${slotIdx})"
             class="w-11 h-[66px] flex-shrink-0 rounded-md overflow-hidden border border-white/15 bg-[#14181c] cursor-pointer shadow">
          <img src="${item.coverData || ''}" alt="${esc(item.title)}" loading="lazy" decoding="async" class="w-full h-full object-cover pointer-events-none" />
        </div>
        <div class="flex-1 min-w-0">
          <div class="flex items-center gap-1.5 min-w-0">
            <h4 class="text-xs sm:text-sm font-bold text-white truncate">${esc(item.title)}</h4>
            ${repInfo?.isReplay ? `
              <span class="px-1.5 py-0.5 rounded bg-[#c084fc]/15 border border-[#c084fc]/35 text-[#e9d5ff] text-[9.5px] font-extrabold flex-shrink-0">
                ↻ #${repInfo.runNumber}
              </span>
            ` : ''}
          </div>
          <div class="flex flex-wrap items-center gap-2 mt-1">
            ${effRate > 0 ? `
              <span class="text-[11px] font-extrabold mv-tabular" style="color:${getTrafficColor(effRate)}">
                ★ ${effRate.toFixed(1)}<span class="opacity-55 font-semibold">/10</span>
              </span>
            ` : `<span class="text-[11px] text-[#6e7d8c]">Sin nota</span>`}
            ${item.gotyYear ? `<span class="text-[10px] px-1.5 py-0.5 rounded bg-white/[0.06] text-[#9ab]">Estreno ${esc(item.gotyYear)}</span>` : ''}
            ${platText ? `<span class="text-[10px] px-1.5 py-0.5 rounded bg-white/[0.06] text-[#9ab]">${esc(platText)}</span>` : ''}
            ${langText ? `<span class="text-[10px] px-1.5 py-0.5 rounded bg-white/[0.06] text-[#7dd3fc]">${esc(langText)}</span>` : ''}
          </div>
        </div>
        <div class="flex items-center gap-1 flex-shrink-0">
          <button type="button" onclick="ConsumedAwards.shiftSlot(${slotIdx}, -1)" title="Subir puesto"
                  class="w-7 h-7 rounded-lg bg-white/[0.04] hover:bg-white/[0.1] text-[#9ab] hover:text-white text-[10px] flex items-center justify-center">
            <i class="fa-solid fa-chevron-up"></i>
          </button>
          <button type="button" onclick="ConsumedAwards.shiftSlot(${slotIdx}, 1)" ${slotIdx >= limit - 1 ? 'disabled' : ''} title="Bajar puesto"
                  class="w-7 h-7 rounded-lg bg-white/[0.04] hover:bg-white/[0.1] disabled:opacity-30 text-[#9ab] hover:text-white text-[10px] flex items-center justify-center">
            <i class="fa-solid fa-chevron-down"></i>
          </button>
          <button type="button" onclick="ConsumedAwards.openPicker(${slotIdx})" title="Cambiar obra"
                  class="w-7 h-7 rounded-lg bg-white/[0.04] hover:bg-white/[0.1] text-[#9ab] hover:text-white text-[10px] flex items-center justify-center">
            <i class="fa-solid fa-arrows-rotate"></i>
          </button>
          <button type="button" onclick="ConsumedAwards.removeSlot(${slotIdx})" title="Quitar"
                  class="w-7 h-7 rounded-lg bg-red-500/10 hover:bg-red-500/25 text-red-300 text-[10px] flex items-center justify-center">
            <i class="fa-solid fa-xmark"></i>
          </button>
        </div>
      ` : `
        <button type="button" onclick="ConsumedAwards.openPicker(${slotIdx})"
                class="w-11 h-[66px] flex-shrink-0 rounded-md border border-dashed border-white/15 hover:border-[#40bcf4] bg-[#14181c] text-[#6e7d8c] hover:text-[#40bcf4] flex items-center justify-center">
          <i class="fa-solid fa-plus text-xs"></i>
        </button>
        <div onclick="ConsumedAwards.openPicker(${slotIdx})" class="flex-1 min-w-0 cursor-pointer py-2">
          <span class="text-xs text-[#6e7d8c] hover:text-[#9ab]">Puesto #${rank} disponible — Toca para elegir</span>
        </div>
        <button type="button" onclick="ConsumedAwards.openPicker(${slotIdx})"
                class="px-2.5 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-[#dce4ec] text-[11px] font-semibold flex-shrink-0">
          Elegir
        </button>
      `}
    </div>
  `;
}

function renderMonthlyBoardHTML(year, activeFmt, eligible, workMap) {
  return `
    <div class="space-y-3.5">
      <div class="p-3.5 rounded-2xl bg-[#181d23] border border-white/[0.08] flex flex-wrap items-center justify-between gap-2.5">
        <div>
          <h2 class="text-sm font-black text-white flex items-center gap-2">
            <i class="fa-solid fa-crown text-[#c084fc]"></i>
            <span>GOTY Mensual ${esc(year)} — ${esc(activeFmt.name)}</span>
          </h2>
          <p class="text-[11px] text-[#8c9baa]">Corona tu #1 y mención #2 de cada mes en esta categoría (incluye rejugadas con mes asignado).</p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <button type="button" onclick="ConsumedAwards.autoCrownMonths()"
                  class="h-8 px-3 rounded-xl bg-[#c084fc]/15 hover:bg-[#c084fc] text-[#e9d5ff] hover:text-black border border-[#c084fc]/40 text-xs font-extrabold transition-colors">
            <i class="fa-solid fa-wand-magic-sparkles mr-1"></i>Auto-coronar meses
          </button>
          <button type="button" onclick="ConsumedAwards.sendMonthlyWinnersToAnnual()"
                  class="h-8 px-3 rounded-xl bg-[#00e054] hover:brightness-105 text-black text-xs font-extrabold shadow">
            <i class="fa-solid fa-trophy mr-1"></i>Enviar ganadores al Ranking Anual
          </button>
        </div>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
        ${MONTHS_ES.map((m) => {
          const rec = getMonthRecord(year, m.id, activeFmt.id, workMap);
          const firstWork = rec.first ? workMap.get(rec.first) : null;
          const secondWork = rec.second ? workMap.get(rec.second) : null;
          const monthPool = eligible.filter((it) => getItemConsumptionMonthsForYear(it, year).includes(m.id));
          const firstRate = firstWork ? getEffectiveRatingForYear(firstWork, year) : 0;

          return `
            <div class="rounded-2xl bg-[#161b22] border ${firstWork ? 'border-[#c084fc]/45' : 'border-white/[0.08]'} p-3.5 flex flex-col justify-between gap-3 shadow">
              <div class="flex items-center justify-between border-b border-white/[0.06] pb-2">
                <div class="flex items-center gap-2">
                  <span class="px-2 py-0.5 rounded-md bg-[#0f1318] text-[#c084fc] text-[10px] font-black uppercase mv-tabular">${m.id}</span>
                  <h3 class="text-sm font-black text-white">${esc(m.name)}</h3>
                </div>
                <span class="text-[10.5px] font-bold text-[#8c9baa] mv-tabular">${monthPool.length} ${monthPool.length === 1 ? 'obra' : 'obras'}</span>
              </div>

              ${firstWork ? `
                <div class="p-2 rounded-xl bg-[#10141a] border border-amber-400/40 flex items-center gap-2.5">
                  <div onclick="ConsumedAwards.openMonthPicker('${m.id}', 'first')"
                       class="w-12 h-16 rounded-lg overflow-hidden bg-[#1b222c] border border-white/15 flex-shrink-0 cursor-pointer">
                    <img src="${firstWork.coverData || ''}" loading="lazy" decoding="async" class="w-full h-full object-cover" />
                  </div>
                  <div class="min-w-0 flex-1 space-y-0.5">
                    <span class="text-[9.5px] font-black uppercase text-amber-400 flex items-center gap-1">
                      <i class="fa-solid fa-crown text-[8.5px]"></i>#1 ${esc(m.short)}
                    </span>
                    <div onclick="ConsumedAwards.openMonthPicker('${m.id}', 'first')"
                         class="text-xs font-extrabold text-white truncate cursor-pointer hover:text-amber-300" title="${esc(firstWork.title)}">
                      ${esc(firstWork.title)}
                    </div>
                    ${firstRate > 0 ? `
                      <span class="text-[10.5px] font-black mv-tabular" style="color:${getTrafficColor(firstRate)}">★ ${firstRate.toFixed(1)}</span>
                    ` : ''}
                  </div>
                  <button type="button" onclick="ConsumedAwards.clearMonthSlot('${m.id}', 'first')"
                          class="text-[#6e7d8c] hover:text-red-400 text-xs px-1">✕</button>
                </div>
              ` : `
                <button type="button" onclick="ConsumedAwards.openMonthPicker('${m.id}', 'first')"
                        class="h-20 rounded-xl border border-dashed border-white/15 hover:border-[#c084fc] bg-[#10141a]/70 text-[#8c9baa] hover:text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors">
                  <i class="fa-solid fa-crown text-amber-400/70"></i><span>Elegir #1 de ${esc(m.name)}</span>
                </button>
              `}

              ${secondWork ? `
                <div class="px-2.5 py-1.5 rounded-xl bg-[#10141a] border border-white/10 flex items-center gap-2">
                  <span class="text-[10px] font-black text-slate-300">#2</span>
                  <img src="${secondWork.coverData || ''}" loading="lazy" decoding="async" class="w-6 h-8 rounded object-cover flex-shrink-0" />
                  <span onclick="ConsumedAwards.openMonthPicker('${m.id}', 'second')"
                        class="text-[11px] font-bold text-[#dce4ec] truncate flex-1 cursor-pointer hover:text-white">${esc(secondWork.title)}</span>
                  <button type="button" onclick="ConsumedAwards.clearMonthSlot('${m.id}', 'second')"
                          class="text-[#6e7d8c] hover:text-red-400 text-[10px]">✕</button>
                </div>
              ` : `
                <button type="button" onclick="ConsumedAwards.openMonthPicker('${m.id}', 'second')"
                        class="py-1.5 px-2.5 rounded-lg bg-white/[0.03] hover:bg-white/[0.08] text-[#7c8a99] hover:text-white text-[10.5px] font-semibold text-left">
                  + Mención #2 (opcional)
                </button>
              `}
            </div>
          `;
        }).join('')}
      </div>
    </div>
  `;
}

function renderSlotPickerItemsHTML(filtered, slots, targetSlotIdx, maxShow, year) {
  if (!filtered.length) {
    return `<div class="col-span-full py-8 text-center text-xs text-[#8c9baa]">No se encontraron obras con ese nombre.</div>`;
  }
  const visible = filtered.slice(0, maxShow);
  let html = visible.map((item) => {
    const currentPos = slots.indexOf(item.id);
    const isHere = currentPos === targetSlotIdx;
    const repInfo = getItemReplayInfoForYear(item, year);
    const effRate = getEffectiveRatingForYear(item, year);

    return `
      <button type="button" onclick="ConsumedAwards.assignSlotItem(${targetSlotIdx}, '${item.id}')"
              class="text-left bg-[#14181c] hover:bg-[#232b35] border ${isHere ? 'border-[#40bcf4]' : 'border-white/[0.07]'} rounded-xl p-2 flex flex-col gap-1.5 transition-colors relative">
        ${currentPos > -1 ? `
          <span class="absolute top-2.5 right-2.5 z-10 px-1.5 py-0.5 rounded bg-[#40bcf4] text-black text-[10px] font-black mv-tabular shadow">
            #${currentPos + 1}
          </span>
        ` : ''}
        ${repInfo?.isReplay ? `
          <span class="absolute top-2.5 left-2.5 z-10 px-1.5 py-0.5 rounded bg-black/85 border border-[#c084fc]/50 text-[#e9d5ff] text-[9px] font-extrabold">
            ↻ #${repInfo.runNumber}
          </span>
        ` : ''}
        <div class="w-full aspect-[2/3] rounded-lg overflow-hidden bg-[#1f252c]">
          <img src="${item.coverData || ''}" alt="${esc(item.title)}" loading="lazy" decoding="async" class="w-full h-full object-cover" />
        </div>
        <span class="text-[11px] font-bold text-white line-clamp-2 leading-tight">${esc(item.title)}</span>
        ${effRate > 0 ? `
          <span class="text-[10px] font-extrabold mv-tabular" style="color:${getTrafficColor(effRate)}">★ ${effRate.toFixed(1)}/10</span>
        ` : ''}
      </button>
    `;
  }).join('');

  if (filtered.length > maxShow) {
    html += `
      <div class="col-span-full pt-2 text-center">
        <button type="button" onclick="ConsumedAwards.showMorePicker()"
                class="px-4 py-2 rounded-xl bg-white/[0.07] hover:bg-white/[0.14] text-white text-xs font-bold">
          Mostrar más (${filtered.length - maxShow} restantes)
        </button>
      </div>
    `;
  }
  return html;
}

function renderConsumedModalsIfOpen(year, activeFmt, activeSub, eligible, idx) {
  const pickerHost = document.getElementById('modal-picker');
  const subHost = document.getElementById('modal-sub');

  if (caState.pickerSlotIndex !== null && pickerHost) {
    const slotIdx = caState.pickerSlotIndex;
    const slots = getRankingSlots(year, activeFmt.id, activeSub.id, eligible);
    const q = caState.pickerQuery.trim().toLowerCase();
    const filtered = eligible
      .filter((i) => !q || (i.title || '').toLowerCase().includes(q))
      .sort((a, b) => getEffectiveRatingForYear(b, year) - getEffectiveRatingForYear(a, year));

    pickerHost.innerHTML = `
      <div class="mv-anim-in bg-[#1b2128] border border-white/10 rounded-t-2xl sm:rounded-2xl max-w-xl w-full max-h-[85vh] flex flex-col shadow-2xl overflow-hidden">
        <div class="px-4 py-3.5 border-b border-white/[0.07] flex items-center justify-between gap-2">
          <div>
            <h3 class="text-sm font-extrabold text-white">Elegir para el puesto #${slotIdx + 1}</h3>
            <p class="text-[11px] text-[#9ab]">${esc(activeFmt.name)} en ${esc(year)} (${eligible.length} disponibles)</p>
          </div>
          <button type="button" onclick="ConsumedAwards.closeModals()" class="w-7 h-7 rounded-lg text-[#9ab] hover:text-white hover:bg-white/[0.06] flex items-center justify-center">
            <i class="fa-solid fa-xmark"></i>
          </button>
        </div>
        <div class="p-3 border-b border-white/[0.06]">
          <input id="mv-ca-slot-search" type="text" value="${esc(caState.pickerQuery)}"
                 oninput="ConsumedAwards.setSlotPickerQuery(this.value)"
                 placeholder="Filtrar por título..."
                 class="w-full h-9 px-3 rounded-xl bg-[#14181c] border border-white/10 text-white text-xs focus:outline-none focus:border-[#40bcf4]" />
        </div>
        <div id="mv-ca-slot-list" class="p-3 overflow-y-auto flex-1 grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          ${renderSlotPickerItemsHTML(filtered, slots, slotIdx, caState.pickerLimit, year)}
        </div>
      </div>
    `;
    pickerHost.classList.remove('hidden');
    pickerHost.onclick = (e) => { if (e.target === pickerHost) ConsumedAwards.closeModals(); };
    setTimeout(() => document.getElementById('mv-ca-slot-search')?.focus(), 25);
    return;
  }

  if (caState.assignOpen && pickerHost) {
    const q = caState.assignQuery.trim().toLowerCase();
    const allMatching = (appState.items || [])
      .filter((it) => !q || (it.title || '').toLowerCase().includes(q))
      .sort((a, b) => {
        const ya = (idx.allYearsById.get(a.id) || []).length > 0 ? 1 : 0;
        const yb = (idx.allYearsById.get(b.id) || []).length > 0 ? 1 : 0;
        if (ya !== yb) return ya - yb;
        return (a.title || '').localeCompare(b.title || '');
      });
    const visibleList = allMatching.slice(0, caState.assignLimit);

    pickerHost.innerHTML = `
      <div class="mv-anim-in w-full max-w-2xl max-h-[88vh] bg-[#181d23] border border-white/10 rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        <div class="px-5 py-3.5 bg-[#14181c] border-b border-white/[0.08] flex items-center justify-between gap-2">
          <div>
            <h3 class="text-sm font-black text-white flex items-center gap-2">
              <i class="fa-solid fa-calendar-plus text-[#40bcf4]"></i>
              <span>Asignar Año y Mes Principal de Consumo</span>
            </h3>
            <p class="text-[11px] text-[#8c9baa]">Para que una obra participe en varios años a la vez, añade pasadas en su pestaña <strong>Rejugadas</strong>.</p>
          </div>
          <button type="button" onclick="ConsumedAwards.closeModals()" class="w-8 h-8 rounded-lg bg-white/[0.06] text-[#9ab] hover:text-white flex items-center justify-center">
            <i class="fa-solid fa-xmark"></i>
          </button>
        </div>

        <div class="px-5 py-3 bg-[#14181c]/70 border-b border-white/[0.06]">
          <input id="mv-ca-assign-search" type="text" value="${esc(caState.assignQuery)}" placeholder="Buscar cualquier obra de tu estantería..."
                 oninput="ConsumedAwards.setAssignSearch(this.value)"
                 class="w-full h-9 px-3 rounded-xl bg-[#101418] border border-white/10 text-white text-xs focus:outline-none focus:border-[#40bcf4]" />
        </div>

        <div class="flex-1 overflow-y-auto p-4 space-y-2">
          ${visibleList.map((it) => {
            const cYear = idx.primaryYearById.get(it.id) || '';
            const allYears = idx.allYearsById.get(it.id) || [];
            const extraRunYears = allYears.filter((y) => y !== cYear);
            const cMonth = cleanMonth(it.consumptionMonth) || getItemConsumptionMonth(it, cYear || null);
            return `
              <div class="p-2 rounded-xl bg-[#12161a] border border-white/[0.07] flex flex-wrap sm:flex-nowrap items-center gap-2.5">
                <img src="${it.coverData || ''}" loading="lazy" decoding="async" class="w-8 h-11 rounded object-cover bg-[#1b2128] flex-shrink-0" />
                <div class="flex-1 min-w-[140px]">
                  <div class="text-xs font-extrabold text-white truncate">${esc(it.title)}</div>
                  <div class="text-[10px] text-[#8c9baa]">
                    ${it.gotyYear ? `Estreno: ${esc(it.gotyYear)}` : 'Sin año estreno'}
                    ${cYear ? ` · <span class="text-[#40bcf4] font-bold">Consumo: ${esc(cYear)}${cMonth ? '/' + cMonth : ''}</span>` : ''}
                    ${extraRunYears.length > 0 ? ` · <span class="text-[#e9d5ff] font-bold">↻ ${esc(extraRunYears.join(', '))}</span>` : ''}
                  </div>
                </div>
                <div class="flex items-center gap-1.5 flex-shrink-0 ml-auto">
                  <button type="button" onclick="ConsumedAwards.setItemYear('${it.id}', '${year}')"
                          class="px-2.5 py-1 rounded-lg text-[10.5px] font-extrabold ${
                            cYear === year ? 'bg-[#40bcf4] text-black' : 'bg-white/[0.06] hover:bg-[#40bcf4] hover:text-black text-[#dce4ec]'
                          }">${esc(year)}</button>
                  <input type="text" maxlength="4" value="${esc(cYear)}" placeholder="Año"
                         onchange="ConsumedAwards.setItemYear('${it.id}', this.value)"
                         class="w-14 h-7 px-1.5 rounded-lg bg-[#1b2128] border border-white/10 text-white text-xs font-bold text-center focus:outline-none mv-tabular" />
                  <select onchange="ConsumedAwards.setItemMonth('${it.id}', this.value)"
                          class="h-7 px-1.5 rounded-lg bg-[#1b2128] border border-white/10 text-white text-[11px] font-semibold focus:outline-none">
                    <option value="">Mes</option>
                    ${MONTHS_ES.map((m) => `<option value="${m.id}" ${cMonth === m.id ? 'selected' : ''}>${m.short}</option>`).join('')}
                  </select>
                </div>
              </div>
            `;
          }).join('')}

          ${allMatching.length > caState.assignLimit ? `
            <div class="pt-2 text-center">
              <button type="button" onclick="ConsumedAwards.showMoreAssign()"
                      class="px-4 py-2 rounded-xl bg-white/[0.07] hover:bg-white/[0.14] text-white text-xs font-bold">
                Mostrar más (${allMatching.length - caState.assignLimit} obras más)
              </button>
            </div>
          ` : ''}
        </div>
      </div>
    `;
    pickerHost.classList.remove('hidden');
    pickerHost.onclick = (e) => { if (e.target === pickerHost) ConsumedAwards.closeModals(); };
    return;
  }

  if (caState.monthPicker && pickerHost) {
    const mp = caState.monthPicker;
    const mMeta = MONTHS_ES.find((x) => x.id === mp.monthId) || MONTHS_ES[0];
    const q = (mp.q || '').trim().toLowerCase();

    const exactMonth = eligible
      .filter((it) => getItemConsumptionMonthsForYear(it, year).includes(mp.monthId))
      .filter((it) => !q || (it.title || '').toLowerCase().includes(q))
      .sort((a, b) => getEffectiveRatingForYear(b, year) - getEffectiveRatingForYear(a, year));

    const otherSameYear = eligible
      .filter((it) => !getItemConsumptionMonthsForYear(it, year).includes(mp.monthId))
      .filter((it) => !q || (it.title || '').toLowerCase().includes(q))
      .sort((a, b) => getEffectiveRatingForYear(b, year) - getEffectiveRatingForYear(a, year))
      .slice(0, 36);

    const renderPickGrid = (arr) => arr.map((it) => {
      const effRate = getEffectiveRatingForYear(it, year);
      const repInfo = getItemReplayInfoForYear(it, year);
      return `
        <button type="button" onclick="ConsumedAwards.pickMonthWinner('${it.id}')"
                class="text-left bg-[#12161a] hover:bg-[#222a34] border border-white/[0.08] rounded-xl p-2 flex flex-col gap-1.5 transition-colors relative">
          ${repInfo?.isReplay ? `
            <span class="absolute top-2.5 left-2.5 z-10 px-1.5 py-0.5 rounded bg-black/85 border border-[#c084fc]/50 text-[#e9d5ff] text-[9px] font-extrabold">
              ↻ #${repInfo.runNumber}
            </span>
          ` : ''}
          <div class="w-full aspect-[2/3] rounded-lg overflow-hidden bg-[#1f252c]">
            <img src="${it.coverData || ''}" loading="lazy" decoding="async" class="w-full h-full object-cover" />
          </div>
          <span class="text-[11px] font-bold text-white line-clamp-2 leading-tight">${esc(it.title)}</span>
          ${effRate > 0 ? `<span class="text-[10px] font-black mv-tabular" style="color:${getTrafficColor(effRate)}">★ ${effRate.toFixed(1)}</span>` : ''}
        </button>
      `;
    }).join('');

    pickerHost.innerHTML = `
      <div class="mv-anim-in w-full max-w-xl max-h-[86vh] bg-[#181d23] border border-white/10 rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        <div class="px-5 py-3.5 bg-[#14181c] border-b border-white/[0.08] flex items-center justify-between">
          <div>
            <h3 class="text-sm font-black text-white">
              ${mp.slot === 'first' ? `GOTY #1 de ${mMeta.name} (${activeFmt.name})` : `Mención #2 de ${mMeta.name} (${activeFmt.name})`}
            </h3>
            <p class="text-[11px] text-[#8c9baa]">Toca cualquier portada para coronarla en ${esc(mMeta.name)} ${esc(year)}.</p>
          </div>
          <button type="button" onclick="ConsumedAwards.closeModals()" class="w-8 h-8 rounded-lg bg-white/[0.06] text-[#9ab] hover:text-white flex items-center justify-center">
            <i class="fa-solid fa-xmark"></i>
          </button>
        </div>

        <div class="p-3 bg-[#14181c]/70 border-b border-white/[0.06]">
          <input id="mv-mp-q" type="text" value="${esc(mp.q)}" placeholder="Filtrar por título..."
                 oninput="ConsumedAwards.setMonthPickerQ(this.value)"
                 class="w-full h-9 px-3 rounded-xl bg-[#101418] border border-white/10 text-white text-xs focus:outline-none focus:border-[#c084fc]" />
        </div>

        <div class="flex-1 overflow-y-auto p-4 space-y-4">
          <div class="space-y-2">
            <h4 class="text-[10.5px] font-extrabold uppercase tracking-wider text-[#c084fc]">Consumidas en ${esc(mMeta.name)} (${exactMonth.length})</h4>
            ${exactMonth.length === 0
              ? `<p class="text-xs text-[#6e7d8c]">Ninguna obra tiene asignado ${esc(mMeta.name)} todavía.</p>`
              : `<div class="grid grid-cols-2 sm:grid-cols-3 gap-2.5">${renderPickGrid(exactMonth)}</div>`}
          </div>

          ${otherSameYear.length > 0 ? `
            <div class="space-y-2 pt-2 border-t border-white/[0.06]">
              <h4 class="text-[10.5px] font-extrabold uppercase tracking-wider text-[#8c9baa]">Otras de ${esc(activeFmt.name)} en ${esc(year)}</h4>
              <div class="grid grid-cols-2 sm:grid-cols-3 gap-2.5">${renderPickGrid(otherSameYear)}</div>
            </div>
          ` : ''}
        </div>
      </div>
    `;
    pickerHost.classList.remove('hidden');
    pickerHost.onclick = (e) => { if (e.target === pickerHost) ConsumedAwards.closeModals(); };
    return;
  }

  if (caState.dialog && subHost) {
    const d = caState.dialog;
    let title = '';
    let subtitle = '';
    let body = '';
    let btnText = 'Guardar';
    let danger = false;

    if (d.type === 'addYear') {
      title = 'Añadir Año de Consumo';
      body = `<input id="mv-ca-dialog-inp" type="number" min="1900" max="2100" value="${esc(year)}"
                     onkeydown="if(event.key==='Enter') ConsumedAwards.submitDialog()"
                     class="w-full px-3.5 py-2.5 rounded-xl bg-[#14181c] border border-white/10 text-white text-sm font-semibold focus:outline-none focus:border-[#40bcf4]" />`;
    } else if (d.type === 'createSub') {
      title = `Nueva subcategoría en ${activeFmt.name}`;
      subtitle = 'Cada subcategoría tiene su propio ranking Top 10 / Top 50.';
      btnText = 'Crear';
      body = `<input id="mv-ca-dialog-inp" type="text" placeholder="Ej: Mejor Rejugada, Mejor Sorpresa, Mejor Historia..."
                     onkeydown="if(event.key==='Enter') ConsumedAwards.submitDialog()"
                     class="w-full px-3.5 py-2.5 rounded-xl bg-[#14181c] border border-white/10 text-white text-sm font-semibold focus:outline-none focus:border-[#40bcf4]" />`;
    } else if (d.type === 'renameSub') {
      title = 'Renombrar subcategoría';
      body = `<input id="mv-ca-dialog-inp" type="text" value="${esc(activeSub.name)}"
                     onkeydown="if(event.key==='Enter') ConsumedAwards.submitDialog()"
                     class="w-full px-3.5 py-2.5 rounded-xl bg-[#14181c] border border-white/10 text-white text-sm font-semibold focus:outline-none focus:border-[#40bcf4]" />`;
    } else if (d.type === 'deleteSub') {
      title = `¿Eliminar "${activeSub.name}"?`;
      subtitle = 'Se borrarán los puestos de esta subcategoría. Tus obras siguen intactas.';
      btnText = 'Eliminar';
      danger = true;
    } else if (d.type === 'clearBoard') {
      title = '¿Vaciar este ranking?';
      subtitle = 'Todos los puestos de este año y categoría quedarán vacíos.';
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
          <button type="button" onclick="ConsumedAwards.closeModals()" class="px-3.5 py-2 rounded-xl bg-white/[0.05] text-white text-xs font-semibold">Cancelar</button>
          <button type="button" onclick="ConsumedAwards.submitDialog()"
                  class="px-4 py-2 rounded-xl text-xs font-bold ${danger ? 'bg-red-500 hover:bg-red-600 text-white' : 'bg-[#40bcf4] text-black'}">
            ${esc(btnText)}
          </button>
        </div>
      </div>
    `;
    subHost.classList.remove('hidden');
    subHost.onclick = (e) => { if (e.target === subHost) ConsumedAwards.closeModals(); };
    setTimeout(() => {
      const inp = document.getElementById('mv-ca-dialog-inp');
      if (inp) { inp.focus(); inp.select(); }
    }, 25);
  }
}

export const ConsumedAwards = {
  closeModals() {
    closeConsumedModals();
    renderConsumedView();
  },

  setYear(y) { caState.year = y; caState.openSubMenu = false; renderConsumedView(); },
  setSubView(v) { caState.subView = v; caState.openSubMenu = false; renderConsumedView(); },
  setCategory(cat) { caState.category = cat; caState.subId = BEST_SUB_ID; caState.openSubMenu = false; renderConsumedView(); },
  setSub(subId) { caState.subId = subId; caState.openSubMenu = false; renderConsumedView(); },
  setOnlyFilled50(val) { caState.onlyFilled50 = !!val; renderConsumedView(); },
  toggleSubMenu(e) { e.stopPropagation(); caState.openSubMenu = !caState.openSubMenu; renderConsumedView(); },

  async setLimit(lim) {
    const s = ensureConsumedStore();
    s.limits[getRankKey(caState.year, caState.category, caState.subId)] = lim === 50 ? 50 : 10;
    await saveStateToDB();
    renderConsumedView();
  },

  openPicker(slotIdx) {
    closeConsumedModals();
    caState.pickerSlotIndex = slotIdx;
    caState.pickerQuery = '';
    caState.pickerLimit = 48;
    renderConsumedView();
  },
  showMorePicker() {
    caState.pickerLimit += 48;
    this.setSlotPickerQuery(caState.pickerQuery);
  },
  setSlotPickerQuery(q) {
    caState.pickerQuery = q || '';
    const container = document.getElementById('mv-ca-slot-list');
    if (!container) return;
    const idx = buildConsumedIndex();
    const eligible = getEligibleForScope(idx.itemsByYear.get(caState.year) || [], caState.category);
    const slots = getRankingSlots(caState.year, caState.category, caState.subId, eligible);
    const term = caState.pickerQuery.trim().toLowerCase();
    const filtered = eligible
      .filter((i) => !term || (i.title || '').toLowerCase().includes(term))
      .sort((a, b) => getEffectiveRatingForYear(b, caState.year) - getEffectiveRatingForYear(a, caState.year));
    container.innerHTML = renderSlotPickerItemsHTML(filtered, slots, caState.pickerSlotIndex, caState.pickerLimit, caState.year);
  },
  async assignSlotItem(slotIdx, itemId) {
    const idx = buildConsumedIndex();
    const eligible = getEligibleForScope(idx.itemsByYear.get(caState.year) || [], caState.category);
    const slots = getRankingSlots(caState.year, caState.category, caState.subId, eligible);
    const prevIdx = slots.indexOf(itemId);
    if (prevIdx > -1) slots[prevIdx] = null;
    slots[slotIdx] = itemId;
    saveRankingSlots(caState.year, caState.category, caState.subId, slots);
    closeConsumedModals();
    await saveStateToDB();
    renderConsumedView();
  },
  async removeSlot(slotIdx) {
    const idx = buildConsumedIndex();
    const eligible = getEligibleForScope(idx.itemsByYear.get(caState.year) || [], caState.category);
    const slots = getRankingSlots(caState.year, caState.category, caState.subId, eligible);
    slots[slotIdx] = null;
    saveRankingSlots(caState.year, caState.category, caState.subId, slots);
    await saveStateToDB();
    renderConsumedView();
  },
  async shiftSlot(slotIdx, delta) {
    const idx = buildConsumedIndex();
    const eligible = getEligibleForScope(idx.itemsByYear.get(caState.year) || [], caState.category);
    const slots = getRankingSlots(caState.year, caState.category, caState.subId, eligible);
    const target = slotIdx + delta;
    if (target < 0 || target >= slots.length) return;
    const tmp = slots[target];
    slots[target] = slots[slotIdx];
    slots[slotIdx] = tmp;
    saveRankingSlots(caState.year, caState.category, caState.subId, slots);
    await saveStateToDB();
    renderConsumedView();
  },
  async autoFill() {
    const idx = buildConsumedIndex();
    const eligible = getEligibleForScope(idx.itemsByYear.get(caState.year) || [], caState.category);
    if (!eligible.length) return;
    const limit = getActiveLimit(caState.year, caState.category, caState.subId);
    const sorted = eligible
      .slice()
      .sort((a, b) => getEffectiveRatingForYear(b, caState.year) - getEffectiveRatingForYear(a, caState.year));
    const slots = new Array(limit).fill(null);
    for (let i = 0; i < Math.min(limit, sorted.length); i++) {
      slots[i] = sorted[i].id;
    }
    saveRankingSlots(caState.year, caState.category, caState.subId, slots);
    await saveStateToDB();
    renderConsumedView();
    showToast('Ranking llenado automáticamente por nota');
  },

  onDragStart(e, slotIdx) {
    caState.draggedSlotIndex = slotIdx;
    e.dataTransfer.setData('text/plain', String(slotIdx));
    e.currentTarget.classList.add('mv-goty-dragging');
  },
  onDragEnd() {
    caState.draggedSlotIndex = null;
    document.querySelectorAll('.mv-goty-dragging, .mv-goty-drag-over').forEach((el) => {
      el.classList.remove('mv-goty-dragging', 'mv-goty-drag-over');
    });
  },
  onDragOver(e) {
    if (caState.draggedSlotIndex === null) return;
    e.preventDefault();
    e.currentTarget.classList.add('mv-goty-drag-over');
  },
  onDragLeave(e) {
    e.currentTarget.classList.remove('mv-goty-drag-over');
  },
  async onDrop(e, targetIdx) {
    e.preventDefault();
    e.currentTarget.classList.remove('mv-goty-drag-over');
    const fromIdx = caState.draggedSlotIndex;
    caState.draggedSlotIndex = null;
    if (fromIdx === null || fromIdx === targetIdx) return;

    const idx = buildConsumedIndex();
    const eligible = getEligibleForScope(idx.itemsByYear.get(caState.year) || [], caState.category);
    const slots = getRankingSlots(caState.year, caState.category, caState.subId, eligible);
    const tmp = slots[targetIdx];
    slots[targetIdx] = slots[fromIdx];
    slots[fromIdx] = tmp;
    saveRankingSlots(caState.year, caState.category, caState.subId, slots);
    await saveStateToDB();
    renderConsumedView();
  },

  openDialog(type) {
    closeConsumedModals();
    caState.dialog = { type };
    renderConsumedView();
  },
  async submitDialog() {
    const d = caState.dialog;
    if (!d) return;
    const store = ensureConsumedStore();
    const subs = store.subcategories[caState.category];
    const inp = document.getElementById('mv-ca-dialog-inp');
    const raw = (inp?.value || '').trim();

    if (d.type === 'addYear') {
      const valid = cleanYear(raw);
      if (!valid) { showToast('Escribe un año válido de 4 dígitos.', 'info'); return; }
      if (!store.customYears.includes(valid)) store.customYears.push(valid);
      caState.year = valid;
    } else if (d.type === 'createSub') {
      if (!raw) return;
      const newSub = { id: uid('csub'), name: raw };
      subs.push(newSub);
      caState.subId = newSub.id;
      showToast(`Subcategoría "${raw}" creada`);
    } else if (d.type === 'renameSub') {
      const target = subs.find((s) => s.id === caState.subId);
      if (target && raw) {
        target.name = raw;
        showToast(`Renombrada a "${raw}"`);
      }
    } else if (d.type === 'deleteSub') {
      const subId = caState.subId;
      store.subcategories[caState.category] = subs.filter((s) => s.id !== subId);
      Object.keys(store.rankings).forEach((k) => {
        if (k.endsWith(`::${caState.category}::${subId}`)) delete store.rankings[k];
      });
      caState.subId = BEST_SUB_ID;
      showToast('Subcategoría eliminada', 'info');
    } else if (d.type === 'clearBoard') {
      const limit = getActiveLimit(caState.year, caState.category, caState.subId);
      saveRankingSlots(caState.year, caState.category, caState.subId, new Array(limit).fill(null));
      showToast('Ranking vaciado', 'info');
    }

    closeConsumedModals();
    await saveStateToDB();
    renderConsumedView();
  },

  // GOTY Mensual
  openMonthPicker(monthId, slot) {
    closeConsumedModals();
    caState.monthPicker = { monthId, slot, q: '' };
    renderConsumedView();
  },
  setMonthPickerQ(val) {
    if (!caState.monthPicker) return;
    caState.monthPicker.q = val || '';
    const pos = document.getElementById('mv-mp-q')?.selectionStart || caState.monthPicker.q.length;
    renderConsumedView();
    const inp = document.getElementById('mv-mp-q');
    if (inp) { inp.focus(); inp.setSelectionRange(pos, pos); }
  },
  async pickMonthWinner(itemId) {
    const mp = caState.monthPicker;
    const item = getWorkById(itemId);
    if (!mp || !item) return;

    const existingMonths = getItemConsumptionMonthsForYear(item, caState.year);
    if (!existingMonths.includes(mp.monthId)) {
      const runInYear = (item.playthroughs || []).find((r) => cleanYear(r.year) === caState.year);
      if (runInYear && !cleanMonth(runInYear.month)) {
        runInYear.month = mp.monthId;
      } else if (!cleanYear(item.consumptionYear) || cleanYear(item.consumptionYear) === caState.year) {
        item.consumptionYear = caState.year;
        item.consumptionMonth = mp.monthId;
      }
    }

    const idx = buildConsumedIndex();
    const rec = getMonthRecord(caState.year, mp.monthId, caState.category, idx.workMap);
    if (mp.slot === 'first') {
      if (rec.second === itemId) rec.second = '';
      rec.first = itemId;
    } else {
      if (rec.first === itemId) rec.first = '';
      rec.second = itemId;
    }

    closeConsumedModals();
    await saveStateToDB();
    renderConsumedView();
    showToast('Mes actualizado');
  },
  async clearMonthSlot(monthId, slot) {
    const idx = buildConsumedIndex();
    const rec = getMonthRecord(caState.year, monthId, caState.category, idx.workMap);
    rec[slot] = '';
    await saveStateToDB();
    renderConsumedView();
  },
  async autoCrownMonths() {
    const idx = buildConsumedIndex();
    const eligible = getEligibleForScope(idx.itemsByYear.get(caState.year) || [], caState.category);
    let crowned = 0;

    MONTHS_ES.forEach((m) => {
      const pool = eligible
        .filter((it) => getItemConsumptionMonthsForYear(it, caState.year).includes(m.id))
        .sort((a, b) => getEffectiveRatingForYear(b, caState.year) - getEffectiveRatingForYear(a, caState.year));
      if (pool.length > 0) {
        const rec = getMonthRecord(caState.year, m.id, caState.category, idx.workMap);
        rec.first = pool[0].id;
        rec.second = pool[1] ? pool[1].id : '';
        crowned++;
      }
    });

    if (!crowned) {
      showToast('Asigna primero el mes de consumo a tus obras o pasadas.', 'info');
      return;
    }
    await saveStateToDB();
    renderConsumedView();
    showToast(`${crowned} mes(es) coronados automáticamente`);
  },
  async sendMonthlyWinnersToAnnual() {
    const idx = buildConsumedIndex();
    const winners = [];
    MONTHS_ES.forEach((m) => {
      const rec = getMonthRecord(caState.year, m.id, caState.category, idx.workMap);
      const w = rec.first ? idx.workMap.get(rec.first) : null;
      if (w && !winners.some((x) => x.id === w.id)) winners.push(w);
    });

    if (!winners.length) {
      showToast('Aún no has coronado ningún ganador mensual en esta categoría.', 'info');
      return;
    }

    winners.sort((a, b) => getEffectiveRatingForYear(b, caState.year) - getEffectiveRatingForYear(a, caState.year));
    const store = ensureConsumedStore();
    const key = getRankKey(caState.year, caState.category, BEST_SUB_ID);
    const limit = winners.length > 10 ? 50 : getActiveLimit(caState.year, caState.category, BEST_SUB_ID);
    if (winners.length > 10) store.limits[key] = 50;

    const slots = new Array(limit).fill(null);
    for (let i = 0; i < Math.min(limit, winners.length); i++) {
      slots[i] = winners[i].id;
    }
    store.rankings[key] = slots;
    caState.subId = BEST_SUB_ID;
    caState.subView = 'annual';

    await saveStateToDB();
    renderConsumedView();
    showToast(`${winners.length} campeones mensuales enviados al Ranking Anual`);
  },

  // Asignación rápida de Año y Mes en lote
  openAssignModal() {
    closeConsumedModals();
    caState.assignOpen = true;
    caState.assignQuery = '';
    caState.assignLimit = 60;
    renderConsumedView();
  },
  showMoreAssign() {
    caState.assignLimit += 60;
    renderConsumedView();
  },
  setAssignSearch(val) {
    caState.assignQuery = val || '';
    caState.assignLimit = 60;
    const pos = document.getElementById('mv-ca-assign-search')?.selectionStart || caState.assignQuery.length;
    renderConsumedView();
    const inp = document.getElementById('mv-ca-assign-search');
    if (inp) { inp.focus(); inp.setSelectionRange(pos, pos); }
  },
  async setItemYear(itemId, rawYear) {
    const it = getWorkById(itemId);
    if (!it) return;
    const clean = String(rawYear || '').trim();
    if (!clean) {
      delete it.consumptionYear;
    } else {
      const valid = cleanYear(clean);
      if (!valid) return;
      it.consumptionYear = valid;
    }
    await saveStateToDB();
    renderConsumedView();
  },
  async setItemMonth(itemId, rawMonth) {
    const it = getWorkById(itemId);
    if (!it) return;
    const valid = cleanMonth(rawMonth);
    if (!valid) {
      delete it.consumptionMonth;
    } else {
      it.consumptionMonth = valid;
      if (!cleanYear(it.consumptionYear)) it.consumptionYear = caState.year;
    }
    await saveStateToDB();
    renderConsumedView();
  },

  // Exportar póster PNG de Mi Año
  async exportPNG() {
    const idx = buildConsumedIndex();
    const year = caState.year;
    const activeFmt = caState.category === 'all'
      ? { id: 'all', name: 'Global Mixto' }
      : (FORMATS.find((f) => f.id === caState.category) || FORMATS[0]);
    const subs = getCategorySubs(activeFmt.id);
    const sub = subs.find((s) => s.id === caState.subId) || subs[0];
    const eligible = getEligibleForScope(idx.itemsByYear.get(year) || [], activeFmt.id);
    const slots = getRankingSlots(year, activeFmt.id, sub.id, eligible);

    const restFilled = [];
    for (let i = 3; i < slots.length; i++) {
      const w = slots[i] ? idx.workMap.get(slots[i]) : null;
      if (w) restFilled.push({ rank: i + 1, item: w });
    }

    showToast('Generando póster PNG de Mi Año...', 'info');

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

    ctx.fillStyle = '#40bcf4';
    ctx.font = '800 18px Inter, sans-serif';
    ctx.fillText(`MI AÑO · CONSUMIDAS EN ${year}`, 40, 42);
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 34px Inter, sans-serif';
    ctx.fillText(`${activeFmt.name} — ${sub.name}`, 40, 82);

    const podiumSpec = [
      { idx: 1, x: 40, y: headerH + 40, w: 300, h: 350, pw: 144, ph: 216, accent: '#cbd5e1', tag: '#2' },
      { idx: 0, x: 370, y: headerH + 8, w: 340, h: 382, pw: 172, ph: 258, accent: '#feca57', tag: 'CAMPEÓN #1' },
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

      const item = slots[p.idx] ? idx.workMap.get(slots[p.idx]) : null;
      const px = p.x + (p.w - p.pw) / 2;
      const py = p.y + 42;

      if (item) {
        const effRate = getEffectiveRatingForYear(item, year);
        const repInfo = getItemReplayInfoForYear(item, year);
        const img = await loadCanvasImage(item.coverData);
        drawCoverFit(ctx, img, px, py, p.pw, p.ph);

        ctx.fillStyle = '#ffffff';
        ctx.font = '700 15px Inter, sans-serif';
        const shortTitle = item.title.length > 26 ? item.title.slice(0, 25) + '…' : item.title;
        ctx.fillText(shortTitle, p.x + p.w / 2, py + p.ph + 26);

        const subParts = [];
        if (effRate > 0) subParts.push(`★ ${effRate.toFixed(1)} / 10`);
        if (repInfo?.isReplay) subParts.push(`Pasada #${repInfo.runNumber}`);
        if (subParts.length) {
          ctx.fillStyle = effRate > 0 ? getTrafficColor(effRate) : '#c084fc';
          ctx.font = '800 14px Inter, sans-serif';
          ctx.fillText(subParts.join(' · '), p.x + p.w / 2, py + p.ph + 48);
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
      const effRate = getEffectiveRatingForYear(entry.item, year);
      const repInfo = getItemReplayInfoForYear(entry.item, year);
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

      const line2 = [];
      if (effRate > 0) line2.push(`★ ${effRate.toFixed(1)} / 10`);
      if (repInfo?.isReplay) line2.push(`Pasada #${repInfo.runNumber}`);
      if (line2.length) {
        ctx.fillStyle = effRate > 0 ? getTrafficColor(effRate) : '#c084fc';
        ctx.font = '800 14px Inter, sans-serif';
        ctx.fillText(line2.join('  ·  '), x + 134, y + 63);
      }
    }

    const link = document.createElement('a');
    link.download = `mi_anio_${year}_${activeFmt.id}_${sub.name}`.toLowerCase().replace(/[^a-z0-9]+/g, '_') + '.png';
    link.href = canvas.toDataURL('image/png');
    link.click();
    showToast('Póster PNG de Mi Año descargado');
  }
};

document.addEventListener('click', (e) => {
  if (caState.openSubMenu && !e.target.closest('.mv-ca-menu-wrap')) {
    caState.openSubMenu = false;
    const host = document.getElementById('view-consumed');
    if (host && !host.classList.contains('hidden')) renderConsumedView();
  }
});

window.ConsumedAwards = ConsumedAwards;
