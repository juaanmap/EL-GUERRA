// scripts/copia-tablas.mjs — Qué entra en la copia de seguridad.
// El orden es el de restauración: primero aquello a lo que apuntan las demás.
// Al crear una tabla nueva hay que añadirla aquí; si se olvida, el parte diario avisa.
export const BACKUP_TABLES = [
  'perfiles',
  'zonas',
  'cierres_zona',
  'temporadas',
  'dias_especiales',
  'asistente_respuestas',
  'asistente_pendientes',
  'clientes',
  'reservas',
  'reservas_impresas',
  'reservas_avisos',
  'lista_espera',
  'notas_relevo',
  'avisos_equipo',
  'bebidas_proveedores',
  'bebidas_ubicaciones',
  'bebidas_productos',
  'bebidas_costes',
  'bebidas_camara_lotes',
  'bebidas_frigo_stock',
  'bebidas_pedidos',
  'bebidas_movimientos',
  'eventos_semana',
  'app_logs',
  'daily_reports',
  'audit_logs',
];

// Pueden no existir todavía (falta ejecutar su SQL)
export const OPTIONAL_TABLES = ['notas_relevo', 'temporadas', 'dias_especiales', 'asistente_respuestas', 'asistente_pendientes', 'reservas_impresas', 'reservas_avisos', 'avisos_equipo'];

// Solo sirven un rato: conversaciones de WhatsApp a medias y claves contra apuntes repetidos.
// Las notificaciones se vuelven a activar en cada móvil, y su clave privada no debe salir en una copia.
export const SKIPPED_TABLES = ['whatsapp_mensajes', 'whatsapp_sesiones', 'bebidas_operaciones', 'avisos_dispositivos', 'avisos_claves'];

export const keyOf = (table) => (table === 'bebidas_costes' ? 'producto_id' : 'id');
