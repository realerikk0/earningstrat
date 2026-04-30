import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./lib/**/*.{js,ts,jsx,tsx,mdx}"
  ],
  theme: {
    extend: {
      colors: {
        ink: "#111827",
        muted: "#667085",
        line: "#d9e0ea",
        shell: "#f7f9fc",
        teal: "#20b8aa",
        amber: "#f3a23a",
        coral: "#ee6a5f"
      },
      boxShadow: {
        soft: "0 18px 50px rgba(15, 23, 42, 0.07)"
      }
    }
  },
  plugins: []
};

export default config;
