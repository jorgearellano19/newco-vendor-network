import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
// API_PORT (not PORT): preview tools often inject PORT for the web server itself.
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, strictPort: true, proxy: { '/api': `http://localhost:${process.env.API_PORT ?? 3001}` } },
});
