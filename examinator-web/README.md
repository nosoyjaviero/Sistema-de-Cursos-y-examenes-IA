# Examinator

Exámenes, prácticas, notas, flashcards, carpetas y archivos compatibles se guardan localmente en Android y se pueden usar sin conexión. La sincronización con la PC requiere una cuenta y una autorización inicial del teléfono. Durante la transición a cuentas aisladas, la PC muestra una vista limitada que permite editar notas y bloquea las funciones antiguas que aún no están aisladas.

## Temporizador por ejercicio

En Android, cada ejercicio tiene su cronómetro y temporizador independientes; pulsa **Iniciar** para activar el cronómetro y así los demás no avanzan en segundo plano. En los repasos de aciertos y errores el cronómetro empieza al abrir cada ejercicio. Para usar el límite, elige una duración de 1 a 180 minutos y pulsa **Iniciar**. Puedes pausar o reiniciar ambos relojes. Al llegar a cero aparece un aviso dentro de la interfaz; no envía la respuesta ni avanza automáticamente.

Para incluir cambios de interfaz en el proyecto Android y generar un APK actualizado, ejecuta `npm run android:sync` y luego compílalo desde Android Studio.

## Chat y respuestas abiertas

En el chat, **Modo completo** ocupa la pantalla y oculta los controles secundarios; conserva el envío, la detención y la salida del modo. La calificación de respuestas abiertas es una estimación de la IA: debe seguir los requisitos de la pregunta y puede equivocarse, por lo que conviene revisar su retroalimentación.

## Orden durante el repaso

En las sesiones de errores, aciertos, flashcards y notas puedes ordenar los siguientes elementos por el orden original de carga, por la fecha del próximo repaso (más antiguo o más reciente primero) o por los más fallados. Los elementos sin fecha de repaso válida quedan al final. El elemento actual y su respuesta se conservan. Se muestran los fallos registrados; las notas y tarjetas cuentan las revisiones guardadas como «Lo olvidé», cuyo historial está limitado a las últimas 200.

## Calificación de preguntas de opción múltiple

Las preguntas MCQ que incluyen `respuesta_correcta` en el JSON se pueden calificar individualmente desde cada ejercicio. La respuesta se compara con esa clave sin generar un JSON adicional; al cambiar la selección, se borra el resultado individual para permitir calificar de nuevo. Si toda la práctica o el examen contiene MCQ con claves válidas, **Calificar práctica** o **Calificar examen** evalúa todas las preguntas localmente, incluso sin conexión; las preguntas sin responder reciben cero puntos. El resultado se guarda para los repasos y muestra todas las opciones, marcando en verde la correcta y en rojo la respuesta incorrecta seleccionada. También está disponible **Calificar con IA** para copiar las instrucciones a ChatGPT o DeepSeek e importar su JSON.

## Búsqueda en cada sección

Dentro de una carpeta, **Ver esta carpeta en** permite cambiar entre Mis Cursos, Exámenes, Prácticas, Notas y Flashcards sin perder la ubicación. **Atrás** o **Volver** abre la carpeta padre de la sección actual.

En Android, en Mis Cursos, Exámenes, Prácticas, Notas y Flashcards puedes buscar desde la carpeta abierta y sus subcarpetas. Los resultados aparecen mientras escribes; al seleccionarlos se abre su carpeta y, si corresponde, el elemento. La búsqueda incluye nombres de carpetas y el contenido de los elementos de la sección, incluidos los bloques de notas y preguntas. En Mis Cursos busca el contenido de archivos de texto compatibles y el nombre de los archivos binarios, pero no el contenido de PDF u otros binarios. Sin conexión busca únicamente datos y archivos guardados o sincronizados en el teléfono.

Al mover una nota en Android, usa **Ir a la raíz** o **Carpeta anterior** y selecciona las subcarpetas para navegar hasta el destino. También puedes escribir una ruta nueva.

## Generar prácticas con la IA de la PC

En **Haz tus propias preguntas** puedes generar la práctica con un modelo de Ollama, que usa la GPU de la PC. Indica cuántas preguntas quieres de cada tipo y elige archivos de texto o notas de Examinator, adjunta PDF, TXT o MD, o pega el texto. El selector abre la carpeta de la práctica y permite navegar hasta otras carpetas sin perder la selección. El material largo se divide en bloques, las preguntas se reparten entre ellos y se descartan las repetidas. La IA propone el nombre de la práctica si no escribes uno.

En Android el teléfono debe estar en la misma red que la PC, sincronizado con ella y con la cuenta iniciada. En **Motor para el chat y la calificación** selecciona **PC autorizada** para usar su modelo. Los chats se guardan en el teléfono separados por cuenta; los resultados se guardan allí y se sincronizan con la PC. Para evaluar respuestas abiertas se necesita un modelo de Ollama cargado en la PC. Las preguntas con claves compatibles se califican sin IA; la evaluación por IA en Android admite texto breve, no respuestas estructuradas ni multimedia, y debe revisarse.

En **Configuración > IA de la PC**, la comprobación del modelo requiere la sesión de la cuenta además del emparejamiento. Si indica que la sesión no es válida, cierra sesión y vuelve a iniciarla. Para evaluar respuestas textuales, el Python que ejecuta el servidor necesita la dependencia `httpx` indicada en `requirements.txt`.

## Avisos de repaso

Actívalos en **Configuración > Avisos de repaso**. Cada práctica, examen, nota y flashcard avisa por separado, con su nombre y si toca repaso de fallos o de aciertos, el día programado a la hora elegida. Lo que ya está atrasado no avisa hasta que vuelvas a practicarlo. Android entrega los avisos programados con la app cerrada; en el navegador la pestaña debe seguir abierta.

## Modelos y búsqueda local en Android

En **Configuración > Modelos en el teléfono**, confirma la descarga del modelo que desees. Se recomienda usar Wi-Fi; la aplicación no comprueba ni bloquea el uso de datos móviles. Los tamaños son aproximados y la descarga y ejecución requieren memoria y espacio adicionales. Los modelos ONNX se almacenan en la caché de la aplicación, que Android puede borrar si necesita espacio.

Selecciona el modelo descargado en **Motor para el chat y la calificación**. Las versiones NPU y GPU son descargas independientes, aunque ambas se llamen Gemma 4 E2B; el selector indica el modelo de NPU del chip y si falta descargar una opción.

En la variante **moderno**, Configuración también consulta la disponibilidad de Gemini Nano mediante ML Kit y AICore. Si el dispositivo lo permite, puedes autorizar su descarga y seleccionarlo como motor para el chat y la evaluación estimada de respuestas textuales breves. Android gestiona el modelo y el acelerador disponible: la versión de Android o la presencia de una NPU no garantizan compatibilidad ni que se use la NPU. La variante **legacy** no incluye este motor. Los modelos externos ONNX actuales, incluido el de búsqueda, funcionan mediante WebAssembly en la CPU con un solo hilo; todavía no se admite su ejecución en la NPU.

La variante **moderno** de 64 bits ofrece además cuatro opciones nativas mediante LiteRT-LM para chat y evaluación:

| Opción | Modelo | Procesador |
| --- | --- | --- |
| NPU | Depende del chip (0,6–3,5 GB) | NPU; si falla, el modelo potente o el de GPU |
| Potente | [Gemma 4 E4B](https://huggingface.co/litert-community/gemma-4-E4B-it-litert-lm) (unos 3,5 GB) | GPU; si falla, CPU |
| GPU | [Gemma 4 E2B](https://huggingface.co/litert-community/gemma-4-E2B-it-litert-lm) (unos 2,5 GB) | GPU; si falla, CPU |
| Ligero | [Qwen3 0.6B](https://huggingface.co/litert-community/Qwen3-0.6B) (unos 614 MB) | GPU; si falla, CPU |

La app recomienda **Potente** con unos 12 GB de RAM, **GPU** con 6–8 GB y **Ligero** por debajo. El catálogo está en `android/app/src/moderno/assets/modelos.json`.

La opción NPU está disponible en Exynos 2500/2600, Snapdragon SM8550/8650/8750/8850, Dimensity MT69xx y Google Tensor. Cada chip necesita un modelo compilado específicamente; la aplicación descarga los disponibles sin pedir una importación manual. Si no hay descarga compatible, usa un modelo de GPU o la IA del sistema. Los modelos para Exynos son conversiones de terceros, no oficiales. Se ha verificado la NPU en Exynos 2600 (Galaxy S26) y en Snapdragon 8 Gen 2 (SM8550, Galaxy Tab S9, con Gemma 4 E2B); si falla en otro chip, la app pasa a la GPU. En Qualcomm el manifiesto debe declarar `libcdsprpc.so`. Los teléfonos sin NPU compatible (por ejemplo, Galaxy A54) también usan las opciones de GPU.

En la primera apertura, la app descarga sola el modelo recomendado y el de NPU si la red no es de uso medido; con datos móviles pregunta antes. Los modelos ya instalados se pueden usar mientras se descarga otro.

Las descargas siguen al salir de la app, con una notificación de progreso, y se ponen en cola si hay varias. Dentro de la app, el panel de descargas muestra una barra por modelo y se puede minimizar. Si Android termina el proceso, la descarga se reanuda al volver a pedirla. En **Modelos en el teléfono**, los modelos se agrupan (instalados, disponibles y no compatibles) y se pueden ordenar por recomendación, tamaño o nombre. En Exynos 2600 no hace falta importar un `.litertlm`: **Descargar** trae el modelo de NPU.

El panel de descargas muestra la velocidad y el tiempo restante estimado, y permite **Pausar** y **Reanudar**. Los modelos nativos continúan desde donde quedaron; en los modelos web se repite el archivo que estaba a medias.

Las descargas usan revisiones fijas, se reanudan si se corta la conexión, se verifican con SHA-256 y se guardan en el almacenamiento privado, fuera del respaldo automático. **Probar** indica qué procesador respondió y cuánto tardó. El contexto en GPU/CPU es de 4096 tokens (2048 con menos de 5 GB de RAM) y cada respuesta llega hasta 1536.

En la fase de generación de prácticas de una sesión Android, selecciona un modelo descargado en **Configuración** para generar en el teléfono. Esta pantalla admite generación local de opción múltiple y verdadero/falso, con material de hasta 6000 caracteres; genera una pregunta a la vez. Los documentos deben tener texto legible guardado en el teléfono. Revisa las preguntas y claves: los modelos pueden equivocarse o devolver un formato inválido. Al elegir la IA de la PC, se necesita una PC autorizada y conectada. La generación de exámenes y los demás flujos de prácticas siguen dependiendo de la PC.

### Instalar desde la PC con los modelos incluidos

Con la depuración USB activada, este script compila e instala la app y copia los modelos por USB (sirve aunque el equipo no tenga internet):

```powershell
.\instalar-en-dispositivo.ps1                      # todos los dispositivos conectados
.\instalar-en-dispositivo.ps1 -Serie <serie>       # solo uno
.\instalar-en-dispositivo.ps1 -SinCompilar         # usa el APK ya generado
.\instalar-en-dispositivo.ps1 -SinModelos          # solo la app
.\instalar-en-dispositivo.ps1 -ModeloNpu <archivo> # importa un modelo NPU propio
```

Los modelos se guardan en `%LOCALAPPDATA%\examinator-modelos` y no se vuelven a descargar. Requiere el APK debug.

### Compilar la librería de NPU para Exynos

Google no publica precompilada `libLiteRtDispatch_Samsung.so`. El APK moderno la incluye aunque el teléfono conectado no tenga una NPU compatible. Si falta, `android\generar apk.bat` busca Docker, inicia Docker Desktop o instala la versión oficial para el usuario actual con WSL 2; después Gradle compila la biblioteca. La primera compilación descarga varios GB. Docker puede pedir que aceptes sus condiciones, actives WSL 2 o la virtualización y reinicies Windows. Si Docker ya existe pero usa otro motor, inicia ese motor con contenedores Linux. Si no se puede generar la biblioteca, la compilación moderna falla en lugar de producir un APK incompleto.

Para compilarla a mano se necesita Docker funcionando con contenedores Linux:

```powershell
powershell -ExecutionPolicy Bypass -File android\npu\compilar-npu-samsung.ps1
```

Sin ese archivo la opción NPU aparece como no disponible en Exynos. La revisión de LiteRT del script debe coincidir con la de la versión de LiteRT-LM en `android/app/build.gradle`.

Selecciona el modelo local como motor del chat y de la calificación. El chat envía los últimos seis mensajes (hasta unos 7000 caracteres) y no realiza búsqueda web. Los chats locales se guardan por cuenta en el teléfono, pero todavía no se sincronizan ni admiten carpetas. Los textos se procesan en el teléfono, pero la descarga de los modelos utiliza Hugging Face. Un modelo más grande reduce los errores, pero no los elimina; algunos dispositivos pueden no tener suficiente memoria o tardar mucho.

Para buscar por significado en Android, descarga el modelo de búsqueda: se activa automáticamente en cada pestaña y en **Buscar**. Las coincidencias textuales aparecen primero; los resultados semánticos se añaden después y pueden tardar. La búsqueda semántica analiza hasta los primeros 1200 caracteres de cada elemento y mantiene los vectores solo en memoria, separados por cuenta y actualizados al cambiar el contenido. Los archivos binarios se buscan por nombre. Esta opción no modifica la búsqueda global de la PC.

En Android, las prácticas mixtas de MCQ, verdadero/falso y Cloze con claves válidas se califican sin descargar IA. Al seleccionar un modelo local disponible, también se pueden intentar evaluar respuestas textuales breves con **Calificar con IA del teléfono**. La opción **Calificar con ChatGPT (manual)** es independiente. Las evaluaciones de IA son estimaciones, pueden contener errores y deben revisarse. Se rechazan respuestas estructuradas sin evaluador específico, respuestas inválidas del modelo y preguntas multimedia o demasiado largas. No todos los tipos de práctica ni las funciones individuales de repaso están verificados con el modelo local.

En los repasos de errores y aciertos, la evaluación textual usa el modelo seleccionado en Configuración y requiere al menos 90/100 para aprobar. Si editas la respuesta, se borra la evaluación anterior y puedes evaluarla de nuevo. Una salida inválida o un texto local demasiado largo produce un aviso en vez de guardar una nota inventada. Los modelos pueden interpretar mal una respuesta incluso cuando devuelven un formato válido: revisa la retroalimentación y la respuesta esperada.

En Android, **Chat > Archivos** muestra notas, exámenes, prácticas, flashcards y documentos guardados en la cuenta del teléfono. Para incluir archivos de la PC, sincronízalos primero; los documentos binarios sin texto legible no se pueden adjuntar como contexto. El contexto del modelo local está limitado a 6000 caracteres.

Las respuestas del chat muestran Markdown y fórmulas LaTeX delimitadas por `$...$` o `$$...$$`. El historial y los archivos TXT conservan el texto original.

En una prueba con Android 17, Qwen 0.5B respondió al chat y la búsqueda semántica encontró una nota, pero no calificó de forma fiable una respuesta sencilla. Qwen 1.5B no pudo cargarse por falta de memoria. No se ha comprobado la compatibilidad en Android 16.

## Calificación individual de ejercicios Cloze

Las preguntas `cloze` y `reading_cloze` que incluyan sus claves en `metadata.answers`, `metadata.respuestas` o `respuestas_correctas` muestran **Calificar esta pregunta**. La app compara cada hueco localmente, muestra qué respuestas acertaste, cuáles fallaste y la respuesta aceptada, y asigna crédito parcial según el número de huecos correctos. No envía la respuesta a ChatGPT ni requiere pegar un JSON de evaluación. Si editas cualquier hueco después de calificar, el resultado se limpia y puedes volver a calificar.

Las preguntas de **Verdadero/Falso** con una clave en `respuesta_correcta`, `respuesta_esperada` o `es_verdadero` (incluyendo `metadata.es_verdadero`) también se pueden calificar individualmente en la práctica sin ChatGPT. La clave acepta valores V/F, Verdadero/Falso y true/false; editar la respuesta limpia el resultado para volver a calificar.

En los repasos de aciertos y errores, cada pregunta muestra en rojo cuántas veces fallaste antes y las respuestas incorrectas que quedaron registradas en su historial. Si una práctica antigua conserva el contador pero no la respuesta de cada fallo, la interfaz indica que esos intentos no tienen respuesta guardada.

En preguntas Cloze, cada espacio se colorea individualmente en verde si la respuesta es aceptada y en rojo si no lo es; se muestra la respuesta correcta junto al espacio fallido. Esto aplica al calificar en la práctica, revisar sus resultados y repasar aciertos o errores, y admite variantes de respuesta guardadas en el JSON. Las respuestas antiguas guardadas como una lista separada por comas se vuelven a distribuir entre los huecos cuando la cantidad coincide. Si el número de huecos visibles no coincide con la cantidad de respuestas de la clave, la interfaz conserva y muestra cada respuesta en su posición, pero no la colorea ni la califica con una clave potencialmente desordenada; indica cuántos huecos y respuestas difieren. Las respuestas de una práctica se guardan automáticamente en el almacenamiento local mientras escribes y se recuperan al reanudarla, incluso si la aplicación o ventana se cerró inesperadamente. Al completar o reiniciar una práctica se limpia ese borrador.

## Ejercicios propios con foto y LaTeX

El botón fijo **Guardar ejercicio** está debajo del flujo de transcripción y calificación. Crea un archivo individual `practica_*.json` en la carpeta del curso seleccionada. Si pegaste y mostraste la evaluación antes de guardarlo, también guarda tu respuesta y nota: los errores quedan disponibles en el repaso de errores y los aciertos se programan para repaso. Al abrir el resultado desde la pestaña **Prácticas**, se muestran en LaTeX la respuesta esperada, los errores y el procedimiento anotado de la evaluación. Al pegar transcripciones o evaluaciones, el lector también recupera comandos LaTeX y comillas dobles de JSON mal escapados; para evitar ambigüedades, el formato recomendado sigue siendo JSON válido, con barras invertidas y comillas internas escapadas.

El desplegable para escribir una corrección LaTeX en los repasos aparece solo en ejercicios que declaran explícitamente LaTeX mediante `latex`, `requiere_latex`, `usa_latex`, `pregunta_latex` o `enunciado_latex`. Tener únicamente una respuesta esperada en formato LaTeX no activa ese editor en una pregunta normal.

El editor de ejercicios incluye un editor de funciones que inserta PGFPlots en el enunciado, la solución o la respuesta. Acepta una función explícita `f(x)`, límites finitos, un dominio, puntos abiertos o cerrados y asíntotas introducidas manualmente. También puede mostrar ciertos gráficos PGFPlots con varios trazos, listas de coordenadas, puntos y flechas. La vista es aproximada; las curvas suavizadas son interpolaciones y no se calculan intersecciones, límites ni asíntotas automáticamente. Las funciones trigonométricas requieren radianes explícitos. No admite TikZ o PGFPlots general: si encuentra comandos u opciones no admitidos, muestra un error y el código original. No ejecuta código TeX.

Las gráficas TikZ compatibles incluidas en el enunciado también se muestran en las sesiones de repaso de errores y aciertos, incluso si la pregunta no está marcada como ejercicio LaTeX.

En **Prácticas > Crear Práctica**, marca **Incluir una gráfica de funciones a partir de una imagen** y selecciona los tipos de pregunta. Copia las instrucciones, adjunta la imagen al chat que elijas y pega el JSON devuelto. La vista previa muestra los bloques PGFPlots de los enunciados antes de cargar la práctica. Al crearla desde la raíz, se guarda en **Sin carpeta**; si estás dentro de una carpeta, se guarda en ella. En el JSON deben duplicarse las barras invertidas de LaTeX; si hay barras mal escapadas, corrige el JSON antes de importarlo. Compara la gráfica aproximada con la imagen: la IA puede interpretar mal puntos o curvas. Este flujo también está limitado a una función explícita por gráfica, con puntos y asíntotas manuales; no admite regiones sombreadas ni todo TikZ.

En **Crear Práctica**, puedes escribir un nombre o dejar que la IA proponga uno en el JSON. Para cambiar el nombre de una práctica existente, abre el menú **⋮** de su tarjeta y selecciona **Cambiar nombre**.

En **Crear Práctica**, puedes seleccionar una imagen general para todas las preguntas, además de las imágenes individuales por tipo. La imagen se guarda con la práctica y aparece en sus resultados y en los repasos de aciertos y errores. Si la IA necesita analizarla para crear las preguntas, adjúntala también al chat.

## Preparar el APK

En Windows x64 basta con ejecutar `android\generar apk.bat`: si faltan, descarga JDK 21, Node.js 22, el Android SDK y los paquetes npm (sin `winget` ni permisos de administrador) y acepta por ti las licencias del Android SDK. La primera vez necesita internet y puede tardar varios minutos.

El instalador informa si encuentra JDK 17 y JDK 21 en las ubicaciones habituales; para este proyecto se requiere JDK 21 (JDK 17 es opcional). Si falla la descarga, instala [JDK 21](https://adoptium.net/temurin/releases/?version=21) o [JDK 17](https://adoptium.net/temurin/releases/?version=17&os=any&arch=any), y vuelve a ejecutar el instalador. También puedes descargar [Android Studio](https://developer.android.com/studio?hl=es-419) o las [herramientas de línea de comandos](https://dl.google.com/android/repository/commandlinetools-win_latest.zip?hl=es-419).

En las prácticas, sus resultados, repasos y flashcards, pulsa una imagen para ampliarla. En las notas puedes pulsarla en modo lectura o seleccionarla y usar **Ampliar imagen** en modo edición. El visor ofrece botones de zoom y, en Android, admite el gesto nativo de pellizcar.

Para compilar manualmente desde Android Studio, los requisitos son: Node.js/npm, Android Studio y Android SDK instalados.

```powershell
npm install
npm run android:sync
npm run android:open
```

En Android Studio, selecciona en **Build Variants** la variante `legacyDebug` para Android 6–7 o `modernoDebug` para Android 8 y posteriores; después usa **Build > Build Bundle(s) / APK(s) > Build APK(s)**. Los APK de depuración se generan respectivamente en `android/app/build/outputs/apk/legacy/debug/app-legacy-debug.apk` y `android/app/build/outputs/apk/moderno/debug/app-moderno-debug.apk`. La variante moderna también puede instalarse en Android 16 o 17, pero la disponibilidad de IA depende del dispositivo.

## Sincronización automática entre Android y PC

**Cuentas familiares:** Android separa los datos locales de sincronización y los borradores de prácticas por cuenta. Las sesiones sobreviven a los reinicios del servidor y caducan a los 30 días. Si ya tenías una sesión iniciada antes de esta actualización, ciérrala y vuelve a entrar para activar esa separación.

Al solicitar la primera sincronización en Android, elige una cuenta existente o crea una nueva; si ya tienes una sesión vinculada no se vuelve a preguntar. En la PC inicia sesión con la misma cuenta y pulsa **Preparar carpeta de cuenta**. Si existen datos en `datos_persistentes/users/<usuario>/extracciones`, se copian a `extracciones/usuarios/<usuario>` sin borrar los originales ni sobrescribir conflictos. La preparación es explícita; no se migran datos automáticamente. Si no existen datos anteriores de esa cuenta, se prepara una carpeta vacía.

Para Javier, **Copiar datos compartidos a Javier** copia además los datos antiguos de `extracciones`, excluyendo las carpetas de otras cuentas. La copia no sobrescribe archivos diferentes y se puede repetir. Si hay un conflicto, revísalo antes de continuar. En el primer inicio de sesión de Javier en Android también se copian sus datos locales anteriores sin borrar los originales.

La vista de PC permite consultar las cuatro categorías sincronizadas y próximas revisiones, y editar el título y contenido de notas existentes. El contenido con formato se muestra como HTML; conserva el formato al editarlo. Si la nota cambia en otro dispositivo durante la edición, se avisa sin sobrescribirla. Todavía no permite editar otras categorías, practicar ni abrir documentos. En esa vista se bloquean las rutas antiguas y la IA para evitar mezclas mientras se adaptan; Android sí puede usar la IA de la PC como se describe arriba. Algunos resultados antiguos en carpetas internas tampoco se transfieren todavía. Conserva una copia de seguridad de los originales y no uses esta función como aislamiento frente a otras personas con acceso a los archivos de Windows.

El modo local no requiere conexión. Para sincronizar, conecta ambos dispositivos a la misma red Wi-Fi privada e inicia Examinator en la PC:

1. Los instaladores de Windows preparan la autoridad local, solicitan permiso para instalarla para el usuario actual y ofrecen mostrar el archivo público en el Explorador. Si se omite o no había red, ejecuta `iniciar_servidor_android.bat`: volverá a ofrecer la instalación. La ventana muestra la dirección HTTPS, la huella SHA-256 y la ruta del certificado público. Mantén la ventana abierta.
2. Solo la primera vez, conecta y desbloquea el teléfono por USB y permite transferir archivos. En Windows puedes pulsar Win+R y abrir `%LOCALAPPDATA%\Examinator\tls`; copia únicamente `autoridad-publica.crt` a Descargas del teléfono. En Android abre **Configuración > Sincronización > Preparar conexión HTTPS**, selecciona el archivo y compara su huella con la mostrada directamente en la PC. Después abre los ajustes de seguridad desde la guía y selecciona ese mismo archivo para instalarlo como certificado de CA. En Android 11 y posteriores el sistema requiere esta confirmación manual; la app no puede instalarlo silenciosamente. Los nombres de los menús varían según Android. Reinicia el navegador o la app si no reconoce la autoridad.
3. En la interfaz de la PC, guarda `https://localhost:8000` como servidor. En Android, usa la detección automática o introduce la dirección `https://<IP-de-la-PC>:8000` que muestra la ventana. Si cambia la IP, reinicia el servidor para renovar su certificado; no es necesario reinstalar la autoridad.
4. En la PC, crea la cuenta o inicia sesión y prepara su carpeta. En Android inicia sesión con la misma cuenta desde Configuración.
5. La primera vez, autoriza la solicitud del teléfono en la vista de PC. Si Windows solicita permiso de red, permite el acceso solo en redes privadas.
6. Después del emparejamiento, la app sincroniza al encontrar la PC, al abrirse y cada minuto mientras esté disponible. **Sincronizar ahora** y la dirección manual siguen disponibles en Configuración.

Una barra muestra el avance de la sincronización o el motivo del error, y se puede minimizar. Si hay varias PC con Examinator en la red, la app pide elegir una y no cambia a otra sin preguntar. El APK solo confía en el certificado de la PC en la que se generó (y en los públicos del sistema): para sincronizar con otra PC hay que generar el APK en ella o usar un certificado válido públicamente. Cada PC tiene su propio historial de sincronización; la primera vez con una PC nueva se combinan los datos y las diferencias aparecen como conflictos.

Si una solicitud de sincronización no responde en tres minutos, aparece un error y puedes intentarlo de nuevo. Los cambios enviados podrían haberse aplicado en la PC antes del error; revisa los conflictos que aparezcan al reintentar.

Si aparecen varias PC con el mismo identificador, selecciona explícitamente el equipo y la dirección correctos. **Reintentar** vuelve a buscar los servidores; si se usa una dirección manual y no se detecta ninguna PC, también reintenta esa dirección. Reinicia el servidor de la PC después de actualizarlo para anunciar la dirección actual.

Si el lanzador indica que el puerto 8000 está ocupado, cierra manualmente la ventana del servidor anterior y vuelve a iniciarlo. No se detienen otros procesos automáticamente. Para crear una cuenta en la PC, elige tu propio usuario (3–40 caracteres, sin espacios) y contraseña (al menos 8 caracteres), pulsa **Crear cuenta** y luego inicia sesión con esos mismos datos. No hay credenciales predeterminadas.

La autoridad privada y la clave del servidor están en `%LOCALAPPDATA%\Examinator\tls`: **nunca las copies al teléfono, las compartas ni las subas al repositorio**. Conserva una copia segura de la autoridad pública y privada: perder la autoridad exige instalar otra en todos los dispositivos. Si la clave privada se filtra, elimina esa autoridad de los dispositivos y crea otra antes de volver a confiar en la conexión. Instalar una autoridad raíz amplía la confianza del dispositivo; hazlo solo si reconoces su origen. El APK para Android confía en la autoridad incluida al generarlo y en las del sistema, no en las que instale el usuario. No se desactiva la validación del certificado ni del nombre del servidor.

La sincronización incluye las cuatro categorías (exámenes, prácticas, flashcards y notas), carpetas vacías y documentos compatibles. Los cambios hechos en un solo dispositivo se aplican al otro; si ambos modificaron o eliminaron la misma carpeta o elemento, se conservan los datos locales y la app permite elegir la versión del teléfono o de la PC. La PC debe permanecer encendida y Examinator abierto; fuera de la red, los cambios se quedan en el teléfono hasta reconectar.

Para usar sin conexión archivos o materiales que solo existen en la PC, hace falta conectarse y sincronizarlos al menos una vez para descargarlos al teléfono. Sin esa transferencia inicial, Android solo puede mostrar contenido que ya se haya creado, importado o guardado localmente; no puede leer archivos de una PC que no está conectada.

Cada archivo puede medir hasta 50 MB y una sincronización inspecciona hasta 250 MB en total. Los archivos binarios se transfieren completos cuando cambian.

El servidor requiere una sesión de cuenta para sincronizar, además de la aprobación inicial del teléfono en la app. El lanzador anterior configura HTTPS; los demás modos de arranque antiguos pueden seguir usando HTTP. La app actual de Android bloquea el inicio de sesión y la sincronización por HTTP. Mantén el servidor en redes privadas de confianza: HTTPS no sustituye el aislamiento por cuenta ni protege un dispositivo comprometido. El backend corre en la PC, no dentro del APK.

## Sincronizar cambios web con Android

Después de modificar la interfaz, ejecuta `npm run android:sync` para compilarla y copiarla al proyecto nativo.
