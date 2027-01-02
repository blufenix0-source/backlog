import { FORMATS, PRESET_COLORS, VAULT_KINDS } from '../core/config.js';
import {
  appState,
  makeDefaultTierRows,
  getWorkById,
  ensureVaultStore,
  getVaultEntityById,
  getVaultKindMeta,
  getEffectiveWorkIdsForEntity,
  getEffectiveFranchiseIdsForEntity,
  resolveTierItemDisplay
} from '../core/state.js';
import { saveStateToDB } from '../core/db.js';
import {
  esc,
  uid,
  getTrafficColor,
  compressImageFile,
  loadCanvasImage,
  drawCoverFit,
  showToast,
  openConfirmModal
} from '../core/utils.js';

const TRAY_PAGE_SIZE = 60;

const tlUI = {
  activeGroup: 'all',
  activeListId: null,
  selectedToken: null,
  dragToken: null,
  showLabelsOnBoard: true,
  showRatingsOnBoard: false,

  // Bandeja inferior: 'catalog' | 'vault' | 'custom'
  traySource: 'catalog',
  traySearch: '',
  trayLimit: TRAY_PAGE_SIZE,

  // Filtros de Mi Catálogo
  catFormat: 'all',
  catFranchise: 'all',
  catStatus: 'all',

  // Embudo de 3 pasos de La Bóveda
  vltOriginMode: 'work_fr',   // 'work_fr' | 'folder_codex'
  vltFranchise: 'all',
  vltWork: 'all',
  vltFolder: 'all',
  vltCodex: 'all',
  vltKind: 'all',             // 'all' | 'character' | 'bestiary' | 'mecha' | 'weapon' | 'system' | 'ability'
  vltLayer: 'master',         // 'master' | 'ver' | 'form' | 'tech'

  // Sub-modales
  modal: null
};

function ensureTierSettings() {
  if (!Array.isArray(appState.tierLists) || !appState.tierLists.length) {
    appState.tierLists = [{
      id: 'tier_default_1',
      name: 'Principal',
      group: 'General',
      rows: makeDefaultTierRows()
    }];
  }
  if (!Array.isArray(appState.settings.tierGroups) || !appState.settings.tierGroups.length) {
    appState.settings.tierGroups = ['General'];
  }
  if (!Array.isArray(appState.settings.tierCustomImages)) {
    appState.settings.tierCustomImages = [];
  }
  appState.tierLists.forEach((t) => {
    if (!t.group) t.group = 'General';
    if (!appState.settings.tierGroups.includes(t.group)) {
      appState.settings.tierGroups.push(t.group);
    }
  });
}

function getActiveTierList() {
  ensureTierSettings();
  const visibleLists = tlUI.activeGroup === 'all'
    ? appState.tierLists
    : appState.tierLists.filter((t) => t.group === tlUI.activeGroup);

  let found = visibleLists.find((t) => t.id === tlUI.activeListId);
  if (!found) {
    found = visibleLists[0] || appState.tierLists[0];
    if (found) tlUI.activeListId = found.id;
  }
  return found;
}

function getDescendantFolderSet(folderId, allFolders) {
  const set = new Set([folderId]);
  let changed = true;
  while (changed) {
    changed = false;
    allFolders.forEach((f) => {
      if (f.parentId && set.has(f.parentId) && !set.has(f.id)) {
        set.add(f.id);
        changed = true;
      }
    });
  }
  return set;
}

function getFolderPath(folderId, allFolders) {
  const names = [];
  let cur = allFolders.find((f) => f.id === folderId) || null;
  let guard = 0;
  while (cur && guard < 25) {
    names.unshift(cur.name);
    cur = cur.parentId ? (allFolders.find((f) => f.id === cur.parentId) || null) : null;
    guard++;
  }
  return names.join(' / ');
}

function getPlacedTokensSet(tl) {
  const set = new Set();
  (tl?.rows || []).forEach((r) => {
    (r.itemIds || []).forEach((tok) => set.add(tok));
  });
  return set;
}

function getPosterSizeClasses() {
  const sz = appState.settings?.tierPosterSize || 'compact';
  if (sz === 'large') return 'w-20 sm:w-24';
  if (sz === 'normal') return 'w-16 sm:w-20';
  return 'w-14 sm:w-16';
}

export function closeTierSubModals() {
  tlUI.modal = null;
  const host = document.getElementById('modal-sub');
  if (host) {
    host.classList.add('hidden');
    host.innerHTML = '';
  }
}

export function renderTierListsView() {
  ensureTierSettings();
  const host = document.getElementById('view-tierlists');
  if (!host) return;

  const tl = getActiveTierList();
  const groups = appState.settings.tierGroups;
  const listsInGroup = tlUI.activeGroup === 'all'
    ? appState.tierLists
    : appState.tierLists.filter((t) => t.group === tlUI.activeGroup);

  const placedSet = getPlacedTokensSet(tl);
  const selectedDisp = tlUI.selectedToken ? resolveTierItemDisplay(tlUI.selectedToken) : null;
  if (tlUI.selectedToken && !selectedDisp) tlUI.selectedToken = null;

  const sizeMode = appState.settings.tierPosterSize || 'compact';

  host.innerHTML = `
    <div class="space-y-4 w-full">
      <!-- Cabecera: Grupos y Selector de Tier Lists -->
      <div class="bg-[#1b2128] rounded-2xl border border-white/[0.08] p-3.5 sm:p-4 space-y-3 shadow-lg">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-1.5 overflow-x-auto mv-no-scrollbar pb-0.5">
            <button type="button" onclick="TierListsModule.setGroup('all')"
                    class="flex-shrink-0 px-3 py-1.5 rounded-xl text-xs font-extrabold transition-colors ${
                      tlUI.activeGroup === 'all' ? 'bg-lb-blue text-black' : 'bg-[#12161b] text-[#9ab] hover:text-white'
                    }">
              Todas (${appState.tierLists.length})
            </button>
            ${groups.map((g) => {
              const cnt = appState.tierLists.filter((t) => t.group === g).length;
              const isAct = tlUI.activeGroup === g;
              return `
                <button type="button" onclick="TierListsModule.setGroup('${esc(g)}')"
                        class="flex-shrink-0 px-3 py-1.5 rounded-xl text-xs font-extrabold transition-colors ${
                          isAct ? 'bg-lb-blue text-black' : 'bg-[#12161b] text-[#9ab] hover:text-white'
                        }">
                  ${esc(g)} <span class="opacity-70 mv-tabular">(${cnt})</span>
                </button>
              `;
            }).join('')}
            <button type="button" onclick="TierListsModule.openModal('newGroup')"
                    class="flex-shrink-0 px-2.5 py-1.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.12] text-xs font-bold text-[#9ab] hover:text-white">
              + Categoría
            </button>
          </div>

          <div class="flex items-center gap-1.5">
            <button type="button" onclick="TierListsModule.openModal('newList')"
                    class="h-8 px-3 rounded-xl bg-[#00e054] hover:bg-[#00c84b] text-black text-xs font-extrabold flex items-center gap-1.5 shadow">
              <i class="fa-solid fa-plus"></i><span>Nueva Tier List</span>
            </button>
          </div>
        </div>

        <!-- Píldoras de Listas dentro de la Categoría -->
        <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/[0.06]">
          <div class="flex items-center gap-1.5 overflow-x-auto mv-no-scrollbar">
            ${listsInGroup.map((itemTl) => {
              const isAct = tl && itemTl.id === tl.id;
              return `
                <button type="button" onclick="TierListsModule.selectList('${itemTl.id}')"
                        class="flex-shrink-0 px-3 py-1.5 rounded-xl text-xs font-bold border transition-all ${
                          isAct
                            ? 'bg-[#262f3a] text-white border-lb-blue/60 shadow'
                            : 'bg-[#13171d] text-[#8c9baa] hover:text-white border-white/[0.06]'
                        }">
                  <i class="fa-solid fa-ranking-star mr-1 ${isAct ? 'text-lb-blue' : 'opacity-50'}"></i>${esc(itemTl.name)}
                </button>
              `;
            }).join('')}
          </div>

          ${tl ? `
            <div class="flex flex-wrap items-center gap-1.5">
              <div class="inline-flex bg-[#12161b] p-0.5 rounded-lg border border-white/[0.07] text-[10.5px]">
                ${[
                  { id: 'compact', label: 'S' },
                  { id: 'normal',  label: 'M' },
                  { id: 'large',   label: 'L' }
                ].map((sz) => `
                  <button type="button" onclick="TierListsModule.setPosterSize('${sz.id}')"
                          class="px-2 py-1 rounded font-black ${sizeMode === sz.id ? 'bg-[#262f3a] text-white' : 'text-[#7c8a99] hover:text-white'}">${sz.label}</button>
                `).join('')}
              </div>

              <button type="button" onclick="TierListsModule.toggleBoardLabels()"
                      title="Mostrar/ocultar nombres en el tablero"
                      class="h-8 px-2.5 rounded-lg border text-[11px] font-bold ${
                        tlUI.showLabelsOnBoard ? 'bg-[#262f3a] text-white border-white/20' : 'bg-[#12161b] text-[#8c9baa] border-white/[0.07]'
                      }">
                Aa
              </button>

              <button type="button" onclick="TierListsModule.toggleBoardRatings()"
                      title="Mostrar/ocultar notas ★ en el tablero"
                      class="h-8 px-2.5 rounded-lg border text-[11px] font-bold ${
                        tlUI.showRatingsOnBoard ? 'bg-[#262f3a] text-amber-300 border-amber-400/35' : 'bg-[#12161b] text-[#8c9baa] border-white/[0.07]'
                      }">
                ★
              </button>

              <button type="button" onclick="TierListsModule.openModal('editList')" title="Editar nombre o categoría"
                      class="h-8 px-2.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.12] text-[#dce4ec] text-xs">
                <i class="fa-solid fa-pen"></i>
              </button>
              <button type="button" onclick="TierListsModule.addRow()" title="Añadir fila"
                      class="h-8 px-2.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.12] text-[#dce4ec] text-xs font-bold">
                + Fila
              </button>
              <button type="button" onclick="TierListsModule.clearBoard()" title="Devolver todas a la bandeja"
                      class="h-8 px-2.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.12] text-[#9ab] hover:text-white text-xs font-semibold">
                Vaciar
              </button>
              <button type="button" onclick="TierListsModule.exportPNG()"
                      class="h-8 px-3 rounded-lg bg-[#00e054] hover:bg-[#00c84b] text-black text-xs font-extrabold flex items-center gap-1 shadow">
                <i class="fa-solid fa-download text-[10px]"></i><span>PNG</span>
              </button>
              ${appState.tierLists.length > 1 ? `
                <button type="button" onclick="TierListsModule.deleteList()" title="Eliminar Tier List"
                        class="h-8 px-2.5 rounded-lg bg-red-500/15 hover:bg-red-500/30 text-red-300 text-xs">
                  <i class="fa-solid fa-trash-can"></i>
                </button>
              ` : ''}
            </div>
          ` : ''}
        </div>
      </div>

      <!-- Barra Rápida Táctil cuando hay una Ficha Seleccionada -->
      ${(tl && selectedDisp) ? `
        <div class="sticky top-14 z-30 bg-[#18202a]/95 backdrop-blur-md border border-[#00e054]/60 rounded-2xl p-2.5 flex flex-wrap items-center justify-between gap-2 shadow-2xl">
          <div class="flex items-center gap-2.5 min-w-0">
            <div class="w-8 h-11 rounded-lg overflow-hidden bg-[#101419] border border-white/20 flex-shrink-0">
              ${selectedDisp.coverData ? `<img src="${selectedDisp.coverData}" class="w-full h-full object-cover" />` : ''}
            </div>
            <div class="min-w-0">
              <div class="text-xs font-extrabold text-white truncate max-w-[180px] sm:max-w-[280px]">${esc(selectedDisp.title)}</div>
              <div class="text-[10px] text-[#7dd3fc] font-bold">Toca una fila para colocarla o usa los botones:</div>
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-1">
            ${placedSet.has(selectedDisp.id) ? `
              <button type="button" onclick="TierListsModule.shiftSelected(-1)" class="w-7 h-7 rounded-lg bg-white/[0.08] hover:bg-white/15 text-white text-xs font-black">◀</button>
              <button type="button" onclick="TierListsModule.shiftSelected(1)" class="w-7 h-7 rounded-lg bg-white/[0.08] hover:bg-white/15 text-white text-xs font-black mr-0.5">▶</button>
            ` : ''}

            ${tl.rows.map((r) => `
              <button type="button" onclick="TierListsModule.placeTokenInRow('${esc(selectedDisp.id)}', '${r.id}')"
                      style="background:${r.color}"
                      class="h-7 px-2.5 rounded-lg text-black font-black text-xs shadow hover:opacity-90">
                ${esc(r.label)}
              </button>
            `).join('')}

            ${placedSet.has(selectedDisp.id) ? `
              <button type="button" onclick="TierListsModule.unrankToken('${esc(selectedDisp.id)}')"
                      class="h-7 px-2.5 rounded-lg bg-[#2a333e] hover:bg-[#364250] text-white text-[11px] font-bold">
                Bandeja
              </button>
            ` : ''}

            ${selectedDisp.sourceType === 'vault' && selectedDisp.entityId ? `
              <button type="button" onclick="App.openVaultEntity('${selectedDisp.entityId}')"
                      title="Abrir Perfil Maestro en La Bóveda"
                      class="h-7 px-2.5 rounded-lg bg-[#feca57]/20 hover:bg-[#feca57] text-[#feca57] hover:text-black border border-[#feca57]/40 text-[11px] font-extrabold transition-colors">
                <i class="fa-solid fa-vault mr-1"></i>Bóveda
              </button>
            ` : ''}

            <button type="button" onclick="TierListsModule.clearSelection()" class="w-7 h-7 rounded-lg text-[#9ab] hover:text-white text-xs">✕</button>
          </div>
        </div>
      ` : ''}

      <!-- Tablero de Filas de la Tier List -->
      ${tl ? renderTierBoardHTML(tl) : ''}

      <!-- Bandeja Inferior con 3 Fuentes (Mi Catálogo | La Bóveda | Mis Imágenes) -->
      ${tl ? renderTraySectionHTML(tl, placedSet) : ''}
    </div>
  `;
}

function renderTierCardHTML(token, inBoard = false) {
  const disp = resolveTierItemDisplay(token);
  if (!disp) return '';

  const isSelected = tlUI.selectedToken === token;
  const sizeCls = getPosterSizeClasses();
  const showName = disp.sourceType === 'vault'
    ? (inBoard ? tlUI.showLabelsOnBoard : true)
    : (disp.showOverlayLabel || (inBoard && tlUI.showLabelsOnBoard));
  const showRate = (inBoard ? tlUI.showRatingsOnBoard : true) && disp.rating > 0;

  return `
    <div draggable="true"
         ondragstart="TierListsModule.onCardDragStart(event, '${esc(token)}')"
         ondragover="event.preventDefault(); event.stopPropagation();"
         ondrop="TierListsModule.onDropOnCard(event, '${esc(token)}')"
         onclick="TierListsModule.selectToken(event, '${esc(token)}')"
         title="${esc(disp.title)}${disp.rating > 0 ? ` · ★ ${disp.rating.toFixed(1)}` : ''}"
         class="relative ${sizeCls} aspect-[2/3] rounded-lg overflow-hidden bg-[#14181c] border ${
           isSelected ? 'border-[#00e054] ring-2 ring-[#00e054]/50 scale-105 z-20' : 'border-white/15 hover:border-white/40'
         } shadow-md cursor-pointer flex-shrink-0 transition-transform select-none group">
      ${disp.coverData
        ? `<img src="${disp.coverData}" alt="${esc(disp.title)}" loading="lazy" decoding="async" class="w-full h-full object-cover pointer-events-none" />`
        : `<div class="w-full h-full flex items-center justify-center p-1 text-center text-[10px] font-extrabold text-white bg-[#1e2631]">${esc(disp.shortLabel)}</div>`
      }

      ${disp.sourceType === 'vault' && disp.subBadge ? `
        <span class="absolute top-1 left-1 px-1 py-[0.5px] rounded bg-black/80 text-[8px] font-black uppercase truncate max-w-[75%]"
              style="color:${disp.accent}">
          ${esc(disp.subBadge)}
        </span>
      ` : ''}

      ${showRate ? `
        <span class="absolute top-1 right-1 px-1 py-[0.5px] rounded bg-black/85 text-[8.5px] font-black mv-tabular"
              style="color:${getTrafficColor(disp.rating)}">
          ★${disp.rating.toFixed(1)}
        </span>
      ` : ''}

      ${showName ? `
        <div class="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black via-black/85 to-transparent pt-4 pb-1 px-1 pointer-events-none">
          <div class="text-[9px] sm:text-[9.5px] font-extrabold text-white text-center leading-tight line-clamp-2 drop-shadow">
            ${esc(disp.shortLabel)}
          </div>
        </div>
      ` : ''}
    </div>
  `;
}

function renderTierBoardHTML(tl) {
  return `
    <div class="rounded-2xl overflow-hidden border border-white/12 bg-[#101419] divide-y divide-white/[0.08] shadow-xl">
      ${(tl.rows || []).map((row, idx) => {
        const validIds = (row.itemIds || []).filter((tok) => Boolean(resolveTierItemDisplay(tok)));
        if (validIds.length !== (row.itemIds || []).length) {
          row.itemIds = validIds;
        }

        return `
          <div class="flex min-h-[96px] sm:min-h-[108px] bg-[#161b22]">
            <!-- Cabecera de Fila -->
            <div onclick="TierListsModule.onRowTap('${row.id}')"
                 style="background:${row.color}"
                 class="w-16 sm:w-24 flex-shrink-0 p-1.5 flex flex-col items-center justify-between text-black select-none cursor-pointer relative group">
              <div class="w-full flex items-center justify-between opacity-0 group-hover:opacity-100 transition-opacity">
                <button type="button" onclick="event.stopPropagation(); TierListsModule.moveRow('${row.id}', -1)" ${idx === 0 ? 'disabled' : ''}
                        class="w-5 h-5 rounded bg-black/20 hover:bg-black/35 text-[9px] font-black disabled:opacity-25">▲</button>
                <button type="button" onclick="event.stopPropagation(); TierListsModule.openRowEdit('${row.id}')"
                        class="w-5 h-5 rounded bg-black/20 hover:bg-black/35 text-[9px]"><i class="fa-solid fa-gear"></i></button>
              </div>

              <span class="text-sm sm:text-base font-black text-center leading-tight break-words px-0.5">
                ${esc(row.label)}
              </span>

              <div class="w-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                <button type="button" onclick="event.stopPropagation(); TierListsModule.moveRow('${row.id}', 1)" ${idx === tl.rows.length - 1 ? 'disabled' : ''}
                        class="w-5 h-5 rounded bg-black/20 hover:bg-black/35 text-[9px] font-black disabled:opacity-25">▼</button>
              </div>
            </div>

            <!-- Carril de Tarjetas -->
            <div onclick="TierListsModule.onRowTap('${row.id}')"
                 ondragover="event.preventDefault()"
                 ondrop="TierListsModule.onDropToRow(event, '${row.id}')"
                 class="flex-1 p-2 sm:p-2.5 flex flex-wrap items-center gap-2 min-h-[96px] hover:bg-white/[0.015] transition-colors">
              ${validIds.map((tok) => renderTierCardHTML(tok, true)).join('')}
            </div>
          </div>
        `;
      }).join('')}
    </div>
  `;
}

/* --------------------------------------------------------------------------
 * BANDEJA INFERIOR CON EMBUDO DE 3 FILTROS PARA LA BÓVEDA
 * -------------------------------------------------------------------------- */
function computeVaultTrayTokens(placedSet) {
  const store = ensureVaultStore();
  const q = tlUI.traySearch.trim().toLowerCase();

  // Paso 1: Filtrar entidades por Origen
  const folderSet = (tlUI.vltOriginMode === 'folder_codex' && tlUI.vltFolder !== 'all')
    ? getDescendantFolderSet(tlUI.vltFolder, store.folders)
    : null;

  const matchingEntities = store.entities.filter((ent) => {
    // Paso 2: Pilar
    if (tlUI.vltKind !== 'all' && ent.kind !== tlUI.vltKind) return false;

    // Paso 1: Origen
    if (tlUI.vltOriginMode === 'folder_codex') {
      if (folderSet && (!ent.folderId || !folderSet.has(ent.folderId))) return false;
      if (tlUI.vltCodex !== 'all' && !(ent.codexIds || []).includes(tlUI.vltCodex)) return false;
    } else {
      if (tlUI.vltWork !== 'all') {
        const wIds = getEffectiveWorkIdsForEntity(ent);
        if (!wIds.includes(tlUI.vltWork)) return false;
      } else if (tlUI.vltFranchise !== 'all') {
        const fIds = getEffectiveFranchiseIdsForEntity(ent);
        if (!fIds.includes(tlUI.vltFranchise)) return false;
      }
    }
    return true;
  });

  // Paso 3: Desglosar según la Capa elegida ('master' | 'ver' | 'form' | 'tech')
  const tokens = [];

  matchingEntities.forEach((ent) => {
    if (tlUI.vltLayer === 'master') {
      tokens.push(`vlt::master::${ent.id}`);
    } else if (tlUI.vltLayer === 'ver') {
      (ent.versions || []).forEach((ver) => {
        // Si se filtró por una obra concreta y la versión tiene obras propias, mostrar solo las versiones de esa obra
        if (
          tlUI.vltOriginMode === 'work_fr' &&
          tlUI.vltWork !== 'all' &&
          Array.isArray(ver.workIds) &&
          ver.workIds.length > 0 &&
          !ver.workIds.includes(tlUI.vltWork)
        ) {
          return;
        }
        tokens.push(`vlt::ver::${ent.id}::${ver.id}`);
      });
    } else if (tlUI.vltLayer === 'form') {
      (ent.versions || []).forEach((ver) => {
        if (
          tlUI.vltOriginMode === 'work_fr' &&
          tlUI.vltWork !== 'all' &&
          Array.isArray(ver.workIds) &&
          ver.workIds.length > 0 &&
          !ver.workIds.includes(tlUI.vltWork)
        ) {
          return;
        }
        (ver.forms || []).forEach((fm) => {
          tokens.push(`vlt::form::${ent.id}::${ver.id}::${fm.id}`);
        });
      });
    } else if (tlUI.vltLayer === 'tech') {
      (ent.techniques || []).forEach((tc) => {
        tokens.push(`vlt::tech::${ent.id}::${tc.id}`);
      });
    }
  });

  return tokens.filter((tok) => {
    if (placedSet.has(tok)) return false;
    if (!q) return true;
    const disp = resolveTierItemDisplay(tok);
    return Boolean(disp && `${disp.title} ${disp.subBadge || ''}`.toLowerCase().includes(q));
  });
}

function computeCatalogTrayTokens(placedSet) {
  const q = tlUI.traySearch.trim().toLowerCase();
  const franchises = appState.settings?.franchiseHubV3?.list || [];
  let frWorkSet = null;
  if (tlUI.catFranchise !== 'all') {
    const fr = franchises.find((x) => x.id === tlUI.catFranchise);
    frWorkSet = new Set((fr?.entries || []).map((e) => e.itemId));
  }

  return (appState.items || [])
    .filter((w) => {
      if (placedSet.has(w.id)) return false;
      if (tlUI.catFormat !== 'all' && w.format !== tlUI.catFormat) return false;
      if (tlUI.catStatus !== 'all' && w.status !== tlUI.catStatus) return false;
      if (frWorkSet && !frWorkSet.has(w.id)) return false;
      if (q && !`${w.title || ''} ${w.gotyYear || ''} ${w.platform || ''}`.toLowerCase().includes(q)) return false;
      return true;
    })
    .map((w) => w.id);
}

function computeCustomTrayTokens(placedSet) {
  const q = tlUI.traySearch.trim().toLowerCase();
  return (appState.settings?.tierCustomImages || [])
    .filter((img) => {
      if (placedSet.has(img.id)) return false;
      if (q && !(img.name || '').toLowerCase().includes(q)) return false;
      return true;
    })
    .map((img) => img.id);
}

function renderTraySectionHTML(tl, placedSet) {
  const franchises = appState.settings?.franchiseHubV3?.list || [];
  const store = ensureVaultStore();

  let trayTokens = [];
  if (tlUI.traySource === 'catalog') trayTokens = computeCatalogTrayTokens(placedSet);
  else if (tlUI.traySource === 'vault') trayTokens = computeVaultTrayTokens(placedSet);
  else trayTokens = computeCustomTrayTokens(placedSet);

  const visibleTokens = trayTokens.slice(0, tlUI.trayLimit);

  // Obras seleccionables en el Paso 1 de La Bóveda
  const allWorks = (appState.items || []).slice().sort((a, b) => (a.title || '').localeCompare(b.title || ''));
  let vaultSelectableWorks = allWorks;
  if (tlUI.vltFranchise !== 'all') {
    const fr = franchises.find((x) => x.id === tlUI.vltFranchise);
    const fSet = new Set((fr?.entries || []).map((e) => e.itemId));
    vaultSelectableWorks = allWorks.filter((w) => fSet.has(w.id));
    if (tlUI.vltWork !== 'all' && !fSet.has(tlUI.vltWork)) tlUI.vltWork = 'all';
  }

  return `
    <div ondragover="event.preventDefault()"
         ondrop="TierListsModule.onDropToTray(event)"
         class="bg-[#1b2128] rounded-2xl border border-white/[0.08] p-3.5 sm:p-4 space-y-3.5 shadow-lg">

      <!-- Conmutador de las 3 Fuentes + Buscador -->
      <div class="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
        <div class="inline-flex bg-[#12161b] p-1 rounded-xl border border-white/10 self-start">
          <button type="button" onclick="TierListsModule.setTraySource('catalog')"
                  class="px-3 py-1.5 rounded-lg text-xs font-extrabold transition-colors flex items-center gap-1.5 ${
                    tlUI.traySource === 'catalog' ? 'bg-[#00e054] text-black shadow' : 'text-[#9ab] hover:text-white'
                  }">
            <i class="fa-solid fa-layer-group"></i><span>Mi Catálogo</span>
          </button>
          <button type="button" onclick="TierListsModule.setTraySource('vault')"
                  class="px-3 py-1.5 rounded-lg text-xs font-extrabold transition-colors flex items-center gap-1.5 ${
                    tlUI.traySource === 'vault' ? 'bg-[#feca57] text-black shadow' : 'text-[#9ab] hover:text-white'
                  }">
            <i class="fa-solid fa-vault"></i><span>La Bóveda (${store.entities.length})</span>
          </button>
          <button type="button" onclick="TierListsModule.setTraySource('custom')"
                  class="px-3 py-1.5 rounded-lg text-xs font-extrabold transition-colors flex items-center gap-1.5 ${
                    tlUI.traySource === 'custom' ? 'bg-[#40bcf4] text-black shadow' : 'text-[#9ab] hover:text-white'
                  }">
            <i class="fa-solid fa-images"></i><span>Mis Imágenes</span>
          </button>
        </div>

        <div class="flex items-center gap-2 flex-1 md:max-w-sm">
          <div class="relative flex-1">
            <input id="mv-tl-tray-q" type="text" value="${esc(tlUI.traySearch)}"
                   oninput="TierListsModule.setTraySearch(this.value)"
                   placeholder="Filtrar en la bandeja..."
                   class="w-full h-8 pl-8 pr-7 rounded-xl bg-[#12161b] border border-white/10 text-white text-xs focus:outline-none focus:border-lb-blue" />
            <i class="fa-solid fa-magnifying-glass absolute left-2.5 top-2 text-[#6e7d8c] text-xs"></i>
            ${tlUI.traySearch ? `
              <button type="button" onclick="TierListsModule.setTraySearch('')" class="absolute right-2 top-1.5 text-[#8c9baa] hover:text-white text-xs">✕</button>
            ` : ''}
          </div>

          ${trayTokens.length > 0 && tlUI.traySource !== 'custom' ? `
            <button type="button" onclick="TierListsModule.autoRankVisibleByRating()"
                    title="Clasificar automáticamente las fichas filtradas que tengan nota"
                    class="h-8 px-2.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-[11px] font-extrabold text-[#dce4ec] flex-shrink-0">
              <i class="fa-solid fa-wand-magic-sparkles text-amber-400 mr-1"></i>Auto ★
            </button>
          ` : ''}
        </div>
      </div>

      <!-- CONTROLES ESPECÍFICOS SEGÚN LA FUENTE -->
      ${tlUI.traySource === 'catalog' ? `
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <select onchange="TierListsModule.setCatFormat(this.value)"
                  class="h-8 px-2.5 rounded-xl bg-[#12161b] border border-white/10 text-white text-xs font-bold">
            <option value="all">Todos los Formatos</option>
            ${FORMATS.map((f) => `<option value="${f.id}" ${tlUI.catFormat === f.id ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}
          </select>
          <select onchange="TierListsModule.setCatFranchise(this.value)"
                  class="h-8 px-2.5 rounded-xl bg-[#12161b] border border-white/10 text-white text-xs font-bold">
            <option value="all">Todas las Franquicias</option>
            ${franchises.map((fr) => `<option value="${fr.id}" ${tlUI.catFranchise === fr.id ? 'selected' : ''}>Saga: ${esc(fr.name)}</option>`).join('')}
          </select>
          <select onchange="TierListsModule.setCatStatus(this.value)"
                  class="h-8 px-2.5 rounded-xl bg-[#12161b] border border-white/10 text-white text-xs font-bold">
            <option value="all">Todos los Estados</option>
            <option value="completed" ${tlUI.catStatus === 'completed' ? 'selected' : ''}>✅ Solo Completadas</option>
            <option value="playing" ${tlUI.catStatus === 'playing' ? 'selected' : ''}>🔥 En curso</option>
            <option value="backlog" ${tlUI.catStatus === 'backlog' ? 'selected' : ''}>⏳ En espera</option>
          </select>
        </div>
      ` : tlUI.traySource === 'vault' ? `
        <!-- EMBUDO DE 3 PASOS DE LA BÓVEDA -->
        <div class="p-3 rounded-xl bg-[#12161c] border border-[#feca57]/25 space-y-2.5">
          <!-- PASO 1: ORIGEN -->
          <div class="flex flex-wrap items-center gap-2">
            <span class="text-[10px] font-black uppercase tracking-wider text-[#feca57] px-2 py-0.5 rounded bg-[#feca57]/15">
              1. Origen
            </span>
            <div class="inline-flex bg-[#0c1015] p-0.5 rounded-lg border border-white/10 text-[11px]">
              <button type="button" onclick="TierListsModule.setVltOriginMode('work_fr')"
                      class="px-2.5 py-1 rounded font-bold ${tlUI.vltOriginMode === 'work_fr' ? 'bg-[#262f3a] text-white' : 'text-[#8c9baa] hover:text-white'}">
                Por Saga / Obra
              </button>
              <button type="button" onclick="TierListsModule.setVltOriginMode('folder_codex')"
                      class="px-2.5 py-1 rounded font-bold ${tlUI.vltOriginMode === 'folder_codex' ? 'bg-[#262f3a] text-white' : 'text-[#8c9baa] hover:text-white'}">
                Por Carpeta / Códice
              </button>
            </div>

            ${tlUI.vltOriginMode === 'work_fr' ? `
              <select onchange="TierListsModule.setVltFranchise(this.value)"
                      class="h-8 px-2.5 rounded-lg bg-[#181e26] border border-white/10 text-white text-xs font-bold flex-1 min-w-[150px]">
                <option value="all">🌐 Todas las Franquicias</option>
                ${franchises.map((fr) => `<option value="${fr.id}" ${tlUI.vltFranchise === fr.id ? 'selected' : ''}>Saga: ${esc(fr.name)}</option>`).join('')}
              </select>
              <select onchange="TierListsModule.setVltWork(this.value)"
                      class="h-8 px-2.5 rounded-lg bg-[#181e26] border border-white/10 text-white text-xs font-bold flex-1 min-w-[160px]">
                <option value="all">📚 Todas las Obras (${vaultSelectableWorks.length})</option>
                ${vaultSelectableWorks.map((w) => `<option value="${w.id}" ${tlUI.vltWork === w.id ? 'selected' : ''}>${esc(w.title)}</option>`).join('')}
              </select>
            ` : `
              <select onchange="TierListsModule.setVltFolder(this.value)"
                      class="h-8 px-2.5 rounded-lg bg-[#181e26] border border-white/10 text-white text-xs font-bold flex-1 min-w-[150px]">
                <option value="all">📁 Todas las Carpetas</option>
                ${store.folders.map((f) => `<option value="${f.id}" ${tlUI.vltFolder === f.id ? 'selected' : ''}>📁 ${esc(getFolderPath(f.id, store.folders))}</option>`).join('')}
              </select>
              <select onchange="TierListsModule.setVltCodex(this.value)"
                      class="h-8 px-2.5 rounded-lg bg-[#181e26] border border-white/10 text-white text-xs font-bold flex-1 min-w-[150px]">
                <option value="all">🔖 Todo el Códice</option>
                ${store.codex.map((cx) => `<option value="${cx.id}" ${tlUI.vltCodex === cx.id ? 'selected' : ''}>🔖 ${esc(cx.name)}</option>`).join('')}
              </select>
            `}
          </div>

          <!-- PASO 2: PILAR -->
          <div class="flex items-center gap-1.5 overflow-x-auto mv-no-scrollbar pt-1 border-t border-white/[0.06]">
            <span class="text-[10px] font-black uppercase tracking-wider text-[#40bcf4] px-2 py-0.5 rounded bg-[#40bcf4]/15 flex-shrink-0">
              2. Pilar
            </span>
            <button type="button" onclick="TierListsModule.setVltKind('all')"
                    class="flex-shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-extrabold ${
                      tlUI.vltKind === 'all' ? 'bg-white text-black' : 'bg-[#181e26] text-[#9ab] hover:text-white'
                    }">Todos</button>
            ${VAULT_KINDS.map((k) => `
              <button type="button" onclick="TierListsModule.setVltKind('${k.id}')"
                      class="flex-shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-extrabold flex items-center gap-1 ${
                        tlUI.vltKind === k.id ? 'bg-[#262f3a] text-white border border-white/25' : 'bg-[#181e26] text-[#9ab] hover:text-white'
                      }">
                <i class="fa-solid ${k.icon} text-[10px]" style="color:${k.color}"></i>
                <span>${esc(k.name)}</span>
              </button>
            `).join('')}
          </div>

          <!-- PASO 3: CAPA / NIVEL -->
          <div class="flex flex-wrap items-center gap-1.5 pt-1 border-t border-white/[0.06]">
            <span class="text-[10px] font-black uppercase tracking-wider text-[#00e054] px-2 py-0.5 rounded bg-[#00e054]/15">
              3. Capa
            </span>
            ${[
              { id: 'master', label: '👑 Maestros (1 por ficha)',    desc: 'Usa la Versión Definitiva' },
              { id: 'ver',    label: '🧬 Versiones',                 desc: 'Desglosa cada encarnación' },
              { id: 'form',   label: '⚡ Formas / Transformaciones', desc: 'Solo fases o modos' },
              { id: 'tech',   label: '💥 Técnicas Derivadas',        desc: 'Movimientos de habilidades/sistemas' }
            ].map((ly) => `
              <button type="button" onclick="TierListsModule.setVltLayer('${ly.id}')"
                      title="${esc(ly.desc)}"
                      class="px-2.5 py-1 rounded-lg text-[11px] font-extrabold transition-colors ${
                        tlUI.vltLayer === ly.id ? 'bg-[#00e054] text-black' : 'bg-[#181e26] text-[#9ab] hover:text-white'
                      }">${esc(ly.label)}</button>
            `).join('')}
          </div>
        </div>
      ` : `
        <div class="flex flex-wrap items-center justify-between gap-2">
          <span class="text-xs text-[#9ab]">Sube imágenes sueltas offline exclusivas para tus Tier Lists.</span>
          <label class="cursor-pointer h-8 px-3.5 rounded-xl bg-[#40bcf4] text-black text-xs font-extrabold flex items-center gap-1.5">
            <i class="fa-solid fa-cloud-arrow-up"></i><span>Subir Imágenes</span>
            <input type="file" accept="image/*" multiple class="hidden" onchange="TierListsModule.uploadCustomImages(event)" />
          </label>
        </div>
      `}

      <!-- Contenedor de Fichas Disponibles en Bandeja -->
      <div class="space-y-2">
        <div class="flex items-center justify-between text-[11px] text-[#8c9baa]">
          <span>Disponibles sin clasificar: <strong class="text-white mv-tabular">${trayTokens.length}</strong></span>
          <span>Arrastra a una fila o toca una ficha para colocarla</span>
        </div>

        ${visibleTokens.length === 0 ? `
          <div class="py-8 text-center text-xs text-[#7c8a99] bg-[#14181c]/70 rounded-xl border border-dashed border-white/10">
            No hay fichas pendientes con estos filtros (o ya están clasificadas arriba en el tablero).
          </div>
        ` : `
          <div class="flex flex-wrap items-center gap-2 pt-1">
            ${visibleTokens.map((tok) => renderTierCardHTML(tok, false)).join('')}
          </div>
          ${trayTokens.length > tlUI.trayLimit ? `
            <div class="pt-2 text-center">
              <button type="button" onclick="TierListsModule.showMoreTray()"
                      class="px-4 py-1.5 rounded-xl bg-white/[0.07] hover:bg-white/[0.14] text-xs font-bold text-white mv-tabular">
                Mostrar más (${trayTokens.length - tlUI.trayLimit} restantes)
              </button>
            </div>
          ` : ''}
        `}
      </div>
    </div>
  `;
}

/* --------------------------------------------------------------------------
 * MODALES DE EDICIÓN DE TIER LIST Y FILAS
 * -------------------------------------------------------------------------- */
function renderTierModalDOM() {
  const host = document.getElementById('modal-sub');
  const md = tlUI.modal;
  if (!host || !md) return;

  if (md.type === 'rowEdit') {
    host.innerHTML = `
      <div class="mv-anim-in w-full max-w-sm bg-[#181d24] border border-white/12 rounded-2xl p-5 space-y-4 shadow-2xl">
        <div class="flex items-center justify-between">
          <h3 class="text-sm font-black text-white">Configurar Fila</h3>
          <button type="button" onclick="TierListsModule.closeModal()" class="text-[#8c9baa] hover:text-white"><i class="fa-solid fa-xmark"></i></button>
        </div>

        <div>
          <label class="block text-[10px] font-bold uppercase text-[#8c9baa] mb-1">Etiqueta de la Fila</label>
          <input id="mv-tl-row-lbl" type="text" value="${esc(md.label)}"
                 onkeydown="if(event.key==='Enter') TierListsModule.saveRowEdit()"
                 class="w-full h-9 px-3 rounded-xl bg-[#0e1218] border border-white/12 text-white text-xs font-black focus:outline-none focus:border-lb-blue" />
        </div>

        <div>
          <label class="block text-[10px] font-bold uppercase text-[#8c9baa] mb-1.5">Color</label>
          <div class="flex flex-wrap gap-1.5">
            ${PRESET_COLORS.map((col) => `
              <button type="button" onclick="TierListsModule.pickRowColor('${col}')"
                      style="background:${col}"
                      class="w-7 h-7 rounded-full ${md.color === col ? 'ring-2 ring-white scale-110' : 'opacity-75'}"></button>
            `).join('')}
          </div>
        </div>

        <div class="flex items-center justify-between pt-2 border-t border-white/[0.08]">
          <button type="button" onclick="TierListsModule.deleteRow('${md.rowId}')"
                  class="px-3 py-2 rounded-xl bg-red-500/15 hover:bg-red-500/30 text-red-300 text-xs font-bold">
            Eliminar fila
          </button>
          <div class="flex gap-2">
            <button type="button" onclick="TierListsModule.closeModal()" class="px-3.5 py-2 rounded-xl bg-white/[0.06] text-white text-xs font-bold">Cancelar</button>
            <button type="button" onclick="TierListsModule.saveRowEdit()" class="px-4 py-2 rounded-xl bg-[#00e054] text-black text-xs font-extrabold">Guardar</button>
          </div>
        </div>
      </div>
    `;
  } else if (md.type === 'newGroup') {
    host.innerHTML = `
      <div class="mv-anim-in w-full max-w-sm bg-[#181d24] border border-white/12 rounded-2xl p-5 space-y-4 shadow-2xl">
        <h3 class="text-sm font-black text-white">Nueva Categoría de Tier Lists</h3>
        <input id="mv-tl-grp-inp" type="text" placeholder="Ej: JoJo's, Videojuegos, Jefes, Armas..."
               onkeydown="if(event.key==='Enter') TierListsModule.saveNewGroup()"
               class="w-full h-10 px-3 rounded-xl bg-[#0e1218] border border-white/12 text-white text-xs font-bold focus:outline-none focus:border-lb-blue" />
        <div class="flex justify-end gap-2">
          <button type="button" onclick="TierListsModule.closeModal()" class="px-3.5 py-2 rounded-xl bg-white/[0.06] text-white text-xs font-bold">Cancelar</button>
          <button type="button" onclick="TierListsModule.saveNewGroup()" class="px-4 py-2 rounded-xl bg-lb-blue text-black text-xs font-extrabold">Crear</button>
        </div>
      </div>
    `;
  } else {
    const groups = appState.settings.tierGroups;
    host.innerHTML = `
      <div class="mv-anim-in w-full max-w-sm bg-[#181d24] border border-white/12 rounded-2xl p-5 space-y-3.5 shadow-2xl">
        <h3 class="text-sm font-black text-white">${md.type === 'editList' ? 'Editar Tier List' : 'Nueva Tier List'}</h3>
        <div>
          <label class="block text-[10px] font-bold uppercase text-[#8c9baa] mb-1">Nombre</label>
          <input id="mv-tl-list-name" type="text" value="${esc(md.name || '')}" placeholder="Ej: Stands Parte 3, Mejores Armas..."
                 onkeydown="if(event.key==='Enter') TierListsModule.saveListModal()"
                 class="w-full h-9 px-3 rounded-xl bg-[#0e1218] border border-white/12 text-white text-xs font-bold focus:outline-none focus:border-[#00e054]" />
        </div>
        <div>
          <label class="block text-[10px] font-bold uppercase text-[#8c9baa] mb-1">Categoría</label>
          <select id="mv-tl-list-grp" class="w-full h-9 px-2.5 rounded-xl bg-[#0e1218] border border-white/12 text-white text-xs font-bold">
            ${groups.map((g) => `<option value="${esc(g)}" ${md.group === g ? 'selected' : ''}>${esc(g)}</option>`).join('')}
          </select>
        </div>
        <div class="flex justify-end gap-2 pt-2 border-t border-white/[0.08]">
          <button type="button" onclick="TierListsModule.closeModal()" class="px-3.5 py-2 rounded-xl bg-white/[0.06] text-white text-xs font-bold">Cancelar</button>
          <button type="button" onclick="TierListsModule.saveListModal()" class="px-4 py-2 rounded-xl bg-[#00e054] text-black text-xs font-extrabold">Guardar</button>
        </div>
      </div>
    `;
  }

  host.classList.remove('hidden');
  host.onclick = (e) => { if (e.target === host) closeTierSubModals(); };
  setTimeout(() => {
    const inp = host.querySelector('input');
    if (inp) { inp.focus(); inp.select(); }
  }, 25);
}

export const TierListsModule = {
  closeModal: closeTierSubModals,

  setGroup(g) { tlUI.activeGroup = g; tlUI.selectedToken = null; renderTierListsView(); },
  selectList(id) { tlUI.activeListId = id; tlUI.selectedToken = null; renderTierListsView(); },

  async setPosterSize(sz) {
    appState.settings.tierPosterSize = sz;
    await saveStateToDB();
    renderTierListsView();
  },
  toggleBoardLabels() { tlUI.showLabelsOnBoard = !tlUI.showLabelsOnBoard; renderTierListsView(); },
  toggleBoardRatings() { tlUI.showRatingsOnBoard = !tlUI.showRatingsOnBoard; renderTierListsView(); },

  // Fuentes y Filtros de Bandeja
  setTraySource(src) { tlUI.traySource = src; tlUI.trayLimit = TRAY_PAGE_SIZE; renderTierListsView(); },
  setTraySearch(val) {
    tlUI.traySearch = val || '';
    tlUI.trayLimit = TRAY_PAGE_SIZE;
    const pos = document.getElementById('mv-tl-tray-q')?.selectionStart || tlUI.traySearch.length;
    renderTierListsView();
    const inp = document.getElementById('mv-tl-tray-q');
    if (inp) { inp.focus(); inp.setSelectionRange(pos, pos); }
  },
  showMoreTray() { tlUI.trayLimit += TRAY_PAGE_SIZE; renderTierListsView(); },

  setCatFormat(v) { tlUI.catFormat = v; tlUI.trayLimit = TRAY_PAGE_SIZE; renderTierListsView(); },
  setCatFranchise(v) { tlUI.catFranchise = v; tlUI.trayLimit = TRAY_PAGE_SIZE; renderTierListsView(); },
  setCatStatus(v) { tlUI.catStatus = v; tlUI.trayLimit = TRAY_PAGE_SIZE; renderTierListsView(); },

  // Embudo de 3 pasos de La Bóveda
  setVltOriginMode(m) { tlUI.vltOriginMode = m; tlUI.trayLimit = TRAY_PAGE_SIZE; renderTierListsView(); },
  setVltFranchise(fid) { tlUI.vltFranchise = fid; tlUI.vltWork = 'all'; tlUI.trayLimit = TRAY_PAGE_SIZE; renderTierListsView(); },
  setVltWork(wid) { tlUI.vltWork = wid; tlUI.trayLimit = TRAY_PAGE_SIZE; renderTierListsView(); },
  setVltFolder(fid) { tlUI.vltFolder = fid; tlUI.trayLimit = TRAY_PAGE_SIZE; renderTierListsView(); },
  setVltCodex(cid) { tlUI.vltCodex = cid; tlUI.trayLimit = TRAY_PAGE_SIZE; renderTierListsView(); },
  setVltKind(k) { tlUI.vltKind = k; tlUI.trayLimit = TRAY_PAGE_SIZE; renderTierListsView(); },
  setVltLayer(ly) { tlUI.vltLayer = ly; tlUI.trayLimit = TRAY_PAGE_SIZE; renderTierListsView(); },

  // Selección Táctil y Colocación
  selectToken(e, tok) {
    e.stopPropagation();
    tlUI.selectedToken = tlUI.selectedToken === tok ? null : tok;
    renderTierListsView();
  },
  clearSelection() { tlUI.selectedToken = null; renderTierListsView(); },

  async placeTokenInRow(tok, rowId, beforeToken = null) {
    const tl = getActiveTierList();
    if (!tl || !tok) return;
    tl.rows.forEach((r) => {
      r.itemIds = (r.itemIds || []).filter((id) => id !== tok);
    });
    const targetRow = tl.rows.find((r) => r.id === rowId);
    if (targetRow) {
      if (beforeToken) {
        const idx = targetRow.itemIds.indexOf(beforeToken);
        if (idx >= 0) targetRow.itemIds.splice(idx, 0, tok);
        else targetRow.itemIds.push(tok);
      } else {
        targetRow.itemIds.push(tok);
      }
    }
    tlUI.selectedToken = null;
    await saveStateToDB();
    renderTierListsView();
  },

  async onRowTap(rowId) {
    if (!tlUI.selectedToken) return;
    await this.placeTokenInRow(tlUI.selectedToken, rowId);
  },

  async unrankToken(tok) {
    const tl = getActiveTierList();
    if (!tl) return;
    tl.rows.forEach((r) => {
      r.itemIds = (r.itemIds || []).filter((id) => id !== tok);
    });
    tlUI.selectedToken = null;
    await saveStateToDB();
    renderTierListsView();
  },

  async shiftSelected(delta) {
    const tl = getActiveTierList();
    const tok = tlUI.selectedToken;
    if (!tl || !tok) return;
    const row = tl.rows.find((r) => (r.itemIds || []).includes(tok));
    if (!row) return;
    const idx = row.itemIds.indexOf(tok);
    const to = idx + delta;
    if (idx < 0 || to < 0 || to >= row.itemIds.length) return;
    const [moved] = row.itemIds.splice(idx, 1);
    row.itemIds.splice(to, 0, moved);
    await saveStateToDB();
    renderTierListsView();
  },

  // Drag & Drop
  onCardDragStart(e, tok) {
    e.stopPropagation();
    tlUI.dragToken = tok;
    e.dataTransfer.setData('text/plain', tok);
  },
  async onDropToRow(e, rowId) {
    e.preventDefault();
    const tok = tlUI.dragToken || e.dataTransfer.getData('text/plain');
    tlUI.dragToken = null;
    if (!tok) return;
    await this.placeTokenInRow(tok, rowId);
  },
  async onDropOnCard(e, targetTok) {
    e.preventDefault();
    e.stopPropagation();
    const fromTok = tlUI.dragToken || e.dataTransfer.getData('text/plain');
    tlUI.dragToken = null;
    if (!fromTok || fromTok === targetTok) return;
    const tl = getActiveTierList();
    const targetRow = tl?.rows?.find((r) => (r.itemIds || []).includes(targetTok));
    if (!targetRow) return;
    await this.placeTokenInRow(fromTok, targetRow.id, targetTok);
  },
  async onDropToTray(e) {
    e.preventDefault();
    const tok = tlUI.dragToken || e.dataTransfer.getData('text/plain');
    tlUI.dragToken = null;
    if (!tok) return;
    await this.unrankToken(tok);
  },

  // Auto-clasificar visibles por nota ★
  async autoRankVisibleByRating() {
    const tl = getActiveTierList();
    if (!tl || !tl.rows.length) return;
    const placedSet = getPlacedTokensSet(tl);
    const pool = tlUI.traySource === 'vault'
      ? computeVaultTrayTokens(placedSet)
      : computeCatalogTrayTokens(placedSet);

    const rated = pool
      .map((tok) => ({ tok, disp: resolveTierItemDisplay(tok) }))
      .filter((x) => x.disp && x.disp.rating > 0)
      .sort((a, b) => b.disp.rating - a.disp.rating);

    if (!rated.length) {
      showToast('Las fichas visibles en la bandeja no tienen calificación ★ asignada aún.', 'info');
      return;
    }

    const rowCount = tl.rows.length;
    rated.forEach(({ tok, disp }) => {
      const r = disp.rating;
      let idx = 0;
      if (r >= 9.0) idx = 0;
      else if (r >= 7.5) idx = Math.min(1, rowCount - 1);
      else if (r >= 6.0) idx = Math.min(2, rowCount - 1);
      else if (r >= 4.0) idx = Math.min(3, rowCount - 1);
      else idx = rowCount - 1;
      tl.rows[idx].itemIds.push(tok);
    });

    await saveStateToDB();
    renderTierListsView();
    showToast(`${rated.length} ficha(s) clasificadas según su nota`);
  },

  // Imágenes Personalizadas
  async uploadCustomImages(event) {
    const files = Array.from(event.target.files || []);
    if (!files.length) return;
    ensureTierSettings();
    showToast(`Subiendo ${files.length} imagen(es)...`, 'info');
    for (const f of files) {
      const b64 = await compressImageFile(f, 480, 0.82);
      const cleanName = f.name.replace(/\.[^/.]+$/, '');
      appState.settings.tierCustomImages.unshift({
        id: `custom::${uid('cimg')}`,
        name: cleanName,
        coverData: b64,
        showLabel: false
      });
    }
    await saveStateToDB();
    renderTierListsView();
    showToast('Imágenes listas en la bandeja');
  },

  // Gestión de Filas, Grupos y Listas
  openModal(type) {
    const tl = getActiveTierList();
    if (type === 'newGroup') {
      tlUI.modal = { type: 'newGroup' };
    } else if (type === 'editList' && tl) {
      tlUI.modal = { type: 'editList', name: tl.name, group: tl.group };
    } else {
      tlUI.modal = {
        type: 'newList',
        name: '',
        group: tlUI.activeGroup !== 'all' ? tlUI.activeGroup : (appState.settings.tierGroups[0] || 'General')
      };
    }
    renderTierModalDOM();
  },

  async saveNewGroup() {
    const raw = (document.getElementById('mv-tl-grp-inp')?.value || '').trim();
    if (!raw) return;
    if (!appState.settings.tierGroups.includes(raw)) {
      appState.settings.tierGroups.push(raw);
    }
    tlUI.activeGroup = raw;
    closeTierSubModals();
    await saveStateToDB();
    renderTierListsView();
  },

  async saveListModal() {
    const md = tlUI.modal;
    const name = (document.getElementById('mv-tl-list-name')?.value || '').trim();
    const grp = document.getElementById('mv-tl-list-grp')?.value || 'General';
    if (!md || !name) return;

    if (md.type === 'editList') {
      const tl = getActiveTierList();
      if (tl) { tl.name = name; tl.group = grp; }
    } else {
      const created = {
        id: uid('tl'),
        name,
        group: grp,
        rows: makeDefaultTierRows()
      };
      appState.tierLists.unshift(created);
      tlUI.activeListId = created.id;
    }

    if (tlUI.activeGroup !== 'all') tlUI.activeGroup = grp;
    closeTierSubModals();
    await saveStateToDB();
    renderTierListsView();
  },

  deleteList() {
    const tl = getActiveTierList();
    if (!tl || appState.tierLists.length <= 1) return;
    openConfirmModal({
      title: `Eliminar "${tl.name}"`,
      message: 'Se borrará este tablero de Tier List. Tus obras y entradas de La Bóveda siguen intactas.',
      confirmLabel: 'Eliminar',
      onConfirm: async () => {
        appState.tierLists = appState.tierLists.filter((x) => x.id !== tl.id);
        tlUI.activeListId = appState.tierLists[0]?.id || null;
        await saveStateToDB();
        renderTierListsView();
      }
    });
  },

  clearBoard() {
    const tl = getActiveTierList();
    if (!tl) return;
    openConfirmModal({
      title: '¿Vaciar filas de esta Tier List?',
      message: 'Todas las fichas colocadas volverán a la bandeja inferior.',
      confirmLabel: 'Vaciar filas',
      onConfirm: async () => {
        tl.rows.forEach((r) => { r.itemIds = []; });
        tlUI.selectedToken = null;
        await saveStateToDB();
        renderTierListsView();
      }
    });
  },

  async addRow() {
    const tl = getActiveTierList();
    if (!tl) return;
    tl.rows.push({
      id: uid('row'),
      label: 'E',
      color: PRESET_COLORS[tl.rows.length % PRESET_COLORS.length],
      itemIds: []
    });
    await saveStateToDB();
    renderTierListsView();
  },

  async moveRow(rowId, delta) {
    const tl = getActiveTierList();
    if (!tl) return;
    const idx = tl.rows.findIndex((r) => r.id === rowId);
    const to = idx + delta;
    if (idx < 0 || to < 0 || to >= tl.rows.length) return;
    const [moved] = tl.rows.splice(idx, 1);
    tl.rows.splice(to, 0, moved);
    await saveStateToDB();
    renderTierListsView();
  },

  openRowEdit(rowId) {
    const tl = getActiveTierList();
    const row = tl?.rows?.find((r) => r.id === rowId);
    if (!row) return;
    tlUI.modal = { type: 'rowEdit', rowId: row.id, label: row.label, color: row.color };
    renderTierModalDOM();
  },
  pickRowColor(col) {
    if (!tlUI.modal) return;
    const inp = document.getElementById('mv-tl-row-lbl');
    if (inp) tlUI.modal.label = inp.value;
    tlUI.modal.color = col;
    renderTierModalDOM();
  },
  async saveRowEdit() {
    const md = tlUI.modal;
    const tl = getActiveTierList();
    const row = tl?.rows?.find((r) => r.id === md?.rowId);
    const lbl = (document.getElementById('mv-tl-row-lbl')?.value || '').trim();
    if (row && lbl) {
      row.label = lbl;
      row.color = md.color || row.color;
    }
    closeTierSubModals();
    await saveStateToDB();
    renderTierListsView();
  },
  async deleteRow(rowId) {
    const tl = getActiveTierList();
    if (!tl || tl.rows.length <= 1) {
      showToast('La Tier List debe conservar al menos una fila.', 'info');
      return;
    }
    tl.rows = tl.rows.filter((r) => r.id !== rowId);
    closeTierSubModals();
    await saveStateToDB();
    renderTierListsView();
  },

  // Puente desde Franquicias -> Crear Tier List prefiltrada
  async createFromFranchise(frId) {
    const fr = (appState.settings?.franchiseHubV3?.list || []).find((f) => f.id === frId);
    if (!fr) return;
    ensureTierSettings();
    if (!appState.settings.tierGroups.includes('Franquicias')) {
      appState.settings.tierGroups.push('Franquicias');
    }
    const created = {
      id: uid('tl'),
      name: fr.name,
      group: 'Franquicias',
      rows: makeDefaultTierRows()
    };
    appState.tierLists.unshift(created);
    tlUI.activeGroup = 'Franquicias';
    tlUI.activeListId = created.id;
    tlUI.traySource = 'catalog';
    tlUI.catFranchise = fr.id;
    tlUI.vltFranchise = fr.id;
    tlUI.vltWork = 'all';

    await saveStateToDB();
    window.App?.switchTab?.('tierlists', false);
    showToast(`Tier List creada para "${fr.name}"`);
  },

  // Exportar Tablero a PNG de Alta Resolución
  async exportPNG() {
    const tl = getActiveTierList();
    if (!tl) return;
    showToast('Generando imagen PNG de la Tier List...', 'info');

    const canvasW = 1120;
    const labelW = 120;
    const cardW = 104;
    const cardH = 156;
    const gap = 10;
    const pad = 14;
    const usableW = canvasW - 80 - labelW - pad * 2;
    const colsPerRow = Math.max(1, Math.floor((usableW + gap) / (cardW + gap)));

    const rowLayouts = tl.rows.map((r) => {
      const disps = (r.itemIds || []).map((tok) => resolveTierItemDisplay(tok)).filter(Boolean);
      const lines = Math.max(1, Math.ceil(disps.length / colsPerRow));
      const height = lines * cardH + (lines - 1) * gap + pad * 2;
      return { row: r, disps, height };
    });

    const headerH = 96;
    const totalRowsH = rowLayouts.reduce((acc, rl) => acc + rl.height + 4, 0);
    const canvasH = headerH + totalRowsH + 40;

    const canvas = document.createElement('canvas');
    canvas.width = canvasW;
    canvas.height = canvasH;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#14181c';
    ctx.fillRect(0, 0, canvasW, canvasH);

    ctx.fillStyle = '#40bcf4';
    ctx.font = '800 16px Inter, sans-serif';
    ctx.fillText(`MEDIAVAULT · TIER LIST (${(tl.group || 'General').toUpperCase()})`, 40, 38);
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 30px Inter, sans-serif';
    ctx.fillText(tl.name, 40, 74);

    let curY = headerH;
    for (const rl of rowLayouts) {
      const x0 = 40;
      const rowW = canvasW - 80;

      ctx.fillStyle = '#181e26';
      ctx.fillRect(x0, curY, rowW, rl.height);

      ctx.fillStyle = rl.row.color || '#ff5252';
      ctx.fillRect(x0, curY, labelW, rl.height);

      ctx.fillStyle = '#000000';
      ctx.font = '900 24px Inter, sans-serif';
      ctx.textAlign = 'center';
      const shortLbl = rl.row.label.length > 9 ? rl.row.label.slice(0, 8) + '…' : rl.row.label;
      ctx.fillText(shortLbl, x0 + labelW / 2, curY + rl.height / 2 + 8);
      ctx.textAlign = 'left';

      for (let i = 0; i < rl.disps.length; i++) {
        const d = rl.disps[i];
        const col = i % colsPerRow;
        const line = Math.floor(i / colsPerRow);
        const cx = x0 + labelW + pad + col * (cardW + gap);
        const cy = curY + pad + line * (cardH + gap);

        ctx.fillStyle = '#101419';
        ctx.fillRect(cx, cy, cardW, cardH);

        if (d.coverData) {
          const img = await loadCanvasImage(d.coverData);
          drawCoverFit(ctx, img, cx, cy, cardW, cardH);
        }

        if (d.sourceType === 'vault' || d.showOverlayLabel || tlUI.showLabelsOnBoard) {
          ctx.fillStyle = 'rgba(0,0,0,0.78)';
          ctx.fillRect(cx, cy + cardH - 34, cardW, 34);
          ctx.fillStyle = '#ffffff';
          ctx.font = '700 11px Inter, sans-serif';
          ctx.textAlign = 'center';
          const lbl = d.shortLabel.length > 15 ? d.shortLabel.slice(0, 14) + '…' : d.shortLabel;
          ctx.fillText(lbl, cx + cardW / 2, cy + cardH - 13);
          ctx.textAlign = 'left';
        }
      }

      curY += rl.height + 4;
    }

    const link = document.createElement('a');
    link.download = `tierlist_${tl.name}`.toLowerCase().replace(/[^a-z0-9]+/g, '_') + '.png';
    link.href = canvas.toDataURL('image/png');
    link.click();
    showToast('Tier List descargada en PNG');
  }
};

window.TierListsModule = TierListsModule;
