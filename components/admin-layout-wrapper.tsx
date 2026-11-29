'use client'

import { usePathname } from 'next/navigation'
import { useEffect, useState } from 'react'
import { SiteHeader } from "@/components/site-header"
import { SiteFooter } from "@/components/site-footer"

export function AdminLayoutWrapper({
  children,
  hostname = ""
}: {
  children: React.ReactNode
  hostname?: string
}) {
  const pathname = usePathname()

  const initialIsAdmin =
    hostname.toLowerCase().startsWith("admin.") ||
    hostname.toLowerCase().includes("admin.akubrecah.com")

  const [isAdminDomain, setIsAdminDomain] = useState(initialIsAdmin)

  useEffect(() => {
    if (typeof window !== "undefined") {
      const host = window.location.hostname.toLowerCase()
      setIsAdminDomain(host.startsWith("admin.") || host.includes("admin.akubrecah.com"))
    }
  }, [])

  const isStandalonePage =
    pathname?.startsWith('/remotion-demo') ||
    pathname?.startsWith('/admin') ||
    isAdminDomain

  if (isStandalonePage) {
    return (
      <main id="main-content" className="flex-grow flex flex-col w-full min-h-screen min-w-0">
        {children}
      </main>
    )
  }

  return (
    <div className="flex flex-col min-h-screen bg-background text-foreground">
      <SiteHeader />
      <main id="main-content" className="flex-grow flex-1 flex flex-col w-full pt-16">
        {children}
      </main>
      <SiteFooter />
    </div>
  )
}
