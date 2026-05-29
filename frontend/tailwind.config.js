/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        cyber: {
          dark: '#030712',
          card: 'rgba(17, 24, 39, 0.7)',
          border: 'rgba(255, 255, 255, 0.08)',
          glow: 'rgba(99, 102, 241, 0.15)',
          red: '#ef4444',
          yellow: '#f59e0b',
          green: '#10b981',
          blue: '#3b82f6',
          indigo: '#6366f1'
        }
      },
      fontFamily: {
        sans: ['Outfit', 'Inter', 'sans-serif'],
      },
      boxShadow: {
        'cyber-glow': '0 0 20px rgba(99, 102, 241, 0.25)',
        'cyber-danger': '0 0 20px rgba(239, 68, 68, 0.25)',
        'cyber-success': '0 0 20px rgba(16, 185, 129, 0.25)',
        'cyber-warning': '0 0 20px rgba(245, 158, 11, 0.25)',
      }
    },
  },
  plugins: [],
}
