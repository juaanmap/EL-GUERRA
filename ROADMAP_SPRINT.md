# Roadmap del sprint · El Guerra (Granada)

Tareas sacadas de la revisión del código. Se hacen en orden, salvo que Dirección indique otra.

- `[ ]` pendiente · `[x]` terminada · **[SQL]** hay que pegar un bloque en Supabase.
- Una tarea está terminada con el build en verde, revisada a 390px y en modo día y noche, y subida a `claude/brave-allen-a33k0w` (nunca a `main`).
- **Ojo con el build:** sin `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY`, `npm run build` sale en verde pero descarta la app (JS de 0,75 kB en vez de unos 396 kB). Para validar de verdad, pasar valores de prueba.

## Bloque A · Blindaje y Quick Wins

- [x] **1. Lotes caducados que no se marcan como caducados.** `calculateDaysLeft()` nunca baja de 0, así que un lote caducado hace un mes figura como "0 días", suma como stock válido y puede salir como "1º salir". Listo cuando sale como CADUCADO, no suma en cámara ni patio y solo admite merma. *(`utils/date.js`, `StockStore.js`, `viewAlmacen.js`)*
- [ ] **2. Permisos y esquema de Supabase. [SQL]** En `supabase_schema.sql`, cada usuario puede editar su propio perfil, rol incluido (`sala` podría hacerse `superadmin`), las políticas no filtran por `tenant_id` y `crear_reserva_con_cliente` no comprueba quién llama. Además, el archivo está desfasado: faltan las tablas de stock, `app_logs` y `daily_reports`. Listo cuando se comprueba qué hay en producción, se corrige y el esquema queda al día. *(`supabase_schema.sql`)*
- [x] **3. Buscadores con debounce y sin tildes.** Reservas, CRM y stock repintan con cada tecla, y el teléfono del formulario consulta la base de datos en cada pulsación desde 9 cifras. Listo con espera de unos 200 ms, "Martin" encontrando "Martín" y sin respuestas antiguas pisando a las nuevas. *(`bookings.js`, `crm.js`, `stock/index.js`)*
- [x] **4. Paginación del CRM.** Se pintan todos los clientes de golpe y se piden sin paginar, así que el límite por consulta de Supabase (1.000 filas por defecto) puede recortar la lista y el CSV. Listo con bloques de 50 y "Cargar más", y con búsqueda y exportación sobre el fichero completo. *(`auth.js`, `crm.js`, `utils/export.js`)*
- [ ] **5. Estados vacíos con botón de acción.** Hoy solo hay texto. Listo con "Nueva reserva", "Quitar filtros", "Añadir a espera" o "Meter lote" según el caso. *(`bookings.js`, `crm.js`, `waitlist.js`, `stock/view*.js`)*
- [ ] **6. Errores críticos a la caja negra.** Los fallos al guardar solo salen en un toast de 3,5 s y no llegan a `app_logs`; sin red, el registro se descarta. Además, un corte de red en el login sale como "credenciales incorrectas" y gasta un intento. Listo cuando los fallos de guardado quedan registrados (sin datos de clientes) y se envían al volver la red. *(`utils/dom.js`, `utils/logger.js`, `auth.js`)*
- [ ] **7. Repaso de `escapeHTML`, modo noche y emojis.** De noche no se leen "Hora punta", Modo Lluvia ni otras etiquetas claras (`bg-amber-100`, `bg-sky-100`...). Quedan emojis en tema, impresión, voz y WhatsApp, y algún dato sin escapar (la fecha del lote caducado). Listo con contraste legible, SVG en vez de emojis y todos los `innerHTML` revisados. *(`main.css`, `dom.js`, `print.js`, `voiceDemo.js`, `wa.js`, `rain.js`)*
- [ ] **8. Tarjetas móviles en Superadmin.** Caja negra, usuarios, auditoría y catálogo de precios son tablas con scroll horizontal en el móvil. A 390px, el título de la cabecera desaparece para `superadmin` por exceso de botones. Listo con tarjetas en `< md` y título visible. *(`index.html`, `admin.js`, `viewFinanzas.js`)*
- [ ] **9. Datos que se guardan o calculan mal en Proveedores y Precios.** Un IVA del 0 % se guarda como 10 %; una bebida sin proveedor se asigna al primero al guardar; el gasto del mes solo mira los últimos 40 pedidos y cuenta los parciales enteros; el historial muestra la hora en UTC. Listo con los cuatro casos corregidos. *(`viewFinanzas.js`, `stock/index.js`, `stockApi.js`)*

## Bloque B · Modo Cámara / Sin Cobertura

> Para abrir la app desde cero sin cobertura hace falta también la **25** (caché de `sw.js`). Conviene hacerla antes de la 12.

- [ ] **10. Cola offline de movimientos.** Hoy, sin red, un "−1" se deshace y se pierde. Listo cuando salidas, mermas y pases de Patio a Cámara se guardan en el móvil (IndexedDB), sobreviven a cerrar la app y se envían en orden al volver la red, sin duplicarse. Incluye aviso de "X pendientes", reintento y cola separada por usuario. *(nuevo `stock/offlineQueue.js`, `stockApi.js`, `stock/index.js`)*
- [ ] **11. Conteos y entradas de lote sin cobertura. [SQL]** `stock_fijar_conteo` y `stock_entrada_lote` se llaman sin clave antiduplicados, y un conteo que llega tarde puede pisar movimientos posteriores. Listo con clave única, hora real del conteo y aviso si el stock cambió entretanto. *(`stockApi.js`, `offlineQueue.js`, RPC de Supabase)*
- [ ] **12. Arrancar con los últimos datos conocidos.** Al abrir sin red no se cargan ni la sesión ni el stock. Listo cuando se ve el último stock con "Datos de las HH:MM", y se borra al cerrar sesión. *(`auth.js`, `stockApi.js`, `StockStore.js`)*

## Bloque C · Velocidad en Barra y Sala

- [ ] **13. Conteo rápido con una mano.** Hoy se guarda bebida a bebida, un segundo "OK" se ignora sin avisar si el primero no ha acabado, y al refrescar se puede perder lo escrito. Listo con una bebida por pantalla, botones grandes −/+ abajo, "Siguiente", progreso y resumen de diferencias antes de guardar. *(nuevo `stock/viewConteo.js`, `stock/index.js`)*
- [ ] **14. Atajos de teclado en PC.** Nueva reserva, buscar, cambiar de turno y de pestaña, imprimir y ayuda con `?`. Listo si no saltan al escribir en un campo ni con una ventana abierta. *(`ui.js`, `bookings.js`)*
- [ ] **15. Notas de relevo Mediodía → Noche. [SQL]** Listo con notas por fecha y turno, autor y hora, visibles al entrar en Noche, marcables como "Visto" y en directo en todos los dispositivos. *(nuevo `modules/relevo.js`, `index.html`, `auth.js`)*
- [ ] **16. Aviso de lista de espera al cancelar.** Hoy sale el primero del mismo salón, aunque no quepa, en un toast que desaparece. Listo con un aviso fijo de los candidatos que encajan por turno, pax y salón, con "Llamar" y "Pasar a reservas". *(`bookings.js`, `waitlist.js`)*
- [ ] **17. Hojas A4 de conteo y de pedido.** Solo se puede imprimir el servicio de sala. Listo con hoja de conteo por familia (casillas Cámara y Patio) y pedido por proveedor sin precios, legibles en blanco y negro. *(`print.js`, `index.html`, `main.css`)*
- [ ] **18. Fecha y turno correctos al abrir.** Siempre arranca en Mediodía, y si la app se queda abierta sigue en la fecha de ayer. Al volver del bolsillo tampoco refresca espera ni salones. Listo con turno según la hora, cambio de jornada tras el cierre y sin tocar una fecha elegida a mano. *(`ZoneStore.js`, `auth.js`, `utils/date.js`)*

## Bloque D · Inteligencia Operativa

- [ ] **19. Importador CSV de ventas de Ágora TPV. [SQL]** Listo con carga del archivo, vista previa, equivalencia entre artículo y bebida (unidades por caja) que se recuerda, y sin duplicar si se sube dos veces. **Hace falta un CSV real de Ágora, sin datos de clientes.** *(nuevo `modules/agora.js`, solo Superadmin)*
- [ ] **20. Consumo teórico frente a stock real.** Depende de la 19. Listo con la diferencia por bebida y periodo en cajas y euros, separando merma declarada y descuadre, y ordenada por mayor desvío. *(nuevo `stock/viewDescuadres.js`, `StockStore.js`)*
- [ ] **21. Vigía nocturno más fiable.** La copia no incluye `perfiles`, `bebidas_ubicaciones`, `bebidas_proveedores` ni `bebidas_costes`, corta en 10.000 filas sin avisar y dice "completado" aunque falle una tabla. El ratio cuenta como consumo la merma y cualquier movimiento negativo (también ajustes o traslados). Listo con copia completa, avisos en el parte, consumo real separado y prueba de restauración. *(`scripts/nightly-ops.mjs`)*
- [ ] **22. Panel de Salud con histórico y alarma.** Solo se ve el último parte, y si el vigía deja de funcionar no hay aviso. Listo con alerta si el parte tiene más de 36 h, tendencia de 14 días y errores repetidos agrupados. *(`admin.js`, `index.html`)*

## Bloque E · Tests y Pulido

- [ ] **23. Tests con Vitest y control del build.** Listo con `npm test` cubriendo caducidades, orden de salida de lotes, cajas recomendadas, pedidos con IVA, validaciones y CSV, y con GitHub Actions frenando el despliegue si fallan los tests o faltan las variables `VITE_*`. *(`package.json`, `tests/`, `deploy.yml`)*
- [ ] **24. Limpieza de código muerto.** Funciones sin uso (`isValidEmail`, `formatTimeForDisplay`, `closeWaSimulator`, varios métodos de stores), `logo.svg` y dependencias que el código no importa (`@supabase/server`, `@vitejs/devtools*`). Superadmin y voz se pueden cargar solo al usarse. *(`src/`, `package.json`, `public/`)*
- [ ] **25. Caché de `sw.js`.** Hoy el service worker no guarda nada y sin red la app no abre. Listo cuando abre sin cobertura, avisa de "Nueva versión disponible" y nunca guarda respuestas de Supabase. *(`public/sw.js`, `main.js`, `vite.config.js`)*
