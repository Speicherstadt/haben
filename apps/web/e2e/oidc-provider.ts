import { createServer as createHttpServer } from "node:http";
import type { IncomingMessage, RequestListener, ServerResponse } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import { readFileSync } from "node:fs";
import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";

/**
 * Ausschließlich lokaler Testanbieter für den Browserdurchlauf, niemals für den Betrieb verwenden. Wie Authelia liefert
 * er die Gruppen nur über UserInfo; im Formular gibt man E-Mail und Gruppen (durch Komma getrennt) an. Standardmäßig
 * erscheint weiterhin bei jeder Autorisierung dieses Formular. Die /__test-Endpunkte steuern ausschließlich die SSO-E2E.
 */
const issuer = process.env.SSO_E2E_TLS_CERT ? "https://127.0.0.1:3216" : "http://127.0.0.1:3216";
const cookieName = "haben_sso_e2e";

type Session = { email: string; groups: string[] };
type Control = { auto?: boolean; hold?: boolean; failNext?: boolean; unreachable?: boolean };

const keys = generateKeyPairSync("rsa", { modulusLength: 2048 });
const flows = new Map<string, URL>();
const codes = new Map<string, { flow: URL; email: string; groups: string[] }>();
const profiles = new Map<string, Record<string, unknown>>();
const sessions = new Map<string, Session>();
const held = new Map<string, () => void>();
const control = { auto: false, hold: false, failNext: false, unreachable: false };

function sessionId(req: IncomingMessage) {
  const cookies = Object.fromEntries(
    (req.headers.cookie ?? "")
      .split(";")
      .map((cookie) => cookie.trim().split("="))
      .filter((parts) => parts.length === 2),
  );
  return cookies[cookieName];
}

function sessionCookie(id: string) {
  return `${cookieName}=${id}; Path=/; HttpOnly; SameSite=Lax${process.env.SSO_E2E_TLS_CERT ? "; Secure" : ""}`;
}

function authorizationForm(res: ServerResponse, id: string) {
  res.setHeader("content-type", "text/html; charset=utf-8");
  res.end(
    `<html lang="de"><title>Testanbieter</title><h1>Testanbieter</h1><form method="post" action="/authenticate"><input type="hidden" name="flow" value="${id}"><label>E-Mail<input name="email" type="email" required></label><label>Gruppen<input name="groups"></label><button>Anmelden</button></form></html>`,
  );
}

function complete(flow: URL, session: Session) {
  const code = randomBytes(16).toString("hex");
  codes.set(code, { flow, ...session });
  const callback = new URL(flow.searchParams.get("redirect_uri")!);
  callback.searchParams.set("code", code);
  callback.searchParams.set("state", flow.searchParams.get("state")!);
  return callback.toString();
}

function resetControl() {
  control.auto = false;
  control.hold = false;
  control.failNext = false;
  control.unreachable = false;
  for (const respond of held.values()) respond();
  held.clear();
  flows.clear();
  codes.clear();
  profiles.clear();
  sessions.clear();
}

const handler: RequestListener = async (req, res) => {
  const url = new URL(req.url!, issuer);
  res.setHeader("content-type", "application/json");
  if (url.pathname === "/.well-known/openid-configuration")
    return void res.end(
      JSON.stringify({
        issuer,
        authorization_endpoint: `${issuer}/authorize`,
        token_endpoint: `${issuer}/token`,
        jwks_uri: `${issuer}/jwks`,
        scopes_supported: ["openid", "profile", "email", "groups"],
        userinfo_endpoint: `${issuer}/userinfo`,
        id_token_signing_alg_values_supported: ["RS256"],
      }),
    );
  if (url.pathname === "/userinfo") {
    const profile = profiles.get((req.headers.authorization ?? "").replace(/^Bearer /, ""));
    res.statusCode = profile ? 200 : 401;
    return void res.end(JSON.stringify(profile ?? { error: "invalid_token" }));
  }
  if (url.pathname === "/jwks")
    return void res.end(JSON.stringify({ keys: [{ ...keys.publicKey.export({ format: "jwk" }), kid: "test", alg: "RS256", use: "sig" }] }));
  if (url.pathname === "/__test/state") return void res.end(JSON.stringify({ held: held.size, ...control }));
  if (url.pathname === "/authorize") {
    const id = randomBytes(16).toString("hex");
    const flow = new URL(url);
    flows.set(id, flow);
    if (control.unreachable) {
      flows.delete(id);
      req.socket.destroy();
      return;
    }
    if (control.failNext) {
      control.failNext = false;
      flows.delete(id);
      const callback = new URL(flow.searchParams.get("redirect_uri")!);
      callback.searchParams.set("error", "temporarily_unavailable");
      callback.searchParams.set("state", flow.searchParams.get("state")!);
      res.writeHead(302, { location: callback.toString() });
      return void res.end();
    }
    const respond = () => {
      const idSession = sessionId(req);
      const session = idSession ? sessions.get(idSession) : undefined;
      if (control.auto && session) {
        flows.delete(id);
        res.writeHead(302, { location: complete(flow, session) });
        return void res.end();
      }
      authorizationForm(res, id);
    };
    if (control.hold) {
      held.set(id, respond);
      return;
    }
    return respond();
  }
  let body = "";
  for await (const chunk of req) body += chunk;
  const params = new URLSearchParams(body);
  if (url.pathname === "/__test/control") {
    const change = JSON.parse(body || "{}") as Control;
    if (change.auto !== undefined) control.auto = change.auto;
    if (change.hold !== undefined) control.hold = change.hold;
    if (change.failNext !== undefined) control.failNext = change.failNext;
    if (change.unreachable !== undefined) control.unreachable = change.unreachable;
    return void res.end(JSON.stringify({ held: held.size, ...control }));
  }
  if (url.pathname === "/__test/release") {
    control.hold = false;
    const waiting = [...held.values()];
    held.clear();
    for (const respond of waiting) respond();
    return void res.end(JSON.stringify({ released: waiting.length }));
  }
  if (url.pathname === "/__test/session") {
    const session = JSON.parse(body) as Session;
    const id = sessionId(req) ?? randomBytes(16).toString("hex");
    sessions.set(id, session);
    control.auto = true;
    res.setHeader("set-cookie", sessionCookie(id));
    return void res.end(JSON.stringify({ ok: true }));
  }
  if (url.pathname === "/__test/reset") {
    resetControl();
    return void res.end(JSON.stringify({ ok: true }));
  }
  if (url.pathname === "/authenticate") {
    const id = params.get("flow")!;
    const flow = flows.get(id);
    flows.delete(id);
    if (!flow) {
      res.statusCode = 400;
      return void res.end("{}");
    }
    const session = {
      email: params.get("email")!,
      groups: (params.get("groups") ?? "")
        .split(",")
        .map((group) => group.trim())
        .filter(Boolean),
    };
    const idSession = sessionId(req) ?? randomBytes(16).toString("hex");
    sessions.set(idSession, session);
    res.setHeader("set-cookie", sessionCookie(idSession));
    res.writeHead(302, { location: complete(flow, session) });
    return void res.end();
  }
  if (url.pathname === "/token") {
    const id = params.get("code")!;
    const data = codes.get(id);
    codes.delete(id);
    if (
      !data ||
      req.headers.authorization !== `Basic ${Buffer.from("haben:secret").toString("base64")}` ||
      createHash("sha256")
        .update(params.get("code_verifier") ?? "")
        .digest("base64url") !== data.flow.searchParams.get("code_challenge")
    ) {
      res.statusCode = 400;
      return void res.end(JSON.stringify({ error: "invalid_grant" }));
    }
    const now = Math.floor(Date.now() / 1000);
    const payload = {
      iss: issuer,
      aud: "haben",
      sub: data.email,
      email: data.email,
      email_verified: true,
      name: "SSO-Test",
      iat: now,
      exp: now + 3600,
      nonce: data.flow.searchParams.get("nonce"),
    };
    const unsigned = `${Buffer.from(JSON.stringify({ alg: "RS256", kid: "test" })).toString("base64url")}.${Buffer.from(JSON.stringify(payload)).toString("base64url")}`;
    const signature = sign("RSA-SHA256", Buffer.from(unsigned), keys.privateKey).toString("base64url");
    const accessToken = randomBytes(16).toString("hex");
    profiles.set(accessToken, { sub: data.email, email: data.email, email_verified: true, name: data.email.split("@")[0], groups: data.groups });
    return void res.end(JSON.stringify({ id_token: `${unsigned}.${signature}`, access_token: accessToken, token_type: "Bearer", expires_in: 3600 }));
  }
  res.statusCode = 404;
  res.end("{}");
};
const server = process.env.SSO_E2E_TLS_CERT
  ? createHttpsServer({ cert: readFileSync(process.env.SSO_E2E_TLS_CERT), key: readFileSync(process.env.SSO_E2E_TLS_KEY!) }, handler)
  : createHttpServer(handler);
server.listen(3216, process.env.SSO_E2E_BIND ?? "127.0.0.1");
