// src/modules/adminNav.js — Los cuatro apartados de Superadmin: solo se ve uno a la vez
const SECTIONS = ['restaurante', 'whatsapp', 'fallos', 'ajustes'];

export function showAdminSection(name) {
  if (!SECTIONS.includes(name)) return;
  for (const s of SECTIONS) document.getElementById(`admin-section-${s}`)?.classList.toggle('hidden', s !== name);
  document.querySelectorAll('[data-admin-section]').forEach((btn) => {
    const active = btn.dataset.adminSection === name;
    btn.setAttribute('aria-pressed', String(active));
    btn.classList.toggle('eg-btn-primary', active);
    btn.classList.toggle('eg-btn-secondary', !active);
  });
}

/** Cuántas cosas hay por mirar en un apartado. */
export function setAdminBadge(name, count) {
  const badge = document.getElementById(`admin-badge-${name}`);
  if (!badge) return;
  badge.textContent = count > 99 ? '99+' : String(count);
  badge.classList.toggle('hidden', count === 0);
}

export function initAdminNav() {
  document.getElementById('admin-nav')?.addEventListener('click', (e) => {
    const name = e.target.closest('[data-admin-section]')?.dataset.adminSection;
    if (name) showAdminSection(name);
  });
  document.addEventListener('session:closed', () => {
    showAdminSection('restaurante');
    SECTIONS.forEach(s => setAdminBadge(s, 0));
  });
}
