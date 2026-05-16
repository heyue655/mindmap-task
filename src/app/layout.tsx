import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "思维导图任务管理系统",
  description: "基于思维导图的任务管理系统",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body suppressHydrationWarning>{children}</body>
    </html>
  );
}
