// Peças comuns: respostas, limpeza de texto, criptografia, banco e configuração.
export const json = (obj, status = 200, extra = {}) =>
  new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extra } });
export const agoraISO = () => new Date().toISOString();
export const daqui = (ms) => new Date(Date.now() + ms).toISOString();
export const enc = new TextEncoder();
export const limpar = (s, max) => String(s ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim().slice(0, max);
export const inteiro = (v, min, max) => Math.min(max, Math.max(min, Math.trunc(Number(v)) || 0));
export const resumo = (e) => String(e?.message || e).slice(0, 200);

export async function iguais(a, b) {
  const [x, y] = (await Promise.all([a, b].map((t) => crypto.subtle.digest("SHA-256", enc.encode(String(t)))))).map((h) => new Uint8Array(h));
  let d = 0;
  for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i];
  return d === 0;
}
export async function hmacBytes(chave, dados) {
  const k = await crypto.subtle.importKey("raw", enc.encode(chave), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(dados)));
}
export const hmacHex = async (chave, dados) => [...(await hmacBytes(chave, dados))].map((b) => b.toString(16).padStart(2, "0")).join("");
export const sorteio = (n = 16) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => "abcdefghjkmnpqrstuvwxyz23456789"[b % 31]).join("");
export const b64 = (u) => btoa(String.fromCharCode(...new Uint8Array(u)));
export const deB64 = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

// Os acessos das redes ficam cifrados com CHAVE_DADOS. Trocar esse segredo obriga todos a reconectar.
export const chaveOk = (env) => String(env.CHAVE_DADOS || "").length >= 32;
async function chaveAES(env) {
  const h = await crypto.subtle.digest("SHA-256", enc.encode("agente-social-dados|" + env.CHAVE_DADOS));
  return crypto.subtle.importKey("raw", h, "AES-GCM", false, ["encrypt", "decrypt"]);
}
export async function cifrar(env, dono, texto) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return b64(iv) + "." + b64(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(dono) }, await chaveAES(env), enc.encode(texto)));
}
export async function decifrar(env, dono, guardado) {
  try {
    const [iv, c] = guardado.split(".").map(deB64);
    return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv, additionalData: enc.encode(dono) }, await chaveAES(env), c));
  } catch { return ""; }
}

// ---------- banco ----------
let bancoPronto = false;
export async function prepararBanco(db) {
  if (bancoPronto) return;
  await db.batch([
    "CREATE TABLE IF NOT EXISTS clientes (id INTEGER PRIMARY KEY, codigo TEXT NOT NULL UNIQUE, nome TEXT NOT NULL, senha_hash TEXT, ativa INTEGER NOT NULL DEFAULT 1, criado_em TEXT NOT NULL)",
    "CREATE TABLE IF NOT EXISTS config (cliente INTEGER NOT NULL, chave TEXT NOT NULL, valor TEXT, PRIMARY KEY (cliente, chave))",
    "CREATE TABLE IF NOT EXISTS conexoes (cliente INTEGER NOT NULL, rede TEXT NOT NULL, conta_id TEXT NOT NULL, usuario TEXT, token TEXT NOT NULL, renova TEXT, expira TEXT NOT NULL, reconectar INTEGER NOT NULL DEFAULT 0, trava_ate TEXT, lido_em TEXT, ligada_em TEXT NOT NULL, PRIMARY KEY (cliente, rede), UNIQUE (rede, conta_id))",
    // Um cliente pode ter várias contas da mesma rede. A tabela conexoes é a antiga (uma por rede): o que estiver nela passa para cá.
    "CREATE TABLE IF NOT EXISTS contas (rede TEXT NOT NULL, conta_id TEXT NOT NULL, cliente INTEGER NOT NULL, usuario TEXT, token TEXT NOT NULL, renova TEXT, expira TEXT NOT NULL, reconectar INTEGER NOT NULL DEFAULT 0, trava_ate TEXT, lido_em TEXT, ligada_em TEXT NOT NULL, PRIMARY KEY (rede, conta_id))",
    "CREATE INDEX IF NOT EXISTS idx_contas_cliente ON contas(cliente, rede)",
    "INSERT OR IGNORE INTO contas (rede, conta_id, cliente, usuario, token, renova, expira, reconectar, lido_em, ligada_em) SELECT rede, conta_id, cliente, usuario, token, renova, expira, reconectar, lido_em, ligada_em FROM conexoes",
    "DELETE FROM conexoes",
    // status: rascunho, agendado, publicando, publicado, falhou
    "CREATE TABLE IF NOT EXISTS posts (id INTEGER PRIMARY KEY AUTOINCREMENT, cliente INTEGER NOT NULL, rede TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'rascunho', titulo TEXT, texto TEXT NOT NULL, roteiro TEXT, midia TEXT, opcoes TEXT, quando TEXT, envio_id TEXT, envio_em TEXT, remoto_id TEXT, link TEXT, tentativas INTEGER NOT NULL DEFAULT 0, trava_ate TEXT, erro TEXT, origem TEXT NOT NULL, criado_em TEXT NOT NULL, publicado_em TEXT)",
    "CREATE INDEX IF NOT EXISTS idx_posts_cliente ON posts(cliente, status, id)",
    "CREATE INDEX IF NOT EXISTS idx_posts_fila ON posts(status, quando)",
    // status: novo, rascunho, enviando, respondido, ignorado, falhou
    "CREATE TABLE IF NOT EXISTS comentarios (id TEXT NOT NULL, cliente INTEGER NOT NULL, post INTEGER NOT NULL, usuario TEXT, texto TEXT, link TEXT, status TEXT NOT NULL DEFAULT 'novo', resposta TEXT, envio_id TEXT, trava_ate TEXT, tentativas INTEGER NOT NULL DEFAULT 0, automatica INTEGER NOT NULL DEFAULT 0, criado_em TEXT NOT NULL, respondido_em TEXT, PRIMARY KEY (cliente, id))",
    "CREATE INDEX IF NOT EXISTS idx_comentarios_status ON comentarios(status, cliente)",
    "CREATE TABLE IF NOT EXISTS gasto_ia (dia TEXT NOT NULL, cliente INTEGER NOT NULL, neurons REAL NOT NULL, PRIMARY KEY (dia, cliente))",
    "CREATE TABLE IF NOT EXISTS login_falhas (ip TEXT PRIMARY KEY, n INTEGER, desde TEXT)",
    "CREATE TABLE IF NOT EXISTS exclusoes (codigo TEXT PRIMARY KEY, criado_em TEXT NOT NULL)",
    "INSERT OR IGNORE INTO clientes (id, codigo, nome, criado_em) VALUES (1, 'artisys', 'ArtiSys', '2026-12-28T00:00:00.000Z')",
  ].map((s) => db.prepare(s)));
  // posts.conta: por qual conta o post sai. Os posts que já existiam ficam com a única conta que o cliente tinha.
  await db.prepare("SELECT conta FROM posts LIMIT 1").all().catch(() => db.batch([
    "ALTER TABLE posts ADD COLUMN conta TEXT",
    "UPDATE posts SET conta=(SELECT k.conta_id FROM contas k WHERE k.cliente=posts.cliente AND k.rede=posts.rede)",
  ].map((s) => db.prepare(s))).catch((e) => { if (!/duplicate column/i.test(resumo(e))) throw e; }));
  bancoPronto = true;
}

// C é o cliente da vez: { id, nome, env, db }. O número 1 é a ArtiSys.
export async function carregarCliente(env, id) {
  const r = await env.DB.prepare("SELECT id, codigo, nome FROM clientes WHERE id=? AND ativa=1").bind(id).first();
  return r ? { ...r, env, db: env.DB } : null;
}
export async function lerConfig(C, chave, padrao = "") {
  const r = await C.db.prepare("SELECT valor FROM config WHERE cliente=? AND chave=?").bind(C.id, chave).first();
  return r ? r.valor : padrao;
}
export const gravarConfig = (C, chave, valor) =>
  C.db.prepare("INSERT INTO config (cliente, chave, valor) VALUES (?,?,?) ON CONFLICT(cliente, chave) DO UPDATE SET valor=excluded.valor").bind(C.id, chave, String(valor)).run();

// Horário de Brasília (UTC-3, sem horário de verão).
export const diaBR = (t = Date.now()) => new Date(t - 3 * 3600e3).toISOString().slice(0, 10);
export const horaBR = (t = Date.now()) => new Date(t - 3 * 3600e3).toISOString().slice(11, 16);
export const noBR = (dia, hora) => new Date(`${dia}T${hora}:00-03:00`).toISOString();
