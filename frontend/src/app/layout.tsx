import "@/styles/globals.css"

import { Providers } from "@/components/providers"
import { messages } from "@/lib/messages"

export const metadata = { title: messages.app.title }

export default function RootLayout({ children }: { children: React.ReactNode }) {
  // suppressHydrationWarning: next-themes sets the theme class on <html> before hydration.
  return (
    <html lang="en" className="h-full" suppressHydrationWarning>
      <body className="h-full font-sans antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  )
}
