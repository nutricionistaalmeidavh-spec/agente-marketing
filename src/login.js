// Senha e limite de tentativas: valem para o painel e para o conector do Claude.
import { limpar, iguais, agoraISO } from "./base.js";
import { conferirSenha } from "./clientes.js";

export const LIMITE_LOGIN = "Muitas tentativas. Espere 15 minutos.";
const JANELA = 15 * 60000, ip = (request) => request.headers.get("cf-connecting-ip") || "?";
const falhas = async (request, db) => {
  const f = await db.prepare("SELECT n, desde FROM login_falhas WHERE ip=?").bind(ip(request)).first();
  return f && Date.now() - Date.parse(f.desde) < JANELA ? f.n : 0;
};
export const loginBloqueado = async (request, db) => (await falhas(request, db)) >= 5;
export const loginCerto = (request, db) => db.prepare("DELETE FROM login_falhas WHERE ip=?").bind(ip(request)).run();
export async function loginFalhou(request, db) {
  if (await falhas(request, db)) return db.prepare("UPDATE login_falhas SET n=n+1 WHERE ip=?").bind(ip(request)).run();
  return db.prepare("INSERT INTO login_falhas (ip, n, desde) VALUES (?, 1, ?) ON CONFLICT(ip) DO UPDATE SET n=1, desde=excluded.desde").bind(ip(request), agoraISO()).run();
}
// Sem código é o dono; com código, o cliente. Devolve { id, senha_hash } ou null.
export async function conferirAcesso(env, codigo, senha) {
  codigo = limpar(codigo, 60).toLowerCase(); senha = String(senha || "").trim();
  if (!codigo) return (await iguais(senha, env.PAINEL_SENHA)) ? { id: 1 } : null;
  const r = await env.DB.prepare("SELECT id, senha_hash FROM clientes WHERE codigo=? AND id>1 AND ativa=1").bind(codigo).first();
  return r && (await conferirSenha(r.senha_hash, senha)) ? r : null;
}
