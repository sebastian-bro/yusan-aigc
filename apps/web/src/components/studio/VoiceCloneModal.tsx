// Modal for cloning a personal AI voice via MP3/WAV upload or browser microphone recording.
import type { VoiceProfile } from '@yusan/shared';
import { Mic, RotateCcw, Square, Upload, Volume2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { voiceApi } from '../../lib/api-endpoints';
import { resolveFriendlyErrorZh } from '../../lib/error-mapper';
import { startMicWavRecording, type WavRecorderSession } from '../../lib/wav-recorder';
import { notifyToast } from '../../stores/toast.store';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';

export interface VoiceCloneModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: (profile: VoiceProfile) => void;
}

type InputMode = 'UPLOAD' | 'RECORD';

function formatTimer(sec: number): string {
  return `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
}

function useMicRecording(onRecorded: (file: File) => void) {
  const sessionRef = useRef<WavRecorderSession | null>(null);
  const timerRef = useRef<number | null>(null);
  const [recording, setRecording] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [micError, setMicError] = useState<string | null>(null);

  const cancel = () => {
    if (timerRef.current !== null) { window.clearInterval(timerRef.current); timerRef.current = null; }
    sessionRef.current?.cancel();
    sessionRef.current = null;
    setRecording(false); setElapsedSec(0);
  };

  const start = async () => {
    setMicError(null);
    try {
      sessionRef.current = await startMicWavRecording();
      setRecording(true); setElapsedSec(0);
      timerRef.current = window.setInterval(() => setElapsedSec((s) => s + 1), 1000);
    } catch (err) {
      setMicError(err instanceof Error && /[\u4e00-\u9fa5]/.test(err.message) ? err.message : '无法访问麦克风，请允许麦克风权限或改用上传音频文件。');
    }
  };

  const stop = async () => {
    if (!sessionRef.current) return;
    if (timerRef.current !== null) { window.clearInterval(timerRef.current); timerRef.current = null; }
    const session = sessionRef.current;
    sessionRef.current = null;
    setRecording(false);
    onRecorded(await session.stop());
  };

  useEffect(() => () => cancel(), []);
  return { recording, elapsedSec, micError, start, stop, cancel };
}

function UploadVoiceSection({ file, onSelectFile }: { file: File | null; onSelectFile: (file: File | null) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <div className="p-4 rounded-xl border border-dashed border-border-strong bg-elevated space-y-2 text-center">
      <input ref={inputRef} type="file" accept="audio/mpeg,audio/wav,.mp3,.wav" className="hidden" onChange={(e) => { const p = e.target.files?.[0] ?? null; if (p) onSelectFile(p); e.target.value = ''; }} />
      <Upload className="h-5 w-5 text-primary mx-auto" />
      <p className="text-xs text-text-secondary">
        {file ? `已选样本：${file.name}（${(file.size / 1024 / 1024).toFixed(2)} MB）` : '上传 10~30 秒清晰干声人声（支持 MP3 / WAV，建议环境安静无背景音乐）'}
      </p>
      <div className="flex items-center justify-center gap-2">
        <Button variant="outline" size="sm" onClick={() => inputRef.current?.click()}>{file ? '重新选择音频' : '选择本地音频'}</Button>
        {file && <Button variant="ghost" size="sm" onClick={() => onSelectFile(null)}>清除</Button>}
      </div>
    </div>
  );
}

function RecordVoiceSection(props: {
  recording: boolean; elapsedSec: number; micError: string | null; hasFile: boolean;
  onStart: () => void; onStop: () => void; onReset: () => void;
}) {
  return (
    <div className="p-4 rounded-xl border border-border-subtle bg-elevated space-y-2.5 text-center">
      <div className="flex items-center justify-center gap-2 text-xs text-text-secondary">
        <Mic className={`h-4 w-4 ${props.recording ? 'text-danger animate-pulse' : 'text-primary'}`} />
        <span>{props.recording ? '正在录制中，请自然朗读 10~20 秒...' : '点击直接录制 10~20 秒清晰人声（自动编码为 WAV）'}</span>
      </div>
      <div className="text-xl font-mono font-bold text-text-primary">{formatTimer(props.elapsedSec)}</div>
      {props.micError && <p className="text-xs text-danger">{props.micError}</p>}
      <div className="flex items-center justify-center gap-2">
        {props.recording ? (
          <Button variant="danger" size="sm" icon={<Square className="h-3.5 w-3.5" />} onClick={props.onStop}>停止录音</Button>
        ) : (
          <Button variant="secondary" size="sm" icon={<Mic className="h-3.5 w-3.5" />} onClick={props.onStart}>{props.hasFile ? '重新录制' : '开始录音'}</Button>
        )}
        {!props.recording && props.hasFile && (
          <Button variant="ghost" size="sm" icon={<RotateCcw className="h-3.5 w-3.5" />} onClick={props.onReset}>清除录音</Button>
        )}
      </div>
    </div>
  );
}

function VoiceCloneFormFields(props: {
  name: string; mode: InputMode; previewText: string; audioFile: File | null; previewUrl: string | null;
  mic: ReturnType<typeof useMicRecording>;
  onName: (v: string) => void; onMode: (m: InputMode) => void;
  onPreviewText: (v: string) => void; onAudioFile: (f: File | null) => void;
}) {
  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <label className="text-xs font-semibold text-text-primary block">音色名称</label>
        <input value={props.name} onChange={(e) => props.onName(e.target.value)} maxLength={40} placeholder="例：陈老板原声、门店热情女声" className="w-full h-9 px-3 rounded-xl bg-elevated border border-border-subtle text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-ring" />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Button variant={props.mode === 'UPLOAD' ? 'secondary' : 'outline'} size="sm" icon={<Upload className="h-3.5 w-3.5" />} onClick={() => { props.mic.cancel(); props.onMode('UPLOAD'); }} className="whitespace-nowrap">上传 MP3/WAV</Button>
        <Button variant={props.mode === 'RECORD' ? 'secondary' : 'outline'} size="sm" icon={<Mic className="h-3.5 w-3.5" />} onClick={() => props.onMode('RECORD')} className="whitespace-nowrap">麦克风直录</Button>
      </div>
      {props.mode === 'UPLOAD' ? (
        <UploadVoiceSection file={props.audioFile} onSelectFile={props.onAudioFile} />
      ) : (
        <RecordVoiceSection recording={props.mic.recording} elapsedSec={props.mic.elapsedSec} micError={props.mic.micError} hasFile={Boolean(props.audioFile)} onStart={() => void props.mic.start()} onStop={() => void props.mic.stop()} onReset={() => props.onAudioFile(null)} />
      )}
      {props.previewUrl && (
        <div className="p-3 rounded-xl bg-elevated border border-border-subtle space-y-1.5">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-text-secondary"><Volume2 className="h-3.5 w-3.5 text-primary" /><span>样本试听确认</span></div>
          <audio controls src={props.previewUrl} className="w-full h-8" />
        </div>
      )}
      <div className="space-y-1.5">
        <label className="text-xs font-semibold text-text-primary block">试听验证文案（选填）</label>
        <input value={props.previewText} onChange={(e) => props.onPreviewText(e.target.value)} maxLength={120} placeholder="例：大家好，欢迎来到我的门店，今天准备了惊喜福利！" className="w-full h-9 px-3 rounded-xl bg-elevated border border-border-subtle text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-ring" />
      </div>
    </div>
  );
}

export function VoiceCloneModal({ open, onClose, onCreated }: VoiceCloneModalProps) {
  const [name, setName] = useState('');
  const [mode, setMode] = useState<InputMode>('UPLOAD');
  const [previewText, setPreviewText] = useState('');
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const mic = useMicRecording((file) => setAudioFile(file));

  useEffect(() => {
    if (!audioFile) { setPreviewUrl(null); return; }
    const url = URL.createObjectURL(audioFile);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [audioFile]);

  const handleClose = () => {
    mic.cancel(); setName(''); setPreviewText(''); setAudioFile(null); setMode('UPLOAD'); onClose();
  };

  const handleSubmit = async () => {
    if (!name.trim() || !audioFile || mic.recording || submitting) return;
    setSubmitting(true);
    try {
      const created = await voiceApi.cloneFromFile(audioFile, name.trim(), previewText.trim() || undefined);
      notifyToast('success', `已克隆专属音色「${created.name}」并自动选中（不消耗视频次数）`);
      onCreated(created);
      handleClose();
    } catch (err) { notifyToast('error', resolveFriendlyErrorZh(err)); } finally { setSubmitting(false); }
  };

  const footer = (
    <>
      <Button variant="ghost" size="sm" onClick={handleClose} disabled={submitting}>取消</Button>
      <Button size="sm" loading={submitting} disabled={!name.trim() || !audioFile || mic.recording} onClick={() => void handleSubmit()}>立即克隆我的声音</Button>
    </>
  );

  return (
    <Modal open={open} title="克隆我的专属声音" subtitle="音色仅保存在你的个人账号中，克隆与试听均不消耗视频次数" onClose={handleClose} footer={footer}>
      <VoiceCloneFormFields name={name} mode={mode} previewText={previewText} audioFile={audioFile} previewUrl={previewUrl} mic={mic} onName={setName} onMode={setMode} onPreviewText={setPreviewText} onAudioFile={setAudioFile} />
    </Modal>
  );
}
