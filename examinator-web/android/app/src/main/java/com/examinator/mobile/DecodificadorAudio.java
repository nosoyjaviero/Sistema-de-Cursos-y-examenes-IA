package com.examinator.mobile;

import android.content.Context;
import android.media.AudioFormat;
import android.media.MediaCodec;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.net.Uri;

import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;

/** Lee la pista de audio de cualquier archivo que Android sepa decodificar, también videos. */
final class DecodificadorAudio {
    private static final String NO_COMPATIBLE =
        "Este teléfono no puede leer ese formato. Usa la opción «PC en la red».";

    interface Avance {
        /** Lanza una excepción para detener la lectura. */
        void posicion(int porcentaje) throws Exception;
    }

    private DecodificadorAudio() {}

    static void decodificar(Context context, Uri uri, BloquesAudio destino, Avance avance) throws Exception {
        MediaExtractor extractor = new MediaExtractor();
        MediaCodec codec = null;
        try {
            try {
                extractor.setDataSource(context, uri, null);
            } catch (IOException error) {
                throw new IOException(NO_COMPATIBLE, error);
            }
            MediaFormat entrada = null;
            String mime = "";
            for (int i = 0; i < extractor.getTrackCount() && entrada == null; i++) {
                MediaFormat formato = extractor.getTrackFormat(i);
                String tipo = formato.getString(MediaFormat.KEY_MIME);
                if (tipo != null && tipo.startsWith("audio/")) {
                    extractor.selectTrack(i);
                    entrada = formato;
                    mime = tipo;
                }
            }
            if (entrada == null) throw new IOException("El archivo no tiene audio. " + NO_COMPATIBLE);
            long duracion = entrada.containsKey(MediaFormat.KEY_DURATION)
                ? entrada.getLong(MediaFormat.KEY_DURATION) : 0;

            if (mime.equals("audio/raw")) {
                // WAV: las muestras ya vienen sin comprimir.
                ByteBuffer buffer = ByteBuffer.allocate(1 << 18);
                int leidos;
                while ((leidos = extractor.readSampleData(buffer, 0)) >= 0) {
                    buffer.position(0).limit(leidos);
                    escribir(buffer, entrada, destino);
                    if (duracion > 0) avance.posicion((int) (extractor.getSampleTime() * 100 / duracion));
                    extractor.advance();
                    buffer.clear();
                }
                return;
            }

            try {
                codec = MediaCodec.createDecoderByType(mime);
                codec.configure(entrada, null, null, 0);
            } catch (IOException | IllegalArgumentException error) {
                throw new IOException(NO_COMPATIBLE, error);
            }
            codec.start();
            MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
            MediaFormat salida = entrada;
            boolean finEntrada = false;
            long ultimoDato = System.currentTimeMillis();
            while (true) {
                if (!finEntrada) {
                    int indice = codec.dequeueInputBuffer(10000);
                    if (indice >= 0) {
                        int leidos = extractor.readSampleData(codec.getInputBuffer(indice), 0);
                        finEntrada = leidos < 0;
                        codec.queueInputBuffer(indice, 0, Math.max(leidos, 0),
                            finEntrada ? 0 : extractor.getSampleTime(),
                            finEntrada ? MediaCodec.BUFFER_FLAG_END_OF_STREAM : 0);
                        if (!finEntrada) extractor.advance();
                    }
                }
                int indice = codec.dequeueOutputBuffer(info, 10000);
                if (indice == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                    salida = codec.getOutputFormat();
                } else if (indice >= 0) {
                    ByteBuffer buffer = codec.getOutputBuffer(indice);
                    buffer.position(info.offset).limit(info.offset + info.size);
                    escribir(buffer, salida, destino);
                    codec.releaseOutputBuffer(indice, false);
                    if (duracion > 0) avance.posicion((int) (info.presentationTimeUs * 100 / duracion));
                    if ((info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) return;
                    ultimoDato = System.currentTimeMillis();
                } else if (System.currentTimeMillis() - ultimoDato > 30000) {
                    throw new IOException(NO_COMPATIBLE);
                }
            }
        } finally {
            if (codec != null) codec.release();
            extractor.release();
        }
    }

    /** Mezcla los canales a mono según el tipo de muestra. */
    private static void escribir(ByteBuffer buffer, MediaFormat formato, BloquesAudio destino) throws Exception {
        int canales = formato.getInteger(MediaFormat.KEY_CHANNEL_COUNT);
        destino.formato(formato.getInteger(MediaFormat.KEY_SAMPLE_RATE));
        int codificacion = formato.containsKey("pcm-encoding")
            ? formato.getInteger("pcm-encoding") : AudioFormat.ENCODING_PCM_16BIT;
        int ancho = codificacion == AudioFormat.ENCODING_PCM_8BIT ? 1
            : codificacion == AudioFormat.ENCODING_PCM_FLOAT
                || codificacion == AudioFormat.ENCODING_PCM_32BIT ? 4
            : codificacion == AudioFormat.ENCODING_PCM_24BIT_PACKED ? 3 : 2;
        buffer.order(ByteOrder.LITTLE_ENDIAN);
        while (buffer.remaining() >= ancho * canales) {
            float suma = 0;
            for (int canal = 0; canal < canales; canal++) {
                if (codificacion == AudioFormat.ENCODING_PCM_FLOAT) {
                    suma += buffer.getFloat();
                } else if (ancho == 4) {
                    suma += buffer.getInt() / 2147483648f;
                } else if (ancho == 3) {
                    int valor = (buffer.get() & 0xff) | (buffer.get() & 0xff) << 8 | buffer.get() << 16;
                    suma += valor / 8388608f;
                } else if (ancho == 1) {
                    suma += ((buffer.get() & 0xff) - 128) / 128f;
                } else {
                    suma += buffer.getShort() / 32768f;
                }
            }
            destino.agregar(suma / canales);
        }
    }
}
