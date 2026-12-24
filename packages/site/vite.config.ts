import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Prototype landing page. Base './' keeps it deployable to any static host
// (Cloudflare Pages, GitHub Pages) without path assumptions.
export default defineConfig({
  base: './',
  plugins: [
    react(),
    // the design brief in index.html is for whoever works on the page, not for its visitors
    { name: 'keep-the-brief', apply: 'build', transformIndexHtml: (html) => html.replace(/\s*<!-- brief[^]*?-->/, '') },
  ],
  server: { port: 5178, open: true },
})
