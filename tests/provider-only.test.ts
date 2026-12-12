import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createServer } from "node:http";
import { once } from "node:events";

test("provider-only hosting refuses both local routes even with a valid invite code", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "studio-provider-"));
  const config = join(dir, "provider.json");
  writeFileSync(
    config,
    JSON.stringify({
      issuer: "https://id.example.test",
      origin: "https://studio.example.test",
      clientId: "test",
      clientSecret: "fixture",
      accounts: {},
    }),
  );
  Object.assign(process.env, {
    FORMA_DATA: dir,
    FORMA_OIDC_CONFIG: config,
    FORMA_OIDC_ONLY: "1",
    FORMA_OIDC_NAME: "Studio ID",
    FORMA_INVITE_CODE: "12345",
  });
  const { api } = await import("../server/home");
  const server = createServer((req, res) => void api(req, res, req.url!));
  t.after(() => {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert(address && typeof address !== "string");
  const base = "http://127.0.0.1:" + address.port + "/api/";
  const settings = await (await fetch(base + "home")).json();
  assert.equal(settings.providerName, "Studio ID");
  assert.equal(settings.oidcOnly, true);
  assert.equal(settings.signup, false);
  for (const action of ["login", "signup"]) {
    const result = await fetch(base + action, {
      method: "POST",
      headers: { "X-Forma": "studio", "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "fixture",
        password: "fixture-password",
        invite: "12345",
      }),
    });
    assert.equal(result.status, 403);
    assert.equal(result.headers.has("set-cookie"), false);
  }
});
