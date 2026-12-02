import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  base: '/dashboard-app/',
  plugins: [react(), tailwindcss()],
  build: { outDir: '../public/dashboard-app', emptyOutDir: true },
  define: {
    'import.meta.env.VITE_ACCOUNT_API': JSON.stringify('/v1'),
    'import.meta.env.VITE_DUB_API': JSON.stringify('/pipeline-api'),
    'import.meta.env.VITE_LOCAL_AUTH': JSON.stringify('false'),
    'import.meta.env.VITE_STUDIO_URL': JSON.stringify(process.env.NEXT_PUBLIC_MAIN_APP_URL || 'https://isoqovjorabek2--th-labs-dubbing-web.modal.run'),
  },
})
