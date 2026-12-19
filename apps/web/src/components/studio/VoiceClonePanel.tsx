// Per-user AI cloned voice selector panel with 1-click audio preview, modal creation, and confirmed delete.
import type { VoiceProfile } from '@yusan/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Mic, Plus, Square, Trash2, Volume2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { voiceApi } from '../../lib/api-endpoints';
import { resolveFriendlyErrorZh } from '../../lib/error-mapper';
import { notifyToast } from '../../stores/toast.store';
import { Button } from '../ui/Button';
import { Chip } from '../ui/Chip';
import { ConfirmModal } from '../ui/ConfirmModal';
import { VoiceCloneModal } from './VoiceCloneModal';

export interface VoiceClonePanelProps {
  selectedVoiceId: string | null;
  onSelectVoice: (voiceId: string | null) => void;
}

function useVoicePreviewPlayer() {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);

  const stop = () => {
    audioRef.current?.pause();
    audioRef.current = null;
    setPlayingId(null);
  };

  const togglePlay = (voice: VoiceProfile) => {
    if (playingId === voice.id) { stop(); return; }
    if (!voice.previewAudioUrl) {
      notifyToast('info', '该音色暂无试听音频，生成视频时将直接使用此克隆音色');
      return;
    }
    stop();
    const audio = new Audio(voice.previewAudioUrl);
    audioRef.current = audio;
    setPlayingId(voice.id);
    audio.onended = () => setPlayingId(null);
    audio.onerror = () => { setPlayingId(null); notifyToast('error', '试听音频加载失败，请稍后重试'); };
    void audio.play().catch(() => setPlayingId(null));
  };

  useEffect(() => () => stop(), []);
  return { playingId, togglePlay, stop };
}

function VoiceChipPill(props: {
  voice: VoiceProfile; selected: boolean; playing: boolean;
  onSelect: () => void; onTogglePlay: () => void; onDelete: () => void;
}) {
  return (
    <div className={`inline-flex items-center gap-1 min-h-[34px] rounded-full border pl-3 pr-1.5 py-1 text-xs transition-all ${props.selected ? 'border-primary bg-primary-soft text-primary font-semibold' : 'border-border-subtle bg-surface text-text-secondary hover:border-border-strong'}`}>
      <button type="button" onClick={props.onSelect} className="cursor-pointer truncate max-w-[140px]">{props.voice.name}</button>
      <button type="button" onClick={props.onTogglePlay} aria-label={props.playing ? '停止试听' : `试听 ${props.voice.name}`} title={props.playing ? '停止试听' : '试听克隆音色'} className="h-5 w-5 rounded-full inline-flex items-center justify-center hover:bg-hover text-current cursor-pointer">
        {props.playing ? <Square className="h-3 w-3" /> : <Volume2 className="h-3 w-3" />}
      </button>
      <button type="button" onClick={props.onDelete} aria-label={`删除音色 ${props.voice.name}`} title="删除音色" className="h-5 w-5 rounded-full inline-flex items-center justify-center text-text-muted hover:text-danger hover:bg-danger-bg cursor-pointer">
        <Trash2 className="h-3 w-3" />
      </button>
    </div>
  );
}

function useVoiceDeleteAction(selectedVoiceId: string | null, onSelectVoice: (id: string | null) => void, onStopPlay: () => void) {
  const queryClient = useQueryClient();
  const [deleteTarget, setDeleteTarget] = useState<VoiceProfile | null>(null);
  const [deleting, setDeleting] = useState(false);

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      onStopPlay();
      await voiceApi.remove(deleteTarget.id);
      if (selectedVoiceId === deleteTarget.id) onSelectVoice(null);
      await queryClient.invalidateQueries({ queryKey: ['voices'] });
      notifyToast('info', `已移除克隆音色「${deleteTarget.name}」`);
      setDeleteTarget(null);
    } catch (err) { notifyToast('error', resolveFriendlyErrorZh(err)); } finally { setDeleting(false); }
  };

  return { deleteTarget, setDeleteTarget, deleting, confirmDelete };
}

export function VoiceClonePanel({ selectedVoiceId, onSelectVoice }: VoiceClonePanelProps) {
  const queryClient = useQueryClient();
  const voicesQuery = useQuery({ queryKey: ['voices'], queryFn: voiceApi.list, retry: 1 });
  const player = useVoicePreviewPlayer();
  const del = useVoiceDeleteAction(selectedVoiceId, onSelectVoice, player.stop);
  const [cloneOpen, setCloneOpen] = useState(false);

  return (
    <div className="p-3.5 rounded-2xl bg-elevated/70 border border-border-subtle space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-text-primary">
          <Mic className="h-3.5 w-3.5 text-primary" />
          <span>配音音色选择（仅本人可见）</span>
        </div>
        <Button variant="outline" size="sm" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => setCloneOpen(true)}>克隆我的声音</Button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Chip selected={selectedVoiceId === null} onClick={() => onSelectVoice(null)}>系统预设音色</Chip>
        {(voicesQuery.data ?? []).map((voice) => (
          <VoiceChipPill key={voice.id} voice={voice} selected={selectedVoiceId === voice.id} playing={player.playingId === voice.id} onSelect={() => onSelectVoice(voice.id)} onTogglePlay={() => player.togglePlay(voice)} onDelete={() => del.setDeleteTarget(voice)} />
        ))}
      </div>
      <VoiceCloneModal open={cloneOpen} onClose={() => setCloneOpen(false)} onCreated={(p) => { void queryClient.invalidateQueries({ queryKey: ['voices'] }); onSelectVoice(p.id); }} />
      <ConfirmModal open={Boolean(del.deleteTarget)} title="确认删除克隆音色" description="删除后该专属声音样本及预览音频将被永久清除，无法恢复。" highlightLabel={del.deleteTarget?.name} confirmText="确认删除音色" busy={del.deleting} onCancel={() => del.setDeleteTarget(null)} onConfirm={() => void del.confirmDelete()} />
    </div>
  );
}
