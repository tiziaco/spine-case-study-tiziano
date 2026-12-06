import type { NextConfig } from "next"

const isDev = process.env.NODE_ENV === "development"

const config: NextConfig = {
  turbopack: {
    rules: {
      "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" },
    },
  },
  // Rewrites are not supported with output: "export", and `next dev` errors on an export.
  // So: in the build, export plain files to out/ (FastAPI serves them); in development, rewrite /api.
  ...(isDev
    ? { rewrites: async () => [{ source: "/api/:path*", destination: "http://localhost:8000/api/:path*" }] }
    : { output: "export" }),
}

export default config
