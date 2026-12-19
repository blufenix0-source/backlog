import { FORMATS, MONTHS_ES } from '../core/config.js';
import {
  appState,
  getWorkById,
  getItemConsumptionYear,
  getItemConsumptionMonth
} from '../core/state.js';
import { saveStateToDB } from '../core/db.js';
import {
  esc,
  uid,
  cleanYear,
  cleanMonth,
  getTrafficColor,
  showToast
} from '../core/utils.js';

const caState = {
  year: String(new Date().getFullYear()),
  subView: 'annual', // 'annual' | 'monthly'
  format: 'all',     // 'all' o ID de formato
  subId: '__best__',
  searchCand: '',
  dragItemId: null,

  // Modales propios
  assignOpen: false,
  assignQuery: '',
  monthPicker: null, // { monthId: '01'..'12', slot: 'first' | 'second', q: '' }
  dialog: null       // { type: 'addYear' | 'addSub' }
};

function ensureConsumedStore() {
  if (!appState.settings.consumedAwards || typeof appState.settings.consumedAwards !== 'object') {
    appState.settings.consumedAwards = { rankings: {}, subcategories: {}, customYears: [], monthly: {} };
  }
  const s = appState.settings.consumedAwards;
  if (!s.rankings) s.rankings = {};
  if (!s.subcategories) s.subcategories = {};
  if (!Array.isArray(s.customYears)) s.customYears = [];
  if (!s.monthly || typeof s.monthly !== 'object') s.monthly = {};
  return s;
}

function getAvailableConsumedYears() {
  const store = ensureConsumedStore();
  const set = new Set();
  (appState.items || []).forEach((it) => {
    const y = getItemConsumptionYear(it);
    if (y) set.add(y);
  });
  store.customYears.forEach((y) => {
    const cy = cleanYear(y);
    if (cy) set.add(cy);
  });
  Object.keys(store.rankings).forEach((k) => {
    const cy = cleanYear(k.split('::')[0]);
    if (cy) set.add(cy);
  });
  Object.keys(store.monthly).forEach((k) => {
    const cy = cleanYear(k.split('::')[0]);
    if (cy) set.add(cy);
  });
  set.add(String(new Date().getFullYear()));
  return Array.from(set).sort((a, b) => Number(b) - Number(a));
}

function getRankingKey(year, format, subId) {
  return `${year}::${format}::${subId || '__best__'}`;
}

function getSubcategoriesForScope(format) {
  const store = ensureConsumedStore();
  return Array.isArray(store.subcategories[format]) ? store.subcategories[format] : [];
}

function getRankingArray(year, format, subId) {
  const store = ensureConsumedStore();
  const key = getRankingKey(year, format, subId);
  if (!Array.isArray(store.rankings[key])) store.rankings[key] = [];
  store.rankings[key] = store.rankings[key].filter((id) => !!getWorkById(id));
  return store.rankings[key];
}

function getMonthRecord(year, monthId, format) {
  const store = ensureConsumedStore();
  const key = `${year}::${monthId}::${format}`;
  const legacyKey = `${year}::${monthId}`;
  if (!store.monthly[key] && format === 'all' && store.monthly[legacyKey]) {
    store.monthly[key] = store.monthly[legacyKey];
  }
  if (!store.monthly[key]) {
    store.monthly[key] = { first: '', second: '', note: '' };
  }
  const rec = store.monthly[key];
  if (rec.first && !getWorkById(rec.first)) rec.first = '';
  if (rec.second && !getWorkById(rec.second)) rec.second = '';
  return rec;
}

export function closeConsumedModals() {
  caState.assignOpen = false;
  caState.monthPicker = null;
  caState.dialog = null;

  const pHost = document.getElementById('modal-picker');
  if (pHost) { pHost.classList.add('hidden'); pHost.innerHTML = ''; }
  const sHost = document.getElementById('modal-sub');
  if (sHost) { sHost.classList.add('hidden'); sHost.innerHTML = ''; }
}

export function renderConsumedView() {
  ensureConsumedStore();
  const host = document.getElementById('view-consumed');
  if (!host) return;

  const years = getAvailableConsumedYears();
  if (!years.includes(caState.year)) caState.year = years[0];

  const subs = getSubcategoriesForScope(caState.format);
  if (caState.subId !== '__best__' && !subs.some((s) => s.id === caState.subId)) {
    caState.subId = '__best__';
  }

  const allItems = appState.items || [];
  const itemsThisYearAll = allItems.filter((it) => getItemConsumptionYear(it) === caState.year);
  const itemsThisScope = caState.format === 'all'
    ? itemsThisYearAll
    : itemsThisYearAll.filter((it) => it.format === caState.format);

  const rated = itemsThisScope.filter((i) => Number(i.rating || 0) > 0);
  const avg = rated.length ? rated.reduce((a, b) => a + Number(b.rating), 0) / rated.length : 0;
  const greenCnt = rated.filter((i) => Number(i.rating) >= 7.0).length;
  const yellowCnt = rated.filter((i) => Number(i.rating) >= 4.0 && Number(i.rating) < 7.0).length;
  const redCnt = rated.filter((i) => Number(i.rating) > 0 && Number(i.rating) < 4.0).length;
  const noDateCount = allItems.filter((i) => !getItemConsumptionYear(i)).length;

  const fmtLabel = caState.format === 'all'
    ? 'Global'
    : (FORMATS.find((f) => f.id === caState.format)?.name || caState.format);

  const crownedMonthsCount = MONTHS_ES.filter((m) => !!getMonthRecord(caState.year, m.id, caState.format).first).length;

  host.innerHTML = `
    <div class="space-y-4 w-full">
      <!-- Conmutador hermano con El GOTY + Botón Asignar Fechas -->
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="inline-flex bg-[#14181c] p-1 rounded-xl border border-white/[0.09]">
          <button type="button" onclick="App.switchTab('goty', false)"
                  class="px-3 py-1.5 rounded-lg text-xs font-bold text-[#9ab] hover:text-white flex items-center gap-1.5 transition-colors">
            <i class="fa-solid fa-trophy text-[#feca57]"></i><span>Por Año de Lanzamiento (GOTY)</span>
          </button>
          <button type="button" class="px-3 py-1.5 rounded-lg text-xs font-extrabold bg-[#262f3a] text-[#40bcf4] flex items-center gap-1.5 shadow-sm">
            <i class="fa-solid fa-calendar-check"></i><span>Por Año de Consumo (Mi Año)</span>
          </button>
        </div>

        <button type="button" onclick="ConsumedAwards.openAssignModal()"
                class="h-9 px-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs font-bold text-[#dce4ec] flex items-center gap-1.5">
          <i class="fa-solid fa-calendar-plus text-[#40bcf4]"></i>
          <span>Asignar año / mes</span>
          ${noDateCount > 0 ? `<span class="px-1.5 py-0.5 rounded-full bg-[#40bcf4]/20 text-[#40bcf4] text-[10px] font-black mv-tabular">${noDateCount} sin fecha</span>` : ''}
        </button>
      </div>

      <!-- Cabecera Anual, Resumen Semáforo y Selector Anual vs Mensual -->
      <div class="rounded-2xl bg-[#181d23] border border-white/[0.08] p-4 sm:p-5 space-y-4">
        <div class="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h1 class="text-xl sm:text-2xl font-black text-white tracking-tight flex items-center gap-2">
              <i class="fa-solid fa-calendar-check text-[#40bcf4]"></i>
              <span>Mi Año ${esc(caState.year)} — ${esc(fmtLabel)}</span>
            </h1>
            <p class="text-xs text-[#8c9baa] mt-0.5">
              Premios personales según cuándo jugaste, viste o leíste cada obra, sin importar su año de estreno.
            </p>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <select onchange="ConsumedAwards.setYear(this.value)"
                    class="h-9 px-3 rounded-xl bg-[#12161a] border border-white/15 text-white text-xs font-extrabold focus:outline-none focus:border-[#40bcf4]">
              ${years.map((y) => `<option value="${esc(y)}" ${caState.year === y ? 'selected' : ''}>📅 Año ${esc(y)}</option>`).join('')}
            </select>
            <button type="button" onclick="ConsumedAwards.openDialog('addYear')"
                    class="h-9 px-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-white text-xs font-bold border border-white/10">
              + Año
            </button>
          </div>
        </div>

        <!-- Mini Resumen Semáforo -->
        <div class="grid grid-cols-2 sm:grid-cols-5 gap-2">
          <div class="p-2.5 rounded-xl bg-[#12161a] border border-white/[0.06]">
            <div class="text-[10px] uppercase font-bold text-[#8c9baa]">Consumidas (${esc(fmtLabel)})</div>
            <div class="text-lg font-black text-white mt-0.5 mv-tabular">${itemsThisScope.length}</div>
          </div>
          <div class="p-2.5 rounded-xl bg-[#12161a] border border-white/[0.06]">
            <div class="text-[10px] uppercase font-bold text-[#8c9baa]">Nota Promedio</div>
            <div class="text-lg font-black mt-0.5 mv-tabular" style="color:${getTrafficColor(avg)}">
              ${avg > 0 ? `★ ${avg.toFixed(1)}` : '—'}
            </div>
          </div>
          <div class="p-2.5 rounded-xl bg-[#12161a] border border-[#00e054]/20">
            <div class="text-[10px] uppercase font-bold text-[#00e054]">Verdes (7 – 10)</div>
            <div class="text-lg font-black text-white mt-0.5 mv-tabular">${greenCnt}</div>
          </div>
          <div class="p-2.5 rounded-xl bg-[#12161a] border border-[#feca57]/20">
            <div class="text-[10px] uppercase font-bold text-[#feca57]">Amarillas (4 – 6.9)</div>
            <div class="text-lg font-black text-white mt-0.5 mv-tabular">${yellowCnt}</div>
          </div>
          <div class="p-2.5 rounded-xl bg-[#12161a] border border-[#ff5252]/20 col-span-2 sm:col-span-1">
            <div class="text-[10px] uppercase font-bold text-[#ff5252]">Rojas (0.1 – 3.9)</div>
            <div class="text-lg font-black text-white mt-0.5 mv-tabular">${redCnt}</div>
          </div>
        </div>

        <!-- Filtros de Formato + Conmutador Podio Anual vs GOTY Mensual -->
        <div class="space-y-2.5 pt-2 border-t border-white/[0.06]">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="inline-flex bg-[#101419] p-1 rounded-xl border border-white/10">
              <button type="button" onclick="ConsumedAwards.setSubView('annual')"
                      class="px-3 py-1.5 rounded-lg text-xs font-extrabold transition-colors flex items-center gap-1.5 ${
                        caState.subView === 'annual' ? 'bg-[#40bcf4] text-black shadow' : 'text-[#9ab] hover:text-white'
                      }">
                <i class="fa-solid fa-medal"></i><span>Podio y Ranking Anual</span>
              </button>
              <button type="button" onclick="ConsumedAwards.setSubView('monthly')"
                      class="px-3 py-1.5 rounded-lg text-xs font-extrabold transition-colors flex items-center gap-1.5 ${
                        caState.subView === 'monthly' ? 'bg-[#c084fc] text-black shadow' : 'text-[#9ab] hover:text-white'
                      }">
                <i class="fa-solid fa-calendar-days"></i>
                <span>GOTY Mensual (${crownedMonthsCount}/12)</span>
              </button>
            </div>
          </div>

          <div class="flex items-center gap-1.5 overflow-x-auto mv-no-scrollbar pb-0.5">
            <button type="button" onclick="ConsumedAwards.setFormat('all')"
                    class="px-3 py-1.5 rounded-xl text-xs font-bold border flex-shrink-0 transition-colors ${
                      caState.format === 'all' ? 'bg-[#262f3a] text-white border-white/25' : 'bg-[#12161a] text-[#9ab] border-white/[0.07] hover:text-white'
                    }">Global (${itemsThisYearAll.length})</button>
            ${FORMATS.map((f) => {
              const cnt = itemsThisYearAll.filter((i) => i.format === f.id).length;
              const act = caState.format === f.id;
              return `
                <button type="button" onclick="ConsumedAwards.setFormat('${f.id}')"
                        class="px-3 py-1.5 rounded-xl text-xs font-bold border flex-shrink-0 transition-colors ${
                          act ? 'bg-[#262f3a] text-white border-white/25' : 'bg-[#12161a] text-[#9ab] border-white/[0.07] hover:text-white'
                        }">
                  <i class="fa-solid ${f.icon} mr-1 text-[10px]" style="color:${f.accent}"></i>${esc(f.name)} (${cnt})
                </button>
              `;
            }).join('')}
          </div>
        </div>
      </div>

      ${caState.subView === 'monthly'
        ? renderMonthlyGotyBoardHTML(itemsThisScope, fmtLabel)
        : renderAnnualConsumedBoardHTML(itemsThisScope, subs)}
    </div>
  `;

  renderConsumedModalsIfOpen(itemsThisScope);
}

/* --------------------------------------------------------------------------
 * SUB-VISTA A: GOTY MENSUAL (ENERO – DICIEMBRE)
 * -------------------------------------------------------------------------- */
function renderMonthlyGotyBoardHTML(itemsThisScope, fmtLabel) {
  return `
    <div class="space-y-3.5">
      <div class="p-3.5 rounded-2xl bg-[#181d23] border border-white/[0.08] flex flex-wrap items-center justify-between gap-2.5">
        <div>
          <h2 class="text-sm font-black text-white flex items-center gap-2">
            <i class="fa-solid fa-crown text-[#c084fc]"></i>
            <span>Calendario GOTY Mensual ${esc(caState.year)} (${esc(fmtLabel)})</span>
          </h2>
          <p class="text-[11px] text-[#8c9baa]">Corona tu obra favorita (#1) y mención de honor (#2) de cada mes para armar tu final de año sin olvidar nada.</p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <button type="button" onclick="ConsumedAwards.autoCrownMonths()"
                  class="h-8 px-3 rounded-xl bg-[#c084fc]/15 hover:bg-[#c084fc] text-[#e9d5ff] hover:text-black border border-[#c084fc]/40 text-xs font-extrabold transition-colors">
            <i class="fa-solid fa-wand-magic-sparkles mr-1"></i>Auto-coronar meses por nota
          </button>
          <button type="button" onclick="ConsumedAwards.sendMonthlyWinnersToAnnual()"
                  class="h-8 px-3 rounded-xl bg-[#00e054] hover:brightness-105 text-black text-xs font-extrabold shadow">
            <i class="fa-solid fa-trophy mr-1"></i>Enviar ganadores al Podio Anual
          </button>
        </div>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
        ${MONTHS_ES.map((m) => {
          const rec = getMonthRecord(caState.year, m.id, caState.format);
          const firstWork = rec.first ? getWorkById(rec.first) : null;
          const secondWork = rec.second ? getWorkById(rec.second) : null;
          const monthPool = itemsThisScope.filter((it) => getItemConsumptionMonth(it, caState.year) === m.id);

          return `
            <div class="rounded-2xl bg-[#161b22] border ${firstWork ? 'border-[#c084fc]/45' : 'border-white/[0.08]'} p-3.5 flex flex-col justify-between gap-3 shadow">
              <div class="flex items-center justify-between border-b border-white/[0.06] pb-2">
                <div class="flex items-center gap-2">
                  <span class="px-2 py-0.5 rounded-md bg-[#0f1318] text-[#c084fc] text-[10px] font-black uppercase mv-tabular">${m.id}</span>
                  <h3 class="text-sm font-black text-white">${esc(m.name)}</h3>
                </div>
                <span class="text-[10.5px] font-bold text-[#8c9baa] mv-tabular">${monthPool.length} ${monthPool.length === 1 ? 'obra' : 'obras'}</span>
              </div>

              <!-- Ganador #1 del Mes -->
              ${firstWork ? `
                <div class="p-2 rounded-xl bg-[#10141a] border border-amber-400/40 flex items-center gap-2.5">
                  <div onclick="ConsumedAwards.openMonthPicker('${m.id}', 'first')"
                       class="w-12 h-16 rounded-lg overflow-hidden bg-[#1b222c] border border-white/15 flex-shrink-0 cursor-pointer">
                    <img src="${firstWork.coverData || ''}" alt="${esc(firstWork.title)}" class="w-full h-full object-cover" />
                  </div>
                  <div class="min-w-0 flex-1 space-y-0.5">
                    <span class="text-[9.5px] font-black uppercase text-amber-400 flex items-center gap-1">
                      <i class="fa-solid fa-crown text-[8.5px]"></i>GOTY ${esc(m.short)}
                    </span>
                    <div onclick="ConsumedAwards.openMonthPicker('${m.id}', 'first')"
                         class="text-xs font-extrabold text-white truncate cursor-pointer hover:text-amber-300" title="${esc(firstWork.title)}">
                      ${esc(firstWork.title)}
                    </div>
                    ${Number(firstWork.rating || 0) > 0 ? `
                      <span class="text-[10.5px] font-black mv-tabular" style="color:${getTrafficColor(firstWork.rating)}">★ ${Number(firstWork.rating).toFixed(1)}</span>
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

              <!-- Subcampeón / Mención #2 del Mes -->
              ${secondWork ? `
                <div class="px-2.5 py-1.5 rounded-xl bg-[#10141a] border border-white/10 flex items-center gap-2">
                  <span class="text-[10px] font-black text-slate-300">#2</span>
                  <img src="${secondWork.coverData || ''}" class="w-6 h-8 rounded object-cover flex-shrink-0" />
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

/* --------------------------------------------------------------------------
 * SUB-VISTA B: PODIO Y RANKING ANUAL DE CONSUMO
 * -------------------------------------------------------------------------- */
function renderAnnualConsumedBoardHTML(itemsThisScope, subs) {
  const rankIds = getRankingArray(caState.year, caState.format, caState.subId);
  const rankSet = new Set(rankIds);
  const rankedItems = rankIds.map((id) => getWorkById(id)).filter(Boolean);

  const q = caState.searchCand.trim().toLowerCase();
  const candidates = itemsThisScope
    .filter((it) => !rankSet.has(it.id))
    .filter((it) => !q || (it.title || '').toLowerCase().includes(q))
    .sort((a, b) => Number(b.rating || 0) - Number(a.rating || 0) || (a.title || '').localeCompare(b.title || ''));

  const podium1 = rankedItems[0] || null;
  const podium2 = rankedItems[1] || null;
  const podium3 = rankedItems[2] || null;
  const restRanked = rankedItems.slice(3);

  return `
    <div class="space-y-4">
      <!-- Subcategorías + Auto-rellenar -->
      <div class="flex flex-wrap items-center gap-1.5 bg-[#181d23] p-3 rounded-2xl border border-white/[0.08]">
        <button type="button" onclick="ConsumedAwards.setSub('__best__')"
                class="px-2.5 py-1 rounded-lg text-[11px] font-extrabold border ${
                  caState.subId === '__best__' ? 'bg-[#262f3a] text-[#feca57] border-[#feca57]/45' : 'bg-[#12161a] text-[#8c9baa] border-white/[0.07] hover:text-white'
                }">🏆 Lo Mejor del Año</button>
        ${subs.map((s) => `
          <div class="inline-flex items-center rounded-lg border overflow-hidden ${
            caState.subId === s.id ? 'bg-[#262f3a] border-[#40bcf4]/50' : 'bg-[#12161a] border-white/[0.07]'
          }">
            <button type="button" onclick="ConsumedAwards.setSub('${esc(s.id)}')"
                    class="px-2.5 py-1 text-[11px] font-bold ${caState.subId === s.id ? 'text-white' : 'text-[#8c9baa] hover:text-white'}">
              ${esc(s.name)}
            </button>
            <button type="button" onclick="ConsumedAwards.deleteSub('${esc(s.id)}')"
                    class="px-1.5 py-1 text-[10px] text-[#6e7d8c] hover:text-red-400">✕</button>
          </div>
        `).join('')}
        <button type="button" onclick="ConsumedAwards.openDialog('addSub')"
                class="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-white/[0.04] hover:bg-white/[0.1] text-[#9ab] hover:text-white border border-dashed border-white/15">
          + Subcategoría
        </button>

        <div class="ml-auto flex items-center gap-1.5">
          <button type="button" onclick="ConsumedAwards.autoFillByRating()"
                  class="px-2.5 py-1 rounded-lg bg-[#00e054]/15 hover:bg-[#00e054]/25 text-[#00e054] border border-[#00e054]/30 text-[11px] font-extrabold">
            <i class="fa-solid fa-wand-magic-sparkles mr-1"></i>Auto-rellenar por nota
          </button>
          ${rankedItems.length > 0 ? `
            <button type="button" onclick="ConsumedAwards.clearRanking()"
                    class="px-2.5 py-1 rounded-lg bg-red-500/10 hover:bg-red-500/25 text-red-300 text-[11px] font-bold">
              Limpiar
            </button>
          ` : ''}
        </div>
      </div>

      <!-- Podio #1, #2, #3 -->
      <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
        ${renderConsumedPodiumSlot(podium2, 2, '🥈 #2 Plata', 'mv-goty-podium-2', 'sm:order-1', rankedItems.length)}
        ${renderConsumedPodiumSlot(podium1, 1, '🥇 #1 Lo Mejor', 'mv-goty-podium-1 sm:-translate-y-1.5', 'sm:order-2', rankedItems.length)}
        ${renderConsumedPodiumSlot(podium3, 3, '🥉 #3 Bronce', 'mv-goty-podium-3', 'sm:order-3', rankedItems.length)}
      </div>

      <!-- Resto del Ranking (#4+) -->
      ${restRanked.length > 0 ? `
        <div class="rounded-2xl bg-[#181d23] border border-white/[0.08] p-4 space-y-2">
          <h3 class="text-xs font-extrabold uppercase tracking-wider text-[#9ab]">Resto del Ranking (${rankedItems.length} en total)</h3>
          ${restRanked.map((it, idx) => {
            const rank = idx + 4;
            const rating = Number(it.rating || 0);
            return `
              <div draggable="true"
                   ondragstart="ConsumedAwards.onDragStart(event, '${it.id}')"
                   ondragover="event.preventDefault()"
                   ondrop="ConsumedAwards.onDrop(event, '${it.id}')"
                   class="p-2 rounded-xl bg-[#12161a] border border-white/[0.07] flex items-center gap-3">
                <span class="w-7 text-center text-xs font-black text-[#8c9baa] cursor-grab mv-tabular">#${rank}</span>
                <div class="w-9 h-12 rounded-md overflow-hidden bg-[#1b2128] flex-shrink-0">
                  <img src="${it.coverData || ''}" class="w-full h-full object-cover" />
                </div>
                <div class="flex-1 min-w-0">
                  <div class="text-xs font-extrabold text-white truncate">${esc(it.title)}</div>
                  <div class="flex items-center gap-2 text-[10.5px] text-[#8c9baa]">
                    ${it.gotyYear ? `<span>Estreno ${esc(it.gotyYear)}</span>` : ''}
                    ${rating > 0 ? `<span class="font-extrabold mv-tabular" style="color:${getTrafficColor(rating)}">★ ${rating.toFixed(1)}</span>` : ''}
                  </div>
                </div>
                <div class="flex items-center gap-1 flex-shrink-0">
                  <button type="button" onclick="ConsumedAwards.shiftItem('${it.id}', -1)"
                          class="w-7 h-7 rounded-lg bg-white/[0.05] hover:bg-white/[0.12] text-[#9ab] hover:text-white text-[10px]">▲</button>
                  <button type="button" onclick="ConsumedAwards.shiftItem('${it.id}', 1)" ${rank === rankedItems.length ? 'disabled' : ''}
                          class="w-7 h-7 rounded-lg bg-white/[0.05] hover:bg-white/[0.12] disabled:opacity-30 text-[#9ab] hover:text-white text-[10px]">▼</button>
                  <button type="button" onclick="ConsumedAwards.removeFromRanking('${it.id}')"
                          class="w-7 h-7 rounded-lg bg-red-500/15 hover:bg-red-500/30 text-red-300 text-[10px]">✕</button>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      ` : ''}

      <!-- Bolsa de Candidatos Consumidos en el Año -->
      <div class="rounded-2xl bg-[#181d23] border border-white/[0.08] p-4 space-y-3">
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 class="text-xs font-extrabold uppercase tracking-wider text-[#9ab]">
              Candidatos consumidos en ${esc(caState.year)} (${candidates.length} disponibles)
            </h3>
            <p class="text-[11px] text-[#7c8a99]">Toca cualquier portada para sumarla al siguiente puesto de tu ranking.</p>
          </div>
          <input id="mv-ca-cand-search" type="text" value="${esc(caState.searchCand)}" placeholder="Filtrar candidatos..."
                 oninput="ConsumedAwards.setSearch(this.value)"
                 class="h-8 w-full sm:w-56 px-3 rounded-lg bg-[#12161a] border border-white/10 text-white text-xs focus:outline-none focus:border-[#40bcf4]" />
        </div>

        ${candidates.length === 0 ? `
          <div class="py-8 text-center rounded-xl bg-[#12161a] border border-dashed border-white/10 space-y-2">
            <p class="text-xs text-[#8c9baa]">
              ${itemsThisScope.length === 0
                ? `No tienes obras registradas con consumo en ${esc(caState.year)} para este filtro.`
                : 'Ya incluiste todos los candidatos disponibles en tu ranking.'}
            </p>
            ${itemsThisScope.length === 0 ? `
              <button type="button" onclick="ConsumedAwards.openAssignModal()"
                      class="px-3.5 py-1.5 rounded-lg bg-[#40bcf4] text-black text-xs font-extrabold">
                Asignar obras a ${esc(caState.year)}
              </button>
            ` : ''}
          </div>
        ` : `
          <div class="grid grid-cols-3 sm:grid-cols-5 md:grid-cols-6 lg:grid-cols-7 gap-2.5">
            ${candidates.map((it) => {
              const r = Number(it.rating || 0);
              return `
                <div onclick="ConsumedAwards.addToRanking('${it.id}')"
                     class="group rounded-xl bg-[#12161a] border border-white/[0.08] hover:border-[#40bcf4] overflow-hidden cursor-pointer transition-all flex flex-col">
                  <div class="relative aspect-[2/3] bg-[#0e1115] overflow-hidden">
                    <img src="${it.coverData || ''}" class="w-full h-full object-cover group-hover:scale-105 transition-transform" />
                    ${r > 0 ? `<span class="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded bg-black/80 text-[9px] font-black mv-tabular" style="color:${getTrafficColor(r)}">★${r.toFixed(1)}</span>` : ''}
                    <span class="absolute inset-0 bg-[#40bcf4]/20 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                      <span class="px-2 py-1 rounded-lg bg-black/85 text-[#40bcf4] text-[10px] font-black">+ Añadir</span>
                    </span>
                  </div>
                  <div class="p-1.5">
                    <div class="text-[10.5px] font-extrabold text-white truncate">${esc(it.title)}</div>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        `}
      </div>
    </div>
  `;
}

function renderConsumedPodiumSlot(item, rank, label, extraCls, orderCls, totalLen) {
  if (!item) {
    return `
      <div class="${orderCls} rounded-2xl border border-dashed border-white/15 bg-[#14181c]/70 p-4 text-center space-y-1.5 min-h-[168px] flex flex-col items-center justify-center">
        <span class="text-xs font-black text-[#8c9baa]">${label}</span>
        <span class="text-[11px] text-[#5e6c7b]">Elige un candidato abajo</span>
      </div>
    `;
  }
  const rating = Number(item.rating || 0);
  return `
    <div draggable="true"
         ondragstart="ConsumedAwards.onDragStart(event, '${item.id}')"
         ondragover="event.preventDefault()"
         ondrop="ConsumedAwards.onDrop(event, '${item.id}')"
         class="${orderCls} ${extraCls} rounded-2xl border p-3.5 flex flex-col gap-3">
      <div class="flex items-center justify-between gap-2">
        <span class="text-xs font-black text-white">${label}</span>
        <div class="flex items-center gap-1">
          <button type="button" onclick="ConsumedAwards.shiftItem('${item.id}', -1)" ${rank === 1 ? 'disabled' : ''}
                  class="w-6 h-6 rounded bg-black/40 hover:bg-black/70 disabled:opacity-30 text-white text-[9px]">▲</button>
          <button type="button" onclick="ConsumedAwards.shiftItem('${item.id}', 1)" ${rank >= totalLen ? 'disabled' : ''}
                  class="w-6 h-6 rounded bg-black/40 hover:bg-black/70 disabled:opacity-30 text-white text-[9px]">▼</button>
          <button type="button" onclick="ConsumedAwards.removeFromRanking('${item.id}')"
                  class="w-6 h-6 rounded bg-red-500/20 hover:bg-red-500/40 text-red-200 text-[9px]">✕</button>
        </div>
      </div>
      <div class="flex items-center gap-3">
        <div class="w-16 h-24 rounded-xl overflow-hidden bg-[#101418] border border-white/15 flex-shrink-0 shadow-lg">
          <img src="${item.coverData || ''}" class="w-full h-full object-cover" />
        </div>
        <div class="min-w-0 flex-1 space-y-1">
          <div class="text-sm font-black text-white leading-snug line-clamp-2">${esc(item.title)}</div>
          <div class="flex flex-wrap items-center gap-1.5">
            ${rating > 0 ? `<span class="text-xs font-black mv-tabular" style="color:${getTrafficColor(rating)}">★ ${rating.toFixed(1)}</span>` : ''}
            ${item.gotyYear ? `<span class="px-1.5 py-0.5 rounded bg-white/[0.08] text-[10px] font-bold text-[#cbd5e1]">Estreno ${esc(item.gotyYear)}</span>` : ''}
          </div>
        </div>
      </div>
    </div>
  `;
}

/* --------------------------------------------------------------------------
 * MODALES: ASIGNACIÓN EN LOTE (AÑO + MES), SELECTOR MENSUAL Y DIÁLOGOS
 * -------------------------------------------------------------------------- */
function renderConsumedModalsIfOpen(itemsThisScope) {
  const pickerHost = document.getElementById('modal-picker');
  const subHost = document.getElementById('modal-sub');

  // 1. Modal de asignación rápida de Año y Mes de consumo en lote
  if (caState.assignOpen && pickerHost) {
    const q = caState.assignQuery.trim().toLowerCase();
    const list = (appState.items || [])
      .filter((it) => !q || (it.title || '').toLowerCase().includes(q))
      .sort((a, b) => {
        const ya = getItemConsumptionYear(a) ? 1 : 0;
        const yb = getItemConsumptionYear(b) ? 1 : 0;
        if (ya !== yb) return ya - yb;
        return (a.title || '').localeCompare(b.title || '');
      });

    pickerHost.innerHTML = `
      <div class="mv-anim-in w-full max-w-2xl max-h-[88vh] bg-[#181d23] border border-white/10 rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        <div class="px-5 py-3.5 bg-[#14181c] border-b border-white/[0.08] flex items-center justify-between gap-2">
          <div>
            <h3 class="text-sm font-black text-white flex items-center gap-2">
              <i class="fa-solid fa-calendar-plus text-[#40bcf4]"></i>
              <span>Asignar Año y Mes de Consumo</span>
            </h3>
            <p class="text-[11px] text-[#8c9baa]">Define cuándo viste o jugaste cada obra para tus premios de Mi Año y GOTY Mensual.</p>
          </div>
          <button type="button" onclick="ConsumedAwards.closeModals()" class="w-8 h-8 rounded-lg bg-white/[0.06] text-[#9ab] hover:text-white flex items-center justify-center">
            <i class="fa-solid fa-xmark"></i>
          </button>
        </div>

        <div class="px-5 py-3 bg-[#14181c]/70 border-b border-white/[0.06]">
          <input id="mv-ca-assign-search" type="text" value="${esc(caState.assignQuery)}" placeholder="Buscar obra..."
                 oninput="ConsumedAwards.setAssignSearch(this.value)"
                 class="w-full h-9 px-3 rounded-xl bg-[#101418] border border-white/10 text-white text-xs focus:outline-none focus:border-[#40bcf4]" />
        </div>

        <div class="flex-1 overflow-y-auto p-4 space-y-2">
          ${list.map((it) => {
            const cYear = getItemConsumptionYear(it);
            const cMonth = getItemConsumptionMonth(it, cYear || null);
            return `
              <div class="p-2 rounded-xl bg-[#12161a] border border-white/[0.07] flex flex-wrap sm:flex-nowrap items-center gap-2.5">
                <img src="${it.coverData || ''}" class="w-8 h-11 rounded object-cover bg-[#1b2128] flex-shrink-0" />
                <div class="flex-1 min-w-[140px]">
                  <div class="text-xs font-extrabold text-white truncate">${esc(it.title)}</div>
                  <div class="text-[10px] text-[#8c9baa]">
                    ${it.gotyYear ? `Estreno: ${esc(it.gotyYear)}` : 'Sin año estreno'}
                    ${cYear ? ` · <span class="text-[#40bcf4] font-bold">Consumo: ${esc(cYear)}${cMonth ? '/' + cMonth : ''}</span>` : ''}
                  </div>
                </div>
                <div class="flex items-center gap-1.5 flex-shrink-0 ml-auto">
                  <button type="button" onclick="ConsumedAwards.setItemYear('${it.id}', '${caState.year}')"
                          class="px-2.5 py-1 rounded-lg text-[10.5px] font-extrabold ${
                            cYear === caState.year ? 'bg-[#40bcf4] text-black' : 'bg-white/[0.06] hover:bg-[#40bcf4] hover:text-black text-[#dce4ec]'
                          }">${esc(caState.year)}</button>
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
        </div>
      </div>
    `;
    pickerHost.classList.remove('hidden');
    pickerHost.onclick = (e) => { if (e.target === pickerHost) ConsumedAwards.closeModals(); };
    return;
  }

  // 2. Selector de ganador mensual (#1 o #2)
  if (caState.monthPicker && pickerHost) {
    const mp = caState.monthPicker;
    const mMeta = MONTHS_ES.find((x) => x.id === mp.monthId) || MONTHS_ES[0];
    const q = (mp.q || '').trim().toLowerCase();

    const exactMonth = itemsThisScope
      .filter((it) => getItemConsumptionMonth(it, caState.year) === mp.monthId)
      .filter((it) => !q || (it.title || '').toLowerCase().includes(q))
      .sort((a, b) => Number(b.rating || 0) - Number(a.rating || 0));

    const otherSameYear = itemsThisScope
      .filter((it) => getItemConsumptionMonth(it, caState.year) !== mp.monthId)
      .filter((it) => !q || (it.title || '').toLowerCase().includes(q))
      .sort((a, b) => Number(b.rating || 0) - Number(a.rating || 0));

    const renderPickGrid = (arr) => arr.map((it) => `
      <button type="button" onclick="ConsumedAwards.pickMonthWinner('${it.id}')"
              class="text-left bg-[#12161a] hover:bg-[#222a34] border border-white/[0.08] rounded-xl p-2 flex flex-col gap-1.5 transition-colors">
        <div class="w-full aspect-[2/3] rounded-lg overflow-hidden bg-[#1f252c]">
          <img src="${it.coverData || ''}" class="w-full h-full object-cover" />
        </div>
        <span class="text-[11px] font-bold text-white line-clamp-2 leading-tight">${esc(it.title)}</span>
        ${Number(it.rating || 0) > 0 ? `<span class="text-[10px] font-black mv-tabular" style="color:${getTrafficColor(it.rating)}">★ ${Number(it.rating).toFixed(1)}</span>` : ''}
      </button>
    `).join('');

    pickerHost.innerHTML = `
      <div class="mv-anim-in w-full max-w-xl max-h-[86vh] bg-[#181d23] border border-white/10 rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        <div class="px-5 py-3.5 bg-[#14181c] border-b border-white/[0.08] flex items-center justify-between">
          <div>
            <h3 class="text-sm font-black text-white">
              ${mp.slot === 'first' ? `Elegir GOTY #1 de ${mMeta.name} ${caState.year}` : `Elegir Mención #2 de ${mMeta.name} ${caState.year}`}
            </h3>
            <p class="text-[11px] text-[#8c9baa]">Si eliges una obra del año sin mes, se marcará automáticamente en ${esc(mMeta.name)}.</p>
          </div>
          <button type="button" onclick="ConsumedAwards.closeModals()" class="w-8 h-8 rounded-lg bg-white/[0.06] text-[#9ab] hover:text-white flex items-center justify-center">
            <i class="fa-solid fa-xmark"></i>
          </button>
        </div>

        <div class="p-3 bg-[#14181c]/70 border-b border-white/[0.06]">
          <input id="mv-mp-q" type="text" value="${esc(mp.q)}" placeholder="Filtrar obra..."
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
              <h4 class="text-[10.5px] font-extrabold uppercase tracking-wider text-[#8c9baa]">Otras consumidas en ${esc(caState.year)} (${otherSameYear.length})</h4>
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

  // 3. Diálogo limpio para + Año o + Subcategoría
  if (caState.dialog && subHost) {
    const isYear = caState.dialog.type === 'addYear';
    subHost.innerHTML = `
      <div class="mv-anim-in bg-[#1b2128] border border-white/10 rounded-2xl max-w-sm w-full p-5 space-y-4 shadow-2xl">
        <h3 class="text-base font-extrabold text-white">${isYear ? 'Añadir Año de Consumo' : 'Nueva Subcategoría en Mi Año'}</h3>
        <input id="mv-ca-dialog-inp" type="${isYear ? 'number' : 'text'}"
               value="${isYear ? esc(caState.year) : ''}"
               placeholder="${isYear ? 'Ej: 2025' : 'Ej: Mejor Sorpresa, Mejor Clásico, Mejor Historia...'}"
               onkeydown="if(event.key==='Enter') ConsumedAwards.submitDialog()"
               class="w-full px-3.5 py-2.5 rounded-xl bg-[#14181c] border border-white/10 text-white text-sm font-semibold focus:outline-none focus:border-[#40bcf4]" />
        <div class="flex justify-end gap-2 pt-2 border-t border-white/[0.07]">
          <button type="button" onclick="ConsumedAwards.closeModals()" class="px-3.5 py-2 rounded-xl bg-white/[0.05] text-white text-xs font-semibold">Cancelar</button>
          <button type="button" onclick="ConsumedAwards.submitDialog()" class="px-4 py-2 rounded-xl bg-[#40bcf4] text-black font-extrabold text-xs">Guardar</button>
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

  setYear(y) { caState.year = y; renderConsumedView(); },
  setSubView(v) { caState.subView = v; renderConsumedView(); },
  setFormat(f) { caState.format = f; caState.subId = '__best__'; renderConsumedView(); },
  setSub(s) { caState.subId = s; renderConsumedView(); },

  setSearch(val) {
    caState.searchCand = val || '';
    const pos = document.getElementById('mv-ca-cand-search')?.selectionStart || caState.searchCand.length;
    renderConsumedView();
    const inp = document.getElementById('mv-ca-cand-search');
    if (inp) { inp.focus(); inp.setSelectionRange(pos, pos); }
  },

  openDialog(type) {
    closeConsumedModals();
    caState.dialog = { type };
    renderConsumedView();
  },
  async submitDialog() {
    const d = caState.dialog;
    const raw = (document.getElementById('mv-ca-dialog-inp')?.value || '').trim();
    if (!d || !raw) return;
    const store = ensureConsumedStore();

    if (d.type === 'addYear') {
      const valid = cleanYear(raw);
      if (!valid) { showToast('Escribe un año válido de 4 dígitos.', 'info'); return; }
      if (!store.customYears.includes(valid)) store.customYears.push(valid);
      caState.year = valid;
    } else if (d.type === 'addSub') {
      if (!Array.isArray(store.subcategories[caState.format])) store.subcategories[caState.format] = [];
      const newSub = { id: uid('csub'), name: raw };
      store.subcategories[caState.format].push(newSub);
      caState.subId = newSub.id;
    }

    closeConsumedModals();
    await saveStateToDB();
    renderConsumedView();
  },
  async deleteSub(subId) {
    const store = ensureConsumedStore();
    if (!Array.isArray(store.subcategories[caState.format])) return;
    store.subcategories[caState.format] = store.subcategories[caState.format].filter((s) => s.id !== subId);
    delete store.rankings[getRankingKey(caState.year, caState.format, subId)];
    if (caState.subId === subId) caState.subId = '__best__';
    await saveStateToDB();
    renderConsumedView();
  },

  // Ranking Anual
  async addToRanking(itemId) {
    const arr = getRankingArray(caState.year, caState.format, caState.subId);
    if (!arr.includes(itemId)) {
      arr.push(itemId);
      await saveStateToDB();
      renderConsumedView();
    }
  },
  async removeFromRanking(itemId) {
    const store = ensureConsumedStore();
    const key = getRankingKey(caState.year, caState.format, caState.subId);
    store.rankings[key] = getRankingArray(caState.year, caState.format, caState.subId).filter((id) => id !== itemId);
    await saveStateToDB();
    renderConsumedView();
  },
  async shiftItem(itemId, delta) {
    const arr = getRankingArray(caState.year, caState.format, caState.subId);
    const idx = arr.indexOf(itemId);
    const to = idx + delta;
    if (idx < 0 || to < 0 || to >= arr.length) return;
    const [moved] = arr.splice(idx, 1);
    arr.splice(to, 0, moved);
    await saveStateToDB();
    renderConsumedView();
  },
  onDragStart(e, itemId) {
    caState.dragItemId = itemId;
  },
  async onDrop(e, targetId) {
    e.preventDefault();
    const fromId = caState.dragItemId;
    caState.dragItemId = null;
    if (!fromId || fromId === targetId) return;
    const arr = getRankingArray(caState.year, caState.format, caState.subId);
    const fromIdx = arr.indexOf(fromId);
    const toIdx = arr.indexOf(targetId);
    if (fromIdx > -1 && toIdx > -1) {
      const [moved] = arr.splice(fromIdx, 1);
      arr.splice(toIdx, 0, moved);
      await saveStateToDB();
      renderConsumedView();
    }
  },
  async autoFillByRating() {
    const store = ensureConsumedStore();
    const items = (appState.items || [])
      .filter((it) => getItemConsumptionYear(it) === caState.year)
      .filter((it) => caState.format === 'all' || it.format === caState.format)
      .sort((a, b) => Number(b.rating || 0) - Number(a.rating || 0));

    if (!items.length) {
      showToast(`No hay obras consumidas en ${caState.year} para este filtro`, 'info');
      return;
    }
    store.rankings[getRankingKey(caState.year, caState.format, caState.subId)] = items.slice(0, 15).map((i) => i.id);
    await saveStateToDB();
    renderConsumedView();
    showToast('Ranking anual ordenado por nota');
  },
  async clearRanking() {
    const store = ensureConsumedStore();
    store.rankings[getRankingKey(caState.year, caState.format, caState.subId)] = [];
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

    if (!getItemConsumptionYear(item)) item.consumptionYear = caState.year;
    if (!getItemConsumptionMonth(item, caState.year)) item.consumptionMonth = mp.monthId;

    const rec = getMonthRecord(caState.year, mp.monthId, caState.format);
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
    const rec = getMonthRecord(caState.year, monthId, caState.format);
    rec[slot] = '';
    await saveStateToDB();
    renderConsumedView();
  },
  async autoCrownMonths() {
    const scopeItems = (appState.items || [])
      .filter((it) => getItemConsumptionYear(it) === caState.year)
      .filter((it) => caState.format === 'all' || it.format === caState.format);

    let crowned = 0;
    MONTHS_ES.forEach((m) => {
      const pool = scopeItems
        .filter((it) => getItemConsumptionMonth(it, caState.year) === m.id)
        .sort((a, b) => Number(b.rating || 0) - Number(a.rating || 0));
      if (pool.length > 0) {
        const rec = getMonthRecord(caState.year, m.id, caState.format);
        rec.first = pool[0].id;
        rec.second = pool[1] ? pool[1].id : '';
        crowned++;
      }
    });

    if (!crowned) {
      showToast('Asigna primero el mes de consumo a tus obras en "Asignar año / mes".', 'info');
      return;
    }
    await saveStateToDB();
    renderConsumedView();
    showToast(`${crowned} mes(es) coronados automáticamente`);
  },
  async sendMonthlyWinnersToAnnual() {
    const winners = [];
    MONTHS_ES.forEach((m) => {
      const rec = getMonthRecord(caState.year, m.id, caState.format);
      const w = rec.first ? getWorkById(rec.first) : null;
      if (w && !winners.some((x) => x.id === w.id)) winners.push(w);
    });

    if (!winners.length) {
      showToast('Aún no has coronado ningún ganador mensual en este año.', 'info');
      return;
    }

    winners.sort((a, b) => Number(b.rating || 0) - Number(a.rating || 0));
    const store = ensureConsumedStore();
    store.rankings[getRankingKey(caState.year, caState.format, '__best__')] = winners.map((w) => w.id);
    caState.subId = '__best__';
    caState.subView = 'annual';

    await saveStateToDB();
    renderConsumedView();
    showToast(`${winners.length} campeones mensuales enviados al Podio Anual`);
  },

  // Modal de asignación en lote
  openAssignModal() {
    closeConsumedModals();
    caState.assignOpen = true;
    caState.assignQuery = '';
    renderConsumedView();
  },
  setAssignSearch(val) {
    caState.assignQuery = val || '';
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
      if (!getItemConsumptionYear(it)) it.consumptionYear = caState.year;
    }
    await saveStateToDB();
    renderConsumedView();
  }
};

window.ConsumedAwards = ConsumedAwards;
