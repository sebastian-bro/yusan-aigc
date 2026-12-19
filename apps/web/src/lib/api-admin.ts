// Admin-only REST API wrappers for global channels, users/video quotas, menus/templates, branding, and purge.
import type {
  AdminAdjustVideoQuotaInput,
  AdminCreateUserInput,
  AdminOverviewStats,
  AdminPurgeInput,
  AdminUpdateUserInput,
  Channel,
  CreateChannelInput,
  FetchChannelModelsInput,
  FetchChannelModelsResult,
  MenuGroup,
  MenuItem,
  ProbeChannelInput,
  PurgeResult,
  QuotaLedgerEntry,
  SiteBranding,
  TestChannelConnectivityResult,
  UpdateChannelInput,
  UpdateSiteBrandingInput,
  UpsertMenuGroupInput,
  UpsertMenuItemInput,
  UpsertVideoTemplateInput,
  UserProfile,
  VideoTemplate,
} from '@yusan/shared';
import { apiRequest, apiUpload } from './api-client';
import type { BrandingLogoUploadResponse } from './api-types';

export const adminApi = {
  getOverview: () => apiRequest<AdminOverviewStats>('/v1/admin/overview'),

  listChannels: () => apiRequest<Channel[]>('/v1/admin/channels'),
  createChannel: (input: CreateChannelInput) =>
    apiRequest<Channel>('/v1/admin/channels', { method: 'POST', body: input }),
  updateChannel: (id: string, input: UpdateChannelInput) =>
    apiRequest<Channel>(`/v1/admin/channels/${id}`, { method: 'PATCH', body: input }),
  deleteChannel: (id: string) =>
    apiRequest<{ deleted: boolean }>(`/v1/admin/channels/${id}`, { method: 'DELETE' }),
  testChannel: (id: string) =>
    apiRequest<TestChannelConnectivityResult>(`/v1/admin/channels/${id}/test`, { method: 'POST' }),
  probeChannel: (input: ProbeChannelInput) =>
    apiRequest<TestChannelConnectivityResult>('/v1/admin/channels/probe', { method: 'POST', body: input }),
  fetchChannelModels: (input: FetchChannelModelsInput) =>
    apiRequest<FetchChannelModelsResult>('/v1/admin/channels/models', { method: 'POST', body: input }),

  listUsers: () => apiRequest<UserProfile[]>('/v1/admin/users'),
  createUser: (input: AdminCreateUserInput) =>
    apiRequest<UserProfile>('/v1/admin/users', { method: 'POST', body: input }),
  updateUser: (id: string, input: AdminUpdateUserInput) =>
    apiRequest<UserProfile>(`/v1/admin/users/${id}`, { method: 'PATCH', body: input }),
  deleteUser: (id: string) =>
    apiRequest<{ deleted: boolean }>(`/v1/admin/users/${id}`, { method: 'DELETE' }),
  adjustVideoQuota: (userId: string, input: AdminAdjustVideoQuotaInput) =>
    apiRequest<UserProfile>(`/v1/admin/users/${userId}/video-quota`, {
      method: 'POST',
      body: input,
    }),
  listQuotaLedger: () => apiRequest<QuotaLedgerEntry[]>('/v1/admin/quota/ledger'),

  createMenuGroup: (input: UpsertMenuGroupInput) =>
    apiRequest<MenuGroup>('/v1/admin/menus/groups', { method: 'POST', body: input }),
  updateMenuGroup: (id: string, input: Partial<UpsertMenuGroupInput>) =>
    apiRequest<MenuGroup>(`/v1/admin/menus/groups/${id}`, { method: 'PATCH', body: input }),
  deleteMenuGroup: (id: string) =>
    apiRequest<{ deleted: boolean }>(`/v1/admin/menus/groups/${id}`, { method: 'DELETE' }),

  createMenuItem: (input: UpsertMenuItemInput) =>
    apiRequest<MenuItem>('/v1/admin/menus/items', { method: 'POST', body: input }),
  updateMenuItem: (id: string, input: Partial<UpsertMenuItemInput>) =>
    apiRequest<MenuItem>(`/v1/admin/menus/items/${id}`, { method: 'PATCH', body: input }),
  deleteMenuItem: (id: string) =>
    apiRequest<{ deleted: boolean }>(`/v1/admin/menus/items/${id}`, { method: 'DELETE' }),

  createTemplate: (input: UpsertVideoTemplateInput) =>
    apiRequest<VideoTemplate>('/v1/admin/templates', { method: 'POST', body: input }),
  updateTemplate: (id: string, input: Partial<UpsertVideoTemplateInput>) =>
    apiRequest<VideoTemplate>(`/v1/admin/templates/${id}`, { method: 'PATCH', body: input }),
  deleteTemplate: (id: string) =>
    apiRequest<{ deleted: boolean }>(`/v1/admin/templates/${id}`, { method: 'DELETE' }),

  getBranding: () => apiRequest<SiteBranding>('/v1/admin/branding'),
  updateBranding: (input: UpdateSiteBrandingInput) =>
    apiRequest<SiteBranding>('/v1/admin/branding', { method: 'PATCH', body: input }),
  uploadLogo: (file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    return apiUpload<BrandingLogoUploadResponse>('/v1/admin/branding/logo', formData);
  },

  executePurge: (input: AdminPurgeInput) =>
    apiRequest<PurgeResult>('/v1/admin/purge', { method: 'POST', body: input }),
};
