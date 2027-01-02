package com.examinator.mobile;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import java.util.ArrayList;
import java.util.List;
import org.junit.Test;

public class BloquesAudioTest {
    @Test
    public void remuestreaA16kHz() throws Exception {
        List<Integer> bloques = new ArrayList<>();
        BloquesAudio audio = new BloquesAudio(5, 1, (muestras, cantidad) -> {
            assertEquals(0.5f, muestras[cantidad - 1], 1e-4f);
            bloques.add(cantidad);
        });
        audio.formato(44100);
        for (int i = 0; i < 44100; i++) audio.agregar(0.5f);
        audio.terminar();
        assertEquals(1, bloques.size());
        assertEquals(16000, bloques.get(0), 1);
    }

    @Test
    public void cortaEnLaPausaSinPerderMuestras() throws Exception {
        List<Integer> bloques = new ArrayList<>();
        BloquesAudio audio = new BloquesAudio(2, 1, (muestras, cantidad) -> bloques.add(cantidad));
        audio.formato(16000);
        // Tres segundos de sonido con un silencio entre 1.3 s y 1.6 s.
        for (int i = 0; i < 48000; i++) audio.agregar(i >= 20800 && i < 25600 ? 0f : 1f);
        audio.terminar();
        assertTrue(bloques.get(0) >= 20800 && bloques.get(0) <= 25600);
        assertEquals(48000, bloques.stream().mapToInt(Integer::intValue).sum());
    }
}
