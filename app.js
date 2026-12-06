"use strict";

// ============================================================
// Estado
// ============================================================
let TAREAS = [];
let TAREA_EDITANDO = null; // id de la tarea en edición, o null si es nueva
let GRAFICO = null;

let ROL = null; // "dueño" | "ayudante"
let NOMBRE_USUARIO = null; // solo si ROL === "ayudante"
let AYUDANTES = []; // [{nombre}], solo se usa en la vista de dueño
let AYUDANTES_ADMIN = []; // [{nombre,pin,activo,fecha_creacion}], panel "Gestionar ayudantes"
let TICKETS = []; // tareas asignadas, solo se usa en la vista de ayudante
let TICKET_ACTUAL = null; // id del ticket abierto en el modal de ayudante

const PIN_KEY = "eisenhower_pin";
const CUADRANTES = ["hacer", "planificar", "delegar", "eliminar"];
const ETIQUETAS_CUADRANTE = {
  hacer: "Hacer",
  planificar: "Planificar",
  delegar: "Delegar",
  eliminar: "Eliminar",
};
const CUADRANTE_A_FLAGS = {
  hacer: { urgente: true, importante: true },
  planificar: { urgente: false, importante: true },
  delegar: { urgente: true, importante: false },
  eliminar: { urgente: false, importante: false },
};

// ============================================================
// Utilidades
// ============================================================
function hoyISO() {
  return new Date().toISOString().slice(0, 10);
}

function formatearFecha(iso) {
  if (!iso) return "";
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

function formatearFechaHora(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleString("es-CL", {
    day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
  });
}

function estaVencida(tarea) {
  return tarea.estado === "pendiente" && !!tarea.fecha_limite && tarea.fecha_limite < hoyISO();
}

let _toastTimeout = null;
function mostrarToast(msg) {
  const toast = document.getElementById("toast");
  toast.textContent = msg;
  toast.hidden = false;
  clearTimeout(_toastTimeout);
  _toastTimeout = setTimeout(() => { toast.hidden = true; }, 2500);
}

// ============================================================
// API
// ============================================================
async function llamarApi(accion, datos = {}) {
  if (!CONFIG.API_URL || CONFIG.API_URL.startsWith("PEGA_AQUI")) {
    throw new Error("Falta configurar CONFIG.API_URL en config.js");
  }
  const pin = localStorage.getItem(PIN_KEY);
  const payload = { accion, pin, ...datos };
  const resp = await fetch(CONFIG.API_URL, {
    method: "POST",
    // text/plain evita el preflight CORS que Apps Script no maneja bien.
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify(payload),
  });
  if (!resp.ok) throw new Error("Error de red: " + resp.status);
  const data = await resp.json();
  if (!data.ok) throw new Error(data.error || "Error desconocido");
  return data;
}

// ============================================================
// Pantalla de PIN
// ============================================================
// El servidor avisa con este texto cuando hay demasiados intentos fallidos.
function esBloqueo(err) {
  return String(err.message).startsWith("Demasiados intentos");
}

async function intentarEntrar() {
  const input = document.getElementById("input-pin");
  const errorEl = document.getElementById("error-pin");
  errorEl.hidden = true;
  const pin = input.value.trim();
  if (!pin) return;
  localStorage.setItem(PIN_KEY, pin);
  try {
    const data = await llamarApi("verificar_pin");
    ROL = data.rol;
    NOMBRE_USUARIO = data.nombre || null;
    await iniciarSegunRol();
  } catch (err) {
    localStorage.removeItem(PIN_KEY);
    errorEl.textContent = esBloqueo(err) ? err.message : "PIN incorrecto o no se pudo conectar con el servidor.";
    errorEl.hidden = false;
  }
}

async function iniciarSegunRol() {
  document.getElementById("pantalla-pin").hidden = true;
  if (ROL === "ayudante") {
    document.getElementById("nombre-ayudante").textContent = NOMBRE_USUARIO ? "— " + NOMBRE_USUARIO : "";
    document.getElementById("app-ayudante").hidden = false;
    await cargarTicketsAyudante();
  } else {
    document.getElementById("app").hidden = false;
    await cargarAyudantes();
    await cargarTareas();
  }
}

function salir() {
  localStorage.removeItem(PIN_KEY);
  location.reload();
}

// ============================================================
// Carga y render
// ============================================================
async function cargarTareas() {
  try {
    const data = await llamarApi("listar");
    TAREAS = data.tareas || [];
    renderTodo();
  } catch (err) {
    mostrarToast("No se pudo cargar: " + err.message);
  }
}

async function cargarAyudantes() {
  try {
    const data = await llamarApi("listar_ayudantes");
    AYUDANTES = data.ayudantes || [];
    renderOpcionesAyudantes();
  } catch (err) {
    // No es crítico para poder seguir usando la matriz: solo se pierde el
    // selector "Asignar a" hasta que se pueda recargar.
  }
}

function renderOpcionesAyudantes() {
  const select = document.getElementById("campo-asignado-a");
  if (!select) return;
  const actual = select.value;
  select.innerHTML = "";
  const optVacia = document.createElement("option");
  optVacia.value = "";
  optVacia.textContent = "Sin asignar";
  select.appendChild(optVacia);
  AYUDANTES.forEach((a) => {
    const opt = document.createElement("option");
    opt.value = a.nombre;
    opt.textContent = a.nombre;
    select.appendChild(opt);
  });
  select.value = actual;
}

// ============================================================
// Panel "Gestionar ayudantes" (dueño)
// ============================================================
async function abrirModalAyudantes() {
  document.getElementById("error-ayudantes").hidden = true;
  document.getElementById("nuevo-ayudante-nombre").value = "";
  document.getElementById("nuevo-ayudante-pin").value = "";
  document.getElementById("modal-ayudantes").hidden = false;
  await cargarAyudantesAdmin();
}

function cerrarModalAyudantes() {
  document.getElementById("modal-ayudantes").hidden = true;
}

async function cargarAyudantesAdmin() {
  try {
    const data = await llamarApi("listar_ayudantes_admin");
    AYUDANTES_ADMIN = data.ayudantes || [];
    renderListaAyudantesAdmin();
  } catch (err) {
    mostrarToast("No se pudo cargar la lista de ayudantes: " + err.message);
  }
}

function renderListaAyudantesAdmin() {
  const contenedor = document.getElementById("lista-ayudantes-admin");
  contenedor.innerHTML = "";
  if (AYUDANTES_ADMIN.length === 0) {
    const vacio = document.createElement("p");
    vacio.className = "sin-comentarios";
    vacio.textContent = "Todavía no agregas ningún ayudante.";
    contenedor.appendChild(vacio);
    return;
  }
  AYUDANTES_ADMIN.forEach((a) => contenedor.appendChild(crearFilaAyudanteAdmin(a)));
}

function crearFilaAyudanteAdmin(ayudante) {
  const div = document.createElement("div");
  div.className = "fila-ayudante-admin" + (ayudante.activo ? "" : " inactivo");
  div.dataset.nombreOriginal = ayudante.nombre;

  const inputNombre = document.createElement("input");
  inputNombre.type = "text";
  inputNombre.value = ayudante.nombre;
  inputNombre.maxLength = 60;
  inputNombre.title = "Nombre";

  const inputPin = document.createElement("input");
  inputPin.type = "text";
  inputPin.value = ayudante.pin;
  inputPin.maxLength = 20;
  inputPin.title = "PIN";

  const labelActivo = document.createElement("label");
  labelActivo.className = "checkbox-activo";
  const checkActivo = document.createElement("input");
  checkActivo.type = "checkbox";
  checkActivo.checked = !!ayudante.activo;
  labelActivo.appendChild(checkActivo);
  labelActivo.appendChild(document.createTextNode("Activo"));

  inputNombre.addEventListener("blur", () => {
    const nuevo = inputNombre.value.trim();
    if (nuevo && nuevo !== div.dataset.nombreOriginal) {
      guardarCambiosAyudante(div.dataset.nombreOriginal, { nombre: nuevo });
    } else {
      inputNombre.value = div.dataset.nombreOriginal;
    }
  });
  inputPin.addEventListener("blur", () => {
    const nuevo = inputPin.value.trim();
    if (nuevo && nuevo !== ayudante.pin) {
      guardarCambiosAyudante(div.dataset.nombreOriginal, { pin: nuevo });
    } else {
      inputPin.value = ayudante.pin;
    }
  });
  checkActivo.addEventListener("change", () => {
    guardarCambiosAyudante(div.dataset.nombreOriginal, { activo: checkActivo.checked });
  });

  div.appendChild(inputNombre);
  div.appendChild(inputPin);
  div.appendChild(labelActivo);
  return div;
}

async function guardarCambiosAyudante(nombreOriginal, cambios) {
  const errorEl = document.getElementById("error-ayudantes");
  errorEl.hidden = true;
  try {
    await llamarApi("actualizar_ayudante", { nombre: nombreOriginal, cambios });
    await cargarAyudantesAdmin();
    await cargarAyudantes();
    await cargarTareas();
    mostrarToast("Ayudante actualizado");
  } catch (err) {
    errorEl.textContent = err.message;
    errorEl.hidden = false;
    await cargarAyudantesAdmin();
  }
}

async function agregarAyudanteNuevo() {
  const nombreInput = document.getElementById("nuevo-ayudante-nombre");
  const pinInput = document.getElementById("nuevo-ayudante-pin");
  const errorEl = document.getElementById("error-ayudantes");
  errorEl.hidden = true;
  const nombre = nombreInput.value.trim();
  const pin = pinInput.value.trim();
  if (!nombre || !pin) {
    errorEl.textContent = "Nombre y PIN son obligatorios.";
    errorEl.hidden = false;
    return;
  }
  try {
    await llamarApi("crear_ayudante", { ayudante: { nombre, pin, activo: true } });
    nombreInput.value = "";
    pinInput.value = "";
    await cargarAyudantesAdmin();
    await cargarAyudantes();
    mostrarToast("Ayudante agregado");
    nombreInput.focus();
  } catch (err) {
    errorEl.textContent = err.message;
    errorEl.hidden = false;
  }
}

function tareasFiltradas() {
  const texto = document.getElementById("filtro-texto").value.trim().toLowerCase();
  const estado = document.getElementById("filtro-estado").value;
  return TAREAS.filter((t) => {
    if (estado !== "todas" && t.estado !== estado) return false;
    if (texto) {
      const enTitulo = (t.titulo || "").toLowerCase().includes(texto);
      const enEtiqueta = (t.etiqueta || "").toLowerCase().includes(texto);
      if (!enTitulo && !enEtiqueta) return false;
    }
    return true;
  });
}

function renderTodo() {
  renderMatriz();
  renderResumen();
}

function renderMatriz() {
  const filtradas = tareasFiltradas();
  CUADRANTES.forEach((c) => {
    const contenedor = document.querySelector(`.lista-tareas[data-cuadrante="${c}"]`);
    contenedor.innerHTML = "";
    filtradas
      .filter((t) => t.cuadrante === c)
      .sort((a, b) => (a.orden || 0) - (b.orden || 0))
      .forEach((t) => contenedor.appendChild(crearTarjetaDom(t)));
  });
}

function crearTarjetaDom(tarea) {
  const div = document.createElement("div");
  div.className = "tarjeta-tarea" + (tarea.estado === "hecha" ? " hecha" : "");
  div.draggable = true;
  div.dataset.id = tarea.id;

  const cabecera = document.createElement("div");
  cabecera.className = "tarjeta-cabecera";

  const check = document.createElement("input");
  check.type = "checkbox";
  check.checked = tarea.estado === "hecha";
  check.addEventListener("click", (e) => e.stopPropagation());
  check.addEventListener("change", () => completarTarea(tarea.id));

  const titulo = document.createElement("span");
  titulo.className = "tarjeta-titulo";
  titulo.textContent = tarea.titulo;

  cabecera.appendChild(check);
  cabecera.appendChild(titulo);
  div.appendChild(cabecera);

  const meta = document.createElement("div");
  meta.className = "tarjeta-meta";
  if (tarea.fecha_limite) {
    const span = document.createElement("span");
    span.textContent = "📅 " + formatearFecha(tarea.fecha_limite);
    if (estaVencida(tarea)) span.classList.add("fecha-vencida");
    meta.appendChild(span);
  }
  if (tarea.recurrente) {
    const span = document.createElement("span");
    span.textContent = "🔁 " + tarea.recurrente;
    meta.appendChild(span);
  }
  if (tarea.etiqueta) {
    const span = document.createElement("span");
    span.className = "etiqueta-chip";
    span.textContent = tarea.etiqueta;
    meta.appendChild(span);
  }
  if (tarea.asignado_a) {
    const span = document.createElement("span");
    span.textContent = "👤 " + tarea.asignado_a;
    meta.appendChild(span);
  }
  if (tarea.resultado_delegacion) {
    const span = document.createElement("span");
    span.className = "badge-resultado " + (tarea.resultado_delegacion === "completada" ? "completada" : "no-completada");
    span.textContent = tarea.resultado_delegacion === "completada" ? "✅ Completada" : "⚠️ No completada";
    meta.appendChild(span);
  }
  div.appendChild(meta);

  const selector = document.createElement("select");
  selector.className = "selector-mover";
  CUADRANTES.forEach((c) => {
    const opt = document.createElement("option");
    opt.value = c;
    opt.textContent = "Mover a: " + ETIQUETAS_CUADRANTE[c];
    if (c === tarea.cuadrante) opt.selected = true;
    selector.appendChild(opt);
  });
  selector.addEventListener("click", (e) => e.stopPropagation());
  selector.addEventListener("change", () => moverACuadrante(tarea.id, selector.value));
  div.appendChild(selector);

  div.addEventListener("click", () => abrirModalEdicion(tarea));

  // Drag and drop (desktop). En mobile se usa el selector "Mover a:".
  div.addEventListener("dragstart", (e) => {
    e.dataTransfer.setData("text/plain", tarea.id);
  });

  return div;
}

function renderResumen() {
  const pendientes = TAREAS.filter((t) => t.estado === "pendiente").length;
  const vencidas = TAREAS.filter(estaVencida).length;

  const inicioSemana = new Date();
  inicioSemana.setDate(inicioSemana.getDate() - inicioSemana.getDay());
  inicioSemana.setHours(0, 0, 0, 0);
  const hechasSemana = TAREAS.filter((t) => {
    if (t.estado !== "hecha" || !t.fecha_completada) return false;
    return new Date(t.fecha_completada) >= inicioSemana;
  }).length;

  document.getElementById("cifra-pendientes").textContent = pendientes;
  document.getElementById("cifra-hechas-semana").textContent = hechasSemana;
  document.getElementById("cifra-vencidas").textContent = vencidas;

  renderGrafico();
}

function renderGrafico() {
  if (!window.Chart) return;
  const canvas = document.getElementById("grafico-cuadrantes");
  const conteos = CUADRANTES.map(
    (c) => TAREAS.filter((t) => t.cuadrante === c && t.estado === "pendiente").length
  );
  const colores = ["#e0393c", "#2f8fdd", "#e08e2f", "#7a7f8c"];

  if (GRAFICO) {
    GRAFICO.data.datasets[0].data = conteos;
    GRAFICO.update();
    return;
  }
  GRAFICO = new Chart(canvas.getContext("2d"), {
    type: "bar",
    data: {
      labels: CUADRANTES.map((c) => ETIQUETAS_CUADRANTE[c]),
      datasets: [{ data: conteos, backgroundColor: colores }],
    },
    options: {
      responsive: false,
      plugins: { legend: { display: false } },
      scales: { y: { beginAtZero: true, ticks: { stepSize: 1, precision: 0 } } },
    },
  });
}

// ============================================================
// Acciones sobre tareas
// ============================================================
async function completarTarea(id) {
  try {
    await llamarApi("completar", { id });
    await cargarTareas();
    mostrarToast("Tarea actualizada");
  } catch (err) {
    mostrarToast("No se pudo actualizar: " + err.message);
    await cargarTareas(); // revierte el checkbox visualmente
  }
}

async function moverACuadrante(id, cuadranteNuevo) {
  const flags = CUADRANTE_A_FLAGS[cuadranteNuevo];
  try {
    await llamarApi("actualizar", { id, cambios: flags });
    await cargarTareas();
  } catch (err) {
    mostrarToast("No se pudo mover: " + err.message);
    await cargarTareas();
  }
}

// ============================================================
// Estado de delegación y comentarios (compartido dueño/ayudante)
// ============================================================
function renderEstadoDelegacionEl(el, tarea) {
  if (!tarea.resultado_delegacion) {
    el.hidden = true;
    return;
  }
  const completada = tarea.resultado_delegacion === "completada";
  let texto = (tarea.asignado_a ? tarea.asignado_a + ": " : "") +
    (completada ? "✅ Completada" : "⚠️ No se pudo completar");
  if (!completada && tarea.motivo_no_completada) {
    texto += " — " + tarea.motivo_no_completada;
  }
  if (tarea.fecha_cierre) {
    texto += " (" + formatearFechaHora(tarea.fecha_cierre) + ")";
  }
  el.textContent = texto;
  el.className = "estado-delegacion " + (completada ? "completada" : "no-completada");
  el.hidden = false;
}

function renderComentarios(contenedor, comentarios) {
  contenedor.innerHTML = "";
  if (!comentarios || comentarios.length === 0) {
    const vacio = document.createElement("p");
    vacio.className = "sin-comentarios";
    vacio.textContent = "Sin comentarios todavía.";
    contenedor.appendChild(vacio);
    return;
  }
  comentarios.forEach((c) => {
    const div = document.createElement("div");
    div.className = "comentario";
    const cabecera = document.createElement("div");
    cabecera.className = "comentario-cabecera";
    cabecera.textContent = c.autor + " · " + formatearFechaHora(c.fecha_creacion);
    const texto = document.createElement("div");
    texto.className = "comentario-texto";
    texto.textContent = c.texto;
    div.appendChild(cabecera);
    div.appendChild(texto);
    contenedor.appendChild(div);
  });
}

async function enviarComentarioDueno() {
  if (!TAREA_EDITANDO) return;
  const textarea = document.getElementById("campo-nuevo-comentario");
  const texto = textarea.value.trim();
  if (!texto) return;
  try {
    await llamarApi("agregar_comentario", { tarea_id: TAREA_EDITANDO, texto });
    textarea.value = "";
    await cargarTareas();
    const tarea = TAREAS.find((t) => t.id === TAREA_EDITANDO);
    if (tarea) renderComentarios(document.getElementById("lista-comentarios"), tarea.comentarios || []);
    mostrarToast("Comentario agregado");
  } catch (err) {
    mostrarToast("No se pudo comentar: " + err.message);
  }
}

// ============================================================
// Modal crear/editar
// ============================================================
function abrirModalNueva() {
  TAREA_EDITANDO = null;
  document.getElementById("titulo-modal").textContent = "Nueva tarea";
  document.getElementById("campo-titulo").value = "";
  document.getElementById("campo-descripcion").value = "";
  document.getElementById("campo-urgente").checked = false;
  document.getElementById("campo-importante").checked = false;
  document.getElementById("campo-fecha-limite").value = "";
  document.getElementById("campo-recurrente").value = "";
  document.getElementById("campo-etiqueta").value = "";
  document.getElementById("campo-asignado-a").value = "";
  document.getElementById("btn-eliminar-tarea").hidden = true;
  document.getElementById("error-modal").hidden = true;
  document.getElementById("estado-delegacion").hidden = true;
  document.getElementById("seccion-comentarios").hidden = true;
  document.getElementById("modal-tarea").hidden = false;
  document.getElementById("campo-titulo").focus();
}

function abrirModalEdicion(tarea) {
  TAREA_EDITANDO = tarea.id;
  document.getElementById("titulo-modal").textContent = "Editar tarea";
  document.getElementById("campo-titulo").value = tarea.titulo || "";
  document.getElementById("campo-descripcion").value = tarea.descripcion || "";
  document.getElementById("campo-urgente").checked = !!tarea.urgente;
  document.getElementById("campo-importante").checked = !!tarea.importante;
  document.getElementById("campo-fecha-limite").value = tarea.fecha_limite || "";
  document.getElementById("campo-recurrente").value = tarea.recurrente || "";
  document.getElementById("campo-etiqueta").value = tarea.etiqueta || "";
  document.getElementById("campo-asignado-a").value = tarea.asignado_a || "";
  document.getElementById("btn-eliminar-tarea").hidden = false;
  document.getElementById("error-modal").hidden = true;

  renderEstadoDelegacionEl(document.getElementById("estado-delegacion"), tarea);
  renderComentarios(document.getElementById("lista-comentarios"), tarea.comentarios || []);
  document.getElementById("seccion-comentarios").hidden = false;

  document.getElementById("modal-tarea").hidden = false;
}

function cerrarModal() {
  document.getElementById("modal-tarea").hidden = true;
  TAREA_EDITANDO = null;
}

async function guardarTarea() {
  const titulo = document.getElementById("campo-titulo").value.trim();
  const errorEl = document.getElementById("error-modal");
  if (!titulo) {
    errorEl.textContent = "El título es obligatorio.";
    errorEl.hidden = false;
    return;
  }

  const datosTarea = {
    titulo,
    descripcion: document.getElementById("campo-descripcion").value.trim(),
    urgente: document.getElementById("campo-urgente").checked,
    importante: document.getElementById("campo-importante").checked,
    fecha_limite: document.getElementById("campo-fecha-limite").value,
    recurrente: document.getElementById("campo-recurrente").value,
    etiqueta: document.getElementById("campo-etiqueta").value.trim(),
    asignado_a: document.getElementById("campo-asignado-a").value,
  };

  try {
    if (TAREA_EDITANDO) {
      await llamarApi("actualizar", { id: TAREA_EDITANDO, cambios: datosTarea });
    } else {
      await llamarApi("crear", { tarea: datosTarea });
    }
    cerrarModal();
    await cargarTareas();
    mostrarToast("Guardado");
  } catch (err) {
    errorEl.textContent = "No se pudo guardar: " + err.message;
    errorEl.hidden = false;
  }
}

async function eliminarTareaActual() {
  if (!TAREA_EDITANDO) return;
  if (!confirm("¿Eliminar esta tarea? No se puede deshacer.")) return;
  try {
    await llamarApi("eliminar", { id: TAREA_EDITANDO });
    cerrarModal();
    await cargarTareas();
    mostrarToast("Tarea eliminada");
  } catch (err) {
    mostrarToast("No se pudo eliminar: " + err.message);
  }
}

// ============================================================
// Vista de ayudante: lista de tickets asignados
// ============================================================
async function cargarTicketsAyudante() {
  try {
    const data = await llamarApi("listar_asignadas");
    TICKETS = data.tareas || [];
    renderTicketsAyudante();
  } catch (err) {
    mostrarToast("No se pudo cargar: " + err.message);
  }
}

function ticketsFiltrados() {
  const estado = document.getElementById("filtro-estado-ayudante").value;
  return TICKETS.filter((t) => estado === "todas" || t.estado === estado);
}

function renderTicketsAyudante() {
  const contenedor = document.getElementById("lista-tickets-ayudante");
  contenedor.innerHTML = "";
  const filtrados = ticketsFiltrados()
    .slice()
    .sort((a, b) => (b.fecha_creacion || "").localeCompare(a.fecha_creacion || ""));

  if (filtrados.length === 0) {
    const vacio = document.createElement("p");
    vacio.className = "sin-comentarios";
    vacio.textContent = "No hay tareas para mostrar.";
    contenedor.appendChild(vacio);
    return;
  }
  filtrados.forEach((t) => contenedor.appendChild(crearTicketDom(t)));
}

function crearTicketDom(tarea) {
  const div = document.createElement("div");
  div.className = "tarjeta-tarea ticket" + (tarea.estado === "hecha" ? " hecha" : "");
  div.dataset.id = tarea.id;

  const titulo = document.createElement("div");
  titulo.className = "tarjeta-titulo";
  titulo.textContent = tarea.titulo;
  div.appendChild(titulo);

  const meta = document.createElement("div");
  meta.className = "tarjeta-meta";
  if (tarea.fecha_limite) {
    const span = document.createElement("span");
    span.textContent = "📅 " + formatearFecha(tarea.fecha_limite);
    if (estaVencida(tarea)) span.classList.add("fecha-vencida");
    meta.appendChild(span);
  }
  if (tarea.etiqueta) {
    const span = document.createElement("span");
    span.className = "etiqueta-chip";
    span.textContent = tarea.etiqueta;
    meta.appendChild(span);
  }
  if (tarea.estado === "hecha" && tarea.resultado_delegacion) {
    const span = document.createElement("span");
    span.className = "badge-resultado " + (tarea.resultado_delegacion === "completada" ? "completada" : "no-completada");
    span.textContent = tarea.resultado_delegacion === "completada" ? "✅ Completada" : "⚠️ No completada";
    meta.appendChild(span);
  }
  div.appendChild(meta);

  div.addEventListener("click", () => abrirModalTicket(tarea.id));
  return div;
}

// ============================================================
// Modal de detalle de ticket (ayudante)
// ============================================================
function abrirModalTicket(id) {
  const tarea = TICKETS.find((t) => t.id === id);
  if (!tarea) return;
  TICKET_ACTUAL = id;

  document.getElementById("titulo-ticket").textContent = tarea.titulo;
  document.getElementById("descripcion-ticket").textContent = tarea.descripcion || "Sin descripción.";

  const meta = document.getElementById("meta-ticket");
  meta.innerHTML = "";
  if (tarea.fecha_limite) {
    const span = document.createElement("span");
    span.textContent = "📅 " + formatearFecha(tarea.fecha_limite);
    if (estaVencida(tarea)) span.classList.add("fecha-vencida");
    meta.appendChild(span);
  }
  if (tarea.etiqueta) {
    const span = document.createElement("span");
    span.className = "etiqueta-chip";
    span.textContent = tarea.etiqueta;
    meta.appendChild(span);
  }

  renderEstadoDelegacionEl(document.getElementById("resultado-ticket"), tarea);

  const pendiente = tarea.estado !== "hecha";
  document.getElementById("acciones-cierre-ticket").hidden = !pendiente;
  document.getElementById("bloque-motivo").hidden = true;
  document.getElementById("campo-motivo-cierre").value = "";
  document.getElementById("error-ticket").hidden = true;

  renderComentarios(document.getElementById("lista-comentarios-ticket"), tarea.comentarios || []);
  document.getElementById("campo-nuevo-comentario-ticket").value = "";

  document.getElementById("modal-ticket").hidden = false;
}

function cerrarModalTicket() {
  document.getElementById("modal-ticket").hidden = true;
  TICKET_ACTUAL = null;
}

function mostrarBloqueMotivo() {
  document.getElementById("bloque-motivo").hidden = false;
  document.getElementById("campo-motivo-cierre").focus();
}

function ocultarBloqueMotivo() {
  document.getElementById("bloque-motivo").hidden = true;
  document.getElementById("campo-motivo-cierre").value = "";
}

async function marcarTicketCompletada() {
  if (!TICKET_ACTUAL) return;
  await cerrarTicketConResultado("completada", "");
}

async function confirmarTicketNoCompletada() {
  const motivo = document.getElementById("campo-motivo-cierre").value.trim();
  const errorEl = document.getElementById("error-ticket");
  if (!motivo) {
    errorEl.textContent = "Debes indicar el motivo.";
    errorEl.hidden = false;
    return;
  }
  await cerrarTicketConResultado("no_completada", motivo);
}

async function cerrarTicketConResultado(resultado, motivo) {
  const errorEl = document.getElementById("error-ticket");
  errorEl.hidden = true;
  try {
    await llamarApi("cerrar_ticket", { id: TICKET_ACTUAL, resultado, motivo });
    cerrarModalTicket();
    await cargarTicketsAyudante();
    mostrarToast("Ticket actualizado");
  } catch (err) {
    errorEl.textContent = "No se pudo actualizar: " + err.message;
    errorEl.hidden = false;
  }
}

async function enviarComentarioTicket() {
  if (!TICKET_ACTUAL) return;
  const textarea = document.getElementById("campo-nuevo-comentario-ticket");
  const texto = textarea.value.trim();
  if (!texto) return;
  try {
    await llamarApi("agregar_comentario", { tarea_id: TICKET_ACTUAL, texto });
    textarea.value = "";
    await cargarTicketsAyudante();
    const tarea = TICKETS.find((t) => t.id === TICKET_ACTUAL);
    if (tarea) renderComentarios(document.getElementById("lista-comentarios-ticket"), tarea.comentarios || []);
    mostrarToast("Comentario agregado");
  } catch (err) {
    mostrarToast("No se pudo comentar: " + err.message);
  }
}

// ============================================================
// Drag and drop entre cuadrantes (desktop)
// ============================================================
function inicializarDragAndDrop() {
  document.querySelectorAll(".lista-tareas").forEach((zona) => {
    zona.addEventListener("dragover", (e) => {
      e.preventDefault();
      zona.classList.add("sobre-arrastre");
    });
    zona.addEventListener("dragleave", () => {
      zona.classList.remove("sobre-arrastre");
    });
    zona.addEventListener("drop", (e) => {
      e.preventDefault();
      zona.classList.remove("sobre-arrastre");
      const id = e.dataTransfer.getData("text/plain");
      const cuadranteNuevo = zona.dataset.cuadrante;
      if (id && cuadranteNuevo) moverACuadrante(id, cuadranteNuevo);
    });
  });
}

// ============================================================
// Arranque
// ============================================================
function inicializarEventos() {
  document.getElementById("btn-entrar").addEventListener("click", intentarEntrar);
  document.getElementById("input-pin").addEventListener("keydown", (e) => {
    if (e.key === "Enter") intentarEntrar();
  });

  document.getElementById("btn-nueva-tarea").addEventListener("click", abrirModalNueva);
  document.getElementById("btn-salir").addEventListener("click", salir);
  document.getElementById("btn-cancelar-modal").addEventListener("click", cerrarModal);
  document.getElementById("btn-guardar-tarea").addEventListener("click", guardarTarea);
  document.getElementById("btn-eliminar-tarea").addEventListener("click", eliminarTareaActual);
  document.getElementById("btn-enviar-comentario").addEventListener("click", enviarComentarioDueno);
  document.getElementById("btn-gestionar-ayudantes").addEventListener("click", abrirModalAyudantes);
  document.getElementById("btn-cerrar-modal-ayudantes").addEventListener("click", cerrarModalAyudantes);
  document.getElementById("btn-agregar-ayudante").addEventListener("click", agregarAyudanteNuevo);

  document.getElementById("filtro-texto").addEventListener("input", renderMatriz);
  document.getElementById("filtro-estado").addEventListener("change", renderMatriz);

  document.getElementById("btn-salir-ayudante").addEventListener("click", salir);
  document.getElementById("filtro-estado-ayudante").addEventListener("change", renderTicketsAyudante);
  document.getElementById("btn-cerrar-modal-ticket").addEventListener("click", cerrarModalTicket);
  document.getElementById("btn-ticket-completada").addEventListener("click", marcarTicketCompletada);
  document.getElementById("btn-ticket-no-completada").addEventListener("click", mostrarBloqueMotivo);
  document.getElementById("btn-cancelar-motivo").addEventListener("click", ocultarBloqueMotivo);
  document.getElementById("btn-confirmar-no-completada").addEventListener("click", confirmarTicketNoCompletada);
  document.getElementById("btn-enviar-comentario-ticket").addEventListener("click", enviarComentarioTicket);

  inicializarDragAndDrop();
}

async function iniciar() {
  inicializarEventos();
  const pinGuardado = localStorage.getItem(PIN_KEY);
  if (pinGuardado) {
    try {
      const data = await llamarApi("verificar_pin");
      ROL = data.rol;
      NOMBRE_USUARIO = data.nombre || null;
      await iniciarSegunRol();
      return;
    } catch (err) {
      if (esBloqueo(err)) {
        // El PIN guardado puede ser correcto: no se borra, solo se avisa.
        const errorEl = document.getElementById("error-pin");
        errorEl.textContent = err.message;
        errorEl.hidden = false;
      } else {
        localStorage.removeItem(PIN_KEY);
      }
    }
  }
  document.getElementById("pantalla-pin").hidden = false;
  document.getElementById("input-pin").focus();
}

document.addEventListener("DOMContentLoaded", iniciar);
