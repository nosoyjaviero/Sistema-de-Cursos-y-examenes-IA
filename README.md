# Examinator — Guía de Respaldos, Superusuario (`admin`) y Recuperación de Contraseñas

Guía rápida para configurar el superusuario, respaldar/restaurar datos (por usuario o globales) y restablecer contraseñas olvidadas.

### Calificación de respuestas abiertas

Las preguntas de respuesta corta, preguntas abiertas y ejercicios de escritura
se evalúan con IA usando la consigna y sus criterios; la respuesta modelo es
una referencia, no una frase obligatoria. En la PC requieren un modelo activo; en Android se utiliza el
modelo seleccionado para la calificación. La nota es una estimación y debe
revisarse, especialmente con modelos pequeños. Las respuestas y notas ya
guardadas no se recalifican automáticamente.

Para llevar cambios de la aplicación al teléfono hay que compilar e instalar
una versión nueva del APK; actualizar solo el servidor no cambia el modelo local.

### Servidor de IA para toda la red

Una PC puede prestar sus modelos de Ollama a las demás PC y a los teléfonos,
aunque cada uno sincronice con una PC distinta.

1. En la PC con los modelos, ejecuta **`iniciar_servidor_ia.bat`** (requiere
   Python y Ollama). Permite el acceso en redes privadas si lo pide el firewall.
2. En cada PC cliente, abre **Configuración → Servidor de IA de la red → Usar IA
   de otra PC**. La detección automática usa el servidor disponible y, si no lo
   encuentra, Ollama local. También puedes indicar manualmente la dirección de la
   PC servidora, por ejemplo `http://192.168.1.35:11500`: guarda, comprueba la
   conexión y reinicia Examinator para cargar sus modelos. Con dirección manual
   se detiene la búsqueda de servidores y no cambia a otra PC ni a Ollama local
   si el servidor deja de responder; usa **Comprobar conexión guardada** cuando
   quieras verificarlo. Si cambia la IP de la PC servidora, actualiza la dirección.
   Ambas PC necesitan esta versión del código y estar en la misma red.
3. En el teléfono (con un APK nuevo), elige **Servidor de IA de la red** en los
   modelos locales.

En la PC también puedes iniciar o pausar el servidor desde **Configuración →
Servidor de IA de la red**. Si ya está activo, no se abre otra ventana. Al
pausarlo se interrumpen las solicitudes y transcripciones de la red, pero Ollama
sigue activo. Transcripciones no lo reiniciará automáticamente hasta reanudarlo
o reiniciar Examinator. Si se inició con una versión anterior, cierra su ventana
y vuelve a iniciarlo para habilitar el control. El estado se actualiza mientras
está abierta Configuración; si no se puede consultar, usa **Volver a consultar**.

Si el modelo solicitado no está en el servidor, se usa otro instalado; para
fijar cuál: `iniciar_servidor_ia.bat --modelo NOMBRE`. En una PC cliente, la
variable `EXAMINATOR_IA_URL` fija la dirección (por ejemplo
`http://192.168.1.35:11500`) o, con el valor `local`, desactiva la detección.
Esta variable tiene prioridad sobre lo elegido en Configuración.

> **Seguridad:** no pide contraseña y usa HTTP sin cifrar. Cualquier equipo de
> la red puede usar los modelos y alguien en ella podría leer las consultas.
> Úsalo solo en una red de confianza.

Las respuestas de la IA pueden tardar hasta 15 minutos. En Android aparece la
notificación «Esperando respuesta de la IA» para que la espera continúe aunque
se apague la pantalla.

### Transcripciones de audio y video (Whisper)

La pestaña **🎙️ Transcripciones** convierte audio o video en texto y guarda
solo el `.txt`.

En Android, al detectar un servidor de IA, su dirección aparece automáticamente.
Una dirección escrita a mano tiene prioridad. Si Whisper informa falta de memoria,
cierra otros programas o modelos y prueba un modelo más pequeño, como Small.

**En la PC**

1. Ejecuta **`instalar_transcripcion.bat`** una vez y reinicia Examinator. En
   Windows instala faster-whisper y sus dependencias en el entorno de la app;
   si detecta NVIDIA también instala CUDA 12 y cuDNN 9 (más de 1 GB). Se necesita
   un controlador NVIDIA compatible; sin NVIDIA se usa la CPU, también con
   tarjetas AMD o Intel.
2. En **Configuración → Modelos de Whisper**, descarga los modelos deseados.
   También se descargan la primera vez que se usan; `large-v3-turbo` es el
   recomendado. Las descargas de la PC continúan mientras Examinator siga abierto.
3. En **Transcripciones**, configura y comprueba la conexión al servidor de IA
   desde la misma pestaña. Esta conexión también se usa para chat y prácticas:
   reinicia Examinator para cargar sus modelos. Si hay un servidor de red
   configurado, la pestaña lo usa para transcribir; también permite elegir esta
   PC. Al elegir esta PC, Examinator intenta iniciar su servidor de red si
   no está activo ni pausado. Si tiene una ventana, mantenla abierta para compartirlo.
   Instala Whisper y descarga el modelo en la PC que hará la transcripción.

**Desde otros equipos de la red:** compila la web (`npm run build` en
`examinator-web`), abre Transcripciones en la PC o ejecuta
`iniciar_servidor_ia.bat`, y entra en
`http://IP-DE-LA-PC:11500`. La PC transcribe y devuelve el texto. Esta página no
pide contraseña: úsala solo en una red de confianza. Fuera de `localhost`, el
navegador descarga el `.txt` en lugar de guardarlo en una carpeta elegida.

**En Android** (requiere un APK nuevo)

- Descarga los modelos desde **Configuración → Modelos de Whisper** o desde
  la pestaña de transcripciones.
- **En este teléfono:** usa whisper.cpp con modelos cuantizados (turbo ≈ 574 MB,
  medium ≈ 515 MB, large-v3 ≈ 1.1 GB). Los formatos disponibles dependen de los
  códecs del teléfono.
- **En la PC de la red:** para teléfonos de pocos recursos. La PC se detecta
  sola o se escribe su IP.

La transcripción continúa al salir de la aplicación. No fuerces su cierre desde
los ajustes, y mantén abierta la ventana del servidor en la PC.

---

## 1. Primera configuración (automática)

Al ejecutar **`iniciar.bat`** por primera vez en una PC:

1. El superusuario siempre se fija como **`admin`** (`EXAMINATOR_SUPERUSERS=admin`).
2. Si no existe `%LOCALAPPDATA%\Examinator\master_backup_password.txt`, el iniciador te pedirá una **contraseña para `admin` y el respaldo global** (mínimo 8 caracteres).
3. Con esa contraseña:
   - Se guarda localmente en `%LOCALAPPDATA%\Examinator\master_backup_password.txt` (fuera del repositorio de Git).
   - Se crea o actualiza automáticamente la cuenta **`admin`** en `datos_persistentes\examinator_accounts.json`.
4. En los siguientes arranques, `iniciar.bat` carga todo automáticamente sin volver a preguntar.

Si aparece `ModuleNotFoundError: No module named 'httpx'`, ejecuta en la
carpeta del proyecto y vuelve a iniciar el servidor:

```bat
venv\Scripts\python.exe -m pip install "httpx>=0.24.0"
```

Para sincronizar dispositivos, conecta la PC a la red local antes de iniciar. El
iniciador actualiza el certificado HTTPS para la IP actual conservando la misma
autoridad; revisa cualquier advertencia de HTTPS antes de conectar el teléfono.
Si aún no confías en esa autoridad en el dispositivo, sigue la guía de conexión
HTTPS de la aplicación.

En la aplicación de la PC, **Configuración → Iniciar servidor para Android**
comprueba si el servidor seguro ya está anunciado. Si no lo está, pide
confirmación antes de reiniciar el servidor e interrumpir operaciones en curso;
consulta la ventana abierta para comprobar el resultado. Inicia sesión en la PC
antes de usar el botón. El teléfono y la PC deben usar la misma red; el
aislamiento entre clientes o un firewall pueden impedir el descubrimiento.

En Android, **Configuración → Cuenta y sincronización** permite elegir la PC
de cuentas y sincronización y buscar de nuevo. En **Modelos en el teléfono**
aparecen los servidores de IA detectados: elige uno y selecciona «Servidor de
IA de la red» como motor. Si desaparece, se usa otro disponible. La IA de red
usa HTTP sin contraseña: úsala solo en redes de confianza. Para sincronización
HTTPS, el APK debe generarse con la autoridad de la PC correspondiente; instalar
solo el certificado en Android no sustituye al certificado incluido en el APK.
Estos cambios en Android requieren compilar e instalar un APK actualizado.

Cada PC tiene su propio identificador de servidor. Si el archivo de
emparejamientos llega desde otra PC (Git o respaldo global) o cambia el nombre
del equipo, se genera uno nuevo y hay que volver a vincular el teléfono.

### Actualizaciones y commits anteriores

Cuando `iniciar.bat` encuentre commits nuevos en `origin/Flashcards`, pregunta si
quieres actualizar (`A`) o conservar el commit actual durante ese inicio (`C`).
Para ejecutar un commit antiguo, selecciónalo previamente con Git y elige `C`
al iniciar. Se vuelve a preguntar en el siguiente inicio; si eliges actualizar
estando en un commit separado de una rama, seguirás en ese estado.

Un commit anterior a esta función contiene el iniciador antiguo, que podría
actualizarse sin preguntar. En ese caso, después de seleccionar el commit y
antes de iniciar, recupera el iniciador nuevo desde una referencia que lo
contenga, por ejemplo:

```bat
git restore --source=origin/Flashcards -- iniciar.bat actualizar_iniciador.ps1
```

Este comando reemplaza los cambios locales de esos dos archivos; guárdalos
primero si los necesitas. El resto del código permanece en el commit seleccionado.
Al actualizar, la ejecución actual termina de arrancar con la copia del iniciador
que comenzó; el iniciador actualizado se utilizará en el siguiente arranque.
Esta protección corresponde a `iniciar.bat`; `iniciar_simple.bat` mantiene su
comportamiento anterior y puede actualizar sin preguntar.

Antes de actualizar, los cambios locales rastreados y los archivos nuevos no
ignorados se guardan en un **Git stash**, sin volver a aplicarlos automáticamente.
Los archivos ignorados no se incluyen ni se eliminan. Consulta los respaldos con
`git stash list` y, cuando corresponda, recupera uno con
`git stash apply "stash@{0}"` (sustituye `0` por el número deseado; puede haber
conflictos). El stash es local y no está cifrado.
La actualización solo avanza el historial sin crear merges; si hay divergencias,
conflictos o una rama distinta de `Flashcards`, se cancela sin actualizar.

---

## 2. Respaldo y restauración por usuario (modo normal)

1. Inicia sesión con tu cuenta.
2. Abre la sección **📦 Respaldo completo (.zip)**.
3. Deja **desactivada** la casilla de superusuario.
4. Usa:
   - **Exportar mi respaldo (.zip)** → descarga solo los archivos de tu cuenta.
   - **Importar mi respaldo (.zip)** → restaura tu respaldo en tu propia carpeta.

---

## 3. Respaldo y restauración global (todos los usuarios y contraseñas)

Funciona **iniciando sesión como `admin`** o **desde cualquier cuenta** ingresando las credenciales de superusuario:

1. Activa la casilla **"Respaldar/restaurar todos los usuarios (superusuario)"**.
2. Escribe:
   - **Usuario superusuario:** `admin`
   - **Contraseña maestra de superusuario:** la que configuraste en `iniciar.bat`.
3. Usa:
   - **Exportar TODOS los usuarios (.zip)** → descarga el respaldo global.
   - **Importar respaldo global (.zip)** → restaura todo el respaldo en el servidor.

### ¿Qué incluye el respaldo global?

Todas las carpetas de `CARPETAS_RESPALDO` en `api_server.py`:

- `datos_persistentes` (**incluye `examinator_accounts.json` con todas las cuentas y sus hashes de contraseña PBKDF2-SHA256 + salt**)
- `_examinator_tls` (**incluye los certificados HTTPS/CA de `%LOCALAPPDATA%\Examinator\tls`**, para que al cambiar de PC no tengas que reinstalar la CA en Android ni regenerar el APK)
- `chats`, `chats_historial`
- `extracciones`
- `examenes_de_archivos`
- `logs_practicas_detallado`
- `indice_busqueda`
- `md`, `imagenes`

> Al restaurar un respaldo global, el servidor **recarga automáticamente** `examinator_accounts.json` y los emparejamientos en memoria (sin necesidad de reiniciar), así que **todos los usuarios y sus contraseñas funcionan inmediatamente** para iniciar sesión.

### ¿Cómo reinstalar Examinator con todos tus datos y usuarios?

1. Instala/descarga Examinator en la PC nueva y ejecuta **`iniciar.bat`** (te pedirá la contraseña inicial de `admin`).
2. Inicia sesión como **`admin`**.
3. Ve a **📦 Respaldo completo (.zip)**, activa **"Respaldar/restaurar todos los usuarios (superusuario)"** e ingresa `admin` y tu contraseña maestra.
4. Pulsa **Importar respaldo global (.zip)** y selecciona tu respaldo.
5. Verás el mensaje con la cantidad de archivos y cuentas restauradas. Recarga la app y ya podrás iniciar sesión con cualquiera de tus usuarios y sus contraseñas originales.

---

## 4. Recuperar o restablecer contraseñas

Por seguridad, las contraseñas están hasheadas con PBKDF2-SHA256 y **no se pueden ver**; recuperar una contraseña significa **asignar una nueva** sin perder los datos ni el `id` de la cuenta.

### A. Restablecer la contraseña de cualquier usuario (desde la web)

1. Activa la casilla **"Respaldar/restaurar todos los usuarios (superusuario)"**.
2. Ingresa el usuario superusuario (`admin`) y la contraseña maestra.
3. En **🔑 Recuperar contraseña de un usuario**:
   - Pulsa **Cargar usuarios** (o escribe el nombre manualmente).
   - Escribe la **nueva contraseña** (mínimo 8 caracteres).
   - Pulsa **Restablecer contraseña**.
4. Las sesiones antiguas de ese usuario se invalidan y ya podrá iniciar sesión con la nueva contraseña.

### B. Si olvidaste la contraseña de `admin`

Opción 1 (recomendada):
1. Ejecuta **`configurar_superusuario.bat`**.
2. Escribe la nueva contraseña (mínimo 8 caracteres).
3. Cierra la ventana **"Examinator Backend"** y vuelve a abrir **`iniciar.bat`**.

Opción 2:
1. Borra `%LOCALAPPDATA%\Examinator\master_backup_password.txt`.
2. Abre **`iniciar.bat`**: te volverá a pedir una nueva contraseña para `admin` y actualizará la cuenta.

---

## 5. Endpoints de respaldo y administración

| Método | Ruta | Permiso | Descripción |
| --- | --- | --- | --- |
| `GET` | `/api/backup/export?scope=user` | Usuario autenticado | Exporta respaldo `.zip` de la cuenta actual. |
| `GET` | `/api/backup/export?scope=global` | Superusuario | Exporta respaldo `.zip` global (incluye `datos_persistentes`). |
| `POST` | `/api/backup/import` | Usuario / Superusuario | Importa respaldo `.zip` (`scope=user` o `scope=global`). |
| `POST` | `/api/backup/verify-master` | Público / App | Verifica usuario y contraseña maestra. |
| `GET` | `/api/admin/accounts` | Superusuario | Lista `username` y `displayName` (nunca hashes ni salts). |
| `POST` | `/api/admin/reset-password` | Superusuario | Asigna una nueva contraseña (mín. 8 caracteres) a una cuenta existente. |

Cuando no se ha iniciado sesión como `admin`, los endpoints de superusuario aceptan las cabeceras HTTP:

- `X-Master-Backup-User`: `admin`
- `X-Master-Backup-Password`: `<contraseña maestra>`

---

## 6. Notas de seguridad

- Los archivos en `%LOCALAPPDATA%\Examinator\` son locales de tu PC y no se suben a GitHub.
- Guarda tus respaldos globales (`.zip`) en un lugar privado, ya que `datos_persistentes/examinator_accounts.json` incluye sesiones activas y hashes de cuentas.
