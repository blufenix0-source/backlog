import {
  VAULT_KINDS,
  VAULT_COMBAT_AXES,
  VAULT_QUALITY_AXES,
  VAULT_LINK_RELATIONS,
  PRESET_COLORS
} from '../core/config.js';
import {
  appState,
  getWorkById,
  ensureVaultStore,
  getVaultEntityById,
  getVaultKindMeta,
  getDefinitiveVersion,
  getEffectiveWorkIdsForEntity,
  getEffectiveFranchiseIdsForEntity,
  syncEntityWorkUnion,
  resolveEntityVisual,
  makeEmptyCombatStats,
  makeEmptyQualityStats
} from '../core/state.js';
import { saveStateToDB } from '../core/db.js';
import {
  esc,
  uid,
  getTrafficColor,
  compressImageFile,
  showToast,
  openConfirmModal
} from '../core/utils.js';
import { openCharLightbox } from '../shelf/work-modal.js';

const vltUI = {
  // Explorador
  kindFilter: 'all',          // 'all' | 'character' | 'bestiary' | 'mecha' | 'weapon' | 'system' | 'ability'
  franchiseFilter: 'all',
  workFilter: 'all',
  folderId: null,             // null = Raíz, '__all__' = Ignorar carpetas
  includeSubfolders: true,
  codexFilter: 'all',
  searchQuery: '',
  sortBy: 'recent',           // 'recent' | 'alpha' | 'rating'

  // Perfil Maestro abierto
  activeEntityId: null,
  activeVersionId: null,
  activeFormId: null,         // null = Forma Base de la versión
  profileTab: 'overview',     // 'overview' | 'combat' | 'techniques' | 'links' | 'gallery'

  // Sub-modales
  subModal: null
};

function getFranchiseList() {
  return appState.settings?.franchiseHubV3?.list || [];
}

function getDescendantFolderIds(rootFolderId, allFolders) {
  const set = new Set([rootFolderId]);
  let added = true;
  while (added) {
    added = false;
    allFolders.forEach((f) => {
      if (f.parentId && set.has(f.parentId) && !set.has(f.id)) {
        set.add(f.id);
        added = true;
      }
    });
  }
  return set;
}

function buildFolderBreadcrumb(folderId, allFolders) {
  const trail = [];
  let curr = allFolders.find((f) => f.id === folderId) || null;
  let guard = 0;
  while (curr && guard < 30) {
    trail.unshift(curr);
    curr = curr.parentId ? (allFolders.find((f) => f.id === curr.parentId) || null) : null;
    guard++;
  }
  return trail;
}

function buildFolderPathLabel(folderId, allFolders) {
  if (!folderId) return 'Raíz principal';
  return buildFolderBreadcrumb(folderId, allFolders).map((f) => f.name).join(' / ');
}

export function closeVaultSubModals() {
  vltUI.subModal = null;
  const host = document.getElementById('modal-sub');
  if (host) {
    host.classList.add('hidden');
    host.innerHTML = '';
  }
}

export function openVaultEntityProfile(entityId, initialTab = 'overview') {
  const ent = getVaultEntityById(entityId);
  if (!ent) return;
  const defVer = getDefinitiveVersion(ent);
  vltUI.activeEntityId = ent.id;
  vltUI.activeVersionId = defVer?.id || ent.versions?.[0]?.id || null;
  vltUI.activeFormId = null;
  vltUI.profileTab = initialTab;
  renderVaultView();
}

export function resetVaultSubView() {
  vltUI.activeEntityId = null;
  vltUI.activeVersionId = null;
  vltUI.activeFormId = null;
}

export function renderVaultView() {
  const host = document.getElementById('view-vault');
  if (!host) return;

  const store = ensureVaultStore();
  const activeEnt = vltUI.activeEntityId ? getVaultEntityById(vltUI.activeEntityId) : null;
  if (vltUI.activeEntityId && !activeEnt) {
    resetVaultSubView();
  }

  host.innerHTML = activeEnt
    ? renderMasterProfileHTML(activeEnt, store)
    : renderExplorerHTML(store);
}

/* --------------------------------------------------------------------------
 * 1. EXPLORADOR GLOBAL (CARPETAS RECURSIVAS + CÓDICE + 6 PILARES + ORIGEN)
 * -------------------------------------------------------------------------- */
function renderExplorerHTML(store) {
  const franchises = getFranchiseList();
  const works = (appState.items || []).slice().sort((a, b) => (a.title || '').localeCompare(b.title || ''));

  // Obras filtradas si hay franquicia seleccionada
  let selectableWorks = works;
  if (vltUI.franchiseFilter !== 'all') {
    const fr = franchises.find((x) => x.id === vltUI.franchiseFilter);
    const frWorkIds = new Set((fr?.entries || []).map((e) => e.itemId));
    selectableWorks = works.filter((w) => frWorkIds.has(w.id));
    if (vltUI.workFilter !== 'all' && !frWorkIds.has(vltUI.workFilter)) {
      vltUI.workFilter = 'all';
    }
  }

  // Carpetas del nivel actual
  const activeFolderExists = vltUI.folderId && vltUI.folderId !== '__all__'
    ? store.folders.some((f) => f.id === vltUI.folderId)
    : true;
  if (!activeFolderExists) vltUI.folderId = null;

  const currentParentId = vltUI.folderId === '__all__' ? null : vltUI.folderId;
  const childFolders = store.folders.filter((f) => (f.parentId || null) === currentParentId);
  const breadcrumb = (vltUI.folderId && vltUI.folderId !== '__all__')
    ? buildFolderBreadcrumb(vltUI.folderId, store.folders)
    : [];

  // Contadores por pilar
  const kindCounts = { all: store.entities.length };
  VAULT_KINDS.forEach((k) => { kindCounts[k.id] = 0; });
  store.entities.forEach((e) => {
    if (kindCounts[e.kind] !== undefined) kindCounts[e.kind]++;
  });

  // Filtrado combinado
  const q = vltUI.searchQuery.trim().toLowerCase();
  const validFolderSet = (vltUI.folderId && vltUI.folderId !== '__all__')
    ? (vltUI.includeSubfolders ? getDescendantFolderIds(vltUI.folderId, store.folders) : new Set([vltUI.folderId]))
    : null;

  const filtered = store.entities.filter((ent) => {
    if (vltUI.kindFilter !== 'all' && ent.kind !== vltUI.kindFilter) return false;
    if (vltUI.codexFilter !== 'all' && !(ent.codexIds || []).includes(vltUI.codexFilter)) return false;

    if (validFolderSet) {
      if (!ent.folderId || !validFolderSet.has(ent.folderId)) return false;
    }

    if (vltUI.workFilter !== 'all') {
      const eWorks = getEffectiveWorkIdsForEntity(ent);
      if (!eWorks.includes(vltUI.workFilter)) return false;
    } else if (vltUI.franchiseFilter !== 'all') {
      const eFrs = getEffectiveFranchiseIdsForEntity(ent);
      if (!eFrs.includes(vltUI.franchiseFilter)) return false;
    }

    if (q) {
      const verNames = (ent.versions || []).map((v) => `${v.name} ${(v.forms || []).map((f) => f.name).join(' ')}`).join(' ');
      const techNames = (ent.techniques || []).map((t) => t.name).join(' ');
      const hay = `${ent.name} ${ent.alias || ''} ${verNames} ${techNames}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  filtered.sort((a, b) => {
    if (vltUI.sortBy === 'alpha') return (a.name || '').localeCompare(b.name || '');
    if (vltUI.sortBy === 'rating') {
      const ra = Number(getDefinitiveVersion(a)?.rating || a.rating || 0);
      const rb = Number(getDefinitiveVersion(b)?.rating || b.rating || 0);
      return rb - ra || (a.name || '').localeCompare(b.name || '');
    }
    return (b.createdAt || 0) - (a.createdAt || 0);
  });

  return `
    <div class="space-y-4 w-full">
      <!-- Cabecera Principal -->
      <div class="bg-gradient-to-r from-lb-surface via-[#232b35] to-lb-surface p-4 rounded-2xl border border-lb-border flex flex-wrap items-center justify-between gap-3">
        <div class="min-w-0">
          <div class="flex items-center gap-2 flex-wrap">
            <i class="fa-solid fa-vault text-[#feca57] text-lg"></i>
            <h1 class="text-lg sm:text-xl font-extrabold text-white tracking-tight">La Bóveda</h1>
            <span class="text-xs px-2.5 py-0.5 rounded-full bg-lb-elevated text-white font-bold mv-tabular">${filtered.length}</span>
          </div>
          <p class="text-xs text-lb-text mt-0.5">
            Personajes, bestiario, mechas, armas, sistemas de poder y habilidades por capas, siempre anclados a su obra de origen.
          </p>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <button type="button" onclick="VaultHub.openFolderDialog('create')"
                  class="h-9 px-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs font-bold text-white flex items-center gap-1.5">
            <i class="fa-solid fa-folder-plus text-[#feca57]"></i><span>+ Carpeta</span>
          </button>
          <button type="button" onclick="VaultHub.openCodexDialog('create')"
                  class="h-9 px-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs font-bold text-white flex items-center gap-1.5">
            <i class="fa-solid fa-bookmark text-[#c084fc]"></i><span>+ Códice</span>
          </button>
          <button type="button" onclick="VaultHub.openCreateModal()"
                  class="h-9 px-4 rounded-xl bg-[#00e054] hover:bg-[#00c84b] text-black font-extrabold text-xs flex items-center gap-1.5 shadow">
            <i class="fa-solid fa-plus"></i><span>Nueva Entrada</span>
          </button>
        </div>
      </div>

      <!-- Píldoras de los 6 Pilares / Tipos -->
      <div class="flex items-center gap-1.5 overflow-x-auto mv-no-scrollbar pb-0.5">
        <button type="button" onclick="VaultHub.setKindFilter('all')"
                class="flex-shrink-0 px-3 py-2 rounded-xl text-xs font-extrabold border transition-all flex items-center gap-1.5 ${
                  vltUI.kindFilter === 'all'
                    ? 'bg-[#262f3a] text-white border-white/25 shadow'
                    : 'bg-[#181e25] text-[#8c9baa] hover:text-white border-white/[0.06]'
                }">
          <i class="fa-solid fa-layer-group text-[#40bcf4]"></i>
          <span>Todos</span>
          <span class="text-[10px] px-1.5 py-0.5 rounded bg-black/35 mv-tabular">${kindCounts.all}</span>
        </button>

        ${VAULT_KINDS.map((k) => {
          const isAct = vltUI.kindFilter === k.id;
          return `
            <button type="button" onclick="VaultHub.setKindFilter('${k.id}')"
                    class="flex-shrink-0 px-3 py-2 rounded-xl text-xs font-extrabold border transition-all flex items-center gap-1.5 ${
                      isAct
                        ? 'bg-[#262f3a] text-white border-white/25 shadow'
                        : 'bg-[#181e25] text-[#8c9baa] hover:text-white border-white/[0.06]'
                    }">
              <i class="fa-solid ${k.icon}" style="color:${k.color}"></i>
              <span>${esc(k.name)}</span>
              <span class="text-[10px] px-1.5 py-0.5 rounded bg-black/35 mv-tabular">${kindCounts[k.id]}</span>
            </button>
          `;
        }).join('')}
      </div>

      <!-- Explorador de Carpetas Recursivas y Colecciones del Códice -->
      ${(store.folders.length > 0 || store.codex.length > 0) ? `
        <div class="bg-[#171c23] rounded-2xl border border-white/[0.08] p-3 space-y-2.5">
          ${store.folders.length > 0 ? `
            <div class="space-y-2">
              <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div class="flex flex-wrap items-center gap-1.5">
                  <button type="button" onclick="VaultHub.openFolder(null)"
                          class="px-2.5 py-1 rounded-lg font-bold flex items-center gap-1.5 ${
                            vltUI.folderId === null ? 'bg-[#feca57]/20 text-[#feca57] border border-[#feca57]/40' : 'bg-[#101419] text-[#9ab] hover:text-white'
                          }">
                    <i class="fa-solid fa-folder-tree text-[11px]"></i><span>Explorador Raíz</span>
                  </button>
                  <button type="button" onclick="VaultHub.openFolder('__all__')"
                          class="px-2.5 py-1 rounded-lg font-bold ${
                            vltUI.folderId === '__all__' ? 'bg-[#40bcf4]/20 text-[#7dd3fc] border border-[#40bcf4]/40' : 'bg-[#101419] text-[#9ab] hover:text-white'
                          }">
                    Ver plano (Sin carpetas)
                  </button>

                  ${breadcrumb.map((bf) => `
                    <span class="text-[#5b6877]">/</span>
                    <button type="button" onclick="VaultHub.openFolder('${bf.id}')"
                            class="px-2.5 py-1 rounded-lg bg-[#232b36] text-white font-extrabold flex items-center gap-1.5">
                      <i class="fa-solid fa-folder-open text-[11px]" style="color:${bf.color}"></i>
                      <span>${esc(bf.name)}</span>
                    </button>
                  `).join('')}
                </div>

                ${(vltUI.folderId && vltUI.folderId !== '__all__') ? `
                  <div class="flex items-center gap-1.5">
                    <button type="button" onclick="VaultHub.openFolderDialog('create')"
                            class="px-2 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-[11px] font-bold text-white">
                      + Subcarpeta aquí
                    </button>
                    <button type="button" onclick="VaultHub.openFolderDialog('rename', '${vltUI.folderId}')"
                            class="px-2 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-[11px] text-[#9ab] hover:text-white">
                      <i class="fa-solid fa-pen"></i>
                    </button>
                    <button type="button" onclick="VaultHub.deleteFolder('${vltUI.folderId}')"
                            class="px-2 py-1 rounded-lg bg-red-500/15 hover:bg-red-500/30 text-[11px] text-red-300">
                      <i class="fa-solid fa-trash-can"></i>
                    </button>
                  </div>
                ` : ''}
              </div>

              ${(vltUI.folderId !== '__all__' && childFolders.length > 0) ? `
                <div class="flex flex-wrap items-center gap-2 pt-0.5">
                  ${childFolders.map((cf) => {
                    const subSet = getDescendantFolderIds(cf.id, store.folders);
                    const countInFolder = store.entities.filter((e) => e.folderId && subSet.has(e.folderId)).length;
                    return `
                      <button type="button" onclick="VaultHub.openFolder('${cf.id}')"
                              class="px-3 py-1.5 rounded-xl bg-[#101419] hover:bg-[#1e2631] border border-white/[0.08] text-xs font-bold text-white flex items-center gap-2 transition-colors">
                        <i class="fa-solid fa-folder" style="color:${cf.color}"></i>
                        <span>${esc(cf.name)}</span>
                        <span class="text-[10px] px-1.5 py-0.5 rounded bg-white/[0.06] text-[#9ab] mv-tabular">${countInFolder}</span>
                      </button>
                    `;
                  }).join('')}
                </div>
              ` : ''}
            </div>
          ` : ''}

          ${store.codex.length > 0 ? `
            <div class="flex flex-wrap items-center gap-1.5 ${store.folders.length > 0 ? 'pt-2 border-t border-white/[0.06]' : ''}">
              <span class="text-[10.5px] font-extrabold uppercase tracking-wider text-[#c084fc] mr-1">
                <i class="fa-solid fa-bookmark mr-1"></i>Códice:
              </span>
              <button type="button" onclick="VaultHub.setCodexFilter('all')"
                      class="px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                        vltUI.codexFilter === 'all' ? 'bg-[#c084fc] text-black' : 'bg-[#101419] text-[#9ab] hover:text-white'
                      }">Todos</button>
              ${store.codex.map((cx) => {
                const isAct = vltUI.codexFilter === cx.id;
                const cxCnt = store.entities.filter((e) => (e.codexIds || []).includes(cx.id)).length;
                return `
                  <div class="inline-flex items-center rounded-lg overflow-hidden border ${isAct ? 'border-[#c084fc]' : 'border-white/[0.07]'} bg-[#101419]">
                    <button type="button" onclick="VaultHub.setCodexFilter('${cx.id}')"
                            class="px-2.5 py-1 text-[11px] font-bold flex items-center gap-1.5 ${isAct ? 'bg-[#c084fc]/25 text-white' : 'text-[#cbd5e1] hover:text-white'}">
                      <span class="w-2 h-2 rounded-full" style="background:${cx.color}"></span>
                      <span>${esc(cx.name)}</span>
                      <span class="text-[9.5px] text-[#8c9baa] mv-tabular">${cxCnt}</span>
                    </button>
                    ${isAct ? `
                      <button type="button" onclick="VaultHub.deleteCodex('${cx.id}')" title="Eliminar colección"
                              class="px-1.5 py-1 text-[10px] text-red-300 hover:bg-red-500/20">✕</button>
                    ` : ''}
                  </div>
                `;
              }).join('')}
            </div>
          ` : ''}
        </div>
      ` : ''}

      <!-- Barra de Filtros de Origen (Franquicia → Obra) + Buscador + Orden -->
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2">
        <div class="lg:col-span-4 relative">
          <input id="mv-vlt-search-inp" type="text" value="${esc(vltUI.searchQuery)}"
                 oninput="VaultHub.setSearch(this.value)"
                 placeholder="Buscar nombre, versión, forma o técnica..."
                 class="w-full h-9 pl-9 pr-8 rounded-xl bg-lb-surface border border-lb-border text-white text-xs focus:outline-none focus:border-[#00e054]" />
          <i class="fa-solid fa-magnifying-glass absolute left-3 top-2.5 text-lb-text text-xs"></i>
          ${vltUI.searchQuery ? `
            <button type="button" onclick="VaultHub.setSearch('')" class="absolute right-2.5 top-2 text-lb-text hover:text-white text-xs">✕</button>
          ` : ''}
        </div>

        <div class="lg:col-span-3">
          <select onchange="VaultHub.setFranchiseFilter(this.value)"
                  class="w-full h-9 px-2.5 rounded-xl bg-lb-surface border border-lb-border text-white text-xs font-bold focus:outline-none focus:border-[#00e054]">
            <option value="all">🌐 Todas las Franquicias</option>
            ${franchises.map((fr) => `<option value="${fr.id}" ${vltUI.franchiseFilter === fr.id ? 'selected' : ''}>Saga: ${esc(fr.name)}</option>`).join('')}
          </select>
        </div>

        <div class="lg:col-span-3">
          <select onchange="VaultHub.setWorkFilter(this.value)"
                  class="w-full h-9 px-2.5 rounded-xl bg-lb-surface border border-lb-border text-white text-xs font-bold focus:outline-none focus:border-[#00e054]">
            <option value="all">📚 Todas las Obras (${selectableWorks.length})</option>
            ${selectableWorks.map((w) => `<option value="${w.id}" ${vltUI.workFilter === w.id ? 'selected' : ''}>${esc(w.title)}</option>`).join('')}
          </select>
        </div>

        <div class="lg:col-span-2">
          <select onchange="VaultHub.setSortBy(this.value)"
                  class="w-full h-9 px-2.5 rounded-xl bg-lb-surface border border-lb-border text-white text-xs font-bold focus:outline-none">
            <option value="recent" ${vltUI.sortBy === 'recent' ? 'selected' : ''}>🕒 Recientes</option>
            <option value="alpha" ${vltUI.sortBy === 'alpha' ? 'selected' : ''}>🔤 A → Z</option>
            <option value="rating" ${vltUI.sortBy === 'rating' ? 'selected' : ''}>★ Mejor Nota</option>
          </select>
        </div>
      </div>

      <!-- Cuadrícula de Entradas -->
      ${filtered.length === 0 ? `
        <div class="py-12 px-4 rounded-2xl bg-lb-surface/40 border border-dashed border-lb-border text-center space-y-3">
          <div class="w-12 h-12 rounded-2xl bg-lb-elevated mx-auto flex items-center justify-center text-[#feca57]">
            <i class="fa-solid fa-vault text-lg"></i>
          </div>
          <div class="space-y-1">
            <h3 class="text-sm font-extrabold text-white">No hay entradas visibles en esta vista</h3>
            <p class="text-xs text-lb-text max-w-md mx-auto">
              Crea personajes, criaturas, mechas, armas, sistemas de poder o habilidades anclados a tus obras, o limpia los filtros activos.
            </p>
          </div>
          <div class="flex flex-wrap justify-center gap-2">
            ${(vltUI.kindFilter !== 'all' || vltUI.franchiseFilter !== 'all' || vltUI.workFilter !== 'all' || vltUI.codexFilter !== 'all' || vltUI.searchQuery || vltUI.folderId) ? `
              <button type="button" onclick="VaultHub.clearFilters()"
                      class="px-3.5 py-2 rounded-xl bg-lb-elevated text-white text-xs font-bold">
                Ver toda La Bóveda
              </button>
            ` : ''}
            <button type="button" onclick="VaultHub.openCreateModal()"
                    class="px-4 py-2 rounded-xl bg-[#00e054] text-black text-xs font-extrabold inline-flex items-center gap-1.5">
              <i class="fa-solid fa-plus"></i><span>Crear Entrada</span>
            </button>
          </div>
        </div>
      ` : `
        <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3">
          ${filtered.map((ent) => renderVaultEntityCardHTML(ent, store)).join('')}
        </div>
      `}
    </div>
  `;
}

function renderVaultEntityCardHTML(ent, store) {
  const kindMeta = getVaultKindMeta(ent.kind);
  const defVer = getDefinitiveVersion(ent);
  const vis = resolveEntityVisual(ent);
  const rating = Number(defVer?.rating || ent.rating || 0);

  const workIds = getEffectiveWorkIdsForEntity(ent);
  const firstWork = workIds[0] ? getWorkById(workIds[0]) : null;
  const frList = getFranchiseList();
  const firstFr = !firstWork && ent.franchiseIds?.[0]
    ? frList.find((f) => f.id === ent.franchiseIds[0])
    : null;
  const originText = firstWork
    ? (workIds.length > 1 ? `${firstWork.title} (+${workIds.length - 1})` : firstWork.title)
    : (firstFr ? `Saga: ${firstFr.name}` : 'Sin origen');

  const versionsCount = (ent.versions || []).length;
  const formsCount = (ent.versions || []).reduce((acc, v) => acc + (v.forms?.length || 0), 0);
  const techsCount = (ent.techniques || []).length;
  const linksCount = store.links.filter((l) => l.sourceId === ent.id || l.targetId === ent.id).length;
  const parentSys = ent.parentSystemId ? getVaultEntityById(ent.parentSystemId) : null;

  return `
    <article onclick="VaultHub.openEntity('${ent.id}')"
             class="group bg-[#181e26] hover:bg-[#202833] border border-white/[0.08] hover:border-white/25 rounded-2xl overflow-hidden cursor-pointer flex flex-col shadow-lg transition-all min-w-0">
      <div class="relative aspect-[3/4] bg-[#0f1318] overflow-hidden flex items-center justify-center">
        ${vis.coverData
          ? `<img src="${vis.coverData}" alt="${esc(ent.name)}" loading="lazy" decoding="async"
                  class="w-full h-full object-cover ${vis.inherited ? 'opacity-80' : ''} group-hover:scale-105 transition-transform duration-300" />`
          : `<i class="fa-solid ${kindMeta.icon} text-3xl opacity-35" style="color:${kindMeta.color}"></i>`
        }

        <span class="absolute top-2 left-2 px-1.5 py-0.5 rounded-md bg-black/80 border border-white/15 text-[9px] font-black uppercase flex items-center gap-1"
              style="color:${kindMeta.color}">
          <i class="fa-solid ${kindMeta.icon} text-[8px]"></i><span>${esc(kindMeta.short)}</span>
        </span>

        ${rating > 0 ? `
          <span class="absolute top-2 right-2 px-1.5 py-0.5 rounded-md bg-black/85 border border-white/15 text-[10px] font-black mv-tabular"
                style="color:${getTrafficColor(rating)}">
            ★ ${rating.toFixed(1)}
          </span>
        ` : ''}

        ${vis.inherited && vis.coverData ? `
          <div class="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black via-black/85 to-transparent pt-6 pb-1.5 px-2">
            <span class="block text-[9px] font-bold text-[#9ab] truncate">Ref: ${esc(vis.sourceLabel)}</span>
          </div>
        ` : ''}
      </div>

      <div class="p-2.5 flex-1 flex flex-col justify-between gap-1.5 min-w-0">
        <div class="min-w-0">
          <h3 class="text-xs font-extrabold text-white truncate leading-snug" title="${esc(ent.name)}">${esc(ent.name)}</h3>
          ${parentSys
            ? `<div class="text-[10px] text-[#c084fc] font-bold truncate">⚛ ${esc(parentSys.name)}</div>`
            : ent.alias
              ? `<div class="text-[10px] text-[#8c9baa] truncate">${esc(ent.alias)}</div>`
              : ''}
        </div>

        <div class="space-y-1.5 pt-1 border-t border-white/[0.06]">
          <div class="text-[10px] font-semibold text-[#7dd3fc] truncate" title="${esc(originText)}">
            <i class="fa-solid fa-anchor text-[8.5px] mr-1 opacity-75"></i>${esc(originText)}
          </div>

          <div class="flex flex-wrap items-center gap-1 text-[9.5px] font-bold text-[#9ab] mv-tabular">
            ${versionsCount > 1 ? `<span class="px-1.5 py-[1px] rounded bg-white/[0.06] text-white">${versionsCount} vers.</span>` : ''}
            ${formsCount > 0 ? `<span class="px-1.5 py-[1px] rounded bg-amber-400/15 text-amber-300">${formsCount} form.</span>` : ''}
            ${techsCount > 0 ? `<span class="px-1.5 py-[1px] rounded bg-[#00e054]/15 text-[#00e054]">${techsCount} téc.</span>` : ''}
            ${linksCount > 0 ? `<span class="px-1.5 py-[1px] rounded bg-[#40bcf4]/15 text-[#7dd3fc]"><i class="fa-solid fa-link text-[8px] mr-0.5"></i>${linksCount}</span>` : ''}
          </div>
        </div>
      </div>
    </article>
  `;
}

/* --------------------------------------------------------------------------
 * 2. PERFIL MAESTRO POR CAPAS (VERSIONES → FORMAS + HEXÁGONO + TÉCNICAS + LINKS)
 * -------------------------------------------------------------------------- */
function buildRadarHexagonSVG(baseStats, overlayFormStats = null) {
  const size = 230;
  const cx = size / 2;
  const cy = size / 2;
  const maxR = 78;

  const pointAt = (idx, val10) => {
    const angle = (-Math.PI / 2) + (idx * (Math.PI * 2) / 6);
    const r = (Math.max(0, Math.min(10, Number(val10 || 0))) / 10) * maxR;
    return [cx + r * Math.cos(angle), cy + r * Math.sin(angle)];
  };

  const rings = [0.25, 0.5, 0.75, 1].map((pct) => {
    const pts = VAULT_COMBAT_AXES.map((_, i) => {
      const [x, y] = pointAt(i, pct * 10);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    }).join(' ');
    return `<polygon points="${pts}" fill="none" stroke="rgba(255,255,255,0.11)" stroke-width="1" />`;
  }).join('');

  const spokes = VAULT_COMBAT_AXES.map((ax, i) => {
    const [x, y] = pointAt(i, 10);
    const [lx, ly] = pointAt(i, 12.4);
    return `
      <line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="rgba(255,255,255,0.1)" stroke-width="1" />
      <text x="${lx.toFixed(1)}" y="${(ly + 3).toFixed(1)}" fill="#cbd5e1" font-size="10" font-weight="800" text-anchor="middle">${ax.short}</text>
    `;
  }).join('');

  const basePts = VAULT_COMBAT_AXES.map((ax, i) => {
    const [x, y] = pointAt(i, baseStats?.[ax.id] || 0);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');

  const hasFormOverlay = overlayFormStats && VAULT_COMBAT_AXES.some((ax) => Number(overlayFormStats[ax.id] || 0) > 0);
  const formPts = hasFormOverlay
    ? VAULT_COMBAT_AXES.map((ax, i) => {
        const [x, y] = pointAt(i, overlayFormStats[ax.id] || 0);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      }).join(' ')
    : '';

  return `
    <svg viewBox="0 0 ${size} ${size}" class="w-48 h-48 sm:w-52 sm:h-52 mx-auto select-none">
      ${rings}
      ${spokes}
      <polygon points="${basePts}"
               fill="rgba(64,188,244,0.24)"
               stroke="#40bcf4"
               stroke-width="2" />
      ${hasFormOverlay ? `
        <polygon points="${formPts}"
                 fill="rgba(254,202,87,0.28)"
                 stroke="#feca57"
                 stroke-width="2.2" />
      ` : ''}
    </svg>
  `;
}

function renderMasterProfileHTML(ent, store) {
  const kindMeta = getVaultKindMeta(ent.kind);
  const versions = ent.versions || [];
  let activeVer = versions.find((v) => v.id === vltUI.activeVersionId) || getDefinitiveVersion(ent) || versions[0];
  if (activeVer) vltUI.activeVersionId = activeVer.id;

  const forms = activeVer?.forms || [];
  const activeForm = vltUI.activeFormId ? (forms.find((f) => f.id === vltUI.activeFormId) || null) : null;
  if (vltUI.activeFormId && !activeForm) vltUI.activeFormId = null;

  const vis = resolveEntityVisual(ent, {
    versionId: activeVer?.id || null,
    formId: activeForm?.id || null
  });

  const childAbilities = ent.kind === 'system'
    ? store.entities.filter((x) => x.parentSystemId === ent.id)
    : [];

  const entityLinks = store.links.filter((l) => l.sourceId === ent.id || l.targetId === ent.id);
  const totalPhotos = (activeVer?.photos || []).length;
  const activeRating = activeForm
    ? Number(activeForm.rating || activeVer?.rating || 0)
    : Number(activeVer?.rating || ent.rating || 0);

  return `
    <div class="space-y-4 w-full">
      <!-- Barra Superior de Retorno -->
      <div class="flex flex-wrap items-center justify-between gap-2">
        <button type="button" onclick="VaultHub.closeEntity()"
                class="h-9 px-3.5 rounded-xl bg-lb-surface hover:bg-lb-elevated border border-lb-border text-xs font-extrabold text-white flex items-center gap-2">
          <i class="fa-solid fa-arrow-left"></i><span>Volver a La Bóveda</span>
        </button>

        <div class="flex items-center gap-2">
          <button type="button" onclick="VaultHub.openCreateModal({ linkFromEntityId: '${ent.id}', linkFromVersionId: '${activeVer?.id || ''}' })"
                  class="h-9 px-3 rounded-xl bg-[#00e054]/15 hover:bg-[#00e054] text-[#00e054] hover:text-black border border-[#00e054]/40 text-xs font-extrabold transition-colors flex items-center gap-1.5">
            <i class="fa-solid fa-wand-magic-sparkles"></i><span>+ Crear y vincular ficha</span>
          </button>
          <button type="button" onclick="VaultHub.deleteEntity('${ent.id}')"
                  class="h-9 px-3 rounded-xl bg-red-500/15 hover:bg-red-500/30 text-red-300 text-xs font-bold">
            <i class="fa-solid fa-trash-can"></i>
          </button>
        </div>
      </div>

      <!-- Cabecera del Perfil Maestro + Selector de Capas (Versiones y Formas) -->
      <div class="rounded-2xl bg-[#181e26] border border-white/10 p-4 sm:p-5 shadow-xl space-y-4">
        <div class="flex flex-col sm:flex-row gap-4 items-center sm:items-start">
          <!-- Retrato Dinámico según Versión/Forma activa -->
          <div class="w-28 sm:w-32 aspect-[3/4] rounded-2xl overflow-hidden bg-[#0e1217] border border-white/15 flex-shrink-0 relative shadow-xl">
            ${vis.coverData
              ? `<img src="${vis.coverData}" class="w-full h-full object-cover" />`
              : `<div class="w-full h-full flex items-center justify-center"><i class="fa-solid ${kindMeta.icon} text-3xl opacity-40" style="color:${kindMeta.color}"></i></div>`
            }
            ${vis.inherited && vis.coverData ? `
              <span class="absolute bottom-1.5 inset-x-1.5 px-1.5 py-0.5 rounded bg-black/85 text-[9px] font-bold text-[#9ab] text-center truncate">
                Img: ${esc(vis.sourceLabel)}
              </span>
            ` : ''}
          </div>

          <div class="flex-1 min-w-0 space-y-3 w-full text-center sm:text-left">
            <div class="flex flex-wrap items-center justify-center sm:justify-start gap-2">
              <span class="px-2.5 py-0.5 rounded-lg bg-black/50 border border-white/10 text-[11px] font-black uppercase flex items-center gap-1.5"
                    style="color:${kindMeta.color}">
                <i class="fa-solid ${kindMeta.icon}"></i><span>${esc(kindMeta.singular)}</span>
              </span>

              ${ent.parentSystemId ? (() => {
                const sys = getVaultEntityById(ent.parentSystemId);
                return sys ? `
                  <button type="button" onclick="VaultHub.openEntity('${sys.id}')"
                          class="px-2.5 py-0.5 rounded-lg bg-[#c084fc]/15 hover:bg-[#c084fc]/30 border border-[#c084fc]/40 text-[#e9d5ff] text-[11px] font-extrabold">
                    ⚛ Sistema: ${esc(sys.name)}
                  </button>
                ` : '';
              })() : ''}

              ${activeRating > 0 ? `
                <span class="px-2.5 py-0.5 rounded-lg bg-black/50 border border-white/10 text-xs font-black mv-tabular"
                      style="color:${getTrafficColor(activeRating)}">
                  ★ ${activeRating.toFixed(1)} / 10
                </span>
              ` : ''}
            </div>

            <div>
              <h1 class="text-xl sm:text-2xl font-black text-white tracking-tight">${esc(ent.name)}</h1>
              ${ent.alias ? `<p class="text-xs font-semibold text-[#9ab]">${esc(ent.alias)}</p>` : ''}
            </div>

            <!-- CAPA 1: Selector de Versiones -->
            <div class="space-y-1.5 pt-1">
              <div class="flex flex-wrap items-center justify-center sm:justify-start gap-1.5">
                <span class="text-[10px] font-extrabold uppercase tracking-wider text-[#8c9baa] mr-1">Versiones:</span>
                ${versions.map((v) => {
                  const isAct = activeVer && v.id === activeVer.id;
                  return `
                    <button type="button" onclick="VaultHub.selectVersion('${v.id}')"
                            class="px-2.5 py-1 rounded-xl text-xs font-extrabold border transition-all flex items-center gap-1.5 ${
                              isAct
                                ? 'bg-[#40bcf4] text-black border-[#40bcf4] shadow'
                                : 'bg-[#101419] text-[#cbd5e1] hover:text-white border-white/10'
                            }">
                      ${v.isDefinitive ? `<i class="fa-solid fa-crown text-[10px] ${isAct ? 'text-black' : 'text-amber-400'}" title="Versión Definitiva"></i>` : ''}
                      <span>${esc(v.name)}</span>
                    </button>
                  `;
                }).join('')}

                <button type="button" onclick="VaultHub.openAddVersionModal()"
                        class="px-2.5 py-1 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-dashed border-white/15 text-xs font-bold text-[#9ab] hover:text-white">
                  + Versión
                </button>
              </div>

              <!-- CAPA 2: Selector de Formas / Transformaciones de la Versión Activa -->
              <div class="flex flex-wrap items-center justify-center sm:justify-start gap-1.5">
                <span class="text-[10px] font-extrabold uppercase tracking-wider text-[#8c9baa] mr-1">Formas / Fases:</span>
                <button type="button" onclick="VaultHub.selectForm(null)"
                        class="px-2.5 py-1 rounded-lg text-[11px] font-extrabold border ${
                          !activeForm ? 'bg-amber-400 text-black border-amber-400' : 'bg-[#101419] text-[#9ab] hover:text-white border-white/10'
                        }">
                  Estado Base
                </button>
                ${forms.map((fm) => {
                  const isAct = activeForm && fm.id === activeForm.id;
                  return `
                    <button type="button" onclick="VaultHub.selectForm('${fm.id}')"
                            class="px-2.5 py-1 rounded-lg text-[11px] font-extrabold border ${
                              isAct ? 'bg-amber-400 text-black border-amber-400' : 'bg-[#101419] text-[#cbd5e1] hover:text-white border-white/10'
                            }">
                      ⚡ ${esc(fm.name)}
                    </button>
                  `;
                }).join('')}
                <button type="button" onclick="VaultHub.openAddFormModal()"
                        class="px-2 py-1 rounded-lg bg-white/[0.05] hover:bg-white/[0.12] text-[11px] font-bold text-amber-300">
                  + Forma / Evolución
                </button>
              </div>
            </div>
          </div>
        </div>

        <!-- Sub-pestañas del Perfil Maestro -->
        <div class="flex items-center gap-1 pt-2 border-t border-white/[0.08] overflow-x-auto mv-no-scrollbar">
          ${[
            { id: 'overview',   label: 'Datos y Anclas',     icon: 'fa-anchor',       color: '#40bcf4' },
            { id: 'links',      label: `Vínculos (${entityLinks.length + childAbilities.length})`, icon: 'fa-link', color: '#00e054' },
            { id: 'techniques', label: `Técnicas (${(ent.techniques || []).length})`, icon: 'fa-bolt', color: '#feca57' },
            { id: 'combat',     label: 'Combate y Escritura', icon: 'fa-chart-radar fa-bullseye', color: '#f43f5e' },
            { id: 'gallery',    label: `Galería (${totalPhotos})`, icon: 'fa-images', color: '#c084fc' }
          ].map((tb) => `
            <button type="button" onclick="VaultHub.setProfileTab('${tb.id}')"
                    class="flex-shrink-0 px-3 py-2 rounded-xl text-xs font-extrabold transition-colors flex items-center gap-1.5 ${
                      vltUI.profileTab === tb.id ? 'bg-[#262f3a] text-white shadow' : 'text-[#8c9baa] hover:text-white'
                    }">
              <i class="fa-solid ${tb.icon}" style="color:${tb.color}"></i>
              <span>${esc(tb.label)}</span>
            </button>
          `).join('')}
        </div>
      </div>

      <!-- Contenido de la Sub-pestaña Activa -->
      ${vltUI.profileTab === 'overview'   ? renderProfileOverviewTab(ent, activeVer, activeForm, store) : ''}
      ${vltUI.profileTab === 'links'      ? renderProfileLinksTab(ent, activeVer, store, childAbilities, entityLinks) : ''}
      ${vltUI.profileTab === 'techniques' ? renderProfileTechniquesTab(ent) : ''}
      ${vltUI.profileTab === 'combat'     ? renderProfileCombatAndQualityTab(ent, activeVer, activeForm) : ''}
      ${vltUI.profileTab === 'gallery'    ? renderProfileGalleryTab(ent, activeVer) : ''}
    </div>
  `;
}

function renderProfileOverviewTab(ent, activeVer, activeForm, store) {
  const systems = store.entities.filter((x) => x.kind === 'system' && x.id !== ent.id);
  const franchises = getFranchiseList();
  const allWorks = (appState.items || []).slice().sort((a, b) => (a.title || '').localeCompare(b.title || ''));
  const verWorkSet = new Set(activeVer?.workIds || []);
  const entFrSet = new Set(ent.franchiseIds || []);
  const entCodexSet = new Set(ent.codexIds || []);

  return `
    <div class="grid grid-cols-1 lg:grid-cols-12 gap-4">
      <!-- Columna Izquierda: Datos del Maestro + Versión/Forma activa -->
      <div class="lg:col-span-7 space-y-4">
        <div class="bg-[#181e26] rounded-2xl border border-white/[0.08] p-4 space-y-3">
          <h3 class="text-xs font-black uppercase tracking-wider text-[#40bcf4]">Identidad del Perfil Maestro</h3>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label class="block text-[10px] font-bold uppercase text-[#8c9baa] mb-1">Nombre Principal</label>
              <input id="mv-vlt-edit-name" type="text" value="${esc(ent.name)}"
                     onchange="VaultHub.saveMasterBasics()"
                     class="w-full h-9 px-3 rounded-xl bg-[#101419] border border-white/10 text-white text-xs font-extrabold focus:outline-none focus:border-[#00e054]" />
            </div>
            <div>
              <label class="block text-[10px] font-bold uppercase text-[#8c9baa] mb-1">Alias / Título / Rol</label>
              <input id="mv-vlt-edit-alias" type="text" value="${esc(ent.alias || '')}" placeholder="Ej: Usuario de Stand, Rey de los Monstruos..."
                     onchange="VaultHub.saveMasterBasics()"
                     class="w-full h-9 px-3 rounded-xl bg-[#101419] border border-white/10 text-white text-xs focus:outline-none focus:border-[#00e054]" />
            </div>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div>
              <label class="block text-[10px] font-bold uppercase text-[#8c9baa] mb-1">Pilar / Tipo</label>
              <select id="mv-vlt-edit-kind" onchange="VaultHub.saveMasterBasics()"
                      class="w-full h-9 px-2.5 rounded-xl bg-[#101419] border border-white/10 text-white text-xs font-bold">
                ${VAULT_KINDS.map((k) => `<option value="${k.id}" ${ent.kind === k.id ? 'selected' : ''}>${esc(k.singular)}</option>`).join('')}
              </select>
            </div>

            <div>
              <label class="block text-[10px] font-bold uppercase text-[#8c9baa] mb-1">Carpeta en Bóveda</label>
              <select id="mv-vlt-edit-folder" onchange="VaultHub.saveMasterBasics()"
                      class="w-full h-9 px-2.5 rounded-xl bg-[#101419] border border-white/10 text-white text-xs font-semibold">
                <option value="">Raíz principal</option>
                ${store.folders.map((f) => `
                  <option value="${f.id}" ${ent.folderId === f.id ? 'selected' : ''}>
                    📁 ${esc(buildFolderPathLabel(f.id, store.folders))}
                  </option>
                `).join('')}
              </select>
            </div>

            <div>
              <label class="block text-[10px] font-bold uppercase text-[#c084fc] mb-1">Sistema de Poder Padre</label>
              <select id="mv-vlt-edit-sys" onchange="VaultHub.saveMasterBasics()"
                      class="w-full h-9 px-2.5 rounded-xl bg-[#101419] border border-white/10 text-white text-xs font-semibold">
                <option value="">Ninguno / Independiente</option>
                ${systems.map((s) => `<option value="${s.id}" ${ent.parentSystemId === s.id ? 'selected' : ''}>⚛ ${esc(s.name)}</option>`).join('')}
              </select>
            </div>
          </div>
        </div>

        <!-- Detalle de la Versión o Forma Seleccionada -->
        ${activeForm ? `
          <div class="bg-[#181e26] rounded-2xl border border-amber-400/40 p-4 space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h3 class="text-xs font-black uppercase tracking-wider text-amber-400">
                ⚡ Editando Forma / Fase: ${esc(activeForm.name)}
              </h3>
              <button type="button" onclick="VaultHub.deleteForm('${activeForm.id}')"
                      class="px-2.5 py-1 rounded-lg bg-red-500/15 hover:bg-red-500/30 text-red-300 text-[11px] font-bold">
                Eliminar Forma
              </button>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label class="block text-[10px] font-bold uppercase text-[#8c9baa] mb-1">Nombre de la Forma</label>
                <input type="text" value="${esc(activeForm.name)}"
                       onchange="VaultHub.updateFormField('${activeForm.id}', 'name', this.value)"
                       class="w-full h-9 px-3 rounded-xl bg-[#101419] border border-white/10 text-white text-xs font-bold" />
              </div>
              <div>
                <label class="block text-[10px] font-bold uppercase text-[#8c9baa] mb-1">Calificación (0.0 – 10.0)</label>
                <input type="number" min="0" max="10" step="0.1"
                       value="${activeForm.rating > 0 ? activeForm.rating : ''}" placeholder="0.0"
                       onchange="VaultHub.updateFormField('${activeForm.id}', 'rating', this.value)"
                       class="w-full h-9 px-3 rounded-xl bg-[#101419] border border-white/10 text-white text-xs font-extrabold mv-tabular" />
              </div>
            </div>

            <div class="flex flex-wrap items-center gap-2">
              <label class="cursor-pointer h-8 px-3 rounded-xl bg-[#262f3a] hover:bg-[#323e4c] text-white text-xs font-bold flex items-center gap-1.5">
                <i class="fa-solid fa-image text-amber-400"></i>
                <span>${activeForm.coverData ? 'Cambiar imagen de esta forma' : 'Imagen propia para esta forma (opcional)'}</span>
                <input type="file" accept="image/*" class="hidden" onchange="VaultHub.uploadFormCover(event, '${activeForm.id}')" />
              </label>
              ${activeForm.coverData ? `
                <button type="button" onclick="VaultHub.clearFormCover('${activeForm.id}')"
                        class="h-8 px-2.5 rounded-xl bg-white/[0.06] text-xs text-[#9ab] hover:text-white">
                  Heredar de la versión
                </button>
              ` : ''}
            </div>

            <textarea rows="3" placeholder="Condiciones de activación, habilidades nuevas, cambios o notas de esta transformación..."
                      onchange="VaultHub.updateFormField('${activeForm.id}', 'note', this.value)"
                      class="w-full p-3 rounded-xl bg-[#101419] border border-white/10 text-white text-xs focus:outline-none resize-none">${esc(activeForm.note || '')}</textarea>
          </div>
        ` : activeVer ? `
          <div class="bg-[#181e26] rounded-2xl border border-white/[0.08] p-4 space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h3 class="text-xs font-black uppercase tracking-wider text-white">
                Versión Activa: <span class="text-[#40bcf4]">${esc(activeVer.name)}</span>
              </h3>
              <div class="flex items-center gap-1.5">
                ${!activeVer.isDefinitive ? `
                  <button type="button" onclick="VaultHub.setDefinitiveVersion('${activeVer.id}')"
                          class="px-2.5 py-1 rounded-lg bg-amber-400/15 hover:bg-amber-400 text-amber-300 hover:text-black text-[11px] font-extrabold transition-colors">
                    👑 Marcar Definitiva
                  </button>
                ` : `
                  <span class="px-2.5 py-1 rounded-lg bg-amber-400/20 text-amber-300 text-[10.5px] font-black">👑 Versión Definitiva</span>
                `}
                ${ent.versions.length > 1 ? `
                  <button type="button" onclick="VaultHub.deleteVersion('${activeVer.id}')"
                          class="px-2.5 py-1 rounded-lg bg-red-500/15 hover:bg-red-500/30 text-red-300 text-[11px] font-bold">
                    Eliminar versión
                  </button>
                ` : ''}
              </div>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label class="block text-[10px] font-bold uppercase text-[#8c9baa] mb-1">Nombre de Versión</label>
                <input type="text" value="${esc(activeVer.name)}"
                       onchange="VaultHub.updateVersionField('${activeVer.id}', 'name', this.value)"
                       placeholder="Ej: Parte 3, FES, Era Heisei, Pre-Timeskip..."
                       class="w-full h-9 px-3 rounded-xl bg-[#101419] border border-white/10 text-white text-xs font-bold" />
              </div>
              <div>
                <label class="block text-[10px] font-bold uppercase text-[#8c9baa] mb-1">Calificación (0.0 – 10.0)</label>
                <input type="number" min="0" max="10" step="0.1"
                       value="${activeVer.rating > 0 ? activeVer.rating : ''}" placeholder="0.0"
                       onchange="VaultHub.updateVersionField('${activeVer.id}', 'rating', this.value)"
                       class="w-full h-9 px-3 rounded-xl bg-[#101419] border border-white/10 text-white text-xs font-extrabold mv-tabular" />
              </div>
            </div>

            <textarea rows="3" placeholder="Notas, hazañas, diferencias mecánicas o resumen de esta versión..."
                      onchange="VaultHub.updateVersionField('${activeVer.id}', 'notes', this.value)"
                      class="w-full p-3 rounded-xl bg-[#101419] border border-white/10 text-white text-xs focus:outline-none resize-none">${esc(activeVer.notes || '')}</textarea>
          </div>
        ` : ''}
      </div>

      <!-- Columna Derecha: Anclaje Obligatorio a Obras / Franquicias + Códice -->
      <div class="lg:col-span-5 space-y-4">
        <div class="bg-[#181e26] rounded-2xl border border-white/[0.08] p-4 space-y-3">
          <div>
            <h3 class="text-xs font-black uppercase tracking-wider text-[#00e054] flex items-center gap-1.5">
              <i class="fa-solid fa-anchor"></i><span>Obras Ancladas a "${esc(activeVer?.name || 'Base')}"</span>
            </h3>
            <p class="text-[11px] text-[#8c9baa] mt-0.5">
              Selecciona en qué entregas aparece esta versión (para filtrar limpio en Tier Lists).
            </p>
          </div>

          <div class="max-h-52 overflow-y-auto space-y-1 pr-1">
            ${allWorks.map((w) => {
              const isChecked = verWorkSet.has(w.id);
              return `
                <label class="flex items-center gap-2.5 p-1.5 rounded-xl cursor-pointer transition-colors ${
                  isChecked ? 'bg-[#00e054]/12 border border-[#00e054]/35' : 'bg-[#101419] hover:bg-[#151b22] border border-white/[0.05]'
                }">
                  <input type="checkbox" ${isChecked ? 'checked' : ''}
                         onchange="VaultHub.toggleVersionWork('${activeVer.id}', '${w.id}')"
                         class="accent-[#00e054] rounded" />
                  <img src="${w.coverData || ''}" class="w-6 h-8 rounded object-cover bg-[#1b2128] flex-shrink-0" />
                  <span class="text-xs font-bold text-white truncate flex-1">${esc(w.title)}</span>
                  ${w.gotyYear ? `<span class="text-[10px] text-[#8c9baa] mv-tabular">${esc(w.gotyYear)}</span>` : ''}
                </label>
              `;
            }).join('')}
          </div>

          ${franchises.length > 0 ? `
            <div class="pt-2.5 border-t border-white/[0.07] space-y-1.5">
              <span class="block text-[10px] font-bold uppercase text-[#8c9baa]">Anclar a Franquicia Completa (Útil en Sistemas o Armas globales)</span>
              <div class="flex flex-wrap gap-1.5">
                ${franchises.map((fr) => {
                  const on = entFrSet.has(fr.id);
                  return `
                    <button type="button" onclick="VaultHub.toggleEntityFranchise('${fr.id}')"
                            class="px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                              on ? 'bg-lb-orange text-black border-lb-orange' : 'bg-[#101419] text-[#9ab] hover:text-white border-white/10'
                            }">${esc(fr.name)}</button>
                  `;
                }).join('')}
              </div>
            </div>
          ` : ''}
        </div>

        <!-- Etiquetas Transversales del Códice -->
        <div class="bg-[#181e26] rounded-2xl border border-white/[0.08] p-4 space-y-2.5">
          <div class="flex items-center justify-between">
            <h3 class="text-xs font-black uppercase tracking-wider text-[#c084fc]">Colecciones del Códice</h3>
            <button type="button" onclick="VaultHub.openCodexDialog('create')" class="text-[11px] font-bold text-[#c084fc] hover:underline">+ Crear</button>
          </div>
          ${store.codex.length === 0 ? `
            <p class="text-[11px] text-[#7c8a99]">Crea etiquetas del Códice (ej. "Vampiros", "Kaijus", "Usuarios de Fuego") para agrupar crossovers sin perder el ancla a su obra.</p>
          ` : `
            <div class="flex flex-wrap gap-1.5">
              ${store.codex.map((cx) => {
                const on = entCodexSet.has(cx.id);
                return `
                  <button type="button" onclick="VaultHub.toggleEntityCodex('${cx.id}')"
                          class="px-2.5 py-1 rounded-lg text-xs font-bold border transition-colors ${
                            on ? 'bg-[#c084fc] text-black border-[#c084fc]' : 'bg-[#101419] text-[#9ab] hover:text-white border-white/10'
                          }">${esc(cx.name)}</button>
                `;
              }).join('')}
            </div>
          `}
        </div>
      </div>
    </div>
  `;
}

/* --------------------------------------------------------------------------
 * SUB-PESTAÑA 2: VÍNCULOS BIDIRECCIONALES (USUARIOS ↔ HABILIDADES / ARMAS / ETC)
 * -------------------------------------------------------------------------- */
function renderProfileLinksTab(ent, activeVer, store, childAbilities, entityLinks) {
  // Links donde esta entidad es el Usuario / Portador (sourceId === ent.id)
  const outgoing = entityLinks.filter((l) => l.sourceId === ent.id);
  // Links donde esta entidad es la Habilidad / Arma / Sistema / Unidad usada por otros (targetId === ent.id)
  const incoming = entityLinks.filter((l) => l.targetId === ent.id);

  const renderLinkedCard = (lk, otherEnt, direction) => {
    if (!otherEnt) return '';
    const km = getVaultKindMeta(otherEnt.kind);
    const vis = resolveEntityVisual(otherEnt);
    const scopedVer = direction === 'out'
      ? (lk.sourceVersionId ? (ent.versions || []).find((v) => v.id === lk.sourceVersionId) : null)
      : (lk.sourceVersionId ? (otherEnt.versions || []).find((v) => v.id === lk.sourceVersionId) : null);

    const targetTechs = direction === 'out' ? (otherEnt.techniques || []) : (ent.techniques || []);
    const masteredSet = new Set(lk.techIds || []);

    return `
      <div class="p-3 rounded-xl bg-[#11161d] border border-white/[0.08] space-y-2.5">
        <div class="flex items-center justify-between gap-2.5">
          <div onclick="VaultHub.openEntity('${otherEnt.id}')" class="flex items-center gap-2.5 min-w-0 cursor-pointer group">
            <div class="w-10 h-13 rounded-lg overflow-hidden bg-[#1b222c] border border-white/15 flex-shrink-0">
              ${vis.coverData ? `<img src="${vis.coverData}" class="w-full h-full object-cover" />` : ''}
            </div>
            <div class="min-w-0">
              <div class="flex flex-wrap items-center gap-1.5">
                <span class="text-[9.5px] font-black uppercase px-1.5 py-0.5 rounded bg-black/50" style="color:${km.color}">
                  <i class="fa-solid ${km.icon} mr-0.5"></i>${esc(km.short)}
                </span>
                <span class="text-[10px] font-extrabold px-1.5 py-0.5 rounded bg-white/[0.07] text-[#dce4ec]">${esc(lk.relation)}</span>
                ${scopedVer ? `<span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#40bcf4]/15 text-[#7dd3fc]">Ver: ${esc(scopedVer.name)}</span>` : ''}
              </div>
              <div class="text-xs sm:text-sm font-extrabold text-white group-hover:text-[#00e054] truncate mt-0.5">
                ${esc(otherEnt.name)}
              </div>
            </div>
          </div>

          <button type="button" onclick="VaultHub.deleteLink('${lk.id}')" title="Desvincular"
                  class="w-7 h-7 rounded-lg text-[#6e7d8c] hover:text-red-400 hover:bg-red-500/10 text-xs flex-shrink-0">
            ✕
          </button>
        </div>

        ${targetTechs.length > 0 ? `
          <div class="pt-2 border-t border-white/[0.06] space-y-1">
            <span class="block text-[10px] font-bold text-[#8c9baa]">Técnicas dominadas en este vínculo:</span>
            <div class="flex flex-wrap gap-1.5">
              ${targetTechs.map((tc) => {
                const hasIt = masteredSet.has(tc.id);
                return `
                  <button type="button" onclick="VaultHub.toggleLinkTech('${lk.id}', '${tc.id}')"
                          class="px-2 py-0.5 rounded-md text-[10.5px] font-bold border transition-colors ${
                            hasIt
                              ? 'bg-[#00e054]/20 text-[#00e054] border-[#00e054]/45'
                              : 'bg-[#181f28] text-[#7c8a99] hover:text-white border-white/[0.06]'
                          }">
                    ${hasIt ? '✓ ' : '+ '}${esc(tc.name)}
                  </button>
                `;
              }).join('')}
            </div>
          </div>
        ` : ''}
      </div>
    `;
  };

  return `
    <div class="space-y-4">
      <div class="bg-[#181e26] rounded-2xl border border-white/[0.08] p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 class="text-sm font-black text-white">Red de Vínculos Bidireccionales</h3>
          <p class="text-xs text-[#8c9baa]">Cada arma, habilidad, sistema, mecha o invocación vinculada conserva su propia entrada individual.</p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <button type="button" onclick="VaultHub.openLinkExistingModal()"
                  class="h-9 px-3.5 rounded-xl bg-[#40bcf4] text-black text-xs font-extrabold flex items-center gap-1.5">
            <i class="fa-solid fa-link"></i><span>Vincular entrada existente</span>
          </button>
          <button type="button" onclick="VaultHub.openCreateModal({ linkFromEntityId: '${ent.id}', linkFromVersionId: '${activeVer?.id || ''}' })"
                  class="h-9 px-3.5 rounded-xl bg-[#00e054] text-black text-xs font-extrabold flex items-center gap-1.5">
            <i class="fa-solid fa-plus"></i><span>Crear nueva y vincular</span>
          </button>
        </div>
      </div>

      ${ent.kind === 'system' ? `
        <div class="bg-[#181e26] rounded-2xl border border-[#c084fc]/35 p-4 space-y-3">
          <div class="flex items-center justify-between">
            <h4 class="text-xs font-black uppercase tracking-wider text-[#c084fc]">
              ⚡ Habilidades que pertenecen a "${esc(ent.name)}" (${childAbilities.length})
            </h4>
            <button type="button" onclick="VaultHub.openCreateModal({ kind: 'ability', parentSystemId: '${ent.id}' })"
                    class="px-2.5 py-1 rounded-lg bg-[#c084fc] text-black text-[11px] font-extrabold">
              + Nueva Habilidad en este Sistema
            </button>
          </div>
          ${childAbilities.length === 0 ? `
            <p class="text-xs text-[#8c9baa]">Aún no hay habilidades individuales registradas bajo este sistema.</p>
          ` : `
            <div class="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
              ${childAbilities.map((ab) => {
                const vis = resolveEntityVisual(ab);
                return `
                  <div onclick="VaultHub.openEntity('${ab.id}')"
                       class="p-2.5 rounded-xl bg-[#11161d] hover:bg-[#19212c] border border-white/[0.08] flex items-center gap-2.5 cursor-pointer">
                    <img src="${vis.coverData || ''}" class="w-9 h-12 rounded object-cover bg-[#1b2128] flex-shrink-0" />
                    <div class="min-w-0">
                      <div class="text-xs font-extrabold text-white truncate">${esc(ab.name)}</div>
                      <div class="text-[10px] text-[#00e054] font-bold">${(ab.techniques || []).length} técnicas</div>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          `}
        </div>
      ` : ''}

      <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
        <!-- Lo que esta entidad USA / EQUIPA / CONTROLA -->
        <div class="bg-[#181e26] rounded-2xl border border-white/[0.08] p-4 space-y-2.5">
          <h4 class="text-xs font-black uppercase tracking-wider text-[#00e054]">
            Habilidades, Armas, Sistemas y Unidades que usa (${outgoing.length})
          </h4>
          ${outgoing.length === 0
            ? `<p class="text-xs text-[#7c8a99] py-4">Sin habilidades, armas o unidades equipadas todavía.</p>`
            : `<div class="space-y-2">${outgoing.map((lk) => renderLinkedCard(lk, getVaultEntityById(lk.targetId), 'out')).join('')}</div>`
          }
        </div>

        <!-- Quiénes USAN / PORTAN / PILOTAN esta entidad -->
        <div class="bg-[#181e26] rounded-2xl border border-white/[0.08] p-4 space-y-2.5">
          <h4 class="text-xs font-black uppercase tracking-wider text-[#feca57]">
            Usuarios, Portadores o Vínculos entrantes (${incoming.length})
          </h4>
          ${incoming.length === 0
            ? `<p class="text-xs text-[#7c8a99] py-4">Ningún usuario o portador vinculado a esta entrada todavía.</p>`
            : `<div class="space-y-2">${incoming.map((lk) => renderLinkedCard(lk, getVaultEntityById(lk.sourceId), 'in')).join('')}</div>`
          }
        </div>
      </div>
    </div>
  `;
}

/* --------------------------------------------------------------------------
 * SUB-PESTAÑA 3: TÉCNICAS Y MOVIMIENTOS DERIVADOS
 * -------------------------------------------------------------------------- */
function renderProfileTechniquesTab(ent) {
  const techs = ent.techniques || [];

  return `
    <div class="bg-[#181e26] rounded-2xl border border-white/[0.08] p-4 space-y-4">
      <div>
        <h3 class="text-sm font-black text-white flex items-center gap-2">
          <i class="fa-solid fa-bolt text-[#feca57]"></i>
          <span>Técnicas, Movimientos y Aplicaciones Derivadas (${techs.length})</span>
        </h3>
        <p class="text-xs text-[#8c9baa] mt-0.5">
          Ideal para desglosar movimientos de una Habilidad o Sistema de Poder (ej. ataques derivados, posturas o aplicaciones creativas). También pueden rankearse en Tier Lists eligiendo la capa <strong>Técnicas</strong>.
        </p>
      </div>

      <div class="flex flex-wrap sm:flex-nowrap items-center gap-2">
        <input id="mv-vlt-new-tech-name" type="text"
               placeholder="Nombre de la técnica o movimiento..."
               onkeydown="if(event.key==='Enter'){ event.preventDefault(); VaultHub.addTechnique(); }"
               class="flex-1 min-w-[180px] h-9 px-3 rounded-xl bg-[#101419] border border-white/10 text-white text-xs focus:outline-none focus:border-[#00e054]" />
        <input id="mv-vlt-new-tech-tag" type="text"
               placeholder="Tipo (Ej: Ofensiva, Defensiva, Hax...)"
               onkeydown="if(event.key==='Enter'){ event.preventDefault(); VaultHub.addTechnique(); }"
               class="w-44 h-9 px-3 rounded-xl bg-[#101419] border border-white/10 text-white text-xs focus:outline-none" />
        <button type="button" onclick="VaultHub.addTechnique()"
                class="h-9 px-4 rounded-xl bg-[#00e054] text-black font-extrabold text-xs flex-shrink-0">
          + Añadir Técnica
        </button>
      </div>

      ${techs.length === 0 ? `
        <div class="py-8 text-center text-xs text-[#7c8a99] bg-[#11161d] rounded-xl border border-dashed border-white/10">
          Aún no hay técnicas derivadas registradas en esta ficha.
        </div>
      ` : `
        <div class="space-y-2">
          ${techs.map((tc, idx) => {
            const vis = resolveEntityVisual(ent, { techId: tc.id });
            const val = Number(tc.rating || 0);
            return `
              <div class="p-3 rounded-xl bg-[#11161d] border border-white/[0.07] flex flex-col sm:flex-row sm:items-center gap-3">
                <div class="flex items-center gap-2.5 flex-1 min-w-0">
                  <span class="text-xs font-black text-[#6e7d8c] w-6 mv-tabular">#${idx + 1}</span>
                  <label class="w-10 h-13 rounded-lg overflow-hidden bg-[#1b2128] border border-white/15 flex-shrink-0 cursor-pointer relative" title="Subir imagen opcional para esta técnica">
                    ${vis.coverData ? `<img src="${vis.coverData}" class="w-full h-full object-cover" />` : ''}
                    <input type="file" accept="image/*" class="hidden" onchange="VaultHub.uploadTechCover(event, '${tc.id}')" />
                  </label>
                  <div class="flex-1 min-w-0 space-y-1.5">
                    <div class="flex flex-wrap items-center gap-2">
                      <input type="text" value="${esc(tc.name)}"
                             onchange="VaultHub.updateTechniqueField('${tc.id}', 'name', this.value)"
                             class="bg-transparent text-xs sm:text-sm font-extrabold text-white border-b border-transparent focus:border-[#00e054] focus:outline-none" />
                      <input type="text" value="${esc(tc.tag || '')}" placeholder="+ Etiqueta"
                             onchange="VaultHub.updateTechniqueField('${tc.id}', 'tag', this.value)"
                             class="px-2 py-0.5 rounded bg-white/[0.06] text-[10.5px] font-bold text-[#7dd3fc] w-28 focus:outline-none" />
                    </div>
                    <input type="text" value="${esc(tc.note || '')}" placeholder="Descripción o efecto del movimiento..."
                           onchange="VaultHub.updateTechniqueField('${tc.id}', 'note', this.value)"
                           class="w-full bg-transparent text-xs text-[#9ab] focus:text-white focus:outline-none" />
                  </div>
                </div>

                <div class="flex items-center gap-2 self-end sm:self-center flex-shrink-0">
                  <input type="number" min="0" max="10" step="0.1"
                         value="${val > 0 ? val : ''}" placeholder="Nota"
                         onchange="VaultHub.updateTechniqueField('${tc.id}', 'rating', this.value)"
                         class="w-16 h-8 px-2 rounded-lg bg-[#181e26] border border-white/10 text-xs font-extrabold text-white text-center mv-tabular" />
                  <button type="button" onclick="VaultHub.deleteTechnique('${tc.id}')"
                          class="w-8 h-8 rounded-lg text-[#6e7d8c] hover:text-red-400 hover:bg-red-500/10 text-xs">
                    ✕
                  </button>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      `}
    </div>
  `;
}

/* --------------------------------------------------------------------------
 * SUB-PESTAÑA 4: HEXÁGONO DE COMBATE SVG + RÚBRICA DE ESCRITURA
 * -------------------------------------------------------------------------- */
function renderProfileCombatAndQualityTab(ent, activeVer, activeForm) {
  if (!activeVer) return '';
  const targetStats = activeForm ? activeForm.combatStats : activeVer.combatStats;
  const qStats = activeVer.qualityStats || makeEmptyQualityStats();
  const filledQ = VAULT_QUALITY_AXES.map((a) => Number(qStats[a.id] || 0)).filter((v) => v > 0);
  const qAvg = filledQ.length ? (filledQ.reduce((a, b) => a + b, 0) / filledQ.length) : 0;

  return `
    <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <!-- Panel Izquierdo: Hexágono Radial SVG de Combate -->
      <div class="bg-[#181e26] rounded-2xl border border-white/[0.08] p-4 space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 class="text-xs font-black uppercase tracking-wider text-[#40bcf4]">
              Parámetros de Combate — ${esc(activeForm ? `${activeVer.name} [${activeForm.name}]` : activeVer.name)}
            </h3>
            <p class="text-[11px] text-[#8c9baa]">
              ${activeForm ? 'El polígono dorado superpone la Forma activa sobre la Versión Base (azul).' : 'Escala comparativa de 0 a 10.'}
            </p>
          </div>
          ${activeForm ? `
            <button type="button" onclick="VaultHub.copyBaseStatsToForm()"
                    class="px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-[10.5px] font-bold text-amber-300">
              Copiar base de versión
            </button>
          ` : ''}
        </div>

        ${buildRadarHexagonSVG(activeVer.combatStats, activeForm ? activeForm.combatStats : null)}

        <div class="space-y-2 pt-1">
          ${VAULT_COMBAT_AXES.map((ax) => {
            const val = Number(targetStats?.[ax.id] || 0);
            return `
              <div class="flex items-center gap-2.5">
                <span class="w-28 text-xs font-bold text-[#dce4ec] truncate">${esc(ax.label)}</span>
                <input type="range" min="0" max="10" step="0.5" value="${val}"
                       onchange="VaultHub.updateCombatStat('${ax.id}', this.value)"
                       class="flex-1 h-1.5 cursor-pointer accent-[#40bcf4]" />
                <span class="w-9 text-right text-xs font-black text-white mv-tabular">${val > 0 ? val : '—'}</span>
              </div>
            `;
          }).join('')}
        </div>
      </div>

      <!-- Panel Derecho: Evaluación de Calidad / Escritura / Diseño -->
      <div class="bg-[#181e26] rounded-2xl border border-white/[0.08] p-4 space-y-3.5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 class="text-xs font-black uppercase tracking-wider text-[#00e054]">
              Calidad Narrativa y Diseño (${esc(activeVer.name)})
            </h3>
            <p class="text-[11px] text-[#8c9baa]">Separado del nivel de poder para evaluar escritura, diseño y carisma.</p>
          </div>
          ${qAvg > 0 ? `
            <button type="button" onclick="VaultHub.applyQualityAvgToVersion()"
                    class="px-2.5 py-1 rounded-lg bg-[#00e054]/15 hover:bg-[#00e054] text-[#00e054] hover:text-black text-[11px] font-extrabold transition-colors mv-tabular">
              Aplicar media (★ ${qAvg.toFixed(1)})
            </button>
          ` : ''}
        </div>

        <div class="space-y-3 pt-2">
          ${VAULT_QUALITY_AXES.map((ax) => {
            const val = Number(qStats[ax.id] || 0);
            return `
              <div class="space-y-1">
                <div class="flex items-center justify-between text-xs">
                  <span class="font-bold text-[#dce4ec]">${esc(ax.label)}</span>
                  <span class="font-black mv-tabular" style="color:${getTrafficColor(val)}">${val > 0 ? val.toFixed(1) : '—'}</span>
                </div>
                <input type="range" min="0" max="10" step="0.5" value="${val}"
                       onchange="VaultHub.updateQualityStat('${ax.id}', this.value)"
                       class="w-full h-1.5 cursor-pointer accent-[#00e054]" />
              </div>
            `;
          }).join('')}
        </div>
      </div>
    </div>
  `;
}

/* --------------------------------------------------------------------------
 * SUB-PESTAÑA 5: GALERÍA OFFLINE DE LA VERSIÓN ACTIVA
 * -------------------------------------------------------------------------- */
function renderProfileGalleryTab(ent, activeVer) {
  if (!activeVer) return '';
  const photos = Array.isArray(activeVer.photos) ? activeVer.photos : [];
  const avIdx = (activeVer.avatarIdx >= 0 && activeVer.avatarIdx < photos.length) ? activeVer.avatarIdx : 0;

  return `
    <div class="bg-[#181e26] rounded-2xl border border-white/[0.08] p-4 space-y-3.5">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 class="text-sm font-black text-white">Galería Offline — ${esc(ent.name)} (${esc(activeVer.name)})</h3>
          <p class="text-xs text-[#8c9baa]">La imagen es opcional: si la dejas vacía, hereda automáticamente la imagen del usuario/portador o la carátula de su obra.</p>
        </div>

        <label class="cursor-pointer h-9 px-3.5 rounded-xl bg-[#c084fc] hover:brightness-105 text-black text-xs font-extrabold flex items-center gap-1.5">
          <i class="fa-solid fa-cloud-arrow-up"></i><span>Subir Imágenes</span>
          <input type="file" accept="image/*" multiple class="hidden" onchange="VaultHub.uploadVersionPhotos(event)" />
        </label>
      </div>

      ${photos.length === 0 ? `
        <div class="py-10 text-center text-xs text-[#7c8a99] bg-[#11161d] rounded-xl border border-dashed border-white/10">
          Sin imágenes propias subidas en esta versión. Usando herencia visual automática.
        </div>
      ` : `
        <div class="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-2.5">
          ${photos.map((src, idx) => `
            <div onclick="VaultHub.openGalleryLightbox(${idx})"
                 class="group relative aspect-[3/4] rounded-xl overflow-hidden border ${idx === avIdx ? 'border-[#feca57] ring-2 ring-[#feca57]/30' : 'border-white/15'} bg-[#101419] cursor-pointer">
              <img src="${src}" class="w-full h-full object-cover group-hover:scale-105 transition-transform" />
              ${idx === avIdx ? `<span class="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/85 text-[#feca57] text-[9px] font-black">Principal</span>` : ''}
              <div class="absolute inset-x-0 bottom-0 p-1.5 bg-gradient-to-t from-black/90 to-transparent flex items-center justify-between" onclick="event.stopPropagation()">
                <button type="button" onclick="VaultHub.setVersionAvatar(${idx})" class="px-1.5 py-0.5 rounded bg-black/75 hover:bg-[#feca57] hover:text-black text-white text-[9.5px] font-bold">★</button>
                <button type="button" onclick="VaultHub.deleteVersionPhoto(${idx})" class="px-1.5 py-0.5 rounded bg-black/75 hover:bg-red-500 text-white text-[9.5px] font-bold">✕</button>
              </div>
            </div>
          `).join('')}
        </div>
      `}
    </div>
  `;
}

/* --------------------------------------------------------------------------
 * 3. MODALES DE ALTA CON ANCLA OBLIGATORIA Y HERENCIA INTELIGENTE
 * -------------------------------------------------------------------------- */
function renderSubModalDOM() {
  const host = document.getElementById('modal-sub');
  const md = vltUI.subModal;
  if (!host || !md) return;

  const store = ensureVaultStore();

  // A) Modal Nueva Entrada en La Bóveda
  if (md.type === 'createEntity') {
    const works = (appState.items || []).slice().sort((a, b) => (a.title || '').localeCompare(b.title || ''));
    const franchises = getFranchiseList();
    const systems = store.entities.filter((x) => x.kind === 'system');
    const potentialBearers = store.entities.filter((x) => x.id !== md.id);

    host.innerHTML = `
      <div class="mv-anim-in w-full max-w-lg max-h-[90vh] bg-[#181d24] border border-white/12 rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        <div class="px-5 py-3.5 bg-[#13171d] border-b border-white/[0.08] flex items-center justify-between">
          <div>
            <h3 class="text-sm font-black text-white">Nueva Entrada en La Bóveda</h3>
            <p class="text-[11px] text-[#8c9baa]">Toda entrada nace anclada a una obra, franquicia o usuario.</p>
          </div>
          <button type="button" onclick="VaultHub.closeSubModal()" class="text-[#8c9baa] hover:text-white"><i class="fa-solid fa-xmark"></i></button>
        </div>

        <div class="p-5 overflow-y-auto space-y-3.5">
          <!-- Selector de Tipo (6 Pilares) -->
          <div class="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
            ${VAULT_KINDS.map((k) => {
              const isAct = md.kind === k.id;
              return `
                <button type="button" onclick="VaultHub.setCreateKind('${k.id}')"
                        class="p-2 rounded-xl border text-center flex flex-col items-center gap-1 transition-all ${
                          isAct ? 'bg-[#262f3a] border-white/30 text-white shadow' : 'bg-[#101419] border-white/[0.06] text-[#8c9baa] hover:text-white'
                        }">
                  <i class="fa-solid ${k.icon} text-xs" style="color:${k.color}"></i>
                  <span class="text-[10px] font-extrabold truncate w-full">${esc(k.name)}</span>
                </button>
              `;
            }).join('')}
          </div>

          <div class="flex items-start gap-3">
            <label class="w-20 h-24 rounded-xl overflow-hidden bg-[#0e1218] border border-dashed border-white/20 hover:border-[#00e054] flex flex-col items-center justify-center cursor-pointer flex-shrink-0">
              ${md.photo ? `<img src="${md.photo}" class="w-full h-full object-cover" />` : `<i class="fa-solid fa-image text-[#6e7d8c]"></i><span class="text-[9px] text-[#8c9baa] mt-1">Opcional</span>`}
              <input type="file" accept="image/*" class="hidden" onchange="VaultHub.uploadCreatePhoto(this)" />
            </label>

            <div class="flex-1 space-y-2">
              <input id="mv-vlt-cr-name" type="text" value="${esc(md.name)}"
                     oninput="VaultHub.syncCreateField('name', this.value)"
                     onkeydown="if(event.key==='Enter'){ event.preventDefault(); VaultHub.submitCreateEntity(); }"
                     placeholder="Nombre (ej: Jotaro Kujo, Star Platinum, Hamon, Espada Pluck...)"
                     class="w-full h-9 px-3 rounded-xl bg-[#0e1218] border border-white/12 text-white text-xs font-extrabold focus:outline-none focus:border-[#00e054]" />
              <input type="text" value="${esc(md.alias)}"
                     oninput="VaultHub.syncCreateField('alias', this.value)"
                     placeholder="Alias, rol o versión inicial (opcional)..."
                     class="w-full h-9 px-3 rounded-xl bg-[#0e1218] border border-white/12 text-white text-xs focus:outline-none" />
            </div>
          </div>

          <!-- Ancla de Origen Obligatoria (Con Herencia Automática) -->
          <div class="p-3 rounded-xl bg-[#11161d] border border-[#00e054]/25 space-y-2.5">
            <div class="text-[10.5px] font-black uppercase tracking-wider text-[#00e054] flex items-center gap-1.5">
              <i class="fa-solid fa-anchor"></i><span>Ancla de Origen (Elige Obra, Franquicia o Usuario)</span>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label class="block text-[10px] font-bold text-[#8c9baa] mb-1">Obra Principal / Debut</label>
                <select onchange="VaultHub.syncCreateField('workId', this.value)"
                        class="w-full h-9 px-2.5 rounded-xl bg-[#181e26] border border-white/10 text-white text-xs font-bold">
                  <option value="">-- Seleccionar Obra --</option>
                  ${works.map((w) => `<option value="${w.id}" ${md.workId === w.id ? 'selected' : ''}>${esc(w.title)}</option>`).join('')}
                </select>
              </div>

              <div>
                <label class="block text-[10px] font-bold text-[#8c9baa] mb-1">O toda una Franquicia</label>
                <select onchange="VaultHub.syncCreateField('franchiseId', this.value)"
                        class="w-full h-9 px-2.5 rounded-xl bg-[#181e26] border border-white/10 text-white text-xs font-semibold">
                  <option value="">-- Opcional --</option>
                  ${franchises.map((fr) => `<option value="${fr.id}" ${md.franchiseId === fr.id ? 'selected' : ''}>${esc(fr.name)}</option>`).join('')}
                </select>
              </div>
            </div>

            ${potentialBearers.length > 0 ? `
              <div class="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1 border-t border-white/[0.06]">
                <div class="sm:col-span-2">
                  <label class="block text-[10px] font-bold text-[#7dd3fc] mb-1">Vincular Usuario / Portador (Hereda su obra)</label>
                  <select onchange="VaultHub.onCreateBearerChange(this.value)"
                          class="w-full h-9 px-2.5 rounded-xl bg-[#181e26] border border-white/10 text-white text-xs font-semibold">
                    <option value="">-- Sin vínculo inicial --</option>
                    ${potentialBearers.map((b) => `<option value="${b.id}" ${md.bearerId === b.id ? 'selected' : ''}>${esc(b.name)} (${esc(getVaultKindMeta(b.kind).short)})</option>`).join('')}
                  </select>
                </div>
                <div>
                  <label class="block text-[10px] font-bold text-[#8c9baa] mb-1">Rol del vínculo</label>
                  <select onchange="VaultHub.syncCreateField('relation', this.value)"
                          class="w-full h-9 px-2 rounded-xl bg-[#181e26] border border-white/10 text-white text-xs font-semibold">
                    ${VAULT_LINK_RELATIONS.map((rel) => `<option value="${esc(rel)}" ${md.relation === rel ? 'selected' : ''}>${esc(rel)}</option>`).join('')}
                  </select>
                </div>
              </div>
            ` : ''}

            ${(md.kind === 'ability' && systems.length > 0) ? `
              <div class="pt-1">
                <label class="block text-[10px] font-bold text-[#c084fc] mb-1">Pertenece al Sistema de Poder (Opcional)</label>
                <select onchange="VaultHub.onCreateParentSystemChange(this.value)"
                        class="w-full h-9 px-2.5 rounded-xl bg-[#181e26] border border-white/10 text-white text-xs font-semibold">
                  <option value="">-- Independiente --</option>
                  ${systems.map((s) => `<option value="${s.id}" ${md.parentSystemId === s.id ? 'selected' : ''}>⚛ ${esc(s.name)}</option>`).join('')}
                </select>
              </div>
            ` : ''}
          </div>
        </div>

        <div class="px-5 py-3.5 bg-[#13171d] border-t border-white/[0.08] flex justify-end gap-2">
          <button type="button" onclick="VaultHub.closeSubModal()" class="h-9 px-4 rounded-xl bg-white/[0.06] text-white text-xs font-bold">Cancelar</button>
          <button type="button" onclick="VaultHub.submitCreateEntity()" class="h-9 px-5 rounded-xl bg-[#00e054] text-black text-xs font-extrabold">Crear Entrada</button>
        </div>
      </div>
    `;
    host.classList.remove('hidden');
    host.onclick = (e) => { if (e.target === host) closeVaultSubModals(); };
    setTimeout(() => document.getElementById('mv-vlt-cr-name')?.focus(), 25);
    return;
  }

  // B) Modal Vincular Entrada Existente
  if (md.type === 'linkExisting') {
    const ent = getVaultEntityById(vltUI.activeEntityId);
    if (!ent) return;
    const q = (md.q || '').trim().toLowerCase();
    const candidates = store.entities
      .filter((x) => x.id !== ent.id)
      .filter((x) => !q || `${x.name} ${x.alias || ''}`.toLowerCase().includes(q));

    const picked = md.targetId ? getVaultEntityById(md.targetId) : candidates[0];
    if (picked && !md.targetId) md.targetId = picked.id;

    host.innerHTML = `
      <div class="mv-anim-in w-full max-w-lg bg-[#181d24] border border-white/12 rounded-t-2xl sm:rounded-2xl p-5 space-y-3.5 shadow-2xl">
        <div class="flex items-center justify-between">
          <h3 class="text-sm font-black text-white">Vincular con "${esc(ent.name)}"</h3>
          <button type="button" onclick="VaultHub.closeSubModal()" class="text-[#8c9baa] hover:text-white"><i class="fa-solid fa-xmark"></i></button>
        </div>

        <input id="mv-vlt-lk-q" type="text" value="${esc(md.q)}"
               oninput="VaultHub.setLinkModalFilter(this.value)"
               placeholder="Buscar personaje, habilidad, arma, sistema, mecha..."
               class="w-full h-9 px-3 rounded-xl bg-[#0e1218] border border-white/12 text-white text-xs focus:outline-none focus:border-[#40bcf4]" />

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <label class="block text-[10px] font-bold uppercase text-[#8c9baa] mb-1">Dirección del Vínculo</label>
            <select onchange="VaultHub.syncCreateField('direction', this.value)"
                    class="w-full h-9 px-2.5 rounded-xl bg-[#0e1218] border border-white/12 text-white text-xs font-bold">
              <option value="uses" ${md.direction === 'uses' ? 'selected' : ''}>${esc(ent.name)} USA / EQUIPA →</option>
              <option value="used_by" ${md.direction === 'used_by' ? 'selected' : ''}>← ES USADO / PORTADO POR</option>
            </select>
          </div>
          <div>
            <label class="block text-[10px] font-bold uppercase text-[#8c9baa] mb-1">Rol / Relación</label>
            <select onchange="VaultHub.syncCreateField('relation', this.value)"
                    class="w-full h-9 px-2.5 rounded-xl bg-[#0e1218] border border-white/12 text-white text-xs font-bold">
              ${VAULT_LINK_RELATIONS.map((rel) => `<option value="${esc(rel)}" ${md.relation === rel ? 'selected' : ''}>${esc(rel)}</option>`).join('')}
            </select>
          </div>
        </div>

        <div class="max-h-56 overflow-y-auto space-y-1.5 pr-1">
          ${candidates.length === 0 ? `<p class="text-xs text-[#8c9baa] py-4 text-center">No hay coincidencias.</p>` : candidates.map((c) => {
            const km = getVaultKindMeta(c.kind);
            const isSel = md.targetId === c.id;
            return `
              <button type="button" onclick="VaultHub.onLinkTargetPick('${c.id}')"
                      class="w-full p-2 rounded-xl border text-left flex items-center justify-between gap-2 ${
                        isSel ? 'bg-[#40bcf4]/15 border-[#40bcf4] text-white' : 'bg-[#101419] border-white/[0.06] text-[#cbd5e1] hover:text-white'
                      }">
                <span class="text-xs font-bold truncate">${esc(c.name)}</span>
                <span class="text-[10px] font-black uppercase px-1.5 py-0.5 rounded bg-black/40 flex-shrink-0" style="color:${km.color}">${esc(km.short)}</span>
              </button>
            `;
          }).join('')}
        </div>

        <div class="flex justify-end gap-2 pt-2 border-t border-white/[0.08]">
          <button type="button" onclick="VaultHub.closeSubModal()" class="h-9 px-4 rounded-xl bg-white/[0.06] text-white text-xs font-bold">Cancelar</button>
          <button type="button" onclick="VaultHub.submitLinkExisting()" class="h-9 px-5 rounded-xl bg-[#40bcf4] text-black text-xs font-extrabold">Guardar Vínculo</button>
        </div>
      </div>
    `;
    host.classList.remove('hidden');
    host.onclick = (e) => { if (e.target === host) closeVaultSubModals(); };
    return;
  }

  // C) Diálogos Cortos (Carpeta, Códice, Nueva Versión, Nueva Forma)
  host.innerHTML = `
    <div class="mv-anim-in w-full max-w-sm bg-[#181d24] border border-white/12 rounded-2xl p-5 space-y-4 shadow-2xl">
      <h3 class="text-sm font-black text-white">${esc(md.title || 'Editar')}</h3>
      <input id="mv-vlt-simple-inp" type="text" value="${esc(md.name || '')}"
             placeholder="${esc(md.placeholder || 'Nombre...')}"
             onkeydown="if(event.key==='Enter'){ event.preventDefault(); VaultHub.submitSimpleDialog(); }"
             class="w-full h-10 px-3 rounded-xl bg-[#0e1218] border border-white/12 text-white text-xs font-bold focus:outline-none focus:border-[#00e054]" />

      ${md.showColors ? `
        <div class="flex flex-wrap gap-1.5">
          ${PRESET_COLORS.map((col) => `
            <button type="button" onclick="VaultHub.pickDialogColor('${col}')"
                    style="background:${col}"
                    class="w-6 h-6 rounded-full ${md.color === col ? 'ring-2 ring-white scale-110' : 'opacity-75'}"></button>
          `).join('')}
        </div>
      ` : ''}

      <div class="flex justify-end gap-2 pt-2 border-t border-white/[0.08]">
        <button type="button" onclick="VaultHub.closeSubModal()" class="h-9 px-4 rounded-xl bg-white/[0.06] text-white text-xs font-bold">Cancelar</button>
        <button type="button" onclick="VaultHub.submitSimpleDialog()" class="h-9 px-5 rounded-xl bg-[#00e054] text-black text-xs font-extrabold">Guardar</button>
      </div>
    </div>
  `;
  host.classList.remove('hidden');
  host.onclick = (e) => { if (e.target === host) closeVaultSubModals(); };
  setTimeout(() => {
    const inp = document.getElementById('mv-vlt-simple-inp');
    if (inp) { inp.focus(); inp.select(); }
  }, 25);
}

/* --------------------------------------------------------------------------
 * 4. CONTROLADOR PÚBLICO DE LA BÓVEDA
 * -------------------------------------------------------------------------- */
export const VaultHub = {
  openEntity(entityId) {
    openVaultEntityProfile(entityId);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  },
  closeEntity() {
    resetVaultSubView();
    renderVaultView();
  },
  closeSubModal: closeVaultSubModals,

  // Filtros del Explorador
  setKindFilter(k) { vltUI.kindFilter = k; renderVaultView(); },
  setFranchiseFilter(fid) { vltUI.franchiseFilter = fid; vltUI.workFilter = 'all'; renderVaultView(); },
  setWorkFilter(wid) { vltUI.workFilter = wid; renderVaultView(); },
  setCodexFilter(cid) { vltUI.codexFilter = cid; renderVaultView(); },
  setSortBy(s) { vltUI.sortBy = s; renderVaultView(); },
  openFolder(fid) { vltUI.folderId = fid; renderVaultView(); },
  setSearch(val) {
    vltUI.searchQuery = val || '';
    const pos = document.getElementById('mv-vlt-search-inp')?.selectionStart || vltUI.searchQuery.length;
    renderVaultView();
    const inp = document.getElementById('mv-vlt-search-inp');
    if (inp) { inp.focus(); inp.setSelectionRange(pos, pos); }
  },
  clearFilters() {
    vltUI.kindFilter = 'all';
    vltUI.franchiseFilter = 'all';
    vltUI.workFilter = 'all';
    vltUI.codexFilter = 'all';
    vltUI.folderId = null;
    vltUI.searchQuery = '';
    renderVaultView();
  },

  // Carpetas Recursivas y Códice
  openFolderDialog(mode, targetId = null) {
    const store = ensureVaultStore();
    const ex = targetId ? store.folders.find((f) => f.id === targetId) : null;
    vltUI.subModal = {
      type: mode === 'rename' ? 'renameFolder' : 'createFolder',
      targetId,
      title: mode === 'rename' ? 'Renombrar Carpeta' : (vltUI.folderId && vltUI.folderId !== '__all__' ? 'Nueva Subcarpeta' : 'Nueva Carpeta'),
      placeholder: 'Ej: JoJo Parte 3, Kaijus, Espadas...',
      name: ex?.name || '',
      color: ex?.color || '#feca57',
      showColors: true
    };
    renderSubModalDOM();
  },
  async deleteFolder(folderId) {
    const store = ensureVaultStore();
    const target = store.folders.find((f) => f.id === folderId);
    if (!target) return;
    const parentId = target.parentId || null;
    store.folders.forEach((f) => { if (f.parentId === folderId) f.parentId = parentId; });
    store.entities.forEach((e) => { if (e.folderId === folderId) e.folderId = parentId; });
    store.folders = store.folders.filter((f) => f.id !== folderId);
    vltUI.folderId = parentId;
    await saveStateToDB();
    renderVaultView();
    showToast('Carpeta eliminada (sus entradas pasaron al nivel superior)', 'info');
  },

  openCodexDialog() {
    vltUI.subModal = {
      type: 'createCodex',
      title: 'Nueva Colección Transversal (Códice)',
      placeholder: 'Ej: Vampiros, Usuarios de Fuego, Jefes Secretos...',
      name: '',
      color: '#c084fc',
      showColors: true
    };
    renderSubModalDOM();
  },
  async deleteCodex(codexId) {
    const store = ensureVaultStore();
    store.codex = store.codex.filter((c) => c.id !== codexId);
    store.entities.forEach((e) => {
      e.codexIds = (e.codexIds || []).filter((id) => id !== codexId);
    });
    if (vltUI.codexFilter === codexId) vltUI.codexFilter = 'all';
    await saveStateToDB();
    renderVaultView();
    showToast('Colección eliminada', 'info');
  },

  pickDialogColor(col) {
    if (!vltUI.subModal) return;
    const inp = document.getElementById('mv-vlt-simple-inp');
    if (inp) vltUI.subModal.name = inp.value;
    vltUI.subModal.color = col;
    renderSubModalDOM();
  },

  async submitSimpleDialog() {
    const md = vltUI.subModal;
    const raw = (document.getElementById('mv-vlt-simple-inp')?.value || '').trim();
    if (!md || !raw) return;
    const store = ensureVaultStore();

    if (md.type === 'createFolder') {
      const parentId = (vltUI.folderId && vltUI.folderId !== '__all__') ? vltUI.folderId : null;
      const nf = { id: uid('vfd'), name: raw, parentId, color: md.color || '#feca57' };
      store.folders.push(nf);
      vltUI.folderId = nf.id;
    } else if (md.type === 'renameFolder') {
      const f = store.folders.find((x) => x.id === md.targetId);
      if (f) { f.name = raw; f.color = md.color || f.color; }
    } else if (md.type === 'createCodex') {
      store.codex.push({ id: uid('vcd'), name: raw, color: md.color || '#c084fc', description: '' });
    } else if (md.type === 'addVersion') {
      const ent = getVaultEntityById(vltUI.activeEntityId);
      if (ent) {
        const baseWorks = getEffectiveWorkIdsForEntity(ent);
        const nv = {
          id: uid('vvr'),
          name: raw,
          isDefinitive: false,
          workIds: baseWorks.slice(0, 1),
          rating: 0,
          notes: '',
          avatarIdx: 0,
          photos: [],
          combatStats: makeEmptyCombatStats(),
          qualityStats: makeEmptyQualityStats(),
          forms: []
        };
        ent.versions.push(nv);
        vltUI.activeVersionId = nv.id;
        vltUI.activeFormId = null;
      }
    } else if (md.type === 'addForm') {
      const ent = getVaultEntityById(vltUI.activeEntityId);
      const ver = ent?.versions?.find((v) => v.id === vltUI.activeVersionId);
      if (ver) {
        const nf = {
          id: uid('vfm'),
          name: raw,
          rating: 0,
          coverData: '',
          note: '',
          combatStats: { ...(ver.combatStats || makeEmptyCombatStats()) }
        };
        ver.forms.push(nf);
        vltUI.activeFormId = nf.id;
      }
    }

    closeVaultSubModals();
    await saveStateToDB();
    renderVaultView();
  },

  // Crear Nueva Entrada (con herencia automática de Obra/Franquicia)
  openCreateModal(opts = {}) {
    if (!(appState.items || []).length) {
      showToast('Agrega primero al menos una Obra en tu Estantería para poder anclar entradas.', 'info');
      return;
    }

    const fromEnt = opts.linkFromEntityId ? getVaultEntityById(opts.linkFromEntityId) : null;
    const fromSys = opts.parentSystemId ? getVaultEntityById(opts.parentSystemId) : null;
    const inheritedWorkId = opts.workId
      || (fromEnt ? getEffectiveWorkIdsForEntity(fromEnt)[0] : '')
      || (fromSys ? getEffectiveWorkIdsForEntity(fromSys)[0] : '')
      || (vltUI.workFilter !== 'all' ? vltUI.workFilter : '');

    const inheritedFrId = opts.franchiseId
      || (fromEnt ? (fromEnt.franchiseIds?.[0] || '') : '')
      || (fromSys ? (fromSys.franchiseIds?.[0] || '') : '')
      || (vltUI.franchiseFilter !== 'all' ? vltUI.franchiseFilter : '');

    const defaultKind = opts.kind
      || (fromEnt && ['character', 'bestiary', 'mecha'].includes(fromEnt.kind) ? 'ability' : (vltUI.kindFilter !== 'all' ? vltUI.kindFilter : 'character'));

    vltUI.subModal = {
      type: 'createEntity',
      kind: defaultKind,
      name: '',
      alias: '',
      photo: '',
      workId: inheritedWorkId || '',
      franchiseId: inheritedFrId || '',
      bearerId: fromEnt ? fromEnt.id : '',
      bearerVersionId: opts.linkFromVersionId || '',
      relation: 'Usuario',
      parentSystemId: opts.parentSystemId || '',
      onCreatedCallback: opts.onCreatedCallback || null
    };
    renderSubModalDOM();
  },

  syncCreateField(k, v) {
    if (vltUI.subModal) vltUI.subModal[k] = v;
  },
  setCreateKind(kindId) {
    if (!vltUI.subModal) return;
    vltUI.subModal.kind = kindId;
    if (kindId === 'weapon') vltUI.subModal.relation = 'Portador Actual';
    else if (kindId === 'mecha') vltUI.subModal.relation = 'Piloto';
    else vltUI.subModal.relation = 'Usuario';
    renderSubModalDOM();
  },
  onCreateBearerChange(bearerId) {
    if (!vltUI.subModal) return;
    vltUI.subModal.bearerId = bearerId || '';
    if (bearerId) {
      const b = getVaultEntityById(bearerId);
      if (b && !vltUI.subModal.workId) {
        vltUI.subModal.workId = getEffectiveWorkIdsForEntity(b)[0] || '';
      }
      if (b && !vltUI.subModal.franchiseId && b.franchiseIds?.length) {
        vltUI.subModal.franchiseId = b.franchiseIds[0];
      }
    }
    renderSubModalDOM();
  },
  onCreateParentSystemChange(sysId) {
    if (!vltUI.subModal) return;
    vltUI.subModal.parentSystemId = sysId || '';
    if (sysId) {
      const s = getVaultEntityById(sysId);
      if (s && !vltUI.subModal.workId) vltUI.subModal.workId = getEffectiveWorkIdsForEntity(s)[0] || '';
      if (s && !vltUI.subModal.franchiseId && s.franchiseIds?.length) vltUI.subModal.franchiseId = s.franchiseIds[0];
    }
    renderSubModalDOM();
  },
  async uploadCreatePhoto(input) {
    const file = input?.files?.[0];
    if (!file || !vltUI.subModal) return;
    vltUI.subModal.photo = await compressImageFile(file, 720, 0.82);
    renderSubModalDOM();
  },

  async submitCreateEntity() {
    const md = vltUI.subModal;
    if (!md) return;
    const cleanName = (md.name || '').trim();
    if (!cleanName) {
      showToast('Escribe el nombre de la entrada.', 'info');
      return;
    }

    // Resolver ancla obligatoria (directa o heredada del Usuario/Sistema)
    let workIds = md.workId ? [md.workId] : [];
    let franchiseIds = md.franchiseId ? [md.franchiseId] : [];

    if (!workIds.length && !franchiseIds.length && md.bearerId) {
      const b = getVaultEntityById(md.bearerId);
      if (b) {
        workIds = getEffectiveWorkIdsForEntity(b).slice(0, 1);
        franchiseIds = [...(b.franchiseIds || [])];
      }
    }
    if (!workIds.length && !franchiseIds.length && md.parentSystemId) {
      const s = getVaultEntityById(md.parentSystemId);
      if (s) {
        workIds = getEffectiveWorkIdsForEntity(s).slice(0, 1);
        franchiseIds = [...(s.franchiseIds || [])];
      }
    }

    if (!workIds.length && !franchiseIds.length) {
      showToast('Ancla obligatoria: elige al menos una Obra, Franquicia o Usuario.', 'info');
      return;
    }

    const store = ensureVaultStore();
    const targetFolder = (vltUI.folderId && vltUI.folderId !== '__all__') ? vltUI.folderId : null;
    const newId = uid('ven');
    const verId = uid('vvr');

    const created = {
      id: newId,
      kind: md.kind,
      name: cleanName,
      alias: (md.alias || '').trim(),
      folderId: targetFolder,
      codexIds: vltUI.codexFilter !== 'all' ? [vltUI.codexFilter] : [],
      workIds,
      franchiseIds,
      parentSystemId: md.kind === 'ability' ? (md.parentSystemId || '') : '',
      rating: 0,
      notes: '',
      techniques: [],
      versions: [{
        id: verId,
        name: 'Base',
        isDefinitive: true,
        workIds: [...workIds],
        rating: 0,
        notes: '',
        avatarIdx: 0,
        photos: md.photo ? [md.photo] : [],
        combatStats: makeEmptyCombatStats(),
        qualityStats: makeEmptyQualityStats(),
        forms: []
      }],
      createdAt: Date.now()
    };

    store.entities.unshift(created);

    // Crear vínculo bidireccional automático si se eligió Usuario / Portador
    if (md.bearerId) {
      const bearer = getVaultEntityById(md.bearerId);
      if (bearer) {
        const bearerIsUser = ['character', 'bestiary', 'mecha'].includes(bearer.kind) && !['character'].includes(created.kind);
        store.links.push({
          id: uid('vlk'),
          sourceId: bearerIsUser ? bearer.id : created.id,
          sourceVersionId: bearerIsUser ? (md.bearerVersionId || '') : '',
          targetId: bearerIsUser ? created.id : bearer.id,
          targetVersionId: '',
          relation: md.relation || 'Usuario',
          techIds: [],
          note: ''
        });
      }
    }

    const cb = md.onCreatedCallback;
    closeVaultSubModals();
    await saveStateToDB();

    if (typeof cb === 'function') {
      cb(created);
    } else if (!vltUI.activeEntityId) {
      openVaultEntityProfile(created.id);
    } else {
      renderVaultView();
    }
    window.App?.refreshCurrentView?.();
    showToast(`"${cleanName}" añadido a La Bóveda`);
  },

  // Edición del Perfil Maestro
  setProfileTab(tb) { vltUI.profileTab = tb; renderVaultView(); },
  selectVersion(verId) { vltUI.activeVersionId = verId; vltUI.activeFormId = null; renderVaultView(); },
  selectForm(formId) { vltUI.activeFormId = formId; renderVaultView(); },

  openAddVersionModal() {
    vltUI.subModal = {
      type: 'addVersion',
      title: 'Nueva Versión / Encarnación',
      placeholder: 'Ej: Parte 3, Parte 4, FES, Reload, Era Heisei...',
      name: ''
    };
    renderSubModalDOM();
  },
  openAddFormModal() {
    vltUI.subModal = {
      type: 'addForm',
      title: 'Nueva Forma / Transformación / Fase',
      placeholder: 'Ej: Modo Sabio, Act 3, Requiem, Burning...',
      name: ''
    };
    renderSubModalDOM();
  },

  async saveMasterBasics() {
    const ent = getVaultEntityById(vltUI.activeEntityId);
    if (!ent) return;
    const n = (document.getElementById('mv-vlt-edit-name')?.value || '').trim();
    if (n) ent.name = n;
    ent.alias = (document.getElementById('mv-vlt-edit-alias')?.value || '').trim();
    ent.kind = document.getElementById('mv-vlt-edit-kind')?.value || ent.kind;
    ent.folderId = document.getElementById('mv-vlt-edit-folder')?.value || null;
    ent.parentSystemId = document.getElementById('mv-vlt-edit-sys')?.value || '';
    await saveStateToDB();
    renderVaultView();
  },

  async setDefinitiveVersion(verId) {
    const ent = getVaultEntityById(vltUI.activeEntityId);
    if (!ent) return;
    (ent.versions || []).forEach((v) => { v.isDefinitive = (v.id === verId); });
    await saveStateToDB();
    renderVaultView();
    showToast('Versión Definitiva actualizada');
  },

  async updateVersionField(verId, field, val) {
    const ent = getVaultEntityById(vltUI.activeEntityId);
    const ver = ent?.versions?.find((v) => v.id === verId);
    if (!ver) return;
    if (field === 'rating') {
      ver.rating = Math.max(0, Math.min(10, Math.round((parseFloat(val) || 0) * 10) / 10));
      if (ver.isDefinitive) ent.rating = ver.rating;
    } else {
      ver[field] = String(val || '').trim();
    }
    await saveStateToDB();
    renderVaultView();
  },

  async deleteVersion(verId) {
    const ent = getVaultEntityById(vltUI.activeEntityId);
    if (!ent || ent.versions.length <= 1) return;
    ent.versions = ent.versions.filter((v) => v.id !== verId);
    if (!ent.versions.some((v) => v.isDefinitive)) ent.versions[0].isDefinitive = true;
    vltUI.activeVersionId = ent.versions[0].id;
    vltUI.activeFormId = null;
    syncEntityWorkUnion(ent);
    await saveStateToDB();
    renderVaultView();
  },

  async updateFormField(formId, field, val) {
    const ent = getVaultEntityById(vltUI.activeEntityId);
    const ver = ent?.versions?.find((v) => v.id === vltUI.activeVersionId);
    const fm = ver?.forms?.find((f) => f.id === formId);
    if (!fm) return;
    if (field === 'rating') fm.rating = Math.max(0, Math.min(10, Math.round((parseFloat(val) || 0) * 10) / 10));
    else fm[field] = String(val || '').trim();
    await saveStateToDB();
    renderVaultView();
  },
  async uploadFormCover(event, formId) {
    const file = event.target.files?.[0];
    if (!file) return;
    const ent = getVaultEntityById(vltUI.activeEntityId);
    const ver = ent?.versions?.find((v) => v.id === vltUI.activeVersionId);
    const fm = ver?.forms?.find((f) => f.id === formId);
    if (!fm) return;
    fm.coverData = await compressImageFile(file, 640, 0.82);
    await saveStateToDB();
    renderVaultView();
  },
  async clearFormCover(formId) {
    const ent = getVaultEntityById(vltUI.activeEntityId);
    const ver = ent?.versions?.find((v) => v.id === vltUI.activeVersionId);
    const fm = ver?.forms?.find((f) => f.id === formId);
    if (!fm) return;
    fm.coverData = '';
    await saveStateToDB();
    renderVaultView();
  },
  async deleteForm(formId) {
    const ent = getVaultEntityById(vltUI.activeEntityId);
    const ver = ent?.versions?.find((v) => v.id === vltUI.activeVersionId);
    if (!ver) return;
    ver.forms = (ver.forms || []).filter((f) => f.id !== formId);
    vltUI.activeFormId = null;
    await saveStateToDB();
    renderVaultView();
  },

  // Anclas de Obra, Franquicia y Códice (impide dejar la ficha 100% huérfana)
  async toggleVersionWork(verId, workId) {
    const ent = getVaultEntityById(vltUI.activeEntityId);
    const ver = ent?.versions?.find((v) => v.id === verId);
    if (!ent || !ver) return;

    const has = (ver.workIds || []).includes(workId);
    if (has) {
      const nextVerWorks = ver.workIds.filter((id) => id !== workId);
      const otherVersHaveWorks = ent.versions.some((v) => v.id !== verId && (v.workIds || []).length > 0);
      if (!nextVerWorks.length && !otherVersHaveWorks && !(ent.franchiseIds || []).length) {
        showToast('Ancla obligatoria: la entrada debe conservar al menos 1 Obra o Franquicia.', 'info');
        renderVaultView();
        return;
      }
      ver.workIds = nextVerWorks;
      ent.workIds = (ent.workIds || []).filter((id) => id !== workId || ent.versions.some((v) => (v.workIds || []).includes(workId)));
    } else {
      if (!Array.isArray(ver.workIds)) ver.workIds = [];
      ver.workIds.push(workId);
    }
    syncEntityWorkUnion(ent);
    await saveStateToDB();
    renderVaultView();
  },

  async toggleEntityFranchise(frId) {
    const ent = getVaultEntityById(vltUI.activeEntityId);
    if (!ent) return;
    if (!Array.isArray(ent.franchiseIds)) ent.franchiseIds = [];
    const idx = ent.franchiseIds.indexOf(frId);
    if (idx > -1) {
      if (ent.franchiseIds.length <= 1 && getEffectiveWorkIdsForEntity(ent).length === 0) {
        showToast('Selecciona al menos una Obra antes de quitar su única Franquicia anclada.', 'info');
        return;
      }
      ent.franchiseIds.splice(idx, 1);
    } else {
      ent.franchiseIds.push(frId);
    }
    await saveStateToDB();
    renderVaultView();
  },

  async toggleEntityCodex(codexId) {
    const ent = getVaultEntityById(vltUI.activeEntityId);
    if (!ent) return;
    if (!Array.isArray(ent.codexIds)) ent.codexIds = [];
    const idx = ent.codexIds.indexOf(codexId);
    if (idx > -1) ent.codexIds.splice(idx, 1);
    else ent.codexIds.push(codexId);
    await saveStateToDB();
    renderVaultView();
  },

  // Combate y Escritura
  async updateCombatStat(axisId, val) {
    const ent = getVaultEntityById(vltUI.activeEntityId);
    const ver = ent?.versions?.find((v) => v.id === vltUI.activeVersionId);
    if (!ver) return;
    const num = Math.max(0, Math.min(10, parseFloat(val) || 0));
    if (vltUI.activeFormId) {
      const fm = (ver.forms || []).find((f) => f.id === vltUI.activeFormId);
      if (fm) {
        if (!fm.combatStats) fm.combatStats = makeEmptyCombatStats();
        fm.combatStats[axisId] = num;
      }
    } else {
      if (!ver.combatStats) ver.combatStats = makeEmptyCombatStats();
      ver.combatStats[axisId] = num;
    }
    await saveStateToDB();
    renderVaultView();
  },
  async copyBaseStatsToForm() {
    const ent = getVaultEntityById(vltUI.activeEntityId);
    const ver = ent?.versions?.find((v) => v.id === vltUI.activeVersionId);
    const fm = ver?.forms?.find((f) => f.id === vltUI.activeFormId);
    if (!ver || !fm) return;
    fm.combatStats = { ...(ver.combatStats || makeEmptyCombatStats()) };
    await saveStateToDB();
    renderVaultView();
  },
  async updateQualityStat(key, val) {
    const ent = getVaultEntityById(vltUI.activeEntityId);
    const ver = ent?.versions?.find((v) => v.id === vltUI.activeVersionId);
    if (!ver) return;
    if (!ver.qualityStats) ver.qualityStats = makeEmptyQualityStats();
    ver.qualityStats[key] = Math.max(0, Math.min(10, parseFloat(val) || 0));
    await saveStateToDB();
    renderVaultView();
  },
  async applyQualityAvgToVersion() {
    const ent = getVaultEntityById(vltUI.activeEntityId);
    const ver = ent?.versions?.find((v) => v.id === vltUI.activeVersionId);
    if (!ver) return;
    const vals = VAULT_QUALITY_AXES.map((a) => Number(ver.qualityStats?.[a.id] || 0)).filter((v) => v > 0);
    if (!vals.length) return;
    const avg = Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10;
    ver.rating = avg;
    if (ver.isDefinitive) ent.rating = avg;
    await saveStateToDB();
    renderVaultView();
    showToast(`Nota actualizada a ★ ${avg.toFixed(1)}`);
  },

  // Técnicas Derivadas
  async addTechnique() {
    const ent = getVaultEntityById(vltUI.activeEntityId);
    const name = (document.getElementById('mv-vlt-new-tech-name')?.value || '').trim();
    const tag = (document.getElementById('mv-vlt-new-tech-tag')?.value || '').trim();
    if (!ent || !name) return;
    if (!Array.isArray(ent.techniques)) ent.techniques = [];
    ent.techniques.push({ id: uid('vtc'), name, tag, rating: 0, coverData: '', note: '' });
    await saveStateToDB();
    renderVaultView();
  },
  async updateTechniqueField(techId, field, val) {
    const ent = getVaultEntityById(vltUI.activeEntityId);
    const tc = ent?.techniques?.find((t) => t.id === techId);
    if (!tc) return;
    if (field === 'rating') tc.rating = Math.max(0, Math.min(10, Math.round((parseFloat(val) || 0) * 10) / 10));
    else tc[field] = String(val || '').trim();
    await saveStateToDB();
    renderVaultView();
  },
  async uploadTechCover(event, techId) {
    const file = event.target.files?.[0];
    if (!file) return;
    const ent = getVaultEntityById(vltUI.activeEntityId);
    const tc = ent?.techniques?.find((t) => t.id === techId);
    if (!tc) return;
    tc.coverData = await compressImageFile(file, 480, 0.82);
    await saveStateToDB();
    renderVaultView();
  },
  async deleteTechnique(techId) {
    const ent = getVaultEntityById(vltUI.activeEntityId);
    if (!ent) return;
    ent.techniques = (ent.techniques || []).filter((t) => t.id !== techId);
    const store = ensureVaultStore();
    store.links.forEach((l) => {
      if (Array.isArray(l.techIds)) l.techIds = l.techIds.filter((id) => id !== techId);
    });
    await saveStateToDB();
    renderVaultView();
  },

  // Vínculos Bidireccionales
  openLinkExistingModal() {
    const ent = getVaultEntityById(vltUI.activeEntityId);
    if (!ent) return;
    const defDir = ['character', 'bestiary', 'mecha'].includes(ent.kind) ? 'uses' : 'used_by';
    vltUI.subModal = {
      type: 'linkExisting',
      q: '',
      direction: defDir,
      relation: ent.kind === 'weapon' ? 'Portador Actual' : 'Usuario',
      targetId: ''
    };
    renderSubModalDOM();
  },
  setLinkModalFilter(q) {
    if (!vltUI.subModal) return;
    vltUI.subModal.q = q || '';
    const pos = document.getElementById('mv-vlt-lk-q')?.selectionStart || vltUI.subModal.q.length;
    renderSubModalDOM();
    const inp = document.getElementById('mv-vlt-lk-q');
    if (inp) { inp.focus(); inp.setSelectionRange(pos, pos); }
  },
  onLinkTargetPick(tid) {
    if (!vltUI.subModal) return;
    vltUI.subModal.targetId = tid;
    renderSubModalDOM();
  },
  async submitLinkExisting() {
    const md = vltUI.subModal;
    const ent = getVaultEntityById(vltUI.activeEntityId);
    if (!md || !ent || !md.targetId) return;

    const sourceId = md.direction === 'uses' ? ent.id : md.targetId;
    const targetId = md.direction === 'uses' ? md.targetId : ent.id;
    const store = ensureVaultStore();

    const exists = store.links.some((l) => l.sourceId === sourceId && l.targetId === targetId);
    if (!exists) {
      store.links.push({
        id: uid('vlk'),
        sourceId,
        sourceVersionId: '',
        targetId,
        targetVersionId: '',
        relation: md.relation || 'Usuario',
        techIds: [],
        note: ''
      });
    }

    closeVaultSubModals();
    await saveStateToDB();
    renderVaultView();
    showToast('Vínculo guardado en ambos perfiles');
  },
  async toggleLinkTech(linkId, techId) {
    const store = ensureVaultStore();
    const lk = store.links.find((l) => l.id === linkId);
    if (!lk) return;
    if (!Array.isArray(lk.techIds)) lk.techIds = [];
    const idx = lk.techIds.indexOf(techId);
    if (idx > -1) lk.techIds.splice(idx, 1);
    else lk.techIds.push(techId);
    await saveStateToDB();
    renderVaultView();
  },
  async deleteLink(linkId) {
    const store = ensureVaultStore();
    store.links = store.links.filter((l) => l.id !== linkId);
    await saveStateToDB();
    renderVaultView();
  },

  // Galería Offline por Versión
  async uploadVersionPhotos(event) {
    const files = Array.from(event.target.files || []);
    const ent = getVaultEntityById(vltUI.activeEntityId);
    const ver = ent?.versions?.find((v) => v.id === vltUI.activeVersionId);
    if (!ver || !files.length) return;
    if (!Array.isArray(ver.photos)) ver.photos = [];
    showToast(`Procesando ${files.length} imagen(es)...`, 'info');
    for (const f of files) {
      ver.photos.push(await compressImageFile(f, 720, 0.82));
    }
    await saveStateToDB();
    renderVaultView();
    showToast('Galería actualizada');
  },
  async setVersionAvatar(idx) {
    const ent = getVaultEntityById(vltUI.activeEntityId);
    const ver = ent?.versions?.find((v) => v.id === vltUI.activeVersionId);
    if (!ver) return;
    ver.avatarIdx = idx;
    await saveStateToDB();
    renderVaultView();
  },
  async deleteVersionPhoto(idx) {
    const ent = getVaultEntityById(vltUI.activeEntityId);
    const ver = ent?.versions?.find((v) => v.id === vltUI.activeVersionId);
    if (!ver || !Array.isArray(ver.photos)) return;
    ver.photos.splice(idx, 1);
    if (ver.avatarIdx >= ver.photos.length) ver.avatarIdx = 0;
    await saveStateToDB();
    renderVaultView();
  },
  openGalleryLightbox(idx) {
    const ent = getVaultEntityById(vltUI.activeEntityId);
    const ver = ent?.versions?.find((v) => v.id === vltUI.activeVersionId);
    if (!ver?.photos?.length) return;
    openCharLightbox(ver.photos, idx, `${ent.name} (${ver.name})`);
  },

  // Eliminar Entrada Completa
  deleteEntity(entityId) {
    const ent = getVaultEntityById(entityId);
    if (!ent) return;
    openConfirmModal({
      title: `Eliminar "${ent.name}"`,
      message: 'Se quitará de La Bóveda, de sus vínculos con otros perfiles y de las Tier Lists donde aparezca.',
      confirmLabel: 'Eliminar de La Bóveda',
      onConfirm: async () => {
        const store = ensureVaultStore();
        store.entities = store.entities.filter((e) => e.id !== entityId);
        store.entities.forEach((e) => { if (e.parentSystemId === entityId) e.parentSystemId = ''; });
        store.links = store.links.filter((l) => l.sourceId !== entityId && l.targetId !== entityId);

        (appState.tierLists || []).forEach((tl) => {
          (tl.rows || []).forEach((r) => {
            r.itemIds = (r.itemIds || []).filter((tok) => !String(tok).includes(`::${entityId}`));
          });
        });

        resetVaultSubView();
        await saveStateToDB();
        renderVaultView();
        showToast('Entrada eliminada', 'info');
      }
    });
  }
};

window.VaultHub = VaultHub;
