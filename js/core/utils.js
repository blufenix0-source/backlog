const STAR_PATH = 'M12 2l2.92 6.26L22 9.27l-5.12 4.86L18.18 21 12 17.56 5.82 21l1.3-6.87L2 9.27l7.08-1.01L12 2z';

export function uid(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function esc(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export function escJsAttr(str) {
  return esc(String(str || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'"));
}

export function cleanYear(raw) {
  const s = String(raw || '').trim();
  if (!/^\d{4}$/.test(s)) return '';
  const n = parseInt(s, 10);
  return (n >= 1900 && n <= 2100) ? String(n) : '';
}

export function cleanMonth(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  const n = parseInt(s, 10);
  if (isNaN(n) || n < 1 || n > 12) return '';
  return n < 10 ? `0${n}` : `${n}`;
}

export function extractYearFromDate(raw) {
  if (!raw) return '';
  const s = String(raw).trim();
  if (/^\d{4}$/.test(s)) return cleanYear(s);
  const iso = s.match(/^(\d{4})[-/]/);
  if (iso) return cleanYear(iso[1]);
  const dmy = s.match(/[-/](\d{4})$/);
  if (dmy) return cleanYear(dmy[1]);
  return '';
}

export function extractMonthFromDate(raw) {
  if (!raw) return '';
  const s = String(raw).trim();
  const iso = s.match(/^\d{4}[-/](\d{1,2})/);
  if (iso) return cleanMonth(iso[1]);
  const dmy = s.match(/^\d{1,2}[-/](\d{1,2})[-/]\d{4}$/);
  if (dmy) return cleanMonth(dmy[1]);
  return '';
}

export function getTrafficColor(rawVal) {
  const v = Number(rawVal || 0);
  if (v <= 0) return '#8c9baa';
  if (v < 4.0) return '#ff5252';
  if (v < 7.0) return '#feca57';
  return '#00e054';
}

export function build10StarsHTML(rawRating) {
  const val = Math.max(0, Math.min(10, Math.round((Number(rawRating) || 0) * 10) / 10));
  if (val <= 0) return '';
  const color = getTrafficColor(val);
  let stars = '';

  for (let i = 1; i <= 10; i++) {
    const pct = Math.round(Math.max(0, Math.min(1, val - (i - 1))) * 100);
    if (pct >= 100) {
      stars += `<span class="mv-s10-unit"><svg viewBox="0 0 24 24" fill="${color}"><path d="${STAR_PATH}"/></svg></span>`;
    } else if (pct <= 0) {
      stars += `<span class="mv-s10-unit"><svg viewBox="0 0 24 24" fill="rgba(154,171,187,0.22)"><path d="${STAR_PATH}"/></svg></span>`;
    } else {
      stars += `<span class="mv-s10-unit">
        <svg viewBox="0 0 24 24" fill="rgba(154,171,187,0.22)"><path d="${STAR_PATH}"/></svg>
        <svg viewBox="0 0 24 24" fill="${color}" style="clip-path:inset(0 ${100 - pct}% 0 0)"><path d="${STAR_PATH}"/></svg>
      </span>`;
    }
  }

  return `<span class="mv-stars10-wrap" title="${val.toFixed(1)} / 10">
    <span class="mv-stars10-track">${stars}</span>
    <span class="mv-s10-num" style="color:${color}">${val.toFixed(1)}</span>
  </span>`;
}

export function computeProgressStats(itemsList = []) {
  const backlog = itemsList.filter((i) => i.status === 'backlog').length;
  const playing = itemsList.filter((i) => i.status === 'playing').length;
  const completed = itemsList.filter((i) => i.status === 'completed').length;
  const dropped = itemsList.filter((i) => i.status === 'dropped').length;
  const active = backlog + playing + completed;
  const percent = active > 0 ? Math.round((completed / active) * 100) : 0;
  return { total: itemsList.length, backlog, playing, completed, dropped, active, percent };
}

export function renderFanStackHTML(itemsList = [], fallbackIcon = 'fa-layer-group', isMini = false) {
  const recent3 = [...itemsList]
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
    .slice(0, 3);

  const slots = [
    { item: recent3[0] || null, pos: isMini ? 'mini-pos-center' : 'fan-pos-center', zReal: 30 },
    { item: recent3[1] || null, pos: isMini ? 'mini-pos-left'   : 'fan-pos-left',   zReal: 20 },
    { item: recent3[2] || null, pos: isMini ? 'mini-pos-right'  : 'fan-pos-right',  zReal: 15 }
  ];

  const cardCls = isMini ? 'mini-stack-card' : 'fan-item';
  const stageCls = isMini ? 'mini-stack-3col' : 'fan-stack';

  return `
    <div class="${stageCls}">
      ${slots.map((slot) => {
        const src = slot.item?.coverData || slot.item?.cover || '';
        if (src) {
          return `<div class="${cardCls} ${slot.pos}" style="z-index:${slot.zReal};">
            <img src="${src}" alt="" loading="lazy" class="w-full h-full object-cover pointer-events-none" />
          </div>`;
        }
        return `<div class="${cardCls} is-placeholder ${slot.pos} flex items-center justify-center text-lb-text/30" style="z-index:1;">
          <i class="fa-solid ${fallbackIcon} ${isMini ? 'text-[10px] sm:text-xs' : 'text-base'}"></i>
        </div>`;
      }).join('')}
    </div>
  `;
}

export function createStylizedOfflinePoster(title, subtitle, bgTop, bgBottom, accentColor, iconSymbol) {
  const canvas = document.createElement('canvas');
  canvas.width = 400;
  canvas.height = 600;
  const ctx = canvas.getContext('2d');

  const grad = ctx.createLinearGradient(0, 0, 0, 600);
  grad.addColorStop(0, bgTop);
  grad.addColorStop(1, bgBottom);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 400, 600);

  ctx.strokeStyle = accentColor;
  ctx.globalAlpha = 0.22;
  ctx.lineWidth = 3;
  ctx.strokeRect(22, 22, 356, 556);
  ctx.beginPath();
  ctx.arc(200, 210, 95, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 1;

  ctx.fillStyle = accentColor;
  ctx.font = 'bold 64px Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(iconSymbol, 200, 232);

  ctx.fillStyle = '#ffffff';
  ctx.font = '800 30px Inter, sans-serif';
  const words = String(title || 'Obra').toUpperCase().split(' ');
  let line = '';
  let y = 370;
  for (let i = 0; i < words.length; i++) {
    const testLine = line + words[i] + ' ';
    if (ctx.measureText(testLine).width > 320 && i > 0) {
      ctx.fillText(line.trim(), 200, y);
      line = words[i] + ' ';
      y += 38;
    } else {
      line = testLine;
    }
  }
  ctx.fillText(line.trim(), 200, y);

  ctx.fillStyle = accentColor;
  ctx.font = '600 17px Inter, sans-serif';
  ctx.fillText(String(subtitle || ''), 200, y + 40);

  return canvas.toDataURL('image/webp', 0.82);
}

export function compressImageFile(file, maxSide = 720, quality = 0.82) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        let w = img.width;
        let h = img.height;
        if (w > maxSide || h > maxSide) {
          if (w >= h) { h = Math.round((h * maxSide) / w); w = maxSide; }
          else { w = Math.round((w * maxSide) / h); h = maxSide; }
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        canvas.getContext('2d').drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/webp', quality));
      };
      img.onerror = () => resolve(e.target.result);
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  });
}

export async function convertUrlToOfflineBase64(rawUrl, targetW = 400, targetH = 600) {
  if (!rawUrl) return '';
  if (rawUrl.startsWith('data:image/')) return rawUrl;

  const candidates = [
    `https://wsrv.nl/?url=${encodeURIComponent(rawUrl)}&w=${targetW}&h=${targetH}&fit=cover&output=webp`,
    `https://images.weserv.nl/?url=${encodeURIComponent(rawUrl)}&w=${targetW}&h=${targetH}&fit=cover&output=webp`,
    rawUrl
  ];

  for (const candidateUrl of candidates) {
    try {
      const dataUrl = await new Promise((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        const timer = setTimeout(() => reject(new Error('timeout')), 7500);
        img.onload = () => {
          clearTimeout(timer);
          try {
            const canvas = document.createElement('canvas');
            canvas.width = targetW;
            canvas.height = targetH;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#14181c';
            ctx.fillRect(0, 0, targetW, targetH);
            const scale = Math.max(targetW / img.width, targetH / img.height);
            const w = img.width * scale;
            const h = img.height * scale;
            ctx.drawImage(img, (targetW - w) / 2, (targetH - h) / 2, w, h);
            resolve(canvas.toDataURL('image/webp', 0.80));
          } catch (err) {
            reject(err);
          }
        };
        img.onerror = (err) => {
          clearTimeout(timer);
          reject(err);
        };
        img.src = candidateUrl;
      });
      if (dataUrl && dataUrl.startsWith('data:image')) return dataUrl;
    } catch (_) {}
  }
  return rawUrl;
}

export function loadCanvasImage(src) {
  return new Promise((resolve) => {
    if (!src) { resolve(null); return; }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

export function drawCoverFit(ctx, img, x, y, w, h) {
  if (!img) {
    ctx.fillStyle = '#262f3a';
    ctx.fillRect(x, y, w, h);
    return;
  }
  const scale = Math.max(w / img.width, h / img.height);
  const sw = w / scale;
  const sh = h / scale;
  ctx.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, x, y, w, h);
}

export function showToast(message, type = 'success') {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const el = document.createElement('div');
  const borderCol = type === 'error' ? 'border-red-500' : type === 'info' ? 'border-lb-blue' : 'border-lb-green';
  const icon = type === 'error'
    ? 'fa-triangle-exclamation text-red-400'
    : type === 'info'
      ? 'fa-circle-info text-lb-blue'
      : 'fa-circle-check text-lb-green';

  el.className = `pointer-events-auto bg-[#1f252c] text-white text-xs font-semibold px-3.5 py-2.5 rounded-xl border border-lb-border border-l-4 ${borderCol} shadow-2xl flex items-center gap-2 transition-all duration-300`;
  el.innerHTML = `<i class="fa-solid ${icon}"></i><span>${esc(message)}</span>`;
  container.appendChild(el);

  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transform = 'translateY(8px)';
    setTimeout(() => el.remove(), 280);
  }, 2800);
}

let pendingConfirmFn = null;

export function openConfirmModal({ title, message, confirmLabel = 'Confirmar', danger = true, onConfirm }) {
  const host = document.getElementById('modal-confirm');
  if (!host) return;
  pendingConfirmFn = onConfirm;

  host.innerHTML = `
    <div class="mv-anim-in bg-lb-surface border border-lb-border rounded-2xl max-w-sm w-full p-5 space-y-3.5 shadow-2xl">
      <h3 class="text-sm font-extrabold text-white">${esc(title)}</h3>
      <p class="text-xs text-lb-text leading-relaxed">${esc(message)}</p>
      <div class="flex justify-end gap-2 pt-1">
        <button type="button" id="mv-confirm-cancel" class="px-3.5 py-2 rounded-xl bg-lb-elevated hover:bg-lb-border text-white text-xs font-semibold">Cancelar</button>
        <button type="button" id="mv-confirm-ok" class="px-4 py-2 rounded-xl ${danger ? 'bg-red-500 hover:bg-red-400 text-white' : 'bg-lb-green hover:brightness-105 text-black'} font-extrabold text-xs">${esc(confirmLabel)}</button>
      </div>
    </div>
  `;
  host.classList.remove('hidden');

  host.onclick = (e) => { if (e.target === host) closeConfirmModal(); };
  document.getElementById('mv-confirm-cancel').onclick = closeConfirmModal;
  document.getElementById('mv-confirm-ok').onclick = async () => {
    const fn = pendingConfirmFn;
    closeConfirmModal();
    if (fn) await fn();
  };
}

export function closeConfirmModal() {
  pendingConfirmFn = null;
  const host = document.getElementById('modal-confirm');
  if (host) {
    host.classList.add('hidden');
    host.innerHTML = '';
  }
}

export function attachHorizontalDragScroll(el) {
  if (!el || el.dataset.dragBound) return;
  el.dataset.dragBound = '1';
  let isDown = false;
  let startX = 0;
  let startScrollLeft = 0;
  let dragged = false;

  el.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    isDown = true;
    dragged = false;
    startX = e.pageX;
    startScrollLeft = el.scrollLeft;
  });

  window.addEventListener('mousemove', (e) => {
    if (!isDown) return;
    const dx = e.pageX - startX;
    if (Math.abs(dx) > 6) {
      dragged = true;
      el.classList.add('is-dragging');
      el.scrollLeft = startScrollLeft - dx;
    }
  });

  window.addEventListener('mouseup', () => {
    if (!isDown) return;
    isDown = false;
    el.classList.remove('is-dragging');
    if (dragged) setTimeout(() => { dragged = false; }, 40);
  });

  el.addEventListener('click', (e) => {
    if (dragged) { e.preventDefault(); e.stopPropagation(); }
  }, true);

  el.addEventListener('wheel', (e) => {
    if (el.scrollWidth <= el.clientWidth + 2) return;
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      el.scrollLeft += e.deltaY;
      e.preventDefault();
    }
  }, { passive: false });
}
