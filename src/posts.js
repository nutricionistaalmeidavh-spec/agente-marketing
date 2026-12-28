// Posts no painel: criar com IA, editar, aprovar e a rotina diária.
import { json, limpar, inteiro, lerConfig, gravarConfig, agoraISO, daqui, diaBR, horaBR, noBR } from "./base.js";
import { REDES, tiktok, acesso, escolherConta } from "./redes.js";
import { conferirMidia, apagarMidia } from "./midia.js";
import { conferirOpcoes, auditado, publicarPost } from "./publicar.js";
import { criarPosts, avisoIA } from "./ia.js";

const LIMITE_TEXTO = { threads: 500, tiktok: 2200 };
const um = async (C, id) => C.db.prepare("SELECT * FROM posts WHERE cliente=? AND id=?").bind(C.id, Number(id) || 0).first();
const inserir = (C, p) => C.db.prepare("INSERT INTO posts (cliente, rede, conta, status, titulo, texto, roteiro, quando, origem, criado_em) VALUES (?,?,?,?,?,?,?,?,?,?)")
  .bind(C.id, p.rede, p.conta || null, p.status || "rascunho", p.titulo || null, p.texto, p.roteiro ? JSON.stringify(p.roteiro) : null, p.quando || null, p.origem, agoraISO()).run();

export async function listarPosts(C) {
  const r = await C.db.prepare("SELECT id, rede, conta, status, titulo, texto, roteiro, midia, opcoes, quando, link, erro, origem, publicado_em FROM posts WHERE cliente=? ORDER BY CASE status WHEN 'falhou' THEN 0 WHEN 'rascunho' THEN 1 WHEN 'publicando' THEN 2 WHEN 'agendado' THEN 2 ELSE 3 END, COALESCE(publicado_em, '') DESC, quando, id DESC LIMIT 200").bind(C.id).all();
  return json({ posts: r.results.map((p) => { const m = JSON.parse(p.midia || "null"); return { ...p, roteiro: JSON.parse(p.roteiro || "null"), opcoes: JSON.parse(p.opcoes || "null"), midia: m && { tipo: m.tipo, mime: m.mime, segundos: m.segundos } }; }) });
}
export async function gerar(C, corpo) {
  if (!REDES[corpo.rede]) return json({ erro: "Escolha a rede." }, 400);
  const n = inteiro(corpo.quantos, 1, corpo.rede === "threads" ? 7 : 3);
  const conta = (await escolherConta(C, corpo.rede, corpo.conta))?.conta_id;
  if (corpo.conta && !conta) return json({ erro: "Conta não encontrada." }, 404);
  let novos;
  try { novos = await criarPosts(C, corpo.rede, n, limpar(corpo.tema, 300)); } catch (e) {
    return e.message === "sem_marca" ? json({ erro: "Antes, conte em Marca o que a sua empresa faz." }, 409) : json({ erro: avisoIA(e) }, 503);
  }
  for (const p of novos.reverse()) await inserir(C, { ...p, rede: corpo.rede, conta, origem: "ia" });
  return novos.length ? json({ ok: true, criados: novos.length }) : json({ erro: avisoIA() }, 503);
}
// Um clique em Salvar guarda; em Aprovar, confere as regras da rede e coloca na fila.
export async function salvarPost(C, corpo, ctx) {
  let p = corpo.id ? await um(C, corpo.id) : null;
  if (corpo.id && !p) return json({ erro: "Post não encontrado." }, 404);
  if (p && ["publicando", "publicado"].includes(p.status)) return json({ erro: "Esse post já saiu ou está saindo." }, 409);
  const rede = p?.rede || corpo.rede, texto = limpar(corpo.texto, 5000);
  if (!REDES[rede]) return json({ erro: "Escolha a rede." }, 400);
  if (!texto) return json({ erro: "Escreva o texto." }, 400);
  if (texto.length > LIMITE_TEXTO[rede]) return json({ erro: `O texto passa de ${LIMITE_TEXTO[rede]} caracteres.` }, 400);
  const antiga = JSON.parse(p?.midia || "null");
  const midia = corpo.midia === undefined ? antiga : await conferirMidia(C, corpo.midia);
  if (midia === undefined) return json({ erro: "O arquivo não foi encontrado. Envie de novo." }, 400);
  if (rede === "tiktok" && midia && midia.tipo !== "video") return json({ erro: "No TikTok, envie um vídeo." }, 400);

  const c = await escolherConta(C, rede, corpo.conta === undefined ? p?.conta : corpo.conta), conta = c?.conta_id || null;
  if (corpo.conta && !c) return json({ erro: "Conta não encontrada." }, 404);
  let quando = null, opcoes = null;
  if (corpo.aprovar) {
    quando = corpo.quando ? new Date(corpo.quando) : new Date();
    if (Number.isNaN(+quando) || +quando > Date.now() + 90 * 864e5) return json({ erro: "Escolha uma data nos próximos 90 dias." }, 400);
    if (+quando < Date.now() - 5 * 60e3) return json({ erro: "Esse horário já passou." }, 400);
    quando = quando.toISOString();
    if (!c && (await C.db.prepare("SELECT 1 FROM contas WHERE cliente=? AND rede=?").bind(C.id, rede).first())) return json({ erro: "Escolha a conta." }, 400);
    if (!c || c.reconectar) return json({ erro: `Conecte a conta do ${REDES[rede]} em Ajustes.` }, 409);
    if (rede === "tiktok") {
      if (!midia) return json({ erro: "Envie o vídeo gravado." }, 400);
      const o = corpo.opcoes || {};
      if (o.aceito !== true) return json({ erro: "Marque que você concorda com o envio ao TikTok." }, 400);
      opcoes = { privacidade: limpar(o.privacidade, 40), aceito: true, aceito_em: agoraISO(), ...Object.fromEntries(["comentar", "dueto", "costurar", "divulgacao", "marca_propria", "parceria", "feito_com_ia"].map((k) => [k, o[k] === true])) };
      let perfil;
      try { perfil = await tiktok((await acesso(C, rede, conta)).token, "post/publish/creator_info/query/"); } catch (e) { return json({ erro: e.message }, 502); }
      const erro = conferirOpcoes(C.env, opcoes, perfil, midia);
      if (erro) return json({ erro }, 400);
    }
  }
  const status = corpo.aprovar ? "agendado" : "rascunho";
  if (!p) p = { id: (await inserir(C, { rede, conta, texto, origem: "pessoa" })).meta.last_row_id };
  const r = await C.db.prepare("UPDATE posts SET conta=?, texto=?, midia=?, opcoes=?, status=?, quando=?, envio_id=NULL, envio_em=NULL, tentativas=0, trava_ate=NULL, erro=NULL WHERE cliente=? AND id=? AND status NOT IN ('publicando','publicado')")
    .bind(conta, texto, midia && JSON.stringify(midia), opcoes && JSON.stringify(opcoes), status, quando || p.quando || null, C.id, p.id).run();
  if (!r.meta.changes) return json({ erro: "Esse post já saiu ou está saindo." }, 409);
  if (antiga && antiga.chave !== midia?.chave) await apagarMidia(C, antiga);
  if (quando && quando <= agoraISO()) ctx.waitUntil(publicarPost(C, { id: p.id }));
  return json({ ok: true, id: p.id });
}
export async function apagarPost(C, id) {
  const p = await um(C, id);
  if (!p) return json({ erro: "Post não encontrado." }, 404);
  const r = await C.db.prepare("DELETE FROM posts WHERE cliente=? AND id=? AND status NOT IN ('publicando','publicado')").bind(C.id, p.id).run();
  if (!r.meta.changes) return json({ erro: "Esse post já saiu. Para tirar do ar, apague na própria rede." }, 409);
  await apagarMidia(C, JSON.parse(p.midia || "null"));
  return json({ ok: true });
}
// O TikTok manda mostrar a conta e as opções dela na hora de aprovar.
export async function contaTikTok(C, conta) {
  try {
    const k = await escolherConta(C, "tiktok", conta), c = await tiktok((await acesso(C, "tiktok", k?.conta_id)).token, "post/publish/creator_info/query/");
    return json({ nome: c.creator_nickname, usuario: c.creator_username, privacidades: c.privacy_level_options || [], sem_comentario: !!c.comment_disabled, sem_dueto: !!c.duet_disabled, sem_costura: !!c.stitch_disabled, max_segundos: c.max_video_post_duration_sec || 0, auditado: auditado(C.env) });
  } catch (e) { return json({ erro: e.message }, 502); }
}

// ---------- rotina diária ----------
export async function lerRotina(C) {
  const r = JSON.parse(await lerConfig(C, "rotina", "{}"));
  return { ligada: !!r.ligada, horas: r.horas || ["09:00", "18:00"], publicar: r.publicar === "automatico" ? "automatico" : "aprovar", tiktok: r.tiktok || 0, conta: r.conta || "" };
}
export async function salvarRotina(C, corpo) {
  const horas = [...new Set((Array.isArray(corpo.horas) ? corpo.horas : []).filter((h) => /^([01]\d|2[0-3]):[0-5]\d$/.test(h)))].sort().slice(0, 5);
  if (!horas.length) return json({ erro: "Escolha pelo menos um horário." }, 400);
  const c = await escolherConta(C, "threads", corpo.conta);
  if (corpo.conta && !c) return json({ erro: "Conta não encontrada." }, 404);
  if (corpo.ligada === true && !c && (await C.db.prepare("SELECT 1 FROM contas WHERE cliente=? AND rede='threads'").bind(C.id).first())) return json({ erro: "Escolha a conta do Threads." }, 400);
  await gravarConfig(C, "rotina", JSON.stringify({ conta: corpo.conta ? c.conta_id : "", ligada: corpo.ligada === true, horas, publicar: corpo.publicar === "automatico" ? "automatico" : "aprovar", tiktok: inteiro(corpo.tiktok, 0, 3) }));
  return json({ ok: true });
}
// Uma vez por dia, a partir das 6h: um post do Threads para cada horário e, na segunda, os roteiros do TikTok da semana.
export async function rodarRotina(C) {
  const r = await lerRotina(C), dia = diaBR();
  if (!r.ligada || horaBR() < "06:00") return false;
  const vez = await C.db.prepare("INSERT INTO config (cliente, chave, valor) VALUES (?, 'rotina_dia', ?) ON CONFLICT(cliente, chave) DO UPDATE SET valor=excluded.valor WHERE valor<>excluded.valor").bind(C.id, dia).run();
  if (!vez.meta.changes) return false;
  const horas = r.horas.map((h) => noBR(dia, h)).filter((h) => h > daqui(10 * 60e3));
  if (horas.length) {
    const c = await escolherConta(C, "threads", r.conta), sozinho = r.publicar === "automatico" && c && !c.reconectar;
    const novos = await criarPosts(C, "threads", horas.length, "");
    for (const [i, p] of novos.entries()) await inserir(C, { ...p, rede: "threads", conta: c?.conta_id, origem: "ia", quando: horas[i], status: sozinho ? "agendado" : "rascunho" });
  }
  if (r.tiktok && new Date(dia + "T12:00:00Z").getUTCDay() === 1) for (const p of await criarPosts(C, "tiktok", r.tiktok, "")) await inserir(C, { ...p, rede: "tiktok", conta: (await escolherConta(C, "tiktok"))?.conta_id, origem: "ia" });
  return true;
}
