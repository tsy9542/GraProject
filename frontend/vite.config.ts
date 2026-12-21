import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// 開發時把 /api 轉給 FastAPI（預設 8000 埠）
export default defineConfig({
  plugins: [react()],
  // GitHub Pages 的網址是 /GraProject/，由 workflow 設定 BASE_PATH
  base: process.env.BASE_PATH ?? '/',
  // 程式編輯器（CodeMirror）已拆成延遲載入的獨立檔案
  build: { chunkSizeWarningLimit: 900 },
  server: {
    proxy: { '/api': process.env.API_URL ?? 'http://127.0.0.1:8000' },
    fs: { allow: ['..'] }, // 展示版直接讀取 api/app/data/questions.json 題庫
  },
})
