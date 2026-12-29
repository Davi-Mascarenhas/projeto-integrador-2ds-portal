import { defineConfig, devices } from "@playwright/test";

const endereco = process.env.GECEP_TELAS_ENDERECO;
if (!endereco) throw new Error("Use npm run test:telas, que abre o servidor descartável.");

export default defineConfig({
  testDir: "tests/telas",
  testMatch: "*.spec.mjs",
  globalSetup: "./tests/telas/apoio/contas.mjs",
  // as capturas de falha ficam só neste computador
  outputDir: "output/telas",
  reporter: "list",
  fullyParallel: true,
  workers: 2,
  // uma falha que some ao repetir também é um defeito
  retries: 0,
  forbidOnly: Boolean(process.env.CI),
  timeout: 45_000,
  expect: { timeout: 10_000 },
  use: {
    ...devices["Desktop Chrome"],
    baseURL: endereco,
    locale: "pt-BR",
    timezoneId: "America/Sao_Paulo",
    contextOptions: { reducedMotion: "reduce" },
    screenshot: "only-on-failure",
  },
});
