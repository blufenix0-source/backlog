import {
  FORMATS,
  STATUS_MAP,
  PRESET_COLORS,
  VAULT_KINDS
} from '../core/config.js';
import {
  appState,
  makeDefaultTierRows,
  getWorkById,
  ensureVaultStore,
  getVaultKindMeta,
  getEffectiveWorkIdsForEntity,
  getEffectiveFranchiseIdsForEntity,
  resolveTierItemDisplay
} from '../core/state.js';
import { saveStateToDB } from '../core/db.js';
import {
  esc,
  uid,
  cleanYear,
  compressImageFile,
  loadCanvasImage,
  drawCoverFit,
  showToast,
  openConfirmModal
} from '../core/utils.js';

const TRAY_PAGE_SIZE = 72;

const tlState = {
  activeGroup: 'all',
  activeTierId: null,
  selectedToken: null,
  draggedToken: null,

  // Bandeja inferior: 'catalog' | 'vault' | 'custom'
  traySource: 'catalog',
  trayLimit: TRAY_PAGE_SIZE,

  // Filtros de Mi Catálogo (Obras)
  catFormat: 'all',
  catFranchise: 'all',
  catStatus: 'all',
  catYear: 'all',
  catSearch: '',

  // Embudo de 3 pasos para La Bóveda
  vltOriginMode: 'work',      // 'franchise' | 'work' | 'folder' | 'codex' | 'all'
  vltFranchiseId: '',
  vltWorkId: '',
  vltFolderId: '',
  vltCodexId: '',
  vltKind: 'all',             // 'all' | 'character' | 'bestiary' | 'mecha' | 'weapon' | 'system' | 'ability'
  vltLayer: 'master',         // 'master' | 'ver' | 'form' | 'tech'
  vltSearch: '',

  // Sub-modal activo
  subModal: null
};

function ensureTierSettings() {
  if (!Array.isArray(appState.tierLists) || appState.tierLists.length === 0) {
    appState.tierLists = [{
      id: 'tier_default_1',
      name: 'Principal',
      group: 'General',
      rows: makeDefaultTierRows()
    }];
  }
  if (!Array.isArray(appState.settings.tierGroups) || appState.settings.tierGroups.length === 0) {
    appState.settings.tierGroups = ['General'];
  }
  if (!Array.isArray(appState.settings.tierCustomImages)) {
    appState.settings.tierCustomImages = [];
  }
  if (!appState.settings.tierPosterSize) {
    appState.settings.tierPosterSize = 'compact';
  }
}

function getActiveBoard() {
  ensureTierSettings();
  const list = appState.tierLists;
  let board = list.find((t) => t.id === tlState.activeTierId);
  if (!board) {
    const inGroup = tlState.activeGroup === 'all'
      ? list
      : list.filter((t) => t.group === tlState.activeGroup);
    board = inGroup[0] || list[0];
    if (board) tlState.activeTierId = board.id;
  }
  return board || null;
}

function getPlacedTokensSet(board) {
  const set = new Set();
  (board?.rows || []).forEach((r) => {
    (r.itemIds || []).forEach((id) => set.add(String(id)));
  });
  return set;
}

function removeTokenFromBoard(board, token) {
  if (!board) return;
  const str = String(token);
  (board.rows || []).forEach((r) => {
    r.itemIds = (r.itemIds || []).filter((id) => String(id) !== str);
  });
}

function getPosterSizeClasses() {
  const sz = appState.settings?.tierPosterSize || 'compact';
  if (sz === 'large') return 'w-[84px] sm:w-[96px]';
  if (sz === 'normal') return 'w-[72px] sm:w-[82px]';
  return 'w-[60px] sm:w-[68px]';
}

function getDescendantFolderIds(rootId, folders) {
  const set = new Set([rootId]);
  let changed = true;
  while (changed) {
    changed = false;
    folders.forEach((f) => {
      if (f.parentId && set.has(f.parentId) && !set.has(f.id)) {
        set.add(f.id);
        changed = true;
      }
    });
  }
  return set;
}

function buildFolderLabel(folder, allFolders) {
  const parts = [folder.name];
  let curr = folder;
  let guard = 0;
  while (curr.parentId && guard < 20) {
    const p = allFolders.find((x) => x.id === curr.parentId);
    if (!p) break;
    parts.unshift(p.name);
    curr = p;
    guard++;
  }
  return parts.join(' / ');
}

/**
 * Inicializa valores válidos para el embudo de La Bóveda (evita selectores muertos o listas vacías).
 */
function syncSmartVaultDefaults(board) {
  const vStore = ensureVaultStore();
  const franchises = appState.settings?.franchiseHubV3?.list || [];

  // Contar obras con entradas en La Bóveda
  const workCounts = new Map();
  vStore.entities.forEach((ent) => {
    getEffectiveWorkIdsForEntity(ent).forEach((wid) => {
      workCounts.set(wid, (workCounts.get(wid) || 0) + 1);
    });
  });
  const worksWithVault = (appState.items || []).filter((w) => workCounts.has(w.id));

  // Intentar empatar con el nombre o grupo de la Tier List si aún no hay selección válida
  if (tlState.vltOriginMode === 'franchise' && !franchises.some((f) => f.id === tlState.vltFranchiseId)) {
    const matchFr = board
      ? franchises.find((f) =>
          f.name.toLowerCase() === (board.group || '').toLowerCase() ||
          f.name.toLowerCase() === (board.name || '').toLowerCase()
        )
      : null;
    tlState.vltFranchiseId = matchFr?.id || franchises[0]?.id || '';
    if (!tlState.vltFranchiseId) tlState.vltOriginMode = worksWithVault.length ? 'work' : 'all';
  }

  if (tlState.vltOriginMode === 'work' && !worksWithVault.some((w) => w.id === tlState.vltWorkId)) {
    const matchWork = board
      ? worksWithVault.find((w) => w.title.toLowerCase() === (board.name || '').toLowerCase())
      : null;
    tlState.vltWorkId = matchWork?.id || worksWithVault[0]?.id || '';
    if (!tlState.vltWorkId && franchises.length) {
      tlState.vltOriginMode = 'franchise';
      tlState.vltFranchiseId = franchises[0].id;
    }
  }

  if (tlState.vltOriginMode === 'folder' && !vStore.folders.some((f) => f.id === tlState.vltFolderId)) {
    tlState.vltFolderId = vStore.folders[0]?.id || '';
  }

  if (tlState.vltOriginMode === 'codex' && !vStore.codex.some((c) => c.id === tlState.vltCodexId)) {
    tlState.vltCodexId = vStore.codex[0]?.id || '';
  }
}

export function closeTierSubModals() {
  tlState.subModal = null;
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

  const board = getActiveBoard();
  if (!board) return;

  // Limpiar tokens huérfanos que ya no existan
  (board.rows || []).forEach((r) => {
    r.itemIds = (r.itemIds || []).filter((tok) => Boolean(resolveTierItemDisplay(tok)));
  });

  if (tlState.selectedToken && !resolveTierItemDisplay(tlState.selectedToken)) {
    tlState.selectedToken = null;
  }

  syncSmartVaultDefaults(board);

  const groups = appState.settings.tierGroups;
  const visibleBoards = tlState.activeGroup === 'all'
    ? appState.tierLists
    : appState.tierLists.filter((t) => t.group === tlState.activeGroup);

  const placedSet = getPlacedTokensSet(board);
  const selectedDisp = tlState.selectedToken ? resolveTierItemDisplay(tlState.selectedToken) : null;
  const sizeCls = getPosterSizeClasses();

  host.innerHTML = `
    <div class="space-y-4 w-full">
      <!-- Cabecera: Grupos y Selector de Tier Lists -->
      <div class="bg-[#181e25] rounded-2xl border border-white/[0.08] p-3.5 sm:p-4 space-y-3 shadow-lg">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-1.5 overflow-x-auto mv-no-scrollbar">
            <button type="button" onclick="TierListsModule.setGroup('all')"
                    class="flex-shrink-0 px-3 py-1.5 rounded-xl text-xs font-extrabold transition-colors ${
                      tlState.activeGroup === 'all' ? 'bg-lb-blue text-black' : 'bg-[#101419] text-[#9ab] hover:text-white'
                    }">
              Todas (${appState.tierLists.length})
            </button>
            ${groups.map((g) => {
              const cnt = appState.tierLists.filter((t) => t.group === g).length;
              const isAct = tlState.activeGroup === g;
              return `
                <button type="button" onclick="TierListsModule.setGroup('${esc(g)}')"
                        class="flex-shrink-0 px-3 py-1.5 rounded-xl text-xs font-bold transition-colors ${
                          isAct ? 'bg-lb-blue text-black font-extrabold' : 'bg-[#101419] text-[#9ab] hover:text-white'
                        }">
                  ${esc(g)} <span class="opacity-70 mv-tabular">(${cnt})</span>
                </button>
              `;
            }).join('')}
            <button type="button" onclick="TierListsModule.openGroupModal()"
                    title="Nueva categoría de Tier Lists"
                    class="flex-shrink-0 px-2.5 py-1.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.12] text-xs font-bold text-[#9ab] hover:text-white">
              + Grupo
            </button>
          </div>

          <div class="flex flex-wrap items-center gap-1.5">
            <button type="button" onclick="TierListsModule.openBoardModal('create')"
                    class="h-8 px-3 rounded-xl bg-[#00e054] hover:bg-[#00c84b] text-black text-xs font-extrabold flex items-center gap-1.5 shadow">
              <i class="fa-solid fa-plus"></i><span>Nueva Tier List</span>
            </button>
            <button type="button" onclick="TierListsModule.exportPNG()"
                    class="h-8 px-3 rounded-xl bg-lb-blue hover:opacity-95 text-black text-xs font-extrabold flex items-center gap-1.5 shadow">
              <i class="fa-solid fa-download"></i><span>PNG</span>
            </button>
          </div>
        </div>

        <!-- Píldoras de Tableros en el Grupo + Acciones del Tablero Activo -->
        <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/[0.06]">
          <div class="flex items-center gap-1.5 overflow-x-auto mv-no-scrollbar">
            ${visibleBoards.map((tb) => {
              const isAct = tb.id === board.id;
              return `
                <button type="button" onclick="TierListsModule.selectBoard('${tb.id}')"
                        class="flex-shrink-0 px-3 py-1.5 rounded-xl text-xs font-bold border transition-all ${
                          isAct
                            ? 'bg-[#252f3b] text-white border-lb-blue/60 shadow'
                            : 'bg-[#12161c] text-[#8c9baa] hover:text-white border-white/[0.06]'
                        }">
                  ${esc(tb.name)}
                </button>
              `;
            }).join('')}
          </div>

          <div class="flex flex-wrap items-center gap-1.5">
            <!-- Tamaño de fichas -->
            <div class="inline-flex bg-[#101419] p-0.5 rounded-lg border border-white/[0.08] text-[10.5px]">
              ${[
                { id: 'compact', label: 'S' },
                { id: 'normal',  label: 'M' },
                { id: 'large',   label: 'L' }
              ].map((sz) => `
                <button type="button" onclick="TierListsModule.setPosterSize('${sz.id}')"
                        class="px-2 py-1 rounded font-black ${
                          appState.settings.tierPosterSize === sz.id ? 'bg-[#262f3a] text-white' : 'text-[#7c8a99] hover:text-white'
                        }">${sz.label}</button>
              `).join('')}
            </div>

            <button type="button" onclick="TierListsModule.addRow()"
                    class="h-7 px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-white text-[11px] font-bold">
              + Fila
            </button>
            <button type="button" onclick="TierListsModule.openBoardModal('edit')"
                    title="Renombrar o mover de grupo"
                    class="h-7 px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-[#cbd5e1] text-[11px] font-bold">
              <i class="fa-solid fa-pen"></i>
            </button>
            <button type="button" onclick="TierListsModule.duplicateBoard()"
                    title="Duplicar Tier List"
                    class="h-7 px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-[#cbd5e1] text-[11px] font-bold">
              <i class="fa-regular fa-copy"></i>
            </button>
            <button type="button" onclick="TierListsModule.clearAllRows()"
                    title="Devolver todas las fichas a la bandeja"
                    class="h-7 px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-[#9ab] hover:text-white text-[11px] font-bold">
              Vaciar
            </button>
            ${appState.tierLists.length > 1 ? `
              <button type="button" onclick="TierListsModule.deleteBoard()"
                      title="Eliminar Tier List"
                      class="h-7 px-2.5 rounded-lg bg-red-500/15 hover:bg-red-500/30 text-red-300 text-[11px] font-bold">
                <i class="fa-solid fa-trash-can"></i>
              </button>
            ` : ''}
          </div>
        </div>
      </div>

      <!-- Barra Flotante / Inline de Selección Rápida (Móvil + Escritorio) -->
      ${selectedDisp ? renderSelectionActionBarHTML(board, selectedDisp, placedSet.has(selectedDisp.id)) : ''}

      <!-- TABLERO DE FILAS TIER -->
      <div class="rounded-2xl overflow-hidden border border-white/10 bg-[#101418] divide-y divide-white/[0.08] shadow-xl">
        ${(board.rows || []).map((row, rIdx) => {
          const rowTokens = row.itemIds || [];
          return `
            <div class="flex min-h-[96px] bg-[#161b22]">
              <!-- Etiqueta de Fila (Toca para soltar ficha seleccionada o engranaje para editar) -->
              <div onclick="TierListsModule.onRowAreaTap('${row.id}')"
                   style="background:${row.color || '#ff9f43'}"
                   class="w-16 sm:w-24 flex-shrink-0 p-1.5 flex flex-col items-center justify-between text-black select-none cursor-pointer relative group">
                <div class="w-full flex items-center justify-between opacity-70 group-hover:opacity-100 text-[10px]">
                  <button type="button" onclick="event.stopPropagation(); TierListsModule.openRowModal('${row.id}')"
                          title="Editar nombre o color de fila"
                          class="w-5 h-5 rounded bg-black/15 hover:bg-black/30 flex items-center justify-center">
                    <i class="fa-solid fa-gear text-[9px]"></i>
                  </button>
                  <div class="flex flex-col">
                    ${rIdx > 0 ? `<button type="button" onclick="event.stopPropagation(); TierListsModule.moveRow('${row.id}', -1)" class="leading-none hover:scale-125">▲</button>` : ''}
                    ${rIdx < board.rows.length - 1 ? `<button type="button" onclick="event.stopPropagation(); TierListsModule.moveRow('${row.id}', 1)" class="leading-none hover:scale-125">▼</button>` : ''}
                  </div>
                </div>

                <span class="font-black text-sm sm:text-base text-center leading-tight break-words px-0.5 my-auto">
                  ${esc(row.label)}
                </span>

                <span class="text-[9px] font-extrabold opacity-65 mv-tabular">${rowTokens.length}</span>
              </div>

              <!-- Zona de Fichas de la Fila -->
              <div onclick="TierListsModule.onRowAreaTap('${row.id}')"
                   ondragover="event.preventDefault()"
                   ondrop="TierListsModule.onDropToRow(event, '${row.id}')"
                   class="flex-1 p-2 flex flex-wrap items-center gap-2 min-h-[96px] hover:bg-white/[0.015] transition-colors">
                ${rowTokens.map((tok) => renderTierCardHTML(tok, sizeCls, true)).join('')}
              </div>
            </div>
          `;
        }).join('')}
      </div>

      <!-- BANDEJA INFERIOR DE 3 FUENTES (OBRAS | LA BÓVEDA | IMÁGENES) -->
      ${renderTraySectionHTML(board, placedSet, sizeCls)}
    </div>
  `;
}

function renderSelectionActionBarHTML(board, disp, isOnBoard) {
  return `
    <div class="sticky top-[58px] z-30 bg-[#1a222d]/95 backdrop-blur-md border border-[#00e054]/60 rounded-2xl p-2.5 shadow-2xl flex flex-wrap items-center justify-between gap-2">
      <div class="flex items-center gap-2.5 min-w-0">
        ${disp.coverData ? `<img src="${disp.coverData}" class="w-8 h-11 rounded object-cover border border-white/20 flex-shrink-0" />` : ''}
        <div class="min-w-0">
          <div class="text-xs font-extrabold text-white truncate max-w-[200px] sm:max-w-[300px]">${esc(disp.title)}</div>
          <div class="text-[10px] text-[#00e054] font-bold">Toca cualquier fila para colocarla</div>
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-1">
        ${isOnBoard ? `
          <button type="button" onclick="TierListsModule.stepSelectedInRow(-1)"
                  class="w-7 h-7 rounded-lg bg-white/[0.08] hover:bg-white/[0.16] text-white text-xs font-black">◀</button>
          <button type="button" onclick="TierListsModule.stepSelectedInRow(1)"
                  class="w-7 h-7 rounded-lg bg-white/[0.08] hover:bg-white/[0.16] text-white text-xs font-black mr-1">▶</button>
        ` : ''}

        ${(board.rows || []).map((r) => `
          <button type="button" onclick="TierListsModule.assignTokenToRow('${esc(disp.id)}', '${r.id}')"
                  style="background:${r.color}"
                  class="h-7 px-2.5 rounded-lg text-black font-black text-xs shadow hover:opacity-90">
            ${esc(r.label)}
          </button>
        `).join('')}

        ${isOnBoard ? `
          <button type="button" onclick="TierListsModule.returnTokenToTray('${esc(disp.id)}')"
                  class="h-7 px-2.5 rounded-lg bg-[#2a3441] hover:bg-[#354152] text-white text-[11px] font-bold">
            Bandeja
          </button>
        ` : ''}

        ${disp.sourceType === 'vault' ? `
          <button type="button" onclick="TierListsModule.openSourceFicha('${esc(disp.id)}')"
                  title="Abrir Perfil Maestro en La Bóveda"
                  class="h-7 px-2 rounded-lg bg-[#feca57]/20 text-[#feca57] text-[11px] font-bold">
            <i class="fa-solid fa-up-right-from-square"></i>
          </button>
        ` : disp.sourceType === 'work' ? `
          <button type="button" onclick="TierListsModule.openSourceFicha('${esc(disp.id)}')"
                  title="Abrir Ficha de Obra"
                  class="h-7 px-2 rounded-lg bg-white/[0.08] text-white text-[11px] font-bold">
            <i class="fa-solid fa-sliders"></i>
          </button>
        ` : ''}

        <button type="button" onclick="TierListsModule.clearSelection()"
                class="w-7 h-7 rounded-lg text-[#9ab] hover:text-white text-xs">✕</button>
      </div>
    </div>
  `;
}

function renderTierCardHTML(token, sizeCls, inRow = false) {
  const disp = resolveTierItemDisplay(token);
  if (!disp) return '';
  const isSel = tlState.selectedToken === disp.id;

  return `
    <div draggable="true"
         ondragstart="TierListsModule.onCardDragStart(event, '${esc(disp.id)}')"
         ondragover="event.preventDefault(); ${inRow ? 'event.stopPropagation();' : ''}"
         ${inRow ? `ondrop="TierListsModule.onDropOnCard(event, '${esc(disp.id)}')"` : ''}
         onclick="TierListsModule.onCardTap(event, '${esc(disp.id)}')"
         title="${esc(disp.title)}"
         class="relative ${sizeCls} aspect-[2/3] rounded-lg overflow-hidden bg-[#1e252f] border ${
           isSel ? 'border-[#00e054] ring-2 ring-[#00e054]/45 scale-105 z-10' : 'border-white/20 hover:border-white/50'
         } shadow-md cursor-pointer flex-shrink-0 select-none transition-transform">
      ${disp.coverData
        ? `<img src="${disp.coverData}" alt="${esc(disp.title)}" loading="lazy" decoding="async"
                class="w-full h-full object-cover pointer-events-none ${disp.inheritedCover ? 'opacity-85' : ''}" />`
        : `<div class="w-full h-full flex items-center justify-center p-1 text-center text-[10px] font-extrabold text-white" style="background:${disp.accent}22">
             ${esc(disp.shortLabel)}
           </div>`
      }

      ${disp.sourceType === 'vault' && disp.subBadge ? `
        <span class="absolute top-1 left-1 px-1 py-[1px] rounded bg-black/85 text-[8px] font-black uppercase truncate max-w-[90%] pointer-events-none"
              style="color:${disp.accent}">
          ${esc(disp.subBadge)}
        </span>
      ` : ''}

      ${disp.showOverlayLabel ? `
        <div class="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black via-black/90 to-transparent pt-4 pb-1 px-1 pointer-events-none">
          <div class="text-[9px] font-extrabold text-white text-center leading-tight line-clamp-2 drop-shadow">
            ${esc(disp.shortLabel)}
          </div>
        </div>
      ` : ''}
    </div>
  `;
}

/* --------------------------------------------------------------------------
 * BANDEJA INFERIOR: 3 FUENTES CON EMBUDO DE 3 PASOS PARA LA BÓVEDA
 * -------------------------------------------------------------------------- */
function computeCatalogTrayTokens(placedSet) {
  let items = appState.items || [];

  if (tlState.catFormat !== 'all') {
    items = items.filter((i) => i.format === tlState.catFormat);
  }
  if (tlState.catFranchise !== 'all') {
    const fr = (appState.settings?.franchiseHubV3?.list || []).find((f) => f.id === tlState.catFranchise);
    const idSet = new Set((fr?.entries || []).map((e) => e.itemId));
    items = items.filter((i) => idSet.has(i.id));
  }
  if (tlState.catStatus !== 'all') {
    items = items.filter((i) => i.status === tlState.catStatus);
  }
  if (tlState.catYear !== 'all') {
    items = items.filter((i) => cleanYear(i.gotyYear) === tlState.catYear);
  }
  const q = tlState.catSearch.trim().toLowerCase();
  if (q) {
    items = items.filter((i) => `${i.title || ''} ${i.platform || ''} ${i.version || ''}`.toLowerCase().includes(q));
  }

  return items.map((i) => i.id).filter((id) => !placedSet.has(id));
}

function computeVaultOriginPool() {
  const vStore = ensureVaultStore();
  let list = vStore.entities || [];

  if (tlState.vltOriginMode === 'franchise') {
    if (!tlState.vltFranchiseId) return [];
    list = list.filter((ent) => getEffectiveFranchiseIdsForEntity(ent).includes(tlState.vltFranchiseId));
    if (tlState.vltWorkId) {
      list = list.filter((ent) => getEffectiveWorkIdsForEntity(ent).includes(tlState.vltWorkId));
    }
  } else if (tlState.vltOriginMode === 'work') {
    if (!tlState.vltWorkId) return [];
    list = list.filter((ent) => getEffectiveWorkIdsForEntity(ent).includes(tlState.vltWorkId));
  } else if (tlState.vltOriginMode === 'folder') {
    if (!tlState.vltFolderId) return [];
    const subSet = getDescendantFolderIds(tlState.vltFolderId, vStore.folders);
    list = list.filter((ent) => ent.folderId && subSet.has(ent.folderId));
  } else if (tlState.vltOriginMode === 'codex') {
    if (!tlState.vltCodexId) return [];
    list = list.filter((ent) => (ent.codexIds || []).includes(tlState.vltCodexId));
  }

  return list;
}

function computeVaultTrayTokens(originPool, placedSet) {
  let entities = originPool;
  if (tlState.vltKind !== 'all') {
    entities = entities.filter((e) => e.kind === tlState.vltKind);
  }

  const activeWorkFilter = (tlState.vltOriginMode === 'work' || (tlState.vltOriginMode === 'franchise' && tlState.vltWorkId))
    ? tlState.vltWorkId
    : '';

  const tokens = [];
  const layer = tlState.vltLayer;

  entities.forEach((ent) => {
    if (layer === 'master') {
      tokens.push(`vlt::master::${ent.id}`);
    } else if (layer === 'ver') {
      (ent.versions || []).forEach((ver) => {
        if (activeWorkFilter && (ver.workIds || []).length > 0 && !ver.workIds.includes(activeWorkFilter)) {
          return;
        }
        tokens.push(`vlt::ver::${ent.id}::${ver.id}`);
      });
    } else if (layer === 'form') {
      (ent.versions || []).forEach((ver) => {
        if (activeWorkFilter && (ver.workIds || []).length > 0 && !ver.workIds.includes(activeWorkFilter)) {
          return;
        }
        (ver.forms || []).forEach((fm) => {
          tokens.push(`vlt::form::${ent.id}::${ver.id}::${fm.id}`);
        });
      });
    } else if (layer === 'tech') {
      (ent.techniques || []).forEach((tc) => {
        tokens.push(`vlt::tech::${ent.id}::${tc.id}`);
      });
    }
  });

  const q = tlState.vltSearch.trim().toLowerCase();
  return tokens.filter((tok) => {
    if (placedSet.has(tok)) return false;
    if (!q) return true;
    const d = resolveTierItemDisplay(tok);
    return Boolean(d && `${d.title} ${d.subBadge || ''}`.toLowerCase().includes(q));
  });
}

function renderTraySectionHTML(board, placedSet, sizeCls) {
  const vStore = ensureVaultStore();
  const customImages = appState.settings.tierCustomImages || [];

  let unplacedTokens = [];
  let controlsHTML = '';

  if (tlState.traySource === 'catalog') {
    const franchises = appState.settings?.franchiseHubV3?.list || [];
    const years = Array.from(new Set((appState.items || []).map((i) => cleanYear(i.gotyYear)).filter(Boolean)))
      .sort((a, b) => Number(b) - Number(a));

    unplacedTokens = computeCatalogTrayTokens(placedSet);

    controlsHTML = `
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2">
        <div class="lg:col-span-4 relative">
          <input id="mv-tl-cat-q" type="text" value="${esc(tlState.catSearch)}"
                 oninput="TierListsModule.setCatSearch(this.value)"
                 placeholder="Buscar obra en tu catálogo..."
                 class="w-full h-8 pl-8 pr-3 rounded-xl bg-[#101419] border border-white/10 text-white text-xs focus:outline-none focus:border-lb-blue" />
          <i class="fa-solid fa-magnifying-glass absolute left-2.5 top-2 text-[#6e7d8c] text-xs"></i>
        </div>
        <div class="lg:col-span-2">
          <select onchange="TierListsModule.setCatFilter('catFormat', this.value)"
                  class="w-full h-8 px-2 rounded-xl bg-[#101419] border border-white/10 text-white text-xs font-bold">
            <option value="all">Todos los formatos</option>
            ${FORMATS.map((f) => `<option value="${f.id}" ${tlState.catFormat === f.id ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}
          </select>
        </div>
        <div class="lg:col-span-3">
          <select onchange="TierListsModule.setCatFilter('catFranchise', this.value)"
                  class="w-full h-8 px-2 rounded-xl bg-[#101419] border border-white/10 text-white text-xs font-bold">
            <option value="all">Todas las franquicias</option>
            ${franchises.map((fr) => `<option value="${fr.id}" ${tlState.catFranchise === fr.id ? 'selected' : ''}>Saga: ${esc(fr.name)}</option>`).join('')}
          </select>
        </div>
        <div class="lg:col-span-3 flex gap-1.5">
          <select onchange="TierListsModule.setCatFilter('catStatus', this.value)"
                  class="w-1/2 h-8 px-2 rounded-xl bg-[#101419] border border-white/10 text-white text-xs font-semibold">
            ${Object.entries(STATUS_MAP).map(([k, cfg]) => `<option value="${k}" ${tlState.catStatus === k ? 'selected' : ''}>${esc(cfg.label)}</option>`).join('')}
          </select>
          <select onchange="TierListsModule.setCatFilter('catYear', this.value)"
                  class="w-1/2 h-8 px-2 rounded-xl bg-[#101419] border border-white/10 text-white text-xs font-semibold">
            <option value="all">Año</option>
            ${years.map((y) => `<option value="${y}" ${tlState.catYear === y ? 'selected' : ''}>${y}</option>`).join('')}
          </select>
        </div>
      </div>
    `;
  } else if (tlState.traySource === 'vault') {
    const franchises = appState.settings?.franchiseHubV3?.list || [];
    const workCounts = new Map();
    vStore.entities.forEach((ent) => {
      getEffectiveWorkIdsForEntity(ent).forEach((wid) => {
        workCounts.set(wid, (workCounts.get(wid) || 0) + 1);
      });
    });
    const worksWithVault = (appState.items || [])
      .filter((w) => workCounts.has(w.id))
      .sort((a, b) => (a.title || '').localeCompare(b.title || ''));

    const activeFr = franchises.find((f) => f.id === tlState.vltFranchiseId) || null;
    const frWorks = activeFr
      ? Array.from(new Set((activeFr.entries || []).map((e) => e.itemId)))
          .map((id) => getWorkById(id))
          .filter(Boolean)
      : [];

    const originPool = computeVaultOriginPool();
    const kindCounts = { all: originPool.length };
    VAULT_KINDS.forEach((k) => { kindCounts[k.id] = 0; });
    originPool.forEach((e) => {
      if (kindCounts[e.kind] !== undefined) kindCounts[e.kind]++;
    });

    unplacedTokens = computeVaultTrayTokens(originPool, placedSet);

    controlsHTML = `
      <div class="space-y-2.5">
        <!-- PASO 1: ORIGEN (Ancla de Obra / Franquicia / Carpeta / Códice) -->
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2">
          <div class="lg:col-span-3">
            <select onchange="TierListsModule.setVaultOriginMode(this.value)"
                    class="w-full h-8 px-2.5 rounded-xl bg-[#101419] border border-[#feca57]/40 text-[#feca57] text-xs font-extrabold">
              <option value="work" ${tlState.vltOriginMode === 'work' ? 'selected' : ''}>1. Origen: Por Obra</option>
              <option value="franchise" ${tlState.vltOriginMode === 'franchise' ? 'selected' : ''}>1. Origen: Por Franquicia</option>
              ${vStore.folders.length ? `<option value="folder" ${tlState.vltOriginMode === 'folder' ? 'selected' : ''}>1. Origen: Por Carpeta</option>` : ''}
              ${vStore.codex.length ? `<option value="codex" ${tlState.vltOriginMode === 'codex' ? 'selected' : ''}>1. Origen: Por Códice</option>` : ''}
              <option value="all" ${tlState.vltOriginMode === 'all' ? 'selected' : ''}>1. Origen: Toda La Bóveda</option>
            </select>
          </div>

          <div class="lg:col-span-5 flex gap-2">
            ${tlState.vltOriginMode === 'work' ? `
              <select onchange="TierListsModule.setVaultFilter('vltWorkId', this.value)"
                      class="w-full h-8 px-2.5 rounded-xl bg-[#101419] border border-white/10 text-white text-xs font-bold">
                ${worksWithVault.length === 0
                  ? `<option value="">Sin obras con entradas en Bóveda</option>`
                  : worksWithVault.map((w) => `<option value="${w.id}" ${tlState.vltWorkId === w.id ? 'selected' : ''}>${esc(w.title)} (${workCounts.get(w.id)})</option>`).join('')
                }
              </select>
            ` : tlState.vltOriginMode === 'franchise' ? `
              <select onchange="TierListsModule.setVaultFranchise(this.value)"
                      class="w-1/2 h-8 px-2 rounded-xl bg-[#101419] border border-white/10 text-white text-xs font-bold">
                ${franchises.length === 0
                  ? `<option value="">Sin franquicias</option>`
                  : franchises.map((fr) => `<option value="${fr.id}" ${tlState.vltFranchiseId === fr.id ? 'selected' : ''}>${esc(fr.name)}</option>`).join('')
                }
              </select>
              <select onchange="TierListsModule.setVaultFilter('vltWorkId', this.value)"
                      class="w-1/2 h-8 px-2 rounded-xl bg-[#101419] border border-white/10 text-white text-xs font-semibold">
                <option value="">Toda la saga (${frWorks.length})</option>
                ${frWorks.map((w) => `<option value="${w.id}" ${tlState.vltWorkId === w.id ? 'selected' : ''}>${esc(w.title)}</option>`).join('')}
              </select>
            ` : tlState.vltOriginMode === 'folder' ? `
              <select onchange="TierListsModule.setVaultFilter('vltFolderId', this.value)"
                      class="w-full h-8 px-2.5 rounded-xl bg-[#101419] border border-white/10 text-white text-xs font-bold">
                ${vStore.folders.map((f) => `<option value="${f.id}" ${tlState.vltFolderId === f.id ? 'selected' : ''}>📁 ${esc(buildFolderLabel(f, vStore.folders))}</option>`).join('')}
              </select>
            ` : tlState.vltOriginMode === 'codex' ? `
              <select onchange="TierListsModule.setVaultFilter('vltCodexId', this.value)"
                      class="w-full h-8 px-2.5 rounded-xl bg-[#101419] border border-white/10 text-white text-xs font-bold">
                ${vStore.codex.map((c) => `<option value="${c.id}" ${tlState.vltCodexId === c.id ? 'selected' : ''}>🔖 ${esc(c.name)}</option>`).join('')}
              </select>
            ` : `
              <div class="w-full h-8 px-3 rounded-xl bg-[#101419] border border-white/[0.06] flex items-center text-[11px] text-[#9ab]">
                Mostrando toda La Bóveda (${vStore.entities.length} entradas)
              </div>
            `}
          </div>

          <div class="lg:col-span-4 relative">
            <input id="mv-tl-vlt-q" type="text" value="${esc(tlState.vltSearch)}"
                   oninput="TierListsModule.setVaultSearch(this.value)"
                   placeholder="Filtrar nombre, forma o técnica..."
                   class="w-full h-8 pl-8 pr-3 rounded-xl bg-[#101419] border border-white/10 text-white text-xs focus:outline-none focus:border-[#feca57]" />
            <i class="fa-solid fa-magnifying-glass absolute left-2.5 top-2 text-[#6e7d8c] text-xs"></i>
          </div>
        </div>

        <!-- PASO 2 (PILAR) + PASO 3 (CAPA) -->
        <div class="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div class="flex items-center gap-1 overflow-x-auto mv-no-scrollbar">
            <span class="text-[10px] font-black uppercase text-[#8c9baa] mr-1">2. Pilar:</span>
            <button type="button" onclick="TierListsModule.setVaultFilter('vltKind', 'all')"
                    class="flex-shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-extrabold border ${
                      tlState.vltKind === 'all' ? 'bg-[#262f3a] text-white border-white/25' : 'bg-[#101419] text-[#8c9baa] hover:text-white border-white/[0.06]'
                    }">
              Todos (${kindCounts.all})
            </button>
            ${VAULT_KINDS.map((k) => {
              const isAct = tlState.vltKind === k.id;
              return `
                <button type="button" onclick="TierListsModule.setVaultFilter('vltKind', '${k.id}')"
                        class="flex-shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-extrabold border flex items-center gap-1 ${
                          isAct ? 'bg-[#262f3a] text-white border-white/25' : 'bg-[#101419] text-[#8c9baa] hover:text-white border-white/[0.06]'
                        }">
                  <i class="fa-solid ${k.icon} text-[9.5px]" style="color:${k.color}"></i>
                  <span>${esc(k.name)}</span>
                  <span class="text-[9.5px] opacity-75 mv-tabular">${kindCounts[k.id]}</span>
                </button>
              `;
            }).join('')}
          </div>

          <div class="inline-flex items-center bg-[#101419] p-0.5 rounded-xl border border-white/10 text-[10.5px]">
            <span class="px-2 text-[9.5px] font-black uppercase text-[#8c9baa]">3. Capa:</span>
            ${[
              { id: 'master', label: '👑 Maestros' },
              { id: 'ver',    label: '🎭 Versiones' },
              { id: 'form',   label: '⚡ Formas' },
              { id: 'tech',   label: '🔥 Técnicas' }
            ].map((ly) => `
              <button type="button" onclick="TierListsModule.setVaultFilter('vltLayer', '${ly.id}')"
                      class="px-2.5 py-1 rounded-lg font-extrabold transition-colors ${
                        tlState.vltLayer === ly.id ? 'bg-[#feca57] text-black' : 'text-[#9ab] hover:text-white'
                      }">${ly.label}</button>
            `).join('')}
          </div>
        </div>
      </div>
    `;
  } else {
    // Fuente 3: Imágenes Personalizadas Offline
    unplacedTokens = customImages.map((c) => c.id).filter((id) => !placedSet.has(id));
    controlsHTML = `
      <div class="flex flex-wrap items-center justify-between gap-2">
        <p class="text-xs text-[#8c9baa]">Sube recortes o imágenes sueltas offline exclusivas para tus Tier Lists.</p>
        <label class="cursor-pointer h-8 px-3.5 rounded-xl bg-[#40bcf4] hover:opacity-95 text-black text-xs font-extrabold flex items-center gap-1.5">
          <i class="fa-solid fa-cloud-arrow-up"></i><span>Subir Imágenes</span>
          <input type="file" accept="image/*" multiple class="hidden" onchange="TierListsModule.uploadCustomImages(event)" />
        </label>
      </div>
    `;
  }

  const visibleSlice = unplacedTokens.slice(0, tlState.trayLimit);

  return `
    <div ondragover="event.preventDefault()"
         ondrop="TierListsModule.onDropToTray(event)"
         class="bg-[#181e25] rounded-2xl border border-white/[0.08] p-3.5 sm:p-4 space-y-3 shadow-lg">
      <!-- Conmutador de las 3 Fuentes -->
      <div class="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] pb-2.5">
        <div class="inline-flex bg-[#101419] p-1 rounded-xl border border-white/10 overflow-x-auto mv-no-scrollbar max-w-full">
          <button type="button" onclick="TierListsModule.setTraySource('catalog')"
                  class="px-3 py-1.5 rounded-lg text-xs font-extrabold transition-colors flex items-center gap-1.5 whitespace-nowrap ${
                    tlState.traySource === 'catalog' ? 'bg-[#00e054] text-black shadow' : 'text-[#9ab] hover:text-white'
                  }">
            <i class="fa-solid fa-layer-group"></i><span>Mi Catálogo</span>
          </button>
          <button type="button" onclick="TierListsModule.setTraySource('vault')"
                  class="px-3 py-1.5 rounded-lg text-xs font-extrabold transition-colors flex items-center gap-1.5 whitespace-nowrap ${
                    tlState.traySource === 'vault' ? 'bg-[#feca57] text-black shadow' : 'text-[#9ab] hover:text-white'
                  }">
            <i class="fa-solid fa-vault"></i><span>La Bóveda (${vStore.entities.length})</span>
          </button>
          <button type="button" onclick="TierListsModule.setTraySource('custom')"
                  class="px-3 py-1.5 rounded-lg text-xs font-extrabold transition-colors flex items-center gap-1.5 whitespace-nowrap ${
                    tlState.traySource === 'custom' ? 'bg-[#40bcf4] text-black shadow' : 'text-[#9ab] hover:text-white'
                  }">
            <i class="fa-regular fa-images"></i><span>Mis Imágenes (${customImages.length})</span>
          </button>
        </div>

        <span class="text-[11px] font-bold text-[#8c9baa] mv-tabular">
          Disponibles en bandeja: <strong class="text-white">${unplacedTokens.length}</strong>
        </span>
      </div>

      ${controlsHTML}

      <!-- Fichas Disponibles -->
      ${visibleSlice.length === 0 ? `
        <div class="py-8 text-center text-xs text-[#7c8a99] bg-[#12161c] rounded-xl border border-dashed border-white/10">
          ${tlState.traySource === 'vault' && vStore.entities.length === 0
            ? 'Aún no hay fichas en La Bóveda. Créalas desde la pestaña "La Bóveda" o dentro de cualquier Obra.'
            : 'No hay fichas pendientes en la bandeja con este filtro (o ya están todas colocadas arriba).'}
        </div>
      ` : `
        <div class="flex flex-wrap items-center gap-2 pt-1 min-h-[84px]">
          ${visibleSlice.map((tok) => renderTierCardHTML(tok, sizeCls, false)).join('')}
        </div>

        ${unplacedTokens.length > tlState.trayLimit ? `
          <div class="pt-2 text-center">
            <button type="button" onclick="TierListsModule.showMoreTray()"
                    class="px-4 py-1.5 rounded-xl bg-white/[0.07] hover:bg-white/[0.14] text-white text-xs font-bold mv-tabular">
              Mostrar más (${unplacedTokens.length - tlState.trayLimit} restantes)
            </button>
          </div>
        ` : ''}
      `}
    </div>
  `;
}

/* --------------------------------------------------------------------------
 * SUB-MODALES (CREAR/EDITAR TABLERO, GRUPO Y FILA)
 * -------------------------------------------------------------------------- */
function renderTierSubModalDOM() {
  const host = document.getElementById('modal-sub');
  const md = tlState.subModal;
  if (!host || !md) return;

  if (md.type === 'board') {
    const groups = appState.settings.tierGroups;
    host.innerHTML = `
      <div class="mv-anim-in w-full max-w-sm bg-[#181d24] border border-white/12 rounded-2xl p-5 space-y-4 shadow-2xl">
        <h3 class="text-sm font-black text-white">${md.mode === 'edit' ? 'Editar Tier List' : 'Nueva Tier List'}</h3>
        <div class="space-y-3">
          <div>
            <label class="block text-[10px] font-bold uppercase text-[#8c9baa] mb-1">Nombre del Tablero</label>
            <input id="mv-tl-bm-name" type="text" value="${esc(md.name)}"
                   placeholder="Ej: Personajes JoJo Parte 3, Armas Dark Souls..."
                   onkeydown="if(event.key==='Enter') TierListsModule.submitBoardModal()"
                   class="w-full h-9 px-3 rounded-xl bg-[#0e1218] border border-white/12 text-white text-xs font-bold focus:outline-none focus:border-[#00e054]" />
          </div>
          <div>
            <label class="block text-[10px] font-bold uppercase text-[#8c9baa] mb-1">Grupo / Categoría</label>
            <select id="mv-tl-bm-group"
                    class="w-full h-9 px-2.5 rounded-xl bg-[#0e1218] border border-white/12 text-white text-xs font-bold">
              ${groups.map((g) => `<option value="${esc(g)}" ${md.group === g ? 'selected' : ''}>${esc(g)}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="flex justify-end gap-2 pt-2 border-t border-white/[0.08]">
          <button type="button" onclick="TierListsModule.closeSubModal()" class="h-9 px-4 rounded-xl bg-white/[0.06] text-white text-xs font-bold">Cancelar</button>
          <button type="button" onclick="TierListsModule.submitBoardModal()" class="h-9 px-5 rounded-xl bg-[#00e054] text-black text-xs font-extrabold">Guardar</button>
        </div>
      </div>
    `;
  } else if (md.type === 'group') {
    host.innerHTML = `
      <div class="mv-anim-in w-full max-w-sm bg-[#181d24] border border-white/12 rounded-2xl p-5 space-y-4 shadow-2xl">
        <h3 class="text-sm font-black text-white">Nuevo Grupo de Tier Lists</h3>
        <input id="mv-tl-gm-name" type="text" placeholder="Ej: Personajes, Armas, Sagas JRPG..."
               onkeydown="if(event.key==='Enter') TierListsModule.submitGroupModal()"
               class="w-full h-9 px-3 rounded-xl bg-[#0e1218] border border-white/12 text-white text-xs font-bold focus:outline-none focus:border-lb-blue" />
        <div class="flex justify-end gap-2 pt-2 border-t border-white/[0.08]">
          <button type="button" onclick="TierListsModule.closeSubModal()" class="h-9 px-4 rounded-xl bg-white/[0.06] text-white text-xs font-bold">Cancelar</button>
          <button type="button" onclick="TierListsModule.submitGroupModal()" class="h-9 px-5 rounded-xl bg-lb-blue text-black text-xs font-extrabold">Crear Grupo</button>
        </div>
      </div>
    `;
  } else if (md.type === 'row') {
    const board = getActiveBoard();
    host.innerHTML = `
      <div class="mv-anim-in w-full max-w-sm bg-[#181d24] border border-white/12 rounded-2xl p-5 space-y-4 shadow-2xl">
        <div class="flex items-center justify-between">
          <h3 class="text-sm font-black text-white">Configurar Fila</h3>
          ${(board?.rows?.length || 0) > 1 ? `
            <button type="button" onclick="TierListsModule.deleteRow('${md.rowId}')"
                    class="px-2.5 py-1 rounded-lg bg-red-500/15 hover:bg-red-500/30 text-red-300 text-[11px] font-bold">
              Eliminar fila
            </button>
          ` : ''}
        </div>
        <div>
          <label class="block text-[10px] font-bold uppercase text-[#8c9baa] mb-1">Etiqueta de Fila</label>
          <input id="mv-tl-rm-label" type="text" value="${esc(md.label)}"
                 onkeydown="if(event.key==='Enter') TierListsModule.submitRowModal()"
                 class="w-full h-9 px-3 rounded-xl bg-[#0e1218] border border-white/12 text-white text-xs font-extrabold focus:outline-none focus:border-[#00e054]" />
        </div>
        <div>
          <label class="block text-[10px] font-bold uppercase text-[#8c9baa] mb-1.5">Color</label>
          <div class="flex flex-wrap gap-2">
            ${PRESET_COLORS.map((col) => `
              <button type="button" onclick="TierListsModule.pickRowColor('${col}')"
                      style="background:${col}"
                      class="w-7 h-7 rounded-full ${md.color === col ? 'ring-2 ring-white scale-110' : 'opacity-75'}"></button>
            `).join('')}
          </div>
        </div>
        <div class="flex justify-end gap-2 pt-2 border-t border-white/[0.08]">
          <button type="button" onclick="TierListsModule.closeSubModal()" class="h-9 px-4 rounded-xl bg-white/[0.06] text-white text-xs font-bold">Cancelar</button>
          <button type="button" onclick="TierListsModule.submitRowModal()" class="h-9 px-5 rounded-xl bg-[#00e054] text-black text-xs font-extrabold">Guardar</button>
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

/* --------------------------------------------------------------------------
 * CONTROLADOR PÚBLICO DE TIER LISTS
 * -------------------------------------------------------------------------- */
export const TierListsModule = {
  closeSubModal: closeTierSubModals,

  setGroup(g) {
    tlState.activeGroup = g;
    tlState.selectedToken = null;
    const list = g === 'all' ? appState.tierLists : appState.tierLists.filter((t) => t.group === g);
    if (list[0]) tlState.activeTierId = list[0].id;
    renderTierListsView();
  },

  selectBoard(id) {
    tlState.activeTierId = id;
    tlState.selectedToken = null;
    renderTierListsView();
  },

  async setPosterSize(sz) {
    appState.settings.tierPosterSize = sz;
    await saveStateToDB();
    renderTierListsView();
  },

  // Bandeja y Filtros
  setTraySource(src) {
    tlState.traySource = src;
    tlState.trayLimit = TRAY_PAGE_SIZE;
    renderTierListsView();
  },
  showMoreTray() {
    tlState.trayLimit += TRAY_PAGE_SIZE;
    renderTierListsView();
  },

  setCatFilter(key, val) {
    tlState[key] = val;
    tlState.trayLimit = TRAY_PAGE_SIZE;
    renderTierListsView();
  },
  setCatSearch(val) {
    tlState.catSearch = val || '';
    tlState.trayLimit = TRAY_PAGE_SIZE;
    const pos = document.getElementById('mv-tl-cat-q')?.selectionStart || tlState.catSearch.length;
    renderTierListsView();
    const inp = document.getElementById('mv-tl-cat-q');
    if (inp) { inp.focus(); inp.setSelectionRange(pos, pos); }
  },

  // Embudo de 3 pasos de La Bóveda
  setVaultOriginMode(mode) {
    tlState.vltOriginMode = mode;
    tlState.vltWorkId = '';
    tlState.trayLimit = TRAY_PAGE_SIZE;
    renderTierListsView();
  },
  setVaultFranchise(frId) {
    tlState.vltFranchiseId = frId;
    tlState.vltWorkId = '';
    tlState.trayLimit = TRAY_PAGE_SIZE;
    renderTierListsView();
  },
  setVaultFilter(key, val) {
    tlState[key] = val;
    tlState.trayLimit = TRAY_PAGE_SIZE;
    renderTierListsView();
  },
  setVaultSearch(val) {
    tlState.vltSearch = val || '';
    tlState.trayLimit = TRAY_PAGE_SIZE;
    const pos = document.getElementById('mv-tl-vlt-q')?.selectionStart || tlState.vltSearch.length;
    renderTierListsView();
    const inp = document.getElementById('mv-tl-vlt-q');
    if (inp) { inp.focus(); inp.setSelectionRange(pos, pos); }
  },

  // Imágenes Personalizadas
  async uploadCustomImages(event) {
    const files = Array.from(event.target.files || []);
    if (!files.length) return;
    ensureTierSettings();
    showToast(`Guardando ${files.length} imagen(es)...`, 'info');
    for (const f of files) {
      const b64 = await compressImageFile(f, 520, 0.82);
      const cleanName = f.name.replace(/\.[^/.]+$/, '');
      appState.settings.tierCustomImages.unshift({
        id: uid('cimg'),
        name: cleanName,
        coverData: b64,
        showLabel: false
      });
    }
    await saveStateToDB();
    renderTierListsView();
    showToast('Imágenes añadidas a la bandeja');
  },

  // Interacción con Fichas (Tap + Drag & Drop)
  onCardTap(e, token) {
    e.stopPropagation();
    tlState.selectedToken = tlState.selectedToken === token ? null : token;
    renderTierListsView();
  },
  clearSelection() {
    tlState.selectedToken = null;
    renderTierListsView();
  },
  openSourceFicha(token) {
    const disp = resolveTierItemDisplay(token);
    if (!disp) return;
    if (disp.sourceType === 'vault' && disp.entityId) {
      window.App?.openVaultEntity?.(disp.entityId);
    } else if (disp.sourceType === 'work') {
      window.ShelfWorkModal?.open?.(disp.id, 'info');
    }
  },

  async assignTokenToRow(token, rowId) {
    const board = getActiveBoard();
    const row = board?.rows?.find((r) => r.id === rowId);
    if (!board || !row) return;
    removeTokenFromBoard(board, token);
    row.itemIds.push(token);
    tlState.selectedToken = null;
    await saveStateToDB();
    renderTierListsView();
  },
  async onRowAreaTap(rowId) {
    if (!tlState.selectedToken) return;
    await this.assignTokenToRow(tlState.selectedToken, rowId);
  },
  async returnTokenToTray(token) {
    const board = getActiveBoard();
    if (!board) return;
    removeTokenFromBoard(board, token);
    tlState.selectedToken = null;
    await saveStateToDB();
    renderTierListsView();
  },
  async stepSelectedInRow(delta) {
    const board = getActiveBoard();
    const tok = tlState.selectedToken;
    if (!board || !tok) return;
    const row = board.rows.find((r) => (r.itemIds || []).includes(tok));
    if (!row) return;
    const idx = row.itemIds.indexOf(tok);
    const to = idx + delta;
    if (idx < 0 || to < 0 || to >= row.itemIds.length) return;
    const [moved] = row.itemIds.splice(idx, 1);
    row.itemIds.splice(to, 0, moved);
    await saveStateToDB();
    renderTierListsView();
  },

  onCardDragStart(e, token) {
    tlState.draggedToken = token;
    e.dataTransfer.setData('text/plain', token);
  },
  async onDropToRow(e, rowId) {
    e.preventDefault();
    const token = tlState.draggedToken || e.dataTransfer.getData('text/plain');
    tlState.draggedToken = null;
    if (!token) return;
    await this.assignTokenToRow(token, rowId);
  },
  async onDropOnCard(e, targetToken) {
    e.preventDefault();
    e.stopPropagation();
    const fromToken = tlState.draggedToken || e.dataTransfer.getData('text/plain');
    tlState.draggedToken = null;
    if (!fromToken || fromToken === targetToken) return;
    const board = getActiveBoard();
    if (!board) return;
    const targetRow = board.rows.find((r) => (r.itemIds || []).includes(targetToken));
    if (!targetRow) return;
    removeTokenFromBoard(board, fromToken);
    const idx = targetRow.itemIds.indexOf(targetToken);
    targetRow.itemIds.splice(idx >= 0 ? idx : targetRow.itemIds.length, 0, fromToken);
    await saveStateToDB();
    renderTierListsView();
  },
  async onDropToTray(e) {
    e.preventDefault();
    const token = tlState.draggedToken || e.dataTransfer.getData('text/plain');
    tlState.draggedToken = null;
    if (!token) return;
    await this.returnTokenToTray(token);
  },

  // Gestión de Tableros, Grupos y Filas
  openBoardModal(mode) {
    const board = getActiveBoard();
    tlState.subModal = {
      type: 'board',
      mode,
      name: mode === 'edit' && board ? board.name : '',
      group: mode === 'edit' && board ? board.group : (tlState.activeGroup !== 'all' ? tlState.activeGroup : appState.settings.tierGroups[0])
    };
    renderTierSubModalDOM();
  },
  async submitBoardModal() {
    const md = tlState.subModal;
    const name = (document.getElementById('mv-tl-bm-name')?.value || '').trim();
    const group = document.getElementById('mv-tl-bm-group')?.value || 'General';
    if (!md || !name) return;

    if (md.mode === 'edit') {
      const board = getActiveBoard();
      if (board) {
        board.name = name;
        board.group = group;
      }
    } else {
      const created = {
        id: uid('tl'),
        name,
        group,
        rows: makeDefaultTierRows()
      };
      appState.tierLists.push(created);
      tlState.activeTierId = created.id;
      tlState.activeGroup = group;
    }

    closeTierSubModals();
    await saveStateToDB();
    renderTierListsView();
  },

  openGroupModal() {
    tlState.subModal = { type: 'group' };
    renderTierSubModalDOM();
  },
  async submitGroupModal() {
    const name = (document.getElementById('mv-tl-gm-name')?.value || '').trim();
    if (!name) return;
    if (!appState.settings.tierGroups.includes(name)) {
      appState.settings.tierGroups.push(name);
    }
    tlState.activeGroup = name;
    closeTierSubModals();
    await saveStateToDB();
    renderTierListsView();
  },

  async duplicateBoard() {
    const board = getActiveBoard();
    if (!board) return;
    const copy = {
      id: uid('tl'),
      name: `${board.name} (Copia)`,
      group: board.group,
      rows: (board.rows || []).map((r) => ({
        id: uid('row'),
        label: r.label,
        color: r.color,
        itemIds: [...(r.itemIds || [])]
      }))
    };
    appState.tierLists.push(copy);
    tlState.activeTierId = copy.id;
    await saveStateToDB();
    renderTierListsView();
    showToast('Tier List duplicada');
  },

  clearAllRows() {
    const board = getActiveBoard();
    if (!board) return;
    openConfirmModal({
      title: '¿Vaciar todas las filas?',
      message: 'Todas las fichas colocadas volverán a la bandeja sin borrarse de tu colección.',
      confirmLabel: 'Vaciar tablero',
      onConfirm: async () => {
        (board.rows || []).forEach((r) => { r.itemIds = []; });
        tlState.selectedToken = null;
        await saveStateToDB();
        renderTierListsView();
      }
    });
  },

  deleteBoard() {
    const board = getActiveBoard();
    if (!board || appState.tierLists.length <= 1) return;
    openConfirmModal({
      title: `Eliminar "${board.name}"`,
      message: 'Se borrará este tablero de Tier List. Tus obras y fichas de La Bóveda siguen intactas.',
      confirmLabel: 'Eliminar',
      onConfirm: async () => {
        appState.tierLists = appState.tierLists.filter((t) => t.id !== board.id);
        tlState.activeTierId = appState.tierLists[0]?.id || null;
        tlState.selectedToken = null;
        await saveStateToDB();
        renderTierListsView();
      }
    });
  },

  async addRow() {
    const board = getActiveBoard();
    if (!board) return;
    board.rows.push({
      id: uid('row'),
      label: 'Nueva',
      color: PRESET_COLORS[board.rows.length % PRESET_COLORS.length],
      itemIds: []
    });
    await saveStateToDB();
    renderTierListsView();
  },
  async moveRow(rowId, delta) {
    const board = getActiveBoard();
    if (!board) return;
    const idx = board.rows.findIndex((r) => r.id === rowId);
    const to = idx + delta;
    if (idx < 0 || to < 0 || to >= board.rows.length) return;
    const [moved] = board.rows.splice(idx, 1);
    board.rows.splice(to, 0, moved);
    await saveStateToDB();
    renderTierListsView();
  },
  openRowModal(rowId) {
    const board = getActiveBoard();
    const row = board?.rows?.find((r) => r.id === rowId);
    if (!row) return;
    tlState.subModal = { type: 'row', rowId: row.id, label: row.label, color: row.color };
    renderTierSubModalDOM();
  },
  pickRowColor(col) {
    if (!tlState.subModal) return;
    const inp = document.getElementById('mv-tl-rm-label');
    if (inp) tlState.subModal.label = inp.value;
    tlState.subModal.color = col;
    renderTierSubModalDOM();
  },
  async submitRowModal() {
    const md = tlState.subModal;
    const board = getActiveBoard();
    const row = board?.rows?.find((r) => r.id === md?.rowId);
    const label = (document.getElementById('mv-tl-rm-label')?.value || '').trim();
    if (!row || !label) return;
    row.label = label;
    row.color = md.color;
    closeTierSubModals();
    await saveStateToDB();
    renderTierListsView();
  },
  async deleteRow(rowId) {
    const board = getActiveBoard();
    if (!board || board.rows.length <= 1) return;
    board.rows = board.rows.filter((r) => r.id !== rowId);
    closeTierSubModals();
    await saveStateToDB();
    renderTierListsView();
  },

  // Conexión directa desde Franquicias ("Rankear en Tier List")
  async createFromFranchise(frId) {
    const fr = (appState.settings?.franchiseHubV3?.list || []).find((f) => f.id === frId);
    if (!fr) return;
    ensureTierSettings();

    if (!appState.settings.tierGroups.includes(fr.name)) {
      appState.settings.tierGroups.push(fr.name);
    }

    let target = appState.tierLists.find((t) => t.name === fr.name && t.group === fr.name);
    if (!target) {
      target = {
        id: uid('tl'),
        name: fr.name,
        group: fr.name,
        rows: makeDefaultTierRows()
      };
      appState.tierLists.push(target);
    }

    tlState.activeGroup = fr.name;
    tlState.activeTierId = target.id;
    tlState.traySource = 'catalog';
    tlState.catFranchise = fr.id;
    tlState.vltOriginMode = 'franchise';
    tlState.vltFranchiseId = fr.id;
    tlState.vltWorkId = '';

    await saveStateToDB();
    window.App?.switchTab?.('tierlists', false);
    showToast(`Tier List lista para "${fr.name}" (Obras y Bóveda prefiltradas)`);
  },

  // Exportar Tablero a PNG de Alta Resolución
  async exportPNG() {
    const board = getActiveBoard();
    if (!board) return;

    showToast('Generando imagen PNG de la Tier List...', 'info');

    const canvasW = 1120;
    const labelW = 130;
    const cardW = 92;
    const cardH = 138;
    const gap = 10;
    const pad = 12;
    const usableW = canvasW - 60 - labelW - pad * 2;
    const perLine = Math.max(1, Math.floor((usableW + gap) / (cardW + gap)));

    const rowLayouts = (board.rows || []).map((r) => {
      const disps = (r.itemIds || []).map((tok) => resolveTierItemDisplay(tok)).filter(Boolean);
      const lines = Math.max(1, Math.ceil(disps.length / perLine));
      const height = lines * cardH + (lines - 1) * gap + pad * 2;
      return { row: r, disps, height };
    });

    const headerH = 96;
    const totalRowsH = rowLayouts.reduce((acc, rl) => acc + rl.height + 6, 0);
    const canvasH = headerH + totalRowsH + 34;

    const canvas = document.createElement('canvas');
    canvas.width = canvasW;
    canvas.height = canvasH;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#14181c';
    ctx.fillRect(0, 0, canvasW, canvasH);

    ctx.fillStyle = '#40bcf4';
    ctx.font = '800 15px Inter, sans-serif';
    ctx.fillText(`TIER LIST · ${(board.group || 'GENERAL').toUpperCase()}`, 30, 36);
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 30px Inter, sans-serif';
    ctx.fillText(board.name, 30, 72);

    let curY = headerH;
    for (const rl of rowLayouts) {
      const rx = 30;
      const rw = canvasW - 60;

      ctx.fillStyle = '#181e26';
      ctx.fillRect(rx, curY, rw, rl.height);

      ctx.fillStyle = rl.row.color || '#ff9f43';
      ctx.fillRect(rx, curY, labelW, rl.height);

      ctx.fillStyle = '#000000';
      ctx.font = '900 22px Inter, sans-serif';
      ctx.textAlign = 'center';
      const lbl = rl.row.label.length > 10 ? rl.row.label.slice(0, 9) + '…' : rl.row.label;
      ctx.fillText(lbl, rx + labelW / 2, curY + rl.height / 2 + 8);

      for (let i = 0; i < rl.disps.length; i++) {
        const d = rl.disps[i];
        const col = i % perLine;
        const line = Math.floor(i / perLine);
        const cx = rx + labelW + pad + col * (cardW + gap);
        const cy = curY + pad + line * (cardH + gap);

        ctx.fillStyle = '#101419';
        ctx.fillRect(cx, cy, cardW, cardH);

        if (d.coverData) {
          const img = await loadCanvasImage(d.coverData);
          drawCoverFit(ctx, img, cx, cy, cardW, cardH);
        }

        if (d.showOverlayLabel || !d.coverData) {
          ctx.fillStyle = 'rgba(0, 0, 0, 0.82)';
          ctx.fillRect(cx, cy + cardH - 30, cardW, 30);
          ctx.fillStyle = '#ffffff';
          ctx.font = '800 10.5px Inter, sans-serif';
          ctx.textAlign = 'center';
          const shortT = d.shortLabel.length > 14 ? d.shortLabel.slice(0, 13) + '…' : d.shortLabel;
          ctx.fillText(shortT, cx + cardW / 2, cy + cardH - 11);
        }
      }

      ctx.textAlign = 'left';
      curY += rl.height + 6;
    }

    const link = document.createElement('a');
    link.download = `tierlist_${board.name}`.toLowerCase().replace(/[^a-z0-9]+/g, '_') + '.png';
    link.href = canvas.toDataURL('image/png');
    link.click();
    showToast('Tier List descargada en PNG');
  }
};

window.TierListsModule = TierListsModule;
