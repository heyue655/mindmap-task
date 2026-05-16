"use client";
import { InputHTMLAttributes, forwardRef } from "react";

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ label, error, className = "", ...props }, ref) => (
    <div className="flex flex-col gap-1.5">
      {label && (
        <label className="text-xs font-medium text-gray-700 tracking-wide">
          {label}
        </label>
      )}
      <input
        ref={ref}
        className={`rounded-xl border px-3 py-2 text-sm outline-none transition-all duration-150
          focus:ring-2 focus:ring-offset-0
          ${error
            ? "border-red-400 focus:border-red-500 focus:ring-red-200"
            : "border-gray-200 focus:border-blue-500 focus:ring-blue-100"
          }
          placeholder:text-gray-400 text-gray-900
          ${className}`}
        {...props}
      />
      {error && <p className="text-xs text-red-500">{error}</p>}
    </div>
  )
);
Input.displayName = "Input";

/** 统一的 select 样式类名，供各处内联 select 复用 */
export const selectClassName =
  "w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 outline-none transition-all duration-150 focus:border-blue-500 focus:ring-2 focus:ring-blue-100 focus:ring-offset-0 cursor-pointer";
