"use client";
import { useState, useEffect } from "react";
import api from "@/lib/api";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";

interface UserRole {
  role: { id: number; name: string };
}

interface User {
  id: number;
  name: string;
  email: string;
  employeeId?: string;
  position?: string;
  gender?: string;
  department?: { id: number; name: string };
  manager?: { id: number; name: string };
  managerId?: number;
  userRoles?: UserRole[];
}

interface Department {
  id: number;
  name: string;
  parentId?: number;
}

const emptyCreateForm = { name: "", email: "", password: "", employeeId: "", position: "", gender: "", departmentId: "", managerId: "" };
const emptyEditForm = { name: "", position: "", gender: "", departmentId: "", managerId: "" };

export default function UsersPage() {
  const [users, setUsers] = useState<User[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading] = useState(true);

  // create
  const [showCreate, setShowCreate] = useState(false);
  const [createForm, setCreateForm] = useState(emptyCreateForm);
  const [saving, setSaving] = useState(false);

  // edit
  const [editTarget, setEditTarget] = useState<User | null>(null);
  const [editForm, setEditForm] = useState(emptyEditForm);
  const [editSaving, setEditSaving] = useState(false);

  const [search, setSearch] = useState("");

  async function fetchAll() {
    try {
      const [uRes, dRes] = await Promise.all([
        api.get("/users"),
        api.get("/departments"),
      ]);
      setUsers(uRes.data.data || []);
      setDepartments(dRes.data.data || []);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { fetchAll(); }, []);

  async function handleCreate() {
    if (!createForm.name.trim() || !createForm.email.trim() || !createForm.password.trim()) return;
    setSaving(true);
    try {
      await api.post("/auth/register", {
        name: createForm.name,
        email: createForm.email,
        password: createForm.password,
        employeeId: createForm.employeeId || undefined,
        position: createForm.position || undefined,
        gender: createForm.gender || undefined,
        departmentId: createForm.departmentId ? Number(createForm.departmentId) : undefined,
        managerId: createForm.managerId ? Number(createForm.managerId) : undefined,
      });
      setShowCreate(false);
      setCreateForm(emptyCreateForm);
      fetchAll();
    } finally {
      setSaving(false);
    }
  }

  function openEdit(u: User) {
    setEditTarget(u);
    setEditForm({
      name: u.name,
      position: u.position ?? "",
      gender: u.gender ?? "",
      departmentId: u.department?.id ? String(u.department.id) : "",
      managerId: u.managerId ? String(u.managerId) : "",
    });
  }

  async function handleEdit() {
    if (!editTarget) return;
    setEditSaving(true);
    try {
      await api.patch(`/users/${editTarget.id}`, {
        name: editForm.name || undefined,
        position: editForm.position || null,
        gender: editForm.gender || null,
        departmentId: editForm.departmentId ? Number(editForm.departmentId) : null,
        managerId: editForm.managerId ? Number(editForm.managerId) : null,
      });
      setEditTarget(null);
      fetchAll();
    } finally {
      setEditSaving(false);
    }
  }

  const filtered = users.filter(u =>
    !search || u.name.includes(search) || u.email.includes(search)
  );

  const selectClass = "w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500";

  return (
    <div className="p-6">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-xl font-semibold text-gray-900">用户管理</h1>
          <p className="text-sm text-gray-500 mt-1">管理系统内所有用户</p>
        </div>
        <Button onClick={() => setShowCreate(true)}>+ 新建用户</Button>
      </div>

      <div className="mb-4 max-w-sm">
        <Input
          placeholder="搜索姓名或邮箱..."
          value={search}
          onChange={e => setSearch(e.target.value)}
        />
      </div>

      {loading ? (
        <div className="text-center py-16 text-gray-400">加载中...</div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-16 text-gray-400">暂无用户</div>
      ) : (
        <div className="bg-white rounded-lg border border-gray-200 overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-gray-500 text-xs uppercase">
              <tr>
                <th className="px-4 py-3 text-left">姓名</th>
                <th className="px-4 py-3 text-left">邮箱</th>
                <th className="px-4 py-3 text-left">工号</th>
                <th className="px-4 py-3 text-left">部门</th>
                <th className="px-4 py-3 text-left">直属上级</th>
                <th className="px-4 py-3 text-left">角色</th>
                <th className="px-4 py-3 text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {filtered.map(u => (
                <tr key={u.id} className="hover:bg-gray-50">
                  <td className="px-4 py-3 font-medium text-gray-900">{u.name}</td>
                  <td className="px-4 py-3 text-gray-500">{u.email}</td>
                  <td className="px-4 py-3 text-gray-500">{u.employeeId ?? "-"}</td>
                  <td className="px-4 py-3 text-gray-500">{u.department?.name ?? "-"}</td>
                  <td className="px-4 py-3 text-gray-500">{u.manager?.name ?? "-"}</td>
                  <td className="px-4 py-3 text-gray-500">
                    {u.userRoles && u.userRoles.length > 0
                      ? u.userRoles.map(r => r.role.name).join(", ")
                      : "-"}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button onClick={() => openEdit(u)} className="text-blue-600 hover:underline text-xs">编辑</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* 新建用户 Modal */}
      <Modal open={showCreate} onClose={() => setShowCreate(false)} title="新建用户">
        <div className="space-y-4">
          <Input label="姓名" value={createForm.name} onChange={e => setCreateForm({ ...createForm, name: e.target.value })} placeholder="输入姓名" />
          <Input label="邮箱" type="email" value={createForm.email} onChange={e => setCreateForm({ ...createForm, email: e.target.value })} placeholder="输入邮箱" />
          <Input label="密码" type="password" value={createForm.password} onChange={e => setCreateForm({ ...createForm, password: e.target.value })} placeholder="输入初始密码（至少6位）" />
          <Input label="工号（可选）" value={createForm.employeeId} onChange={e => setCreateForm({ ...createForm, employeeId: e.target.value })} placeholder="如 EMP001" />
          <Input label="岗位（可选）" value={createForm.position} onChange={e => setCreateForm({ ...createForm, position: e.target.value })} placeholder="如 产品经理" />
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">性别（可选）</label>
            <select value={createForm.gender} onChange={e => setCreateForm({ ...createForm, gender: e.target.value })} className={selectClass}>
              <option value="">不填写</option>
              <option value="male">男</option>
              <option value="female">女</option>
              <option value="other">其他</option>
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">部门（可选）</label>
            <select value={createForm.departmentId} onChange={e => setCreateForm({ ...createForm, departmentId: e.target.value })} className={selectClass}>
              <option value="">不分配</option>
              {departments.map(d => (
                <option key={d.id} value={d.id}>{d.parentId ? `└ ${d.name}` : d.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">直属上级（可选）</label>
            <select value={createForm.managerId} onChange={e => setCreateForm({ ...createForm, managerId: e.target.value })} className={selectClass}>
              <option value="">无</option>
              {users.map(u => (
                <option key={u.id} value={u.id}>{u.name}（{u.employeeId ?? u.email}）</option>
              ))}
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setShowCreate(false)}>取消</Button>
            <Button onClick={handleCreate} loading={saving}>创建</Button>
          </div>
        </div>
      </Modal>

      {/* 编辑用户 Modal */}
      <Modal open={!!editTarget} onClose={() => setEditTarget(null)} title="编辑用户">
        <div className="space-y-4">
          <Input label="姓名" value={editForm.name} onChange={e => setEditForm({ ...editForm, name: e.target.value })} placeholder="输入姓名" />
          <Input label="岗位（可选）" value={editForm.position} onChange={e => setEditForm({ ...editForm, position: e.target.value })} placeholder="如 产品经理" />
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">性别（可选）</label>
            <select value={editForm.gender} onChange={e => setEditForm({ ...editForm, gender: e.target.value })} className={selectClass}>
              <option value="">不填写</option>
              <option value="male">男</option>
              <option value="female">女</option>
              <option value="other">其他</option>
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">部门（可选）</label>
            <select value={editForm.departmentId} onChange={e => setEditForm({ ...editForm, departmentId: e.target.value })} className={selectClass}>
              <option value="">不分配</option>
              {departments.map(d => (
                <option key={d.id} value={d.id}>{d.parentId ? `└ ${d.name}` : d.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">直属上级（可选）</label>
            <select value={editForm.managerId} onChange={e => setEditForm({ ...editForm, managerId: e.target.value })} className={selectClass}>
              <option value="">无</option>
              {users
                .filter(u => u.id !== editTarget?.id)
                .map(u => (
                  <option key={u.id} value={u.id}>{u.name}（{u.employeeId ?? u.email}）</option>
                ))}
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setEditTarget(null)}>取消</Button>
            <Button onClick={handleEdit} loading={editSaving}>保存</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
