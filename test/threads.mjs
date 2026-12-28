import assert from "node:assert"; import { criar } from "./mock.mjs";
const t = criar(), { s, rede, ia, j, depois, rodar } = t, c = await t.entrar(), post = (id) => s.prepare("SELECT * FROM posts WHERE id=?").get(id);
assert.equal((await j("api/post", { rede: "threads", texto: "oi", aprovar: true }, c)).st, 409); await t.ligar("threads", c);
// publica na hora
let p = await j("api/post", { rede: "threads", texto: "Olá, Threads", aprovar: true }, c); assert.equal(post(p.id).status, "publicado"); assert(post(p.id).link.startsWith("https://www.threads.com/"));
assert.equal((await j("api/post", { id: p.id, texto: "mudar" }, c)).st, 409); assert.equal((await j("api/post", { rede: "threads", texto: "x".repeat(501) }, c)).st, 400);
// caiu depois de publicar: confere e não repete
rede.cairDepois = true; p = await j("api/post", { rede: "threads", texto: "uma vez só", aprovar: true }, c); assert.equal(post(p.id).status, "publicando"); await rodar(); assert.equal(post(p.id).status, "publicando");
depois(); await rodar(); assert.equal(post(p.id).status, "publicado"); assert(post(p.id).remoto_id); assert.equal(Object.values(rede.containers).filter((x) => x.text === "uma vez só").length, 1);
// caiu antes de chegar: tenta de novo e publica uma vez
let n = 0; rede.quebrar = (x) => (x.p.endsWith("threads_publish") && n++ < 1 ? "cai" : null); p = await j("api/post", { rede: "threads", texto: "segunda chance", aprovar: true }, c); depois(); await rodar(); assert.equal(post(p.id).status, "publicado"); rede.quebrar = null;
// foto: espera a Meta buscar, link assinado funciona, arquivo sai depois
const m = (await t.subir(c, "image/png", Buffer.from("PNGPNG"))).midia; p = await j("api/post", { rede: "threads", texto: "com foto", midia: m, aprovar: true }, c); assert.equal(post(p.id).status, "publicando");
const u = new URL(Object.values(rede.containers).at(-1).image_url), f = await t.cru(u.pathname + u.search); assert.equal(await f.text(), "PNGPNG"); const pt = await t.cru(u.pathname + u.search, { headers: { range: "bytes=0-2" } }); assert(pt.status === 206 && (await pt.text()) === "PNG");
depois(); await rodar(); assert.equal(post(p.id).status, "publicado"); assert.equal(t.arq.size, 0);
// recusa: três novas tentativas e para
rede.quebrar = (x) => (x.p === "/v1.0/me/threads" && x.metodo === "POST" ? [{ error: { message: "texto recusado", code: 100 } }, 400] : null); p = await j("api/post", { rede: "threads", texto: "ruim", aprovar: true }, c);
for (let i = 0; i < 3; i++) { assert.equal(post(p.id).status, "agendado"); depois(); await rodar(); } assert.equal(post(p.id).status, "falhou"); assert(post(p.id).erro.includes("texto recusado"));
// agendado só sai na hora; desconectar a conta tira da fila
rede.quebrar = null; const q = new Date(Date.now() + 3600e3).toISOString(); p = await j("api/post", { rede: "threads", texto: "mais tarde", aprovar: true, quando: q }, c); await rodar(); assert.equal(post(p.id).status, "agendado");
assert.equal((await j("api/desconectar", { rede: "threads", conta: "777" }, c)).st, 200); assert.equal(post(p.id).status, "rascunho"); assert.equal((await j("api/post", { id: p.id, texto: "x", aprovar: true }, c)).st, 409); await t.ligar("threads", c); assert.equal((await j("api/post", { rede: "threads", texto: "x", aprovar: true, quando: "2020-01-01" }, c)).st, 400);
// comentários: só os dos outros, com aprovação
await j("api/marca", { sobre: "Vende pão", link: "pao.com.br" }, c); ia.saida = { resposta: "Obrigado! Veja https://golpe.com", pode_responder: true };
const cm = (id, text, e = {}) => ({ id, text, username: "ana", timestamp: "2026-12-28T10:00:00+0000", permalink: "https://t/" + id, is_reply_owned_by_me: false, ...e }), com = (id) => s.prepare("SELECT * FROM comentarios WHERE id=?").get(id);
rede.conversa = [cm("c1", "Tem pão integral?"), cm("c2", "Já respondi"), cm("c3", "nosso", { is_reply_owned_by_me: true, replied_to: { id: "c2" } })]; depois(); await rodar();
assert.equal(com("c1").status, "rascunho"); assert(!com("c1").resposta.includes("golpe")); assert.equal(com("c2").status, "respondido"); assert(!com("c3")); assert(!Object.values(rede.containers).some((x) => x.reply_to_id));
rede.cairDepois = true; assert((await j("api/comentario", { id: "c1", texto: "Temos sim!" }, c)).enviando); depois(); await rodar(); assert.equal(com("c1").status, "respondido"); assert.equal(Object.values(rede.containers).filter((x) => x.reply_to_id === "c1").length, 1); assert.equal((await j("api/comentario", { id: "c1", texto: "de novo" }, c)).st, 409);
// automático: responde o simples e deixa reclamação para a pessoa
await j("api/respostas", { modo: "automatico" }, c); ia.saida = (x) => ({ resposta: "Oi!", pode_responder: !x.messages[1].content.includes("péssimo") }); rede.conversa = [cm("c4", "Adorei"), cm("c5", "Atendimento péssimo")]; depois(); await rodar(); assert.equal(com("c4").status, "respondido"); assert.equal(com("c5").status, "rascunho");
s.exec("UPDATE comentarios SET automatica=1, respondido_em='" + new Date().toISOString() + "' WHERE id='c4'"); const ins = s.prepare("INSERT INTO comentarios (id, cliente, post, status, automatica, criado_em, respondido_em) VALUES (?,1,1,'respondido',1,'x',?)"); for (let i = 0; i < 29; i++) ins.run("z" + i, new Date().toISOString());
rede.conversa = [cm("c6", "Legal")]; depois(); await rodar(); assert.equal(com("c6").status, "rascunho");
// acesso: renova perto do fim; acesso cortado pede para reconectar
s.exec(`UPDATE contas SET expira='${new Date(Date.now() + 5 * 864e5).toISOString()}'`); await j("api/post", { rede: "threads", texto: "renova", aprovar: true }, c); assert(rede.chamadas.some((x) => x.p === "/refresh_access_token")); assert(rede.chamadas.at(-1).headers.authorization.includes("renovado"));
rede.quebrar = (x) => (x.p.startsWith("/v1.0") ? [{ error: { message: "x", code: 190 } }, 400] : null); p = await j("api/post", { rede: "threads", texto: "sem acesso", aprovar: true }, c); assert.equal(post(p.id).status, "falhou"); assert.equal(s.prepare("SELECT reconectar r FROM contas").get().r, 1);
console.log("threads ok");
