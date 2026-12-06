import "@/styles/globals.css"

import { Providers } from "@/components/providers"

export const metadata = { title: "Site picture" }

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="h-full">
      <body className="h-full font-sans antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  )
}
