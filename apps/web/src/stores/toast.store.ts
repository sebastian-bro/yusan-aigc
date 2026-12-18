// Global toast notification store for concise actionable Chinese feedback messages.
import { create } from 'zustand';

export type ToastTone = 'success' | 'error' | 'warning' | 'info';

export interface ToastItem {
  id: string;
  tone: ToastTone;
  message: string;
}

interface ToastState {
  items: ToastItem[];
  push: (tone: ToastTone, message: string) => void;
  dismiss: (id: string) => void;
}

let toastSeq = 0;

export const useToastStore = create<ToastState>((set) => ({
  items: [],
  push: (tone, message) => {
    toastSeq += 1;
    const id = `toast-${toastSeq}`;
    set((state) => ({ items: [...state.items.slice(-3), { id, tone, message }] }));
    setTimeout(() => {
      set((state) => ({ items: state.items.filter((item) => item.id !== id) }));
    }, 4000);
  },
  dismiss: (id) => set((state) => ({ items: state.items.filter((item) => item.id !== id) })),
}));

export function notifyToast(tone: ToastTone, message: string): void {
  useToastStore.getState().push(tone, message);
}
