/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: {
          950: '#0d1017',
          900: '#11151f',
          850: '#151a26',
          800: '#1a2030',
          700: '#242c3e',
          600: '#323c52',
          500: '#4a5670',
          400: '#8592ab',
          300: '#b8c2d4',
          200: '#dbe2ee',
        },
        accent: {
          400: '#8b9dff',
          500: '#6c7dff',
          600: '#5564e8',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', 'sans-serif'],
        serif: ['Georgia', 'Noto Serif SC', 'Songti SC', 'SimSun', 'serif'],
        mono: ['JetBrains Mono', 'SFMono-Regular', 'Consolas', 'monospace'],
      },
      boxShadow: {
        panel: '0 8px 32px rgba(0,0,0,.28)',
      },
    },
  },
  plugins: [],
}
