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

Regla de cuadrante (el backend la recalcula siempre, el frontend nunca la envía directo):

- urgente=TRUE, importante=TRUE   → `hacer`       (Q1: hacer ahora)
- urgente=FALSE, importante=TRUE  → `planificar`  (Q2: planificar)
- urgente=TRUE, importante=FALSE  → `delegar`     (Q3: delegar)
- urgente=FALSE, importante=FALSE → `eliminar`    (Q4: eliminar / descartar)

## Script Properties (Apps Script, NO van en la Sheet)

- `PIN_HASH`: SHA-256 del PIN de acceso (se calcula una vez al configurar).
- `EMAIL_NOTIFICACIONES`: correo al que se envían los recordatorios.

## Autenticación (v1, simple)

No hay sesiones de servidor. El cliente pide el PIN una sola vez, lo guarda en
`localStorage`, y lo envía en **cada** request. El backend compara el hash contra
`PIN_HASH`. Es una protección básica contra acceso casual a la URL del Web App,
no seguridad de nivel bancario — suficiente para un uso personal.

## Contrato de la API (Apps Script Web App)

Todo pasa por `doPost` con un body JSON `{ accion, pin, ...datos }`. `doGet` solo
responde un ping de salud para verificar que el deploy está vivo.

| accion | body adicional | respuesta |
|---|---|---|
| `verificar_pin` | `{ pin }` | `{ ok: true/false }` |
| `listar` | `{ pin }` | `{ ok, tareas: [...] }` |
| `crear` | `{ pin, tarea: { titulo, descripcion, urgente, importante, fecha_limite, recurrente, etiqueta } }` | `{ ok, tarea }` |
| `actualizar` | `{ pin, id, cambios: {...} }` | `{ ok, tarea }` |
| `completar` | `{ pin, id }` | `{ ok, tarea, generada }` (genera la siguiente instancia si es recurrente) |
| `eliminar` | `{ pin, id }` | `{ ok }` |

Todas las respuestas de error usan `{ ok: false, error: "mensaje" }`.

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
