import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  base: './',
  optimizeDeps: { include: ['fflate', 'read-excel-file/browser', 'lucide-react', 'react-dom/client'] },
})
