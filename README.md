# Matriz de Eisenhower

App personal para organizar tareas en los 4 cuadrantes de Eisenhower
(hacer / planificar / delegar / eliminar), con recordatorios por correo y
tareas recurrentes.

**Stack**: frontend estático en GitHub Pages, backend en Google Apps Script,
datos en Google Sheets. Es el mismo patrón que ya usas en control-de-azucar.

```
eisenhower-app/
├── index.html, styles.css, app.js  → esto se publica en GitHub Pages
├── config.js         → aquí va la URL del backend
├── backend/
│   └── Code.gs        → esto se pega en Apps Script
└── docs/
    └── DATA_MODEL.md  → modelo de datos y contrato de la API
```

Los archivos del frontend están en la raíz del repo (no en una subcarpeta)
para que GitHub Pages los pueda servir directo desde `/ (root)`.

## 1. Crear la Google Sheet + el backend

1. Ve a [sheets.google.com](https://sheets.google.com) y crea una hoja nueva.
   Llámala, por ejemplo, "Matriz Eisenhower - datos".
2. Menú **Extensiones → Apps Script**. Se abre el editor.
3. Borra el contenido de `Code.gs` que viene por defecto y pega el contenido
   completo de `backend/Code.gs` de este proyecto.
4. Arriba de todo en el archivo, en la función `configurarPin()`, reemplaza
   `"CAMBIA_ESTE_PIN"` por el PIN que quieras usar (ej: `"4817"`).
5. En la barra de funciones (arriba del editor) selecciona `configurarPin` y
   presiona **Ejecutar** (▶). La primera vez te va a pedir autorizar permisos
   — acéptalos (es tu propio script, sobre tu propia cuenta).
6. Después de ejecutarla una vez puedes borrar el PIN en texto plano de esa
   función si quieres (ya quedó guardado, hasheado, en las propiedades del
   script — no en la hoja).
7. (Opcional) Si quieres que los recordatorios lleguen a un correo distinto
   al de tu cuenta de Google, edita `configurarCorreoDestino()` con ese
   correo y ejecútala también una vez.

## 2. Publicar el backend como Web App

1. En el editor de Apps Script: **Implementar → Nueva implementación**.
2. Tipo: **Aplicación web**.
3. "Ejecutar como": **Yo (tu cuenta)**.
4. "Quién tiene acceso": **Cualquier usuario** (el PIN es la protección; sin
   esto el frontend no puede llamar al backend).
5. Presiona **Implementar** y copia la URL que termina en `/exec`.
6. Cada vez que edites `Code.gs` más adelante, tienes que ir a
   **Implementar → Gestionar implementaciones → editar (lápiz) → Nueva
   versión → Implementar** para que los cambios se reflejen en esa misma
   URL (si no, seguirá corriendo la versión vieja).

## 3. (Opcional) Activar recordatorios por correo

1. En el editor de Apps Script: ícono del reloj (**Activadores/Triggers**)
   en el menú lateral.
2. **Añadir activador**.
3. Función: `enviarRecordatorios`. Origen del evento: **Basado en tiempo**.
   Tipo: **Temporizador por horas**, cada 1 hora (o lo que prefieras).
4. Guardar.

Esto revisa cada hora si hay tareas del cuadrante "Hacer" (urgente +
importante) vencidas o que vencen hoy, y te manda un correo con la lista.

## 4. Conectar el frontend con el backend

1. Abre `config.js` (está en la raíz del repo).
2. Reemplaza `"PEGA_AQUI_LA_URL_DE_TU_WEB_APP"` con la URL `/exec` que
   copiaste en el paso 2.5.

## 5. Publicar el frontend en GitHub Pages

1. Sube todo el contenido de esta carpeta a un repo en GitHub (puede ser
   privado o público — el PIN protege el acceso a tus datos, no al código).
2. En el repo: **Settings → Pages → Source**, elige la rama `main` y la
   carpeta `/ (root)`.
3. GitHub te da una URL tipo `https://tu-usuario.github.io/tu-repo/`. Ábrela,
   ingresa el PIN que configuraste, y ya deberías ver la matriz vacía lista
   para usar.

Comandos de referencia, desde la carpeta `eisenhower-app`:

```bash
git init
git add .
git commit -m "Primera versión de la matriz de Eisenhower"
git branch -M main
git remote add origin https://github.com/TU-USUARIO/TU-REPO.git
git push -u origin main
```

## Notas y límites conocidos

- El PIN es una protección básica (evita que alguien que se tope con la URL
  vea o edite tus datos), no cifrado de nivel bancario — cualquiera con el
  PIN y la URL tiene acceso completo.
- Google Sheets tiene límites de cuota (Apps Script permite ~20,000
  requests/día en cuenta gratuita), más que suficiente para uso personal.
- Si algún día quieres multi-usuario real (varios PERFILES con datos
  separados, como en control-de-azucar), lo natural es agregar una columna
  `perfil` a la Sheet y filtrar por perfil en cada acción — pero eso queda
  para una v2 si lo necesitas.
