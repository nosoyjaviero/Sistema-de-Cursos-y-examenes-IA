# Guía para redactar una propuesta de investigación sobre Examinator

> **Estado:** borrador para conversar con un asesor académico. No es un protocolo aprobado, una evaluación de eficacia ni una afirmación de novedad mundial.
>
> **Cómo usar este documento:** las secciones 1–14 presentan una propuesta preliminar y sus fundamentos; las secciones 15–16 explican cómo redactar cada apartado y qué falta verificar antes de presentarlo. No copies el borrador como si fuera un estudio ya aprobado o ejecutado. Sustituye las decisiones pendientes por decisiones acordadas con tu asesor y con la institución. Si tu universidad entrega una plantilla, sus requisitos y orden tienen prioridad.

## 1. Resumen

Examinator es una aplicación de estudio que combina creación y calificación de actividades, flashcards, seguimiento de errores, programación de repasos y uso móvil sin conexión con sincronización opcional con una PC. Es un sistema que puede estudiarse desde informática, tecnología educativa y ciencias del aprendizaje.

El software, por sí solo, no demuestra que la aplicación mejore el aprendizaje, que su algoritmo sea superior a otros ni que tenga un efecto neurocientífico. Esas son preguntas empíricas. Tampoco se ha establecido que Examinator sea única en el mundo: para sostener una afirmación de originalidad hace falta una búsqueda documentada de literatura y productos comparables.

La primera investigación recomendable es pequeña y controlada: comprobar si una modalidad de repaso espaciado de Examinator mejora la retención diferida frente a una condición de estudio activo con el mismo contenido y un tiempo comparable.

## 2. Qué hace la aplicación que podría estudiarse

La revisión del código y de la documentación del proyecto indica que Examinator ofrece:

- Flashcards con autoevaluación de dificultad («Lo olvidé», «Me costó», «Fácil»), historial de revisiones y próxima fecha de repaso.
- Prácticas y exámenes con preguntas de distintos tipos, calificación y seguimiento de respuestas correctas e incorrectas.
- Seguimiento de errores para programar nuevas oportunidades de recuperación.
- Elementos de sesión de estudio organizada, como prioridades y fases.
- Aplicación Android que puede guardar datos localmente y sincronizar con el servidor de una PC cuando hay conexión.
- Funciones de generación y evaluación asistidas por IA en algunos flujos.

### Algoritmos observados: no asumir que son uno solo

El código contiene distintos calendarios según el tipo de elemento y la actividad:

- En flashcards y notas, la función compartida `calcularProximaRevision` usa las valoraciones de dificultad. En términos generales, «Lo olvidé» programa un día y reinicia el contador; «Me costó» y «Fácil» aplican progresiones diferentes. Para flashcards, la progresión también cambia al llegar a intervalos largos.
- Al calificar una práctica completa, otro flujo usa el porcentaje: con 70 % o más aumenta la repetición y programa inicialmente 2 o 3 días, luego 5 o 7; por debajo del umbral vuelve a un día.
- El repaso de errores tiene reglas propias, que incluyen intervalos fijos y reinicio tras fallar.
- Hay campos de facilidad, intervalo, repeticiones e historial, pero su presencia no significa que cada función implemente exactamente el algoritmo canónico SM-2 ni que sus parámetros hayan sido validados experimentalmente.

Por eso, una propuesta debe decir exactamente **qué módulo, versión y regla** se evalúan. No conviene describir toda la app simplemente como «el algoritmo SM-2» sin especificar las diferencias.

## 3. ¿Es elegible para una investigación científica?

**Sí, como objeto tecnológico o intervención educativa que puede evaluarse.** La elegibilidad académica final depende de la pregunta, el diseño, la supervisión y la aprobación ética que correspondan.

Posibles áreas:

1. **Informática / interacción humano-computadora:** sincronización, usabilidad, accesibilidad, confiabilidad y uso sin conexión.
2. **Tecnología educativa / ciencias del aprendizaje:** adherencia, recuperación activa, distribución temporal y retención.
3. **Psicología cognitiva:** memoria y retención diferida, mediante pruebas conductuales bien controladas.
4. **Neurociencia:** solo si se trabaja con especialistas y se incorporan medidas y métodos neurocientíficos apropiados. La aplicación no mide actividad cerebral y sus resultados de uso no demuestran por sí solos mecanismos cerebrales.

La repetición espaciada y la práctica de recuperación tienen una literatura científica amplia. La posible contribución no debería plantearse como «inventé la repetición espaciada», sino como una pregunta comprobable sobre la combinación específica de funciones de Examinator, su implementación, su población o su contexto de uso.

## 4. Pregunta de investigación inicial

**Pregunta sugerida**

> En estudiantes adultos que estudian un mismo conjunto de contenidos, ¿usar las flashcards de Examinator con programación adaptativa del repaso produce una mejor retención diferida que estudiar el mismo contenido mediante sesiones de recuperación activa con intervalos no adaptativos, manteniendo comparable el tiempo de estudio?

Esta pregunta aísla el calendario adaptativo. Comparar «toda la app» con «no usar la app» podría mezclar el efecto del calendario con IA, calidad del contenido, tipo de pregunta, tiempo dedicado, interfaz, motivación y experiencia previa.

### Objetivo general

Evaluar preliminarmente el efecto de un calendario de repaso espaciado de Examinator sobre la retención diferida de contenidos, frente a una condición de comparación activa.

### Objetivos específicos

- Medir el rendimiento inicial y la retención en pruebas posteriores.
- Registrar exposición al contenido, repasos realizados, tiempo de uso y cumplimiento del calendario.
- Evaluar la usabilidad y los problemas operativos que puedan afectar el estudio.
- Describir las diferencias entre el calendario realmente ejecutado y el calendario previsto.

### Hipótesis inicial

> Los participantes asignados al calendario adaptativo tendrán una puntuación mayor en la prueba diferida que los participantes de la condición de comparación activa, después de controlar el rendimiento inicial.

La hipótesis es una predicción, no un resultado esperado garantizado.

## 5. Diseño piloto recomendado

Un **piloto aleatorizado de dos condiciones** puede ayudar a comprobar si el protocolo y el registro de datos funcionan antes de realizar un estudio confirmatorio.

| Elemento | Propuesta inicial |
|---|---|
| Participantes | Adultos voluntarios que estudien contenidos de una misma unidad. Empezar con adultos simplifica el primer protocolo; no sustituye la revisión ética. |
| Material | Un conjunto pequeño de contenidos educativos revisados por un docente o especialista. Igualar contenido y dificultad entre condiciones. |
| Condición A | Recuperación activa con el calendario adaptativo definido en la versión congelada de Examinator. |
| Condición B | Recuperación activa del mismo contenido, con un calendario fijo no adaptativo. |
| Asignación | Aleatoria, idealmente estratificada por una prueba inicial si el tamaño y el asesor estadístico lo permiten. |
| Duración | Definir un periodo breve de intervención y una prueba diferida, por ejemplo una o dos semanas después. Confirmar los plazos con la literatura y el asesor. |
| Comparabilidad | Usar los mismos materiales, tipos de preguntas, instrucciones y límites de tiempo. Registrar minutos y número de intentos en ambas condiciones. |
| Resultado primario | Porcentaje de respuestas correctas en una prueba diferida común, con preguntas equivalentes y revisión de contenido por especialistas. |
| Resultados secundarios | Prueba inmediata, cambio desde la línea base, tiempo de estudio, repasos completados, adherencia, abandono y usabilidad. |

El número de participantes **no debe escogerse por conveniencia ni inventarse en esta propuesta**. Debe justificarse mediante un cálculo de potencia basado en un efecto relevante, variabilidad esperada, nivel de significación y pérdidas previstas. Un piloto puede enfocarse en viabilidad y estimar parámetros; no necesariamente tendrá potencia para concluir eficacia.

### Alternativa exploratoria

Si todavía no es posible aleatorizar, comenzar con un estudio de factibilidad y usabilidad: reclutar un grupo pequeño, observar tareas, registrar errores, medir adherencia y mejorar el protocolo. Ese estudio sirve para preparar una evaluación posterior, pero no permite atribuir causalmente una mejora de aprendizaje a la app.

## 6. Variables y medición

### Variable independiente

- Condición de estudio: calendario adaptativo frente a calendario fijo.

### Variable dependiente primaria

- Retención diferida, medida como puntuación o proporción de respuestas correctas en una prueba común.

### Covariables y medidas secundarias

- Conocimiento inicial del tema.
- Puntuación inmediata posterior al aprendizaje.
- Tiempo dedicado y número de intentos.
- Número y puntualidad de repasos realizados.
- Experiencia previa con flashcards o repetición espaciada.
- Asistencia, abandono y problemas técnicos.
- Usabilidad percibida con un instrumento apropiado, manteniendo una traducción validada si se usa una escala en español.

Definir antes de recolectar datos qué cuenta como repaso, respuesta correcta, abandono y dato faltante. No cambiar esas definiciones después de observar qué condición obtuvo mejores resultados.

## 7. Procedimiento sugerido

1. **Congelar la versión:** anotar versión de la app, commit o paquete, sistema operativo, parámetros del calendario y configuración del servidor. No cambiar el algoritmo durante el estudio.
2. **Preparar el material:** revisar exactitud, cobertura, dificultad y equivalencia de las preguntas con docentes o especialistas.
3. **Diseñar las medidas:** preparar prueba inicial, práctica y prueba diferida; evitar que las pruebas sean simplemente las mismas flashcards copiadas sin control.
4. **Redactar el protocolo:** definir hipótesis, criterios de inclusión, asignación, calendario, resultados, análisis y exclusiones antes del reclutamiento.
5. **Solicitar revisión ética:** presentar el protocolo a la institución o comité correspondiente antes de reclutar o analizar datos de participantes.
6. **Hacer un piloto técnico:** comprobar que eventos, marcas de tiempo, cambios de dispositivo, modo sin conexión y sincronización se registren correctamente.
7. **Ejecutar el piloto:** obtener consentimiento, asignar condiciones, aplicar el mismo procedimiento y documentar desviaciones.
8. **Analizar y reportar:** describir participantes, datos faltantes, cumplimiento, limitaciones y resultados, incluidos los resultados nulos.
9. **Planear el estudio confirmatorio:** revisar el piloto con un asesor de aprendizaje, psicología o estadística antes de ampliar la muestra.

## 8. Análisis estadístico

El análisis debe definirse con un asesor estadístico antes de iniciar. Como punto de partida:

- Comparar la puntuación diferida entre condiciones y ajustar por conocimiento inicial si el diseño lo justifica.
- Reportar tamaños de efecto e intervalos de confianza, no solamente valores *p*.
- Si se analizan respuestas individuales repetidas, considerar modelos que contemplen la dependencia por participante y por pregunta.
- Reportar adherencia, exclusiones y datos faltantes por condición.
- Separar análisis confirmatorios preespecificados de análisis exploratorios.

La elección final del modelo depende del diseño, distribución de puntuaciones y número de participantes; esta propuesta no fija una prueba estadística sin esos datos.

## 9. Ética, privacidad y seguridad

- Obtener consentimiento informado y explicar que participar es voluntario, que se puede abandonar y que la participación no afecta calificaciones.
- Si se incluyen menores, consultar primero al comité institucional: pueden requerirse permisos de tutores y asentimiento del menor, además de protecciones adicionales.
- Recolectar solo los datos necesarios; separar identidad de los registros de estudio mediante códigos y restringir el acceso.
- Definir cuánto tiempo se guardan los datos, quién puede verlos y cómo se eliminan.
- No subir información identificable a servicios de IA ni a sistemas externos sin autorización, evaluación de privacidad y aprobación ética.
- Probar en cuentas y dispositivos de estudio, sin datos personales reales innecesarios. La documentación de la aplicación advierte que el servidor actual no incorpora autenticación; no debe exponerse a redes públicas ni tratarse como una plataforma de investigación segura sin una revisión y medidas adicionales.
- Cumplir las políticas de la institución y la normativa de protección de datos aplicable en el país donde se realice el estudio.

## 10. Cómo abordar la afirmación de originalidad

No presentar Examinator como «única en el mundo» todavía. Para investigar novedad:

1. Definir qué se considera comparable: app, algoritmo, combinación de IA y repaso, modo sin conexión, seguimiento de errores, público o flujo completo.
2. Buscar en bases académicas y catálogos de software con términos en español e inglés, por ejemplo *spaced repetition*, *adaptive retrieval practice*, *flashcard scheduling*, *AI-generated practice* y *offline learning app*.
3. Registrar bases consultadas, fecha, consultas, criterios de inclusión y productos/artículos comparados.
4. Comparar funciones específicas y publicar una tabla de diferencias, evitando concluir unicidad a partir de una búsqueda informal.
5. Formular una contribución delimitada, por ejemplo: evaluación en una población/contexto específico, calendario personalizado concreto, integración offline-PC o proceso de estudio combinado.

La novedad tecnológica y la eficacia educativa son afirmaciones diferentes y requieren evidencia diferente.

## 11. Relación con neurociencia

Un estudio de retención con pruebas conductuales puede contribuir a psicología cognitiva o ciencias del aprendizaje. **No es suficiente para afirmar que se midió el cerebro, la consolidación neural o la neuroplasticidad.**

Si el objetivo futuro fuera neurocientífico, convendría colaborar con un laboratorio y formular una hipótesis neurocientífica separada, con método, medidas, tamaño de muestra y revisión ética apropiados. No añadir EEG u otra medición solo para llamar «neurociencia» al estudio; debe responder una pregunta necesaria y técnicamente defendible.

## 12. Plan de inicio en seis pasos

1. Buscar un asesor de tecnología educativa, psicología cognitiva o ciencias del aprendizaje; añadir asesoría estadística.
2. Elegir un solo módulo para evaluar primero: se recomienda comenzar con flashcards, no con todos los componentes a la vez.
3. Hacer una revisión bibliográfica sobre práctica de recuperación, práctica distribuida y calendario adaptativo.
4. Congelar el algoritmo y redactar un protocolo piloto con la pregunta y las variables de esta propuesta.
5. Consultar el proceso de ética y privacidad de la institución **antes** de reclutar o recoger datos.
6. Ejecutar un piloto de factibilidad y, con esos resultados, calcular y diseñar el estudio confirmatorio.

## 13. Referencias iniciales

Estas referencias son un punto de partida para la búsqueda bibliográfica; no sustituyen una revisión sistemática ni una lectura crítica de los artículos:

- Cepeda, N. J., Pashler, H., Vul, E., Wixted, J. T., & Rohrer, D. (2006). *Distributed practice in verbal recall tasks: A review and quantitative synthesis*. **Psychological Bulletin, 132**(3), 354–380. [https://doi.org/10.1037/0033-2909.132.3.354](https://doi.org/10.1037/0033-2909.132.3.354)
- Roediger, H. L., III, & Karpicke, J. D. (2006). *Test-enhanced learning: Taking memory tests improves long-term retention*. **Psychological Science, 17**(3), 249–255. [https://doi.org/10.1111/j.1467-9280.2006.01693.x](https://doi.org/10.1111/j.1467-9280.2006.01693.x)
- Dunlosky, J., Rawson, K. A., Marsh, E. J., Nathan, M. J., & Willingham, D. T. (2013). *Improving students’ learning with effective learning techniques: Promising directions from cognitive and educational psychology*. **Psychological Science in the Public Interest, 14**(1), 4–58. [https://doi.org/10.1111/j.1539-6053.2013.01012.x](https://doi.org/10.1111/j.1539-6053.2013.01012.x)
- Karpicke, J. D., & Roediger, H. L. (2008). *The critical importance of retrieval for learning*. **Science, 319**(5865), 966–968. [https://doi.org/10.1126/science.1152408](https://doi.org/10.1126/science.1152408)

## 14. Archivos del proyecto revisados

- [App.jsx](./examinator-web/src/App.jsx): programación de repasos, valoración de flashcards, actualización de prácticas y seguimiento de errores.
- [api_server.py](./api_server.py): normalización de campos de repetición y persistencia de datos.
- [README de la app web y Android](./examinator-web/README.md): funcionamiento local, sincronización y advertencia de autenticación del servidor.
- [Normalización de repetición espaciada](./labs/NORMALIZACION_SPACED_REPETITION.md): documentación técnica del esquema de datos.
- [Sesión de estudio](./labs/calendario/FLUJO_SESION_ESTUDIO.md): descripción del flujo de estudio; sus afirmaciones pedagógicas deben tratarse como documentación del producto, no como evidencia científica.

## 15. Guía exacta para redactar cada punto

Usa estas instrucciones junto con el borrador de las secciones 1–14. En toda la propuesta, separa con claridad **lo que el sistema hace**, **lo que la literatura ya encontró**, **lo que tú propones medir** y **lo que todavía no sabes**. No escribas resultados en futuro como si fueran conclusiones. No inventes tamaño de muestra, aprobación ética, validación de instrumentos ni citas.

### 1. Resumen

- **Qué escribir:** una síntesis autónoma del problema, la brecha concreta, la pregunta u objetivo, la población, la comparación, el resultado principal y el diseño previsto.
- **No puede faltar:** qué se comparará, con quién, qué se medirá y en qué momento. El lector debe entender la investigación sin leer el resto.
- **Cómo hacerlo:** redacta primero el protocolo y escribe el resumen al final. Usa aproximadamente 150–250 palabras solo si no existe un límite institucional; manda el formato de tu programa.
- **Evita:** describir todas las funciones de la app, afirmar que funciona o que es novedosa, presentar resultados inexistentes o usar afirmaciones generales como «la tecnología mejora la educación».
- **Plantilla:** «Este estudio evaluará [intervención específica] frente a [comparación] en [población/contexto]. Se medirá [resultado principal] en [momento]. Se propone [diseño]. Los hallazgos permitirán estimar [contribución delimitada], sin asumir de antemano que la intervención será superior».

### 2. Qué hace la aplicación que podría estudiarse

- **Qué escribir:** solo las funciones relevantes para la pregunta y cómo opera, con referencia a la versión que se pretende evaluar.
- **No puede faltar:** módulo estudiado, plataforma, versión o commit, reglas exactas del calendario, forma de registrar respuestas y diferencias frente a otros módulos. Comprueba que cada descripción coincide con el código y la documentación vigentes.
- **Cómo hacerlo:** explica primero el flujo del participante (qué ve, qué hace y qué registra el sistema); después describe la regla que determina el repaso. Distingue funciones implementadas de funciones planeadas.
- **Evita:** llamar «SM-2» al sistema completo si no es idéntico al algoritmo canónico; presentar documentación del producto como evidencia de aprendizaje; mezclar IA, sincronización y flashcards si no forman parte de la intervención.

### 3. Elegibilidad como investigación científica

- **Qué escribir:** por qué la pregunta puede estudiarse con métodos de un campo concreto (por ejemplo, tecnología educativa o psicología cognitiva) y cuál sería la contribución académica.
- **No puede faltar:** disciplina principal, fenómeno medible y límites de lo que el proyecto permitirá concluir.
- **Cómo hacerlo:** formula la contribución como una pregunta de investigación y enlázala con antecedentes citados. Elige un campo principal; menciona otros solo si aportan métodos o conceptos necesarios.
- **Evita:** decir que una app «es ciencia» por existir, prometer un avance neurocientífico sin mediciones adecuadas o alegar que no hay trabajos previos sin una búsqueda documentada.

### 4. Pregunta, objetivos e hipótesis

- **Qué escribir:** una pregunta delimitada; un objetivo general; objetivos específicos observables; y una hipótesis solo si el diseño permite contrastarla.
- **No puede faltar:** población, intervención, comparación, resultado principal y plazo de medición. En la pregunta actual, aclara qué significa «calendario adaptativo» y qué calendario fijo servirá de comparación.
- **Cómo hacerlo:** comprueba que cada objetivo corresponde a una medición o tarea del procedimiento. Usa verbos verificables: evaluar, comparar, estimar, describir o determinar. La hipótesis debe predecir una diferencia medible y ser coherente con la pregunta.
- **Evita:** objetivos vagos («demostrar que la app es buena»), varias preguntas en una sola, objetivos no medidos, hipótesis presentada como hecho o lenguaje causal si el diseño no permite inferir causalidad.

### 5. Diseño del estudio

- **Qué escribir:** tipo de estudio, condiciones, población, criterios de inclusión/exclusión, reclutamiento, asignación, materiales, duración, comparación, control de sesgos y fundamento del tamaño de muestra.
- **No puede faltar:** qué cambia entre condiciones y qué se mantendrá igual; cómo se asignarán las personas; cuándo y cómo se harán las pruebas; quién revisará el contenido; y cómo se justificará la muestra con asesoría estadística.
- **Cómo hacerlo:** presenta una tabla por condición y un calendario de sesiones. Decide si el objetivo es un piloto de factibilidad o una prueba confirmatoria: un piloto pequeño no debe anunciarse como prueba definitiva de eficacia. Documenta cómo evitarás que los grupos compartan materiales o calendarios.
- **Evita:** escoger una muestra solo porque es fácil de reclutar, inventar un cálculo de potencia, cambiar el algoritmo durante el estudio o describir como aleatorizado un estudio que no asigna participantes al azar.

### 6. Variables y medición

- **Qué escribir:** variable independiente, resultado primario, resultados secundarios, covariables y definición operacional de cada una.
- **No puede faltar:** escala/unidad, instrumento o regla de cálculo, momento de medición, fuente del dato y manejo de respuestas incompletas. Define antes qué cuenta como respuesta correcta, repaso completado, adherencia, abandono y dato faltante.
- **Cómo hacerlo:** crea una tabla «variable / definición operacional / instrumento o fuente / momento / tipo de dato». Elige un único resultado primario y explica por qué responde a la pregunta. Usa instrumentos validados cuando corresponda y cita la versión lingüística que aplicarás.
- **Evita:** cambiar el resultado principal después de ver los datos, tratar minutos de uso como aprendizaje, usar una escala sin comprobar su validez o enumerar métricas que luego no se recogerán.

### 7. Procedimiento

- **Qué escribir:** el paso a paso en el orden en que lo vivirá cada participante, desde la invitación hasta el cierre y almacenamiento de datos.
- **No puede faltar:** consentimiento y autorización ética previos, evaluación inicial, instrucciones, asignación, sesiones, pruebas, registro de incidencias y cierre. Incluye la versión congelada de la app y cómo comprobarás el registro y sincronización.
- **Cómo hacerlo:** redacta pasos reproducibles con quién hace qué, cuándo, dónde y con qué material. Define de antemano cómo registrar desviaciones del protocolo y problemas técnicos.
- **Evita:** reclutar o recoger datos antes de la aprobación requerida, omitir lo que ocurre si falla la sincronización o confiar en que el servidor registra eventos sin haberlo probado.

### 8. Análisis estadístico

- **Qué escribir:** cómo se limpiarán y describirán los datos y cómo se responderá a cada objetivo, incluida la comparación principal.
- **No puede faltar:** análisis primario preespecificado, covariables justificadas, medida del efecto e intervalos de confianza, tratamiento de datos faltantes, exclusiones y análisis exploratorios separados.
- **Cómo hacerlo:** acuerda el plan con asesoría estadística antes de recoger datos; indica el modelo solo cuando el diseño y los datos esperados lo justifiquen. Si hay observaciones repetidas por persona o pregunta, ten en cuenta esa dependencia.
- **Evita:** escoger pruebas después de probar muchas opciones, depender solo de valores *p*, eliminar casos sin una regla previa o afirmar eficacia por una diferencia descriptiva en un piloto.

### 9. Ética, privacidad y seguridad

- **Qué escribir:** riesgos y beneficios, consentimiento, voluntariedad, población, privacidad, seguridad, tratamiento de datos y aprobaciones necesarias.
- **No puede faltar:** datos exactos que se recogerán, finalidad, quién tendrá acceso, dónde y cuánto tiempo se guardarán, cómo se codificarán y eliminarán, y qué servicios externos o funciones de IA intervienen.
- **Cómo hacerlo:** consulta el comité o instancia institucional antes de reclutar. Describe medidas reales, no deseadas: prueba el flujo de datos y confirma si la app y su servidor son aptos para el uso previsto. Si se incluyen menores, detalla las autorizaciones y salvaguardas que indique el comité.
- **Evita:** subir identificadores a IA o servicios externos sin aprobación; prometer anonimato si existe una clave que permite reidentificar; usar un servidor sin autenticación en una red pública; asumir que el consentimiento reemplaza la revisión ética.

### 10. Originalidad y revisión de antecedentes

- **Qué escribir:** qué se conoce, qué aspecto específico sigue sin resolverse y cómo la investigación propuesta lo abordará.
- **No puede faltar:** bases consultadas, fecha de búsqueda, términos en ambos idiomas, criterios de selección y comparación de trabajos o productos pertinentes.
- **Cómo hacerlo:** registra las búsquedas y selecciona fuentes académicas y productos comparables con criterios explícitos. Resume resultados en una tabla (autor/año, población, método, hallazgo, limitación y relación con tu estudio). Cita las fuentes en el texto.
- **Evita:** «no existe nada igual», «primera app del mundo» o confundir que una función sea distinta con que sea eficaz. La originalidad requiere una búsqueda reproducible; la eficacia requiere datos del estudio.

### 11. Relación con neurociencia

- **Qué escribir:** incluye este apartado solo si la pregunta y los métodos tienen una relación neurocientífica real; de otro modo, delimita que el estudio es conductual/educativo.
- **No puede faltar si se mantiene:** hipótesis neurocientífica, medida apropiada, fundamento, equipo especialista, procedimiento y revisión ética específica.
- **Cómo hacerlo:** explica qué mecanismo se pondría a prueba y por qué la medida propuesta permite observarlo. Si no se medirá actividad cerebral ni un mecanismo neural, presenta retención como resultado conductual.
- **Evita:** usar «neuroplasticidad», «consolidación neural» o «cerebro» como sinónimos de una mejora en una prueba; añadir EEG u otra medición como adorno.

### 12. Plan de inicio

- **Qué escribir:** tareas concretas que llevan desde el borrador hasta un piloto aprobado y, posteriormente, a un estudio confirmatorio.
- **No puede faltar:** responsable, producto verificable y dependencia de cada tarea (por ejemplo, aprobación ética antes del reclutamiento).
- **Cómo hacerlo:** convierte los seis pasos propuestos en una tabla con tarea, responsable, entregable, dependencia y fecha estimada. Ajusta fechas con el asesor y los plazos institucionales.
- **Evita:** presentar un calendario tentativo como compromiso aprobado o programar reclutamiento antes de completar las revisiones requeridas.

### 13. Referencias

- **Qué escribir:** lista de todas las fuentes citadas en el cuerpo del documento, en el estilo requerido por la institución.
- **No puede faltar:** datos bibliográficos completos y DOI o URL verificable cuando exista; toda referencia listada debe citarse en el texto y toda cita en el texto debe aparecer en la lista.
- **Cómo hacerlo:** verifica cada referencia contra la publicación original; prioriza revisiones y estudios primarios pertinentes. Añade publicaciones recientes y trabajos sobre herramientas comparables encontrados en la búsqueda.
- **Evita:** copiar referencias sin leerlas, citar páginas comerciales como prueba de eficacia, dejar enlaces no comprobados o conservar un listado inicial que no se usa en la argumentación.

### 14. Archivos del proyecto revisados

- **Qué escribir:** trazabilidad de las afirmaciones sobre la implementación: archivos, versiones y partes del sistema que se inspeccionaron.
- **No puede faltar:** fecha o commit de la revisión y una referencia verificable para la versión evaluada.
- **Cómo hacerlo:** utiliza esta sección como registro técnico o apéndice. En el cuerpo académico describe el sistema con suficiente detalle para reproducir la intervención y cita documentación pública o materiales anexos cuando corresponda.
- **Evita:** tratar el código fuente como bibliografía científica, dejar rutas locales que un evaluador no puede abrir o afirmar que esos archivos prueban un efecto educativo.

## 16. Qué falta antes de presentar la propuesta

El borrador **todavía no es una propuesta institucional completa**. Antes de entregarlo, revisa esta lista con tu asesor y con las normas de tu carrera:

- [ ] **Portada y título delimitado:** institución, programa, autoría, asesor y fecha según plantilla. El título debe identificar población, intervención o fenómeno y resultado/contexto, sin prometer eficacia. Ejemplo provisional: «Efecto de un calendario adaptativo de flashcards en la retención diferida de contenidos en estudiantes adultos: estudio piloto».
- [ ] **Planteamiento del problema:** describe el contexto respaldado por fuentes, el problema concreto y sus consecuencias; termina en una brecha de conocimiento que pueda investigarse. No lo sustituyas por una lista de funciones de Examinator.
- [ ] **Justificación:** explica por qué vale la pena el estudio para la población, el campo y la práctica; distingue importancia potencial de beneficios demostrados.
- [ ] **Antecedentes y marco conceptual:** integra literatura sobre práctica de recuperación, práctica distribuida y calendarios adaptativos; compara hallazgos, métodos y limitaciones, no solo resumas artículos uno por uno. Cierra mostrando cómo deriva de ahí tu pregunta.
- [ ] **Delimitación y definiciones:** fija población, contenido, módulo, versión, lugar, periodo, conceptos y exclusiones. Define «retención diferida», «calendario adaptativo» y «adherencia» en términos medibles.
- [ ] **Método completo:** concreta reclutamiento, criterios, muestra justificada, aleatorización si aplica, condiciones, materiales, instrumentos, procedimiento y control de sesgos. No rellenes decisiones pendientes con cifras inventadas.
- [ ] **Plan de análisis y gestión de datos:** acordar antes de iniciar el estudio el análisis, las reglas de exclusión, datos faltantes, almacenamiento, acceso y eliminación.
- [ ] **Viabilidad y recursos:** confirma acceso a participantes, revisión experta del material, dispositivos, soporte técnico, tiempo y presupuesto si la plantilla lo pide.
- [ ] **Cronograma y entregables:** asigna periodos realistas para revisión bibliográfica, diseño, aprobación, piloto técnico, recolección, análisis y redacción. La aprobación ética debe preceder a las actividades con participantes.
- [ ] **Riesgos y limitaciones:** anticipa abandono, diferencias de conocimiento, efecto de novedad, contaminación entre condiciones, fallas técnicas y generalización limitada; explica cómo reducirlos o reportarlos.
- [ ] **Citas dentro del texto y formato:** emplea el estilo requerido (por ejemplo, APA si la institución lo exige), comprueba correspondencia entre citas y referencias y verifica que no haya afirmaciones empíricas sin fuente.
- [ ] **Anexos según corresponda:** instrumentos, materiales de estudio, instrucciones, consentimiento, protocolo de datos y plan de análisis; somételos también a revisión cuando corresponda.

### Orden práctico para terminar el documento

1. Obtén la plantilla y los criterios de evaluación de tu institución; reorganiza estas secciones para ajustarte a ellos.
2. Reúnete con un asesor de investigación y uno de estadística para cerrar la pregunta, el diseño, la comparación y el resultado primario.
3. Completa la revisión bibliográfica y redacta el problema, los antecedentes y la justificación con citas verificadas.
4. Congela la versión del módulo que se estudiará; documenta el algoritmo y prueba qué datos realmente registra.
5. Especifica variables, instrumentos, procedimiento, análisis, privacidad y tamaño de muestra con asesoría.
6. Prepara protocolo y anexos; solicita revisión ética institucional antes de reclutar o recoger datos.
7. Corrige el resumen al final, verifica formato y referencias, y elimina o mueve al apéndice las notas internas del proyecto que no deban formar parte de la propuesta formal.
