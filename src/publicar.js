// Publicação. Cada passo é salvo antes do próximo: se algo cair no meio, a próxima rodada confere na rede antes de repetir.
import { agoraISO, daqui, resumo, limpar } from "./base.js";
import { threads, tiktok, acesso, pedirReconexao, ErroRede } from "./redes.js";
import { linkMidia, apagarMidia } from "./midia.js";

const ESPERAS = [1, 5, 15], PRAZO_ENVIO = 2 * 3600e3;
export const auditado = (env) => String(env.TIKTOK_AUDITADO) === "1";
const mudar = (C, p, campos) => {
  const k = Object.keys(campos);
  Object.assign(p, campos);
  return C.db.prepare(`UPDATE posts SET ${k.map((x) => x + "=?").join(", ")} WHERE id=? AND cliente=?`).bind(...k.map((x) => campos[x]), p.id, C.id).run();
};
const falhar = (C, p, erro) => mudar(C, p, { status: "falhou", erro: limpar(erro, 300), trava_ate: null });
const esperar = (C, p) => mudar(C, p, { trava_ate: daqui(50e3) });

export async function publicarPost(C, p) {
  const t = agoraISO();
  const pego = await C.db.prepare("UPDATE posts SET status='publicando', erro=NULL, trava_ate=? WHERE id=? AND cliente=? AND ((status='agendado' AND quando<=?) OR (status='publicando' AND (trava_ate IS NULL OR trava_ate<?)))").bind(daqui(180e3), p.id, C.id, t, t).run();
  if (!pego.meta.changes) return;
  p = await C.db.prepare("SELECT * FROM posts WHERE id=?").bind(p.id).first();
  p.midia = p.midia ? JSON.parse(p.midia) : null;
  try {
    const a = await acesso(C, p.rede, p.conta);
    if (p.envio_id && Date.now() - Date.parse(p.envio_em) > PRAZO_ENVIO) return await falhar(C, p, "A rede não confirmou a publicação. Confira no perfil antes de tentar de novo.");
    await (p.rede === "threads" ? noThreads : noTikTok)(C, p, a);
  } catch (e) {
    console.error("publicar_falhou", p.rede, resumo(e));
    if (e.acesso) await pedirReconexao(C, p.rede, p.conta);
    if (e.acesso || e.codigo === "sem_conexao") return falhar(C, p, e.codigo === "sem_conexao" ? e.message : "O acesso à conta acabou. Conecte de novo em Ajustes.");
    if ((e.incerto || !(e instanceof ErroRede)) && p.envio_id) return esperar(C, p); // pode já ter saído: confere na próxima rodada
    const n = p.tentativas + 1;
    if (e.definitivo || n > ESPERAS.length || !(e instanceof ErroRede) || (p.rede === "tiktok" && e.codigo && e.codigo !== "rate_limit_exceeded" && e.codigo !== "renovando")) return falhar(C, p, e instanceof ErroRede ? e.message : "Erro inesperado ao publicar.");
    await mudar(C, p, { status: "agendado", tentativas: n, quando: daqui(ESPERAS[n - 1] * 60e3), erro: limpar(e.message, 300), trava_ate: null });
  }
}
async function pronto(C, p, remoto, link) {
  await mudar(C, p, { status: "publicado", remoto_id: remoto || null, link: link || null, publicado_em: agoraISO(), erro: null, trava_ate: null });
  await apagarMidia(C, p.midia);
  await C.db.prepare("UPDATE posts SET midia=NULL WHERE id=?").bind(p.id).run();
}

async function noThreads(C, p, { token }) {
  if (!p.envio_id) {
    const m = p.midia, corpo = { media_type: !m ? "TEXT" : m.tipo === "foto" ? "IMAGE" : "VIDEO", text: p.texto };
    if (m) corpo[m.tipo === "foto" ? "image_url" : "video_url"] = await linkMidia(C, m.chave);
    const d = await threads(token, "me/threads", corpo, "POST");
    await mudar(C, p, { envio_id: String(d.id), envio_em: agoraISO() });
    if (m) return esperar(C, p); // a Meta ainda vai buscar o arquivo
  } else {
    const s = await threads(token, p.envio_id, { fields: "status,error_message" });
    if (s.status === "PUBLISHED") {
      const l = await threads(token, "me/threads", { fields: "id,text,permalink", limit: "10" }).catch(() => ({}));
      const achado = (l.data || []).find((x) => limpar(x.text, 500) === p.texto);
      return pronto(C, p, achado?.id, achado?.permalink);
    }
    if (s.status === "IN_PROGRESS") return esperar(C, p);
    if (s.status !== "FINISHED") {
      await mudar(C, p, { envio_id: null, envio_em: null });
      throw new ErroRede("Threads: não conseguiu preparar o post. " + limpar(s.error_message, 150));
    }
  }
  const r = await threads(token, "me/threads_publish", { creation_id: p.envio_id }, "POST");
  await pronto(C, p, String(r.id));
  const l = await threads(token, String(r.id), { fields: "permalink" }).catch(() => null);
  if (l?.permalink) await mudar(C, p, { link: limpar(l.permalink, 300) });
}

const MOTIVOS = { duration_check_failed: "a duração do vídeo não é aceita nesta conta.", file_format_check_failed: "formato de vídeo não aceito. Use MP4.", frame_rate_check_failed: "o vídeo precisa ter entre 23 e 60 quadros por segundo.", picture_size_check_failed: "tamanho de imagem não aceito.", spam_risk_too_many_posts: "esta conta chegou ao limite de posts do dia.", spam_risk_text: "o TikTok recusou a legenda.", spam_risk: "o TikTok recusou o post.", publish_cancelled: "a publicação foi cancelada.", auth_removed: "a conta removeu o acesso. Conecte de novo." };
async function noTikTok(C, p, { token }) {
  if (p.envio_id) {
    const s = await tiktok(token, "post/publish/status/fetch/", { publish_id: p.envio_id });
    if (s.status === "PUBLISH_COMPLETE") return pronto(C, p, String(s.publicaly_available_post_id?.[0] ?? ""));
    if (s.status === "FAILED") return falhar(C, p, "TikTok: " + (MOTIVOS[s.fail_reason] || limpar(s.fail_reason, 100)));
    return esperar(C, p);
  }
  const o = JSON.parse(p.opcoes || "null"), m = p.midia;
  if (!o?.aceito || m?.tipo !== "video") return falhar(C, p, "Falta o vídeo ou a sua aprovação.");
  const c = await tiktok(token, "post/publish/creator_info/query/");
  const erro = conferirOpcoes(C.env, o, c, m);
  if (erro) return falhar(C, p, erro);
  const d = await tiktok(token, "post/publish/video/init/", {
    post_info: { title: p.texto, privacy_level: o.privacidade, disable_comment: !o.comentar, disable_duet: !o.dueto, disable_stitch: !o.costurar, brand_organic_toggle: !!o.marca_propria, brand_content_toggle: !!o.parceria, is_aigc: !!o.feito_com_ia },
    source_info: { source: "FILE_UPLOAD", video_size: m.tam, chunk_size: m.tam, total_chunk_count: 1 },
  });
  const arq = await C.env.MIDIA.get(m.chave);
  if (!arq) return falhar(C, p, "O vídeo não está mais guardado. Envie de novo.");
  await mudar(C, p, { envio_id: String(d.publish_id), envio_em: agoraISO() });
  const r = await fetch(d.upload_url, { method: "PUT", headers: { "content-type": m.mime, "content-length": String(m.tam), "content-range": `bytes 0-${m.tam - 1}/${m.tam}` }, body: arq.body, duplex: "half" }).catch((e) => { throw new ErroRede("O envio do vídeo caiu: " + resumo(e), { incerto: true }); });
  if (r.status !== 201 && r.status !== 206 && !r.ok) {
    if (r.status >= 500) throw new ErroRede("TikTok não confirmou o vídeo.", { incerto: true });
    return falhar(C, p, `TikTok recusou o arquivo (${r.status}).`);
  }
  await esperar(C, p);
}

// Regras do TikTok para publicar por aplicativo. A tela mostra; aqui confere de novo.
export function conferirOpcoes(env, o, conta, m) {
  if (!(conta.privacy_level_options || []).includes(o.privacidade)) return "Escolha quem pode ver o vídeo.";
  if (!auditado(env) && o.privacidade !== "SELF_ONLY") return "Até o TikTok aprovar o aplicativo, só dá para publicar como \"Só eu\".";
  if (o.divulgacao && !o.marca_propria && !o.parceria) return "Diga se a divulgação é da sua marca ou de outra.";
  if (o.parceria && o.privacidade === "SELF_ONLY") return "Parceria paga não pode ser publicada como \"Só eu\".";
  if ((o.comentar && conta.comment_disabled) || (o.dueto && conta.duet_disabled) || (o.costurar && conta.stitch_disabled)) return "Esta conta não permite uma das interações marcadas.";
  if (conta.max_video_post_duration_sec && m.segundos > conta.max_video_post_duration_sec) return `Esta conta aceita vídeos de até ${conta.max_video_post_duration_sec} segundos.`;
  return "";
}
