# El Guerra · Gestión Integral & CRM

Aplicación web progresiva (PWA) para la gestión operativa de sala, reservas, CRM de clientes habituales y control de stock de bebidas con alertas de caducidad.

# Funcionalidades principales
- **Acceso seguro y roles:** Autenticación con Supabase Auth, cambio obligatorio de contraseña en el primer acceso y control de permisos por nivel (`Superadmin` y `Sala`).
- **Servicio y Salones:** Gestión diaria por fecha y turno (`Mediodía` / `Noche`), previsión de entradas por franja horaria, lista de espera inteligente y protocolo lluvia por fecha (`cierres_zona`).
- **CRM de clientes:** Reconocimiento automático por teléfono, contador de visitas y notas permanentes separadas de las notas puntuales de la reserva.
- **Control de bebidas:** Registro de lotes por cámara, descuento rápido por caja y alertas visuales de caducidad.
- **Impresión A4 y exportación CSV:** Hoja de montaje de sala lista para imprimir y exportación protegida compatible con Excel en español.
- **Tiempo real y modo noche:** Sincronización instantánea entre dispositivos vía Supabase Realtime, modo oscuro rápido en cabecera y soporte PWA instalable.

## Arquitectura y tecnologías
- **Frontend:** HTML5, Tailwind CSS, JavaScript nativo y PWA (`manifest.json` + Service Worker).
- **Backend:** Supabase (PostgreSQL, Auth, Row Level Security, funciones RPC y Realtime).