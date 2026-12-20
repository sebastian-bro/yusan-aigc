// Typed REST API client for standalone talking-head smart-edit projects, renders, and admin presets.
import type {
  CreateOralEditPresetInput,
  GenerateOralEditScriptInput,
  OralEditPreset,
  OralEditProject,
  OralSilenceMode,
  ReanalyzeOralSilenceInput,
  RenderOralEditInput,
  UpdateOralEditPresetInput,
  UpdateOralEditScriptInput,
} from '@yusan/shared';
import { apiRequest, apiUpload, buildApiUrl, downloadAuthenticatedFile } from './api-client';

function sanitizeFileName(raw: string, fallback: string): string {
  const cleaned = raw.trim().replace(/[\\/:*?"<>|]+/g, '-').slice(0, 60);
  return cleaned || fallback;
}

export interface UploadOralProjectFields {
  title?: string;
  presetId?: string;
  cutSilence?: boolean;
  silenceAggressiveness?: OralSilenceMode;
}

export const oralEditApi = {
  listPresets: () => apiRequest<OralEditPreset[]>('/v1/oral-edit/presets'),
  listProjects: () => apiRequest<OralEditProject[]>('/v1/oral-edit/projects'),
  getProject: (id: string) => apiRequest<OralEditProject>(`/v1/oral-edit/projects/${id}`),

  uploadProject: (file: File, fields: UploadOralProjectFields = {}) => {
    const formData = new FormData();
    formData.append('file', file);
    if (fields.title?.trim()) formData.append('title', fields.title.trim());
    if (fields.presetId) formData.append('presetId', fields.presetId);
    if (fields.cutSilence !== undefined) formData.append('cutSilence', String(fields.cutSilence));
    if (fields.silenceAggressiveness) formData.append('silenceAggressiveness', fields.silenceAggressiveness);
    return apiUpload<OralEditProject>('/v1/oral-edit/projects/upload', formData);
  },

  reanalyzeSilence: (id: string, input: ReanalyzeOralSilenceInput) =>
    apiRequest<OralEditProject>(`/v1/oral-edit/projects/${id}/reanalyze`, { method: 'POST', body: input }),

  generateScript: (id: string, input: GenerateOralEditScriptInput) =>
    apiRequest<OralEditProject>(`/v1/oral-edit/projects/${id}/generate-script`, { method: 'POST', body: input }),

  updateScript: (id: string, input: UpdateOralEditScriptInput) =>
    apiRequest<OralEditProject>(`/v1/oral-edit/projects/${id}/script`, { method: 'PATCH', body: input }),

  renderProject: (id: string, input: RenderOralEditInput) =>
    apiRequest<OralEditProject>(`/v1/oral-edit/projects/${id}/render`, { method: 'POST', body: input }),

  cancelProject: (id: string) =>
    apiRequest<OralEditProject>(`/v1/oral-edit/projects/${id}/cancel`, { method: 'POST' }),

  deleteProject: (id: string) =>
    apiRequest<{ deleted: boolean }>(`/v1/oral-edit/projects/${id}`, { method: 'DELETE' }),

  downloadUrl: (id: string, type?: 'video' | 'cover') =>
    buildApiUrl(`/v1/oral-edit/projects/${id}/download${type ? `?type=${type}` : ''}`),

  downloadVideo: (id: string, title: string) =>
    downloadAuthenticatedFile(
      `/v1/oral-edit/projects/${id}/download?type=video`,
      `${sanitizeFileName(title, `oral-edit-${id}`)}.mp4`,
    ),

  downloadCover: (id: string, title: string) =>
    downloadAuthenticatedFile(
      `/v1/oral-edit/projects/${id}/download?type=cover`,
      `${sanitizeFileName(title, `oral-edit-${id}`)}-cover.jpg`,
    ),

  adminListPresets: () => apiRequest<OralEditPreset[]>('/v1/admin/oral-presets'),
  adminCreatePreset: (input: CreateOralEditPresetInput) =>
    apiRequest<OralEditPreset>('/v1/admin/oral-presets', { method: 'POST', body: input }),
  adminUpdatePreset: (id: string, input: UpdateOralEditPresetInput) =>
    apiRequest<OralEditPreset>(`/v1/admin/oral-presets/${id}`, { method: 'PATCH', body: input }),
  adminDeletePreset: (id: string) =>
    apiRequest<{ deleted: boolean }>(`/v1/admin/oral-presets/${id}`, { method: 'DELETE' }),
};
