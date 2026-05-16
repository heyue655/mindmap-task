"use client";
import { useState, useEffect } from "react";
import api from "@/lib/api";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { toast } from "@/store/toast";

interface Department {
  id: number;
  name: string;
  code?: string;
  parentId?: number;
  parent?: { id: number; name: string };
  _count?: { children: number; users: number };
}

export default function DepartmentsPage() {
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [editTarget, setEditTarget] = useState<Department | null>(null);
  const [form, setForm] = useState({ name: "", parentId: "" });
  const [saving, setSaving] = useState(false);
  const [deleteConfirmId, setDeleteConfirmId] = useState<number | null>(null);

  async function fetchDepartments() {
    try {
      const res = await api.get("/departments");
      // API now returns a flat list (no tree), each item includes parent + _count
      setDepartments(res.data.data || []);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { fetchDepartments(); }, []);

  function openCreate() {
    setForm({ name: "", parentId: "" });
    setEditTarget(null);
    setShowCreate(true);
  }

  function openEdit(d: Department) {
    setForm({ name: d.name, parentId: d.parentId ? String(d.parentId) : "" });
    setEditTarget(d);
    setShowCreate(true);
  }

  async function handleSave() {
    if (!form.name.trim()) return;
    setSaving(true);
    try {
      const payload = {
        name: form.name,
        parentId: form.parentId ? Number(form.parentId) : undefined,
      };
      if (editTarget) {
        await api.patch(`/departments/${editTarget.id}`, payload);
      } else {
        await api.post("/departments", payload);
      }
      setShowCreate(false);
      fetchDepartments();
    } catch (e: any) {
      const msg = e?.response?.data?.error?.message ?? "操作失败，请稍后重试";
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: number) {
    try {
      await api.delete(`/departments/${id}`);
      fetchDepartments();
    } catch (e: any) {
      const msg = e?.response?.data?.error?.message ?? "删除失败，请稍后重试";
      toast.error(msg);
    }
  }

  return (
    <div className="p-6">
      <ConfirmDialog
        open={deleteConfirmId !== null}
        title="删除部门"
        message="确定删除该部门？此操作不可撤销。"
        confirmText="删除"
        danger
        onConfirm={() => { if (deleteConfirmId !== null) handleDelete(deleteConfirmId); setDeleteConfirmId(null); }}
        onCancel={() => setDeleteConfirmId(null)}
      />
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-xl font-semibold text-gray-900">部门管理</h1>
          <p className="text-sm text-gray-500 mt-1">管理组织架构中的部门</p>
        </div>
        <Button onClick={openCreate}>+ 新建部门</Button>
      </div>

      {loading ? (
        <div className="text-center py-16 text-gray-400">加载中...</div>
      ) : departments.length === 0 ? (
        <div className="text-center py-16 text-gray-400">暂无部门</div>
      ) : (
        <div className="bg-white rounded-lg border border-gray-200 overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-gray-500 text-xs uppercase">
              <tr>
                <th className="px-4 py-3 text-left">部门名称</th>
                <th className="px-4 py-3 text-left">编号</th>
                <th className="px-4 py-3 text-left">上级部门</th>
                <th className="px-4 py-3 text-left">子部门数</th>
                <th className="px-4 py-3 text-left">成员数</th>
                <th className="px-4 py-3 text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {departments.map(d => (
                <tr key={d.id} className="hover:bg-gray-50">
                   <td className="px-4 py-3 font-medium text-gray-900">
                      {d.parentId && <span className="text-gray-300 mr-1">└</span>}
                      {d.name}
                    </td>
                  <td className="px-4 py-3 text-gray-500">{d.code ?? "-"}</td>
                  <td className="px-4 py-3 text-gray-500">{d.parent?.name ?? "-"}</td>
                  <td className="px-4 py-3 text-gray-500">{d._count?.children ?? 0}</td>
                  <td className="px-4 py-3 text-gray-500">{d._count?.users ?? 0}</td>
                  <td className="px-4 py-3 text-right">
                    <button onClick={() => openEdit(d)} className="text-blue-600 hover:underline text-xs mr-3">编辑</button>
                    <button onClick={() => setDeleteConfirmId(d.id)} className="text-red-500 hover:underline text-xs">删除</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={showCreate} onClose={() => setShowCreate(false)} title={editTarget ? "编辑部门" : "新建部门"}>
        <div className="space-y-4">
          <Input
            label="部门名称"
            value={form.name}
            onChange={e => setForm({ ...form, name: e.target.value })}
            placeholder="输入部门名称"
          />
          {/* 编辑时展示系统生成的编号（只读） */}
          {editTarget?.code && (
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">部门编号</label>
              <div className="w-full rounded-md border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-500 select-all">
                {editTarget.code}
                <span className="ml-2 text-xs text-gray-400">（系统自动生成，不可修改）</span>
              </div>
            </div>
          )}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">上级部门（可选）</label>
            <select
              value={form.parentId}
              onChange={e => setForm({ ...form, parentId: e.target.value })}
              className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="">无（顶级部门）</option>
              {departments
                .filter(d => !editTarget || d.id !== editTarget.id)
                .map(d => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))
              }
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setShowCreate(false)}>取消</Button>
            <Button onClick={handleSave} loading={saving}>保存</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
