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
        'images/field-bg.jpg',
        'images/crop-tomato.jpg',
        'images/crop-onion.jpg',
        'audio/marathi-happy-path.mp3',
        'audio/marathi-low-confidence.mp3',
        'audio/marathi-price-fallback.mp3',
        'audio/marathi-blurry-photo.mp3',
      ],
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,jpg,svg,mp3,wav,webmanifest}'],
      },
    }),
  ],
});
