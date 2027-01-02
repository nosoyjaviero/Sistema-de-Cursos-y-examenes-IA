package com.examinator.mobile;

/**
 * Convierte PCM intercalado a mono 16 kHz y lo entrega en bloques, para que un audio
 * de horas no tenga que caber en memoria. Cada bloque se corta en la pausa más clara.
 */
final class BloquesAudio {
    static final int FRECUENCIA = 16000;

    interface Consumidor {
        void bloque(float[] muestras, int cantidad) throws Exception;
    }

    private final float[] bloque;
    private final int margen;
    private final Consumidor consumidor;
    private int usadas;
    private double paso = 1;
    private double suma;
    private double ocupado;

    BloquesAudio(int segundos, int segundosMargen, Consumidor consumidor) {
        this.bloque = new float[segundos * FRECUENCIA];
        this.margen = segundosMargen * FRECUENCIA;
        this.consumidor = consumidor;
    }

    void formato(int frecuencia) {
        paso = (double) frecuencia / FRECUENCIA;
    }

    /** Una muestra mono a la frecuencia original; se promedia cada ventana de salida. */
    void agregar(float muestra) throws Exception {
        double resto = 1;
        while (resto > 0) {
            double parte = Math.min(resto, paso - ocupado);
            suma += muestra * parte;
            ocupado += parte;
            resto -= parte;
            if (ocupado >= paso - 1e-9) {
                emitir((float) (suma / paso));
                suma = 0;
                ocupado = 0;
            }
        }
    }

    void terminar() throws Exception {
        if (usadas > 0) consumidor.bloque(bloque, usadas);
        usadas = 0;
    }

    private void emitir(float muestra) throws Exception {
        bloque[usadas++] = muestra;
        if (usadas < bloque.length) return;
        int corte = pausa(bloque, bloque.length - margen, bloque.length);
        consumidor.bloque(bloque, corte);
        System.arraycopy(bloque, corte, bloque, 0, usadas - corte);
        usadas -= corte;
    }

    /** Centro de la décima de segundo con menos energía entre desde y hasta. */
    static int pausa(float[] muestras, int desde, int hasta) {
        int ventana = FRECUENCIA / 10;
        int mejor = hasta;
        double menor = Double.MAX_VALUE;
        for (int inicio = Math.max(desde, 0); inicio + ventana <= hasta; inicio += ventana) {
            double energia = 0;
            for (int i = inicio; i < inicio + ventana; i++) energia += muestras[i] * muestras[i];
            if (energia < menor) {
                menor = energia;
                mejor = inicio + ventana / 2;
            }
        }
        return mejor;
    }
}
