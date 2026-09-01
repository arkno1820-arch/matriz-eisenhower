"use strict";

// ============================================================
// Estado
// ============================================================
let TAREAS = [];
let TAREA_EDITANDO = null; // id de la tarea en edición, o null si es nueva
let GRAFICO = null;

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
async function intentarEntrar() {
  const input = document.getElementById("input-pin");
  const errorEl = document.getElementById("error-pin");
  errorEl.hidden = true;
  const pin = input.value.trim();
  if (!pin) return;
  localStorage.setItem(PIN_KEY, pin);
  try {
    await llamarApi("verificar_pin");
    await iniciarApp();
  } catch (err) {
    localStorage.removeItem(PIN_KEY);
    errorEl.textContent = "PIN incorrecto o no se pudo conectar con el servidor.";
    errorEl.hidden = false;
  }
}

async function iniciarApp() {
  document.getElementById("pantalla-pin").hidden = true;
  document.getElementById("app").hidden = false;
  await cargarTareas();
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
  document.getElementById("btn-eliminar-tarea").hidden = true;
  document.getElementById("error-modal").hidden = true;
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
  document.getElementById("btn-eliminar-tarea").hidden = false;
  document.getElementById("error-modal").hidden = true;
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

  document.getElementById("filtro-texto").addEventListener("input", renderMatriz);
  document.getElementById("filtro-estado").addEventListener("change", renderMatriz);

  inicializarDragAndDrop();
}

async function iniciar() {
  inicializarEventos();
  const pinGuardado = localStorage.getItem(PIN_KEY);
  if (pinGuardado) {
    try {
      await llamarApi("verificar_pin");
      await iniciarApp();
      return;
    } catch (err) {
      localStorage.removeItem(PIN_KEY);
    }
  }
  document.getElementById("pantalla-pin").hidden = false;
  document.getElementById("input-pin").focus();
}

document.addEventListener("DOMContentLoaded", iniciar);
