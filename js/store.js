// Repository: única puerta de acceso a datos. Todo es async para que migrar a
// Supabase (Postgres + RLS por tenant_id) solo requiera reescribir este archivo.
const Store = (() => {
  const NS = APP_CONFIG.storageNamespace;
  const TENANT = APP_CONFIG.tenantId;
  const SEEDS = { customers: 'data/clientes.json', bookings: 'data/reservas.json', waitlist: 'data/espera.json', stock: 'data/bebidas.json' };
  const key = c => `${NS}:${TENANT}:${c}`;

  function read(c) {
    try { const raw = localStorage.getItem(key(c)); return raw ? JSON.parse(raw) : null; }
    catch (e) { console.error('Lectura local fallida', c, e); return null; }
  }
  function write(c, data) {
    try { localStorage.setItem(key(c), JSON.stringify(data)); return true; }
    catch (e) { console.error('Escritura local fallida', c, e); return false; }
  }
  function normalize(item) {
    const out = { ...item, tenant_id: TENANT };
    ['id', 'pax', 'boxesCount', 'visits'].forEach(k => { if (k in out) out[k] = Number(out[k]); });
    delete out.daysLeft;
    return out;
  }
  async function list(c) {
    let data = read(c);
    if (!Array.isArray(data)) {
      const res = await fetch(SEEDS[c]);
      if (!res.ok) throw new Error('No se pudo cargar ' + SEEDS[c]);
      data = (await res.json()).map(normalize);
      write(c, data);
    }
    return data.map(normalize);
  }
  async function replaceAll(c, items) { return write(c, items.map(normalize)); }
  async function create(c, item) { const items = await list(c); items.push(normalize(item)); write(c, items); return item; }
  async function update(c, id, patch) {
    const items = await list(c);
    const i = items.findIndex(x => x.id === Number(id));
    if (i < 0) return null;
    items[i] = normalize({ ...items[i], ...patch }); write(c, items); return items[i];
  }
  async function remove(c, id) { const items = await list(c); return write(c, items.filter(x => x.id !== Number(id))); }
  async function getMeta() { return read('meta') || { cancelledCount: 0 }; }
  async function setMeta(meta) { return write('meta', meta); }
  async function resetDemo() {
    [...Object.keys(SEEDS), 'meta'].forEach(c => { try { localStorage.removeItem(key(c)); } catch (e) {} });
  }
  return { list, create, update, remove, replaceAll, getMeta, setMeta, resetDemo };
})();
