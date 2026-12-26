# Examinator

La app Android empaqueta la misma interfaz React que Examinator para PC. Exámenes, prácticas, notas, flashcards, carpetas y archivos compatibles se guardan localmente en el teléfono y se pueden usar sin conexión. Cuando Examinator está abierto en una PC de la misma red Wi-Fi, el teléfono la detecta y sincroniza automáticamente después de una aprobación inicial en la PC. También se puede iniciar la sincronización manualmente.

## Temporizador por ejercicio

En el panel de práctica con preguntas en pantalla, cada ejercicio tiene su cronómetro y temporizador independientes; pulsa **Iniciar** para activar el cronómetro y así los demás no avanzan en segundo plano. En los repasos de aciertos y errores el cronómetro empieza al abrir cada ejercicio. Para usar el límite, elige una duración de 1 a 180 minutos y pulsa **Iniciar**. Puedes pausar o reiniciar ambos relojes. Al llegar a cero aparece un aviso dentro de la interfaz; no envía la respuesta ni avanza automáticamente. Los temporizadores están en la interfaz compartida de PC y Android.

La función está en la interfaz compartida de PC y Android. Para incluir los cambios en el proyecto Android y generar un APK actualizado, ejecuta `npm run android:sync` y luego compílalo desde Android Studio.

## Calificación de preguntas de opción múltiple

Las preguntas MCQ que incluyen `respuesta_correcta` en el JSON se pueden calificar individualmente desde cada ejercicio. La respuesta se compara con esa clave sin generar un JSON adicional; al cambiar la selección, se borra el resultado individual para permitir calificar de nuevo. Si toda la práctica o el examen contiene MCQ con claves válidas, **Calificar práctica** o **Calificar examen** evalúa todas las preguntas localmente, incluso sin conexión; las preguntas sin responder reciben cero puntos. El resultado se guarda para los repasos y muestra todas las opciones, marcando en verde la correcta y en rojo la respuesta incorrecta seleccionada. También está disponible **Calificar con IA** para copiar las instrucciones a ChatGPT o DeepSeek e importar su JSON.

## Búsqueda en cada sección

En Mis Cursos, Exámenes, Prácticas, Notas y Flashcards puedes buscar desde la carpeta abierta y sus subcarpetas. Los resultados aparecen mientras escribes; al seleccionarlos se abre su carpeta y, si corresponde, el elemento. La búsqueda incluye nombres de carpetas y el contenido de los elementos de la sección, incluidos los bloques de notas y preguntas. En Mis Cursos busca el contenido de archivos de texto compatibles y el nombre de los archivos binarios, pero no el contenido de PDF u otros binarios. Sin conexión busca únicamente datos y archivos guardados o sincronizados en el teléfono.

Al mover una nota, usa **Ir a la raíz** o **Carpeta anterior** y selecciona las subcarpetas para navegar hasta el destino. También puedes escribir una ruta nueva. En la PC la nota se guarda en el destino antes de quitarla del origen; si ocurre un error se informa y se conserva la nota original.

## Usar la IA de la PC desde Android

Sincroniza primero con una PC autorizada. El chat y la calificación que necesita IA usan el modelo de esa PC mientras esté disponible; en Configuración puedes comprobar si hay un modelo activo. Las consultas y el chat se envían a la PC por la red local sin cifrar. La descarga de modelos y la búsqueda por embeddings en el teléfono todavía no están integradas.

## Calificación individual de ejercicios Cloze

Las preguntas `cloze` y `reading_cloze` que incluyan sus claves en `metadata.answers`, `metadata.respuestas` o `respuestas_correctas` muestran **Calificar esta pregunta**. La app compara cada hueco localmente, muestra qué respuestas acertaste, cuáles fallaste y la respuesta aceptada, y asigna crédito parcial según el número de huecos correctos. No envía la respuesta a ChatGPT ni requiere pegar un JSON de evaluación. Si editas cualquier hueco después de calificar, el resultado se limpia y puedes volver a calificar.

Las preguntas de **Verdadero/Falso** con una clave en `respuesta_correcta`, `respuesta_esperada` o `es_verdadero` (incluyendo `metadata.es_verdadero`) también se pueden calificar individualmente en la práctica sin ChatGPT. La clave acepta valores V/F, Verdadero/Falso y true/false; editar la respuesta limpia el resultado para volver a calificar.

En los repasos de aciertos y errores, cada pregunta muestra en rojo cuántas veces fallaste antes y las respuestas incorrectas que quedaron registradas en su historial. Si una práctica antigua conserva el contador pero no la respuesta de cada fallo, la interfaz indica que esos intentos no tienen respuesta guardada.

En preguntas Cloze, cada espacio se colorea individualmente en verde si la respuesta es aceptada y en rojo si no lo es; se muestra la respuesta correcta junto al espacio fallido. Esto aplica al calificar en la práctica, revisar sus resultados y repasar aciertos o errores, y admite variantes de respuesta guardadas en el JSON. Las respuestas antiguas guardadas como una lista separada por comas se vuelven a distribuir entre los huecos cuando la cantidad coincide. Si el número de huecos visibles no coincide con la cantidad de respuestas de la clave, la interfaz conserva y muestra cada respuesta en su posición, pero no la colorea ni la califica con una clave potencialmente desordenada; indica cuántos huecos y respuestas difieren. Las respuestas de una práctica se guardan automáticamente en el almacenamiento local mientras escribes y se recuperan al reanudarla, incluso si la aplicación o ventana se cerró inesperadamente. Al completar o reiniciar una práctica se limpia ese borrador.

## Ejercicios propios con foto y LaTeX

El botón fijo **Guardar ejercicio** está debajo del flujo de transcripción y calificación. Crea un archivo individual `practica_*.json` en la carpeta del curso seleccionada. Si pegaste y mostraste la evaluación antes de guardarlo, también guarda tu respuesta y nota: los errores quedan disponibles en el repaso de errores y los aciertos se programan para repaso. Al abrir el resultado desde la pestaña **Prácticas**, se muestran en LaTeX la respuesta esperada, los errores y el procedimiento anotado de la evaluación. Al pegar transcripciones o evaluaciones, el lector también recupera comandos LaTeX y comillas dobles de JSON mal escapados; para evitar ambigüedades, el formato recomendado sigue siendo JSON válido, con barras invertidas y comillas internas escapadas.

El desplegable para escribir una corrección LaTeX en los repasos aparece solo en ejercicios que declaran explícitamente LaTeX mediante `latex`, `requiere_latex`, `usa_latex`, `pregunta_latex` o `enunciado_latex`. Tener únicamente una respuesta esperada en formato LaTeX no activa ese editor en una pregunta normal.

## Preparar el APK

Requisitos: Node.js/npm, Android Studio y Android SDK instalados.

```powershell
npm install
npm run android:sync
npm run android:open
```

En Android Studio, usa **Build > Build Bundle(s) / APK(s) > Build APK(s)**. El APK de depuración se genera en `android/app/build/outputs/apk/debug/app-debug.apk`.

## Sincronización automática entre Android y PC

**Cuentas familiares:** Android separa los datos locales de sincronización y los borradores de prácticas por cuenta. Las sesiones sobreviven a los reinicios del servidor y caducan a los 30 días. Si ya tenías una sesión iniciada antes de esta actualización, ciérrala y vuelve a entrar para activar esa separación.

En Configuración de la PC puedes crear la cuenta `javier` con tu propia contraseña y elegir **Copiar datos de esta PC**. La copia conserva los originales de `extracciones`, no sobrescribe archivos distintos y se puede repetir; si encuentra un conflicto, lo informa. En el primer inicio de sesión de Javier en Android también se copian sus datos locales anteriores sin borrar los originales. Las copias se hacen solo al utilizar esas opciones, no durante la actualización.

La integración familiar **aún no está completa**: la interfaz normal de PC sigue mostrando los datos compartidos, no los datos privados de la cuenta; los datos sincronizados de las cuentas están por ahora en `datos_persistentes/users/<usuario>/extracciones`, fuera de `extracciones`. Algunos resultados antiguos en carpetas internas tampoco se transfieren todavía. No dependas de esta función como única copia de seguridad ni para aislar información confidencial.

El modo local no requiere conexión. Para sincronizar, conecta ambos dispositivos a la misma red Wi-Fi privada e inicia Examinator en la PC:

1. En Windows, ejecuta `iniciar_servidor_android.bat` desde la carpeta del proyecto. Mantén abierta la ventana del servidor.
2. Abre Examinator en el teléfono. Android buscará el servidor automáticamente; no hace falta escribir la IP.
3. La primera vez, confirma en la PC que permites sincronizar con el teléfono detectado. Si Windows solicita permiso de red, permite el acceso solo en redes privadas.
4. Después del emparejamiento, la app sincroniza al encontrar la PC, al abrirse y cada minuto mientras esté disponible. **Sincronizar ahora** y la dirección manual siguen disponibles en Configuración.

La sincronización incluye las cuatro categorías (exámenes, prácticas, flashcards y notas), carpetas vacías y documentos compatibles. Los cambios hechos en un solo dispositivo se aplican al otro; si ambos modificaron o eliminaron la misma carpeta o elemento, se conservan los datos locales y la app permite elegir la versión del teléfono o de la PC. La PC debe permanecer encendida y Examinator abierto; fuera de la red, los cambios se quedan en el teléfono hasta reconectar.

Para usar sin conexión archivos o materiales que solo existen en la PC, hace falta conectarse y sincronizarlos al menos una vez para descargarlos al teléfono. Sin esa transferencia inicial, Android solo puede mostrar contenido que ya se haya creado, importado o guardado localmente; no puede leer archivos de una PC que no está conectada.

Cada archivo puede medir hasta 50 MB y una sincronización inspecciona hasta 250 MB en total. Los archivos binarios se transfieren completos cuando cambian.

El servidor requiere aprobación para emparejar teléfonos y protege los endpoints de sincronización con un token por dispositivo. Úsalo solo en redes privadas de confianza; la conexión local no está cifrada. El backend corre en la PC, no dentro del APK.

## Sincronizar cambios web con Android

Después de modificar la interfaz, ejecuta `npm run android:sync` para compilarla y copiarla al proyecto nativo.
