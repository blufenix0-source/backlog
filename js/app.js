import { uiState } from './core/state.js';
import {
  loadStateFromDB,
  saveStateToDB,
  seedInitialDemoCatalog,
  openBackupModal,
  closeBackupModal
} from './core/db.js';
import { initPlayTimer, PlayTimer } from './core/play-timer.js';
import { attachHorizontalDragScroll, closeConfirmModal } from './core/utils.js';
import { renderCatalogView, backToShelfHome } from './shelf/catalog-view.js';
import { openSearchModal, closeSearchModal } from './shelf/cover-search.js';
import {
  closeDetailsModal,
  closeCharLightbox,
  stepCharLightbox
} from './shelf/work-modal.js';
import {
  renderFranchisesView,
  openFranchiseHubById,
  resetFranchiseSubView,
  closeFranchiseSubModals
} from './franchises/franchises-hub.js';
import {
  renderVaultView,
  openVaultEntityProfile,
  resetVaultSubView,
  closeVaultSubModals
} from './vault/vault-hub.js';
import { renderTierListsView, closeTierSubModals } from './tierlists/tierlists-v2.js';
import { renderGotyView, closeGotyModals } from './awards/goty-release.js';
import { renderConsumedView, closeConsumedModals } from './awards/consumed-year.js';
import { renderGoatsView, closeGoatsModals } from './awards/goats-alltime.js';

const TABS = ['catalog', 'franchises', 'vault', 'tierlists', 'goty', 'consumed', 'goats'];

function updateNavHighlight(activeTab) {
  TABS.forEach((t) => {
    const btn = document.getElementById(`nav-${t}`);
    if (btn) btn.classList.toggle('is-active', t === activeTab);
    const sec = document.getElementById(`view-${t}`);
    if (sec) sec.classList.toggle('hidden', t !== activeTab);
  });
}

export function renderActiveTab() {
  const tab = uiState.activeTab;
  if (tab === 'catalog') renderCatalogView();
  else if (tab === 'franchises') renderFranchisesView();
  else if (tab === 'vault') renderVaultView();
  else if (tab === 'tierlists') renderTierListsView();
  else if (tab === 'goty') renderGotyView();
  else if (tab === 'consumed') renderConsumedView();
  else if (tab === 'goats') renderGoatsView();
}

export function switchTab(tab, resetSubViews = false) {
  const target = TABS.includes(tab) ? tab : 'catalog';
  uiState.activeTab = target;

  if (resetSubViews) {
    if (target === 'catalog') backToShelfHome();
    if (target === 'franchises') resetFranchiseSubView();
    if (target === 'vault') resetVaultSubView();
  }

  updateNavHighlight(target);
  renderActiveTab();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

export const App = {
  switchTab,
  refreshCurrentView: renderActiveTab,

  openAddWork() {
    const presetFmt = uiState.activeTab === 'catalog' ? uiState.currentFormatId : null;
    openSearchModal(presetFmt);
  },

  openBackup() {
    openBackupModal(() => {
      PlayTimer.refreshBar();
      renderActiveTab();
    });
  },

  openFranchiseHub(frId) {
    uiState.activeTab = 'franchises';
    updateNavHighlight('franchises');
    openFranchiseHubById(frId);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  },

  openVaultEntity(entityId) {
    uiState.activeTab = 'vault';
    updateNavHighlight('vault');
    openVaultEntityProfile(entityId);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
};

window.App = App;

document.addEventListener('keydown', (e) => {
  const isVisible = (id) => {
    const el = document.getElementById(id);
    return Boolean(el && !el.classList.contains('hidden'));
  };

  if (isVisible('modal-lightbox')) {
    if (e.key === 'Escape') closeCharLightbox();
    else if (e.key === 'ArrowLeft') stepCharLightbox(-1);
    else if (e.key === 'ArrowRight') stepCharLightbox(1);
    return;
  }

  if (e.key !== 'Escape') return;

  if (isVisible('modal-confirm')) {
    closeConfirmModal();
  } else if (isVisible('modal-backup')) {
    closeBackupModal();
  } else if (isVisible('modal-picker') || isVisible('modal-sub')) {
    PlayTimer.closeFinishModal();
    closeFranchiseSubModals();
    closeVaultSubModals();
    closeTierSubModals();
    closeGotyModals();
    closeConsumedModals();
    closeGoatsModals();
    renderActiveTab();
  } else if (isVisible('modal-details')) {
    closeDetailsModal();
  } else if (isVisible('modal-search')) {
    closeSearchModal();
  }
});

async function bootstrap() {
  attachHorizontalDragScroll(document.getElementById('top-nav-strip'));

  const hadSavedData = await loadStateFromDB();
  if (!hadSavedData) {
    seedInitialDemoCatalog();
    await saveStateToDB();
  }

  initPlayTimer();
  updateNavHighlight('catalog');
  renderCatalogView();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrap);
} else {
  bootstrap();
}
