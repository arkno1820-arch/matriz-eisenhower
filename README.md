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
4. En el editor, abre **Configuración del proyecto** (⚙) → **Propiedades de la
   secuencia de comandos** → agrega la propiedad `PIN_NUEVO` con tu PIN de
   dueño (8 a 20 caracteres, con letras y números) y guarda. El PIN **no se
   escribe en el código**.
5. Vuelve al editor, selecciona `configurarPin` y presiona **Ejecutar** (▶).
   La primera vez te va a pedir autorizar permisos — acéptalos (es tu propio
   script, sobre tu propia cuenta).
6. La función guarda solo el hash del PIN (`PIN_HASH`) y borra `PIN_NUEVO`.
   Para cambiar el PIN más adelante, repite los pasos 4 y 5.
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

## 6. Agregar ayudantes (delegar tareas y recibir reportes)

Además de tu matriz, la app tiene un modo "ayudante": una persona a la que
le delegas tareas entra con su propio PIN y ve solo lo que tú le asignaste,
como una tiketera personal. Cuando la marca como hecha (o como "no se pudo
completar", explicando por qué), te llega un correo al instante y queda
registrado en la app.

1. Abre tu Google Sheet. La primera vez que uses cualquier función nueva del
   backend (o la primera vez que entres a la app luego de actualizar
   `Code.gs`), se crean solas dos hojas nuevas: **"Ayudantes"** y
   **"Comentarios"**. Si no aparecen todavía, puedes forzar su creación
   ejecutando una vez la función `doGet` desde el editor de Apps Script, o
   simplemente abriendo la app.
2. Agrega cada ayudante de una de estas dos formas (dan exactamente el
   mismo resultado, usa la que te resulte más cómoda):
   - **Desde la app** (más simple): entra con tu PIN de dueño y toca el
     botón **"👥 Ayudantes"** arriba. Ahí puedes agregar uno nuevo
     (nombre + PIN), y en la misma lista editar el nombre o el PIN de
     cualquiera con solo escribir encima, o desmarcar "Activo" para
     desactivarlo sin perder su historial de tareas.
   - **Editando la Sheet directamente**: abre la pestaña **"Ayudantes"** y
     agrega una fila por cada persona:
     - `nombre`: cómo quieres que aparezca (ej. "Juan Pérez"). Este nombre
       es la clave — es el mismo texto que vas a usar para asignarle
       tareas.
     - `pin`: el PIN que le vas a dar a esa persona.
     - `activo`: `TRUE` para que pueda entrar, `FALSE` para desactivarlo
       sin perder su historial.
     - `fecha_creacion`: opcional, solo para tu referencia.

   En cualquiera de los dos casos, el PIN que le asignes se lo compartes tú
   por fuera de la app (WhatsApp, en persona, etc.) — y en cualquiera de
   los dos casos los PIN de ayudantes quedan guardados en texto plano en
   esa hoja, así que no la compartas con nadie: es la única forma práctica
   de gestionar 16+ personas.
3. Comparte con esa persona la misma URL de GitHub Pages y su PIN. Al entrar
   con su PIN, la app la reconoce automáticamente como ayudante y le muestra
   su propia lista de tareas — nunca la matriz completa ni las tareas de
   otros ayudantes.
4. Para delegarle una tarea: crea o edita la tarea desde tu vista normal y
   elige su nombre en el campo **"Asignar a"**. Puedes cambiar o quitar la
   asignación en cualquier momento.
5. El ayudante ve su tarea, puede dejar comentarios, y al terminarla marca
   **"✅ Completada"** o **"⚠️ No se pudo completar"** (en este segundo caso
   tiene que escribir el motivo — es obligatorio). En ambos casos te llega
   un correo al instante a `EMAIL_NOTIFICACIONES` con el resultado.
6. Tú puedes ver el resultado, el motivo y los comentarios directamente en
   la tarjeta y en el modal de edición de esa tarea, sin depender solo del
   correo.

Si en algún momento alguien deja de colaborar contigo, simplemente pon
`activo = FALSE` en su fila de "Ayudantes" — su PIN deja de funcionar pero
las tareas que ya cerró quedan intactas para tu historial.

## Notas y límites conocidos

- El PIN es una protección básica (evita que alguien que se tope con la URL
  vea o edite tus datos), no cifrado de nivel bancario — cualquiera con el
  PIN y la URL tiene acceso completo. Lo mismo aplica a los PIN de
  ayudantes: protegen contra acceso casual, no son seguridad bancaria.
- Después de 10 intentos fallidos el backend rechaza durante 15 minutos todo
  PIN que no sea el del dueño (incluidos los de ayudantes correctos). El
  contador es global porque Apps Script no entrega la IP del visitante. Para
  liberarlo antes, ejecuta `desbloquearAcceso()` desde el editor.
- Usa PIN de ayudantes de 6 caracteres o más.
- Google Sheets tiene límites de cuota (Apps Script permite ~20,000
  requests/día en cuenta gratuita), más que suficiente para uso personal y
  un grupo de ~16 ayudantes.
- Cada vez que edites `Code.gs` (por ejemplo al agregar la función de
  ayudantes), recuerda repetir el paso **Implementar → Gestionar
  implementaciones → Nueva versión → Implementar** — si no, la Web App
  sigue sirviendo la versión anterior.
