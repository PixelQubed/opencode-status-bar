import { fileURLToPath } from "node:url"
import { defineConfig } from "vite"
import solid from "vite-plugin-solid"

// Dev server for the layout harness only: test/harness is the root, and the host files extract-host.mjs copied into
// .qualification/harness are served from /host. Loopback only.
const here = (p: string) => fileURLToPath(new URL(p, import.meta.url))
export default defineConfig({
  root: here("."),
  publicDir: here("../../.qualification/harness"),
  plugins: [solid()],
  server: { host: "127.0.0.1", port: 28968, strictPort: true, fs: { allow: [here("../..")] } },
  logLevel: "warn",
})
