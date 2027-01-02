import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: [
          '"Plus Jakarta Sans"',
          '"Noto Sans Devanagari"',
          'system-ui',
          '-apple-system',
          'BlinkMacSystemFont',
          '"Segoe UI"',
          'Roboto',
          'sans-serif',
        ],
      },
      colors: {
        soil: {
          50: '#F7F5EE',
          100: '#EFECE2',
          200: '#E5E0D5',
          600: '#536055',
          700: '#3D483F',
          900: '#1C241E',
        },
        leaf: {
          50: '#EEF5F0',
          100: '#DCEBE1',
          600: '#1E5235',
          700: '#163F28',
          800: '#0F2D1C',
        },
        sun: {
          50: '#FDF6EB',
          100: '#FAE8C8',
          600: '#C86D2D',
          700: '#9E4F1B',
        },
      },
    },
  },
  plugins: [],
};

export default config;
