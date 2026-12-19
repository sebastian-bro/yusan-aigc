// Admin channel CRUD, monotonic-guarded probe, and remote model-list fetch hooks.
import type {
  CreateChannelInput,
  FetchChannelModelsInput,
  FetchChannelModelsResult,
  ProbeChannelInput,
  TestChannelConnectivityResult,
  UpdateChannelInput,
} from '@yusan/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { adminApi } from '../../lib/api-admin';
import { resolveFriendlyErrorZh } from '../../lib/error-mapper';
import { notifyToast } from '../../stores/toast.store';

function useChannelProbeActions(refresh: () => Promise<unknown>) {
  const [probing, setProbing] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<TestChannelConnectivityResult | null>(null);
  const probeReqIdRef = useRef(0);

  const clearTestResult = () => {
    probeReqIdRef.current += 1;
    setProbing(false);
    setTestResult(null);
  };

  const testChannel = async (id: string) => {
    const reqId = ++probeReqIdRef.current;
    setTestingId(id);
    try {
      const res = await adminApi.testChannel(id);
      await refresh();
      if (reqId !== probeReqIdRef.current) return;
      setTestResult(res);
      notifyToast(res.ok ? 'success' : 'error', `${res.messageZh}（${res.latencyMs}ms）`);
    } catch (e) {
      if (reqId === probeReqIdRef.current) notifyToast('error', resolveFriendlyErrorZh(e));
    } finally {
      setTestingId((prev) => (prev === id ? null : prev));
    }
  };

  const probeChannel = async (input: ProbeChannelInput) => {
    const reqId = ++probeReqIdRef.current;
    setProbing(true);
    try {
      const res = await adminApi.probeChannel(input);
      if (reqId !== probeReqIdRef.current) return;
      setTestResult(res);
      notifyToast(res.ok ? 'success' : 'error', `${res.messageZh}（${res.latencyMs}ms）`);
    } catch (e) {
      if (reqId !== probeReqIdRef.current) return;
      const messageZh = resolveFriendlyErrorZh(e);
      setTestResult({ ok: false, latencyMs: 0, messageZh, checkedAt: new Date().toISOString() });
      notifyToast('error', messageZh);
    } finally {
      if (reqId === probeReqIdRef.current) setProbing(false);
    }
  };

  return { probing, testingId, testResult, clearTestResult, testChannel, probeChannel };
}

export function useChannelMutations(onCloseDrawer: () => void) {
  const queryClient = useQueryClient();
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const refresh = () => Promise.all([
    queryClient.invalidateQueries({ queryKey: ['admin-channels'] }),
    queryClient.invalidateQueries({ queryKey: ['catalog'] }),
  ]);
  const probe = useChannelProbeActions(refresh);

  const runSave = async (op: () => Promise<unknown>, toastMsg: string) => {
    setSaving(true);
    try { await op(); await refresh(); probe.clearTestResult(); onCloseDrawer(); notifyToast('success', toastMsg); }
    catch (e) { notifyToast('error', resolveFriendlyErrorZh(e)); }
    finally { setSaving(false); }
  };

  const createChannel = (input: CreateChannelInput) =>
    runSave(() => adminApi.createChannel(input), '渠道已加密保存');

  const updateChannel = (id: string, input: UpdateChannelInput) =>
    runSave(() => adminApi.updateChannel(id, input), '渠道配置已更新');

  const removeChannel = async (id: string, onDone: () => void) => {
    setDeleting(true);
    try { await adminApi.deleteChannel(id); await refresh(); onDone(); notifyToast('info', '渠道已移除'); }
    catch (e) { notifyToast('error', resolveFriendlyErrorZh(e)); }
    finally { setDeleting(false); }
  };

  return { saving, deleting, ...probe, createChannel, updateChannel, removeChannel, refresh };
}

export function useRemoteModelsFetch() {
  const [fetching, setFetching] = useState(false);
  const [result, setResult] = useState<FetchChannelModelsResult | null>(null);
  const reqIdRef = useRef(0);

  const clear = () => {
    reqIdRef.current += 1;
    setFetching(false);
    setResult(null);
  };

  const fetchModels = async (input: FetchChannelModelsInput) => {
    const reqId = ++reqIdRef.current;
    setFetching(true);
    try {
      const res = await adminApi.fetchChannelModels(input);
      if (reqId !== reqIdRef.current) return;
      setResult(res);
      notifyToast(res.ok ? (res.models.length > 0 ? 'success' : 'info') : 'error', res.messageZh);
    } catch (e) {
      if (reqId !== reqIdRef.current) return;
      const messageZh = resolveFriendlyErrorZh(e);
      setResult({ ok: false, supported: true, models: [], latencyMs: 0, messageZh });
      notifyToast('error', messageZh);
    } finally {
      if (reqId === reqIdRef.current) setFetching(false);
    }
  };

  return { fetching, result, clear, fetchModels };
}
