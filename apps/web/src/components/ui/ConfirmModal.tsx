// Reusable double-confirmation modal protecting irreversible destructive actions across the platform.
import { AlertTriangle } from 'lucide-react';
import { Badge } from './Badge';
import { Button } from './Button';
import { Modal } from './Modal';

export interface ConfirmModalProps {
  open: boolean;
  title: string;
  description: string;
  highlightLabel?: string;
  confirmText?: string;
  cancelText?: string;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: () => void | Promise<void>;
}

export function ConfirmModal({
  open,
  title,
  description,
  highlightLabel,
  confirmText = '确认删除',
  cancelText = '取消',
  busy = false,
  onCancel,
  onConfirm,
}: ConfirmModalProps) {
  return (
    <Modal
      open={open}
      title={title}
      subtitle="此操作不可撤销，请仔细核对后再确认"
      onClose={busy ? () => undefined : onCancel}
      maxWidthClass="max-w-md"
      footer={
        <>
          <Button variant="ghost" disabled={busy} onClick={onCancel}>
            {cancelText}
          </Button>
          <Button variant="danger" loading={busy} onClick={() => void onConfirm()}>
            {confirmText}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="p-3.5 rounded-xl bg-danger-bg text-danger text-xs flex items-start gap-2.5 leading-relaxed">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{description}</span>
        </div>
        {highlightLabel && (
          <div className="flex flex-wrap items-center gap-2 text-xs text-text-secondary">
            <span className="shrink-0">目标对象：</span>
            <Badge tone="danger" className="max-w-full overflow-hidden">
              <span className="truncate">{highlightLabel}</span>
            </Badge>
          </div>
        )}
      </div>
    </Modal>
  );
}
