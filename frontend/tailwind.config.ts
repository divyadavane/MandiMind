import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: [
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
          50: '#F7F8F3',
          100: '#ECEFE4',
          200: '#D6DEC7',
          900: '#162114',
        },
        leaf: {
          50: '#EDF8F0',
          100: '#D3F0DB',
          600: '#176B3A',
          700: '#12552E',
          800: '#0D4022',
        },
        sun: {
          50: '#FFF8E6',
          100: '#FDECC2',
          600: '#B45309',
          700: '#92400E',
        },
      },
    },
  },
  plugins: [],
};

export default config;
