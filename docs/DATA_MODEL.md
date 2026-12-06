# Modelo de datos y contrato de API

## Google Sheet: "Tareas"

Una fila por tarea, con estas columnas (fila 1 = encabezados, en este orden exacto):

| Columna | Campo              | Tipo                                   | Notas |
|---|---|---|---|
| A | `id`                | texto (UUID)                           | generado por el backend |
| B | `titulo`            | texto                                  | obligatorio |
| C | `descripcion`       | texto                                  | opcional |
| D | `urgente`           | booleano (TRUE/FALSE)                  | |
| E | `importante`        | booleano (TRUE/FALSE)                  | |
| F | `cuadrante`         | texto: `hacer` \| `planificar` \| `delegar` \| `eliminar` | calculado desde D y E |
| G | `fecha_limite`      | fecha (ISO `yyyy-MM-dd`) o vacío       | |
| H | `estado`            | texto: `pendiente` \| `hecha`          | |
| I | `recurrente`        | texto: `` \| `diario` \| `semanal` \| `mensual` | |
| J | `etiqueta`          | texto                                  | opcional, libre |
| K | `orden`             | número                                 | para ordenar dentro del cuadrante |
| L | `fecha_creacion`    | fecha-hora ISO                         | |
| M | `fecha_completada`  | fecha-hora ISO o vacío                 | |
| N | `recordatorio_enviado` | booleano (TRUE/FALSE)               | evita reenviar el mismo correo |
| O | `asignado_a`        | texto (nombre del ayudante) o vacío    | quién la está trabajando; debe coincidir con la columna `nombre` de la hoja "Ayudantes" |
| P | `resultado_delegacion` | texto: `` \| `completada` \| `no_completada` | lo llena el ayudante al cerrar el ticket |
| Q | `motivo_no_completada` | texto                                | obligatorio si `resultado_delegacion = no_completada` |
| R | `fecha_cierre`      | fecha-hora ISO o vacío                 | cuándo el ayudante cerró el ticket |

`estado` sigue siendo solo `pendiente` / `hecha` — una tarea delegada pasa a
`hecha` cuando el ayudante la cierra, sea cual sea el resultado. El detalle de
si se logró o no vive en `resultado_delegacion` y `motivo_no_completada`, para
no romper el filtro pendiente/hecha que ya usa tu propia vista.

Regla de cuadrante (el backend la recalcula siempre, el frontend nunca la envía directo):

- urgente=TRUE, importante=TRUE   → `hacer`       (Q1: hacer ahora)
- urgente=FALSE, importante=TRUE  → `planificar`  (Q2: planificar)
- urgente=TRUE, importante=FALSE  → `delegar`     (Q3: delegar)
- urgente=FALSE, importante=FALSE → `eliminar`    (Q4: eliminar / descartar)

## Google Sheet: "Ayudantes"

Una fila por persona a la que le puedes delegar tareas. Tú la editas
directamente en la Sheet — agregar, cambiar el PIN o desactivar a alguien es
solo editar una fila, sin tocar código. La hoja se crea sola (con sus
encabezados) la primera vez que el backend la necesita.

| Columna | Campo | Tipo | Notas |
|---|---|---|---|
| A | `nombre` | texto | como quieres que aparezca (ej. "Juan Pérez"); es la clave que se usa para asignar tareas — debe escribirse igual en `asignado_a` |
| B | `pin` | texto | el PIN que le das a esa persona para entrar |
| C | `activo` | booleano (TRUE/FALSE) | en `FALSE` no puede entrar más, pero se conserva su historial |
| D | `fecha_creacion` | fecha-hora ISO | opcional, solo referencia tuya |

El nombre (no un id generado) es la clave de cada ayudante: así puedes
agregar, editar o desactivar personas escribiendo directamente en la Sheet,
sin depender de ningún código. Al comparar nombres, el backend ignora
mayúsculas/minúsculas y espacios extra, pero usa siempre el mismo nombre
para una persona (si lo cambias en "Ayudantes", también actualiza las
tareas que ya tenía asignadas en `asignado_a` si quieres conservar el
historial correctamente enlazado).

Los PIN de ayudantes se guardan **en texto plano** en esta hoja (a diferencia
del PIN tuyo, que va hasheado en Script Properties) — es la única forma
práctica de que tú puedas asignarlos y leerlos directamente para 16+
personas. La protección real acá es que la Sheet es privada y solo tú tienes
acceso de edición; no compartas esta hoja con nadie más.

## Google Sheet: "Comentarios"

Hilo de comentarios por tarea — lo usan tanto tú como los ayudantes.

| Columna | Campo | Tipo | Notas |
|---|---|---|---|
| A | `id` | texto (UUID) | |
| B | `tarea_id` | texto | a qué tarea pertenece |
| C | `autor` | texto | "Tú" si lo escribiste tú, o el nombre del ayudante |
| D | `texto` | texto | |
| E | `fecha_creacion` | fecha-hora ISO | |

## Script Properties (Apps Script, NO van en la Sheet)

- `PIN_HASH`: SHA-256 de tu PIN de dueño (se calcula una vez al configurar).
- `EMAIL_NOTIFICACIONES`: correo al que se envían los recordatorios y los
  avisos de tickets cerrados por ayudantes.

## Autenticación y roles

No hay sesiones de servidor. El cliente pide el PIN una sola vez, lo guarda
en `localStorage`, y lo envía en **cada** request. El backend, al recibir un
PIN, revisa en este orden:

1. ¿Coincide con tu `PIN_HASH`? → rol `dueño`, ve la matriz completa.
2. ¿Coincide con el PIN de algún ayudante `activo=TRUE` en la hoja
   "Ayudantes"? → rol `ayudante`, identificado por su `nombre`, ve solo sus
   tareas asignadas (aquellas cuyo `asignado_a` coincide con ese nombre).
3. Si no coincide con ninguno → `PIN incorrecto`.

Límite de intentos: tras 10 PIN equivocados, durante 15 minutos se rechaza todo
PIN que no sea el del dueño (contador global en `CacheService`).

El rol y el nombre se devuelven en la respuesta de `verificar_pin` y el
frontend decide qué pantalla mostrar (matriz completa vs. lista de tickets).
Es protección básica contra acceso casual a la URL del Web App, no
seguridad de nivel bancario — suficiente para uso personal y de un grupo
de confianza.

## Contrato de la API (Apps Script Web App)

Todo pasa por `doPost` con un body JSON `{ accion, pin, ...datos }`. `doGet` solo
responde un ping de salud para verificar que el deploy está vivo. Las acciones
que devuelven tareas siempre las filtran server-side según el rol del PIN — el
frontend nunca decide qué le corresponde ver a cada quien.

| accion | rol | body adicional | respuesta |
|---|---|---|---|
| `verificar_pin` | ambos | `{ pin }` | `{ ok, rol: "dueño"\|"ayudante", nombre? }` |
| `listar` | dueño | `{ pin }` | `{ ok, tareas: [...] }` (incluye `comentarios` embebidos por tarea) |
| `crear` | dueño | `{ pin, tarea: { titulo, descripcion, urgente, importante, fecha_limite, recurrente, etiqueta, asignado_a } }` | `{ ok, tarea }` |
| `actualizar` | dueño | `{ pin, id, cambios: {...} }` | `{ ok, tarea }` |
| `completar` | dueño | `{ pin, id }` | `{ ok, tarea, generada }` (genera la siguiente instancia si es recurrente) |
| `eliminar` | dueño | `{ pin, id }` | `{ ok }` |
| `listar_ayudantes` | dueño | `{ pin }` | `{ ok, ayudantes: [{nombre}] }` (solo los `activo=TRUE`, para el selector "Asignar a") |
| `listar_ayudantes_admin` | dueño | `{ pin }` | `{ ok, ayudantes: [{nombre, pin, activo, fecha_creacion}] }` (todos, activos e inactivos, para el panel "Gestionar ayudantes") |
| `crear_ayudante` | dueño | `{ pin, ayudante: { nombre, pin, activo? } }` | `{ ok, ayudante }` (nombre y PIN únicos; error si el nombre ya existe o el PIN choca con otro ayudante o con el dueño) |
| `actualizar_ayudante` | dueño | `{ pin, nombre, cambios: { nombre?, pin?, activo? } }` | `{ ok, ayudante }` (`nombre` identifica al ayudante a editar; si `cambios.nombre` cambia, se actualizan también las tareas que tenía asignadas) |
| `listar_asignadas` | ayudante | `{ pin }` | `{ ok, tareas: [...] }` (solo las suyas, con `comentarios` embebidos) |
| `cerrar_ticket` | ayudante | `{ pin, id, resultado: "completada"\|"no_completada", motivo? }` | `{ ok, tarea }` (`motivo` obligatorio si `no_completada`; dispara el correo al dueño) |
| `agregar_comentario` | ambos | `{ pin, tarea_id, texto }` | `{ ok, comentario }` |

Todas las respuestas de error usan `{ ok: false, error: "mensaje" }`.

## Notificación por correo al cerrar un ticket

Cuando un ayudante ejecuta `cerrar_ticket`, además de guardar el resultado en
la Sheet, el backend envía de inmediato un correo a `EMAIL_NOTIFICACIONES`
(o a tu propio correo si no la configuraste) con el título de la tarea, quién
la cerró, el resultado y el motivo si no se completó. Así te enteras al
momento, sin depender de revisar la app.

## Recordatorios por correo

Función `enviarRecordatorios()` en `Code.gs`, pensada para correr con un
**trigger de tiempo** (cada hora, por ejemplo) que el usuario configura una vez
en el editor de Apps Script (Triggers → Add Trigger). Envía un correo con las
tareas `hacer` (urgente+importante) que vencen hoy o están vencidas y no
tienen `recordatorio_enviado = TRUE`, y marca la columna para no repetir el
aviso.

## Tareas recurrentes

Al marcar una tarea con `recurrente != ""` como `hecha`, el backend crea
automáticamente una nueva fila con la misma info y la próxima `fecha_limite`
(sumando 1 día / 7 días / 1 mes según corresponda), dejando la original
archivada como `hecha`.
