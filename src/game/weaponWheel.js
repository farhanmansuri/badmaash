import { WEAPON_SPECS } from './combat.js';

const WEAPON_ICONS = {
  unarmed: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M9 11V6a1.5 1.5 0 0 1 3 0v4"/><path d="M12 10V5a1.5 1.5 0 0 1 3 0v5"/><path d="M15 10V6.5a1.5 1.5 0 0 1 3 0V14a5 5 0 0 1-5 5h-2a5 5 0 0 1-5-5v-3.5a1.5 1.5 0 0 1 3 0V11"/></svg>`,
  pistol: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8h15l2 2v2h-4l-1 2h-3l-1 5H7l1-5H5l-2-2V8z"/><path d="M10 12h3"/></svg>`,
  heavy_pistol: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 7h17l3 2v3h-5l-1 2h-3l-1 5H7l1-5H4l-2-2V7z"/><path d="M7 9h9"/></svg>`,
  smg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M2 9h16l3 2v2h-4l-1 4h-2.5l.8-4H10l-1 5H6.5l1-5H4L2 11V9z"/><path d="M14 9V7h3v2"/></svg>`,
  rifle: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M1 10h20l2 1.5-2 1.5h-6l-.8 3h-2.2l.5-3H9l-.8 4H6l.7-4H3l-2 2v-5z"/><path d="M9 10V8h5v2"/></svg>`,
  shotgun: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 10h21v2.5H12l-2 2.5H6l-3 2-2-2 2-2.5H1V10z"/><path d="M13 12.5h5"/></svg>`,
  sniper: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M1 11.5h22"/><path d="M8 9h7"/><path d="M11.5 7v2"/><path d="M4 11.5l-2 3.5h3l2-3.5"/><path d="M10 11.5l-.5 3h2l.5-3"/><circle cx="11.5" cy="8.5" r="1.1"/></svg>`,
  melee: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 19l11-11"/><path d="M14.5 6.5l3 3"/><path d="M4 20l2-2"/><path d="M16 5l3 3"/></svg>`,
};

export class WeaponWheel {
  constructor(combat, callbacks = {}) {
    this.combat = combat;
    this.onOpen = callbacks.onOpen || (() => {});
    this.onClose = callbacks.onClose || (() => {});
    this.onHover = callbacks.onHover || (() => {});

    this.overlay = document.getElementById('weapon-wheel');
    this.slotsWrap = document.getElementById('ww-slots');
    this.centerName = document.getElementById('ww-center-name');
    this.centerCat = document.getElementById('ww-center-cat');
    this.centerAmmo = document.getElementById('ww-center-ammo');
    this.dmgBar = document.getElementById('ww-dmg-bar');
    this.rngBar = document.getElementById('ww-rng-bar');
    this.svgRing = document.getElementById('ww-ring-svg');

    this.isOpen = false;
    this.hoveredIdx = 0;
    this.mode = 'hold'; // 'hold' | 'toggle'
    this.activePointerId = null;
    this.slotEls = [];
    this.wedgeEls = [];
    this._centerX = window.innerWidth / 2;
    this._centerY = window.innerHeight / 2;

    if (this.overlay && this.slotsWrap) {
      this.buildDOM();
    }
  }

  buildDOM() {
    const count = WEAPON_SPECS.length;
    const cx = 160;
    const cy = 160;
    const outerR = 152;
    const innerR = 64;
    const step = (Math.PI * 2) / count;
    const gap = 0.045;

    // Build crisp radial SVG wedge paths
    if (this.svgRing) {
      let svgHtml = '';
      for (let i = 0; i < count; i++) {
        const a0 = -Math.PI / 2 - step / 2 + i * step + gap;
        const a1 = -Math.PI / 2 + step / 2 + i * step - gap;
        const x1 = cx + Math.cos(a0) * outerR;
        const y1 = cy + Math.sin(a0) * outerR;
        const x2 = cx + Math.cos(a1) * outerR;
        const y2 = cy + Math.sin(a1) * outerR;
        const x3 = cx + Math.cos(a1) * innerR;
        const y3 = cy + Math.sin(a1) * innerR;
        const x4 = cx + Math.cos(a0) * innerR;
        const y4 = cy + Math.sin(a0) * innerR;
        const d = [
          `M ${x1.toFixed(1)} ${y1.toFixed(1)}`,
          `A ${outerR} ${outerR} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`,
          `L ${x3.toFixed(1)} ${y3.toFixed(1)}`,
          `A ${innerR} ${innerR} 0 0 0 ${x4.toFixed(1)} ${y4.toFixed(1)}`,
          'Z',
        ].join(' ');
        svgHtml += `<path class="ww-wedge" data-idx="${i}" d="${d}" />`;
      }
      this.svgRing.innerHTML = svgHtml;
      this.wedgeEls = Array.from(this.svgRing.querySelectorAll('.ww-wedge'));
    }

    // Build positioned weapon icon + label + ammo slots
    this.slotsWrap.innerHTML = '';
    this.slotEls = WEAPON_SPECS.map((w, i) => {
      const ang = -Math.PI / 2 + i * step;
      const pctR = 34.2; // percentage radius from center of wheel
      const left = 50 + Math.cos(ang) * pctR;
      const top = 50 + Math.sin(ang) * pctR;

      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'ww-slot';
      el.dataset.idx = String(i);
      el.style.left = `${left.toFixed(2)}%`;
      el.style.top = `${top.toFixed(2)}%`;
      el.innerHTML = `
        <span class="ww-icon">${WEAPON_ICONS[w.id] || WEAPON_ICONS.pistol}</span>
        <span class="ww-label">${w.short || w.name}</span>
        <span class="ww-ammo"></span>
      `;
      el.addEventListener('pointerenter', () => {
        if (this.isOpen && w.unlocked !== false) this.setHovered(i);
      });
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        if (w.unlocked !== false) {
          this.hoveredIdx = i;
          this.close(true);
        }
      });
      this.slotsWrap.appendChild(el);
      return el;
    });

    // Clicking dark backdrop closes without changing weapon in toggle mode
    this.overlay.addEventListener('click', (e) => {
      if (e.target === this.overlay && this.mode === 'toggle') {
        this.close(false);
      }
    });
  }

  refreshAmmoAndLocks() {
    WEAPON_SPECS.forEach((w, i) => {
      const el = this.slotEls[i];
      if (!el) return;
      const locked = w.unlocked === false;
      el.classList.toggle('locked', locked);
      const ammoEl = el.querySelector('.ww-ammo');
      if (!ammoEl) return;
      if (locked) {
        ammoEl.textContent = 'LOCKED';
      } else if (w.id === 'unarmed') {
        ammoEl.textContent = 'FIST';
      } else if (w.isMelee) {
        ammoEl.textContent = 'MELEE';
      } else {
        const a = this.combat.ammo[w.id];
        ammoEl.textContent = a ? `${a.mag}/${a.reserve}` : '0/0';
      }
    });
  }

  setHovered(idx) {
    if (idx < 0 || idx >= WEAPON_SPECS.length) return;
    const w = WEAPON_SPECS[idx];
    if (!w || w.unlocked === false) return;
    if (this.hoveredIdx !== idx) {
      this.hoveredIdx = idx;
      this.onHover(idx);
    }

    this.slotEls.forEach((el, i) => {
      el.classList.toggle('active', i === idx);
      el.classList.toggle('equipped', i === this.combat.activeIdx);
    });
    this.wedgeEls.forEach((el, i) => {
      el.classList.toggle('active', i === idx);
    });

    if (this.centerName) this.centerName.textContent = w.name;
    if (this.centerCat) this.centerCat.textContent = (w.category || 'Gear').toUpperCase();
    if (this.centerAmmo) {
      if (w.id === 'unarmed') {
        this.centerAmmo.textContent = 'HOLSTERED';
      } else if (w.isMelee) {
        this.centerAmmo.textContent = 'INFINITE • CLOSE';
      } else {
        const a = this.combat.ammo[w.id];
        this.centerAmmo.textContent = a ? `${a.mag} / ${a.reserve}` : '0 / 0';
      }
    }
    if (this.dmgBar) {
      this.dmgBar.style.width = `${Math.min(100, Math.round((w.damage / 95) * 100))}%`;
    }
    if (this.rngBar) {
      this.rngBar.style.width = `${Math.min(100, Math.round((w.range / 140) * 100))}%`;
    }
  }

  open(mode = 'hold') {
    if (!this.overlay) return;
    this.mode = mode;
    this.isOpen = true;
    this.refreshAmmoAndLocks();
    this.overlay.classList.remove('hidden');
    // Trigger CSS expand animation on next frame
    requestAnimationFrame(() => {
      this.overlay.classList.add('open');
    });
    this._centerX = window.innerWidth / 2;
    this._centerY = window.innerHeight / 2;
    this.hoveredIdx = this.combat.activeIdx;
    this.setHovered(this.combat.activeIdx);
    this.onOpen();
  }

  close(applySelection = true) {
    if (!this.isOpen || !this.overlay) return;
    this.isOpen = false;
    this.activePointerId = null;
    this.overlay.classList.remove('open');
    const selected = this.hoveredIdx;
    setTimeout(() => {
      if (!this.isOpen) this.overlay.classList.add('hidden');
    }, 180);
    if (applySelection) {
      const ok = this.combat.selectWeapon(selected);
      this.onClose(ok ? selected : null);
    } else {
      this.onClose(null);
    }
  }

  toggle() {
    if (this.isOpen) this.close(false);
    else this.open('toggle');
  }

  updateSelectionFromPoint(clientX, clientY) {
    if (!this.isOpen) return;
    const dx = clientX - this._centerX;
    const dy = clientY - this._centerY;
    const dist = Math.hypot(dx, dy);
    if (dist < 28) return; // deadzone at center keeps current weapon

    // Angle clockwise starting from top (-PI/2)
    let angle = Math.atan2(dy, dx) + Math.PI / 2;
    if (angle < 0) angle += Math.PI * 2;
    const count = WEAPON_SPECS.length;
    const step = (Math.PI * 2) / count;
    const idx = Math.floor((angle + step / 2) / step) % count;
    this.setHovered(idx);
  }
}
