import { FORMATS, PRESET_COLORS } from '../core/config.js';
import { appState, makeDefaultTierRows, getWorkById } from '../core/state.js';
import { saveStateToDB } from '../core/db.js';
import {
  esc,
  uid,
  compressImageFile,
  loadCanvasImage,
  drawCoverFit,
  showToast
} from '../core/utils.js';

const tlState = {
  activeGroup: 'General',
  currentTierListId: null,
  trayTab: 'catalog',     // 'catalog' | 'custom'
  customScope: 'sublist', // 'sublist' | 'group'
  thumbSize: 'md',        // 'sm' | 'md' | 'lg'
  thumbRatio: 'poster',   // 'poster' | 'square'
  trayFormat: 'all',
  trayFranchise: 'all',
  trayQuery: '',
  selectedCoverId: null,
  draggedCoverId: null,
  draggedRowId: null,
  editingRowId: null,
  openMenu: null,         // 'group' | 'sublist' | null
  dialog: null            // { type, payload }
};

function ensureTierData() {
  if (!Array.isArray(appState.settings.tierGroups) || !appState.settings.tierGroups.length) {
    appState.settings.tierGroups = ['General'];
  }
  if (!Array.isArray(appState.settings.tierCustomImages)) {
    appState.settings.tierCustomImages = [];
  }
  if (!Array.isArray(appState.tierLists) || !appState.tierLists.length) {
    appState.tierLists = [{
      id: uid('tier'),
      name: 'Principal',
      group: 'General',
      rows: makeDefaultTierRows()
    }];
  }
  appState.tierLists.forEach((t) => {
    if (!t.group || !String(t.group).trim()) t.group = 'General';
    if (!appState.settings.tierGroups.includes(t.group)) {
      appState.settings.tierGroups.push(t.group);
    }
  });
  if (!appState.settings.tierGroups.includes(tlState.activeGroup)) {
    tlState.activeGroup = appState.settings.tierGroups[0];
  }
}

function getListsInGroup(groupName) {
  ensureTierData();
  return appState.tierLists.filter((t) => (t.group || 'General') === groupName);
}

function getActiveSubList() {
  ensureTierData();
  let groupLists = getListsInGroup(tlState.activeGroup);
  if (!groupLists.length) {
    const created = {
      id: uid('tier'),
      name: 'Principal',
      group: tlState.activeGroup,
      rows: makeDefaultTierRows()
    };
    appState.tierLists.push(created);
    groupLists = [created];
  }
  let found = groupLists.find((t) => t.id === tlState.currentTierListId);
  if (!found) {
    found = groupLists[0];
    tlState.currentTierListId = found.id;
  }
  return found;
}

function getAnyTierItem(id) {
  const fromCatalog = getWorkById(id);
  if (fromCatalog) return { ...fromCatalog, isCustom: false };
  const fromCustom = (appState.settings.tierCustomImages || []).find((c) => c.id === id);
  if (fromCustom) return { ...fromCustom, isCustom: true };
  return null;
}

function getFilteredTrayItems(tier, placedIds) {
  let trayItems = [];
  if (tlState.trayTab === 'custom') {
    trayItems = (appState.settings.tierCustomImages || []).filter((img) => {
      if (placedIds.has(img.id)) return false;
      return tlState.customScope === 'sublist'
        ? img.tierListId === tier.id
        : img.group === tlState.activeGroup;
    });
  } else {
    trayItems = (appState.items || []).filter((i) => !placedIds.has(i.id));
    if (tlState.trayFormat !== 'all') {
      trayItems = trayItems.filter((i) => i.format === tlState.trayFormat);
    }
    if (tlState.trayFranchise !== 'all') {
      const fr = (appState.settings?.franchiseHubV3?.list || []).find((f) => f.id === tlState.trayFranchise);
      if (fr) {
        const allowed = new Set((fr.entries || []).map((e) => e.itemId));
        trayItems = trayItems.filter((i) => allowed.has(i.id));
      }
    }
  }
  if (tlState.trayQuery.trim()) {
    const q = tlState.trayQuery.trim().toLowerCase();
    trayItems = trayItems.filter((i) => (i.title || '').toLowerCase().includes(q));
  }
  return trayItems;
}

function renderThumbHTML(item, rowId = null) {
  const sizeClass = tlState.thumbSize === 'sm' ? 'mv-thumb-sm' : tlState.thumbSize === 'lg' ? 'mv-thumb-lg' : 'mv-thumb-md';
  const ratioClass = tlState.thumbRatio === 'square' ? 'mv-ratio-square' : 'mv-ratio-poster';
  const isSel = tlState.selectedCoverId === item.id;
  const dropOnPoster = rowId
    ? `ondragover="event.preventDefault(); event.stopPropagation();" ondrop="TierListsModule.onDropOnPoster(event, '${rowId}', '${item.id}')"`
    : '';

  return `
    <div draggable="true"
         ondragstart="TierListsModule.onCoverDragStart(event, '${item.id}')"
         ${dropOnPoster}
         onclick="TierListsModule.onTapCover(event, '${item.id}')"
         title="${esc(item.title || '')}"
         class="${sizeClass} ${ratioClass} rounded-md overflow-hidden border border-white/15 shadow cursor-pointer flex-shrink-0 transition-transform bg-[#1f252c] ${
           isSel ? 'tier-selected-cover' : 'hover:scale-105'
         }">
      <img src="${item.coverData || ''}" alt="${esc(item.title || '')}" loading="lazy" class="w-full h-full object-cover pointer-events-none" />
    </div>
  `;
}

function renderTrayGridOnly() {
  const trayEl = document.getElementById('tier-unranked-tray');
  if (!trayEl) return;
  const tier = getActiveSubList();
  const placedIds = new Set();
  (tier.rows || []).forEach((r) => (r.itemIds || []).forEach((id) => placedIds.add(id)));

  const trayItems = getFilteredTrayItems(tier, placedIds);
  if (!trayItems.length) {
    trayEl.innerHTML = `
      <div class="w-full py-7 px-4 text-center">
        <p class="text-xs font-medium text-[#9ab]">
          ${tlState.trayQuery.trim()
            ? `No hay coincidencias para "${esc(tlState.trayQuery)}".`
            : tlState.trayTab === 'custom'
              ? 'Esta bandeja está vacía. Pulsa "Subir imágenes" para clasificar retratos, jefes o portadas sueltas.'
              : 'No hay más obras de tu catálogo sin clasificar con este filtro.'}
        </p>
      </div>
    `;
  } else {
    trayEl.innerHTML = trayItems.map((item) => renderThumbHTML(item, null)).join('');
  }
}

export function renderTierListsView() {
  ensureTierData();
  const host = document.getElementById('view-tierlists');
  if (!host) return;

  const groups = appState.settings.tierGroups;
  const activeGroup = tlState.activeGroup;
  const subLists = getListsInGroup(activeGroup);
  const tier = getActiveSubList();

  const customCountHere = (appState.settings.tierCustomImages || []).filter((img) =>
    tlState.customScope === 'sublist' ? img.tierListId === tier.id : img.group === activeGroup
  ).length;

  const selectedItemObj = tlState.selectedCoverId ? getAnyTierItem(tlState.selectedCoverId) : null;
  const selectedInRow = selectedItemObj
    ? (tier.rows || []).find((r) => (r.itemIds || []).includes(selectedItemObj.id)) || null
    : null;
  const franchises = appState.settings?.franchiseHubV3?.list || [];

  host.innerHTML = `
    <div class="space-y-4 w-full">
      <!-- NIVEL 1: CATEGORÍAS -->
      <div class="flex items-center gap-2 overflow-x-auto mv-no-scrollbar pb-0.5">
        ${groups.map((g, idx) => {
          const isAct = g === activeGroup;
          const count = getListsInGroup(g).length;
          return `
            <button type="button" onclick="TierListsModule.selectGroupByIdx(${idx})"
                    class="flex-shrink-0 px-3.5 py-2 rounded-xl text-xs font-semibold transition-all flex items-center gap-2 border ${
                      isAct
                        ? 'bg-[#262f3a] text-white border-white/15 shadow-sm'
                        : 'bg-transparent text-[#9ab] hover:text-white hover:bg-white/[0.04] border-transparent'
                    }">
              <span class="w-1.5 h-1.5 rounded-full ${isAct ? 'bg-[#00e054]' : 'bg-[#45505e]'}"></span>
              <span>${esc(g)}</span>
              <span class="text-[10px] px-1.5 py-0.5 rounded-md ${isAct ? 'bg-black/30 text-white/80' : 'bg-white/[0.04] text-[#7c8a99]'}">${count}</span>
            </button>
          `;
        }).join('')}

        <button type="button" onclick="TierListsModule.openDialog('createGroup')"
                class="flex-shrink-0 px-3 py-2 rounded-xl text-xs font-semibold text-[#9ab] hover:text-white hover:bg-white/[0.05] border border-dashed border-white/15 hover:border-white/30 transition-colors flex items-center gap-1.5">
          <i class="fa-solid fa-plus text-[10px]"></i><span>Nueva categoría</span>
        </button>
      </div>

      <!-- NIVEL 2: ESPACIO DE TRABAJO + PESTAÑAS DE SUB-LISTAS -->
      <div class="bg-[#1b2128] rounded-2xl border border-white/[0.08] shadow-lg overflow-visible">
        <div class="px-4 sm:px-5 pt-4 pb-3 flex flex-wrap items-center justify-between gap-3">
          <div class="min-w-0">
            <span class="block text-[10px] font-bold uppercase tracking-widest text-[#7c8a99]">Categoría</span>
            <div class="flex items-center gap-1.5">
              <h2 class="text-lg sm:text-xl font-extrabold text-white tracking-tight truncate">${esc(activeGroup)}</h2>
              <div class="relative mv-tl-popover">
                <button type="button" onclick="TierListsModule.toggleMenu(event, 'group')" title="Opciones de categoría"
                        class="w-7 h-7 rounded-lg text-[#7c8a99] hover:text-white hover:bg-white/[0.07] flex items-center justify-center">
                  <i class="fa-solid fa-ellipsis text-xs"></i>
                </button>
                ${tlState.openMenu === 'group' ? `
                  <div class="mv-anim-in absolute left-0 mt-1.5 w-48 rounded-xl bg-[#222a33] border border-white/10 shadow-2xl py-1.5 z-40 text-xs">
                    <button type="button" onclick="TierListsModule.openDialog('renameGroup')" class="w-full px-3.5 py-2 text-left text-white hover:bg-white/[0.07] flex items-center gap-2.5">
                      <i class="fa-solid fa-pen text-[#9ab] w-3.5"></i><span>Renombrar categoría</span>
                    </button>
                    <button type="button" onclick="TierListsModule.openDialog('createSub')" class="w-full px-3.5 py-2 text-left text-white hover:bg-white/[0.07] flex items-center gap-2.5">
                      <i class="fa-solid fa-plus text-[#00e054] w-3.5"></i><span>Añadir sub-lista</span>
                    </button>
                    ${groups.length > 1 ? `
                      <div class="my-1 border-t border-white/[0.07]"></div>
                      <button type="button" onclick="TierListsModule.openDialog('deleteGroup')" class="w-full px-3.5 py-2 text-left text-red-300 hover:bg-red-500/15 flex items-center gap-2.5">
                        <i class="fa-solid fa-trash-can w-3.5"></i><span>Eliminar categoría</span>
                      </button>
                    ` : ''}
                  </div>
                ` : ''}
              </div>
            </div>
          </div>

          <div class="flex items-center gap-2">
            <button type="button" onclick="TierListsModule.addRow()"
                    class="h-8 px-3 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-[#dce4ec] text-xs font-semibold border border-white/[0.08] flex items-center gap-1.5">
              <i class="fa-solid fa-plus text-[10px] text-[#9ab]"></i><span>Fila</span>
            </button>
            <button type="button" onclick="TierListsModule.exportPNG()"
                    class="h-8 px-3.5 rounded-lg bg-[#00e054] hover:bg-[#00c84b] text-black text-xs font-bold flex items-center gap-1.5 shadow-sm">
              <i class="fa-solid fa-download text-[11px]"></i><span>Exportar PNG</span>
            </button>
          </div>
        </div>

        <div class="px-4 sm:px-5 border-t border-white/[0.06] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div class="flex items-center gap-1 overflow-x-auto mv-no-scrollbar -mb-px pt-1">
            ${subLists.map((sub) => {
              const isAct = sub.id === tier.id;
              const rankedCount = (sub.rows || []).reduce((acc, r) => acc + (r.itemIds || []).length, 0);
              return `
                <button type="button" onclick="TierListsModule.selectSubList('${sub.id}')"
                        class="flex-shrink-0 px-3 py-2.5 text-xs font-semibold transition-colors flex items-center gap-1.5 border-b-2 ${
                          isAct ? 'text-white border-[#00e054]' : 'text-[#8c9baa] hover:text-white border-transparent'
                        }">
                  <span>${esc(sub.name)}</span>
                  ${rankedCount > 0 ? `<span class="text-[10px] mv-tabular ${isAct ? 'text-[#00e054]' : 'text-[#637180]'}">${rankedCount}</span>` : ''}
                </button>
              `;
            }).join('')}

            <button type="button" onclick="TierListsModule.openDialog('createSub')"
                    class="flex-shrink-0 ml-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-[#7c8a99] hover:text-white hover:bg-white/[0.05] flex items-center gap-1">
              <i class="fa-solid fa-plus text-[10px]"></i><span class="hidden sm:inline">Sub-lista</span>
            </button>
          </div>

          <div class="flex items-center justify-between sm:justify-end gap-2 py-2 sm:py-1.5 border-t sm:border-t-0 border-white/[0.05]">
            <div class="flex items-center gap-1.5 text-[11px]">
              <div class="inline-flex bg-[#14181c] p-0.5 rounded-lg border border-white/[0.06]">
                <button type="button" onclick="TierListsModule.setRatio('poster')"
                        class="px-2 py-1 rounded-md font-semibold ${tlState.thumbRatio === 'poster' ? 'bg-[#2a333e] text-white' : 'text-[#7c8a99] hover:text-white'}">2:3</button>
                <button type="button" onclick="TierListsModule.setRatio('square')"
                        class="px-2 py-1 rounded-md font-semibold ${tlState.thumbRatio === 'square' ? 'bg-[#2a333e] text-white' : 'text-[#7c8a99] hover:text-white'}">1:1</button>
              </div>

              <div class="inline-flex bg-[#14181c] p-0.5 rounded-lg border border-white/[0.06]">
                <button type="button" onclick="TierListsModule.setSize('sm')" class="px-2 py-1 rounded-md font-semibold ${tlState.thumbSize === 'sm' ? 'bg-[#2a333e] text-white' : 'text-[#7c8a99] hover:text-white'}">S</button>
                <button type="button" onclick="TierListsModule.setSize('md')" class="px-2 py-1 rounded-md font-semibold ${tlState.thumbSize === 'md' ? 'bg-[#2a333e] text-white' : 'text-[#7c8a99] hover:text-white'}">M</button>
                <button type="button" onclick="TierListsModule.setSize('lg')" class="px-2 py-1 rounded-md font-semibold ${tlState.thumbSize === 'lg' ? 'bg-[#2a333e] text-white' : 'text-[#7c8a99] hover:text-white'}">L</button>
              </div>
            </div>

            <div class="relative mv-tl-popover">
              <button type="button" onclick="TierListsModule.toggleMenu(event, 'sublist')"
                      class="h-7 px-2 rounded-lg text-[#8c9baa] hover:text-white hover:bg-white/[0.07] flex items-center text-xs">
                <i class="fa-solid fa-ellipsis-vertical"></i>
              </button>
              ${tlState.openMenu === 'sublist' ? `
                <div class="mv-anim-in absolute right-0 mt-1.5 w-52 rounded-xl bg-[#222a33] border border-white/10 shadow-2xl py-1.5 z-40 text-xs">
                  <div class="px-3.5 py-1.5 text-[10px] font-bold uppercase tracking-wider text-[#7c8a99] truncate">
                    Sub-lista: ${esc(tier.name)}
                  </div>
                  <button type="button" onclick="TierListsModule.openDialog('renameSub')" class="w-full px-3.5 py-2 text-left text-white hover:bg-white/[0.07] flex items-center gap-2.5">
                    <i class="fa-solid fa-pen text-[#9ab] w-3.5"></i><span>Renombrar sub-lista</span>
                  </button>
                  ${groups.length > 1 ? `
                    <button type="button" onclick="TierListsModule.openDialog('moveSub')" class="w-full px-3.5 py-2 text-left text-white hover:bg-white/[0.07] flex items-center gap-2.5">
                      <i class="fa-solid fa-folder-tree text-[#40bcf4] w-3.5"></i><span>Mover a otra categoría</span>
                    </button>
                  ` : ''}
                  <button type="button" onclick="TierListsModule.openDialog('clearSub')" class="w-full px-3.5 py-2 text-left text-white hover:bg-white/[0.07] flex items-center gap-2.5">
                    <i class="fa-solid fa-rotate-left text-[#ff9f43] w-3.5"></i><span>Vaciar tablero</span>
                  </button>
                  <div class="my-1 border-t border-white/[0.07]"></div>
                  <button type="button" onclick="TierListsModule.openDialog('deleteSub')" class="w-full px-3.5 py-2 text-left text-red-300 hover:bg-red-500/15 flex items-center gap-2.5">
                    <i class="fa-solid fa-trash-can w-3.5"></i><span>Eliminar sub-lista</span>
                  </button>
                </div>
              ` : ''}
            </div>
          </div>
        </div>
      </div>

      <!-- BARRA FLOTANTE DE ASIGNACIÓN EN 1 TOQUE -->
      ${selectedItemObj ? `
        <div class="sticky top-16 z-30 bg-[#181e25]/95 backdrop-blur-md border border-[#00e054]/60 rounded-2xl px-3 py-2 flex flex-wrap items-center justify-between gap-2 shadow-2xl">
          <div class="flex items-center gap-2.5 min-w-0">
            <img src="${selectedItemObj.coverData || ''}" class="w-7 h-9 object-cover rounded border border-white/20 flex-shrink-0" />
            <span class="text-xs font-bold text-white truncate max-w-[170px]">${esc(selectedItemObj.title || 'Imagen')}</span>
          </div>
          <div class="flex flex-wrap items-center gap-1.5">
            ${selectedInRow ? `
              <button type="button" onclick="TierListsModule.moveSelectedInRow(-1)" title="Mover a la izquierda"
                      class="w-7 h-7 rounded-lg bg-white/[0.08] hover:bg-white/[0.16] text-white text-xs font-black">◀</button>
              <button type="button" onclick="TierListsModule.moveSelectedInRow(1)" title="Mover a la derecha"
                      class="w-7 h-7 rounded-lg bg-white/[0.08] hover:bg-white/[0.16] text-white text-xs font-black mr-1">▶</button>
            ` : ''}
            ${(tier.rows || []).map((r) => `
              <button type="button" onclick="TierListsModule.quickAssign('${r.id}')" style="background:${r.color}"
                      class="min-w-[28px] h-7 px-2 rounded-lg text-black font-black text-xs shadow-sm hover:opacity-90">
                ${esc(r.label)}
              </button>
            `).join('')}
            <button type="button" onclick="TierListsModule.quickUnrank()" class="h-7 px-2.5 rounded-lg bg-[#2a333e] hover:bg-[#35404d] text-white text-xs font-semibold">Bandeja</button>
            ${selectedItemObj.isCustom ? `
              <button type="button" onclick="TierListsModule.openDialog('deleteCustomImg', '${selectedItemObj.id}')" title="Eliminar imagen subida"
                      class="w-7 h-7 rounded-lg bg-red-500/15 hover:bg-red-500/30 text-red-300 text-xs flex items-center justify-center border border-red-500/30">
                <i class="fa-solid fa-trash-can"></i>
              </button>
            ` : ''}
            <button type="button" onclick="TierListsModule.clearSelection()" class="w-7 h-7 rounded-lg text-[#9ab] hover:text-white hover:bg-white/[0.06] flex items-center justify-center text-xs">✕</button>
          </div>
        </div>
      ` : ''}

      <!-- NIVEL 3: TABLERO -->
      <div id="tier-board" class="rounded-2xl overflow-hidden border border-white/[0.08] bg-[#101418] divide-y divide-white/[0.07] shadow-xl w-full">
        ${(tier.rows || []).map((row) => {
          const rowItems = (row.itemIds || []).map((id) => getAnyTierItem(id)).filter(Boolean);
          return `
            <div data-row-id="${row.id}"
                 ondragover="TierListsModule.onRowDragOver(event, '${row.id}')"
                 ondragleave="TierListsModule.onRowDragLeave(event)"
                 ondrop="TierListsModule.onRowDrop(event, '${row.id}')"
                 class="flex min-h-[78px] bg-[#161b21] transition-colors">
              <div draggable="true"
                   ondragstart="TierListsModule.onRowDragStart(event, '${row.id}')"
                   ondragend="TierListsModule.onRowDragEnd()"
                   onclick="TierListsModule.onTapRow('${row.id}')"
                   title="Arrastra para reordenar esta fila"
                   style="background-color:${row.color}"
                   class="mv-tier-handle w-16 sm:w-24 flex-shrink-0 flex items-center justify-center p-2 text-black font-black text-center text-sm sm:text-lg leading-tight break-words">
                <span>${esc(row.label)}</span>
              </div>

              <div onclick="TierListsModule.onTapRow('${row.id}')"
                   ondragover="event.preventDefault()"
                   ondrop="TierListsModule.onCoverDropToRow(event, '${row.id}')"
                   class="flex-1 p-1.5 sm:p-2 flex flex-wrap items-center gap-1.5 min-h-[78px] cursor-pointer hover:bg-white/[0.015] min-w-0">
                ${rowItems.map((item) => renderThumbHTML(item, row.id)).join('')}
              </div>

              <div class="w-9 flex-shrink-0 flex items-center justify-center border-l border-white/[0.05] bg-[#13171c]">
                <button type="button" onclick="TierListsModule.openRowConfig('${row.id}')" title="Configurar fila"
                        class="w-7 h-7 rounded-lg text-[#6e7d8c] hover:text-white hover:bg-white/[0.06] flex items-center justify-center text-xs">
                  <i class="fa-solid fa-sliders"></i>
                </button>
              </div>
            </div>
          `;
        }).join('')}
      </div>

      <!-- NIVEL 4: BANDEJA DUAL (CATÁLOGO + MIS IMÁGENES) -->
      <div class="bg-[#1b2128] rounded-2xl border border-white/[0.08] overflow-hidden w-full">
        <div class="px-4 py-3 border-b border-white/[0.06] flex flex-wrap items-center justify-between gap-2.5">
          <div class="inline-flex bg-[#14181c] p-1 rounded-xl border border-white/[0.06]">
            <button type="button" onclick="TierListsModule.setTrayTab('catalog')"
                    class="px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 ${
                      tlState.trayTab === 'catalog' ? 'bg-[#262f3a] text-white shadow-sm' : 'text-[#8c9baa] hover:text-white'
                    }">
              <i class="fa-solid fa-layer-group text-[11px]"></i><span>Mi catálogo</span>
            </button>
            <button type="button" onclick="TierListsModule.setTrayTab('custom')"
                    class="px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 ${
                      tlState.trayTab === 'custom' ? 'bg-[#262f3a] text-white shadow-sm' : 'text-[#8c9baa] hover:text-white'
                    }">
              <i class="fa-regular fa-images text-[11px]"></i>
              <span>Mis imágenes</span>
              <span class="text-[10px] opacity-70">(${customCountHere})</span>
            </button>
          </div>

          <label class="cursor-pointer h-8 px-3.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-white font-semibold text-xs border border-white/10 flex items-center gap-2 transition-colors">
            <i class="fa-solid fa-cloud-arrow-up text-[#40bcf4]"></i>
            <span>Subir imágenes</span>
            <input type="file" accept="image/*" multiple onchange="TierListsModule.handleMultiUpload(event)" class="hidden" />
          </label>
        </div>

        <div class="p-3.5 space-y-3">
          <div class="flex flex-wrap items-center gap-2">
            <div class="relative flex-1 min-w-[160px]">
              <i class="fa-solid fa-magnifying-glass absolute left-3 top-2.5 text-[#6e7d8c] text-xs pointer-events-none"></i>
              <input id="mv-tray-search-inp" type="text" value="${esc(tlState.trayQuery)}"
                     oninput="TierListsModule.setTrayQuery(this.value)"
                     placeholder="Filtrar imágenes en bandeja..."
                     class="w-full h-8 pl-8 pr-3 rounded-lg bg-[#14181c] border border-white/[0.07] text-white text-xs placeholder:text-[#6e7d8c] focus:outline-none focus:border-white/25" />
            </div>

            ${tlState.trayTab === 'custom' ? `
              <select onchange="TierListsModule.setCustomScope(this.value)"
                      class="h-8 bg-[#14181c] text-[#dce4ec] text-xs px-2.5 rounded-lg border border-white/[0.07] focus:outline-none">
                <option value="sublist" ${tlState.customScope === 'sublist' ? 'selected' : ''}>Solo de "${esc(tier.name)}"</option>
                <option value="group" ${tlState.customScope === 'group' ? 'selected' : ''}>Todas en "${esc(activeGroup)}"</option>
              </select>
            ` : `
              <select onchange="TierListsModule.setTrayFormat(this.value)"
                      class="h-8 bg-[#14181c] text-[#dce4ec] text-xs px-2.5 rounded-lg border border-white/[0.07] focus:outline-none">
                <option value="all" ${tlState.trayFormat === 'all' ? 'selected' : ''}>Todos los formatos</option>
                ${FORMATS.map((f) => `<option value="${f.id}" ${tlState.trayFormat === f.id ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}
              </select>

              <select onchange="TierListsModule.setTrayFranchise(this.value)"
                      class="h-8 bg-[#14181c] text-[#dce4ec] text-xs px-2.5 rounded-lg border border-white/[0.07] focus:outline-none max-w-[195px]">
                <option value="all" ${tlState.trayFranchise === 'all' ? 'selected' : ''}>Todas las franquicias</option>
                ${franchises.map((f) => `<option value="${f.id}" ${tlState.trayFranchise === f.id ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}
              </select>
            `}
          </div>

          <div id="tier-unranked-tray"
               ondragover="event.preventDefault()"
               ondrop="TierListsModule.onCoverDropToTray(event)"
               class="min-h-[96px] p-2.5 rounded-xl bg-[#14181c] border border-white/[0.06] flex flex-wrap gap-1.5 items-center w-full">
          </div>
        </div>
      </div>
    </div>
  `;

  renderTrayGridOnly();
  renderTierSubModalIfNeeded();
}

export function closeTierSubModals() {
  tlState.editingRowId = null;
  tlState.dialog = null;
  tlState.openMenu = null;
  const host = document.getElementById('modal-sub');
  if (host) {
    host.classList.add('hidden');
    host.innerHTML = '';
  }
}

function renderTierSubModalIfNeeded() {
  const host = document.getElementById('modal-sub');
  if (!host) return;
  const tier = getActiveSubList();

  if (tlState.editingRowId) {
    const rows = tier.rows || [];
    const idx = rows.findIndex((r) => r.id === tlState.editingRowId);
    const row = rows[idx];
    if (!row) {
      tlState.editingRowId = null;
      return;
    }

    host.innerHTML = `
      <div class="mv-anim-in bg-[#1b2128] border border-white/10 rounded-2xl max-w-sm w-full p-5 space-y-4 shadow-2xl">
        <div class="flex items-center justify-between">
          <h3 class="text-sm font-extrabold text-white">Editar fila</h3>
          <button type="button" onclick="TierListsModule.closeModal()" class="w-7 h-7 rounded-lg text-[#9ab] hover:text-white hover:bg-white/[0.06] flex items-center justify-center">
            <i class="fa-solid fa-xmark"></i>
          </button>
        </div>

        <div class="space-y-3.5">
          <div>
            <label class="block text-[11px] font-semibold text-[#9ab] mb-1.5">Nombre de la fila</label>
            <input id="mv-row-label-inp" type="text" value="${esc(row.label)}"
                   onkeydown="if(event.key==='Enter') TierListsModule.saveRowLabel('${row.id}')"
                   class="w-full px-3 py-2 rounded-xl bg-[#14181c] border border-white/10 text-white font-bold text-sm focus:outline-none focus:border-[#00e054]" />
          </div>

          <div>
            <label class="block text-[11px] font-semibold text-[#9ab] mb-2">Color</label>
            <div class="flex flex-wrap items-center gap-2">
              ${PRESET_COLORS.map((c) => `
                <button type="button" onclick="TierListsModule.setRowColor('${row.id}', '${c}')"
                        style="background:${c}"
                        class="w-6 h-6 rounded-full transition-transform ${row.color.toLowerCase() === c ? 'ring-2 ring-white ring-offset-2 ring-offset-[#1b2128] scale-105' : 'hover:scale-110'}"></button>
              `).join('')}
              <label class="w-6 h-6 rounded-full border border-white/25 flex items-center justify-center cursor-pointer overflow-hidden" title="Color personalizado">
                <input type="color" value="${row.color}" onchange="TierListsModule.setRowColor('${row.id}', this.value)" class="opacity-0 w-0 h-0" />
                <i class="fa-solid fa-eye-dropper text-[10px] text-white"></i>
              </label>
            </div>
          </div>

          <div class="grid grid-cols-2 gap-2 pt-1">
            <button type="button" onclick="TierListsModule.moveRowPos('${row.id}', -1)" ${idx === 0 ? 'disabled' : ''}
                    class="py-2 px-3 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] disabled:opacity-35 text-white text-xs font-semibold">▲ Subir fila</button>
            <button type="button" onclick="TierListsModule.moveRowPos('${row.id}', 1)" ${idx === rows.length - 1 ? 'disabled' : ''}
                    class="py-2 px-3 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] disabled:opacity-35 text-white text-xs font-semibold">▼ Bajar fila</button>
            <button type="button" onclick="TierListsModule.clearSingleRow('${row.id}')"
                    class="py-2 px-3 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] text-[#dce4ec] text-xs font-semibold">Vaciar fila</button>
            <button type="button" onclick="TierListsModule.deleteSingleRow('${row.id}')" ${rows.length <= 1 ? 'disabled' : ''}
                    class="py-2 px-3 rounded-xl bg-red-500/10 hover:bg-red-500/20 disabled:opacity-35 text-red-300 text-xs font-semibold border border-red-500/20">Eliminar fila</button>
          </div>
        </div>

        <div class="flex justify-end gap-2 pt-3 border-t border-white/[0.07]">
          <button type="button" onclick="TierListsModule.closeModal()" class="px-3.5 py-2 rounded-xl bg-white/[0.05] text-white text-xs font-semibold">Cancelar</button>
          <button type="button" onclick="TierListsModule.saveRowLabel('${row.id}')" class="px-4 py-2 rounded-xl bg-[#00e054] text-black font-bold text-xs">Guardar</button>
        </div>
      </div>
    `;
    host.classList.remove('hidden');
    host.onclick = (e) => { if (e.target === host) closeTierSubModals(); };
    return;
  }

  if (tlState.dialog) {
    const d = tlState.dialog;
    const groups = appState.settings.tierGroups;
    const activeGroup = tlState.activeGroup;
    let title = '';
    let subtitle = '';
    let bodyHtml = '';
    let confirmLabel = 'Guardar';
    let danger = false;

    if (d.type === 'createGroup') {
      title = 'Nueva categoría';
      subtitle = 'Agrupa varias Tier Lists bajo un mismo tema o franquicia.';
      confirmLabel = 'Crear categoría';
      bodyHtml = `
        <div class="space-y-3">
          <div>
            <label class="block text-[11px] font-semibold text-[#9ab] mb-1.5">Nombre de la categoría</label>
            <input id="mv-dialog-input" type="text" placeholder="Ej: Persona, Zelda, Anime..."
                   onkeydown="if(event.key==='Enter') TierListsModule.submitDialog()"
                   class="w-full px-3.5 py-2.5 rounded-xl bg-[#14181c] border border-white/10 text-white text-sm font-semibold focus:outline-none focus:border-[#00e054]" />
          </div>
          <div>
            <label class="block text-[11px] font-semibold text-[#9ab] mb-1.5">Primera sub-lista</label>
            <input id="mv-dialog-input-2" type="text" value="Juegos" placeholder="Ej: Juegos, Personajes, Jefes, OST..."
                   onkeydown="if(event.key==='Enter') TierListsModule.submitDialog()"
                   class="w-full px-3.5 py-2 rounded-xl bg-[#14181c] border border-white/10 text-white text-xs font-semibold focus:outline-none focus:border-[#00e054]" />
          </div>
        </div>
      `;
    } else if (d.type === 'renameGroup') {
      title = 'Renombrar categoría';
      bodyHtml = `<input id="mv-dialog-input" type="text" value="${esc(activeGroup)}"
                         onkeydown="if(event.key==='Enter') TierListsModule.submitDialog()"
                         class="w-full px-3.5 py-2.5 rounded-xl bg-[#14181c] border border-white/10 text-white text-sm font-semibold focus:outline-none focus:border-[#00e054]" />`;
    } else if (d.type === 'deleteGroup') {
      title = `¿Eliminar "${activeGroup}"?`;
      subtitle = 'Se eliminarán sus sub-listas e imágenes subidas exclusivas. Tu Estantería permanece intacta.';
      confirmLabel = 'Eliminar categoría';
      danger = true;
    } else if (d.type === 'createSub') {
      title = `Nueva sub-lista en ${activeGroup}`;
      subtitle = 'Crea una pestaña independiente dentro de esta misma categoría.';
      confirmLabel = 'Crear sub-lista';
      bodyHtml = `<input id="mv-dialog-input" type="text" placeholder="Ej: Personajes, Jefes, Banda sonora..."
                         onkeydown="if(event.key==='Enter') TierListsModule.submitDialog()"
                         class="w-full px-3.5 py-2.5 rounded-xl bg-[#14181c] border border-white/10 text-white text-sm font-semibold focus:outline-none focus:border-[#00e054]" />`;
    } else if (d.type === 'renameSub') {
      title = 'Renombrar sub-lista';
      bodyHtml = `<input id="mv-dialog-input" type="text" value="${esc(tier.name)}"
                         onkeydown="if(event.key==='Enter') TierListsModule.submitDialog()"
                         class="w-full px-3.5 py-2.5 rounded-xl bg-[#14181c] border border-white/10 text-white text-sm font-semibold focus:outline-none focus:border-[#00e054]" />`;
    } else if (d.type === 'moveSub') {
      title = `Mover "${tier.name}"`;
      subtitle = 'Elige a qué categoría trasladar esta sub-lista.';
      confirmLabel = 'Mover';
      const otherGroups = groups.filter((g) => g !== activeGroup);
      bodyHtml = `
        <select id="mv-dialog-select" class="w-full px-3.5 py-2.5 rounded-xl bg-[#14181c] border border-white/10 text-white text-sm font-semibold focus:outline-none">
          ${otherGroups.map((g) => `<option value="${esc(g)}">${esc(g)}</option>`).join('')}
        </select>
      `;
    } else if (d.type === 'clearSub') {
      title = '¿Vaciar el tablero?';
      subtitle = 'Todas las portadas clasificadas volverán a la bandeja inferior.';
      confirmLabel = 'Vaciar tablero';
    } else if (d.type === 'deleteSub') {
      const onlyOne = getListsInGroup(activeGroup).length <= 1;
      title = onlyOne ? '¿Vaciar la única sub-lista?' : `¿Eliminar "${tier.name}"?`;
      subtitle = onlyOne
        ? 'Como es la única sub-lista de esta categoría, se vaciarán sus filas.'
        : 'Se borrará esta sub-lista y sus imágenes subidas exclusivas.';
      confirmLabel = onlyOne ? 'Vaciar' : 'Eliminar';
      danger = !onlyOne;
    } else if (d.type === 'deleteCustomImg') {
      title = '¿Eliminar imagen subida?';
      subtitle = 'Se quitará de la bandeja y de cualquier fila donde esté colocada.';
      confirmLabel = 'Eliminar imagen';
      danger = true;
    }

    host.innerHTML = `
      <div class="mv-anim-in bg-[#1b2128] border border-white/10 rounded-2xl max-w-sm w-full p-5 space-y-4 shadow-2xl">
        <div class="space-y-1">
          <h3 class="text-base font-extrabold text-white">${esc(title)}</h3>
          ${subtitle ? `<p class="text-xs text-[#9ab] leading-relaxed">${esc(subtitle)}</p>` : ''}
        </div>
        ${bodyHtml}
        <div class="flex justify-end gap-2 pt-2 border-t border-white/[0.07]">
          <button type="button" onclick="TierListsModule.closeModal()" class="px-3.5 py-2 rounded-xl bg-white/[0.05] text-white text-xs font-semibold">Cancelar</button>
          <button type="button" onclick="TierListsModule.submitDialog()"
                  class="px-4 py-2 rounded-xl text-xs font-bold ${danger ? 'bg-red-500 hover:bg-red-600 text-white' : 'bg-[#00e054] hover:bg-[#00c84b] text-black'}">
            ${esc(confirmLabel)}
          </button>
        </div>
      </div>
    `;
    host.classList.remove('hidden');
    host.onclick = (e) => { if (e.target === host) closeTierSubModals(); };
    setTimeout(() => {
      const inp = document.getElementById('mv-dialog-input');
      if (inp) { inp.focus(); inp.select(); }
    }, 25);
  }
}

async function moveTierItem(itemId, targetRowId) {
  const tier = getActiveSubList();
  tier.rows.forEach((r) => { r.itemIds = (r.itemIds || []).filter((id) => id !== itemId); });
  if (targetRowId) {
    const target = tier.rows.find((r) => r.id === targetRowId);
    if (target) target.itemIds.push(itemId);
  }
  await saveStateToDB();
}

export async function createTierListFromFranchise(frId) {
  const fr = (appState.settings?.franchiseHubV3?.list || []).find((f) => f.id === frId);
  if (!fr) return;
  ensureTierData();

  if (!appState.settings.tierGroups.includes(fr.name)) {
    appState.settings.tierGroups.push(fr.name);
  }

  let sub = appState.tierLists.find((t) => t.group === fr.name && t.name === 'Entregas');
  if (!sub) {
    sub = {
      id: uid('tier'),
      name: 'Entregas',
      group: fr.name,
      rows: makeDefaultTierRows()
    };
    appState.tierLists.push(sub);
  }

  tlState.activeGroup = fr.name;
  tlState.currentTierListId = sub.id;
  tlState.trayTab = 'catalog';
  tlState.trayFranchise = fr.id;
  tlState.trayFormat = 'all';
  tlState.trayQuery = '';

  await saveStateToDB();
  window.App?.switchTab?.('tierlists', false);
  showToast(`Bandeja filtrada con las entregas de "${fr.name}"`);
}

export const TierListsModule = {
  createFromFranchise: createTierListFromFranchise,
  closeModal() {
    closeTierSubModals();
    renderTierListsView();
  },

  toggleMenu(e, menuName) {
    e.stopPropagation();
    tlState.openMenu = tlState.openMenu === menuName ? null : menuName;
    renderTierListsView();
  },
  openDialog(type, payload = null) {
    tlState.openMenu = null;
    tlState.editingRowId = null;
    tlState.dialog = { type, payload };
    renderTierListsView();
  },
  async submitDialog() {
    const d = tlState.dialog;
    if (!d) return;
    ensureTierData();
    const tier = getActiveSubList();
    const inp1 = document.getElementById('mv-dialog-input');
    const inp2 = document.getElementById('mv-dialog-input-2');
    const sel = document.getElementById('mv-dialog-select');

    if (d.type === 'createGroup') {
      const name = (inp1?.value || '').trim();
      if (!name) return;
      const firstSub = (inp2?.value || '').trim() || 'Principal';
      if (!appState.settings.tierGroups.includes(name)) appState.settings.tierGroups.push(name);
      const newTier = { id: uid('tier'), name: firstSub, group: name, rows: makeDefaultTierRows() };
      appState.tierLists.push(newTier);
      tlState.activeGroup = name;
      tlState.currentTierListId = newTier.id;
      showToast(`Categoría "${name}" creada`);
    } else if (d.type === 'renameGroup') {
      const next = (inp1?.value || '').trim();
      const old = tlState.activeGroup;
      if (next && next !== old) {
        appState.settings.tierGroups = [...new Set(appState.settings.tierGroups.map((g) => (g === old ? next : g)))];
        appState.tierLists.forEach((t) => { if (t.group === old) t.group = next; });
        appState.settings.tierCustomImages.forEach((img) => { if (img.group === old) img.group = next; });
        tlState.activeGroup = next;
        showToast(`Renombrada a "${next}"`);
      }
    } else if (d.type === 'deleteGroup') {
      if (appState.settings.tierGroups.length > 1) {
        const g = tlState.activeGroup;
        appState.tierLists = appState.tierLists.filter((t) => t.group !== g);
        appState.settings.tierCustomImages = appState.settings.tierCustomImages.filter((i) => i.group !== g);
        appState.settings.tierGroups = appState.settings.tierGroups.filter((x) => x !== g);
        tlState.activeGroup = appState.settings.tierGroups[0];
        tlState.currentTierListId = getListsInGroup(tlState.activeGroup)[0]?.id || null;
        showToast(`Categoría "${g}" eliminada`, 'info');
      }
    } else if (d.type === 'createSub') {
      const name = (inp1?.value || '').trim();
      if (!name) return;
      const newTier = { id: uid('tier'), name, group: tlState.activeGroup, rows: makeDefaultTierRows() };
      appState.tierLists.push(newTier);
      tlState.currentTierListId = newTier.id;
      showToast(`Sub-lista "${name}" creada`);
    } else if (d.type === 'renameSub') {
      const next = (inp1?.value || '').trim();
      if (next) {
        tier.name = next;
        showToast(`Renombrada a "${next}"`);
      }
    } else if (d.type === 'moveSub') {
      const targetGroup = sel?.value;
      if (targetGroup) {
        tier.group = targetGroup;
        appState.settings.tierCustomImages.forEach((img) => {
          if (img.tierListId === tier.id) img.group = targetGroup;
        });
        tlState.activeGroup = targetGroup;
        showToast(`Movida a "${targetGroup}"`);
      }
    } else if (d.type === 'clearSub') {
      tier.rows.forEach((r) => { r.itemIds = []; });
      tlState.selectedCoverId = null;
      showToast('Tablero vaciado', 'info');
    } else if (d.type === 'deleteSub') {
      const groupLists = getListsInGroup(tlState.activeGroup);
      if (groupLists.length <= 1) {
        tier.rows.forEach((r) => { r.itemIds = []; });
      } else {
        appState.tierLists = appState.tierLists.filter((t) => t.id !== tier.id);
        appState.settings.tierCustomImages = appState.settings.tierCustomImages.filter((i) => i.tierListId !== tier.id);
        tlState.currentTierListId = getListsInGroup(tlState.activeGroup)[0]?.id || null;
      }
      showToast('Sub-lista eliminada', 'info');
    } else if (d.type === 'deleteCustomImg' && d.payload) {
      const imgId = d.payload;
      appState.settings.tierCustomImages = appState.settings.tierCustomImages.filter((i) => i.id !== imgId);
      appState.tierLists.forEach((t) => t.rows.forEach((r) => {
        r.itemIds = (r.itemIds || []).filter((id) => id !== imgId);
      }));
      if (tlState.selectedCoverId === imgId) tlState.selectedCoverId = null;
      showToast('Imagen eliminada', 'info');
    }

    closeTierSubModals();
    await saveStateToDB();
    renderTierListsView();
  },

  selectGroupByIdx(idx) {
    ensureTierData();
    const g = appState.settings.tierGroups[idx];
    if (!g) return;
    tlState.activeGroup = g;
    tlState.selectedCoverId = null;
    tlState.openMenu = null;
    tlState.currentTierListId = getListsInGroup(g)[0]?.id || null;
    renderTierListsView();
  },
  selectSubList(id) {
    tlState.currentTierListId = id;
    tlState.selectedCoverId = null;
    tlState.openMenu = null;
    renderTierListsView();
  },

  setSize(s) { tlState.thumbSize = s; renderTierListsView(); },
  setRatio(r) { tlState.thumbRatio = r; renderTierListsView(); },
  setTrayTab(t) { tlState.trayTab = t; renderTierListsView(); },
  setCustomScope(s) { tlState.customScope = s; renderTierListsView(); },
  setTrayFormat(f) { tlState.trayFormat = f; renderTrayGridOnly(); },
  setTrayFranchise(frId) { tlState.trayFranchise = frId; renderTrayGridOnly(); },
  setTrayQuery(q) { tlState.trayQuery = q || ''; renderTrayGridOnly(); },

  async handleMultiUpload(event) {
    const files = Array.from(event.target.files || []);
    if (!files.length) return;
    ensureTierData();
    const tier = getActiveSubList();
    showToast(`Procesando ${files.length} imagen(es)...`, 'info');

    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const base64 = await compressImageFile(f, 340, 0.80);
      appState.settings.tierCustomImages.push({
        id: uid('timg'),
        title: f.name.replace(/\.[^/.]+$/, ''),
        coverData: base64,
        group: tlState.activeGroup,
        tierListId: tier.id,
        createdAt: Date.now()
      });
    }
    tlState.trayTab = 'custom';
    await saveStateToDB();
    renderTierListsView();
    showToast(`${files.length} imagen(es) guardadas offline`);
  },

  // Drag & Drop de Filas
  onRowDragStart(e, rowId) {
    tlState.draggedRowId = rowId;
    tlState.draggedCoverId = null;
    e.currentTarget.closest('[data-row-id]')?.classList.add('mv-tier-row-dragging');
  },
  onRowDragEnd() {
    tlState.draggedRowId = null;
    document.querySelectorAll('.mv-tier-row-dragging, .mv-tier-row-over').forEach((el) => {
      el.classList.remove('mv-tier-row-dragging', 'mv-tier-row-over');
    });
  },
  onRowDragOver(e, rowId) {
    if (!tlState.draggedRowId || tlState.draggedRowId === rowId) return;
    e.preventDefault();
    e.currentTarget.classList.add('mv-tier-row-over');
  },
  onRowDragLeave(e) {
    e.currentTarget.classList.remove('mv-tier-row-over');
  },
  async onRowDrop(e, targetRowId) {
    if (!tlState.draggedRowId || tlState.draggedRowId === targetRowId) return;
    e.preventDefault();
    const tier = getActiveSubList();
    const fromIdx = tier.rows.findIndex((r) => r.id === tlState.draggedRowId);
    const toIdx = tier.rows.findIndex((r) => r.id === targetRowId);
    if (fromIdx > -1 && toIdx > -1) {
      const [moved] = tier.rows.splice(fromIdx, 1);
      tier.rows.splice(toIdx, 0, moved);
      await saveStateToDB();
    }
    tlState.draggedRowId = null;
    renderTierListsView();
  },

  // Drag & Drop y Toque de Portadas
  onCoverDragStart(e, itemId) {
    e.stopPropagation();
    tlState.draggedCoverId = itemId;
    tlState.draggedRowId = null;
    e.dataTransfer.setData('text/plain', itemId);
  },
  onTapCover(e, itemId) {
    e.stopPropagation();
    tlState.selectedCoverId = tlState.selectedCoverId === itemId ? null : itemId;
    renderTierListsView();
  },
  async onTapRow(rowId) {
    if (!tlState.selectedCoverId) return;
    await moveTierItem(tlState.selectedCoverId, rowId);
    tlState.selectedCoverId = null;
    renderTierListsView();
  },
  async onCoverDropToRow(e, rowId) {
    if (tlState.draggedRowId) return;
    e.preventDefault();
    const id = tlState.draggedCoverId || e.dataTransfer.getData('text/plain');
    if (!id) return;
    await moveTierItem(id, rowId);
    tlState.draggedCoverId = null;
    tlState.selectedCoverId = null;
    renderTierListsView();
  },
  async onDropOnPoster(e, targetRowId, targetItemId) {
    if (tlState.draggedRowId) return;
    e.preventDefault();
    e.stopPropagation();
    const itemId = tlState.draggedCoverId || e.dataTransfer.getData('text/plain');
    if (!itemId || itemId === targetItemId) return;
    const tier = getActiveSubList();
    tier.rows.forEach((r) => { r.itemIds = (r.itemIds || []).filter((id) => id !== itemId); });
    const row = tier.rows.find((r) => r.id === targetRowId);
    if (row) {
      const idx = row.itemIds.indexOf(targetItemId);
      if (idx >= 0) row.itemIds.splice(idx, 0, itemId);
      else row.itemIds.push(itemId);
    }
    tlState.draggedCoverId = null;
    tlState.selectedCoverId = null;
    await saveStateToDB();
    renderTierListsView();
  },
  async onCoverDropToTray(e) {
    e.preventDefault();
    const id = tlState.draggedCoverId || tlState.selectedCoverId || e.dataTransfer.getData('text/plain');
    if (!id) return;
    await moveTierItem(id, null);
    tlState.draggedCoverId = null;
    tlState.selectedCoverId = null;
    renderTierListsView();
  },
  async quickAssign(rowId) {
    if (!tlState.selectedCoverId) return;
    await moveTierItem(tlState.selectedCoverId, rowId);
    tlState.selectedCoverId = null;
    renderTierListsView();
  },
  async moveSelectedInRow(delta) {
    if (!tlState.selectedCoverId) return;
    const tier = getActiveSubList();
    const row = (tier.rows || []).find((r) => (r.itemIds || []).includes(tlState.selectedCoverId));
    if (!row) return;
    const idx = row.itemIds.indexOf(tlState.selectedCoverId);
    const target = idx + delta;
    if (idx < 0 || target < 0 || target >= row.itemIds.length) return;
    const [moved] = row.itemIds.splice(idx, 1);
    row.itemIds.splice(target, 0, moved);
    await saveStateToDB();
    renderTierListsView();
  },
  async quickUnrank() {
    if (!tlState.selectedCoverId) return;
    await moveTierItem(tlState.selectedCoverId, null);
    tlState.selectedCoverId = null;
    renderTierListsView();
  },
  clearSelection() {
    tlState.selectedCoverId = null;
    renderTierListsView();
  },

  // Gestión de Filas
  async addRow() {
    const tier = getActiveSubList();
    tier.rows.push({
      id: uid('row'),
      label: String.fromCharCode(65 + (tier.rows.length % 26)),
      color: PRESET_COLORS[tier.rows.length % PRESET_COLORS.length],
      itemIds: []
    });
    await saveStateToDB();
    renderTierListsView();
  },
  openRowConfig(rowId) {
    tlState.openMenu = null;
    tlState.dialog = null;
    tlState.editingRowId = rowId;
    renderTierSubModalIfNeeded();
  },
  async saveRowLabel(rowId) {
    const tier = getActiveSubList();
    const row = tier.rows.find((r) => r.id === rowId);
    const inp = document.getElementById('mv-row-label-inp');
    if (row && inp && inp.value.trim()) row.label = inp.value.trim();
    closeTierSubModals();
    await saveStateToDB();
    renderTierListsView();
  },
  async setRowColor(rowId, color) {
    const tier = getActiveSubList();
    const row = tier.rows.find((r) => r.id === rowId);
    if (row) row.color = color;
    await saveStateToDB();
    renderTierListsView();
  },
  async moveRowPos(rowId, delta) {
    const tier = getActiveSubList();
    const idx = tier.rows.findIndex((r) => r.id === rowId);
    const target = idx + delta;
    if (idx < 0 || target < 0 || target >= tier.rows.length) return;
    const [moved] = tier.rows.splice(idx, 1);
    tier.rows.splice(target, 0, moved);
    await saveStateToDB();
    renderTierListsView();
  },
  async clearSingleRow(rowId) {
    const tier = getActiveSubList();
    const row = tier.rows.find((r) => r.id === rowId);
    if (row) row.itemIds = [];
    closeTierSubModals();
    await saveStateToDB();
    renderTierListsView();
  },
  async deleteSingleRow(rowId) {
    const tier = getActiveSubList();
    if (tier.rows.length <= 1) return;
    tier.rows = tier.rows.filter((r) => r.id !== rowId);
    closeTierSubModals();
    await saveStateToDB();
    renderTierListsView();
  },

  // Exportación PNG Multilínea de Alta Resolución
  async exportPNG() {
    const tier = getActiveSubList();
    showToast('Generando imagen PNG...', 'info');

    const isSquare = tlState.thumbRatio === 'square';
    const cardW = isSquare ? 88 : 76;
    const cardH = isSquare ? 88 : 114;
    const gap = 8;
    const pad = 10;
    const labelW = 120;
    const perLine = isSquare ? 12 : 14;
    const canvasW = labelW + pad * 2 + perLine * (cardW + gap);
    const headerH = 64;

    const rowHeights = tier.rows.map((r) => {
      const count = (r.itemIds || []).filter((id) => !!getAnyTierItem(id)).length;
      return Math.max(1, Math.ceil(count / perLine)) * (cardH + gap) + pad * 2;
    });
    const totalH = headerH + rowHeights.reduce((a, b) => a + b, 0);

    const canvas = document.createElement('canvas');
    canvas.width = canvasW;
    canvas.height = totalH;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#14181c';
    ctx.fillRect(0, 0, canvasW, totalH);
    ctx.fillStyle = '#1b222a';
    ctx.fillRect(0, 0, canvasW, headerH);

    ctx.fillStyle = '#ffffff';
    ctx.font = '800 24px Inter, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${tlState.activeGroup} — ${tier.name}`, 20, headerH / 2);

    let y = headerH;
    for (let i = 0; i < tier.rows.length; i++) {
      const row = tier.rows[i];
      const rh = rowHeights[i];
      ctx.fillStyle = '#1f252c';
      ctx.fillRect(labelW, y, canvasW - labelW, rh - 2);
      ctx.fillStyle = row.color;
      ctx.fillRect(0, y, labelW, rh - 2);

      ctx.fillStyle = '#000000';
      const fontSize = (row.label || '').length > 5 ? 18 : 26;
      ctx.font = `900 ${fontSize}px Inter, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(row.label, labelW / 2, y + rh / 2, labelW - 12);

      const items = (row.itemIds || []).map((id) => getAnyTierItem(id)).filter(Boolean);
      for (let j = 0; j < items.length; j++) {
        const x = labelW + pad + (j % perLine) * (cardW + gap);
        const iy = y + pad + Math.floor(j / perLine) * (cardH + gap);
        const img = await loadCanvasImage(items[j].coverData);
        drawCoverFit(ctx, img, x, iy, cardW, cardH);
      }
      y += rh;
    }

    const link = document.createElement('a');
    link.download = `tierlist_${tlState.activeGroup}_${tier.name}`.toLowerCase().replace(/[^a-z0-9]+/g, '_') + '.png';
    link.href = canvas.toDataURL('image/png');
    link.click();
    showToast('Tier List descargada en PNG');
  }
};

document.addEventListener('click', (e) => {
  if (tlState.openMenu && !e.target.closest('.mv-tl-popover')) {
    tlState.openMenu = null;
    const host = document.getElementById('view-tierlists');
    if (host && !host.classList.contains('hidden')) {
      renderTierListsView();
    }
  }
});

window.TierListsModule = TierListsModule;
