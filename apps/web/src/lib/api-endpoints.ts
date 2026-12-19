// Canonical REST API wrappers for bootstrap, login-only auth, assets, Copy-First pipeline, quota, and purge.
import type {
  Asset,
  AuthSession,
  BindSegmentImageInput,
  BuildVisualPlanInput,
  ChangePasswordInput,
  GenerateCopyInput,
  GenerateImagesInput,
  GenerateVideoInput,
  ImportImageUrlsInput,
  InitSetupInput,
  LoginInput,
  MenuCatalogResponse,
  PublicBootstrapConfig,
  PurgeResult,
  RefineImageInput,
  RefineVideoShotInput,
  RerollShotInput,
  SaveCopyInput,
  UserProfile,
  UserSelfPurgeInput,
  ViralFissionInput,
  VoiceProfile,
  WorkflowDetail,
  WorkflowSummary,
} from '@yusan/shared';
import { apiRequest, apiUpload, downloadAuthenticatedFile } from './api-client';
import type { HealthStatusResponse, QuotaOverviewResponse } from './api-types';

function sanitizeDownloadBase(title: string, fallback: string): string {
  const cleaned = title.replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
  return cleaned || fallback;
}

export const publicApi = {
  getBootstrap: () => apiRequest<PublicBootstrapConfig>('/v1/bootstrap'),
  initSetup: (input: InitSetupInput) =>
    apiRequest<AuthSession>('/v1/setup/init', { method: 'POST', body: input }),
  getCatalog: () => apiRequest<MenuCatalogResponse>('/v1/catalog/menus'),
  getHealth: () => apiRequest<HealthStatusResponse>('/api/health'),
};

export const authApi = {
  login: (input: LoginInput) =>
    apiRequest<AuthSession>('/v1/auth/login', { method: 'POST', body: input }),
  logout: () => apiRequest<{ ok: boolean }>('/v1/auth/logout', { method: 'POST' }),
  me: () => apiRequest<UserProfile>('/v1/auth/me'),
  changePassword: (input: ChangePasswordInput) =>
    apiRequest<{ updated: boolean }>('/v1/auth/change-password', { method: 'POST', body: input }),
};

export const assetApi = {
  list: () => apiRequest<Asset[]>('/v1/assets'),
  upload: (file: File, roleTag?: string) => {
    const formData = new FormData();
    formData.append('file', file);
    if (roleTag) formData.append('roleTag', roleTag);
    return apiUpload<Asset>('/v1/assets/upload', formData);
  },
  importUrls: (input: ImportImageUrlsInput) =>
    apiRequest<Asset[]>('/v1/assets/import-urls', { method: 'POST', body: input }),
  updateRoleTag: (id: string, roleTag: string) =>
    apiRequest<Asset>(`/v1/assets/${id}`, { method: 'PATCH', body: { roleTag } }),
  remove: (id: string) => apiRequest<{ deleted: boolean }>(`/v1/assets/${id}`, { method: 'DELETE' }),
};

export const workflowApi = {
  list: (query?: { status?: string; starred?: boolean }) => {
    const params = new URLSearchParams();
    if (query?.status) params.set('status', query.status);
    if (query?.starred) params.set('starred', 'true');
    const qs = params.toString();
    return apiRequest<WorkflowSummary[]>(`/v1/workflows${qs ? `?${qs}` : ''}`);
  },
  get: (id: string) => apiRequest<WorkflowDetail>(`/v1/workflows/${id}`),
  patch: (id: string, body: { unseen?: boolean; starred?: boolean; title?: string }) =>
    apiRequest<WorkflowDetail>(`/v1/workflows/${id}`, { method: 'PATCH', body }),
  remove: (id: string) =>
    apiRequest<{ deleted: boolean }>(`/v1/workflows/${id}`, { method: 'DELETE' }),
  generateCopy: (input: GenerateCopyInput) =>
    apiRequest<WorkflowDetail>('/v1/workflows/copy', { method: 'POST', body: input }),
  saveCopy: (workflowId: string, input: SaveCopyInput) =>
    apiRequest<WorkflowDetail>(`/v1/workflows/${workflowId}/copy`, {
      method: 'PATCH',
      body: input,
    }),
  buildVisualPlan: (workflowId: string, input: BuildVisualPlanInput) =>
    apiRequest<WorkflowDetail>(`/v1/workflows/${workflowId}/visual-plan`, {
      method: 'POST',
      body: input,
    }),
  generateImages: (workflowId: string, input: GenerateImagesInput) =>
    apiRequest<WorkflowDetail>(`/v1/workflows/${workflowId}/images`, {
      method: 'POST',
      body: input,
    }),
  refineImage: (workflowId: string, input: RefineImageInput) =>
    apiRequest<WorkflowDetail>(`/v1/workflows/${workflowId}/images/refine`, {
      method: 'POST',
      body: input,
    }),
  selectImage: (workflowId: string, imageId: string) =>
    apiRequest<WorkflowDetail>(`/v1/workflows/${workflowId}/images/${imageId}/select`, {
      method: 'PATCH',
    }),
  bindSegmentImage: (workflowId: string, input: BindSegmentImageInput) =>
    apiRequest<WorkflowDetail>(`/v1/workflows/${workflowId}/images/bind`, {
      method: 'PATCH',
      body: input,
    }),
  generateVideo: (input: GenerateVideoInput) =>
    apiRequest<WorkflowDetail[]>('/v1/workflows/video', { method: 'POST', body: input }),
  cancel: (workflowId: string) =>
    apiRequest<WorkflowDetail>(`/v1/workflows/${workflowId}/cancel`, { method: 'POST' }),
  refineShot: (workflowId: string, segmentIndex: number, input: RefineVideoShotInput) =>
    apiRequest<WorkflowDetail>(`/v1/workflows/${workflowId}/shots/${segmentIndex}/refine`, {
      method: 'POST',
      body: input,
    }),
  rerollShot: (workflowId: string, segmentIndex: number, input: RerollShotInput) =>
    apiRequest<WorkflowDetail>(`/v1/workflows/${workflowId}/shots/${segmentIndex}/reroll`, {
      method: 'POST',
      body: input,
    }),
  fission: (workflowId: string, input: ViralFissionInput) =>
    apiRequest<WorkflowSummary[]>(`/v1/workflows/${workflowId}/fission`, {
      method: 'POST',
      body: input,
    }),
  downloadVideo: (workflowId: string, title = 'yusan-video') =>
    downloadAuthenticatedFile(`/v1/workflows/${workflowId}/download`, `${sanitizeDownloadBase(title, 'yusan-video')}.mp4`),
  downloadCover: (workflowId: string, title = 'yusan-cover') =>
    downloadAuthenticatedFile(`/v1/workflows/${workflowId}/download?type=cover`, `${sanitizeDownloadBase(title, 'yusan-cover')}-cover.png`),
};

export const quotaApi = {
  getOverview: () => apiRequest<QuotaOverviewResponse>('/v1/quota'),
};

export const voiceApi = {
  list: () => apiRequest<VoiceProfile[]>('/v1/voices'),
  cloneFromFile: (file: File, name: string, previewText?: string) => {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('name', name.trim());
    if (previewText?.trim()) formData.append('previewText', previewText.trim());
    return apiUpload<VoiceProfile>('/v1/voices/clone', formData);
  },
  remove: (id: string) =>
    apiRequest<{ deleted: boolean }>(`/v1/voices/${id}`, { method: 'DELETE' }),
};

export const purgeApi = {
  selfPurge: (input: UserSelfPurgeInput) =>
    apiRequest<PurgeResult>('/v1/purge/self', { method: 'POST', body: input }),
};
