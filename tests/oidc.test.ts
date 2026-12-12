import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign, createHash } from "node:crypto";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { homeLogin } from "../server/oidc";

test("Home binds the signed subject only, requires the same browser and consumes each request once", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "home-test-"));
  t.after(() => rmSync(dir, { recursive: true }));
  const file = join(dir, "client.json");
  const issuer = "https://issuer.example.test",
    origin = "https://app.example.test";
  const setup = (accounts: Record<string, string>) => {
    writeFileSync(
      file,
      JSON.stringify({
        issuer,
        origin,
        clientId: "example",
        clientSecret: "test",
        accounts,
      }),
    );
    return homeLogin(file)!;
  };
  assert.equal(homeLogin(undefined), undefined);
  assert.throws(() => setup({ a: "existing", b: "existing" }));
  const login = setup({ approved: "existing" });
  const { publicKey, privateKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
  });
  const key = { ...publicKey.export({ format: "jwk" }), kid: "test" };
  let params: URLSearchParams,
    subject = "approved",
    exchanges = 0;
  const encode = (obj: object) =>
    Buffer.from(JSON.stringify(obj)).toString("base64url");
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  globalThis.fetch = async (url, init) => {
    const path = new URL(String(url)).pathname;
    if (path === "/.well-known/openid-configuration")
      return Response.json({
        issuer,
        authorization_endpoint: issuer + "/auth",
        token_endpoint: issuer + "/token",
        jwks_uri: issuer + "/keys",
      });
    if (path === "/keys") return Response.json({ keys: [key] });
    assert.equal(path, "/token");
    exchanges++;
    const verifier = new URLSearchParams(String(init?.body)).get(
      "code_verifier",
    )!;
    assert.equal(
      createHash("sha256").update(verifier).digest("base64url"),
      params.get("code_challenge"),
    );
    const now = Math.floor(Date.now() / 1000);
    const data =
      encode({ alg: "RS256", kid: "test" }) +
      "." +
      encode({
        iss: issuer,
        sub: subject,
        aud: "example",
        iat: now,
        exp: now + 300,
        nonce: params.get("nonce"),
        preferred_username: "existing",
      });
    const signature = sign(
      "RSA-SHA256",
      Buffer.from(data),
      privateKey,
    ).toString("base64url");
    return Response.json({
      token_type: "Bearer",
      access_token: "fixture",
      id_token: data + "." + signature,
    });
  };
  let admitted = "";
  async function visit(url: string, cookie = "") {
    const res = {
      status: 0,
      headers: {} as Record<string, string>,
      setHeader() {},
      appendHeader() {},
      end() {},
      writeHead(status: number, headers: Record<string, string>) {
        this.status = status;
        this.headers = headers;
      },
    };
    await login(
      { method: "GET", url, headers: { cookie } } as never,
      res as never,
      (id) => {
        admitted = id;
        return true;
      },
      "/",
    );
    return res;
  }
  for (subject of ["other", "approved"]) {
    const start = await visit("/auth/oidc/start");
    assert.equal(start.status, 303);
    params = new URL(start.headers.Location).searchParams;
    const cookie = start.headers["Set-Cookie"].split(";")[0];
    const path =
      "/auth/oidc/callback?code=fixture&state=" + params.get("state");
    assert.equal((await visit(path)).status, 403);
    assert.equal(
      (await visit(path, cookie)).status,
      subject === "approved" ? 303 : 403,
    );
    assert.equal(admitted, subject === "approved" ? "existing" : "");
    assert.equal((await visit(path, cookie)).status, 403);
  }
  assert.equal(exchanges, 2);
});
