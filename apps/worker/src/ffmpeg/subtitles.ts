// SRT subtitle generator transforming multi-shot durations and caption text into SRT blocks.

export interface SubtitleSegment {
  durationSec: number;
  text: string;
}

function formatSrtTimestamp(seconds: number): string {
  const totalMs = Math.max(0, Math.round(seconds * 1000));
  const hours = Math.floor(totalMs / 3_600_000);
  const minutes = Math.floor((totalMs % 3_600_000) / 60_000);
  const secs = Math.floor((totalMs % 60_000) / 1000);
  const ms = totalMs % 1000;
  const pad2 = (n: number): string => String(n).padStart(2, '0');
  const pad3 = (n: number): string => String(n).padStart(3, '0');
  return `${pad2(hours)}:${pad2(minutes)}:${pad2(secs)},${pad3(ms)}`;
}

export function buildSrtSubtitles(segments: readonly SubtitleSegment[]): string {
  const blocks: string[] = [];
  let cursor = 0;
  let cueIndex = 1;
  for (const segment of segments) {
    const start = cursor;
    const end = cursor + Math.max(0.5, segment.durationSec);
    cursor = end;
    const text = segment.text.replace(/\r?\n/g, ' ').trim();
    if (text.length === 0) {
      continue;
    }
    blocks.push(`${cueIndex}\n${formatSrtTimestamp(start)} --> ${formatSrtTimestamp(end)}\n${text}`);
    cueIndex += 1;
  }
  return blocks.join('\n\n');
}
