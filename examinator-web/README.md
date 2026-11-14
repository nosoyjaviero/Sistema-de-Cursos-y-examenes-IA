# Examinator

La app Android empaqueta la misma interfaz React que Examinator para PC. Exámenes, prácticas, notas, flashcards, carpetas y archivos compatibles se guardan localmente en el teléfono y se pueden usar sin conexión. Si el servidor de la PC no responde, puedes seguir trabajando y la app volverá a intentar sincronizar cuando haya conexión.

## Preparar el APK

Requisitos: Node.js/npm, Android Studio y Android SDK instalados.

```powershell
npm install
npm run android:sync
npm run android:open
```

En Android Studio, usa **Build > Build Bundle(s) / APK(s) > Build APK(s)**. El APK de depuración se genera en `android/app/build/outputs/apk/debug/app-debug.apk`.

## Conectar el teléfono con la PC (opcional)

El modo local no requiere backend. Los archivos TXT y otros documentos guardados localmente se pueden abrir y editar; los PDF se conservan en el teléfono, pero su extracción de texto requiere el servidor. Para explorar archivos/carpetas guardados en la PC o usar funciones que dependen del servidor, mantén ambos dispositivos en la misma red Wi-Fi privada:

1. En la PC, inicia `..\iniciar_android.ps1` desde PowerShell. El script muestra las direcciones IPv4 detectadas. Acepta el permiso de red de Windows solo para redes privadas de confianza.
2. En Android, abre **Configuración**, escribe `http://<IP-DE-LA-PC>:8000`, prueba la conexión y guarda.
3. Pulsa **Sincronizar ahora** para la primera descarga. Después, la app sincroniza al abrirse, al recuperar la conexión y cada minuto mientras está visible. También puedes iniciar una sincronización manual desde Configuración.

La sincronización incluye las cuatro categorías (exámenes, prácticas, flashcards y notas), carpetas vacías y documentos compatibles. Los cambios hechos en un solo dispositivo se aplican al otro; si ambos modificaron o eliminaron la misma carpeta o elemento, se conservan los datos locales y la app permite elegir la versión del teléfono o de la PC. La PC debe permanecer encendida, con el backend activo y accesible por la misma red para sincronizar; fuera de ella, los cambios se quedan en el teléfono hasta reconectar.

Para usar sin conexión archivos o materiales que solo existen en la PC, hace falta conectarse y sincronizarlos al menos una vez para descargarlos al teléfono. Sin esa transferencia inicial, Android solo puede mostrar contenido que ya se haya creado, importado o guardado localmente; no puede leer archivos de una PC que no está conectada.

Cada archivo puede medir hasta 50 MB y una sincronización inspecciona hasta 250 MB en total. Los archivos binarios se transfieren completos cuando cambian.

El servidor existente no incorpora autenticación. No lo inicies para conexiones móviles en redes públicas o compartidas; `iniciar_android.ps1` lo expone en la red local. En PC, el servidor conserva su dirección local por defecto. El backend corre en la PC, no dentro del APK.

## Sincronizar cambios web con Android

Después de modificar la interfaz, ejecuta `npm run android:sync` para compilarla y copiarla al proyecto nativo.
