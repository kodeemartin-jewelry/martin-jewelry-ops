import type { Config } from "tailwindcss";

export default {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        navy: { DEFAULT: "#10243A", 700: "#1B3550", 600: "#2A4866", 300: "#8A9BB0" },
        baby: { DEFAULT: "#DCEAF5", 200: "#C9DDEE", 50: "#EEF4FA" },
        cream: { DEFAULT: "#FAF8F4", 200: "#F1EDE5" },
        sand: { DEFAULT: "#F3EBDD", text: "#6B5530" },
        rose: { DEFAULT: "#F8E1E1", text: "#9B2C2C" },
        ink: { DEFAULT: "#10243A", muted: "#5B6878", line: "#E3E0D9" },
      },
      fontFamily: {
        serif: ["var(--font-serif)", "Georgia", "serif"],
        sans: ["var(--font-sans)", "system-ui", "sans-serif"],
      },
    },
  },
  plugins: [],
} satisfies Config;
