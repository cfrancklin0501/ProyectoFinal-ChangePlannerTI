// Pruebas de extremo a extremo (docs/pruebas.md). Necesitan Supabase local corriendo
// (`supabase start`) y js/config.js apuntando a él: lo prepara tests/e2e/preparar.mjs.
const { defineConfig, devices } = require("@playwright/test");

module.exports = defineConfig({
  testDir: "tests/e2e",
  globalSetup: "./tests/e2e/preparar.mjs",
  timeout: 30000,
  retries: process.env.CI ? 1 : 0,
  workers: 1, // comparten la misma base de datos
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: "http://127.0.0.1:4173",
    locale: "es-HN",
    trace: "retain-on-failure",
    screenshot: "only-on-failure"
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "node tests/e2e/servidor.mjs",
    url: "http://127.0.0.1:4173/login.html",
    reuseExistingServer: !process.env.CI
  }
});
