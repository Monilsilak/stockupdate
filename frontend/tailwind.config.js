/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: { ink: '#0F172A', paper: '#F8FAFC', best: '#10B981', warn: '#F59E0B', danger: '#F43F5E', brand: '#6366F1' },
      borderRadius: { card: '16px' },
      fontFamily: { sans: ['Inter', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'] },
    },
  },
  plugins: [],
};
