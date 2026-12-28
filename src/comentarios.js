// Comentários do Threads: lê os dos posts recentes, a IA escreve a resposta, e ela sai com aprovação ou sozinha.
import { json, agoraISO, daqui, limpar, lerConfig, resumo } from "./base.js";
import { threads, acesso, pedirReconexao } from "./redes.js";
import { criarResposta } from "./ia.js";

export const LIMITE_AUTOMATICAS = 30; // por dia e por cliente
const um = (C, id) => C.db.prepare("SELECT c.*, p.texto AS post_texto, p.conta FROM comentarios c JOIN posts p ON p.id=c.post WHERE c.cliente=? AND c.id=?").bind(C.id, String(id)).first();

export async function lerComentarios(C, conta) {
  await C.db.prepare("UPDATE contas SET lido_em=? WHERE cliente=? AND rede='threads' AND conta_id=?").bind(agoraISO(), C.id, conta).run();
  const posts = (await C.db.prepare("SELECT id, remoto_id FROM posts WHERE cliente=? AND rede='threads' AND conta=? AND status='publicado' AND remoto_id IS NOT NULL AND publicado_em>? ORDER BY id DESC LIMIT 5").bind(C.id, conta, daqui(-7 * 864e5)).all()).results;
  if (!posts.length) return;
  const { token } = await acesso(C, "threads", conta);
  for (const p of posts) {
    const d = await threads(token, `${p.remoto_id}/conversation`, { fields: "id,text,username,timestamp,permalink,is_reply_owned_by_me,replied_to", limit: "50" });
    const deles = (d.data || []).filter((x) => x.id && !x.is_reply_owned_by_me && x.text), nossos = (d.data || []).filter((x) => x.is_reply_owned_by_me && x.replied_to?.id);
    const sqls = [
      ...deles.map((x) => C.db.prepare("INSERT OR IGNORE INTO comentarios (id, cliente, post, usuario, texto, link, criado_em) VALUES (?,?,?,?,?,?,?)").bind(String(x.id), C.id, p.id, limpar(x.username, 80), limpar(x.text, 1000), limpar(x.permalink, 300), new Date(x.timestamp || Date.now()).toISOString())),
      // Alguém da equipe já respondeu pelo aplicativo.
      ...nossos.map((x) => C.db.prepare("UPDATE comentarios SET status='respondido', respondido_em=? WHERE cliente=? AND id=? AND status IN ('novo','rascunho','falhou')").bind(agoraISO(), C.id, String(x.replied_to.id))),
    ];
    if (sqls.length) await C.db.batch(sqls);
  }
}

export async function prepararRespostas(C, max = 3) {
  const novos = (await C.db.prepare("SELECT c.*, p.texto AS post_texto FROM comentarios c JOIN posts p ON p.id=c.post WHERE c.cliente=? AND c.status='novo' ORDER BY c.criado_em LIMIT ?").bind(C.id, max).all()).results;
  if (!novos.length) return;
  const automatico = (await lerConfig(C, "respostas", "aprovar")) === "automatico";
  for (const c of novos) {
    const r = await criarResposta(C, c.post_texto, c.texto);
    const vez = automatico && r.pode && r.texto && (await automaticasHoje(C)) < LIMITE_AUTOMATICAS;
    const m = await C.db.prepare("UPDATE comentarios SET status='rascunho', resposta=?, automatica=? WHERE cliente=? AND id=? AND status='novo'").bind(r.texto, vez ? 1 : 0, C.id, c.id).run();
    if (vez && m.meta.changes) await responder(C, c.id);
  }
}
const automaticasHoje = async (C) => (await C.db.prepare("SELECT count(*) n FROM comentarios WHERE cliente=? AND automatica=1 AND respondido_em>?").bind(C.id, daqui(-864e5)).first()).n;

// Mesma lógica dos posts: guarda o envio antes de publicar e confere antes de repetir.
export async function responder(C, id) {
  const t = agoraISO();
  if (!(await C.db.prepare("UPDATE comentarios SET status='enviando', trava_ate=? WHERE cliente=? AND id=? AND resposta<>'' AND (status IN ('rascunho','falhou') OR (status='enviando' AND trava_ate<?))").bind(daqui(120e3), C.id, String(id), t).run()).meta.changes) return false;
  const c = await um(C, id), muda = (status, envio = c.envio_id) => C.db.prepare("UPDATE comentarios SET status=?, envio_id=?, respondido_em=?, tentativas=tentativas+1, trava_ate=? WHERE cliente=? AND id=?")
    .bind(status, envio, status === "respondido" ? agoraISO() : null, daqui(50e3), C.id, c.id).run();
  try {
    const { token } = await acesso(C, "threads", c.conta);
    if (c.envio_id) {
      const s = (await threads(token, c.envio_id, { fields: "status" })).status;
      if (s === "PUBLISHED") return !!(await muda("respondido"));
      if (s === "IN_PROGRESS") { await muda("enviando"); return false; }
      if (s !== "FINISHED") c.envio_id = null;
    }
    if (!c.envio_id) {
      c.envio_id = String((await threads(token, "me/threads", { media_type: "TEXT", text: c.resposta, reply_to_id: c.id }, "POST")).id);
      await C.db.prepare("UPDATE comentarios SET envio_id=? WHERE cliente=? AND id=?").bind(c.envio_id, C.id, c.id).run();
    }
    await threads(token, "me/threads_publish", { creation_id: c.envio_id }, "POST");
    await muda("respondido");
    return true;
  } catch (e) {
    console.error("resposta_falhou", resumo(e));
    if (e.acesso) await pedirReconexao(C, "threads", c.conta);
    await muda(e.incerto && c.envio_id && c.tentativas < 5 ? "enviando" : "falhou");
    return false;
  }
}

export async function listarComentarios(C) {
  const r = await C.db.prepare("SELECT c.id, c.usuario, c.texto, c.link, c.status, c.resposta, c.criado_em, c.automatica, substr(p.texto,1,120) AS post, p.conta FROM comentarios c JOIN posts p ON p.id=c.post WHERE c.cliente=? AND c.status<>'ignorado' ORDER BY CASE WHEN c.status IN ('novo','rascunho','falhou') THEN 0 ELSE 1 END, c.criado_em DESC LIMIT 100").bind(C.id).all();
  return json({ comentarios: r.results });
}
export async function mudarComentario(C, corpo) {
  const c = await um(C, corpo.id);
  if (!c) return json({ erro: "Comentário não encontrado." }, 404);
  if (["respondido", "enviando"].includes(c.status)) return json({ erro: "Esse comentário já foi respondido." }, 409);
  if (corpo.acao === "ignorar") { await C.db.prepare("UPDATE comentarios SET status='ignorado' WHERE cliente=? AND id=?").bind(C.id, c.id).run(); return json({ ok: true }); }
  const texto = limpar(corpo.texto, 500);
  if (!texto) return json({ erro: "Escreva a resposta." }, 400);
  // Texto mudou: o envio preparado antes tinha o texto velho.
  await C.db.prepare("UPDATE comentarios SET resposta=?, status='rascunho', automatica=0, tentativas=0, envio_id=CASE WHEN resposta=? THEN envio_id END WHERE cliente=? AND id=? AND status IN ('novo','rascunho','falhou')").bind(texto, texto, C.id, c.id).run();
  if (await responder(C, c.id)) return json({ ok: true });
  const s = (await um(C, c.id)).status;
  return s === "enviando" ? json({ ok: true, enviando: true }) : json({ erro: "A resposta não saiu. Confira a conexão em Ajustes e tente de novo." }, 502);
}
