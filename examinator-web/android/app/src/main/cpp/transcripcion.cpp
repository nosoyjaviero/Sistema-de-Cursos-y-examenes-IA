// Puente JNI con whisper.cpp. Solo un hilo transcribe a la vez.
#include <jni.h>
#include <atomic>
#include <string>

#include "ggml-backend.h"
#include "whisper.h"

static std::atomic<int> progreso{0};
static std::atomic<bool> cancelar{false};

#define JNI(nombre) Java_com_examinator_mobile_MotorWhisper_##nombre

extern "C" JNIEXPORT jlong JNICALL JNI(abrir)(JNIEnv *env, jclass, jstring modelo, jstring librerias) {
    static bool cargados = false;
    if (!cargados) {
#ifdef GGML_BACKEND_DL
        const char *carpeta = env->GetStringUTFChars(librerias, nullptr);
        ggml_backend_load_all_from_path(carpeta);
        env->ReleaseStringUTFChars(librerias, carpeta);
#endif
        cargados = true;
    }
    if (ggml_backend_dev_count() == 0) return 0;
    const char *ruta = env->GetStringUTFChars(modelo, nullptr);
    whisper_context_params parametros = whisper_context_default_params();
    parametros.use_gpu = false;
    whisper_context *contexto = whisper_init_from_file_with_params(ruta, parametros);
    env->ReleaseStringUTFChars(modelo, ruta);
    return reinterpret_cast<jlong>(contexto);
}

// Devuelve bytes UTF-8: NewStringUTF aborta con caracteres de 4 bytes o cortados.
extern "C" JNIEXPORT jbyteArray JNICALL JNI(transcribir)(
        JNIEnv *env, jclass, jlong puntero, jfloatArray audio, jint muestras, jstring idioma, jint hilos) {
    auto *contexto = reinterpret_cast<whisper_context *>(puntero);
    const char *codigo = env->GetStringUTFChars(idioma, nullptr);
    progreso = 0;

    whisper_full_params p = whisper_full_default_params(WHISPER_SAMPLING_GREEDY);
    p.language = codigo;
    p.n_threads = hilos;
    p.no_context = true;
    p.print_progress = false;
    p.print_realtime = false;
    p.print_timestamps = false;
    p.progress_callback = [](whisper_context *, whisper_state *, int avance, void *) { progreso = avance; };
    p.abort_callback = [](void *) { return cancelar.load(); };

    jfloat *datos = env->GetFloatArrayElements(audio, nullptr);
    int resultado = whisper_full(contexto, p, datos, muestras);
    env->ReleaseFloatArrayElements(audio, datos, JNI_ABORT);
    env->ReleaseStringUTFChars(idioma, codigo);
    if (resultado != 0) return nullptr;

    std::string texto;
    for (int i = 0; i < whisper_full_n_segments(contexto); ++i) {
        std::string linea = whisper_full_get_segment_text(contexto, i);
        size_t inicio = linea.find_first_not_of(' ');
        if (inicio != std::string::npos) texto += linea.substr(inicio) + "\n";
    }
    jbyteArray salida = env->NewByteArray(static_cast<jsize>(texto.size()));
    env->SetByteArrayRegion(salida, 0, static_cast<jsize>(texto.size()),
                            reinterpret_cast<const jbyte *>(texto.data()));
    return salida;
}

extern "C" JNIEXPORT jint JNICALL JNI(progreso)(JNIEnv *, jclass) {
    return progreso;
}

extern "C" JNIEXPORT void JNICALL JNI(cancelar)(JNIEnv *, jclass, jboolean valor) {
    cancelar = valor;
}

extern "C" JNIEXPORT void JNICALL JNI(cerrar)(JNIEnv *, jclass, jlong puntero) {
    whisper_free(reinterpret_cast<whisper_context *>(puntero));
}
