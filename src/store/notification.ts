import { create } from "zustand";

interface Notification {
  id: number;
  type: string;
  title: string;
  content: string;
  isRead: boolean;
  relatedId?: number;
  createdAt: string;
}

interface NotificationState {
  notifications: Notification[];
  unreadCount: number;
  pendingApprovalCount: number;
  // 我的协作：未完成的协作任务数
  pendingCollaborationCount: number;
  // 我的关注：未读反馈条目总数
  followsAlertCount: number;
  setNotifications: (notifications: Notification[], unreadCount: number) => void;
  markRead: (ids?: number[]) => void;
  setPendingApprovalCount: (count: number) => void;
  setPendingCollaborationCount: (count: number) => void;
  setFollowsAlertCount: (count: number) => void;
  /** 用户打开了一个任务抽屉，消费了 n 条未读反馈，徽章 -n（最低为 0） */
  decrementFollowsAlertBy: (n: number) => void;
}

export const useNotificationStore = create<NotificationState>((set, get) => ({
  notifications: [],
  unreadCount: 0,
  pendingApprovalCount: 0,
  pendingCollaborationCount: 0,
  followsAlertCount: 0,
  setNotifications: (notifications, unreadCount) => set({ notifications, unreadCount }),
  markRead: (ids) => {
    const { notifications } = get();
    const updated = notifications.map((n) =>
      !ids || ids.includes(n.id) ? { ...n, isRead: true } : n
    );
    const unreadCount = updated.filter((n) => !n.isRead).length;
    set({ notifications: updated, unreadCount });
  },
  setPendingApprovalCount: (count) => set({ pendingApprovalCount: count }),
  setPendingCollaborationCount: (count) => set({ pendingCollaborationCount: count }),
  setFollowsAlertCount: (count) => set({ followsAlertCount: count }),
  decrementFollowsAlertBy: (n) =>
    set((s) => ({ followsAlertCount: Math.max(0, s.followsAlertCount - n) })),
}));
