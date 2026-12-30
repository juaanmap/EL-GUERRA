// src/modules/equipo.js — Altas, claves y permisos del equipo (Dirección). Las hace la función "equipo" de Supabase.
import { getDB, getCurrentUserEmail, getCurrentUserRole } from './auth.js';
import { showToast, showError, escapeHTML, scrollMode } from '../utils/dom.js';
import { SUPABASE_URL, SUPABASE_ANON_KEY, TENANT_ID } from '../config.js';

const ROLE_NAMES = { sala: 'Sala', superadmin: 'Dirección' };

async function callTeam(body) {
  const { data: { session } } = await getDB().auth.getSession();
  if (!session?.access_token) throw new Error('Sesión caducada. Vuelve a entrar.');
  let res;
  try {
    res = await fetch(`${SUPABASE_URL}/functions/v1/equipo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${session.access_token}` },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error('No responde: o no hay red, o falta crear la función "equipo" en Supabase');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) throw new Error(data.error || 'Falta crear la función "equipo" en Supabase');
  return data;
}

export async function loadTeam() {
  const tbody = document.getElementById('admin-users-tbody');
  if (!tbody) return;
  const { data, error } = await getDB()
    .from('perfiles').select('id, email, rol, debe_cambiar_password').eq('tenant_id', TENANT_ID).order('created_at');
  if (error) {
    tbody.innerHTML = `<tr><td colspan="4" class="py-4 px-4 text-sm text-rose-700">No se pudo cargar el equipo: ${escapeHTML(error.message)}</td></tr>`;
    return;
  }

  tbody.innerHTML = data.map(u => {
    const isMe = u.email === getCurrentUserEmail();
    const id = escapeHTML(u.id);
    const email = escapeHTML(u.email);
    const other = u.rol === 'superadmin' ? 'sala' : 'superadmin';
    const button = (action, text, extra = '') => `<button type="button" data-team-action="${action}" data-id="${id}" data-email="${email}" ${extra} class="eg-btn-secondary min-h-[44px] px-3 text-sm">${text}</button>`;
    return `
      <tr>
        <td data-label="Correo" class="py-3 px-4 font-semibold text-[var(--eg-ink)]"><span class="break-all">${email}</span></td>
        <td data-label="Permiso" class="py-3 px-4"><span class="text-xs font-semibold px-2.5 py-1 rounded-full ${u.rol === 'superadmin' ? 'bg-[var(--eg-accent-soft)] text-[var(--eg-accent)]' : 'bg-[var(--eg-surface-muted)] text-[var(--eg-ink-soft)]'}">${escapeHTML(ROLE_NAMES[u.rol] || u.rol)}</span></td>
        <td data-label="Acceso" class="py-3 px-4 text-sm"><span class="${u.debe_cambiar_password ? 'text-[var(--eg-ochre)]' : 'text-[var(--eg-olive)]'} font-semibold">${u.debe_cambiar_password ? 'Todavía no ha entrado' : 'Activo'}</span></td>
        <td class="py-3 px-4 md:text-right">${isMe ? '<span class="text-sm text-[var(--eg-ink-soft)]">Eres tú</span>' : `
          <div class="flex flex-wrap gap-1.5 md:justify-end">
            ${button('clave', 'Clave nueva')}
            ${button('rol', `Pasar a ${ROLE_NAMES[other]}`, `data-rol="${other}"`)}
            ${button('quitar', 'Quitar')}
          </div>`}</td>
      </tr>`;
  }).join('');
}

/** La clave se enseña una sola vez: no se guarda en ningún sitio. */
function showPassword(email, clave) {
  const box = document.getElementById('team-password');
  box.innerHTML = `
    <p class="text-sm text-[var(--eg-ink)]">Dale estos datos a <strong class="break-all">${escapeHTML(email)}</strong>. Al entrar tendrá que poner su propia clave.</p>
    <p class="font-mono text-lg font-semibold text-[var(--eg-ink)] select-all">${escapeHTML(clave)}</p>
    <div class="flex gap-2">
      <button type="button" data-team-action="copy" class="eg-btn-primary min-h-[44px] px-4 text-sm">Copiar</button>
      <button type="button" data-team-action="close" class="eg-btn-secondary min-h-[44px] px-4 text-sm">Ya está</button>
    </div>`;
  box.querySelector('[data-team-action="copy"]').addEventListener('click', async () => {
    const text = `App de El Guerra: ${location.origin}${location.pathname}\nCorreo: ${email}\nClave provisional: ${clave}`;
    try {
      await navigator.clipboard.writeText(text);
      showToast('Copiado: pégalo en un mensaje para esa persona');
    } catch {
      showToast('No se ha podido copiar: apunta la clave a mano', true);
    }
  });
  box.classList.remove('hidden');
  box.scrollIntoView({ behavior: scrollMode(), block: 'center' });
}

function hidePassword() {
  const box = document.getElementById('team-password');
  if (!box) return;
  box.innerHTML = '';
  box.classList.add('hidden');
}

async function run(btn, body, onDone) {
  if (btn.disabled) return;
  btn.disabled = true;
  try {
    onDone(await callTeam(body));
    await loadTeam();
  } catch (err) {
    showError('Equipo', err, 'equipo');
  } finally {
    btn.disabled = false;
  }
}

function handleClick(e) {
  const btn = e.target.closest('[data-team-action]');
  if (!btn) return;
  const { teamAction: action, id, email, rol } = btn.dataset;
  if (action === 'close') hidePassword();
  else if (action === 'clave') {
    if (window.confirm(`¿Crear una clave nueva para ${email}? La que tiene dejará de valer.`)) run(btn, { accion: 'clave', id }, ({ clave }) => showPassword(email, clave));
  } else if (action === 'rol') {
    const text = rol === 'superadmin' ? 'Podrá verlo y cambiarlo todo.' : 'Dejará de ver Dirección.';
    if (window.confirm(`¿Pasar a ${email} a ${ROLE_NAMES[rol]}? ${text}`)) run(btn, { accion: 'rol', id, rol }, () => showToast('Permiso cambiado'));
  } else if (action === 'quitar') {
    if (window.confirm(`¿Quitar el acceso a ${email}? No podrá volver a entrar. Lo que haya apuntado se conserva.`)) run(btn, { accion: 'quitar', id }, () => { hidePassword(); showToast('Acceso quitado'); });
  }
}

function handleCreate(e) {
  e.preventDefault();
  const input = document.getElementById('team-email');
  const email = input.value.trim().toLowerCase();
  run(document.getElementById('team-save'), { accion: 'crear', email, rol: document.getElementById('team-role').value }, ({ clave }) => {
    input.value = '';
    showPassword(email, clave);
  });
}

export function initTeam() {
  document.getElementById('admin-team-card')?.addEventListener('click', handleClick);
  document.getElementById('team-form')?.addEventListener('submit', handleCreate);
  document.addEventListener('session:closed', hidePassword);
  document.addEventListener('tab:changed', (e) => {
    hidePassword();
    if (e.detail?.tab === 'admin' && getCurrentUserRole() === 'superadmin') loadTeam();
  });
}
