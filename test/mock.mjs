// Banco, arquivos, Meta e TikTok de mentira. Nada aqui acessa a internet.
import { DatabaseSync } from "node:sqlite"; import { createHmac } from "node:crypto"; import w from "../dist/worker.js";
export const X = "https://agente.exemplo";
export function criar(extra = {}) {
  const s = new DatabaseSync(":memory:");
  const mk = (q, a = []) => ({ bind: (...b) => mk(q, b), run: async () => { const r = s.prepare(q).run(...a); return { meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; }, all: async () => ({ results: s.prepare(q).all(...a).map((x) => ({ ...x })) }), first: async () => { const r = s.prepare(q).get(...a); return r ? { ...r } : null; } });
  const arq = new Map(), info = (k) => arq.has(k) ? { key: k, size: arq.get(k).b.length, httpMetadata: { contentType: arq.get(k).t } } : null;
  const MIDIA = { put: async (k, b, o) => { arq.set(k, { b: Buffer.from(await new Response(b).arrayBuffer()), t: o.httpMetadata.contentType }); return info(k); }, head: async (k) => info(k),
    get: async (k, o) => { if (!arq.has(k)) return null; const b = arq.get(k).b, r = o?.range; return { ...info(k), body: new Response(r ? b.subarray(r.offset, r.offset + r.length) : b).body }; }, delete: async (k) => { arq.delete(k); } };
  const rede = { chamadas: [], n: 0, containers: {}, conversa: [], conta: "777", privacidades: ["PUBLIC_TO_EVERYONE", "MUTUAL_FOLLOW_FRIENDS", "SELF_ONLY"], tk: {}, tkStatus: "PROCESSING_UPLOAD", tkScope: "user.info.basic,video.publish", quebrar: null };
  const ia = { saida: null, pedidos: [], erro: null };
  const env = { DB: { prepare: (q) => mk(q), batch: async (l) => { for (const x of l) await x.run(); } }, MIDIA, AI: { run: async (m, c) => { ia.pedidos.push(c); if (ia.erro) throw new Error(ia.erro); return { response: typeof ia.saida === "function" ? ia.saida(c) : ia.saida, usage: { neurons: 50 } }; } },
    PAINEL_SENHA: "senha-de-teste-123", CHAVE_DADOS: "x".repeat(40), THREADS_APP_ID: "11", THREADS_APP_SECRET: "seg-threads", TIKTOK_CLIENT_KEY: "tk", TIKTOK_CLIENT_SECRET: "seg-tk", ENDERECO: X, ...extra };
  globalThis.fetch = async (u, o = {}) => {
    u = new URL(u); const p = u.pathname, body = o.body instanceof URLSearchParams ? Object.fromEntries(o.body) : typeof o.body === "string" ? JSON.parse(o.body) : null, c = { p, metodo: o.method || "GET", q: Object.fromEntries(u.searchParams), body, headers: o.headers };
    rede.chamadas.push(c); const R = (x, st = 200) => new Response(JSON.stringify(x), { status: st });
    const q = rede.quebrar?.(c); if (q === "cai") throw new Error("conexão caiu"); if (q) return R(...q);
    if (u.host === "graph.threads.com") {
      if (p === "/oauth/access_token") return R({ access_token: "curto", user_id: rede.conta });
      if (p === "/access_token") return R({ access_token: "longo", expires_in: 60 * 86400 }); if (p === "/refresh_access_token") return R({ access_token: "renovado", expires_in: 60 * 86400 });
      if (p === "/v1.0/me") return R({ id: rede.conta, username: "loja" + rede.conta });
      if (p === "/v1.0/me/threads" && o.method === "POST") { const id = "ct" + ++rede.n; rede.containers[id] = { ...body, status: "FINISHED" }; return R({ id }); }
      if (p === "/v1.0/me/threads") return R({ data: Object.entries(rede.containers).filter(([, x]) => x.status === "PUBLISHED").map(([k, x]) => ({ id: "post-" + k, text: x.text, permalink: "https://www.threads.com/p/" + k })) });
      if (p === "/v1.0/me/threads_publish") { const x = rede.containers[body.creation_id]; if (x.status === "PUBLISHED") throw new Error("PUBLICOU DUAS VEZES"); x.status = "PUBLISHED"; x.saiu = true; if (rede.cairDepois) { rede.cairDepois = false; throw new Error("caiu depois"); } return R({ id: "post-" + body.creation_id }); }
      if (p.endsWith("/conversation")) return R({ data: rede.conversa });
      const k = p.slice(6); return R(rede.containers[k] ? { status: rede.containers[k].status } : { permalink: "https://www.threads.com/p/" + k });
    }
    if (u.host === "open.tiktokapis.com") {
      if (p === "/v2/oauth/token/") return R({ access_token: "tka" + ++rede.n, refresh_token: "tkr" + rede.n, expires_in: rede.tkExpira ?? 7200, open_id: "open-" + rede.conta, scope: rede.tkScope });
      if (p.endsWith("/creator_info/query/")) return R({ data: { creator_nickname: "Loja", creator_username: "loja", privacy_level_options: rede.privacidades, duet_disabled: true, max_video_post_duration_sec: 60, ...rede.tk }, error: { code: "ok" } });
      if (p.endsWith("/video/init/")) return R({ data: { publish_id: "pub1", upload_url: "https://up.exemplo/v" }, error: { code: "ok" } });
      if (p.endsWith("/status/fetch/")) return R({ data: { status: rede.tkStatus, fail_reason: rede.motivo, publicaly_available_post_id: [] }, error: { code: "ok" } });
      return R({ error: { code: "ok" } });
    }
    if (u.host === "up.exemplo") { rede.subiu = Buffer.from(await new Response(o.body).arrayBuffer()); return new Response(null, { status: 201 }); }
    throw new Error("endereço inesperado: " + u);
  };
  const esperas = [], ctx = { waitUntil: (p) => esperas.push(p) }, fim = async () => { while (esperas.length) await esperas.shift(); };
  const go = async (r) => { const x = await w.fetch(r, env, ctx); await fim(); return x; };
  const cru = (p, o = {}) => go(new Request(X + p, { redirect: "manual", ...o }));
  const j = async (p, b, c) => { const r = await cru("/painel/" + p, { method: b ? "POST" : "GET", headers: { "x-artisys": "1", "content-type": "application/json", ...(c ? { cookie: c } : {}) }, body: b ? JSON.stringify(b) : undefined }); return { st: r.status, h: r.headers, ...(await r.json()) }; };
  const cookie = (r) => r.h.get("set-cookie").split(";")[0];
  const entrar = async () => cookie(await j("login", { senha: env.PAINEL_SENHA }));
  const cliente = async (nome, dono) => { const r = await j("api/cliente-criar", { nome }, dono); return { ...r, c: cookie(await j("login", { codigo: r.codigo, senha: r.senha })) }; };
  const ligar = async (rd, c, mexer = (u) => u) => { const u = new URL((await j("api/conectar", { rede: rd }, c)).url); const v = await cru(mexer(`/painel/volta/${rd}?code=abc&state=${u.searchParams.get("state")}`), { headers: { cookie: c } }); return { url: u, aviso: new URL(v.headers.get("location"), X).searchParams.get("aviso") }; };
  const rodar = async () => { await w.scheduled({}, env, ctx); await fim(); };
  const subir = async (c, tipo = "video/mp4", b = Buffer.from("video-de-teste")) => (await cru("/painel/api/midia", { method: "POST", headers: { "x-artisys": "1", "content-type": tipo, "content-length": String(b.length), cookie: c }, body: b })).json();
  const assinado = (d, seg = env.THREADS_APP_SECRET) => { const p = Buffer.from(JSON.stringify(d)).toString("base64url"); return createHmac("sha256", seg).update(p).digest("base64url") + "." + p; };
  const depois = () => { for (const t of ["posts", "comentarios"]) s.exec(`UPDATE ${t} SET trava_ate='2020-01-01T00:00:00.000Z' WHERE trava_ate IS NOT NULL`); s.exec("UPDATE posts SET quando='2020-01-01T00:00:00.000Z' WHERE status='agendado'; UPDATE conexoes SET lido_em=NULL"); };
  return { s, env, rede, ia, arq, cru, j, entrar, cliente, ligar, rodar, subir, assinado, depois };
}
