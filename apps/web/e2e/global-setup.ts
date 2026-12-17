import { execSync } from "node:child_process";

export default function globalSetup() {
  execSync("pnpm --filter @form/api exec tsx --env-file-if-exists=../../.env test/e2e-reset.ts", { stdio: "inherit" });
}
