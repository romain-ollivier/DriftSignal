import test from "node:test"; import assert from "node:assert/strict"; import { requireOk } from "../src/http.mjs"; for (const status of [401, 403, 404, 500]) { test("HTTP " + status + " is handled safely", async () => { await assert.rejects(requireOk({ ok: false, status }, "Confluence"), error => error instanceof Error && error.message.includes(status === 401 || status === 403 ? "accès refusé (" + status + ")" : "API HTTP " + status)); }); } test("HTTP 200 returns parsed JSON", async () => { const payload = { id: "4194305" }; assert.deepEqual(await requireOk({ ok: true, status: 200, json: async () => payload }, "Confluence"), payload); });

test('HTTP 429 keeps the provider status for resolver diagnostics', async () => {
  await assert.rejects(requireOk({ ok: false, status: 429 }, 'Confluence'), { status: 429 });
});
