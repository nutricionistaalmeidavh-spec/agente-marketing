// Conexão com as redes pelas APIs oficiais: login da pessoa, acesso cifrado e renovação.
import { json, limpar, hmacHex, hmacBytes, iguais, cifrar, decifrar, agoraISO, daqui, sorteio, deB64, resumo } from "./base.js";

export const THREADS = "https://graph.threads.com", TIKTOK = "https://open.tiktokapis.com";
export const REDES = { threads: "Threads", tiktok: "TikTok" };
const PERMISSOES = { threads: ["threads_basic", "threads_content_publish", "threads_read_replies", "threads_manage_replies"], tiktok: ["user.info.basic", "video.publish"] };
export const configurada = (env, rede) => (rede === "threads" ? !!(env.THREADS_APP_ID && env.THREADS_APP_SECRET) : !!(env.TIKTOK_CLIENT_KEY && env.TIKTOK_CLIENT_SECRET));

// Erro de rede com "incerto" = a chamada pode ter chegado lá. Quem publica confere antes de repetir.
export class ErroRede extends Error {
  constructor(msg, { incerto = false, acesso = false, codigo = "" } = {}) { super(msg); Object.assign(this, { incerto, acesso, codigo }); }
}
async function chamar(url, init) {
  let r;
  try { r = await fetch(url, { ...init, signal: AbortSignal.timeout(20000) }); } catch (e) { throw new ErroRede("Sem resposta da rede: " + resumo(e), { incerto: true }); }
  const d = await r.json().catch(() => null);
  if (!d) throw new ErroRede("Resposta inesperada (" + r.status + ").", { incerto: r.ok || r.status >= 500 });
  return { r, d };
}
export async function threads(token, caminho, params = {}, metodo = "GET") {
  const q = new URLSearchParams(params), post = metodo === "POST";
  const { r, d } = await chamar(`${THREADS}/v1.0/${caminho}${post ? "" : "?" + q}`, { method: metodo, headers: { authorization: `Bearer ${token}` }, ...(post ? { body: q } : {}) });
  if (!r.ok || d.error) throw new ErroRede("Threads: " + limpar(d.error?.error_user_msg || d.error?.message || r.status, 250), { incerto: r.status >= 500, acesso: d.error?.code === 190, codigo: String(d.error?.code ?? "") });
  return d;
}
export async function tiktok(token, caminho, corpo = {}) {
  const { r, d } = await chamar(`${TIKTOK}/v2/${caminho}`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json; charset=UTF-8" }, body: JSON.stringify(corpo) });
  const c = d.error?.code;
  if (!r.ok || (c && c !== "ok")) throw new ErroRede("TikTok: " + (AVISOS_TIKTOK[c] || limpar(d.error?.message || c || r.status, 250)), { incerto: r.status >= 500, acesso: ["access_token_invalid", "scope_not_authorized"].includes(c), codigo: c || "" });
  return d.data || {};
}
const AVISOS_TIKTOK = {
  spam_risk_too_many_posts: "esta conta chegou ao limite de posts do dia.",
  spam_risk_user_banned_from_posting: "o TikTok bloqueou esta conta para novos posts.",
  reached_active_user_cap: "o aplicativo chegou ao limite de contas de hoje. Tente amanhã.",
  unaudited_client_can_only_post_to_private_accounts: "enquanto o TikTok não aprovar o aplicativo, a conta precisa estar privada na hora de publicar.",
  privacy_level_option_mismatch: "essa privacidade não está mais disponível na conta. Escolha de novo.",
};

// ---------- entrar com a conta ----------
const volta = (url, rede) => `${url.origin}/painel/volta/${rede}`;
const assinar = (env, dado) => hmacHex("estado|" + env.CHAVE_DADOS, dado);
export async function comecarLogin(C, rede, url) {
  if (!REDES[rede]) return json({ erro: "Rede desconhecida." }, 400);
  if (!configurada(C.env, rede)) return json({ erro: `Falta criar os segredos do ${REDES[rede]} no Cloudflare.` }, 503);
  const dado = `${C.id}.${rede}.${Math.floor(Date.now() / 1000) + 600}.${sorteio(12)}`, state = dado + "." + (await assinar(C.env, dado));
  const comuns = { redirect_uri: volta(url, rede), scope: PERMISSOES[rede].join(","), response_type: "code", state };
  return json({ url: rede === "threads"
    ? "https://threads.com/oauth/authorize?" + new URLSearchParams({ client_id: C.env.THREADS_APP_ID, ...comuns })
    : "https://www.tiktok.com/v2/auth/authorize/?" + new URLSearchParams({ client_key: C.env.TIKTOK_CLIENT_KEY, disable_auto_auth: "1", ...comuns }) });
}
const tokenTikTok = async (env, corpo) => {
  const { r, d } = await chamar(`${TIKTOK}/v2/oauth/token/`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_key: env.TIKTOK_CLIENT_KEY, client_secret: env.TIKTOK_CLIENT_SECRET, ...corpo }) });
  if (!r.ok || !d.access_token) throw new ErroRede("TikTok: " + limpar(d.error_description || d.error || r.status, 200), { acesso: d.error === "invalid_grant", incerto: r.status >= 500 });
  return d;
};
// Devolve o aviso para o painel mostrar.
export async function terminarLogin(C, rede, url) {
  const q = url.searchParams, p = String(q.get("state") || "").split("."), dado = p.slice(0, 4).join(".");
  if (p.length !== 5 || p[0] !== String(C.id) || p[1] !== rede || Number(p[2]) < Date.now() / 1000 || !(await iguais(p[4], await assinar(C.env, dado)))) return "expirou";
  const code = limpar(q.get("code"), 2000);
  if (!code) return "negado";
  let conta, usuario, token, renova = null, segundos;
  if (rede === "threads") {
    const { r, d } = await chamar(`${THREADS}/oauth/access_token`, { method: "POST", body: new URLSearchParams({ client_id: C.env.THREADS_APP_ID, client_secret: C.env.THREADS_APP_SECRET, grant_type: "authorization_code", redirect_uri: volta(url, rede), code }) });
    if (!r.ok || !d.access_token) throw new ErroRede("Threads: " + limpar(d.error_message || d.error?.message || r.status, 200));
    const l = await chamar(`${THREADS}/access_token?` + new URLSearchParams({ grant_type: "th_exchange_token", client_secret: C.env.THREADS_APP_SECRET, access_token: d.access_token }), {});
    if (!l.d.access_token) throw new ErroRede("Threads: não liberou o acesso de longa duração. " + limpar(l.d.error?.message || l.r.status, 150));
    token = l.d.access_token; segundos = l.d.expires_in;
    const eu = await threads(token, "me", { fields: "id,username" });
    conta = String(eu.id || ""); usuario = limpar(eu.username, 80);
  } else {
    const d = await tokenTikTok(C.env, { grant_type: "authorization_code", redirect_uri: volta(url, rede), code });
    if (!String(d.scope).split(",").includes("video.publish")) return "sem_permissao";
    token = d.access_token; renova = d.refresh_token; segundos = d.expires_in; conta = String(d.open_id || "");
    usuario = limpar((await tiktok(token, "post/publish/creator_info/query/").catch(() => ({}))).creator_username, 80);
  }
  if (!conta) throw new ErroRede("A rede não disse qual é a conta.");
  const antiga = await lerConta(C, rede, conta), dono = `${C.id}|${rede}`;
  // Se a conta já é de outro cliente, a condição do final não deixa trocar o dono.
  const r = await C.db.prepare(`INSERT INTO contas (cliente, rede, conta_id, usuario, token, renova, expira, ligada_em) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(rede, conta_id) DO UPDATE SET
    usuario=excluded.usuario, token=excluded.token, renova=excluded.renova, expira=excluded.expira, ligada_em=excluded.ligada_em, reconectar=0, trava_ate=NULL WHERE contas.cliente=excluded.cliente`)
    .bind(C.id, rede, conta, usuario, await cifrar(C.env, dono, token), renova && (await cifrar(C.env, dono, renova)), daqui((segundos || 3600) * 1000), agoraISO()).run();
  if (!r.meta.changes) return "outra";
  return antiga && !antiga.reconectar ? "mesma" : "ok";
}
// O que estava na fila foi aprovado para esta conta: sem ela, volta para revisão.
const soltarFila = (C, rede, conta) => C.db.prepare("UPDATE posts SET status='rascunho', envio_id=NULL, envio_em=NULL, opcoes=NULL, trava_ate=NULL WHERE cliente=? AND rede=? AND conta=? AND status='agendado'").bind(C.id, rede, conta).run();

export const lerConta = (C, rede, conta) => C.db.prepare("SELECT * FROM contas WHERE cliente=? AND rede=? AND conta_id=?").bind(C.id, rede, String(conta || "")).first();
// Sem escolha feita, vale a única conta da rede. Com duas ou mais, a pessoa precisa escolher.
export async function escolherConta(C, rede, conta) {
  if (conta) return lerConta(C, rede, conta);
  const l = (await C.db.prepare("SELECT * FROM contas WHERE cliente=? AND rede=? LIMIT 2").bind(C.id, rede).all()).results;
  return l.length === 1 ? l[0] : null;
}
export const pedirReconexao = (C, rede, conta) => C.db.prepare("UPDATE contas SET reconectar=1 WHERE cliente=? AND rede=? AND conta_id=?").bind(C.id, rede, conta).run();

// O TikTok troca a chave de renovação a cada uso, então só uma renovação por vez.
export async function acesso(C, rede, conta) {
  const c = await lerConta(C, rede, conta), dono = `${C.id}|${rede}`;
  if (!c || c.reconectar) throw new ErroRede(`Conecte a conta do ${REDES[rede]} em Ajustes.`, { codigo: "sem_conexao" });
  const falta = Date.parse(c.expira) - Date.now(), token = await decifrar(C.env, dono, c.token);
  if (!token) { await pedirReconexao(C, rede, conta); throw new ErroRede(`Conecte de novo a conta do ${REDES[rede]}.`, { codigo: "sem_conexao" }); }
  if (falta > (rede === "threads" ? 10 * 864e5 : 15 * 60e3)) return { token, conta: c.conta_id };
  const t = agoraISO();
  if (!(await C.db.prepare("UPDATE contas SET trava_ate=? WHERE cliente=? AND rede=? AND conta_id=? AND (trava_ate IS NULL OR trava_ate<?)").bind(daqui(60e3), C.id, rede, conta, t).run()).meta.changes) {
    if (falta > 30e3) return { token, conta: c.conta_id };
    throw new ErroRede("A conexão está sendo renovada. Tente em um minuto.", { codigo: "renovando" });
  }
  try {
    let novo, renova = c.renova;
    if (rede === "threads") {
      const { d } = await chamar(`${THREADS}/refresh_access_token?` + new URLSearchParams({ grant_type: "th_refresh_token", access_token: token }), {});
      if (!d.access_token) throw new ErroRede("Threads não renovou o acesso.", { acesso: d.error?.code === 190 });
      novo = d;
    } else {
      novo = await tokenTikTok(C.env, { grant_type: "refresh_token", refresh_token: await decifrar(C.env, dono, c.renova || "") });
      if (novo.refresh_token) renova = await cifrar(C.env, dono, novo.refresh_token);
    }
    await C.db.prepare("UPDATE contas SET token=?, renova=?, expira=?, trava_ate=NULL WHERE cliente=? AND rede=? AND conta_id=?").bind(await cifrar(C.env, dono, novo.access_token), renova, daqui((novo.expires_in || 3600) * 1000), C.id, rede, c.conta_id).run();
    return { token: novo.access_token, conta: c.conta_id };
  } catch (e) {
    if (e.acesso || falta <= 0 && !e.incerto) await pedirReconexao(C, rede, conta);
    else if (falta > 60e3) return { token, conta: c.conta_id };
    throw e;
  }
}

export async function desconectar(C, rede, conta) {
  const c = await lerConta(C, rede, conta);
  if (!c) return json({ erro: "Conta não encontrada." }, 404);
  if (rede === "tiktok" && configurada(C.env, rede)) {
    const token = await decifrar(C.env, `${C.id}|${rede}`, c.token);
    if (token) await chamar(`${TIKTOK}/v2/oauth/revoke/`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_key: C.env.TIKTOK_CLIENT_KEY, client_secret: C.env.TIKTOK_CLIENT_SECRET, token }) }).catch(() => {});
  }
  await soltarFila(C, rede, c.conta_id);
  await C.db.prepare("DELETE FROM contas WHERE cliente=? AND rede=? AND conta_id=?").bind(C.id, rede, c.conta_id).run();
  return json({ ok: true });
}

// ---------- avisos da Meta: a pessoa removeu o app ou pediu para apagar os dados ----------
export async function avisoMeta(request, env, url, apagar) {
  if (!env.THREADS_APP_SECRET) return json({ erro: "indisponivel" }, 503);
  const f = await request.formData().catch(() => null), [sig, corpo] = String(f?.get("signed_request") || "").split(".");
  let d = null;
  try { if (corpo && (await iguais(deB64(sig).join(), (await hmacBytes(env.THREADS_APP_SECRET, corpo)).join()))) d = JSON.parse(new TextDecoder().decode(deB64(corpo))); } catch { /* assinatura inválida */ }
  if (!d?.user_id) return json({ erro: "assinatura" }, 401);
  const conta = String(d.user_id), c = await env.DB.prepare("SELECT cliente FROM contas WHERE rede='threads' AND conta_id=?").bind(conta).first();
  if (c) {
    await soltarFila({ id: c.cliente, db: env.DB }, "threads", conta);
    await env.DB.prepare("DELETE FROM contas WHERE rede='threads' AND conta_id=?").bind(conta).run();
    if (apagar) await env.DB.prepare("DELETE FROM comentarios WHERE cliente=? AND post IN (SELECT id FROM posts WHERE cliente=? AND rede='threads' AND conta=?)").bind(c.cliente, c.cliente, conta).run();
  }
  if (!apagar) return json({ ok: true });
  const codigo = sorteio(16);
  await env.DB.prepare("INSERT INTO exclusoes (codigo, criado_em) VALUES (?,?)").bind(codigo, agoraISO()).run();
  return json({ url: `${url.origin}/exclusao?codigo=${codigo}`, confirmation_code: codigo });
}
