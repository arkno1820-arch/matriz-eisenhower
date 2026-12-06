/**
 * Backend de la Matriz de Eisenhower + tickets para ayudantes.
 * Se pega en el editor de Apps Script de una Google Sheet (Extensiones > Apps Script)
 * y se publica como Web App (ver README.md para los pasos exactos).
 *
 * Antes de usar la app:
 *   1. Define TU PIN (el de dueño): en Configuración del proyecto > Propiedades
 *      de la secuencia de comandos agrega PIN_NUEVO y luego ejecuta
 *      configurarPin(). El PIN nunca se escribe en el código.
 *   2. (Opcional) Ejecuta configurarCorreoDestino() para elegir a qué correo
 *      llegan los recordatorios y los avisos de tickets cerrados.
 *   3. Crea un trigger de tiempo para enviarRecordatorios() (Triggers > Add Trigger,
 *      cada hora por ejemplo) si quieres recordatorios por correo.
 *   4. Para agregar ayudantes: abre la hoja "Ayudantes" (se crea sola la primera
 *      vez que uses la app) y agrega una fila por persona: nombre, PIN, activo=TRUE.
 */

// Límite de intentos fallidos. Apps Script no entrega la IP del visitante, así
// que el contador es uno solo para todos.
const MAX_FALLOS = 10;
const BLOQUEO_SEGUNDOS = 15 * 60;
const CLAVE_FALLOS = "fallos_pin";
const MENSAJE_BLOQUEO = "Demasiados intentos fallidos. Espera 15 minutos y vuelve a intentarlo.";

const NOMBRE_HOJA = "Tareas";
const ENCABEZADOS = [
  "id", "titulo", "descripcion", "urgente", "importante", "cuadrante",
  "fecha_limite", "estado", "recurrente", "etiqueta", "orden",
  "fecha_creacion", "fecha_completada", "recordatorio_enviado",
  "asignado_a", "resultado_delegacion", "motivo_no_completada", "fecha_cierre",
];
const COL = {
  id: 1, titulo: 2, descripcion: 3, urgente: 4, importante: 5, cuadrante: 6,
  fecha_limite: 7, estado: 8, recurrente: 9, etiqueta: 10, orden: 11,
  fecha_creacion: 12, fecha_completada: 13, recordatorio_enviado: 14,
  asignado_a: 15, resultado_delegacion: 16, motivo_no_completada: 17, fecha_cierre: 18,
};

const NOMBRE_HOJA_AYUDANTES = "Ayudantes";
const ENCABEZADOS_AYUDANTES = ["nombre", "pin", "activo", "fecha_creacion"];
const COL_AYUDANTES = { nombre: 1, pin: 2, activo: 3, fecha_creacion: 4 };

const NOMBRE_HOJA_COMENTARIOS = "Comentarios";
const ENCABEZADOS_COMENTARIOS = ["id", "tarea_id", "autor", "texto", "fecha_creacion"];
const COL_COMENTARIOS = { id: 1, tarea_id: 2, autor: 3, texto: 4, fecha_creacion: 5 };

// ============================================================
// Configuración inicial (ejecutar manualmente desde el editor)
// ============================================================
// Antes de ejecutar: Configuración del proyecto (⚙) > Propiedades de la
// secuencia de comandos > agrega PIN_NUEVO con tu PIN y guarda. Esta función
// guarda solo el hash y borra PIN_NUEVO.
function configurarPin() {
  const props = PropertiesService.getScriptProperties();
  const pin = String(props.getProperty("PIN_NUEVO") || "").trim();
  if (!pin) {
    throw new Error("Falta la propiedad PIN_NUEVO (Configuración del proyecto > Propiedades de la secuencia de comandos).");
  }
  if (!/^(?=.*[A-Za-z])(?=.*[0-9])[0-9A-Za-z]{8,20}$/.test(pin)) {
    throw new Error("El PIN de dueño debe tener de 8 a 20 caracteres, con letras y números (sin espacios ni símbolos).");
  }
  if (pinAyudanteEnUso(obtenerHojaAyudantes(), pin, null)) {
    throw new Error("Un ayudante ya usa ese PIN. Elige otro.");
  }
  props.setProperty("PIN_HASH", hashPin(pin));
  props.deleteProperty("PIN_NUEVO");
  desbloquearAcceso();
  Logger.log("PIN configurado correctamente.");
}

// Si los intentos fallidos dejaron bloqueados a los ayudantes, ejecuta esto.
function desbloquearAcceso() {
  CacheService.getScriptCache().remove(CLAVE_FALLOS);
}

function configurarCorreoDestino() {
  const CORREO = "arkno1820@gmail.com"; // <-- edita esto y luego ejecuta esta función una vez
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
    const usuario = identificarUsuario(body.pin);

    switch (accion) {
      case "verificar_pin":
        respuesta = { ok: true, rol: usuario.rol, nombre: usuario.nombre || null };
        break;
      case "listar":
        requiereDueno(usuario);
        respuesta = accionListar();
        break;
      case "crear":
        requiereDueno(usuario);
        respuesta = accionCrear(body.tarea);
        break;
      case "actualizar":
        requiereDueno(usuario);
        respuesta = accionActualizar(body.id, body.cambios);
        break;
      case "completar":
        requiereDueno(usuario);
        respuesta = accionCompletar(body.id);
        break;
      case "eliminar":
        requiereDueno(usuario);
        respuesta = accionEliminar(body.id);
        break;
      case "listar_ayudantes":
        requiereDueno(usuario);
        respuesta = accionListarAyudantes();
        break;
      case "listar_ayudantes_admin":
        requiereDueno(usuario);
        respuesta = accionListarAyudantesAdmin();
        break;
      case "crear_ayudante":
        requiereDueno(usuario);
        respuesta = accionCrearAyudante(body.ayudante);
        break;
      case "actualizar_ayudante":
        requiereDueno(usuario);
        respuesta = accionActualizarAyudante(body.nombre, body.cambios);
        break;
      case "listar_asignadas":
        requiereAyudante(usuario);
        respuesta = accionListarAsignadas(usuario.nombre);
        break;
      case "cerrar_ticket":
        requiereAyudante(usuario);
        respuesta = accionCerrarTicket(usuario, body.id, body.resultado, body.motivo);
        break;
      case "agregar_comentario":
        respuesta = accionAgregarComentario(usuario, body.tarea_id, body.texto);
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
// Autenticación por PIN y roles
// ============================================================
function hashPin(pin) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(pin), Utilities.Charset.UTF_8);
  return bytes.map((b) => ((b < 0 ? b + 256 : b).toString(16).padStart(2, "0"))).join("");
}

// Devuelve { rol: "dueño" } o { rol: "ayudante", nombre } según el PIN recibido.
// Lanza error "PIN incorrecto" si no coincide con nada.
function identificarUsuario(pin) {
  if (!pin) throw new Error("PIN incorrecto");

  const hashGuardado = PropertiesService.getScriptProperties().getProperty("PIN_HASH");
  if (!hashGuardado) {
    throw new Error("El PIN no está configurado en el servidor. Ejecuta configurarPin() en el editor de Apps Script.");
  }
  // Tu PIN se revisa antes del bloqueo: así nadie puede dejarte fuera de tu
  // propia app a punta de intentos fallidos. Lo protege su largo (8 o más).
  if (hashPin(pin) === hashGuardado) {
    return { rol: "dueño" };
  }

  if (accesoBloqueado()) throw new Error(MENSAJE_BLOQUEO);

  const ayudante = buscarAyudantePorPin(pin);
  if (ayudante) {
    return { rol: "ayudante", nombre: ayudante.nombre };
  }

  registrarIntentoFallido();
  throw new Error("PIN incorrecto");
}

function accesoBloqueado() {
  return Number(CacheService.getScriptCache().get(CLAVE_FALLOS) || 0) >= MAX_FALLOS;
}

function registrarIntentoFallido() {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const cache = CacheService.getScriptCache();
    const fallos = Number(cache.get(CLAVE_FALLOS) || 0) + 1;
    cache.put(CLAVE_FALLOS, String(fallos), BLOQUEO_SEGUNDOS);
  } finally {
    lock.releaseLock();
  }
}

function requiereDueno(usuario) {
  if (usuario.rol !== "dueño") throw new Error("No autorizado");
}

function requiereAyudante(usuario) {
  if (usuario.rol !== "ayudante") throw new Error("No autorizado");
}

function normalizarNombre(s) {
  return String(s || "").trim().toLowerCase();
}

// ============================================================
// Hoja "Tareas"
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
    hoja.getRange("R2:R").setNumberFormat("@");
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
    asignado_a: fila[COL.asignado_a - 1] || "",
    resultado_delegacion: fila[COL.resultado_delegacion - 1] || "",
    motivo_no_completada: fila[COL.motivo_no_completada - 1] || "",
    fecha_cierre: comoTexto(fila[COL.fecha_cierre - 1]),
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
    t.asignado_a || "",
    t.resultado_delegacion || "",
    t.motivo_no_completada || "",
    t.fecha_cierre || "",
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
// Hoja "Ayudantes"
// ============================================================
function obtenerHojaAyudantes() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let hoja = ss.getSheetByName(NOMBRE_HOJA_AYUDANTES);
  if (!hoja) {
    hoja = ss.insertSheet(NOMBRE_HOJA_AYUDANTES);
    hoja.appendRow(ENCABEZADOS_AYUDANTES);
    hoja.setFrozenRows(1);
    // El PIN se guarda como texto para no perder ceros a la izquierda.
    hoja.getRange("B2:B").setNumberFormat("@");
  }
  return hoja;
}

function buscarAyudantePorPin(pin) {
  const hoja = obtenerHojaAyudantes();
  const datos = hoja.getDataRange().getValues();
  for (let i = 1; i < datos.length; i++) {
    const fila = datos[i];
    const nombre = comoTexto(fila[COL_AYUDANTES.nombre - 1]);
    const pinFila = comoTexto(fila[COL_AYUDANTES.pin - 1]);
    const activo = !!fila[COL_AYUDANTES.activo - 1];
    if (nombre && activo && pinFila && pinFila === String(pin)) {
      return { nombre };
    }
  }
  return null;
}

function accionListarAyudantes() {
  const hoja = obtenerHojaAyudantes();
  const datos = hoja.getDataRange().getValues();
  const ayudantes = [];
  for (let i = 1; i < datos.length; i++) {
    const fila = datos[i];
    const nombre = comoTexto(fila[COL_AYUDANTES.nombre - 1]);
    const activo = !!fila[COL_AYUDANTES.activo - 1];
    if (nombre && activo) ayudantes.push({ nombre });
  }
  return { ok: true, ayudantes };
}

// Como accionListarAyudantes(), pero incluye inactivos y el PIN — solo para
// la pantalla de gestión de ayudantes del dueño (no se usa en el selector
// "Asignar a", que solo debe mostrar gente activa).
function accionListarAyudantesAdmin() {
  const hoja = obtenerHojaAyudantes();
  const datos = hoja.getDataRange().getValues();
  const ayudantes = [];
  for (let i = 1; i < datos.length; i++) {
    const fila = datos[i];
    const nombre = comoTexto(fila[COL_AYUDANTES.nombre - 1]);
    if (!nombre) continue;
    ayudantes.push({
      nombre,
      pin: comoTexto(fila[COL_AYUDANTES.pin - 1]),
      activo: !!fila[COL_AYUDANTES.activo - 1],
      fecha_creacion: comoTexto(fila[COL_AYUDANTES.fecha_creacion - 1]),
    });
  }
  return { ok: true, ayudantes };
}

function buscarFilaAyudantePorNombre(hoja, nombre) {
  const datos = hoja.getDataRange().getValues();
  const buscado = normalizarNombre(nombre);
  for (let i = 1; i < datos.length; i++) {
    const actual = normalizarNombre(comoTexto(datos[i][COL_AYUDANTES.nombre - 1]));
    if (actual && actual === buscado) {
      return { numeroFila: i + 1, valores: datos[i] };
    }
  }
  return null;
}

// Evita que dos ayudantes (o un ayudante y el dueño) compartan PIN, lo que
// dejaría a uno de los dos sin poder entrar (identificarUsuario se queda
// con el primer PIN que coincida). filaExcluir es la fila que no cuenta
// como colisión consigo misma al editar.
function pinAyudanteEnUso(hoja, pin, filaExcluir) {
  const datos = hoja.getDataRange().getValues();
  for (let i = 1; i < datos.length; i++) {
    if (filaExcluir && i + 1 === filaExcluir) continue;
    const pinFila = comoTexto(datos[i][COL_AYUDANTES.pin - 1]);
    if (pinFila && pinFila === String(pin)) return true;
  }
  return false;
}

function pinChocaConDueno(pin) {
  const hashGuardado = PropertiesService.getScriptProperties().getProperty("PIN_HASH");
  return !!hashGuardado && hashPin(pin) === hashGuardado;
}

function accionCrearAyudante(datosEntrada) {
  const nombre = String((datosEntrada && datosEntrada.nombre) || "").trim();
  const pin = String((datosEntrada && datosEntrada.pin) || "").trim();
  if (!nombre) throw new Error("El nombre es obligatorio");
  if (!pin) throw new Error("El PIN es obligatorio");

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const hoja = obtenerHojaAyudantes();
    if (buscarFilaAyudantePorNombre(hoja, nombre)) {
      throw new Error("Ya existe un ayudante con ese nombre");
    }
    if (pinChocaConDueno(pin)) {
      throw new Error("Ese PIN ya es el tuyo (dueño) — elige otro para el ayudante");
    }
    if (pinAyudanteEnUso(hoja, pin, null)) {
      throw new Error("Ese PIN ya lo usa otro ayudante");
    }
    const activo = datosEntrada.activo === undefined ? true : !!datosEntrada.activo;
    const fechaCreacion = nowISO();
    hoja.appendRow([nombre, pin, activo, fechaCreacion]);
    return { ok: true, ayudante: { nombre, pin, activo, fecha_creacion: fechaCreacion } };
  } finally {
    lock.releaseLock();
  }
}

function accionActualizarAyudante(nombreOriginal, cambiosEntrada) {
  if (!nombreOriginal) throw new Error("Falta el nombre del ayudante a editar");
  const cambios = cambiosEntrada || {};

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const hoja = obtenerHojaAyudantes();
    const encontrada = buscarFilaAyudantePorNombre(hoja, nombreOriginal);
    if (!encontrada) throw new Error("Ayudante no encontrado");

    let nuevoNombre = String(nombreOriginal).trim();
    if (cambios.nombre !== undefined) {
      const candidato = String(cambios.nombre).trim();
      if (!candidato) throw new Error("El nombre no puede quedar vacío");
      if (
        normalizarNombre(candidato) !== normalizarNombre(nombreOriginal) &&
        buscarFilaAyudantePorNombre(hoja, candidato)
      ) {
        throw new Error("Ya existe otro ayudante con ese nombre");
      }
      nuevoNombre = candidato;
    }

    let nuevoPin = comoTexto(encontrada.valores[COL_AYUDANTES.pin - 1]);
    if (cambios.pin !== undefined) {
      const candidatoPin = String(cambios.pin).trim();
      if (!candidatoPin) throw new Error("El PIN no puede quedar vacío");
      if (candidatoPin !== nuevoPin) {
        if (pinChocaConDueno(candidatoPin)) {
          throw new Error("Ese PIN ya es el tuyo (dueño) — elige otro para el ayudante");
        }
        if (pinAyudanteEnUso(hoja, candidatoPin, encontrada.numeroFila)) {
          throw new Error("Ese PIN ya lo usa otro ayudante");
        }
      }
      nuevoPin = candidatoPin;
    }

    const nuevoActivo = cambios.activo !== undefined ? !!cambios.activo : !!encontrada.valores[COL_AYUDANTES.activo - 1];
    const fechaCreacion = comoTexto(encontrada.valores[COL_AYUDANTES.fecha_creacion - 1]);

    hoja.getRange(encontrada.numeroFila, 1, 1, ENCABEZADOS_AYUDANTES.length)
      .setValues([[nuevoNombre, nuevoPin, nuevoActivo, fechaCreacion]]);

    if (normalizarNombre(nuevoNombre) !== normalizarNombre(nombreOriginal)) {
      renombrarAsignacionesTareas(nombreOriginal, nuevoNombre);
    }

    return {
      ok: true,
      ayudante: { nombre: nuevoNombre, pin: nuevoPin, activo: nuevoActivo, fecha_creacion: fechaCreacion },
    };
  } finally {
    lock.releaseLock();
  }
}

// Si el dueño le cambia el nombre a un ayudante, las tareas que ya tenía
// asignadas (columna asignado_a en "Tareas") se actualizan para seguir
// apuntando a él bajo el nombre nuevo — si no, quedarían huérfanas.
function renombrarAsignacionesTareas(nombreViejo, nombreNuevo) {
  const hoja = obtenerHoja();
  const datos = hoja.getDataRange().getValues();
  const buscado = normalizarNombre(nombreViejo);
  for (let i = 1; i < datos.length; i++) {
    const actual = normalizarNombre(comoTexto(datos[i][COL.asignado_a - 1]));
    if (actual && actual === buscado) {
      hoja.getRange(i + 1, COL.asignado_a).setValue(nombreNuevo);
    }
  }
}

// ============================================================
// Hoja "Comentarios"
// ============================================================
function obtenerHojaComentarios() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let hoja = ss.getSheetByName(NOMBRE_HOJA_COMENTARIOS);
  if (!hoja) {
    hoja = ss.insertSheet(NOMBRE_HOJA_COMENTARIOS);
    hoja.appendRow(ENCABEZADOS_COMENTARIOS);
    hoja.setFrozenRows(1);
    hoja.getRange("E2:E").setNumberFormat("@");
  }
  return hoja;
}

function filaAComentario(fila) {
  return {
    id: fila[COL_COMENTARIOS.id - 1],
    tarea_id: fila[COL_COMENTARIOS.tarea_id - 1],
    autor: fila[COL_COMENTARIOS.autor - 1],
    texto: fila[COL_COMENTARIOS.texto - 1],
    fecha_creacion: comoTexto(fila[COL_COMENTARIOS.fecha_creacion - 1]),
  };
}

function comentarioAFila(c) {
  return [c.id, c.tarea_id, c.autor, c.texto, c.fecha_creacion];
}

// Mapa tarea_id -> [comentarios], ordenados por fecha, para embeber en las tareas.
function obtenerComentariosPorTareaId() {
  const hoja = obtenerHojaComentarios();
  const datos = hoja.getDataRange().getValues();
  const mapa = {};
  for (let i = 1; i < datos.length; i++) {
    if (!datos[i][0]) continue;
    const c = filaAComentario(datos[i]);
    if (!c.tarea_id) continue;
    if (!mapa[c.tarea_id]) mapa[c.tarea_id] = [];
    mapa[c.tarea_id].push(c);
  }
  Object.keys(mapa).forEach((tareaId) => {
    mapa[tareaId].sort((a, b) => (a.fecha_creacion < b.fecha_creacion ? -1 : 1));
  });
  return mapa;
}

function accionAgregarComentario(usuario, tareaId, texto) {
  if (!tareaId) throw new Error("Falta tarea_id");
  const textoLimpio = String(texto || "").trim();
  if (!textoLimpio) throw new Error("El comentario no puede estar vacío");

  const hojaTareas = obtenerHoja();
  const encontrada = buscarFilaPorId(hojaTareas, tareaId);
  if (!encontrada) throw new Error("Tarea no encontrada");

  if (usuario.rol === "ayudante") {
    const tarea = filaATarea(encontrada.valores);
    if (normalizarNombre(tarea.asignado_a) !== normalizarNombre(usuario.nombre)) {
      throw new Error("No autorizado");
    }
  }

  const comentario = {
    id: Utilities.getUuid(),
    tarea_id: tareaId,
    autor: usuario.rol === "dueño" ? "Tú" : usuario.nombre,
    texto: textoLimpio.slice(0, 1000),
    fecha_creacion: nowISO(),
  };

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const hoja = obtenerHojaComentarios();
    hoja.appendRow(comentarioAFila(comentario));
    return { ok: true, comentario };
  } finally {
    lock.releaseLock();
  }
}

// ============================================================
// Acciones sobre tareas (dueño)
// ============================================================
function accionListar() {
  const hoja = obtenerHoja();
  const datos = hoja.getDataRange().getValues();
  const comentariosPorTarea = obtenerComentariosPorTareaId();
  const tareas = [];
  for (let i = 1; i < datos.length; i++) {
    if (!datos[i][0]) continue;
    const tarea = filaATarea(datos[i]);
    tarea.comentarios = comentariosPorTarea[tarea.id] || [];
    tareas.push(tarea);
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
      asignado_a: tareaEntrada.asignado_a || "",
      resultado_delegacion: "",
      motivo_no_completada: "",
      fecha_cierre: "",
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
// Acciones sobre tickets (ayudante)
// ============================================================
function accionListarAsignadas(nombreAyudante) {
  const hoja = obtenerHoja();
  const datos = hoja.getDataRange().getValues();
  const comentariosPorTarea = obtenerComentariosPorTareaId();
  const tareas = [];
  for (let i = 1; i < datos.length; i++) {
    if (!datos[i][0]) continue;
    const tarea = filaATarea(datos[i]);
    if (normalizarNombre(tarea.asignado_a) !== normalizarNombre(nombreAyudante)) continue;
    tarea.comentarios = comentariosPorTarea[tarea.id] || [];
    tareas.push(tarea);
  }
  return { ok: true, tareas };
}

function accionCerrarTicket(usuario, id, resultado, motivo) {
  if (!id) throw new Error("Falta el id");
  if (resultado !== "completada" && resultado !== "no_completada") {
    throw new Error("Resultado inválido");
  }
  const motivoLimpio = String(motivo || "").trim();
  if (resultado === "no_completada" && !motivoLimpio) {
    throw new Error("Debes indicar el motivo si no se pudo completar");
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const hoja = obtenerHoja();
    const encontrada = buscarFilaPorId(hoja, id);
    if (!encontrada) throw new Error("Tarea no encontrada");
    const tarea = filaATarea(encontrada.valores);
    if (normalizarNombre(tarea.asignado_a) !== normalizarNombre(usuario.nombre)) {
      throw new Error("Esta tarea no está asignada a ti");
    }

    tarea.estado = "hecha";
    tarea.resultado_delegacion = resultado;
    tarea.motivo_no_completada = resultado === "no_completada" ? motivoLimpio.slice(0, 500) : "";
    tarea.fecha_cierre = nowISO();
    tarea.fecha_completada = tarea.fecha_completada || tarea.fecha_cierre;

    hoja.getRange(encontrada.numeroFila, 1, 1, ENCABEZADOS.length).setValues([tareaAFila(tarea)]);
    notificarCierreTicket(tarea, usuario.nombre);
    return { ok: true, tarea };
  } finally {
    lock.releaseLock();
  }
}

function notificarCierreTicket(tarea, nombreAyudante) {
  const destino = PropertiesService.getScriptProperties().getProperty("EMAIL_NOTIFICACIONES")
    || Session.getEffectiveUser().getEmail();
  const completada = tarea.resultado_delegacion === "completada";
  let cuerpo = nombreAyudante + " cerró el ticket \"" + tarea.titulo + "\" como: "
    + (completada ? "COMPLETADA" : "NO SE PUDO COMPLETAR") + ".";
  if (!completada) {
    cuerpo += "\n\nMotivo: " + tarea.motivo_no_completada;
  }
  if (tarea.descripcion) {
    cuerpo += "\n\nDescripción original: " + tarea.descripcion;
  }
  MailApp.sendEmail({
    to: destino,
    subject: (completada ? "✅ " : "⚠️ ") + "Ticket cerrado: " + tarea.titulo,
    body: cuerpo,
  });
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
    asignado_a: original.asignado_a || "",
    resultado_delegacion: "",
    motivo_no_completada: "",
    fecha_cierre: "",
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
