// Playable 16kHz mono 16-bit PCM WAV synthesis and audio duration helpers.
export function buildPlayableDemoWavBuffer(durationSec = 1, freqHz = 330): Buffer {
  const sampleRate = 16000;
  const numChannels = 1;
  const bitsPerSample = 16;
  const clampedSec = Math.max(0.2, Math.min(durationSec, 10));
  const numSamples = Math.round(sampleRate * clampedSec);
  const bytesPerSample = bitsPerSample / 8;
  const dataSize = numSamples * numChannels * bytesPerSample;
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8, 'ascii');
  buffer.write('fmt ', 12, 'ascii');
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(numChannels, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * numChannels * bytesPerSample, 28);
  buffer.writeUInt16LE(numChannels * bytesPerSample, 32);
  buffer.writeUInt16LE(bitsPerSample, 34);
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(dataSize, 40);
  const fadeSamples = Math.min(800, Math.floor(numSamples / 4));
  for (let i = 0; i < numSamples; i += 1) {
    const fadeIn = i < fadeSamples ? i / fadeSamples : 1;
    const fadeOut = i > numSamples - fadeSamples ? (numSamples - i) / fadeSamples : 1;
    const sample = Math.round(Math.sin((2 * Math.PI * freqHz * i) / sampleRate) * fadeIn * fadeOut * 6000);
    buffer.writeInt16LE(sample, 44 + i * 2);
  }
  return buffer;
}

export function estimateAudioDurationSec(buffer: Buffer, mimeType: string): number | null {
  if (
    mimeType === 'audio/wav' &&
    buffer.length >= 44 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WAVE'
  ) {
    const byteRate = buffer.readUInt32LE(28);
    if (byteRate > 0) {
      return Math.max(0.1, Math.round(((buffer.length - 44) / byteRate) * 10) / 10);
    }
  }
  return null;
}
