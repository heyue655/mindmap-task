"use client";
import { useEffect } from "react";
import { useRouter, usePathname } from "next/navigation";
import { useAuthStore } from "@/store/auth";

export default function AuthProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { user, hydrate } = useAuthStore();

  useEffect(() => {
    hydrate();
  }, []);

  useEffect(() => {
    const token = localStorage.getItem("token");
    const isAuthPage = pathname.startsWith("/login") || pathname.startsWith("/register");
    if (!token && !isAuthPage) {
      router.replace("/login");
    }
    if (token && isAuthPage) {
      router.replace("/mindmap");
    }
  }, [pathname]);

  return <>{children}</>;
}
