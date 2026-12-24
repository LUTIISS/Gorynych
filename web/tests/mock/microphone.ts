import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const RATE = 48_000;
const SECONDS = 6;

/** Something like speech: syllables of different loudness, and a breath after every few of them. */
function speech(): Int16Array {
  const samples = new Int16Array(RATE * SECONDS);
  for (let at = 0; at < samples.length; at += 1) {
    const time = at / RATE;
    const syllable = Math.floor(time * 5);
    const loudness = syllable % 7 === 6 ? 0 : 0.15 + 0.45 * Math.abs(Math.sin(syllable * 2.4));
    const shape = Math.sin(Math.PI * ((time * 5) % 1)) ** 0.7;
    const voice = Math.sin(2 * Math.PI * 170 * time) + 0.5 * Math.sin(2 * Math.PI * 340 * time) + 0.3 * Math.sin(2 * Math.PI * 1360 * time);
    samples[at] = Math.round((voice / 1.8) * loudness * shape * 0x7fff);
  }
  return samples;
}

/** The file that Chrome takes for the microphone. */
function file(): string {
  const samples = speech();
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + samples.byteLength, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(RATE, 24);
  header.writeUInt32LE(RATE * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(samples.byteLength, 40);
  const path = join(tmpdir(), "gorynych-microphone.wav");
  writeFileSync(path, Buffer.concat([header, Buffer.from(samples.buffer)]));
  return path;
}

/** For every start of Chrome in tests: the real microphone and the real camera are never switched on, whatever is pressed. */
export const pretendMicrophone = () => [
  "--use-fake-device-for-media-stream",
  "--use-fake-ui-for-media-stream",
  `--use-file-for-fake-audio-capture=${file()}`,
];
