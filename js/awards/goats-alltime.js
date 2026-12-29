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
  showToast,
  openConfirmModal
} from '../core/utils.js';

const BEST_SUB_ID = '__best__';

const DECADE_FILTERS = [
  { id: 'all',   label: 'Todas las épocas' },
  { id: '2020s', label: '2020s (2020–2029)', min: 2020, max: 2029 },
  { id: '2010s', label: '2010s (2010–2019)', min: 2010, max: 2019 },
  { id: '2000s', label: '2000s (2000–2009)', min: 2000, max: 2009 },
  { id: '1990s', label: '90s (1990–1999)',   min: 1990, max: 1999 },
  { id: '1980s', label: '80s o antes (≤1989)', min: 1900, max: 1989 }
];

const goatsUI = {
  category: 'videojuegos', // Cada una de las 6 categorías tiene su lista (+ 'all')
  subId: BEST_SUB_ID,
  onlyFilled: false,
  pickerSlotIndex: null,
  pickerQuery: '',
  pickerStatus: 'all',     // 'all' | 'completed' | 'rated'
  pickerDecade: 'all',
  pickerLimit: 48,
  draggedSlotIndex: null,
  openSubMenu: false,
  dialog: null             // { type: 'createSub' | 'renameSub' | 'deleteSub' | 'clearBoard' }
};

function ensureGoatsStore() {
  if (!appState.settings.goats || typeof appState.settings.goats !== 'object') {
    appState.settings.goats = {
      subcategories: {},
      rankings: {},
      limits: {}
    };
  }
  const g = appState.settings.goats;
  if (!g.subcategories || typeof g.subcategories !== 'object') g.subcategories = {};
  if (!g.rankings || typeof g.rankings !== 'object') g.rankings = {};
  if (!g.limits || typeof g.limits !== 'object') g.limits = {};

  FORMATS.forEach((f) => {
    if (!Array.isArray(g.subcategories[f.id])) g.subcategories[f.id] = [];
  });
  if (!Array.isArray(g.subcategories.all)) g.subcategories.all = [];
  return g;
}

function getCategorySubs(categoryId) {
  const g = ensureGoatsStore();
  return [
    { id: BEST_SUB_ID, name: 'Panteón Principal', fixed: true },
    ...(g.subcategories[categoryId] || [])
  ];
}

function getRankKey(categoryId, subId) {
  return `${categoryId}::${subId || BEST_SUB_ID}`;
}

function getActiveLimit(categoryId, subId) {
  const g = ensureGoatsStore();
  const key = getRankKey(categoryId, subId);
  const saved = g.limits[key];
  if (saved === 10 || saved === 50 || saved === 100) return saved;
  const raw = g.rankings[key];
  if (Array.isArray(raw)) {
    if (raw.length > 50) return 100;
    if (raw.length > 10) return 50;
  }
  return 10;
}

function getEligibleItems(categoryId) {
  const all = appState.items || [];
  if (categoryId === 'all') return all;
  return all.filter((it) => it.format === categoryId);
}

function getRankingSlots(categoryId, subId, eligibleItems) {
  const g = ensureGoatsStore();
  const limit = getActiveLimit(categoryId, subId);
  const key = getRankKey(categoryId, subId);
  const raw = Array.isArray(g.rankings[key]) ? g.rankings[key] : [];
  const eligibleIds = new Set(eligibleItems.map((i) => i.id));

  const slots = new Array(limit).fill(null);
  for (let i = 0; i < Math.min(raw.length, limit); i++) {
    if (raw[i] && eligibleIds.has(raw[i])) {
      slots[i] = raw[i];
    }
  }
  return slots;
}

function saveRankingSlots(categoryId, subId, slots) {
  const g = ensureGoatsStore();
  g.rankings[getRankKey(categoryId, subId)] = slots.slice();
}

export function closeGoatsModals() {
  goatsUI.pickerSlotIndex = null;
  goatsUI.dialog = null;
  goatsUI.openSubMenu = false;

  const pHost = document.getElementById('modal-picker');
  if (pHost) { pHost.classList.add('hidden'); pHost.innerHTML = ''; }
  const sHost = document.getElementById('modal-sub');
  if (sHost) { sHost.classList.add('hidden'); sHost.innerHTML = ''; }
}

export function renderGoatsView() {
  ensureGoatsStore();
  const host = document.getElementById('view-goats');
  if (!host) return;

  const validCats = [...FORMATS.map((f) => f.id), 'all'];
  if (!validCats.includes(goatsUI.category)) {
    goatsUI.category = 'videojuegos';
  }

  const subs = getCategorySubs(goatsUI.category);
  if (!subs.some((s) => s.id === goatsUI.subId)) {
    goatsUI.subId = BEST_SUB_ID;
  }

  const allItems = appState.items || [];
  const formatCounts = {};
  FORMATS.forEach((f) => { formatCounts[f.id] = 0; });
  allItems.forEach((it) => {
    if (formatCounts[it.format] !== undefined) formatCounts[it.format]++;
  });

  const activeFmt = goatsUI.category === 'all'
    ? { id: 'all', name: 'Global Mixto', icon: 'fa-globe', accent: '#c084fc' }
    : (FORMATS.find((f) => f.id === goatsUI.category) || FORMATS[0]);
  const activeSub = subs.find((s) => s.id === goatsUI.subId) || subs[0];
  const isBestSub = activeSub.id === BEST_SUB_ID;

  const eligible = getEligibleItems(activeFmt.id);
  const limit = getActiveLimit(activeFmt.id, activeSub.id);
  const slots = getRankingSlots(activeFmt.id, activeSub.id, eligible);
  const filledCount = slots.filter(Boolean).length;
  const byId = new Map(eligible.map((i) => [i.id, i]));

  const ratedCount = eligible.filter((i) => Number(i.rating || 0) > 0).length;
  const masterpiecesCount = eligible.filter((i) => Number(i.rating || 0) >= 9.0).length;

  const listIndices = [];
  for (let i = 3; i < limit; i++) {
    if (limit > 10 && goatsUI.onlyFilled && !slots[i]) continue;
    listIndices.push(i);
  }

  host.innerHTML = `
    <div class="space-y-4 w-full">
      <!-- Conmutador de los 3 Módulos de Premios + Botón Global -->
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="inline-flex bg-[#14181c] p-1 rounded-xl border border-white/[0.09] overflow-x-auto mv-no-scrollbar max-w-full">
          <button type="button" onclick="App.switchTab('goty', false)"
                  class="px-3 py-1.5 rounded-lg text-xs font-bold text-[#9ab] hover:text-white flex items-center gap-1.5 transition-colors whitespace-nowrap">
            <i class="fa-solid fa-trophy text-[#feca57]"></i><span>El GOTY (Estreno)</span>
          </button>
          <button type="button" onclick="App.switchTab('consumed', false)"
                  class="px-3 py-1.5 rounded-lg text-xs font-bold text-[#9ab] hover:text-white flex items-center gap-1.5 transition-colors whitespace-nowrap">
            <i class="fa-solid fa-calendar-check text-[#40bcf4]"></i><span>Mi Año (Consumo)</span>
          </button>
          <button type="button"
                  class="px-3 py-1.5 rounded-lg text-xs font-extrabold bg-[#262f3a] text-[#e9d5ff] flex items-center gap-1.5 shadow-sm whitespace-nowrap">
            <i class="fa-solid fa-crown text-[#c084fc]"></i><span>Los GOATs (Histórico)</span>
          </button>
        </div>

        <button type="button" onclick="GoatsAllTime.setCategory('all')"
                class="px-3 py-2 rounded-xl text-xs font-extrabold border transition-all flex items-center gap-1.5 ${
                  goatsUI.category === 'all'
                    ? 'bg-[#232b35] text-white border-[#c084fc]/60 shadow'
                    : 'bg-[#181e25] text-[#8c9baa] hover:text-white border-white/[0.06]'
                }">
          <i class="fa-solid fa-globe text-[#c084fc] text-[11px]"></i>
          <span>Global (${allItems.length})</span>
        </button>
      </div>

      <!-- Las 6 Categorías Independientes -->
      <div class="grid grid-cols-3 sm:grid-cols-6 gap-2">
        ${FORMATS.map((fmt) => {
          const isAct = fmt.id === goatsUI.category;
          const cnt = formatCounts[fmt.id] || 0;
          return `
            <button type="button" onclick="GoatsAllTime.setCategory('${fmt.id}')"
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

      <!-- Tarjeta de Control del Panteón Histórico -->
      <div class="bg-[#1b2128] rounded-2xl border border-white/[0.08] shadow-lg overflow-visible">
        <div class="px-4 sm:px-5 pt-4 pb-3 flex flex-wrap items-center justify-between gap-3">
          <div class="min-w-0">
            <div class="flex flex-wrap items-center gap-2 text-[10px] font-bold uppercase tracking-widest text-[#c084fc]">
              <span>Panteón Histórico (Sin límite de año)</span>
              <span class="text-white/20">•</span>
              <span class="text-[#9ab] mv-tabular">${eligible.length} en catálogo · ${ratedCount} calificadas · ${masterpiecesCount} con ★9+</span>
            </div>
            <div class="flex items-center gap-2 mt-0.5">
              <h1 class="text-lg sm:text-xl font-extrabold text-white tracking-tight truncate">
                ${esc(activeFmt.name)} — ${esc(activeSub.name)}
              </h1>
              ${!isBestSub ? `
                <div class="relative mv-goats-menu-wrap">
                  <button type="button" onclick="GoatsAllTime.toggleSubMenu(event)"
                          class="w-7 h-7 rounded-lg text-[#7c8a99] hover:text-white hover:bg-white/[0.07] flex items-center justify-center">
                    <i class="fa-solid fa-ellipsis text-xs"></i>
                  </button>
                  ${goatsUI.openSubMenu ? `
                    <div class="mv-anim-in absolute left-0 mt-1.5 w-44 rounded-xl bg-[#222a33] border border-white/10 shadow-2xl py-1.5 z-40 text-xs">
                      <button type="button" onclick="GoatsAllTime.openDialog('renameSub')" class="w-full px-3.5 py-2 text-left text-white hover:bg-white/[0.07] flex items-center gap-2">
                        <i class="fa-solid fa-pen text-[#9ab] w-3.5"></i><span>Renombrar</span>
                      </button>
                      <div class="my-1 border-t border-white/[0.07]"></div>
                      <button type="button" onclick="GoatsAllTime.openDialog('deleteSub')" class="w-full px-3.5 py-2 text-left text-red-300 hover:bg-red-500/15 flex items-center gap-2">
                        <i class="fa-solid fa-trash-can w-3.5"></i><span>Eliminar</span>
                      </button>
                    </div>
                  ` : ''}
                </div>
              ` : ''}
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-1.5">
            <button type="button" onclick="GoatsAllTime.requestAutoFill()" ${eligible.length === 0 ? 'disabled' : ''}
                    class="h-8 px-2.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] disabled:opacity-35 text-[#dce4ec] text-xs font-semibold border border-white/[0.08] flex items-center gap-1.5">
              <i class="fa-solid fa-wand-magic-sparkles text-[#c084fc] text-[11px]"></i>
              <span class="hidden sm:inline">Auto-llenar</span>
            </button>
            <button type="button" onclick="GoatsAllTime.openDialog('clearBoard')" ${filledCount === 0 ? 'disabled' : ''}
                    class="h-8 px-2.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] disabled:opacity-35 text-[#9ab] hover:text-white text-xs font-semibold border border-white/[0.08]">
              Vaciar
            </button>
            <button type="button" onclick="GoatsAllTime.exportPNG()" ${filledCount === 0 ? 'disabled' : ''}
                    class="h-8 px-3 rounded-lg bg-[#00e054] hover:bg-[#00c84b] disabled:opacity-35 text-black text-xs font-bold flex items-center gap-1.5 shadow-sm">
              <i class="fa-solid fa-download text-[11px]"></i><span>PNG</span>
            </button>
          </div>
        </div>

        <!-- Subcategorías + Selector Top 10 / Top 50 / Top 100 -->
        <div class="px-4 sm:px-5 border-t border-white/[0.06] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div class="flex items-center gap-1 overflow-x-auto mv-no-scrollbar -mb-px pt-1">
            ${subs.map((sub) => {
              const isAct = sub.id === activeSub.id;
              const cnt = getRankingSlots(activeFmt.id, sub.id, eligible).filter(Boolean).length;
              return `
                <button type="button" onclick="GoatsAllTime.setSub('${sub.id}')"
                        class="flex-shrink-0 px-3 py-2.5 text-xs font-semibold transition-colors flex items-center gap-1.5 border-b-2 ${
                          isAct ? 'text-white border-[#c084fc]' : 'text-[#8c9baa] hover:text-white border-transparent'
                        }">
                  ${sub.fixed ? `<i class="fa-solid fa-crown text-[10px] ${isAct ? 'text-[#c084fc]' : 'text-[#6e7d8c]'}"></i>` : ''}
                  <span>${esc(sub.name)}</span>
                  ${cnt > 0 ? `<span class="text-[10px] mv-tabular ${isAct ? 'text-[#e9d5ff]' : 'text-[#637180]'}">${cnt}</span>` : ''}
                </button>
              `;
            }).join('')}

            <button type="button" onclick="GoatsAllTime.openDialog('createSub')"
                    class="flex-shrink-0 ml-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-[#7c8a99] hover:text-white hover:bg-white/[0.05] flex items-center gap-1">
              <i class="fa-solid fa-plus text-[10px]"></i><span>Subcategoría</span>
            </button>
          </div>

          <div class="flex items-center justify-between sm:justify-end gap-2 py-2 sm:py-1.5 border-t sm:border-t-0 border-white/[0.05]">
            <div class="inline-flex bg-[#14181c] p-0.5 rounded-lg border border-white/[0.07] text-[11px]">
              ${[10, 50, 100].map((limVal) => `
                <button type="button" onclick="GoatsAllTime.setLimit(${limVal})"
                        class="px-2.5 py-1 rounded-md font-bold transition-colors ${
                          limit === limVal ? 'bg-[#c084fc] text-black' : 'text-[#8c9baa] hover:text-white'
                        }">Top ${limVal}</button>
              `).join('')}
            </div>
            <span class="text-[11px] font-semibold text-[#8c9baa] mv-tabular">${filledCount}/${limit}</span>
          </div>
        </div>
      </div>

      ${eligible.length === 0 ? `
        <div class="bg-[#1b2128]/70 border border-dashed border-white/15 rounded-2xl p-8 text-center space-y-3">
          <p class="text-sm font-bold text-white">Todavía no tienes obras guardadas en ${esc(activeFmt.name)}</p>
          <p class="text-xs text-[#9ab]">Agrega obras a tu Estantería para empezar a coronar tus GOATs históricos en esta categoría.</p>
          <button type="button" onclick="App.switchTab('catalog', false)"
                  class="px-4 py-2 rounded-xl bg-[#00e054] text-black text-xs font-extrabold">
            Ir a Estantería
          </button>
        </div>
      ` : `
        <!-- Podio Histórico Top 3 -->
        <div class="space-y-2.5">
          <div class="flex items-center justify-between px-1">
            <h3 class="text-xs font-extrabold uppercase tracking-wider text-[#e9d5ff] flex items-center gap-1.5">
              <i class="fa-solid fa-crown text-amber-400"></i><span> Olimpo / Top 3 Histórico</span>
            </h3>
            <span class="text-[11px] text-[#7c8a99]">Arrastra entre puestos para intercambiar</span>
          </div>

          <div class="grid grid-cols-2 md:grid-cols-3 gap-2.5 sm:gap-3.5 items-end">
            ${renderGoatPodiumCard(0, slots[0] ? byId.get(slots[0]) : null)}
            ${renderGoatPodiumCard(1, slots[1] ? byId.get(slots[1]) : null)}
            ${renderGoatPodiumCard(2, slots[2] ? byId.get(slots[2]) : null)}
          </div>
        </div>

        <!-- Lista Uniforme #04 — #10 / #50 / #100 -->
        <div class="space-y-2.5 pt-2">
          <div class="flex flex-wrap items-center justify-between gap-2 px-1">
            <h3 class="text-xs font-extrabold uppercase tracking-wider text-[#9ab] flex items-center gap-1.5">
              <i class="fa-solid fa-list-ol text-[#c084fc]"></i><span>Panteón #4 — #${limit}</span>
            </h3>

            ${limit > 10 ? `
              <div class="inline-flex bg-[#1b2128] p-0.5 rounded-lg border border-white/[0.08] text-[11px]">
                <button type="button" onclick="GoatsAllTime.setOnlyFilled(false)"
                        class="px-2.5 py-1 rounded-md font-semibold ${!goatsUI.onlyFilled ? 'bg-[#2a333e] text-white' : 'text-[#8c9baa] hover:text-white'}">
                  Todos (4–${limit})
                </button>
                <button type="button" onclick="GoatsAllTime.setOnlyFilled(true)"
                        class="px-2.5 py-1 rounded-md font-semibold ${goatsUI.onlyFilled ? 'bg-[#2a333e] text-white' : 'text-[#8c9baa] hover:text-white'}">
                  Solo ocupados
                </button>
              </div>
            ` : ''}
          </div>

          <div class="space-y-2">
            ${listIndices.length === 0
              ? `<div class="bg-[#1b2128]/50 border border-dashed border-white/10 rounded-xl p-5 text-center text-xs text-[#8c9baa]">
                   No hay puestos ocupados a partir del #4 aún. Cambia a "Todos (4–${limit})" para elegir obras.
                 </div>`
              : listIndices.map((slotIdx) => renderGoatUniformRow(slotIdx, slots[slotIdx] ? byId.get(slots[slotIdx]) : null, limit)).join('')
            }
          </div>
        </div>
      `}
    </div>
  `;

  renderGoatsModalsIfOpen(activeFmt, activeSub, eligible, slots);
}

function renderGoatPodiumCard(slotIdx, item) {
  const rank = slotIdx + 1;
  const isFirst = rank === 1;
  const isSecond = rank === 2;

  const layoutCls = isFirst
    ? 'col-span-2 md:col-span-1 order-1 md:order-2 mv-goty-podium-1'
    : isSecond
      ? 'col-span-1 order-2 md:order-1 mv-goty-podium-2'
      : 'col-span-1 order-3 md:order-3 mv-goty-podium-3';

  const badgeBg = isFirst ? 'bg-amber-400 text-black' : isSecond ? 'bg-slate-300 text-black' : 'bg-amber-700 text-white';
  const labelText = isFirst ? 'GOAT #1' : `GOAT #${rank}`;
  const posterSizeCls = isFirst ? 'w-32 sm:w-36 md:w-40' : 'w-24 sm:w-28 md:w-32';

  return `
    <div data-goat-slot="${slotIdx}"
         ${item ? 'draggable="true"' : ''}
         ondragstart="GoatsAllTime.onDragStart(event, ${slotIdx})"
         ondragend="GoatsAllTime.onDragEnd()"
         ondragover="GoatsAllTime.onDragOver(event)"
         ondragleave="GoatsAllTime.onDragLeave(event)"
         ondrop="GoatsAllTime.onDrop(event, ${slotIdx})"
         class="rounded-2xl border p-3 sm:p-4 flex flex-col items-center text-center gap-2.5 transition-all relative ${layoutCls}">
      <div class="w-full flex items-center justify-between gap-1">
        <span class="px-2 py-0.5 rounded-lg text-[10px] font-black uppercase tracking-wider ${badgeBg} mv-tabular">
          ${isFirst ? '<i class="fa-solid fa-crown mr-1"></i>' : ''}${labelText}
        </span>
        ${item ? `
          <div class="flex items-center gap-1">
            <button type="button" onclick="GoatsAllTime.openPicker(${slotIdx})" title="Cambiar obra"
                    class="w-6 h-6 rounded-md bg-black/35 hover:bg-black/60 text-white/80 hover:text-white text-[10px] flex items-center justify-center">
              <i class="fa-solid fa-arrows-rotate"></i>
            </button>
            <button type="button" onclick="GoatsAllTime.removeSlot(${slotIdx})" title="Quitar del puesto"
                    class="w-6 h-6 rounded-md bg-black/35 hover:bg-red-500/40 text-white/80 hover:text-red-200 text-[10px] flex items-center justify-center">
              <i class="fa-solid fa-xmark"></i>
            </button>
          </div>
        ` : ''}
      </div>

      ${item ? `
        <div onclick="GoatsAllTime.openPicker(${slotIdx})"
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
            ${item.gotyYear ? `<span class="text-[10px] px-1.5 py-0.5 rounded bg-black/35 text-[#cbd5e1] mv-tabular">${esc(item.gotyYear)}</span>` : ''}
          </div>
        </div>
      ` : `
        <button type="button" onclick="GoatsAllTime.openPicker(${slotIdx})"
                class="${posterSizeCls} aspect-[2/3] rounded-xl border-2 border-dashed border-white/15 hover:border-[#c084fc]/70 bg-black/25 hover:bg-black/40 flex flex-col items-center justify-center gap-2 text-[#8c9baa] hover:text-white transition-all">
          <i class="fa-solid fa-plus text-base"></i>
          <span class="text-[11px] font-bold px-2">Elegir #${rank}</span>
        </button>
        <span class="text-[11px] text-[#7c8a99]">Puesto vacío</span>
      `}
    </div>
  `;
}

function renderGoatUniformRow(slotIdx, item, limit) {
  const rank = slotIdx + 1;
  const rankLabel = rank < 10 ? `#0${rank}` : `#${rank}`;

  return `
    <div data-goat-slot="${slotIdx}"
         ${item ? 'draggable="true"' : ''}
         ondragstart="GoatsAllTime.onDragStart(event, ${slotIdx})"
         ondragend="GoatsAllTime.onDragEnd()"
         ondragover="GoatsAllTime.onDragOver(event)"
         ondragleave="GoatsAllTime.onDragLeave(event)"
         ondrop="GoatsAllTime.onDrop(event, ${slotIdx})"
         class="bg-[#1b2128] hover:bg-[#202730] border border-white/[0.07] rounded-xl px-2.5 sm:px-3.5 py-2 flex items-center gap-3 transition-colors">
      <div class="w-10 sm:w-11 flex-shrink-0 text-center">
        <span class="text-xs sm:text-sm font-black mv-tabular ${item ? 'text-white' : 'text-[#5b6877]'}">${rankLabel}</span>
      </div>

      ${item ? `
        <div onclick="GoatsAllTime.openPicker(${slotIdx})"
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
            ${item.gotyYear ? `<span class="text-[10px] px-1.5 py-0.5 rounded bg-white/[0.06] text-[#cbd5e1] mv-tabular">${esc(item.gotyYear)}</span>` : ''}
            ${item.platform ? `<span class="text-[10px] px-1.5 py-0.5 rounded bg-white/[0.06] text-[#9ab]">${esc(item.platform)}</span>` : ''}
            ${item.version ? `<span class="text-[10px] px-1.5 py-0.5 rounded bg-white/[0.06] text-[#9ab]">${esc(item.version)}</span>` : ''}
          </div>
        </div>
        <div class="flex items-center gap-1 flex-shrink-0">
          <button type="button" onclick="GoatsAllTime.shiftSlot(${slotIdx}, -1)" title="Subir puesto"
                  class="w-7 h-7 rounded-lg bg-white/[0.04] hover:bg-white/[0.1] text-[#9ab] hover:text-white text-[10px] flex items-center justify-center">
            <i class="fa-solid fa-chevron-up"></i>
          </button>
          <button type="button" onclick="GoatsAllTime.shiftSlot(${slotIdx}, 1)" ${slotIdx >= limit - 1 ? 'disabled' : ''} title="Bajar puesto"
                  class="w-7 h-7 rounded-lg bg-white/[0.04] hover:bg-white/[0.1] disabled:opacity-30 text-[#9ab] hover:text-white text-[10px] flex items-center justify-center">
            <i class="fa-solid fa-chevron-down"></i>
          </button>
          <button type="button" onclick="GoatsAllTime.openPicker(${slotIdx})" title="Cambiar obra"
                  class="w-7 h-7 rounded-lg bg-white/[0.04] hover:bg-white/[0.1] text-[#9ab] hover:text-white text-[10px] flex items-center justify-center">
            <i class="fa-solid fa-arrows-rotate"></i>
          </button>
          <button type="button" onclick="GoatsAllTime.removeSlot(${slotIdx})" title="Quitar"
                  class="w-7 h-7 rounded-lg bg-red-500/10 hover:bg-red-500/25 text-red-300 text-[10px] flex items-center justify-center">
            <i class="fa-solid fa-xmark"></i>
          </button>
        </div>
      ` : `
        <button type="button" onclick="GoatsAllTime.openPicker(${slotIdx})"
                class="w-11 h-[66px] flex-shrink-0 rounded-md border border-dashed border-white/15 hover:border-[#c084fc] bg-[#14181c] text-[#6e7d8c] hover:text-[#c084fc] flex items-center justify-center">
          <i class="fa-solid fa-plus text-xs"></i>
        </button>
        <div onclick="GoatsAllTime.openPicker(${slotIdx})" class="flex-1 min-w-0 cursor-pointer py-2">
          <span class="text-xs text-[#6e7d8c] hover:text-[#9ab]">Puesto #${rank} disponible — Toca para elegir</span>
        </div>
        <button type="button" onclick="GoatsAllTime.openPicker(${slotIdx})"
                class="px-2.5 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-[#dce4ec] text-[11px] font-semibold flex-shrink-0">
          Elegir
        </button>
      `}
    </div>
  `;
}

/* --------------------------------------------------------------------------
 * SELECTOR PAGINADO PARA 800+ OBRAS (CON FILTRO DE ESTADO Y DÉCADA)
 * -------------------------------------------------------------------------- */
function filterPickerCandidates(eligible) {
  const q = goatsUI.pickerQuery.trim().toLowerCase();
  const dec = DECADE_FILTERS.find((d) => d.id === goatsUI.pickerDecade);

  return eligible
    .filter((it) => {
      if (goatsUI.pickerStatus === 'completed' && it.status !== 'completed') return false;
      if (goatsUI.pickerStatus === 'rated' && !(Number(it.rating || 0) > 0)) return false;

      if (dec && dec.min !== undefined) {
        const y = parseInt(cleanYear(it.gotyYear), 10);
        if (!y || y < dec.min || y > dec.max) return false;
      }

      if (q) {
        const hay = `${it.title || ''} ${it.platform || ''} ${it.version || ''} ${it.gotyYear || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort((a, b) => Number(b.rating || 0) - Number(a.rating || 0) || (a.title || '').localeCompare(b.title || ''));
}

function renderPickerCardsHTML(filtered, slots, targetSlotIdx, maxShow) {
  if (!filtered.length) {
    return `<div class="col-span-full py-8 text-center text-xs text-[#8c9baa]">No hay obras que coincidan con esos filtros.</div>`;
  }
  const visible = filtered.slice(0, maxShow);
  let html = visible.map((item) => {
    const currentPos = slots.indexOf(item.id);
    const isHere = currentPos === targetSlotIdx;
    return `
      <button type="button" onclick="GoatsAllTime.assignItem(${targetSlotIdx}, '${item.id}')"
              class="text-left bg-[#14181c] hover:bg-[#232b35] border ${isHere ? 'border-[#c084fc]' : 'border-white/[0.07]'} rounded-xl p-2 flex flex-col gap-1.5 transition-colors relative">
        ${currentPos > -1 ? `
          <span class="absolute top-2.5 right-2.5 z-10 px-1.5 py-0.5 rounded bg-[#c084fc] text-black text-[10px] font-black mv-tabular shadow">
            #${currentPos + 1}
          </span>
        ` : ''}
        <div class="w-full aspect-[2/3] rounded-lg overflow-hidden bg-[#1f252c]">
          <img src="${item.coverData || ''}" alt="${esc(item.title)}" loading="lazy" decoding="async" class="w-full h-full object-cover" />
        </div>
        <span class="text-[11px] font-bold text-white line-clamp-2 leading-tight">${esc(item.title)}</span>
        <div class="flex items-center justify-between gap-1 text-[10px]">
          ${Number(item.rating || 0) > 0
            ? `<span class="font-extrabold mv-tabular" style="color:${getTrafficColor(item.rating)}">★ ${Number(item.rating).toFixed(1)}</span>`
            : `<span class="text-[#6e7d8c]">Sin nota</span>`}
          ${item.gotyYear ? `<span class="text-[#8c9baa] mv-tabular">${esc(item.gotyYear)}</span>` : ''}
        </div>
      </button>
    `;
  }).join('');

  if (filtered.length > maxShow) {
    html += `
      <div class="col-span-full pt-2 text-center">
        <button type="button" onclick="GoatsAllTime.showMorePicker()"
                class="px-4 py-2 rounded-xl bg-white/[0.07] hover:bg-white/[0.14] text-white text-xs font-bold mv-tabular">
          Mostrar más (${filtered.length - maxShow} restantes)
        </button>
      </div>
    `;
  }
  return html;
}

function renderGoatsModalsIfOpen(activeFmt, activeSub, eligible, slots) {
  const pickerHost = document.getElementById('modal-picker');
  const subHost = document.getElementById('modal-sub');

  if (goatsUI.pickerSlotIndex !== null && pickerHost) {
    const slotIdx = goatsUI.pickerSlotIndex;
    const filtered = filterPickerCandidates(eligible);

    pickerHost.innerHTML = `
      <div class="mv-anim-in bg-[#1b2128] border border-white/10 rounded-t-2xl sm:rounded-2xl max-w-xl w-full max-h-[88vh] flex flex-col shadow-2xl overflow-hidden">
        <div class="px-4 py-3.5 border-b border-white/[0.07] flex items-center justify-between gap-2">
          <div>
            <h3 class="text-sm font-extrabold text-white">Elegir GOAT para el puesto #${slotIdx + 1}</h3>
            <p class="text-[11px] text-[#9ab]">${esc(activeFmt.name)} — Catálogo histórico (${eligible.length} obras)</p>
          </div>
          <button type="button" onclick="GoatsAllTime.closeModals()" class="w-7 h-7 rounded-lg text-[#9ab] hover:text-white hover:bg-white/[0.06] flex items-center justify-center">
            <i class="fa-solid fa-xmark"></i>
          </button>
        </div>

        <div class="p-3 border-b border-white/[0.06] space-y-2 bg-[#161b22]">
          <input id="mv-goats-picker-search" type="text" value="${esc(goatsUI.pickerQuery)}"
                 oninput="GoatsAllTime.setPickerQuery(this.value)"
                 placeholder="Buscar por título, plataforma, edición o año..."
                 class="w-full h-9 px-3 rounded-xl bg-[#101419] border border-white/10 text-white text-xs focus:outline-none focus:border-[#c084fc]" />

          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="inline-flex bg-[#101419] p-0.5 rounded-lg border border-white/[0.08] text-[10.5px]">
              ${[
                { id: 'all',       label: 'Todas' },
                { id: 'completed', label: 'Completadas' },
                { id: 'rated',     label: 'Con nota' }
              ].map((st) => `
                <button type="button" onclick="GoatsAllTime.setPickerStatus('${st.id}')"
                        class="px-2.5 py-1 rounded-md font-bold ${goatsUI.pickerStatus === st.id ? 'bg-[#2a3441] text-white' : 'text-[#8c9baa] hover:text-white'}">
                  ${st.label}
                </button>
              `).join('')}
            </div>

            <select onchange="GoatsAllTime.setPickerDecade(this.value)"
                    class="h-7 px-2.5 rounded-lg bg-[#101419] border border-white/10 text-white text-[11px] font-semibold focus:outline-none">
              ${DECADE_FILTERS.map((d) => `<option value="${d.id}" ${goatsUI.pickerDecade === d.id ? 'selected' : ''}>${esc(d.label)}</option>`).join('')}
            </select>
          </div>
        </div>

        <div id="mv-goats-picker-list" class="p-3 overflow-y-auto flex-1 grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          ${renderPickerCardsHTML(filtered, slots, slotIdx, goatsUI.pickerLimit)}
        </div>
      </div>
    `;
    pickerHost.classList.remove('hidden');
    pickerHost.onclick = (e) => { if (e.target === pickerHost) GoatsAllTime.closeModals(); };
    setTimeout(() => document.getElementById('mv-goats-picker-search')?.focus(), 25);
    return;
  }

  if (goatsUI.dialog && subHost) {
    const d = goatsUI.dialog;
    let title = '';
    let subtitle = '';
    let body = '';
    let btnText = 'Guardar';
    let danger = false;

    if (d.type === 'createSub') {
      title = `Nueva subcategoría histórica en ${activeFmt.name}`;
      subtitle = 'Ejemplos: Mejores JRPGs, Mejores Historias, Mejores Jefes, Mejores Bandas Sonoras.';
      btnText = 'Crear';
      body = `<input id="mv-goats-dialog-inp" type="text" placeholder="Nombre de la subcategoría..."
                     onkeydown="if(event.key==='Enter') GoatsAllTime.submitDialog()"
                     class="w-full px-3.5 py-2.5 rounded-xl bg-[#14181c] border border-white/10 text-white text-sm font-semibold focus:outline-none focus:border-[#c084fc]" />`;
    } else if (d.type === 'renameSub') {
      title = 'Renombrar subcategoría';
      body = `<input id="mv-goats-dialog-inp" type="text" value="${esc(activeSub.name)}"
                     onkeydown="if(event.key==='Enter') GoatsAllTime.submitDialog()"
                     class="w-full px-3.5 py-2.5 rounded-xl bg-[#14181c] border border-white/10 text-white text-sm font-semibold focus:outline-none focus:border-[#c084fc]" />`;
    } else if (d.type === 'deleteSub') {
      title = `¿Eliminar "${activeSub.name}"?`;
      subtitle = 'Se borrará este ranking secundario. Tus obras en Estantería permanecen intactas.';
      btnText = 'Eliminar';
      danger = true;
    } else if (d.type === 'clearBoard') {
      title = '¿Vaciar este Panteón GOAT?';
      subtitle = 'Todos los puestos de esta categoría/subcategoría quedarán vacíos.';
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
          <button type="button" onclick="GoatsAllTime.closeModals()" class="px-3.5 py-2 rounded-xl bg-white/[0.05] text-white text-xs font-semibold">Cancelar</button>
          <button type="button" onclick="GoatsAllTime.submitDialog()"
                  class="px-4 py-2 rounded-xl text-xs font-bold ${danger ? 'bg-red-500 hover:bg-red-600 text-white' : 'bg-[#c084fc] text-black'}">
            ${esc(btnText)}
          </button>
        </div>
      </div>
    `;
    subHost.classList.remove('hidden');
    subHost.onclick = (e) => { if (e.target === subHost) GoatsAllTime.closeModals(); };
    setTimeout(() => {
      const inp = document.getElementById('mv-goats-dialog-inp');
      if (inp) { inp.focus(); inp.select(); }
    }, 25);
  }
}

async function runAutoFillNow() {
  const eligible = getEligibleItems(goatsUI.category);
  if (!eligible.length) return;
  const limit = getActiveLimit(goatsUI.category, goatsUI.subId);

  // Priorizar obras calificadas de mayor a menor nota
  const sorted = eligible
    .filter((i) => Number(i.rating || 0) > 0 || i.status === 'completed')
    .sort((a, b) => Number(b.rating || 0) - Number(a.rating || 0));

  const pool = sorted.length ? sorted : eligible;
  const slots = new Array(limit).fill(null);
  for (let i = 0; i < Math.min(limit, pool.length); i++) {
    slots[i] = pool[i].id;
  }

  saveRankingSlots(goatsUI.category, goatsUI.subId, slots);
  await saveStateToDB();
  renderGoatsView();
  showToast('Panteón GOAT llenado automáticamente por nota');
}

export const GoatsAllTime = {
  closeModals() {
    closeGoatsModals();
    renderGoatsView();
  },

  setCategory(cat) {
    goatsUI.category = cat;
    goatsUI.subId = BEST_SUB_ID;
    goatsUI.openSubMenu = false;
    renderGoatsView();
  },
  setSub(subId) {
    goatsUI.subId = subId;
    goatsUI.openSubMenu = false;
    renderGoatsView();
  },
  setOnlyFilled(val) {
    goatsUI.onlyFilled = !!val;
    renderGoatsView();
  },
  toggleSubMenu(e) {
    e.stopPropagation();
    goatsUI.openSubMenu = !goatsUI.openSubMenu;
    renderGoatsView();
  },

  async setLimit(lim) {
    const validLim = lim === 100 ? 100 : lim === 50 ? 50 : 10;
    const g = ensureGoatsStore();
    g.limits[getRankKey(goatsUI.category, goatsUI.subId)] = validLim;
    await saveStateToDB();
    renderGoatsView();
  },

  // Picker
  openPicker(slotIdx) {
    closeGoatsModals();
    goatsUI.pickerSlotIndex = slotIdx;
    goatsUI.pickerQuery = '';
    goatsUI.pickerLimit = 48;
    renderGoatsView();
  },
  refreshPickerGridOnly() {
    const container = document.getElementById('mv-goats-picker-list');
    if (!container) return;
    const eligible = getEligibleItems(goatsUI.category);
    const slots = getRankingSlots(goatsUI.category, goatsUI.subId, eligible);
    const filtered = filterPickerCandidates(eligible);
    container.innerHTML = renderPickerCardsHTML(filtered, slots, goatsUI.pickerSlotIndex, goatsUI.pickerLimit);
  },
  setPickerQuery(q) {
    goatsUI.pickerQuery = q || '';
    goatsUI.pickerLimit = 48;
    this.refreshPickerGridOnly();
  },
  setPickerStatus(st) {
    goatsUI.pickerStatus = st;
    goatsUI.pickerLimit = 48;
    renderGoatsView();
  },
  setPickerDecade(decId) {
    goatsUI.pickerDecade = decId;
    goatsUI.pickerLimit = 48;
    this.refreshPickerGridOnly();
  },
  showMorePicker() {
    goatsUI.pickerLimit += 48;
    this.refreshPickerGridOnly();
  },

  // Gestión de Puestos
  async assignItem(slotIdx, itemId) {
    const eligible = getEligibleItems(goatsUI.category);
    const slots = getRankingSlots(goatsUI.category, goatsUI.subId, eligible);
    const prevIdx = slots.indexOf(itemId);
    if (prevIdx > -1) slots[prevIdx] = null;
    slots[slotIdx] = itemId;
    saveRankingSlots(goatsUI.category, goatsUI.subId, slots);
    closeGoatsModals();
    await saveStateToDB();
    renderGoatsView();
  },
  async removeSlot(slotIdx) {
    const eligible = getEligibleItems(goatsUI.category);
    const slots = getRankingSlots(goatsUI.category, goatsUI.subId, eligible);
    slots[slotIdx] = null;
    saveRankingSlots(goatsUI.category, goatsUI.subId, slots);
    await saveStateToDB();
    renderGoatsView();
  },
  async shiftSlot(slotIdx, delta) {
    const eligible = getEligibleItems(goatsUI.category);
    const slots = getRankingSlots(goatsUI.category, goatsUI.subId, eligible);
    const target = slotIdx + delta;
    if (target < 0 || target >= slots.length) return;
    const tmp = slots[target];
    slots[target] = slots[slotIdx];
    slots[slotIdx] = tmp;
    saveRankingSlots(goatsUI.category, goatsUI.subId, slots);
    await saveStateToDB();
    renderGoatsView();
  },

  requestAutoFill() {
    const eligible = getEligibleItems(goatsUI.category);
    const slots = getRankingSlots(goatsUI.category, goatsUI.subId, eligible);
    const filled = slots.filter(Boolean).length;

    if (filled > 0) {
      openConfirmModal({
        title: '¿Reemplazar orden actual?',
        message: 'Ya tienes obras colocadas en este Panteón GOAT. Auto-llenar reordenará los puestos de mayor a menor calificación.',
        confirmLabel: 'Sí, auto-llenar',
        danger: false,
        onConfirm: runAutoFillNow
      });
    } else {
      runAutoFillNow();
    }
  },

  // Drag & Drop
  onDragStart(e, slotIdx) {
    goatsUI.draggedSlotIndex = slotIdx;
    e.dataTransfer.setData('text/plain', String(slotIdx));
    e.currentTarget.classList.add('mv-goty-dragging');
  },
  onDragEnd() {
    goatsUI.draggedSlotIndex = null;
    document.querySelectorAll('.mv-goty-dragging, .mv-goty-drag-over').forEach((el) => {
      el.classList.remove('mv-goty-dragging', 'mv-goty-drag-over');
    });
  },
  onDragOver(e) {
    if (goatsUI.draggedSlotIndex === null) return;
    e.preventDefault();
    e.currentTarget.classList.add('mv-goty-drag-over');
  },
  onDragLeave(e) {
    e.currentTarget.classList.remove('mv-goty-drag-over');
  },
  async onDrop(e, targetIdx) {
    e.preventDefault();
    e.currentTarget.classList.remove('mv-goty-drag-over');
    const fromIdx = goatsUI.draggedSlotIndex;
    goatsUI.draggedSlotIndex = null;
    if (fromIdx === null || fromIdx === targetIdx) return;

    const eligible = getEligibleItems(goatsUI.category);
    const slots = getRankingSlots(goatsUI.category, goatsUI.subId, eligible);
    const tmp = slots[targetIdx];
    slots[targetIdx] = slots[fromIdx];
    slots[fromIdx] = tmp;
    saveRankingSlots(goatsUI.category, goatsUI.subId, slots);
    await saveStateToDB();
    renderGoatsView();
  },

  // Diálogos
  openDialog(type) {
    closeGoatsModals();
    goatsUI.dialog = { type };
    renderGoatsView();
  },
  async submitDialog() {
    const d = goatsUI.dialog;
    if (!d) return;
    const g = ensureGoatsStore();
    const subs = g.subcategories[goatsUI.category];
    const name = (document.getElementById('mv-goats-dialog-inp')?.value || '').trim();

    if (d.type === 'createSub') {
      if (!name) return;
      const newSub = { id: uid('hsub'), name };
      subs.push(newSub);
      goatsUI.subId = newSub.id;
      showToast(`Subcategoría "${name}" creada`);
    } else if (d.type === 'renameSub') {
      const target = subs.find((s) => s.id === goatsUI.subId);
      if (target && name) {
        target.name = name;
        showToast(`Renombrada a "${name}"`);
      }
    } else if (d.type === 'deleteSub') {
      const subId = goatsUI.subId;
      g.subcategories[goatsUI.category] = subs.filter((s) => s.id !== subId);
      delete g.rankings[getRankKey(goatsUI.category, subId)];
      delete g.limits[getRankKey(goatsUI.category, subId)];
      goatsUI.subId = BEST_SUB_ID;
      showToast('Subcategoría eliminada', 'info');
    } else if (d.type === 'clearBoard') {
      const limit = getActiveLimit(goatsUI.category, goatsUI.subId);
      saveRankingSlots(goatsUI.category, goatsUI.subId, new Array(limit).fill(null));
      showToast('Panteón vaciado', 'info');
    }

    closeGoatsModals();
    await saveStateToDB();
    renderGoatsView();
  },

  // Exportar Póster PNG Histórico
  async exportPNG() {
    const activeFmt = goatsUI.category === 'all'
      ? { id: 'all', name: 'Global Mixto' }
      : (FORMATS.find((f) => f.id === goatsUI.category) || FORMATS[0]);
    const subs = getCategorySubs(activeFmt.id);
    const sub = subs.find((s) => s.id === goatsUI.subId) || subs[0];
    const eligible = getEligibleItems(activeFmt.id);
    const slots = getRankingSlots(activeFmt.id, sub.id, eligible);

    const restFilled = [];
    for (let i = 3; i < slots.length; i++) {
      const w = slots[i] ? getWorkById(slots[i]) : null;
      if (w) restFilled.push({ rank: i + 1, item: w });
    }

    showToast('Generando póster PNG de Los GOATs...', 'info');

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

    ctx.fillStyle = '#c084fc';
    ctx.font = '800 18px Inter, sans-serif';
    ctx.fillText('LOS GOATS · PANTEÓN HISTÓRICO', 40, 42);
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 34px Inter, sans-serif';
    ctx.fillText(`${activeFmt.name} — ${sub.name}`, 40, 82);

    const podiumSpec = [
      { idx: 1, x: 40, y: headerH + 40, w: 300, h: 350, pw: 144, ph: 216, accent: '#cbd5e1', tag: 'GOAT #2' },
      { idx: 0, x: 370, y: headerH + 8, w: 340, h: 382, pw: 172, ph: 258, accent: '#feca57', tag: 'GOAT #1' },
      { idx: 2, x: 740, y: headerH + 40, w: 300, h: 350, pw: 144, ph: 216, accent: '#d97706', tag: 'GOAT #3' }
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

        const metaParts = [];
        if (Number(item.rating || 0) > 0) metaParts.push(`★ ${Number(item.rating).toFixed(1)} / 10`);
        if (item.gotyYear) metaParts.push(`(${item.gotyYear})`);
        if (metaParts.length) {
          ctx.fillStyle = Number(item.rating || 0) > 0 ? getTrafficColor(item.rating) : '#9ab';
          ctx.font = '800 14px Inter, sans-serif';
          ctx.fillText(metaParts.join(' · '), p.x + p.w / 2, py + p.ph + 48);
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

      ctx.fillStyle = '#c084fc';
      ctx.font = '900 17px Inter, sans-serif';
      ctx.fillText(entry.rank < 10 ? `#0${entry.rank}` : `#${entry.rank}`, x + 14, y + 50);

      const img = await loadCanvasImage(entry.item.coverData);
      drawCoverFit(ctx, img, x + 72, y + 8, 48, 72);

      ctx.fillStyle = '#ffffff';
      ctx.font = '700 16px Inter, sans-serif';
      const maxChars = twoCols ? 28 : 65;
      const t = entry.item.title.length > maxChars ? entry.item.title.slice(0, maxChars - 1) + '…' : entry.item.title;
      ctx.fillText(t, x + 136, y + 38);

      const subLine = [];
      if (Number(entry.item.rating || 0) > 0) subLine.push(`★ ${Number(entry.item.rating).toFixed(1)} / 10`);
      if (entry.item.gotyYear) subLine.push(entry.item.gotyYear);
      if (subLine.length) {
        ctx.fillStyle = Number(entry.item.rating || 0) > 0 ? getTrafficColor(entry.item.rating) : '#9ab';
        ctx.font = '800 13.5px Inter, sans-serif';
        ctx.fillText(subLine.join('  ·  '), x + 136, y + 63);
      }
    }

    const link = document.createElement('a');
    link.download = `goats_${activeFmt.id}_${sub.name}`.toLowerCase().replace(/[^a-z0-9]+/g, '_') + '.png';
    link.href = canvas.toDataURL('image/png');
    link.click();
    showToast('Póster PNG de Los GOATs descargado');
  }
};

document.addEventListener('click', (e) => {
  if (goatsUI.openSubMenu && !e.target.closest('.mv-goats-menu-wrap')) {
    goatsUI.openSubMenu = false;
    const host = document.getElementById('view-goats');
    if (host && !host.classList.contains('hidden')) renderGoatsView();
  }
});

window.GoatsAllTime = GoatsAllTime;
