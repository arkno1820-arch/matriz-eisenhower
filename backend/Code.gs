/**
 * Backend de la Matriz de Eisenhower.
 * Se pega en el editor de Apps Script de una Google Sheet (Extensiones > Apps Script)
 * y se publica como Web App (ver README.md para los pasos exactos).
 *
 * Antes de usar la app:
 *   1. Ejecuta configurarPin() una vez (edita el PIN adentro primero).
 *   2. (Opcional) Ejecuta configurarCorreoDestino() para elegir a qué correo
 *      llegan los recordatorios. Si no lo haces, se usa tu propio correo.
 *   3. Crea un trigger de tiempo para enviarRecordatorios() (Triggers > Add Trigger,
 *      cada hora por ejemplo) si quieres recordatorios por correo.
 */

const NOMBRE_HOJA = "Tareas";
const ENCABEZADOS = [
  "id", "titulo", "descripcion", "urgente", "importante", "cuadrante",
  "fecha_limite", "estado", "recurrente", "etiqueta", "orden",
  "fecha_creacion", "fecha_completada", "recordatorio_enviado",
];
const COL = {
  id: 1, titulo: 2, descripcion: 3, urgente: 4, importante: 5, cuadrante: 6,
  fecha_limite: 7, estado: 8, recurrente: 9, etiqueta: 10, orden: 11,
  fecha_creacion: 12, fecha_completada: 13, recordatorio_enviado: 14,
};

// ============================================================
// Configuración inicial (ejecutar manualmente desde el editor)
// ============================================================
function configurarPin() {
  const PIN = "CAMBIA_ESTE_PIN"; // <-- edita SOLO este valor y luego ejecuta esta función una vez
  if (!/^[0-9A-Za-z]{4,20}$/.test(PIN)) {
    throw new Error("El PIN debe tener entre 4 y 20 caracteres (letras y/o números).");
  }
  PropertiesService.getScriptProperties().setProperty("PIN_HASH", hashPin(PIN));
  Logger.log("PIN configurado correctamente.");
}

function configurarCorreoDestino() {
  const CORREO = "tu-correo@gmail.com"; // <-- edita esto y luego ejecuta esta función una vez
  PropertiesService.getScriptProperties().setProperty("EMAIL_NOTIFICACIONES", CORREO);
  Logger.log("Correo de notificaciones configurado: " + CORREO);
}

// ============================================================
// Entradas HTTP
// ============================================================
function doGet(e) {
  return responderJson({ ok: true, mensaje: "Eisenhower API viva", hora: nowISO() });
}

function doPost(e) {
  let respuesta;
  try {
    const body = JSON.parse(e.postData.contents);
    const accion = body.accion;
    verificarPin(body.pin);

    switch (accion) {
      case "verificar_pin":
        respuesta = { ok: true };
        break;
      case "listar":
        respuesta = accionListar();
        break;
      case "crear":
        respuesta = accionCrear(body.tarea);
        break;
      case "actualizar":
        respuesta = accionActualizar(body.id, body.cambios);
        break;
      case "completar":
        respuesta = accionCompletar(body.id);
        break;
      case "eliminar":
        respuesta = accionEliminar(body.id);
        break;
      default:
        throw new Error("Acción desconocida: " + accion);
    }
  } catch (err) {
    respuesta = { ok: false, error: err.message };
  }
  return responderJson(respuesta);
}

function responderJson(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// ============================================================
// Autenticación por PIN
// ============================================================
function hashPin(pin) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(pin), Utilities.Charset.UTF_8);
  return bytes.map((b) => ((b < 0 ? b + 256 : b).toString(16).padStart(2, "0"))).join("");
}

function verificarPin(pin) {
  const hashGuardado = PropertiesService.getScriptProperties().getProperty("PIN_HASH");
  if (!hashGuardado) {
    throw new Error("El PIN no está configurado en el servidor. Ejecuta configurarPin() en el editor de Apps Script.");
  }
  if (!pin || hashPin(pin) !== hashGuardado) {
    throw new Error("PIN incorrecto");
  }
  return true;
}

// ============================================================
// Hoja de cálculo
// ============================================================
function obtenerHoja() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let hoja = ss.getSheetByName(NOMBRE_HOJA);
  if (!hoja) {
    hoja = ss.insertSheet(NOMBRE_HOJA);
    hoja.appendRow(ENCABEZADOS);
    hoja.setFrozenRows(1);
    // Evita que Sheets convierta las fechas en formato ISO a números de serie.
    hoja.getRange("G2:G").setNumberFormat("@");
    hoja.getRange("L2:M").setNumberFormat("@");
  }
  return hoja;
}

function comoTexto(valor) {
  if (valor instanceof Date) {
    return Utilities.formatDate(valor, Session.getScriptTimeZone(), "yyyy-MM-dd'T'HH:mm:ss");
  }
  return valor === "" || valor === null || valor === undefined ? "" : String(valor);
}

function filaATarea(fila) {
  return {
    id: fila[COL.id - 1],
    titulo: fila[COL.titulo - 1],
    descripcion: fila[COL.descripcion - 1] || "",
    urgente: !!fila[COL.urgente - 1],
    importante: !!fila[COL.importante - 1],
    cuadrante: fila[COL.cuadrante - 1],
    fecha_limite: comoTexto(fila[COL.fecha_limite - 1]).slice(0, 10),
    estado: fila[COL.estado - 1],
    recurrente: fila[COL.recurrente - 1] || "",
    etiqueta: fila[COL.etiqueta - 1] || "",
    orden: fila[COL.orden - 1] || 0,
    fecha_creacion: comoTexto(fila[COL.fecha_creacion - 1]),
    fecha_completada: comoTexto(fila[COL.fecha_completada - 1]),
    recordatorio_enviado: !!fila[COL.recordatorio_enviado - 1],
  };
}

function tareaAFila(t) {
  return [
    t.id,
    t.titulo,
    t.descripcion || "",
    !!t.urgente,
    !!t.importante,
    t.cuadrante,
    t.fecha_limite || "",
    t.estado,
    t.recurrente || "",
    t.etiqueta || "",
    t.orden || 0,
    t.fecha_creacion,
    t.fecha_completada || "",
    !!t.recordatorio_enviado,
  ];
}

function calcularCuadrante(urgente, importante) {
  if (urgente && importante) return "hacer";
  if (!urgente && importante) return "planificar";
  if (urgente && !importante) return "delegar";
  return "eliminar";
}

function buscarFilaPorId(hoja, id) {
  const datos = hoja.getDataRange().getValues();
  for (let i = 1; i < datos.length; i++) {
    if (String(datos[i][0]) === String(id)) {
      return { numeroFila: i + 1, valores: datos[i] };
    }
  }
  return null;
}

function nowISO() {
  return new Date().toISOString();
}

// ============================================================
// Acciones
// ============================================================
function accionListar() {
  const hoja = obtenerHoja();
  const datos = hoja.getDataRange().getValues();
  const tareas = [];
  for (let i = 1; i < datos.length; i++) {
    if (datos[i][0]) tareas.push(filaATarea(datos[i]));
  }
  return { ok: true, tareas };
}

function accionCrear(tareaEntrada) {
  if (!tareaEntrada || !String(tareaEntrada.titulo || "").trim()) {
    throw new Error("El título es obligatorio");
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const hoja = obtenerHoja();
    const urgente = !!tareaEntrada.urgente;
    const importante = !!tareaEntrada.importante;
    const tarea = {
      id: Utilities.getUuid(),
      titulo: String(tareaEntrada.titulo).slice(0, 200),
      descripcion: tareaEntrada.descripcion || "",
      urgente,
      importante,
      cuadrante: calcularCuadrante(urgente, importante),
      fecha_limite: tareaEntrada.fecha_limite || "",
      estado: "pendiente",
      recurrente: tareaEntrada.recurrente || "",
      etiqueta: tareaEntrada.etiqueta || "",
      orden: Date.now(),
      fecha_creacion: nowISO(),
      fecha_completada: "",
      recordatorio_enviado: false,
    };
    hoja.appendRow(tareaAFila(tarea));
    return { ok: true, tarea };
  } finally {
    lock.releaseLock();
  }
}

function accionActualizar(id, cambios) {
  if (!id) throw new Error("Falta el id");
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const hoja = obtenerHoja();
    const encontrada = buscarFilaPorId(hoja, id);
    if (!encontrada) throw new Error("Tarea no encontrada");
    const tarea = filaATarea(encontrada.valores);
    Object.assign(tarea, cambios || {});
    tarea.cuadrante = calcularCuadrante(!!tarea.urgente, !!tarea.importante);
    hoja.getRange(encontrada.numeroFila, 1, 1, ENCABEZADOS.length).setValues([tareaAFila(tarea)]);
    return { ok: true, tarea };
  } finally {
    lock.releaseLock();
  }
}

function accionCompletar(id) {
  if (!id) throw new Error("Falta el id");
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const hoja = obtenerHoja();
    const encontrada = buscarFilaPorId(hoja, id);
    if (!encontrada) throw new Error("Tarea no encontrada");
    const tarea = filaATarea(encontrada.valores);
    const yaEstabaHecha = tarea.estado === "hecha";
    tarea.estado = yaEstabaHecha ? "pendiente" : "hecha";
    tarea.fecha_completada = tarea.estado === "hecha" ? nowISO() : "";
    hoja.getRange(encontrada.numeroFila, 1, 1, ENCABEZADOS.length).setValues([tareaAFila(tarea)]);

    let generada = null;
    if (tarea.estado === "hecha" && tarea.recurrente) {
      generada = crearSiguienteRecurrencia(hoja, tarea);
    }
    return { ok: true, tarea, generada };
  } finally {
    lock.releaseLock();
  }
}

function accionEliminar(id) {
  if (!id) throw new Error("Falta el id");
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const hoja = obtenerHoja();
    const encontrada = buscarFilaPorId(hoja, id);
    if (!encontrada) throw new Error("Tarea no encontrada");
    hoja.deleteRow(encontrada.numeroFila);
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

// ============================================================
// Tareas recurrentes
// ============================================================
function calcularSiguienteFecha(fechaBase, recurrente) {
  const base = fechaBase ? new Date(fechaBase + "T00:00:00") : new Date();
  if (recurrente === "diario") base.setDate(base.getDate() + 1);
  else if (recurrente === "semanal") base.setDate(base.getDate() + 7);
  else if (recurrente === "mensual") base.setMonth(base.getMonth() + 1);
  return Utilities.formatDate(base, Session.getScriptTimeZone(), "yyyy-MM-dd");
}

function crearSiguienteRecurrencia(hoja, original) {
  const nueva = {
    id: Utilities.getUuid(),
    titulo: original.titulo,
    descripcion: original.descripcion,
    urgente: original.urgente,
    importante: original.importante,
    cuadrante: original.cuadrante,
    fecha_limite: calcularSiguienteFecha(original.fecha_limite, original.recurrente),
    estado: "pendiente",
    recurrente: original.recurrente,
    etiqueta: original.etiqueta,
    orden: Date.now(),
    fecha_creacion: nowISO(),
    fecha_completada: "",
    recordatorio_enviado: false,
  };
  hoja.appendRow(tareaAFila(nueva));
  return nueva;
}

// ============================================================
// Recordatorios por correo (llamar desde un trigger de tiempo)
// ============================================================
function enviarRecordatorios() {
  const hoja = obtenerHoja();
  const datos = hoja.getDataRange().getValues();
  const hoy = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyy-MM-dd");
  const pendientesUrgentes = [];
  const filasAMarcar = [];

  for (let i = 1; i < datos.length; i++) {
    const tarea = filaATarea(datos[i]);
    if (tarea.cuadrante !== "hacer") continue;
    if (tarea.estado !== "pendiente") continue;
    if (!tarea.fecha_limite || tarea.fecha_limite > hoy) continue;
    if (tarea.recordatorio_enviado) continue;
    pendientesUrgentes.push(tarea);
    filasAMarcar.push(i + 1);
  }

  if (pendientesUrgentes.length === 0) return;

  const destino = PropertiesService.getScriptProperties().getProperty("EMAIL_NOTIFICACIONES")
    || Session.getEffectiveUser().getEmail();
  const cuerpo = pendientesUrgentes
    .map((t) => "• " + t.titulo + (t.fecha_limite ? " (vence " + t.fecha_limite + ")" : " (sin fecha)"))
    .join("\n");

  MailApp.sendEmail({
    to: destino,
    subject: "⚠️ Tienes " + pendientesUrgentes.length + " tarea(s) urgentes en tu matriz de Eisenhower",
    body: "Estas tareas son urgentes e importantes, y están vencidas o vencen hoy:\n\n" + cuerpo,
  });

  filasAMarcar.forEach((numeroFila) => {
    hoja.getRange(numeroFila, COL.recordatorio_enviado).setValue(true);
  });
}
