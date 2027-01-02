package com.examinator.mobile;

/** Funciones nativas de whisper.cpp (ver src/main/cpp/transcripcion.cpp). */
final class MotorWhisper {
    private MotorWhisper() {}

    static void cargarLibreria() {
        System.loadLibrary("transcripcion");
    }

    static native long abrir(String modelo, String carpetaLibrerias);

    static native byte[] transcribir(long contexto, float[] audio, int muestras, String idioma, int hilos);

    static native int progreso();

    static native void cancelar(boolean valor);

    static native void cerrar(long contexto);
}
