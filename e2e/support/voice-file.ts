import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const RATE = 48_000;
const SECONDS = 4;

/**
 * Um WAV que parece voz: um zumbido grave com harmônicos, em sílabas, sem silêncio. O microfone
 * falso do Chromium só dá um apito por segundo, curto demais para o LiveKit contar como fala.
 */
export function createVoiceFile(): string {
  const samples = RATE * SECONDS;
  const wav = Buffer.alloc(44 + samples * 2);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(36 + samples * 2, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); // PCM
  wav.writeUInt16LE(1, 22); // mono
  wav.writeUInt32LE(RATE, 24);
  wav.writeUInt32LE(RATE * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) {
    const t = i / RATE;
    const pitch = 2 * Math.PI * 140 * t + 2 * Math.sin(2 * Math.PI * 3 * t);
    let sound = 0;
    for (let harmonic = 1; harmonic <= 12; harmonic++) {
      sound += Math.sin(harmonic * pitch) / harmonic;
    }
    const syllable = 0.55 + 0.45 * Math.sin(2 * Math.PI * 4 * t);
    wav.writeInt16LE(Math.round(sound * syllable * 12_000), 44 + i * 2);
  }
  const folder = join(tmpdir(), 'virtual-office-e2e');
  mkdirSync(folder, { recursive: true });
  const file = join(folder, 'voz.wav');
  writeFileSync(file, wav);
  return file;
}
