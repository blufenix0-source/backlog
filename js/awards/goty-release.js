import { FORMATS } from '../core/config.js';
import { appState, getWorkById } from '../core/state.js';
import { saveStateToDB } from '../core/db.js';
import {
  esc,
  uid,
  cleanYear,
  getTrafficColor,
  loadCanvasImage,
  drawCoverFit,
  showToast
} from '../core/utils.js';

const BEST_SUB_ID = '__best__';

const gotyUI = {
  activeYear: null,
  activeCategory: 'videojuegos',
  activeSubId: BEST_SUB_ID,
  onlyFilled50: false,
  pickerSlotIndex: null,
  pickerQuery: '',
  draggedSlotIndex: null,
  openSubMenu: false,
  dialog: null // { type: 'createSub' | 'renameSub' | 'deleteSub' | 'clearBoard' }
};

function ensureGotyStore() {
  if (!appState.settings.goty || typeof appState.settings.goty !== 'object') {
    appState.settings.goty = { subcategories: {}, rankings: {}, bestLimit: {} };
  }
  const g = appState.settings.goty;
  if (!g.subcategories) g.subcategories = {};
  if (!g.rankings) g.rankings = {};
  if (!g.bestLimit) g.bestLimit = {};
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
  return Array.from(set).sort((a, b) => Number(b) - Number(a));
}

function getEligibleItems(year, categoryId) {
  if (!year) return [];
  return (appState.items || []).filter(
    (it) => it.format === categoryId && cleanYear(it.gotyYear) === String(year)
  );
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

export function closeGotyModals() {
  gotyUI.pickerSlotIndex = null;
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
  const isBestSub = activeSub.id === BEST_SUB_ID;

  const modeSwitcherHTML = `
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div class="inline-flex bg-[#14181c] p-1 rounded-xl border border-white/[0.09]">
        <button type="button" class="px-3 py-1.5 rounded-lg text-xs font-extrabold bg-[#262f3a] text-[#feca57] flex items-center gap-1.5 shadow-sm">
          <i class="fa-solid fa-trophy"></i><span>Por Año de Lanzamiento (GOTY)</span>
        </button>
        <button type="button" onclick="App.switchTab('consumed', false)"
                class="px-3 py-1.5 rounded-lg text-xs font-bold text-[#9ab] hover:text-white flex items-center gap-1.5 transition-colors">
          <i class="fa-solid fa-calendar-check text-[#40bcf4]"></i><span>Por Año de Consumo (Mi Año)</span>
        </button>
      </div>
      <span class="text-[11px] text-[#7c8a99] hidden sm:inline">Asigna años con el botón "+ Año" en tu Estantería</span>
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
          <h1 class="text-xl font-extrabold text-white tracking-tight">El GOTY — Tus Premios por Año de Estreno</h1>
          <p class="text-xs sm:text-sm text-[#9ab] leading-relaxed">
            Aún no has asignado un año de lanzamiento a ninguna obra. Entra a tu <strong class="text-white">Estantería</strong> y toca <span class="px-1.5 py-0.5 rounded bg-white/10 text-amber-400 font-bold text-[11px]">+ Año</span> debajo de cualquier portada o dentro de su ficha.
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

  host.innerHTML = `
    <div class="space-y-4 w-full">
      ${modeSwitcherHTML}

      <!-- Barra de Años Detectados -->
      <div class="flex items-center gap-2 overflow-x-auto mv-no-scrollbar pb-0.5">
        ${years.map((y) => {
          const isAct = y === year;
          const yTotal = (appState.items || []).filter((i) => cleanYear(i.gotyYear) === y).length;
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

      <!-- Cabecera del Ranking + Subcategorías -->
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
        <!-- Podio Top 3 -->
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

        <!-- Lista Uniforme #4+ -->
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
    </div>
  `;

  renderGotyModalsIfOpen(year, activeFmt, activeSub, eligible, slots);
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
          <img src="${item.coverData || ''}" alt="${esc(item.title)}" class="w-full h-full object-cover pointer-events-none" />
        </div>
        <div class="w-full space-y-1 min-w-0">
          <h4 class="text-xs sm:text-sm font-extrabold text-white line-clamp-2 leading-snug" title="${esc(item.title)}">${esc(item.title)}</h4>
          ${Number(item.rating || 0) > 0 ? `
            <span class="inline-flex items-center gap-1 text-[11px] font-extrabold px-2 py-0.5 rounded-md bg-black/35 mv-tabular"
                  style="color:${getTrafficColor(item.rating)}">
              ★ ${Number(item.rating).toFixed(1)}<span class="opacity-55 font-semibold">/10</span>
            </span>
          ` : `<span class="text-[10px] text-[#7c8a99]">Sin nota</span>`}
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
          <img src="${item.coverData || ''}" alt="${esc(item.title)}" class="w-full h-full object-cover pointer-events-none" />
        </div>
        <div class="flex-1 min-w-0">
          <h4 class="text-xs sm:text-sm font-bold text-white truncate">${esc(item.title)}</h4>
          <div class="flex flex-wrap items-center gap-2 mt-1">
            ${Number(item.rating || 0) > 0 ? `
              <span class="text-[11px] font-extrabold mv-tabular" style="color:${getTrafficColor(item.rating)}">
                ★ ${Number(item.rating).toFixed(1)}<span class="opacity-55 font-semibold">/10</span>
              </span>
            ` : `<span class="text-[11px] text-[#6e7d8c]">Sin nota</span>`}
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
          <img src="${item.coverData || ''}" alt="${esc(item.title)}" class="w-full h-full object-cover" />
        </div>
        <span class="text-[11px] font-bold text-white line-clamp-2 leading-tight">${esc(item.title)}</span>
        ${Number(item.rating || 0) > 0 ? `
          <span class="text-[10px] font-extrabold mv-tabular" style="color:${getTrafficColor(item.rating)}">★ ${Number(item.rating).toFixed(1)}/10</span>
        ` : ''}
      </button>
    `;
  }).join('');
}

function renderGotyModalsIfOpen(year, fmt, activeSub, eligible, slots) {
  const pickerHost = document.getElementById('modal-picker');
  const subHost = document.getElementById('modal-sub');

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
  }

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
