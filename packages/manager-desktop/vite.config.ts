import { svelte, vitePreprocess } from "@sveltejs/vite-plugin-svelte";
import { defineConfig, type Plugin } from "vite";

function contentSecurityPolicy(dev: boolean): Plugin {
  const connect = dev ? "'self' ws://localhost:* http://localhost:*" : "'self'";
  const policy = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    `connect-src ${connect}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join("; ");
  return {
    name: "manager-csp",
    transformIndexHtml: () => [
      {
        tag: "meta",
        attrs: { "http-equiv": "Content-Security-Policy", content: policy },
        injectTo: "head-prepend",
      },
    ],
  };
}

export default defineConfig(({ command }) => ({
  root: "src/renderer",
  base: "./",
  plugins: [
    svelte({ configFile: false, preprocess: vitePreprocess() }),
    contentSecurityPolicy(command === "serve"),
  ],
  build: {
    outDir: "../../dist/renderer",
    emptyOutDir: true,
    target: "chrome130",
    // Electron also loads the Android launcher image for the window and tray.
    rollupOptions: {
      output: {
        assetFileNames: ({ names }) =>
          names.includes("ic_launcher.png")
            ? "ic_launcher.png"
            : "assets/[name]-[hash][extname]",
      },
    },
  },
  server: { port: 5173, strictPort: true },
}));
