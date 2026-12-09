// Configuración central. Aquí NUNCA van claves privadas.
// La anon key de Supabase es pública por diseño (la seguridad real la da RLS);
// se inyecta en despliegue mediante window.__ENV__ (p. ej. un env.js generado en build).
const APP_CONFIG = Object.freeze({
  appName: 'El Guerra',
  appTitle: 'El Guerra · Gestión Integral & CRM',
  city: 'Granada',
  tenantId: 'el-guerra-granada',
  storageNamespace: 'el_guerra_v1',
  limits: { paxMin: 1, paxMax: 200, boxesMin: 1, boxesMax: 9999, nameMax: 80, notesMax: 200 },
  expiry: { alertDays: 45, urgentDays: 20 },
  zones: [
    { tenant_id: 'el-guerra-granada', name: 'La Casona', env: 'Interior', capacity: 130, active: true },
    { tenant_id: 'el-guerra-granada', name: 'Salón Andalucía', env: 'Interior', capacity: 400, active: true },
    { tenant_id: 'el-guerra-granada', name: 'Terraza', env: 'Exterior', capacity: 60, active: true },
    { tenant_id: 'el-guerra-granada', name: 'Los Toneles', env: 'Exterior', capacity: 35, active: true }
  ],
  api: {
    supabaseUrl: (window.__ENV__ && window.__ENV__.SUPABASE_URL) || null,
    supabaseAnonKey: (window.__ENV__ && window.__ENV__.SUPABASE_ANON_KEY) || null,
    whatsappProxyUrl: (window.__ENV__ && window.__ENV__.WHATSAPP_PROXY_URL) || null // tu backend, nunca el token de Meta
  }
});
