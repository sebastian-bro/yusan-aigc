// Form validation and submit/probe/model-fetch dispatch helpers for Admin ChannelConfigDrawer.
import type {
  Channel,
  CreateChannelInput,
  FetchChannelModelsInput,
  ProbeChannelInput,
  UpdateChannelInput,
} from '@yusan/shared';
import { notifyToast } from '../../stores/toast.store';
import { buildCapabilitiesMeta, type ChannelFormState } from './ChannelCapabilitySections';

export interface ChannelDrawerActionHandlers {
  channel: Channel | null;
  onCreate: (input: CreateChannelInput) => Promise<void>;
  onUpdate: (id: string, input: UpdateChannelInput) => Promise<void>;
  onProbeDraft: (input: ProbeChannelInput) => Promise<void>;
  onFetchModels: (input: FetchChannelModelsInput) => Promise<void>;
}

export function shouldClearRemoteModelsOnPatch(patch: Partial<ChannelFormState>): boolean {
  return (
    'baseUrl' in patch ||
    'driver' in patch ||
    'apiKey' in patch ||
    'authHeaderMode' in patch ||
    'anthropicVersion' in patch ||
    'healthPath' in patch ||
    'audioProtocol' in patch
  );
}

export async function triggerChannelProbe(
  handlers: ChannelDrawerActionHandlers,
  form: ChannelFormState,
): Promise<void> {
  if (!form.baseUrl.trim()) { notifyToast('warning', '请先填写 API Base URL'); return; }
  if (!form.modelId.trim()) { notifyToast('warning', '请先填写模型 ID'); return; }
  if (!handlers.channel && !form.apiKey.trim()) { notifyToast('warning', '测通前请先填写 API 密钥'); return; }
  await handlers.onProbeDraft({
    capability: form.capability,
    driver: form.driver,
    baseUrl: form.baseUrl.trim(),
    modelId: form.modelId.trim(),
    capabilitiesMeta: buildCapabilitiesMeta(form),
    ...(form.apiKey.trim() ? { apiKey: form.apiKey.trim() } : {}),
    ...(handlers.channel ? { channelId: handlers.channel.id } : {}),
  });
}

export async function triggerChannelModelsFetch(
  handlers: ChannelDrawerActionHandlers,
  form: ChannelFormState,
): Promise<void> {
  if (!form.baseUrl.trim()) { notifyToast('warning', '拉取模型前请先填写 API Base URL'); return; }
  if (!handlers.channel && !form.apiKey.trim()) { notifyToast('warning', '拉取模型前请先填写 API 密钥'); return; }
  await handlers.onFetchModels({
    capability: form.capability,
    driver: form.driver,
    baseUrl: form.baseUrl.trim(),
    capabilitiesMeta: buildCapabilitiesMeta(form),
    ...(form.apiKey.trim() ? { apiKey: form.apiKey.trim() } : {}),
    ...(handlers.channel ? { channelId: handlers.channel.id } : {}),
  });
}

export async function submitChannelForm(
  handlers: ChannelDrawerActionHandlers,
  form: ChannelFormState,
): Promise<void> {
  if (!form.name.trim()) { notifyToast('warning', '请填写渠道显示名称'); return; }
  if (!form.baseUrl.trim()) { notifyToast('warning', '请填写 API Base URL'); return; }
  if (!form.modelId.trim()) { notifyToast('warning', '请填写模型 ID'); return; }
  if (!handlers.channel && !form.apiKey.trim()) { notifyToast('warning', '新增渠道必须填写 API 密钥'); return; }
  const capabilitiesMeta = buildCapabilitiesMeta(form);
  if (handlers.channel) {
    await handlers.onUpdate(handlers.channel.id, {
      name: form.name.trim(), driver: form.driver, baseUrl: form.baseUrl.trim(), modelId: form.modelId.trim(),
      weight: form.weight, maxConcurrency: form.maxConcurrency, enabled: form.enabled, capabilitiesMeta,
      ...(form.apiKey.trim() ? { apiKey: form.apiKey.trim() } : {}),
    });
  } else {
    await handlers.onCreate({
      capability: form.capability, driver: form.driver, name: form.name.trim(),
      baseUrl: form.baseUrl.trim(), apiKey: form.apiKey.trim(), modelId: form.modelId.trim(),
      extraModels: [], capabilitiesMeta, weight: form.weight, maxConcurrency: form.maxConcurrency, enabled: form.enabled,
    });
  }
}
