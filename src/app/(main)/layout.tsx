"use client";
import { useEffect } from "react";
import Sidebar from "@/components/layout/Sidebar";
import AuthProvider from "@/components/layout/AuthProvider";
import { useNotificationStore } from "@/store/notification";
import { ToastContainer } from "@/components/ui/Toast";
import api from "@/lib/api";

function NotificationPoller({ children }: { children: React.ReactNode }) {
  const setNotifications = useNotificationStore((s) => s.setNotifications);
  const setPendingCollaborationCount = useNotificationStore((s) => s.setPendingCollaborationCount);
  const setFollowsAlertCount = useNotificationStore((s) => s.setFollowsAlertCount);
  const setPendingApprovalCount = useNotificationStore((s) => s.setPendingApprovalCount);

  useEffect(() => {
    async function poll() {
      try {
        // 轮询通知
        const res = await api.get("/notifications?unread=false");
        const { notifications, unreadCount } = res.data.data;
        setNotifications(notifications, unreadCount);
      } catch {}

      try {
        // 轮询协作徽章：未完成的协作任务数
        const res = await api.get("/collaborations/badge");
        setPendingCollaborationCount(res.data.data.pendingCount);
      } catch {}

      try {
        // 轮询关注徽章：基于 readMap 的未读反馈总数
        const readMap = typeof window !== "undefined"
          ? localStorage.getItem("follows_read_map") ?? "{}"
          : "{}";
        const url = `/follows/badge?readMap=${encodeURIComponent(readMap)}`;
        const res = await api.get(url);
        setFollowsAlertCount(res.data.data.totalUnreadFeedback);
      } catch {}

      try {
        // 轮询待审批数量：驱动"我的待办"红点
        const res = await api.get("/approvals", { params: { role: "approver", status: "PENDING" } });
        setPendingApprovalCount((res.data.data ?? []).length);
      } catch {}
    }

    poll();
    const id = setInterval(poll, 30000); // 轮询30s
    return () => clearInterval(id);
  }, []);

  return <>{children}</>;
}

export default function MainLayout({ children }: { children: React.ReactNode }) {
  return (
    <AuthProvider>
      <NotificationPoller>
        <div className="flex h-screen overflow-hidden bg-gray-50">
          <Sidebar />
          <main className="flex-1 overflow-auto">{children}</main>
          <ToastContainer />
        </div>
      </NotificationPoller>
    </AuthProvider>
  );
}
