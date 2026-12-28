// Clientes: cadastro pelo dono do painel. Cada um só vê o que é dele.
import { json, limpar, sorteio, hmacHex, agoraISO, iguais } from "./base.js";

// A senha é sorteada (mais de 90 bits), por isso um HMAC com sal basta; ela só aparece uma vez.
async function novaSenha() {
  const senha = sorteio(20).replace(/(.{5})(?=.)/g, "$1-"), sal = sorteio(16);
  return { senha, hash: sal + "." + (await hmacHex(sal, senha)) };
}
export async function conferirSenha(hash, senha) {
  const [sal, h] = String(hash || "").split(".");
  return !!h && iguais(h, await hmacHex(sal, senha));
}
export async function listarClientes(db) {
  return json({ clientes: (await db.prepare(`SELECT c.id, c.codigo, c.nome, c.ativa, (SELECT group_concat(DISTINCT rede) FROM contas x WHERE x.cliente=c.id AND x.reconectar=0) AS redes,
    (SELECT count(*) FROM posts p WHERE p.cliente=c.id AND p.status='publicado') AS publicados FROM clientes c WHERE c.id>1 ORDER BY c.nome COLLATE NOCASE LIMIT 1000`).all()).results });
}
export async function criarCliente(db, corpo) {
  const nome = limpar(corpo.nome, 80);
  if (!nome) return json({ erro: "Dê um nome para o cliente." }, 400);
  const base = nome.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24) || "cliente";
  const codigo = `${base}-${sorteio(4)}`, s = await novaSenha();
  await db.prepare("INSERT INTO clientes (codigo, nome, senha_hash, criado_em) VALUES (?,?,?,?)").bind(codigo, nome, s.hash, agoraISO()).run();
  return json({ ok: true, codigo, senha: s.senha });
}
export async function mudarCliente(db, corpo) {
  const id = Number(corpo.id) || 0, c = id > 1 && (await db.prepare("SELECT codigo FROM clientes WHERE id=?").bind(id).first());
  if (!c) return json({ erro: "Cliente não encontrado." }, 404);
  if (corpo.acao === "senha") {
    const s = await novaSenha();
    await db.prepare("UPDATE clientes SET senha_hash=? WHERE id=?").bind(s.hash, id).run();
    return json({ ok: true, codigo: c.codigo, senha: s.senha });
  }
  if (corpo.acao === "ativa") { await db.prepare("UPDATE clientes SET ativa=? WHERE id=?").bind(corpo.ativa ? 1 : 0, id).run(); return json({ ok: true }); }
  return json({ erro: "Ação desconhecida." }, 400);
}
