export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        // Theme-aware: text-white / bg-white/10 flip to dark ink in the light theme.
        white: 'rgb(var(--m-fg-rgb) / <alpha-value>)',
        primary: {
          50: '#faf4ef',
          100: '#f3e4d6',
          200: '#e6c4a8',
          300: '#d9a47a',
          400: '#f0aa5c',
          500: '#e99a44',
          600: '#d4862f',
          700: '#884f30',
          800: '#683b24',
          900: '#482818',
        },
        brand: {
          orange: '#e99a44',
          anthracite: '#15181d',
          white: '#ebe5db',
          gray: '#20242b',
          darkGray: '#2f353e',
        },
        cpc: {
          bg: 'var(--m-bg)',
          card: 'var(--m-card)',
          line: 'var(--m-line)',
          copper: 'var(--m-accent)',
          copperLight: 'var(--m-accent-strong)',
          text: 'var(--m-text)',
          muted: 'var(--m-muted)',
          onCopper: '#1b120c',
          page: 'var(--m-page)',
        },
        dark: {
          50: '#F9FAFB',
          100: '#D1D5DB',
          200: '#9CA3AF',
          300: '#6B7280',
          400: '#4B5563',
          500: '#374151',
          600: '#3E4651',
          700: '#20242b',
          800: '#15181d',
          900: '#0b0d10',
        },
        success: {
          500: '#39B980',
          600: '#2E9A6A',
        },
        warning: {
          500: '#F59E0B',
          600: '#D97706',
        },
        danger: {
          500: '#EF4444',
          600: '#DC2626',
        },
        info: {
          500: '#3B82F6',
          600: '#2563EB',
        }
      },
      fontFamily: {
        sans: ['system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'Inter', 'sans-serif'],
      },
      letterSpacing: {
        tight: '-0.02em',
        tighter: '-0.04em',
      },
      boxShadow: {
        'premium': '0 4px 20px rgba(0, 0, 0, 0.08)',
        'premium-lg': '0 8px 32px rgba(0, 0, 0, 0.12)',
        'orange': '0 4px 12px rgba(200, 121, 74, 0.3)',
      },
      maxWidth: {
        phone: '430px',
      },
    },
  },
  plugins: [],
}
