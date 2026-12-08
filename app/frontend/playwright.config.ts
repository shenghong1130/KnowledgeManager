import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "../../tests/frontend",
  testMatch: "*.spec.ts",
  workers: 1,
  timeout: 45000,
  use: {
    baseURL: "http://127.0.0.1:18502",
    launchOptions: {
      executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe",
    },
    viewport: { width: 1600, height: 1000 },
  },
  reporter: "list",
  webServer: {
    command: ".venv\\Scripts\\python.exe -m tests.frontend.fixture_server",
    cwd: "../..",
    url: "http://127.0.0.1:18502/api/health",
    reuseExistingServer: false,
    timeout: 30000,
  },
  outputDir: "../../tests/.artifacts",
});
