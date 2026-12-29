import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: false,
      includeAssets: [
        'manifest.webmanifest',
        'icons/icon.svg',
        'icons/icon-192.png',
        'icons/icon-512.png',
        'audio/marathi-happy-path.wav',
        'audio/marathi-low-confidence.wav',
        'audio/marathi-price-fallback.wav',
        'audio/marathi-blurry-photo.wav',
      ],
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,wav,webmanifest}'],
      },
    }),
  ],
});
