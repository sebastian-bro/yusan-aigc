// Zero-dependency Web Audio microphone recorder encoding 16kHz mono 16-bit PCM WAV files.
export interface WavRecorderSession {
  stop: () => Promise<File>;
  cancel: () => void;
}

const TARGET_SAMPLE_RATE = 16000;

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i += 1) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

export function downsampleTo16k(chunks: readonly Float32Array[], inputRate: number): Int16Array {
  const totalLen = chunks.reduce((sum, c) => sum + c.length, 0);
  if (totalLen === 0) return new Int16Array(TARGET_SAMPLE_RATE / 4);
  const merged = new Float32Array(totalLen);
  let pos = 0;
  for (const chunk of chunks) {
    merged.set(chunk, pos);
    pos += chunk.length;
  }
  const ratio = Math.max(1, inputRate / TARGET_SAMPLE_RATE);
  const outLen = Math.max(1, Math.round(totalLen / ratio));
  const pcm = new Int16Array(outLen);
  for (let i = 0; i < outLen; i += 1) {
    const idx = Math.min(totalLen - 1, Math.floor(i * ratio));
    const sample = Math.max(-1, Math.min(1, merged[idx] ?? 0));
    pcm[i] = sample < 0 ? Math.round(sample * 0x8000) : Math.round(sample * 0x7fff);
  }
  return pcm;
}

export function encodePcm16Wav(samples: Int16Array, sampleRate = TARGET_SAMPLE_RATE): ArrayBuffer {
  const dataBytes = samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);
  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataBytes, true);
  for (let i = 0; i < samples.length; i += 1) {
    view.setInt16(44 + i * 2, samples[i] ?? 0, true);
  }
  return buffer;
}

export async function startMicWavRecording(): Promise<WavRecorderSession> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    throw new Error('当前浏览器不支持麦克风直录，请改用上传 MP3 或 WAV 音频文件。');
  }
  const AudioCtx = window.AudioContext;
  if (!AudioCtx) {
    throw new Error('当前浏览器不支持音频录制上下文，请改用上传音频文件。');
  }
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
  });
  const ctx = new AudioCtx();
  const source = ctx.createMediaStreamSource(stream);
  const processor = ctx.createScriptProcessor(4096, 1, 1);
  const silentGain = ctx.createGain();
  silentGain.gain.value = 0;

  const chunks: Float32Array[] = [];
  let closed = false;
  processor.onaudioprocess = (evt) => {
    if (!closed) chunks.push(new Float32Array(evt.inputBuffer.getChannelData(0)));
  };
  source.connect(processor);
  processor.connect(silentGain);
  silentGain.connect(ctx.destination);

  const cleanup = () => {
    if (closed) return;
    closed = true;
    processor.onaudioprocess = null;
    source.disconnect();
    processor.disconnect();
    silentGain.disconnect();
    stream.getTracks().forEach((t) => t.stop());
    void ctx.close().catch(() => undefined);
  };

  return {
    stop: async () => {
      const rate = ctx.sampleRate || 44100;
      cleanup();
      const wavBuffer = encodePcm16Wav(downsampleTo16k(chunks, rate), TARGET_SAMPLE_RATE);
      return new File([wavBuffer], 'recorded-voice.wav', { type: 'audio/wav' });
    },
    cancel: () => {
      chunks.length = 0;
      cleanup();
    },
  };
}
