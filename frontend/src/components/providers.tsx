"use client"

import { Toaster } from "@/components/ui/sonner"
import { QueryProvider } from "@/lib/api/query-provider"

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <QueryProvider>
      {children}
      <Toaster />
    </QueryProvider>
  )
}
