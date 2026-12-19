// Action hook managing local multi-image uploads, HTTP(S) URL imports, and role-tag persistence.
import type { Asset } from '@yusan/shared';
import { useState } from 'react';
import { assetApi } from '../../lib/api-endpoints';
import type { UploadedAssetView } from '../../lib/api-types';
import { resolveFriendlyErrorZh } from '../../lib/error-mapper';
import { notifyToast } from '../../stores/toast.store';
import type { useStudioState } from './useStudioState';

type StudioState = ReturnType<typeof useStudioState>;

function toUploadedAsset(a: Asset, fallbackTag: string): UploadedAssetView {
  return { id: a.id, fileName: a.fileName, publicUrl: a.publicUrl, roleTag: a.roleTag || fallbackTag };
}

export function useStudioAssetActions(state: StudioState) {
  const [uploading, setUploading] = useState(false);
  const [importingUrls, setImportingUrls] = useState(false);

  const uploadFiles = async (files: File[]) => {
    const remaining = Math.max(0, 8 - state.assets.length);
    if (remaining === 0) { notifyToast('info', '最多可添加 8 张参考图，请先移除不需要的图片'); return; }
    setUploading(true);
    try {
      for (const file of files.slice(0, remaining)) {
        const asset = await assetApi.upload(file, '招牌产品');
        state.setAssets((p) => [...p, toUploadedAsset(asset, '招牌产品')]);
      }
      notifyToast('success', '参考图已安全上传并识别完成');
    } catch (err) { notifyToast('error', resolveFriendlyErrorZh(err)); } finally { setUploading(false); }
  };

  const importImageUrls = async (urls: string[], roleTag: string): Promise<boolean> => {
    if (urls.length === 0 || importingUrls) return false;
    setImportingUrls(true);
    try {
      const items = await assetApi.importUrls({ urls, roleTag });
      state.setAssets((prev) => [...prev, ...items.map((a) => toUploadedAsset(a, roleTag))].slice(0, 8));
      notifyToast('success', `已安全导入 ${items.length} 张参考图`);
      return true;
    } catch (err) { notifyToast('error', resolveFriendlyErrorZh(err)); return false; } finally { setImportingUrls(false); }
  };

  const updateAssetRoleTag = (assetId: string, roleTag: string) => {
    state.setAssets((prev) => prev.map((a) => (a.id === assetId ? { ...a, roleTag } : a)));
    void assetApi.updateRoleTag(assetId, roleTag).catch((err) => notifyToast('error', resolveFriendlyErrorZh(err)));
  };

  return { uploading, importingUrls, uploadFiles, importImageUrls, updateAssetRoleTag };
}
