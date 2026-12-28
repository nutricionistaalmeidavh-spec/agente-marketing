// agente-social — cria, aprova e publica posts no Threads e no TikTok pelas APIs oficiais, para vários clientes.
// Segredos (criados no Cloudflare, nunca no código):
//   PAINEL_SENHA (12+), CHAVE_DADOS (32+), THREADS_APP_ID, THREADS_APP_SECRET, TIKTOK_CLIENT_KEY, TIKTOK_CLIENT_SECRET
// Variáveis: ENDERECO (https://...), TIKTOK_AUDITADO ("1" depois da aprovação do TikTok), LIMITE_IA (opcional)
import PAINEL_HTML from "./painel.html";
import { pagina } from "./site.js";
import { json, limpar, iguais, hmacHex, agoraISO, daqui, chaveOk, prepararBanco, carregarCliente, lerConfig, gravarConfig, resumo } from "./base.js";
import { REDES, configurada, comecarLogin, terminarLogin, desconectar, avisoMeta } from "./redes.js";
import { guardarMidia, abrirMidia, entregar } from "./midia.js";
import { CAMPOS_MARCA, lerMarca, gastoHoje, limiteCliente } from "./ia.js";
import { publicarPost, auditado } from "./publicar.js";
import { listarPosts, gerar, salvarPost, apagarPost, contaTikTok, lerRotina, salvarRotina, rodarRotina } from "./posts.js";
import { lerComentarios, prepararRespostas, responder, listarComentarios, mudarComentario } from "./comentarios.js";
import { listarClientes, criarCliente, mudarCliente, conferirSenha } from "./clientes.js";

const SESSAO_S = 7 * 24 * 3600, SO_DONO = ["clientes", "cliente-criar", "cliente-mudar"];
const donoAtivo = (env) => String(env.PAINEL_SENHA || "").length >= 12 && chaveOk(env);

// Espaço ou quebra de linha colados junto com a chave fazem a rede recusar a conexão.
const ajustarEnv = (env, origem = "") => ({ ...env, ENDERECO: String(env.ENDERECO || origem).replace(/\/$/, ""),
  ...Object.fromEntries(["THREADS_APP_ID", "THREADS_APP_SECRET", "TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET"].map((k) => [k, String(env[k] || "").trim()])) });

// A Meta repete no erro a chave que recebeu. Nenhum segredo pode ir para o painel, o banco ou os registros.
function motivoSeguro(env, e) {
  const m = String(e?.message || e);
  if (/client.?secret/i.test(m)) return "a chave secreta do aplicativo está errada. Confira no Cloudflare.";
  return resumo(["PAINEL_SENHA", "CHAVE_DADOS", "THREADS_APP_SECRET", "TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET"].reduce((t, k) => (env[k] ? t.replaceAll(env[k], "[oculto]") : t), m));
}

// ---------- sessão ----------
const chaveSessao = (env, c) => hmacHex("sessao|" + env.CHAVE_DADOS, `${c.id}|${c.id === 1 ? env.PAINEL_SENHA : c.senha_hash}`);
async function criarCookie(env, c) {
  const exp = Math.floor(Date.now() / 1000) + SESSAO_S;
  // Lax: a volta do Threads e do TikTok é um link vindo de outro site e precisa da sessão.
  return `agente_social=${exp}.${c.id}.${await hmacHex(await chaveSessao(env, c), String(exp))}; Path=/painel; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSAO_S}`;
}
async function lerSessao(request, env) {
  const m = (request.headers.get("cookie") || "").match(/(?:^|;\s*)agente_social=(\d+)\.(\d+)\.([0-9a-f]{64})(?:;|$)/);
  if (!m || Number(m[1]) < Date.now() / 1000 || !donoAtivo(env)) return null;
  const c = await env.DB.prepare("SELECT id, senha_hash FROM clientes WHERE id=? AND ativa=1").bind(Number(m[2])).first();
  return c && (await iguais(m[3], await hmacHex(await chaveSessao(env, c), m[1]))) ? carregarCliente(env, c.id) : null;
}
async function rotaLogin(request, env) {
  if (!donoAtivo(env)) return json({ erro: "Crie no Cloudflare os segredos PAINEL_SENHA (12 caracteres ou mais) e CHAVE_DADOS (32 ou mais)." }, 503);
  const ip = request.headers.get("cf-connecting-ip") || "?", f = await env.DB.prepare("SELECT n, desde FROM login_falhas WHERE ip=?").bind(ip).first();
  const recente = f && Date.now() - Date.parse(f.desde) < 15 * 60000;
  if (recente && f.n >= 5) return json({ erro: "Muitas tentativas. Espere 15 minutos." }, 429);
  const c = await request.json().catch(() => ({})), senha = String(c?.senha || "").trim(), codigo = limpar(c?.codigo, 60).toLowerCase();
  let quem = null;
  if (codigo) {
    const r = await env.DB.prepare("SELECT id, senha_hash FROM clientes WHERE codigo=? AND id>1 AND ativa=1").bind(codigo).first();
    if (r && (await conferirSenha(r.senha_hash, senha))) quem = r;
  } else if (await iguais(senha, env.PAINEL_SENHA)) quem = { id: 1 };
  if (quem) {
    await env.DB.prepare("DELETE FROM login_falhas WHERE ip=?").bind(ip).run();
    return json({ ok: true }, 200, { "set-cookie": await criarCookie(env, quem) });
  }
  await env.DB.prepare(recente ? "UPDATE login_falhas SET n=n+1 WHERE ip=?" : "INSERT INTO login_falhas (ip, n, desde) VALUES (?, 1, ?) ON CONFLICT(ip) DO UPDATE SET n=1, desde=excluded.desde").bind(...(recente ? [ip] : [ip, agoraISO()])).run();
  return json({ erro: codigo ? "Código ou senha errados." : "Senha errada." }, 401);
}

// ---------- API do painel ----------
async function rotaApi(request, env, ctx, caminho, C, url) {
  if (C.id !== 1 && SO_DONO.includes(caminho)) return json({ erro: "Sem permissão neste acesso." }, 403);
  if (request.method !== "POST") switch (caminho) {
    case "estado": {
      const con = (await C.db.prepare("SELECT rede, conta_id AS id, usuario, reconectar FROM contas WHERE cliente=? ORDER BY ligada_em").bind(C.id).all()).results;
      return json({ dono: C.id === 1, nome: C.nome, redes: Object.keys(REDES).map((r) => ({ rede: r, nome: REDES[r], disponivel: configurada(env, r), contas: con.filter((x) => x.rede === r) })),
        marca: await lerMarca(C), rotina: await lerRotina(C), respostas: await lerConfig(C, "respostas", "aprovar"), erro_conexao: await lerConfig(C, "erro_conexao", ""), tiktok_auditado: auditado(env), ia_hoje: Math.min(100, Math.round((await gastoHoje(C.db, C.id)) / limiteCliente(env) * 100)) });
    }
    case "posts": return listarPosts(C);
    case "comentarios": return listarComentarios(C);
    case "conta-tiktok": return contaTikTok(C, url.searchParams.get("conta"));
    case "midia": {
      const p = await C.db.prepare("SELECT midia FROM posts WHERE cliente=? AND id=?").bind(C.id, Number(url.searchParams.get("post")) || 0).first(), m = JSON.parse(p?.midia || "null");
      return m ? entregar(request, env, m.chave) : json({ erro: "nao_encontrado" }, 404);
    }
    case "clientes": return listarClientes(C.db);
    default: return json({ erro: "nao_encontrado" }, 404);
  }
  if (caminho === "midia") return guardarMidia(C, request);
  const corpo = (await request.json().catch(() => null)) || {};
  switch (caminho) {
    case "conectar": return comecarLogin(C, corpo.rede, new URL(env.ENDERECO));
    case "desconectar": return desconectar(C, corpo.rede, corpo.conta);
    case "marca": await gravarConfig(C, "marca", JSON.stringify(Object.fromEntries(Object.entries(CAMPOS_MARCA).map(([k, max]) => [k, limpar(corpo[k], max)])))); return json({ ok: true });
    case "rotina": return salvarRotina(C, corpo);
    case "respostas": await gravarConfig(C, "respostas", corpo.modo === "automatico" ? "automatico" : "aprovar"); return json({ ok: true });
    case "gerar": return gerar(C, corpo);
    case "post": return salvarPost(C, corpo, ctx);
    case "post-apagar": return apagarPost(C, corpo.id);
    case "comentario": return mudarComentario(C, corpo);
    case "cliente-criar": return criarCliente(C.db, corpo);
    case "cliente-mudar": return mudarCliente(C.db, corpo);
    default: return json({ erro: "nao_encontrado" }, 404);
  }
}

// ---------- a cada 5 minutos ----------
// Pouca coisa por rodada, para caber nos limites do plano grátis do Cloudflare.
export async function rodada(env) {
  if (!chaveOk(env)) return;
  const db = env.DB, t = agoraISO();
  const tentar = async (nome, id, f) => { try { const C = await carregarCliente(env, id); if (C) return await f(C); } catch (e) { console.error(nome, id, resumo(e)); } };
  const fila = (await db.prepare("SELECT p.id, p.cliente FROM posts p JOIN clientes c ON c.id=p.cliente AND c.ativa=1 WHERE (p.status='agendado' AND p.quando<=?) OR (p.status='publicando' AND (p.trava_ate IS NULL OR p.trava_ate<?)) ORDER BY p.quando LIMIT 5").bind(t, t).all()).results;
  for (const p of fila) await tentar("publicar", p.cliente, (C) => publicarPost(C, p));
  const presas = (await db.prepare("SELECT id, cliente FROM comentarios WHERE status='enviando' AND trava_ate<? LIMIT 2").bind(t).all()).results;
  for (const c of presas) await tentar("resposta", c.cliente, (C) => responder(C, c.id));
  const vez = await db.prepare("SELECT x.cliente, x.conta_id FROM contas x JOIN clientes c ON c.id=x.cliente AND c.ativa=1 WHERE x.rede='threads' AND x.reconectar=0 AND (x.lido_em IS NULL OR x.lido_em<?) ORDER BY x.lido_em LIMIT 1").bind(daqui(-14 * 60e3)).first();
  if (vez) await tentar("comentarios", vez.cliente, async (C) => { await lerComentarios(C, vez.conta_id); await prepararRespostas(C); });
  const lig = (await db.prepare("SELECT cliente FROM config WHERE chave='rotina' ORDER BY cliente").all()).results;
  for (const r of lig) if (await tentar("rotina", r.cliente, rodarRotina)) break;
}

const CABECALHO = { "content-type": "text/html; charset=utf-8", "x-frame-options": "DENY", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer" };
const CSP = "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'; style-src 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; ";

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url), p = url.pathname, post = request.method === "POST";
    env = ajustarEnv(env, url.origin);
    if (p === "/healthz") return json({ ok: true, painel: donoAtivo(env), threads: configurada(env, "threads"), tiktok: configurada(env, "tiktok") });
    const site = pagina(p);
    if (site) return new Response(site, { headers: { ...CABECALHO, "content-security-policy": CSP + "script-src 'none'", "cache-control": "public, max-age=300" } });
    if (p === "/painel" || p === "/painel/") return new Response(PAINEL_HTML, { headers: { ...CABECALHO, "cache-control": "no-store", "content-security-policy": CSP + "script-src 'unsafe-inline'; connect-src 'self'" } });
    if (p.startsWith("/midia/") && chaveOk(env)) return abrirMidia(request, env, url);
    if (post && (p === "/meta/desconectar" || p === "/meta/apagar")) { await prepararBanco(env.DB); return avisoMeta(request, env, new URL(env.ENDERECO), p === "/meta/apagar"); }
    if (!p.startsWith("/painel/")) return json({ erro: "nao_encontrado" }, 404);
    await prepararBanco(env.DB);
    if (post && request.headers.get("x-artisys") !== "1") return json({ erro: "origem" }, 403);
    if (p === "/painel/login" && post) return rotaLogin(request, env);
    if (p === "/painel/sair" && post) return json({ ok: true }, 200, { "set-cookie": "agente_social=; Path=/painel; HttpOnly; Secure; SameSite=Lax; Max-Age=0" });
    const C = await lerSessao(request, env), volta = /^\/painel\/volta\/(threads|tiktok)$/.exec(p);
    if (volta) {
      const aviso = !C ? "expirou" : await terminarLogin(C, volta[1], new URL(env.ENDERECO + p + url.search)).catch(async (e) => {
        const motivo = motivoSeguro(env, e);
        console.error("login_rede", motivo);
        await gravarConfig(C, "erro_conexao", motivo); // o painel mostra o motivo que a rede deu
        return "erro";
      });
      return new Response(null, { status: 302, headers: { location: `/painel?rede=${volta[1]}&aviso=${aviso}`, "referrer-policy": "no-referrer" } });
    }
    if (!C) return json({ erro: "login" }, 401);
    if (!p.startsWith("/painel/api/")) return json({ erro: "nao_encontrado" }, 404);
    try { return await rotaApi(request, env, ctx, p.slice("/painel/api/".length), C, url); }
    catch (e) { console.error("painel_falhou", resumo(e)); return json({ erro: "Não deu certo agora. Tente de novo." }, 500); }
  },
  async scheduled(_, env, ctx) {
    await prepararBanco(env.DB);
    ctx.waitUntil(rodada(ajustarEnv(env)));
  },
};
