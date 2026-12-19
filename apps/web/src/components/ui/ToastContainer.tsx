// Floating toast notification stack rendering Chinese status banners.
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { useToastStore, type ToastTone } from '../../stores/toast.store';

const TONE_STYLE: Record<ToastTone, string> = {
  success: 'bg-success-bg text-success border-success/30',
  error: 'bg-danger-bg text-danger border-danger/30',
  warning: 'bg-warning-bg text-warning border-warning/30',
  info: 'bg-info-bg text-info border-info/30',
};

function ToastIcon({ tone }: { tone: ToastTone }) {
  if (tone === 'success') return <CheckCircle2 className="h-4 w-4 shrink-0" />;
  if (tone === 'error' || tone === 'warning') return <AlertCircle className="h-4 w-4 shrink-0" />;
  return <Info className="h-4 w-4 shrink-0" />;
}

export function ToastContainer() {
  const items = useToastStore((s) => s.items);
  const dismiss = useToastStore((s) => s.dismiss);
  if (items.length === 0) {
    return null;
  }
  return (
    <div aria-live="polite" className="fixed bottom-20 md:bottom-5 right-3 left-3 sm:left-auto sm:right-5 z-[60] flex flex-col gap-2 max-w-sm">
      {items.map((item) => (
        <div
          key={item.id}
          role="status"
          className={`flex items-start gap-2.5 px-4 py-3 rounded-xl border shadow-card text-sm font-medium ${TONE_STYLE[item.tone]}`}
        >
          <ToastIcon tone={item.tone} />
          <p className="flex-1 leading-snug">{item.message}</p>
          <button
            type="button"
            onClick={() => dismiss(item.id)}
            aria-label="关闭通知"
            className="opacity-70 hover:opacity-100 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      ))}
    </div>
  );
}
