// Prisma CRUD operations for standalone talking-head smart-edit presets.
import type { PrismaClient } from '@prisma/client';
import type {
  CreateOralEditPresetInput,
  OralEditPreset,
  UpdateOralEditPresetInput,
} from '@yusan/shared';
import { AppError } from '../lib/errors.js';
import { mapOralPresetDto } from '../lib/mappers-oral.js';

export async function listOralPresets(
  prisma: PrismaClient,
  includeDisabled: boolean,
): Promise<OralEditPreset[]> {
  const rows = await prisma.oralEditPreset.findMany({
    where: includeDisabled ? undefined : { enabled: true },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
  });
  return rows.map(mapOralPresetDto);
}

export async function createOralPreset(
  prisma: PrismaClient,
  input: CreateOralEditPresetInput,
): Promise<OralEditPreset> {
  const exists = await prisma.oralEditPreset.findUnique({ where: { slug: input.slug } });
  if (exists) throw new AppError('CONFLICT', '预设标识 slug 已存在，请换一个唯一标识。');
  const created = await prisma.oralEditPreset.create({ data: input });
  return mapOralPresetDto(created);
}

export async function updateOralPreset(
  prisma: PrismaClient,
  presetId: string,
  input: UpdateOralEditPresetInput,
): Promise<OralEditPreset> {
  const exists = await prisma.oralEditPreset.findUnique({ where: { id: presetId } });
  if (!exists) throw new AppError('ORAL_PRESET_NOT_FOUND');
  const updated = await prisma.oralEditPreset.update({ where: { id: presetId }, data: input });
  return mapOralPresetDto(updated);
}

export async function deleteOralPreset(prisma: PrismaClient, presetId: string): Promise<void> {
  const exists = await prisma.oralEditPreset.findUnique({ where: { id: presetId } });
  if (!exists) throw new AppError('ORAL_PRESET_NOT_FOUND');
  await prisma.oralEditPreset.delete({ where: { id: presetId } });
}
