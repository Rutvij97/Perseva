// Side-effect import that scrubs ambient PSV env before a module snapshots it (scripts/mcp-server.ts reads
// PERSEVA_URL / PSV_PORT at evaluation). Import order is the contract: keep it above the module under test.
import { isAmbientPsvKey } from "./psv-env.ts";

for (const key of Object.keys(process.env)) {
  if (isAmbientPsvKey(key)) delete process.env[key];
}
