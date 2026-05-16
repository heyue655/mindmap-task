"use client";
import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import api from "@/lib/api";
import { useAuthStore } from "@/store/auth";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";

export default function RegisterPage() {
  const router = useRouter();
  const setAuth = useAuthStore((s) => s.setAuth);
  const [departments, setDepartments] = useState<any[]>([]);
  const [form, setForm] = useState({
    name: "", employeeId: "", email: "", password: "",
    gender: "", position: "", departmentId: "",
  });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  // 平铺部门树用于 select
  function flattenDepts(nodes: any[], level = 0): any[] {
    return nodes.flatMap((n) => [
      { id: n.id, name: "　".repeat(level) + n.name },
      ...flattenDepts(n.children ?? [], level + 1),
    ]);
  }

  useEffect(() => {
    api.get("/departments").then((r) => setDepartments(flattenDepts(r.data.data))).catch(() => {});
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const payload = { ...form, departmentId: form.departmentId || undefined, gender: form.gender || undefined, position: form.position || undefined };
      const res = await api.post("/auth/register", payload);
      const { user, token } = res.data.data;
      setAuth(user, token);
      router.replace("/mindmap");
    } catch (err: any) {
      setError(err.response?.data?.error?.message ?? "注册失败，请重试");
    } finally {
      setLoading(false);
    }
  }

  const f = (k: string, v: string) => setForm((p) => ({ ...p, [k]: v }));

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-blue-50 to-indigo-100 py-10">
      <div className="w-full max-w-md rounded-2xl bg-white p-8 shadow-xl">
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-blue-600 text-white text-2xl font-bold">M</div>
          <h1 className="text-xl font-bold text-gray-800">创建账号</h1>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-3">
          <div className="grid grid-cols-2 gap-3">
            <Input label="姓名 *" placeholder="请输入姓名" value={form.name} onChange={(e) => f("name", e.target.value)} required />
            <Input label="工号 *" placeholder="员工工号" value={form.employeeId} onChange={(e) => f("employeeId", e.target.value)} required />
          </div>
          <Input label="邮箱 *" type="email" placeholder="用于登录" value={form.email} onChange={(e) => f("email", e.target.value)} required />
          <Input label="密码 *" type="password" placeholder="不少于6位" value={form.password} onChange={(e) => f("password", e.target.value)} required />
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label className="text-sm font-medium text-gray-700">性别</label>
              <select value={form.gender} onChange={(e) => f("gender", e.target.value)}
                className="rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500">
                <option value="">请选择</option>
                <option value="male">男</option>
                <option value="female">女</option>
              </select>
            </div>
            <Input label="岗位" placeholder="如：产品经理" value={form.position} onChange={(e) => f("position", e.target.value)} />
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-sm font-medium text-gray-700">部门</label>
            <select value={form.departmentId} onChange={(e) => f("departmentId", e.target.value)}
              className="rounded-lg border border-gray-300 px-3 py-2 text-sm outline-none focus:border-blue-500">
              <option value="">请选择部门</option>
              {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </div>

          {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">{error}</p>}
          <Button type="submit" loading={loading} className="mt-2 w-full" size="lg">注册</Button>
        </form>

        <p className="mt-4 text-center text-sm text-gray-500">
          已有账号？{" "}
          <Link href="/login" className="font-medium text-blue-600 hover:underline">立即登录</Link>
        </p>
      </div>
    </div>
  );
}
