"use client";
import { useState, useRef, useMemo, useEffect } from "react";

export interface PickableUser {
  id: number;
  name: string;
  employeeId: string;
  department?: { name: string };
  email?: string;
}

interface UserPickerProps {
  /** All available users to search from */
  users: PickableUser[];
  /** Selected user id(s) */
  value: number[];
  onChange: (ids: number[]) => void;
  /** Allow selecting more than one user (default false = single) */
  multiple?: boolean;
  placeholder?: string;
  disabled?: boolean;
}

export function UserPicker({
  users,
  value,
  onChange,
  multiple = false,
  placeholder = "搜索姓名或工号…",
  disabled = false,
}: UserPickerProps) {
  const [input, setInput]           = useState("");
  const [open, setOpen]             = useState(false);
  const [highlight, setHighlight]   = useState(0);
  const inputRef                    = useRef<HTMLInputElement>(null);

  // Reset highlight when suggestions change
  useEffect(() => { setHighlight(0); }, [input]);

  const selected = useMemo(
    () => users.filter((u) => value.includes(u.id)),
    [users, value],
  );

  const suggestions = useMemo(() => {
    const q = input.trim().toLowerCase();
    if (!q) return [];
    return users
      .filter(
        (u) =>
          !value.includes(u.id) &&
          (u.name.toLowerCase().includes(q) ||
            u.employeeId.toLowerCase().includes(q) ||
            u.email?.toLowerCase().includes(q)),
      )
      .slice(0, 8);
  }, [input, users, value]);

  function add(user: PickableUser) {
    if (multiple) {
      onChange([...value, user.id]);
    } else {
      onChange([user.id]);
    }
    setInput("");
    setOpen(false);
    setHighlight(0);
    if (multiple) inputRef.current?.focus();
  }

  function remove(id: number) {
    onChange(value.filter((v) => v !== id));
  }

  const showInput = multiple || selected.length === 0;

  return (
    <div className="relative">
      {/* token box */}
      <div
        className={`flex flex-wrap gap-1.5 rounded-lg border px-2 py-1.5 min-h-[36px] transition-colors
          ${disabled ? "bg-gray-50 border-gray-100 cursor-not-allowed" : "border-gray-300 focus-within:border-indigo-400 cursor-text bg-white"}`}
        onClick={() => !disabled && inputRef.current?.focus()}
      >
        {selected.map((u) => (
          <span
            key={u.id}
            className="inline-flex items-center gap-1 rounded-md bg-indigo-100 px-2 py-0.5 text-xs text-indigo-700 font-medium"
          >
            {u.name}
            {!disabled && (
              <button
                type="button"
                onMouseDown={(e) => { e.preventDefault(); remove(u.id); }}
                className="ml-0.5 text-indigo-400 hover:text-indigo-700 leading-none"
              >
                ×
              </button>
            )}
          </span>
        ))}

        {showInput && !disabled && (
          <input
            ref={inputRef}
            type="text"
            value={input}
            onChange={(e) => { setInput(e.target.value); setOpen(true); }}
            onFocus={() => { if (input) setOpen(true); }}
            onBlur={() => setTimeout(() => setOpen(false), 150)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") { e.preventDefault(); setHighlight((h) => Math.min(h + 1, suggestions.length - 1)); }
              else if (e.key === "ArrowUp") { e.preventDefault(); setHighlight((h) => Math.max(h - 1, 0)); }
              else if (e.key === "Enter" && open && suggestions[highlight]) { e.preventDefault(); add(suggestions[highlight]); }
              else if (e.key === "Backspace" && !input && selected.length > 0) { remove(selected[selected.length - 1].id); }
            }}
            placeholder={selected.length === 0 ? placeholder : ""}
            className="flex-1 min-w-[120px] bg-transparent text-sm outline-none py-0.5 placeholder-gray-400"
          />
        )}
      </div>

      {/* dropdown */}
      {open && suggestions.length > 0 && (
        <div className="absolute z-50 w-full mt-1 rounded-lg border border-gray-200 bg-white shadow-lg overflow-hidden">
          {suggestions.map((u, idx) => (
            <div
              key={u.id}
              onMouseDown={() => add(u)}
              className={`flex items-center gap-2.5 px-3 py-2 cursor-pointer ${idx === highlight ? "bg-indigo-50 text-indigo-700" : "text-gray-700 hover:bg-gray-50"}`}
            >
              <div className="h-7 w-7 rounded-full bg-indigo-100 flex items-center justify-center text-xs font-semibold text-indigo-700 shrink-0">
                {u.name[0]}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium leading-tight">{u.name}</p>
                <p className="text-xs text-gray-400 truncate">
                  {u.employeeId}{u.department?.name ? ` · ${u.department.name}` : ""}
                </p>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
