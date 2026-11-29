"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function BusinessAdminLoginPage() {
  const router = useRouter();

  useEffect(() => {
    // AdminLayout handles both session checking and the built-in login / owner setup gate,
    // and redirects here upon sign-out. Navigating to /admin once signed in lands directly on the dashboard.
    fetch("/api/admin/auth", { cache: "no-store" })
      .then((res) => {
        if (res.ok) {
          router.replace("/admin");
        }
      })
      .catch(() => {});
  }, [router]);

  return null;
}
