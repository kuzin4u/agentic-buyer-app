// Проба операционного чата, 26.12.2026, v1.0: настоящий адаптер агента против ЗАПУЩЕННОЙ программы реестродержателя.
// agentic-ps-platform main 22b59d4 + agentic-buyer-ref 8d16f3e, ядро v0.18.0, PostgreSQL 16. Класть в tests/unit Платформы; пути /tmp/lv — свои.
import { spawn, type ChildProcess } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { signRequest } from "@kuzin4u/agentic-core";
import pg from "pg";
import { expect, it } from "vitest";
import { AgentRegistry, PgAgentRegistryStore } from "../../src/registry/index.js";
import { ED25519, parseKey } from "../../src/registry/keys.js";
import { loadParams } from "../../src/shared/config.js";
import { buyerApplication, newAgentSide } from "../support/agent.js";
// @ts-ignore
import { HttpRegistryAgentPort } from "/tmp/lv/ref/src/agent/adapters/registry/index.js";
import { appendFileSync } from "node:fs";
const LOG = (...a: unknown[]) => appendFileSync("/tmp/lv/res.txt", a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" ") + "\n");
const SOURCE = "nspk:registry:sandbox", schema = `live_${Date.now()}`, dir = mkdtempSync(join(tmpdir(), "lv-"));
const freePort = (): Promise<number> => new Promise((r) => { const s = createServer(); s.listen(0, "127.0.0.1", () => { const { port } = s.address() as AddressInfo; s.close(() => r(port)); }); });
it("живой реестр и настоящий адаптер", async () => {
  const mk = () => { const k = generateKeyPairSync("ed25519"); const pub = k.publicKey.export({ type: "spki", format: "der" }).toString("base64"); return { ...k, pub, kid: parseKey([ED25519], "ed25519", pub)!.kid }; };
  const part = mk(), resp = mk();
  writeFileSync(join(dir, "p.json"), JSON.stringify({ participants: [{ participant_code: "nspk:ps:operator", kid: part.kid, alg: "ed25519", public_key: part.pub, role: "PS" }] }));
  writeFileSync(join(dir, "r.pem"), resp.privateKey.export({ type: "pkcs8", format: "pem" }) as string, { mode: 0o600 });
  writeFileSync(join(dir, "e.pem"), mk().privateKey.export({ type: "pkcs8", format: "pem" }) as string, { mode: 0o600 });
  const port = await freePort(); let out = "";
  const c: ChildProcess = spawn(process.execPath, ["--import", "tsx", "src/registry-service/main.ts"], { env: { ...process.env, REGISTRY_DATABASE_URL: process.env.DATABASE_URL!, REGISTRY_SCHEMA: schema, REGISTRY_SOURCE: SOURCE, REGISTRY_PARTICIPANT_KEYS_PATH: join(dir, "p.json"), REGISTRY_RESPONSE_KEY_PATH: join(dir, "r.pem"), REGISTRY_EVENT_KEY_PATH: join(dir, "e.pem"), REGISTRY_PORT: String(port) }, stdio: ["ignore", "pipe", "pipe"] });
  c.stdout!.on("data", (d) => (out += d)); c.stderr!.on("data", (d) => (out += d));
  const base = `http://127.0.0.1:${port}`;
  try {
    for (let i = 0; i < 200; i++) { const r = await fetch(base + "/registry/v1/health").catch(() => undefined); if (r?.status === 200) break; await new Promise((r) => setTimeout(r, 150)); if (i === 199 || c.exitCode !== null) throw new Error(out); }
    const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, options: `-c search_path=${schema}`, max: 2 });
    const params = loadParams();
    const reg = new AgentRegistry(new PgAgentRegistryStore(pool, {}, { registrySource: SOURCE }), { keys: params });
    const seed = async (n: string) => { const code = `nspk:agent:${n}-${Date.now().toString(36)}:v1`; const side = newAgentSide(); const a = await reg.admit(buyerApplication(code, side), { contour: "sandbox", operator: "op-x", door: "seed" }); if (!a.admitted) throw new Error(JSON.stringify(a)); return { code, side }; };
    const A = await seed("aaa"), B = await seed("bbb");
    const cat = await fetch(base + "/registry/v1/health"); void cat;
    const seen: string[] = [];
    const port_ = (code: string, trust = resp) => new HttpRegistryAgentPort({ baseUrl: base, agentCode: code, timeoutMs: 5000, skewSec: params.signature_skew_sec, signRequest: signRequest as never,
      registryKeys: (keyid: string) => { seen.push(keyid); return keyid === trust.kid || trust === resp ? ({ kid: keyid, alg: "ed25519", publicKey: trust.pub, status: "ACTIVE" } as never) : undefined; },
      fetch: async (u: never, i: never) => { const r = await fetch(u, i); LOG("HTTP", (i as RequestInit).method, String(u).replace(base, ""), r.status, (await r.clone().text()).slice(0, 260)); return r; } });
    const mut = (k: string) => ({ idempotencyKey: k }) as never;
    const T = async (name: string, f: () => Promise<unknown>) => { try { LOG("OK  ", name, JSON.stringify(await f())); } catch (e) { const x = e as { code?: string; registryCode?: string; httpStatus?: number; message: string }; LOG("FAIL", name, x.code, x.registryCode, x.httpStatus, x.message); } };
    const n1 = newAgentSide();
    await T("1 ключ принят", () => port_(A.code).registerKey({ alg: "ed25519", publicKey: n1.publicKey } as never, A.side.signer, mut("k1")));
    await T("2 негодная подпись (чужой ключ)", () => port_(A.code).registerKey({ alg: "ed25519", publicKey: newAgentSide().publicKey } as never, B.side.signer, mut("k2")));
    await T("3 чужой kid", () => port_(A.code).revokeKey(B.side.kid, A.side.signer, mut("k3")));
    await T("4 ключ отозван", () => port_(A.code).revokeKey(A.side.kid, A.side.signer, mut("k4")));
    await T("5 повтор отзыва тем же ключом", () => port_(A.code).revokeKey(A.side.kid, A.side.signer, mut("k5")));
    await T("6 отозванным внести ключ", () => port_(A.code).registerKey({ alg: "ed25519", publicKey: newAgentSide().publicKey } as never, A.side.signer, mut("k6")));
    await T("7 новым ключом отозвать себя", () => port_(A.code).revokeKey(n1.kid, n1.signer, mut("k7")));
    await T("8 ответ подписан не тем ключом", () => port_(B.code, mk()).registerKey({ alg: "ed25519", publicKey: newAgentSide().publicKey } as never, B.side.signer, mut("k8")));
    LOG("keyids", [...new Set(seen)], resp.kid);
    await pool.end();
  } finally { c.kill("SIGTERM"); }
  expect(1).toBe(1);
}, 90_000);
