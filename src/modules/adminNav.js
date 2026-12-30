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

const counts = {}; // por apartado, lo que suma cada módulo

/** Cuántas cosas hay por mirar en un apartado. */
export function setAdminBadge(name, value, source = 'general') {
  counts[name] = { ...counts[name], [source]: value };
  const count = Object.values(counts[name]).reduce((a, b) => a + b, 0);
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
    SECTIONS.forEach((s) => { delete counts[s]; setAdminBadge(s, 0); });
  });
}
