"use client";
import { useToastStore } from "@/store/toast";

const iconMap = {
  success: "✓",
  error:   "✕",
  info:    "ℹ",
};

const colorMap = {
  success: "bg-green-600",
  error:   "bg-red-500",
  info:    "bg-blue-600",
};

/**
 * 全局 Toast 容器，挂载在 MainLayout 中。
 * 使用：import { toast } from "@/store/toast"; toast.success("操作成功");
 */
export function ToastContainer() {
  const { toasts, remove } = useToastStore();
  if (toasts.length === 0) return null;
  return (
    <div className="fixed bottom-6 right-6 z-[9999] flex flex-col gap-2 pointer-events-none">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`flex items-center gap-3 px-4 py-3 rounded-xl shadow-lg text-white text-sm font-medium pointer-events-auto
            ${colorMap[t.type]} animate-fade-in`}
        >
          <span className="text-base leading-none">{iconMap[t.type]}</span>
          <span>{t.message}</span>
          <button
            onClick={() => remove(t.id)}
            className="ml-2 opacity-70 hover:opacity-100 text-lg leading-none"
          >
            ×
          </button>
        </div>
      ))}
    </div>
  );
}
