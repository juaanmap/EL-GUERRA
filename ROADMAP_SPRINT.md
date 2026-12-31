# Roadmap del sprint · El Guerra (Granada)

Tareas sacadas de la revisión del código. Se hacen en orden, salvo que Dirección indique otra.

- `[ ]` pendiente · `[x]` terminada · **[SQL]** hay que pegar un bloque en Supabase.
- Una tarea está terminada con el build y las pruebas en verde, revisada a 390px y en modo día y noche, y publicada en `main`.
- **SQL al día:** `supabase/PONER_AL_DIA.sql` ejecutado el 28/12/2026 (incluía del 02c al 06; después, el 07 al 13). Las notas de "hay que ejecutar" hasta la tarea 27 ya están cumplidas. Los archivos sueltos `sql/02a` a `sql/14` que se nombran más abajo ya no están: todo queda en `supabase/PONER_AL_DIA.sql` y `supabase/esquema.sql`.

## Bloque A · Blindaje y Quick Wins

- [x] **1. Lotes caducados que no se marcan como caducados.** `calculateDaysLeft()` nunca baja de 0, así que un lote caducado hace un mes figura como "0 días", suma como stock válido y puede salir como "1º salir". Listo cuando sale como CADUCADO, no suma en cámara ni patio y solo admite merma. *(`utils/date.js`, `StockStore.js`, `viewAlmacen.js`)*
- [x] **2. Permisos y esquema de Supabase. [SQL]** Producción ya filtraba por restaurante e impedía cambiarse el rol. Se cierra lo que faltaba: `sala` podía borrar el historial de movimientos y cambiar bebidas o cantidades sin pasar por la app. `supabase/esquema.sql` queda al día. **Para que haga efecto hay que ejecutar `sql/02c_permisos_finos.sql`.**
- [x] **3. Buscadores con debounce y sin tildes.** Reservas, CRM y stock repintan con cada tecla, y el teléfono del formulario consulta la base de datos en cada pulsación desde 9 cifras. Listo con espera de unos 200 ms, "Martin" encontrando "Martín" y sin respuestas antiguas pisando a las nuevas. *(`bookings.js`, `crm.js`, `stock/index.js`)*
- [x] **4. Paginación del CRM.** Se pintan todos los clientes de golpe y se piden sin paginar, así que el límite por consulta de Supabase (1.000 filas por defecto) puede recortar la lista y el CSV. Listo con bloques de 50 y "Cargar más", y con búsqueda y exportación sobre el fichero completo. *(`auth.js`, `crm.js`, `utils/export.js`)*
- [x] **5. Estados vacíos con botón de acción.** Hoy solo hay texto. Listo con "Nueva reserva", "Quitar filtros", "Añadir a espera" o "Meter lote" según el caso. *(`bookings.js`, `crm.js`, `waitlist.js`, `stock/view*.js`)*
- [x] **6. Errores críticos a la caja negra.** Los fallos al guardar solo salen en un toast de 3,5 s y no llegan a `app_logs`; sin red, el registro se descarta. Además, un corte de red en el login sale como "credenciales incorrectas" y gasta un intento. Listo cuando los fallos de guardado quedan registrados (sin datos de clientes) y se envían al volver la red. *(`utils/dom.js`, `utils/logger.js`, `auth.js`)*
- [x] **7. Repaso de `escapeHTML`, modo noche y emojis.** De noche no se leen "Hora punta", Modo Lluvia ni otras etiquetas claras (`bg-amber-100`, `bg-sky-100`...). Quedan emojis en tema, impresión, voz y WhatsApp, y algún dato sin escapar (la fecha del lote caducado). Listo con contraste legible, SVG en vez de emojis y todos los `innerHTML` revisados. *(`main.css`, `dom.js`, `print.js`, `voiceDemo.js`, `wa.js`, `rain.js`)*
- [x] **8. Tarjetas móviles en Superadmin.** Caja negra, usuarios, auditoría y catálogo de precios son tablas con scroll horizontal en el móvil. A 390px, el título de la cabecera desaparece para `superadmin` por exceso de botones. Listo con tarjetas en `< md` y título visible. *(`index.html`, `admin.js`, `viewFinanzas.js`)*
- [x] **9. Datos que se guardan o calculan mal en Proveedores y Precios.** Un IVA del 0 % se guarda como 10 %; una bebida sin proveedor se asigna al primero al guardar; el gasto del mes solo mira los últimos 40 pedidos y cuenta los parciales enteros; el historial muestra la hora en UTC. Listo con los cuatro casos corregidos. *(`viewFinanzas.js`, `stock/index.js`, `stockApi.js`)*

## Bloque B · Modo Cámara / Sin Cobertura


- [x] **10. Apuntar sin cobertura.** Salidas, tirados y pases de Patio a Cámara se guardan en el móvil, sobreviven a cerrar la app y se envían en orden al volver la red, sin duplicarse. Franja con lo pendiente, botón Reintentar y cola por usuario; lo que el servidor rechace queda avisado. *(`stock/offlineQueue.js`, `connection.js`; se usa localStorage, más simple que IndexedDB y suficiente)*
- [x] **11. Conteos y llegadas sin cobertura. [SQL]** Con clave única y la hora real: un conteo que llega tarde respeta lo que otros móviles apuntaron después, y avisa. **Hay que ejecutar `sql/03_apuntar_sin_cobertura.sql`**; hasta entonces conteos y llegadas necesitan red.
- [x] **12. Arrancar con los últimos datos conocidos.** La app abre al momento con el último stock y su hora, y luego se pone al día. Se borra al cerrar sesión. No guarda reservas ni datos de clientes.

## Bloque C · Velocidad en Barra y Sala

- [x] **13. Stock rehecho: Apuntar, Lista semanal y Proveedores.** Un botón −1 por bebida y ficha con lo demás; "Contar todo" con un solo guardado que sobrevive a cerrar la app; lista de lo que hay y lo que hay que pedir según el gasto real de 4 semanas, las reservas y lo que ya está en camino; proveedores con su estado y sus bebidas; sin precios. El asesor propone cambios con su motivo. **Para el asesor nuevo hay que actualizar la función `supabase/functions/stock-advisor`.**
- [x] **14. Atajos de teclado en PC.** N nueva reserva, B buscar, T turno, P imprimir, 1-4 pestañas y `?` ayuda. No saltan al escribir ni con una ventana abierta. *(`shortcuts.js`)*
- [x] **15. Notas para el siguiente turno. [SQL]** Siguen saliendo hasta que alguien pulsa "Visto" (como mucho 7 días), con autor y hora, en directo. **Hay que ejecutar `sql/04_horarios_y_relevo.sql`**; hasta entonces la tarjeta no aparece. *(`relevo.js`)*
- [x] **16. Hueco libre al cancelar.** Aviso fijo con quien cabe de la lista de espera (también si se cancela desde otro móvil o por WhatsApp), con "Llamar" y "Pasar a reservas". *(`gaps.js`)*
- [x] **17. Hoja A4 de bebidas.** "Imprimir lista" saca por proveedor lo que hay en Cámara y Patio, lo que está en camino, lo que hay que pedir y una casilla de recibido, sin precios.
- [x] **18. Fecha, turno y horario correctos. [SQL]** La app pone sola la jornada y el turno, sin tocar una fecha elegida a mano ni interrumpir a quien apunta. Reservas de 13:30 a 16:00 todos los días y de 20:00 a 23:00 viernes y sábado; el SQL 04 lo exige también a WhatsApp y llamadas. *(`utils/schedule.js`, `serviceClock.js`)*

## Bloque D · Inteligencia Operativa

- ~~**19. Importador CSV de ventas de Ágora TPV.**~~ Descartada por el dueño.
- [ ] **20. Consumo teórico frente a stock real.** Aplazada por el dueño. Sin la 19, habría que decidir antes de dónde salen las ventas.
- [x] **21. Vigía nocturno más fiable. [SQL]** Copia todas las tablas sin límite de filas, la vuelve a descargar para comprobarla, nunca pisa una buena y conserva siempre las 7 últimas. Avisa si falla una tabla, si faltan datos de golpe o si hay una tabla nueva sin copiar. Dos intentos por noche. El ratio cuenta solo lo sacado y lo que falta al contar. Para recuperar datos: `scripts/restaurar-copia.mjs` (solo añade lo que falta). **Hay que ejecutar `sql/05_copia_y_salud.sql`.** *(`scripts/nightly-ops.mjs`, `scripts/copia-tablas.mjs`: añadir ahí cada tabla nueva)*
- [x] **22. Panel de Salud con histórico y alarma.** Aviso en portada para Dirección si la copia falla, faltan datos o pasan 36 h sin copia. En Dirección: estado de la copia, descarga, 14 días y fallos repetidos agrupados. *(`health.js`, `admin.js`)*

## Bloque E · Tests y Pulido

- [x] **23. Pruebas automáticas que frenan una versión con fallos.** Cada publicación pasa antes por: cuentas de stock, horarios, cola sin cobertura y copia (`npm test`); horario, permisos, stock y restauración en un Postgres vacío (`npm run test:sql`); y un servicio completo en el navegador, en móvil y PC (`npm run test:app`). El horario de la app y el de la base de datos se comparan solos. Si falla algo o faltan las variables `VITE_*`, sigue en marcha la versión anterior. *(`tests/`, `deploy.yml`)*
- [x] **24. Limpieza de código muerto.** Fuera funciones, métodos, iconos, `logo.svg` y 4 dependencias sin uso. Superadmin y voz siguen en el archivo principal a propósito: cargarlos aparte ahorra poco y daría error a quien tenga la app abierta al publicar.
- [x] **25. La app abre sin cobertura.** `sw.js` guarda los archivos de cada versión publicada y borra los de la anterior; con red siempre se abre la última, y si el servidor tarda más de 3 s, la guardada.

## Bloque F · Fiestas, temporadas y grupos

- [x] **26. Días especiales y temporadas. [SQL]** Dirección abre, cierra o cambia las horas de cualquier día (Nochevieja, Reyes) y de una temporada entera (verano). Manda el día especial, luego la temporada y si no, lo de siempre. Lo cumplen también WhatsApp y llamadas. Antes de guardar avisa de las reservas que se quedan fuera. **Hay que ejecutar `supabase/PONER_AL_DIA.sql`** (incluye el 06). *(`horarios.js`, `utils/schedule.js`)*
- [x] **27. Preparar antes del turno. [SQL]** Cada reserva guarda menú cerrado y cuántos, señal, celebración y alergias. Resumen arriba del servicio, avisos en cada mesa y en la hoja impresa; también saca alergias de las notas y de la ficha del cliente. *(`preparar.js`, `utils/preparation.js`)*
- [x] **28. Ensayo de la copia.** Cada lunes se restaura la última copia real en una base vacía y se compara fila a fila; si no vuelve igual, GitHub avisa por correo. *(`ensayo-copia.yml`, `scripts/ensayar-copia.mjs`)*

## Bloque G · Arranque real

El 28/12/2026 hay 1 cuenta, 20 reservas, 14 clientes y ningún frigo contado: la app está lista, pero el equipo todavía no trabaja con ella. Esto va antes que cualquier otra mejora.

- [x] **29. Dar de alta al equipo desde Dirección. [función]** Alta con clave provisional que se cambia al entrar, clave nueva, cambio de permiso y quitar el acceso. Nadie puede tocar su propia cuenta, así siempre queda alguien de Dirección. **Hay que crear la función `equipo` en Supabase** con `supabase/functions/equipo/index.ts`. *(`equipo.js`)*
- [x] **30. Botón «Algo no va bien», con notificación al móvil. [SQL] [función]** «Avisar» en la barra del móvil y en el lateral del PC. Se escribe una línea y Dirección la ve en Superadmin > Fallos y mejoras con hora, pantalla, aparato, cuenta y los fallos técnicos de esa persona en esos minutos. Sin cobertura se guarda y se manda después. Dirección activa las notificaciones en cada aparato (en iPhone, con la app en la pantalla de inicio); van cifradas y sin teléfonos. **Hay que ejecutar `sql/14_algo_no_va_bien.sql` y crear la función `avisos`.** *(`src/modules/app/problemas.js`, `src/modules/direccion/notificaciones.js`, `supabase/functions/avisos`)*
- [ ] **31. Puesta en marcha (dueño y equipo).** El primer conteo de cámara y frigos se hace a mano, y de ahí sale cómo mejorarlo. Pasar las reservas apuntadas en papel y hacer una semana con papel y app a la vez.

## Bloque H · Reservas más cómodas

- [x] **32. Vista de los próximos días.** 14 días de un vistazo: personas y reservas por turno, grupos por confirmar y qué hay que preparar. Al tocar un día se abre. *(`agenda.js`)*
- [x] **33. Buscar en todas las fechas y mover de día.** Por nombre o teléfono, de hoy en adelante. En Editar se cambia día y turno; respeta horario y salones cerrados, y vuelve a pedir la reconfirmación. *(`agenda.js`, `bookings.js`)*
- ~~**34. Marcar "No ha venido".**~~ Descartada por el dueño.
- [x] **35. Festivos. [SQL]** Solo Nochebuena, Navidad, Nochevieja, Año Nuevo y Reyes cierran a las 8, caigan en el día que caigan. Los demás (Toma, Viernes Santo, Halloween...) dan cenas si caen en viernes o sábado. **Hay que ejecutar `sql/07_festivos.sql`.**

## Bloque I · WhatsApp y llamadas

- [ ] **36. WhatsApp que toma reservas. [SQL] [función]** Conectado al número de pruebas: el 28 de diciembre hizo su primera reserva de verdad. Ahora se afina: si la IA falla prueba otro modelo y, si no, lee con reglas sencillas; y "Simulador WA" habla con el asistente de verdad sin guardar nada. La IA solo entiende el mensaje: horario, sitio libre y reserva los decide la base de datos. Pide confirmar siempre, cancela solo reservas de ese teléfono, y lo que no sabe lo deja en "Notas para el siguiente turno". Tope de mensajes al mes. **`sql/08_asistente_reservas.sql`, función `whatsapp` y después `sql/09_asistente_turnos.sql`.** Al aprobar un grupo en la app, el cliente recibe el aviso si ha escrito en las últimas 24 horas. De momento se sigue con el número de pruebas. Trato de usted; enseña, cambia y cancela las reservas del cliente con confirmación, recuerda la charla y contesta con lo que Dirección escribe en "Lo que sabe el asistente". **`sql/10_asistente_respuestas.sql` y `sql/11_asistente_pendientes.sql`.** Lo que no sabe y los fallos van a Superadmin > WhatsApp > Por mejorar; a las notas del turno solo llega quien pide hablar con alguien. Superadmin queda en cuatro apartados: Restaurante, WhatsApp, Fallos y mejoras, y Ajustes. Antes de pasar al número real: token permanente, y retirar `hyper-action`, la versión anterior. *(`supabase/functions/whatsapp`)*
- [ ] **36b. Teléfono con voz que toma reservas.** Las mismas reglas y la misma función de reservas que WhatsApp. Empezar solo por las llamadas que nadie coge, con un número de pruebas.
- [x] **41. Imprimir y avisar. [SQL]** Tres botones en Servicio: reservas nuevas, canceladas y cambios, y listado del turno. Lo impreso se guarda en la base de datos y lo ven todos los aparatos. Si un cliente cancela o cambia por WhatsApp, suena y el aviso sigue en pantalla hasta pulsar Visto. Las hojas salen sin la dirección de la web. La señal deja de pedirse (lo ya apuntado no se borra). **Hay que ejecutar `sql/12_impresion_y_avisos.sql`**; hasta entonces, lo impreso solo se recuerda en cada aparato. Falta la plantilla del restaurante para el papel de cada reserva.
- [x] **42. Stock con dibujos. [SQL]** Almacén con un dibujo por bebida (sin logos), total y desglose, y botones Todo, Cámara, Patio y Enfermería. Conteo del domingo: se elige sitio y se va bebida por bebida; antes de guardar se repasa lo que cambia y Dirección pasa a la lista de pedido. El alcohol toca cada dos domingos, va por botellas y no caduca. La pantalla de antes sigue a mano hasta que el dueño dé el visto bueno. **Hay que ejecutar `sql/13_enfermeria_y_dibujos.sql`**; hasta entonces no sale Enfermería ni se puede cambiar el dibujo.
- [x] **44. Catálogo de marcas.** «Añadir o quitar bebidas» en Almacén (solo Dirección): marcas habituales con su dibujo y el nombre en la etiqueta, sin logos; un toque añade o quita, y se puede escribir una propia. Quitar no borra nada. Desde la ficha se cambia nombre, proveedor, dibujo y mínimo.
- [x] **45. La carta de verdad en el catálogo.** Cervezas, refrescos, aguas y vinos son los que tiene el bar (lista del dueño); los destilados siguen igual. Botón «Añadir las que faltan» por grupo.
- [x] **46. +1 y −1 por sitio, y grupos que se despliegan.** Cada bebida tiene −1 y +1 en Cámara, Patio o Enfermería. Un −1 con un +1 de la misma bebida a menos de 10 minutos (error corregido o cambio de sitio) no cuenta como gasto. Almacén y catálogo van por grupos y solo hay uno abierto.
- [x] **47. Notas del turno, aparte.** Fuera de la pantalla de Servicio: un botón «Notas del turno» que se pone en rojo con las que hay sin leer (también el número en la pestaña Servicio) y se abren en su ventana, con las ya leídas plegadas.
- [x] **48. Servicio más corto.** Siempre a la vista: día, botón «Nueva reserva», salones de dos en dos y reservas del turno. Plegado con su resumen: preparar (las alergias, en rojo), lista de espera, previsión, imprimir y próximos días. El formulario se cierra solo al guardar.
- [x] **52. El día y el tiempo. [función]** Junto al título en PC ancho y arriba de Servicio en lo demás: fecha, dibujo del cielo, máxima, mínima y lluvia de hoy; al pulsar, 7 días. Datos de AEMET para Huétor Vega (18101) por la función `tiempo`, una consulta por hora. No necesita clave (las de AEMET caducan a los 3 meses); con `AEMET_API_KEY` usa la API y, si falla, el archivo abierto. **Falta crear la función en Supabase.** *(`supabase/functions/tiempo`)*
- [x] **53. Sin teléfonos en papel.** El listado del turno y los papeles de cada reserva salen sin el teléfono del cliente, tampoco si está escrito en las notas. En la app se sigue viendo.
- [x] **55. El tiempo acompaña a la fecha elegida en Servicio.** Más allá de los 7 días de AEMET pone «Previsión no disponible».
- [x] **56. Flechas de día anterior y siguiente en la fecha de servicio.** Pasando deprisa solo se carga el último día, y lo que llega tarde de otra fecha no se pinta.
- [x] **57. El exterior según la lluvia y la temporada.** 50 % o más: se cierra solo y solo Dirección puede abrirlo, confirmando. De 1 a 49 %: pregunta al abrir. 0 %: pregunta al cerrar. Sin previsión: libre. En Dirección > Restaurante se cierra el exterior por fechas (invierno); el asistente de WhatsApp lo respeta porque usa `cierres_zona`. *(`src/modules/servicio/exterior.js`, `src/utils/outdoor.js`)*
- [x] **58. El asistente de WhatsApp gasta menos mensajes. [función]** Pide junto todo lo que falta (hora, personas, nombre y alergias): una reserva pasa de 5-6 respuestas a 3. Si un turno está lleno ofrece el otro. A un «gracias» o «vale» de despedida pone un pulgar arriba, que Meta no cobra. **Hay que volver a pegar la función `whatsapp`.** *(`supabase/functions/whatsapp`)*
- [x] **64. WhatsApp entiende notas de voz. [función]** Gemini las pasa a texto y siguen el mismo camino que un mensaje escrito, con su resumen y su «Confirmar». El audio no se guarda. Tope de 12 por móvil y hora; si es muy larga o no se entiende, la pide por escrito. También lee el texto que acompaña a una foto y enseña «escribiendo…». **Hay que volver a pegar la función `whatsapp`** y probarla con un audio de verdad. *(`supabase/functions/whatsapp`)*
- [ ] **59. GPT-6 Luna a prueba. [función]** «Comparar las IA» en Superadmin > WhatsApp: 60 mensajes inventados, aciertos, tiempo y coste frente a Gemini. En el simulador se elige con cuál hablar. Falta el secreto `OPENAI_API_KEY` y ver el resultado. A los clientes les lee Gemini hasta poner el secreto `WHATSAPP_IA` = `luna`; entonces Gemini queda de recambio. Los datos irían a OpenAI, en Estados Unidos: antes de activarla, revisar el aviso de privacidad. *(`src/modules/direccion/examen.js`, `src/utils/aiExam.js`)*
- [x] **54. Aviso de lluvia con reservas fuera.** En Servicio, hasta 7 días antes: turnos con 50 % o más de lluvia y gente en zonas de exterior, y si caben dentro según el aforo y lo ya reservado. Al abrirlo: lista con Llamar, salón propuesto y pasar una a una o todas (pide confirmar). No escribe al cliente. Modo Lluvia usa la misma ventana y ya no manda a todos al mismo salón sin mirar si caben. *(`src/utils/rainPlan.js`, `src/modules/servicio/rain.js`)*
- [x] **43. Quitar la pantalla de stock de antes.** Queda solo la de los dibujos; los datos no se tocan.
- [x] **49. Resumen del domingo.** Al guardar el conteo, Dirección ve lo que más se gasta, lo que no cuadra y lo que no se mueve, y de ahí pasa al pedido. También se abre desde Lista con «Ver resumen», aunque haya contado otra persona. Sale de `bebidas_operaciones`, sin SQL. El primer conteo es el punto de partida y ya no tapa el gasto de las semanas siguientes.
- [x] **50. Mínimos que se ajustan solos.** En el mismo resumen: media semana de gasto y al menos 1. Se propone con dos semanas contadas y no cambia nada hasta aceptarlo, uno a uno o todos.
- [ ] **37. Recordatorio automático el día antes.** "¿Seguís viniendo?", y la reserva se reconfirma o se cancela sola. Aprobado, en espera del número definitivo. Hace falta también, plantilla aprobada por Meta, forma de pago y token permanente.
- **51. Avisar a la lista de espera por WhatsApp:** descartada por el dueño.
- **Costes (diciembre de 2026, sin IVA, estimados).** Meta cobra desde octubre cada respuesta a partir de la 1.000 del mes y todas las plantillas, unos 0,0166 € cada una en España. IA (Gemini 3.5 Flash-Lite: 0,30 $ y 2,50 $ por millón de tokens): 1-4 € al mes. Mes normal (400 reservas, 150 por WhatsApp): 9-12 €. Mes fuerte (800 y 300): unos 40 €. Supabase Pro, si hiciera falta, 25 $ más. Google exige el plan de pago de la IA si la usan clientes del Espacio Económico Europeo. Voz aparte: 200 llamadas de 2,5 minutos, 45-80 $.

## Repaso antes del arranque (30 de diciembre)

- [x] **60. Velocidad y lectura.** Lighthouse: 99 en móvil y 100 en PC, accesibilidad 100. Letra con contraste suficiente de día y de noche, todos los campos con nombre, foco visible con el teclado, respeto a «reducir movimiento», página 404 y la app fuera de los buscadores (por eso la nota de SEO es baja a propósito). `npm run test:app` revisa contraste y nombres en cada pestaña.
- [ ] **61. Aviso de privacidad para clientes. [función]** Borrador escrito con lo que la app guarda de verdad; falta que el dueño ponga los datos de la empresa y lo revise la gestoría. Después se publica y se pone su dirección en el secreto `AVISO_PRIVACIDAD`: el asistente lo enlaza en el primer mensaje. Según los plazos que decidan, borrar solas las reservas antiguas y las alergias (hoy no se borran nunca).
- [x] **62. Aviso si algo se cae.** Cada media hora se mira la app, la base de datos, la entrada con contraseña y el asistente. Si algo falla tres veces seguidas se abre una incidencia en GitHub, que llega por correo, y se cierra sola al volver. *(`vigia-app.yml`, `scripts/vigia-app.mjs`)*

- [x] **63. Repaso visual.** Misma identidad, un solo juego de tarjetas, etiquetas, pestañas y ventanas (`src/styles/main.css`, en `@layer components`). En el móvil las reservas suben a la primera pantalla y las ventanas salen desde abajo con «Guardar» siempre a la vista. Barras con el mínimo en Stock, aforo por salón y comensales de los próximos 7 días. Avisos de carga con la forma de lo que viene. De paso: la fecha ya no cambia sola con una ventana abierta. *(`src/utils/meter.js`, `src/utils/skeleton.js`)*

## Bloque J · Con un mes de datos reales

- [ ] **38. Resumen del mes.** Personas por día y turno, salones, de dónde vienen las reservas y cuántas fallan.
- [ ] **39. Afinar los pedidos.** Ajustar el consumo por persona con lo gastado de verdad.
- [ ] **40. Preparar el verano (abril).** Crear la temporada en Dirección y añadir el **menú de piscina**.

## Más adelante (sin empezar)

- **Apuntar por voz** y **chuleta de una página** para el equipo: solo si se echan en falta.
- **Ideas propuestas el 29 de diciembre, sin aprobar:** «¿Me cabe este grupo?», bebida para las reservas que vienen, aviso de lluvia con antelación, grupos que repiten cada año y foto del albarán.
