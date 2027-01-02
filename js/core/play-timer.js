import {
  appState,
  getWorkById,
  formatClockHMS
} from './state.js';
import { saveStateToDB } from './db.js';
import { esc, uid, showToast, openConfirmModal } from './utils.js';

let tickIntervalId = null;

export function getActiveTimer() {
  const t = appState.settings?.activeTimer;
  if (!t || !t.itemId || !getWorkById(t.itemId)) return null;
  return t;
}

export function getActiveTimerForWork(itemId) {
  const t = getActiveTimer();
  return t && t.itemId === itemId ? t : null;
}

export function getActiveTimerElapsedMs() {
  const t = getActiveTimer();
  if (!t) return 0;
  const base = Math.max(0, Number(t.accumulatedMs || 0));
  if (t.isRunning && t.startedAt) {
    return base + Math.max(0, Date.now() - Number(t.startedAt));
  }
  return base;
}

function updateLiveClocksInDOM() {
  const t = getActiveTimer();
  if (!t) return;
  const formatted = formatClockHMS(getActiveTimerElapsedMs());

  const floatClock = document.getElementById('mv-floating-timer-clock');
  if (floatClock) floatClock.textContent = formatted;

  const modalClock = document.getElementById('mv-modal-live-clock');
  if (modalClock && modalClock.dataset.itemId === t.itemId) {
    modalClock.textContent = formatted;
  }
}

function ensureTickLoop() {
  if (tickIntervalId) clearInterval(tickIntervalId);
  const t = getActiveTimer();
  if (t && t.isRunning) {
    tickIntervalId = setInterval(updateLiveClocksInDOM, 1000);
  } else {
    tickIntervalId = null;
  }
}

export function renderFloatingTimerBar() {
  const root = document.getElementById('floating-bars-root');
  if (!root) return;

  const t = getActiveTimer();
  if (!t) {
    root.innerHTML = '';
    ensureTickLoop();
    return;
  }

  const item = getWorkById(t.itemId);
  if (!item) {
    appState.settings.activeTimer = null;
    root.innerHTML = '';
    ensureTickLoop();
    return;
  }

  const extraObj = t.extraId ? (item.extras || []).find((e) => e.id === t.extraId) : null;
  const coverSrc = (extraObj && extraObj.coverData) ? extraObj.coverData : (item.coverData || '');
  const clockStr = formatClockHMS(getActiveTimerElapsedMs());

  root.innerHTML = `
    <div class="fixed bottom-4 left-3 sm:left-5 z-[45] max-w-[calc(100vw-1.5rem)] sm:max-w-md bg-[#181e26]/95 backdrop-blur-md border ${
      t.isRunning ? 'border-[#00e054]/60' : 'border-amber-400/50'
    } rounded-2xl p-2 pr-3 shadow-2xl flex items-center gap-2.5">
      <button type="button" onclick="PlayTimer.openWorkSessions()"
              title="Abrir historial de sesiones"
              class="flex items-center gap-2.5 min-w-0 text-left group">
        <div class="w-9 h-12 rounded-lg overflow-hidden bg-[#101419] border border-white/15 flex-shrink-0">
          ${coverSrc ? `<img src="${coverSrc}" class="w-full h-full object-cover" />` : ''}
        </div>
        <div class="min-w-0">
          <div class="flex items-center gap-1.5">
            <span class="w-2 h-2 rounded-full ${t.isRunning ? 'bg-[#00e054] animate-pulse' : 'bg-amber-400'}"></span>
            <span class="text-[10px] font-extrabold uppercase tracking-wider ${t.isRunning ? 'text-[#00e054]' : 'text-amber-300'}">
              ${t.isRunning ? 'Jugando / En sesión' : 'En pausa'}
            </span>
          </div>
          <div class="text-xs font-extrabold text-white truncate max-w-[130px] sm:max-w-[180px] group-hover:text-lb-blue transition-colors">
            ${esc(item.title)}
          </div>
          ${extraObj ? `<div class="text-[10px] text-[#9ab] truncate max-w-[140px]">↳ ${esc(extraObj.name)}</div>` : ''}
        </div>
      </button>

      <div class="px-2 py-1 rounded-xl bg-[#0e1217] border border-white/10 text-xs sm:text-sm font-black text-white mv-tabular"
           id="mv-floating-timer-clock">
        ${clockStr}
      </div>

      <div class="flex items-center gap-1 flex-shrink-0">
        <button type="button" onclick="PlayTimer.togglePause()"
                title="${t.isRunning ? 'Pausar' : 'Reanudar'}"
                class="w-8 h-8 rounded-xl ${
                  t.isRunning
                    ? 'bg-amber-400/15 hover:bg-amber-400 text-amber-300 hover:text-black border border-amber-400/40'
                    : 'bg-[#00e054] text-black'
                } text-xs font-black flex items-center justify-center transition-colors">
          <i class="fa-solid ${t.isRunning ? 'fa-pause' : 'fa-play'}"></i>
        </button>
        <button type="button" onclick="PlayTimer.openFinishModal()"
                title="Terminar y guardar sesión"
                class="h-8 px-2.5 rounded-xl bg-lb-blue hover:opacity-95 text-black text-[11px] font-extrabold flex items-center gap-1">
          <i class="fa-solid fa-stop text-[10px]"></i><span class="hidden sm:inline">Terminar</span>
        </button>
      </div>
    </div>
  `;

  ensureTickLoop();
}

async function beginNewTimer(itemId, extraId = '') {
  const item = getWorkById(itemId);
  if (!item) return;

  if (item.status === 'backlog') {
    item.status = 'playing';
  }

  appState.settings.activeTimer = {
    itemId: item.id,
    extraId: extraId || '',
    isRunning: true,
    startedAt: Date.now(),
    accumulatedMs: 0
  };

  await saveStateToDB();
  renderFloatingTimerBar();
  window.ShelfWorkModal?.refreshIfOpen?.();
  window.App?.refreshCurrentView?.();
  showToast(`Cronómetro iniciado: "${item.title}"`);
}

function closeFinishModalDOM() {
  const host = document.getElementById('modal-sub');
  if (host) {
    host.classList.add('hidden');
    host.innerHTML = '';
  }
}

export const PlayTimer = {
  refreshBar: renderFloatingTimerBar,

  async start(itemId, extraId = '') {
    const current = getActiveTimer();
    if (current && current.itemId !== itemId) {
      const prevWork = getWorkById(current.itemId);
      openConfirmModal({
        title: 'Ya tienes una sesión activa',
        message: `Actualmente estás cronometrando "${prevWork?.title || 'otra obra'}". ¿Quieres descartar ese reloj e iniciar "${getWorkById(itemId)?.title || 'esta obra'}"?`,
        confirmLabel: 'Cambiar de obra',
        danger: false,
        onConfirm: async () => {
          await beginNewTimer(itemId, extraId);
        }
      });
      return;
    }
    if (current && current.itemId === itemId) {
      current.extraId = extraId || current.extraId || '';
      if (!current.isRunning) {
        current.startedAt = Date.now();
        current.isRunning = true;
      }
      await saveStateToDB();
      renderFloatingTimerBar();
      window.ShelfWorkModal?.refreshIfOpen?.();
      return;
    }
    await beginNewTimer(itemId, extraId);
  },

  async setTargetExtra(extraId) {
    const t = getActiveTimer();
    if (!t) return;
    t.extraId = extraId || '';
    await saveStateToDB();
    renderFloatingTimerBar();
    window.ShelfWorkModal?.refreshIfOpen?.();
  },

  async togglePause() {
    const t = getActiveTimer();
    if (!t) return;

    if (t.isRunning) {
      t.accumulatedMs = getActiveTimerElapsedMs();
      t.isRunning = false;
      t.startedAt = null;
    } else {
      t.startedAt = Date.now();
      t.isRunning = true;
    }

    await saveStateToDB();
    renderFloatingTimerBar();
    window.ShelfWorkModal?.refreshIfOpen?.();
  },

  openWorkSessions() {
    const t = getActiveTimer();
    if (!t) return;
    window.ShelfWorkModal?.open?.(t.itemId, 'sessions');
  },

  async openFinishModal() {
    const t = getActiveTimer();
    if (!t) return;

    // Pausar exactamente al abrir el resumen para que no corra mientras escribes
    if (t.isRunning) {
      t.accumulatedMs = getActiveTimerElapsedMs();
      t.isRunning = false;
      t.startedAt = null;
      await saveStateToDB();
      renderFloatingTimerBar();
      window.ShelfWorkModal?.refreshIfOpen?.();
    }

    const item = getWorkById(t.itemId);
    const host = document.getElementById('modal-sub');
    if (!item || !host) return;

    const totalMinutes = Math.max(1, Math.round(t.accumulatedMs / 60000));
    const defHours = Math.floor(totalMinutes / 60);
    const defMins = totalMinutes % 60;
    const todayIso = new Date().toISOString().slice(0, 10);
    const extras = Array.isArray(item.extras) ? item.extras : [];

    host.innerHTML = `
      <div class="mv-anim-in bg-[#1b2128] border border-white/12 rounded-t-2xl sm:rounded-2xl max-w-md w-full p-5 space-y-4 shadow-2xl">
        <div class="flex items-center justify-between border-b border-white/[0.07] pb-3">
          <div>
            <h3 class="text-sm font-black text-white flex items-center gap-2">
              <i class="fa-solid fa-flag-checkered text-[#00e054]"></i>
              <span>Guardar Sesión Terminada</span>
            </h3>
            <p class="text-[11px] text-[#9ab] truncate max-w-[260px]">${esc(item.title)}</p>
          </div>
          <button type="button" onclick="PlayTimer.closeFinishModal()" class="text-[#8c9baa] hover:text-white">
            <i class="fa-solid fa-xmark"></i>
          </button>
        </div>

        <div class="space-y-3">
          <div class="grid grid-cols-3 gap-2.5">
            <div>
              <label class="block text-[10px] font-bold uppercase text-[#8c9baa] mb-1">Horas</label>
              <input id="mv-fin-hours" type="number" min="0" max="999" value="${defHours}"
                     class="w-full h-9 px-2.5 rounded-xl bg-[#12161b] border border-white/10 text-white text-xs font-black text-center mv-tabular focus:outline-none focus:border-[#00e054]" />
            </div>
            <div>
              <label class="block text-[10px] font-bold uppercase text-[#8c9baa] mb-1">Minutos</label>
              <input id="mv-fin-mins" type="number" min="0" max="59" value="${defMins}"
                     class="w-full h-9 px-2.5 rounded-xl bg-[#12161b] border border-white/10 text-white text-xs font-black text-center mv-tabular focus:outline-none focus:border-[#00e054]" />
            </div>
            <div>
              <label class="block text-[10px] font-bold uppercase text-[#8c9baa] mb-1">Fecha</label>
              <input id="mv-fin-date" type="date" value="${todayIso}"
                     class="w-full h-9 px-2 rounded-xl bg-[#12161b] border border-white/10 text-white text-[11px] focus:outline-none focus:border-[#00e054]" />
            </div>
          </div>

          ${extras.length > 0 ? `
            <div>
              <label class="block text-[10px] font-bold uppercase text-[#8c9baa] mb-1">Asignar tiempo a</label>
              <select id="mv-fin-extra"
                      class="w-full h-9 px-3 rounded-xl bg-[#12161b] border border-white/10 text-white text-xs font-semibold focus:outline-none">
                <option value="">Obra Principal / Base</option>
                ${extras.map((ex) => `<option value="${ex.id}" ${t.extraId === ex.id ? 'selected' : ''}>DLC / Temp: ${esc(ex.name)}</option>`).join('')}
              </select>
            </div>
          ` : ''}

          <div>
            <label class="block text-[10px] font-bold uppercase text-[#8c9baa] mb-1">Nota de la sesión (opcional)</label>
            <input id="mv-fin-note" type="text"
                   onkeydown="if(event.key==='Enter') PlayTimer.confirmSaveSession()"
                   placeholder="Ej: Jefe derrotado, Caps 5-8, Tartarus bloque 3..."
                   class="w-full h-9 px-3 rounded-xl bg-[#12161b] border border-white/10 text-white text-xs focus:outline-none focus:border-[#00e054]" />
          </div>
        </div>

        <div class="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.07]">
          <button type="button" onclick="PlayTimer.discardSession()"
                  class="px-3 py-2 rounded-xl bg-red-500/15 hover:bg-red-500/30 text-red-300 text-xs font-bold">
            Descartar
          </button>
          <div class="flex items-center gap-2">
            <button type="button" onclick="PlayTimer.resumeFromModal()"
                    class="px-3 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-white text-xs font-semibold">
              Seguir contando
            </button>
            <button type="button" onclick="PlayTimer.confirmSaveSession()"
                    class="px-4 py-2 rounded-xl bg-[#00e054] hover:bg-[#00c84b] text-black text-xs font-extrabold shadow">
              Guardar sesión
            </button>
          </div>
        </div>
      </div>
    `;
    host.classList.remove('hidden');
    host.onclick = (e) => { if (e.target === host) closeFinishModalDOM(); };
    setTimeout(() => document.getElementById('mv-fin-note')?.focus(), 30);
  },

  closeFinishModal: closeFinishModalDOM,

  async resumeFromModal() {
    closeFinishModalDOM();
    const t = getActiveTimer();
    if (t && !t.isRunning) {
      t.startedAt = Date.now();
      t.isRunning = true;
      await saveStateToDB();
      renderFloatingTimerBar();
      window.ShelfWorkModal?.refreshIfOpen?.();
    }
  },

  async discardSession() {
    closeFinishModalDOM();
    appState.settings.activeTimer = null;
    await saveStateToDB();
    renderFloatingTimerBar();
    window.ShelfWorkModal?.refreshIfOpen?.();
    window.App?.refreshCurrentView?.();
    showToast('Sesión descartada', 'info');
  },

  async confirmSaveSession() {
    const t = getActiveTimer();
    const item = t ? getWorkById(t.itemId) : null;
    if (!item) {
      closeFinishModalDOM();
      return;
    }

    const h = Math.max(0, parseInt(document.getElementById('mv-fin-hours')?.value || '0', 10) || 0);
    const m = Math.max(0, parseInt(document.getElementById('mv-fin-mins')?.value || '0', 10) || 0);
    const totalMinutes = h * 60 + m;

    if (totalMinutes <= 0) {
      showToast('La sesión debe durar al menos 1 minuto para guardarse.', 'info');
      return;
    }

    const dateVal = document.getElementById('mv-fin-date')?.value || new Date().toISOString().slice(0, 10);
    const extraId = document.getElementById('mv-fin-extra')?.value || t.extraId || '';
    const note = (document.getElementById('mv-fin-note')?.value || '').trim();

    if (!Array.isArray(item.sessions)) item.sessions = [];
    item.sessions.unshift({
      id: uid('ses'),
      date: dateVal,
      durationMinutes: totalMinutes,
      extraId,
      note,
      createdAt: Date.now()
    });

    appState.settings.activeTimer = null;
    closeFinishModalDOM();
    await saveStateToDB();
    renderFloatingTimerBar();
    window.ShelfWorkModal?.refreshIfOpen?.();
    window.App?.refreshCurrentView?.();
    showToast(`Sesión guardada (+${h > 0 ? `${h}h ` : ''}${m}m)`);
  }
};

export function initPlayTimer() {
  renderFloatingTimerBar();
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) updateLiveClocksInDOM();
  });
}

window.PlayTimer = PlayTimer;
