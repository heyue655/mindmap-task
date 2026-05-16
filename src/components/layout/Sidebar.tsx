"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useAuthStore } from "@/store/auth";
import { useNotificationStore } from "@/store/notification";

const navItems = [
  { href: "/mindmap",         icon: "🗺️",  label: "思维导图" },
  { href: "/todos",           icon: "✅",  label: "我的待办" },
  { href: "/collaborations",  icon: "🤝",  label: "我的协作" },
  { href: "/follows",         icon: "👁️",  label: "我的关注" },
  { href: "/notifications",   icon: "🔔",  label: "消息通知" },
];

const adminItems = [
  { href: "/admin/departments", icon: "🏢", label: "部门管理" },
  { href: "/admin/users",       icon: "👥", label: "用户管理" },
];

export default function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const { user, clearAuth } = useAuthStore();
  const unreadCount = useNotificationStore((s) => s.unreadCount);
  const pendingApprovalCount = useNotificationStore((s) => s.pendingApprovalCount);
  const pendingCollaborationCount = useNotificationStore((s) => s.pendingCollaborationCount);
  const followsAlertCount = useNotificationStore((s) => s.followsAlertCount);

  function logout() {
    clearAuth();
    router.replace("/login");
  }

  const isActive = (href: string) => pathname.startsWith(href);

  return (
    <aside className="flex h-screen w-56 flex-col border-r border-gray-200 bg-white">
      {/* Logo */}
      <div className="flex items-center gap-2 border-b border-gray-100 px-4 py-4">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-sm font-bold text-white">M</div>
        <span className="text-sm font-semibold text-gray-800 leading-tight">思维导图<br/>任务管理</span>
      </div>

      {/* 主导航 */}
      <nav className="flex-1 overflow-y-auto px-2 py-3">
        <div className="mb-1 px-3 text-xs font-medium text-gray-400 uppercase tracking-wider">主菜单</div>
        {navItems.map((item) => (
          <Link key={item.href} href={item.href}
            className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors mb-0.5
              ${isActive(item.href) ? "bg-blue-50 text-blue-700 font-medium" : "text-gray-600 hover:bg-gray-50"}`}>
            <span className="text-base">{item.icon}</span>
            <span className="flex-1">{item.label}</span>

            {/* 消息通知：未读数量徽章 */}
            {item.href === "/notifications" && unreadCount > 0 && (
              <span className="rounded-full bg-red-500 px-1.5 py-0.5 text-xs text-white min-w-[18px] text-center">
                {unreadCount > 99 ? "99+" : unreadCount}
              </span>
            )}

            {/* 我的待办：待审批数量徽章 */}
            {item.href === "/todos" && pendingApprovalCount > 0 && (
              <span className="rounded-full bg-red-500 px-1.5 py-0.5 text-xs text-white min-w-[18px] text-center">
                {pendingApprovalCount > 99 ? "99+" : pendingApprovalCount}
              </span>
            )}

            {/* 我的协作：有未完成任务时显示红点 */}
            {item.href === "/collaborations" && pendingCollaborationCount > 0 && (
              <span className="h-2 w-2 rounded-full bg-red-500 flex-shrink-0" title={`${pendingCollaborationCount} 个未完成协作任务`} />
            )}

            {/* 我的关注：延期或有新反馈时显示强提醒徽章 */}
            {item.href === "/follows" && followsAlertCount > 0 && (
              <span
                className="relative flex-shrink-0"
                title={`${followsAlertCount} 条未读反馈`}
              >
                <span className="flex h-4 w-4 items-center justify-center rounded-full bg-red-500 text-[10px] font-bold text-white animate-pulse">
                  {followsAlertCount > 9 ? "9+" : followsAlertCount}
                </span>
              </span>
            )}
          </Link>
        ))}

        <div className="mt-4 mb-1 px-3 text-xs font-medium text-gray-400 uppercase tracking-wider">管理</div>
        {adminItems.map((item) => (
          <Link key={item.href} href={item.href}
            className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors mb-0.5
              ${isActive(item.href) ? "bg-blue-50 text-blue-700 font-medium" : "text-gray-600 hover:bg-gray-50"}`}>
            <span className="text-base">{item.icon}</span>
            <span>{item.label}</span>
          </Link>
        ))}
      </nav>

      {/* 用户信息 */}
      <div className="border-t border-gray-100 px-3 py-3">
        <div className="flex items-center gap-2 rounded-lg px-2 py-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-blue-100 text-sm font-semibold text-blue-700">
            {user?.name?.[0] ?? "U"}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-gray-800 truncate">{user?.name}</p>
            <p className="text-xs text-gray-400 truncate">{user?.department?.name ?? user?.position ?? user?.employeeId}</p>
          </div>
        </div>
        <button onClick={logout}
          className="mt-1 w-full rounded-lg px-3 py-1.5 text-xs text-gray-500 hover:bg-red-50 hover:text-red-600 transition-colors text-left">
          退出登录
        </button>
      </div>
    </aside>
  );
}
