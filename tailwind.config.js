/** @type {import('tailwindcss').Config} */
export default {
    darkMode: 'class', // 👈 Force dark mode via the "dark" class
    content: [
      "./app/**/*.{js,ts,jsx,tsx,mdx}",
      "./pages/**/*.{js,ts,jsx,tsx}",
      "./components/**/*.{js,ts,jsx,tsx}",
    ],
    theme: {
      extend: {
        keyframes: {
          'fade-out': {
            '0%':   { opacity: '1' },
            '60%':  { opacity: '1' },
            '100%': { opacity: '0' },
          },
        },
        animation: {
          'fade-out': 'fade-out 2s ease-in forwards',
        },
      },
    },
    plugins: [],
  }