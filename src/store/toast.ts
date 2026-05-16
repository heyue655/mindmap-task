import { create } from "zustand";

export type ToastType = "success" | "error" | "info";

export interface ToastItem {
  id: number;
  type: ToastType;
  message: string;
}

interface ToastState {
  toasts: ToastItem[];
  show: (message: string, type?: ToastType) => void;
  remove: (id: number) => void;
}

let _nextId = 1;

export const useToastStore = create<ToastState>((set) => ({
  toasts: [],
  show(message, type = "info") {
    const id = _nextId++;
    set((s) => ({ toasts: [...s.toasts, { id, type, message }] }));
    // 3 秒后自动消失
    setTimeout(() => {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    }, 3000);
  },
  remove(id) {
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
  },
}));

/** 在组件外部调用 toast 的便捷函数 */
export const toast = {
  success: (msg: string) => useToastStore.getState().show(msg, "success"),
  error:   (msg: string) => useToastStore.getState().show(msg, "error"),
  info:    (msg: string) => useToastStore.getState().show(msg, "info"),
};
