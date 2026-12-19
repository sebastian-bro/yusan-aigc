// Deterministic segment-count estimator and multi-segment video quota billing helpers.
import type { VideoStructureMode } from './enums.js';

export interface WorkflowVideoCostInput {
  structureMode: VideoStructureMode;
  segmentCount?: number;
  templateBaseCost?: number;
  batchCount?: number;
}

export interface WorkflowVideoCostResult {
  effectiveSegments: number;
  unitCost: number;
  totalCost: number;
}

export interface FissionVideoCostInput {
  structureMode: VideoStructureMode;
  segmentCount?: number;
  variantCount: number;
  templateBaseCost?: number;
}

export interface FissionVideoCostResult {
  effectiveSegments: number;
  perVariantCost: number;
  totalCost: number;
}

export function estimateVisualSegmentCount(
  copyText: string,
  structureMode: VideoStructureMode,
  requested?: number,
  sourceAssetCount?: number,
): number {
  if (structureMode === 'SINGLE_CLIP') {
    return 1;
  }
  if (requested !== undefined) {
    return Math.max(1, Math.min(12, Math.trunc(requested)));
  }
  const trimmedLen = copyText.trim().length;
  if (trimmedLen === 0 && sourceAssetCount !== undefined && sourceAssetCount >= 2) {
    return Math.min(8, Math.trunc(sourceAssetCount));
  }
  if (trimmedLen <= 45) {
    return 2;
  }
  return trimmedLen <= 115 ? 3 : 4;
}

export function calculateWorkflowVideoCost(
  params: WorkflowVideoCostInput,
): WorkflowVideoCostResult {
  const base = Math.max(1, Math.trunc(params.templateBaseCost ?? 1));
  const effectiveSegments =
    params.structureMode === 'MULTI_SEGMENT'
      ? Math.max(1, Math.trunc(params.segmentCount ?? 2))
      : 1;
  const unitCost = effectiveSegments * base;
  const totalCost = unitCost * Math.max(1, Math.trunc(params.batchCount ?? 1));
  return { effectiveSegments, unitCost, totalCost };
}

export function calculateFissionVideoCost(
  params: FissionVideoCostInput,
): FissionVideoCostResult {
  const cost = calculateWorkflowVideoCost({
    structureMode: params.structureMode,
    segmentCount: params.segmentCount,
    templateBaseCost: params.templateBaseCost,
    batchCount: params.variantCount,
  });
  return {
    effectiveSegments: cost.effectiveSegments,
    perVariantCost: cost.unitCost,
    totalCost: cost.totalCost,
  };
}
