// Fotos e vídeos dos posts, guardados no R2 até a publicação.
import { json, limpar, hmacHex, iguais, sorteio } from "./base.js";

export const LIMITE_VIDEO = 60 * 1024 * 1024; // o TikTok aceita até 64 MB em um envio só
const LIMITE_FOTO = 8 * 1024 * 1024, TIPOS = { "image/jpeg": "foto", "image/png": "foto", "video/mp4": "video", "video/quicktime": "video" };

export async function guardarMidia(C, request) {
  const mime = limpar(request.headers.get("content-type"), 60).split(";")[0], tipo = TIPOS[mime], tam = Number(request.headers.get("content-length") || 0);
  if (!tipo) return json({ erro: "Use foto JPG ou PNG, ou vídeo MP4 ou MOV." }, 415);
  if (!tam || tam > (tipo === "foto" ? LIMITE_FOTO : LIMITE_VIDEO)) return json({ erro: tipo === "foto" ? "A foto passa de 8 MB." : "O vídeo passa de 60 MB." }, 413);
  const chave = `c${C.id}/${sorteio(24)}`;
  const o = await C.env.MIDIA.put(chave, request.body, { httpMetadata: { contentType: mime } });
  return json({ ok: true, midia: { chave, tipo, mime, tam: o?.size ?? tam } });
}
// Só vale arquivo que está na pasta do próprio cliente; tipo e tamanho vêm do arquivo guardado.
export async function conferirMidia(C, m) {
  if (!m?.chave) return null;
  const o = String(m.chave).startsWith(`c${C.id}/`) && (await C.env.MIDIA.head(String(m.chave)));
  return o ? { chave: o.key, mime: o.httpMetadata?.contentType || "", tipo: TIPOS[o.httpMetadata?.contentType] || "foto", tam: o.size, segundos: Math.max(0, Number(m.segundos) || 0) } : undefined;
}
export const apagarMidia = async (C, m) => { if (m?.chave) await C.env.MIDIA.delete(m.chave).catch(() => {}); };

// Link com prazo, para a Meta buscar o arquivo.
const assinatura = (env, chave, ate) => hmacHex("midia|" + env.CHAVE_DADOS, `${chave}|${ate}`);
export async function linkMidia(C, chave) {
  const ate = Math.floor(Date.now() / 1000) + 3600;
  return `${C.env.ENDERECO}/midia/${chave}?ate=${ate}&s=${await assinatura(C.env, chave, ate)}`;
}
export async function abrirMidia(request, env, url) {
  const chave = url.pathname.slice("/midia/".length), ate = url.searchParams.get("ate") || "";
  if (Number(ate) < Date.now() / 1000 || !(await iguais(url.searchParams.get("s") || "", await assinatura(env, chave, ate)))) return json({ erro: "expirou" }, 403);
  return entregar(request, env, chave);
}
export async function entregar(request, env, chave) {
  const faixa = /^bytes=(\d+)-(\d*)$/.exec(request.headers.get("range") || ""), info = await env.MIDIA.head(chave);
  if (!info) return json({ erro: "nao_encontrado" }, 404);
  const ini = faixa ? Number(faixa[1]) : 0, fim = faixa?.[2] ? Math.min(Number(faixa[2]), info.size - 1) : info.size - 1;
  if (ini > fim) return new Response(null, { status: 416, headers: { "content-range": `bytes */${info.size}` } });
  const o = await env.MIDIA.get(chave, faixa ? { range: { offset: ini, length: fim - ini + 1 } } : undefined);
  return new Response(o.body, { status: faixa ? 206 : 200, headers: { "content-type": info.httpMetadata?.contentType || "application/octet-stream", "content-length": String(fim - ini + 1), "accept-ranges": "bytes",
    ...(faixa ? { "content-range": `bytes ${ini}-${fim}/${info.size}` } : {}), "cache-control": "private, no-store", "x-content-type-options": "nosniff" } });
}
