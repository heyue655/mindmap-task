"use client";
import { useState, useEffect, useCallback } from "react";
import api from "@/lib/api";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { Input } from "@/components/ui/Input";
import dayjs from "dayjs";

interface Approval {
  id: number;
  type: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  comment?: string;       // 申请原因（由申请人填写，PATCH 不再覆写）
  rejectReason?: string;  // 审批意见 / 驳回原因（由审批人填写）
  changeRequest?: Record<string, any> | null;
  createdAt: string;
  requester: { id: number; name: string };
  approver: { id: number; name: string };
  task?: { id: number; title: string };
}

const typeLabel: Record<string, string> = {
  TASK_COMPLETE: "任务完成审批",
  TASK_EXTEND: "任务延期申请",
  TASK_MODIFICATION_REQUEST: "任务修改申请",
};
const statusLabel: Record<string, string> = { PENDING: "待审批", APPROVED: "已通过", REJECTED: "已拒绝" };
const statusColor: Record<string, string> = {
  PENDING: "bg-yellow-100 text-yellow-700",
  APPROVED: "bg-green-100 text-green-700",
  REJECTED: "bg-red-100 text-red-700",
};

const fieldLabel: Record<string, string> = {
  title: "任务标题",
  description: "任务描述",
  priority: "优先级",
  startDate: "开始日期",
  endDate: "截止日期",
  progress: "进度",
};
const priorityLabel: Record<string, string> = { low: "低", medium: "中", high: "高", urgent: "紧急" };

function formatFieldValue(key: string, value: any): string {
  if (value === null || value === undefined) return "（空）";
  if (key === "priority") return priorityLabel[value] ?? value;
  if ((key === "startDate" || key === "endDate") && value) {
    return dayjs(value).format("YYYY-MM-DD");
  }
  if (key === "progress") return `${value}%`;
  return String(value);
}

/** 修改内容高亮块 */
function ChangeRequestBlock({ changes }: { changes: Record<string, any> }) {
  const entries = Object.entries(changes).filter(([k]) => fieldLabel[k]);
  if (!entries.length) return null;
  return (
    <div className="rounded-xl border border-orange-200 bg-orange-50 px-3 py-2.5">
      <p className="mb-1.5 text-xs font-semibold text-orange-700">申请修改内容</p>
      <div className="space-y-1.5">
        {entries.map(([key, val]) => (
          <div key={key} className="flex items-center gap-2 text-xs">
            <span className="shrink-0 font-medium text-orange-600 w-16">{fieldLabel[key] ?? key}</span>
            <span className="rounded-md bg-orange-100 px-2 py-0.5 font-mono text-orange-800 break-all">
              {formatFieldValue(key, val)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function ApprovalsPage() {
  const [approvals, setApprovals] = useState<Approval[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<"mine" | "pending">("pending");

  // 审批弹窗
  const [selected, setSelected] = useState<Approval | null>(null);
  const [approveComment, setApproveComment] = useState("");
  const [acting, setActing] = useState(false);

  // 拒绝确认弹窗
  const [rejectMode, setRejectMode] = useState(false);
  const [rejectReason, setRejectReason] = useState("");

  const fetchApprovals = useCallback(async () => {
    try {
      const params: any = tab === "pending" ? { role: "approver", status: "PENDING" } : { role: "requester" };
      const res = await api.get("/approvals", { params });
      setApprovals(res.data.data || []);
    } finally {
      setLoading(false);
    }
  }, [tab]);

  useEffect(() => { fetchApprovals(); }, [fetchApprovals]);

  function openApproval(a: Approval) {
    setSelected(a);
    setApproveComment("");
    setRejectMode(false);
    setRejectReason("");
  }

  function closeApproval() {
    setSelected(null);
    setRejectMode(false);
    setRejectReason("");
  }

  async function handleApprove() {
    if (!selected) return;
    setActing(true);
    try {
      await api.patch(`/approvals/${selected.id}`, { status: "APPROVED", comment: approveComment });
      closeApproval();
      fetchApprovals();
    } finally {
      setActing(false);
    }
  }

  async function handleReject() {
    if (!selected || !rejectReason.trim()) return;
    setActing(true);
    try {
      await api.patch(`/approvals/${selected.id}`, { status: "REJECTED", rejectReason: rejectReason.trim() });
      closeApproval();
      fetchApprovals();
    } finally {
      setActing(false);
    }
  }

  return (
    <div className="p-6 max-w-3xl">
      {/* 页头 */}
      <div className="mb-6 flex items-center gap-3">
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-orange-100">
          <svg className="h-5 w-5 text-orange-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
        </div>
        <div>
          <h1 className="text-xl font-semibold text-gray-900">审批管理</h1>
          <p className="text-sm text-gray-500">处理任务相关的审批流程</p>
        </div>
      </div>

      {/* Tab */}
      <div className="flex gap-1 bg-gray-100 rounded-xl p-1 w-fit mb-6">
        {[["pending", "待我审批"], ["mine", "我的申请"]].map(([key, label]) => (
          <button
            key={key}
            onClick={() => setTab(key as any)}
            className={`px-4 py-1.5 rounded-lg text-sm font-medium transition-all duration-150 cursor-pointer ${
              tab === key ? "bg-white shadow-sm text-gray-900" : "text-gray-500 hover:text-gray-700"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="flex flex-col items-center justify-center py-20 text-gray-400">
          <span className="mb-2 inline-block h-5 w-5 animate-spin rounded-full border-2 border-gray-300 border-t-orange-500" />
          <span className="text-sm">加载中...</span>
        </div>
      ) : approvals.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-gray-400">
          <svg className="mb-3 h-12 w-12 text-gray-200" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
          </svg>
          <p className="text-sm">暂无审批记录</p>
        </div>
      ) : (
        <div className="space-y-3">
          {approvals.map((a) => (
            <div key={a.id} className="group bg-white rounded-2xl border border-gray-100 p-5 shadow-sm transition-shadow hover:shadow-md">
              <div className="flex items-start justify-between gap-4">
                <div className="flex-1 min-w-0">
                  {/* 标题行 */}
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-gray-900 truncate">
                      {a.task?.title ?? `审批 #${a.id}`}
                    </span>
                    <span className="text-xs bg-gray-100 text-gray-500 rounded-lg px-2 py-0.5 shrink-0">
                      {typeLabel[a.type] ?? a.type}
                    </span>
                    <span className={`text-xs rounded-lg px-2 py-0.5 font-medium shrink-0 ${statusColor[a.status]}`}>
                      {statusLabel[a.status]}
                    </span>
                  </div>

                  {/* 元信息 */}
                  <div className="mt-1.5 flex items-center gap-3 text-xs text-gray-400">
                    <span className="flex items-center gap-1">
                      <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                      </svg>
                      申请人：{a.requester.name}
                    </span>
                    <span>·</span>
                    <span>审批人：{a.approver.name}</span>
                    <span>·</span>
                    <span>{dayjs(a.createdAt).format("YYYY-MM-DD HH:mm")}</span>
                  </div>

                  {/* 申请原因（高亮）— comment 字段始终保留原始申请原因 */}
                  {a.comment && (
                    <div className="mt-3 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2.5">
                      <p className="text-xs font-semibold text-blue-700 mb-0.5">申请原因</p>
                      <p className="text-sm text-blue-900">{a.comment}</p>
                    </div>
                  )}

                  {/* 修改内容（高亮）*/}
                  {a.changeRequest && Object.keys(a.changeRequest).length > 0 && (
                    <div className="mt-2">
                      <ChangeRequestBlock changes={a.changeRequest} />
                    </div>
                  )}

                  {/* 审批结果（已处理后展示）*/}
                  {a.status !== "PENDING" && a.rejectReason && (
                    <div className={`mt-2 rounded-xl border px-3 py-2.5 ${
                      a.status === "APPROVED"
                        ? "border-green-200 bg-green-50"
                        : "border-red-200 bg-red-50"
                    }`}>
                      <p className={`text-xs font-semibold mb-0.5 ${
                        a.status === "APPROVED" ? "text-green-700" : "text-red-700"
                      }`}>
                        {a.status === "APPROVED" ? "审批意见" : "驳回原因"}
                      </p>
                      <p className={`text-sm ${
                        a.status === "APPROVED" ? "text-green-900" : "text-red-900"
                      }`}>
                        {a.rejectReason}
                      </p>
                    </div>
                  )}
                </div>

                {tab === "pending" && a.status === "PENDING" && (
                  <Button
                    size="sm"
                    className="shrink-0 bg-orange-500 hover:bg-orange-600 active:bg-orange-700 focus:ring-orange-400"
                    onClick={() => openApproval(a)}
                  >
                    去审批
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ── 审批弹窗（通过流程）── */}
      <Modal open={!!selected && !rejectMode} onClose={closeApproval} title="审批申请">
        {selected && (
          <div className="space-y-4">
            {/* 任务名 */}
            <div className="flex items-center gap-3 rounded-xl border border-gray-100 bg-gray-50 px-4 py-3">
              <svg className="h-4 w-4 shrink-0 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
              </svg>
              <div>
                <p className="text-xs text-gray-400">任务</p>
                <p className="text-sm font-medium text-gray-800">{selected.task?.title ?? `#${selected.id}`}</p>
              </div>
            </div>

            {/* 申请原因高亮 */}
            {selected.comment && (
              <div className="rounded-xl border border-blue-200 bg-blue-50 px-3 py-2.5">
                <p className="text-xs font-semibold text-blue-700 mb-0.5">申请原因</p>
                <p className="text-sm text-blue-900">{selected.comment}</p>
              </div>
            )}

            {/* 修改内容高亮 */}
            {selected.changeRequest && Object.keys(selected.changeRequest).length > 0 && (
              <ChangeRequestBlock changes={selected.changeRequest} />
            )}

            <Input
              label="审批意见（可选）"
              value={approveComment}
              onChange={(e) => setApproveComment(e.target.value)}
              placeholder="输入审批通过的备注（可留空）"
            />

            <div className="flex justify-end gap-2 pt-1">
              <Button variant="ghost" onClick={closeApproval}>取消</Button>
              <Button variant="danger" onClick={() => setRejectMode(true)}>拒绝</Button>
              <Button
                loading={acting}
                className="bg-green-600 hover:bg-green-700 active:bg-green-800 focus:ring-green-500"
                onClick={handleApprove}
              >
                通过
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* ── 拒绝确认弹窗 ── */}
      <Modal open={!!selected && rejectMode} onClose={() => setRejectMode(false)} title="拒绝申请">
        {selected && (
          <div className="space-y-4">
            {/* 警示头 */}
            <div className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3">
              <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-red-100">
                <svg className="h-4 w-4 text-red-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v4m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
                </svg>
              </div>
              <div>
                <p className="text-sm font-semibold text-red-800">确认拒绝此申请？</p>
                <p className="text-xs text-red-600 mt-0.5">
                  任务：{selected.task?.title ?? `#${selected.id}`}
                </p>
              </div>
            </div>

            {/* 申请原因（只读展示）*/}
            {selected.comment && (
              <div className="rounded-xl border border-blue-200 bg-blue-50 px-3 py-2.5">
                <p className="text-xs font-semibold text-blue-700 mb-0.5">申请原因</p>
                <p className="text-sm text-blue-900">{selected.comment}</p>
              </div>
            )}

            {/* 修改内容（只读展示）*/}
            {selected.changeRequest && Object.keys(selected.changeRequest).length > 0 && (
              <ChangeRequestBlock changes={selected.changeRequest} />
            )}

            {/* 驳回原因（必填）*/}
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium tracking-wide text-gray-700">
                驳回原因 <span className="text-red-500">*</span>
              </label>
              <textarea
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                rows={3}
                placeholder="请说明拒绝此申请的原因，将通知给申请人…"
                className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm text-gray-800 outline-none transition-all duration-150 focus:border-red-400 focus:ring-2 focus:ring-red-100 focus:ring-offset-0 resize-none placeholder:text-gray-400"
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <Button variant="ghost" onClick={() => setRejectMode(false)}>返回</Button>
              <Button
                variant="danger"
                loading={acting}
                onClick={handleReject}
                disabled={!rejectReason.trim()}
              >
                确认拒绝
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
