// Local state models and coordinate helpers for Storyboard Canvas multi-box annotation.
import type { AnnotationActionPreset, AnnotationBox } from '@yusan/shared';

export interface StageAnnotation {
  id: string;
  slotIndex: number;
  timestampSec: number;
  box: AnnotationBox;
  preset: AnnotationActionPreset;
  selectedChipIds: string[];
}

export function describeBoxLocationZh(box: AnnotationBox): string {
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const horizontal = cx < 0.35 ? '左侧' : cx > 0.65 ? '右侧' : '中央';
  const vertical = cy < 0.35 ? '上方' : cy > 0.65 ? '下方' : '';
  return `画面${vertical}${horizontal}`;
}

export function clampNormalizedBox(
  startX: number,
  startY: number,
  endX: number,
  endY: number,
): AnnotationBox | null {
  const x1 = Math.max(0, Math.min(1, Math.min(startX, endX)));
  const y1 = Math.max(0, Math.min(1, Math.min(startY, endY)));
  const x2 = Math.max(0, Math.min(1, Math.max(startX, endX)));
  const y2 = Math.max(0, Math.min(1, Math.max(startY, endY)));
  const width = Math.min(1 - x1, x2 - x1);
  const height = Math.min(1 - y1, y2 - y1);
  if (width < 0.04 || height < 0.04) {
    return null;
  }
  return {
    x: Number(x1.toFixed(4)),
    y: Number(y1.toFixed(4)),
    width: Number(width.toFixed(4)),
    height: Number(height.toFixed(4)),
  };
}
