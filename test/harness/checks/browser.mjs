// Starts and stops the headless Chromium the checks drive. Its profile lives in the git-ignored .qualification folder;
// stopping ends only the process this module started. Nothing of the user's own browser is touched.
import { spawn } from "node:child_process"
import { existsSync, mkdirSync, readdirSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

/**
 * The Chromium to use: CHROME_PATH, else a Playwright-installed Chromium, else an installed Chrome or Edge. Headless
 * and with its own profile, so an installed browser's data is never read.
 */
export function findChromium() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH
  const caches = [process.env.PLAYWRIGHT_BROWSERS_PATH, process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, "ms-playwright"), join(homedir(), ".cache", "ms-playwright"), join(homedir(), "Library", "Caches", "ms-playwright")].filter(Boolean)
  for (const cache of caches) {
    if (!existsSync(cache)) continue
    const builds = readdirSync(cache).filter(d => /^chromium-\d+$/.test(d)).sort((a, b) => Number(b.split("-")[1]) - Number(a.split("-")[1]))
    for (const build of builds) {
      for (const exe of ["chrome-win64/chrome.exe", "chrome-win/chrome.exe", "chrome-linux64/chrome", "chrome-linux/chrome", "chrome-mac/Chromium.app/Contents/MacOS/Chromium"]) {
        const p = join(cache, build, exe)
        if (existsSync(p)) return p
      }
    }
  }
  const installed = [
    process.env.PROGRAMFILES && join(process.env.PROGRAMFILES, "Google", "Chrome", "Application", "chrome.exe"),
    process.env["PROGRAMFILES(X86)"] && join(process.env["PROGRAMFILES(X86)"], "Microsoft", "Edge", "Application", "msedge.exe"),
    "/usr/bin/chromium",
    "/usr/bin/google-chrome",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ].filter(Boolean)
  const found = installed.find(p => existsSync(p))
  if (found) return found
  throw new Error("No Chromium found: set CHROME_PATH, or install one with `npx playwright install chromium`.")
}

/** Starts a headless Chromium on a debugging port; `scale` > 0 sets a real device scale factor (not emulation). */
export async function launch(root, port, scale = 0) {
  const profile = join(root, ".qualification", "checks", `chromium-${port}`)
  mkdirSync(profile, { recursive: true })
  const args = [
    "--headless=new",
    `--remote-debugging-port=${port}`,
    "--remote-allow-origins=*",
    `--user-data-dir=${profile}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-background-timer-throttling",
    "--disable-renderer-backgrounding",
    "--disable-backgrounding-occluded-windows",
    "--window-size=1600,1000",
    ...(scale > 0 ? [`--force-device-scale-factor=${scale}`] : []),
    "about:blank",
  ]
  const child = spawn(findChromium(), args, { stdio: "ignore", windowsHide: true })
  const end = Date.now() + 20000
  while (Date.now() < end) {
    try {
      await fetch(`http://127.0.0.1:${port}/json/version`)
      return { port, stop: () => child.kill() }
    } catch {
      await new Promise(r => setTimeout(r, 200))
    }
  }
  child.kill()
  throw new Error(`Chromium did not open its debugging port ${port}`)
}
