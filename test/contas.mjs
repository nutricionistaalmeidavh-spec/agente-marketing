import assert from "node:assert"; import { criar } from "./mock.mjs";
const t = criar(), { s, rede, ia, j, depois, rodar } = t, post = (id) => s.prepare("SELECT * FROM posts WHERE id=?").get(id), amanha = () => new Date(Date.now() + 864e5).toISOString();
// banco de antes (uma conta por rede): a conta, os posts e o acesso continuam valendo
s.exec(`CREATE TABLE clientes (id INTEGER PRIMARY KEY, codigo TEXT NOT NULL UNIQUE, nome TEXT NOT NULL, senha_hash TEXT, ativa INTEGER NOT NULL DEFAULT 1, criado_em TEXT NOT NULL);
CREATE TABLE conexoes (cliente INTEGER NOT NULL, rede TEXT NOT NULL, conta_id TEXT NOT NULL, usuario TEXT, token TEXT NOT NULL, renova TEXT, expira TEXT NOT NULL, reconectar INTEGER NOT NULL DEFAULT 0, trava_ate TEXT, lido_em TEXT, ligada_em TEXT NOT NULL, PRIMARY KEY (cliente, rede), UNIQUE (rede, conta_id));
CREATE TABLE posts (id INTEGER PRIMARY KEY AUTOINCREMENT, cliente INTEGER NOT NULL, rede TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'rascunho', titulo TEXT, texto TEXT NOT NULL, roteiro TEXT, midia TEXT, opcoes TEXT, quando TEXT, envio_id TEXT, envio_em TEXT, remoto_id TEXT, link TEXT, tentativas INTEGER NOT NULL DEFAULT 0, trava_ate TEXT, erro TEXT, origem TEXT NOT NULL, criado_em TEXT NOT NULL, publicado_em TEXT);
INSERT INTO posts (cliente, rede, status, texto, quando, origem, criado_em) VALUES (1,'threads','agendado','da fila antiga','2099-01-01T00:00:00.000Z','pessoa','x')`);
const { cifrar } = await import("../src/base.js"); s.prepare("INSERT INTO conexoes (cliente, rede, conta_id, usuario, token, expira, ligada_em) VALUES (1,'threads','777','loja777',?,'2099-01-01T00:00:00.000Z','2026-12-28')").run(await cifrar(t.env, "1|threads", "token-antigo"));
const c = await t.entrar(), contas = async (r) => (await j("api/estado", null, c)).redes.find((x) => x.rede === r).contas;
assert.deepEqual((await contas("threads")).map((x) => [x.id, x.usuario]), [["777", "loja777"]]); assert.equal(post(1).conta, "777"); assert.equal(s.prepare("SELECT count(*) n FROM conexoes").get().n, 0);
depois(); await rodar(); assert.equal(post(1).status, "publicado"); assert(rede.chamadas.some((x) => x.headers?.authorization === "Bearer token-antigo"));
// segunda conta entra sem mexer na primeira nem na fila dela
let q = await j("api/post", { rede: "threads", texto: "fila da 777", aprovar: true, quando: amanha() }, c);
assert.equal((await t.ligar("threads", c)).aviso, "mesma"); rede.conta = "888"; assert.equal((await t.ligar("threads", c)).aviso, "ok"); assert.equal((await contas("threads")).length, 2); assert.equal(post(q.id).status, "agendado");
s.prepare("UPDATE contas SET token=? WHERE conta_id='888'").run(await cifrar(t.env, "1|threads", "token-888")); s.prepare("UPDATE contas SET token=? WHERE conta_id='777'").run(await cifrar(t.env, "1|threads", "token-777"));
// com duas, precisa escolher; sai pela escolhida; conta de fora não entra
let r = await j("api/post", { rede: "threads", texto: "qual?", aprovar: true }, c); assert(r.st === 400 && r.erro.includes("Escolha a conta"));
for (const k of ["888", "777"]) { rede.chamadas.length = 0; r = await j("api/post", { rede: "threads", conta: k, texto: "pela " + k, aprovar: true }, c); assert.equal(post(r.id).status, "publicado"); assert.equal(post(r.id).conta, k); assert(rede.chamadas.every((x) => x.headers.authorization === "Bearer token-" + k)); }
const B = await t.cliente("Oficina", c); assert.equal((await j("api/post", { rede: "threads", conta: "888", texto: "x", aprovar: true }, B.c)).st, 404); assert.equal((await j("api/desconectar", { rede: "threads", conta: "888" }, B.c)).st, 404); assert.equal((await t.ligar("threads", B.c)).aviso, "outra"); assert.equal((await contas("threads")).length, 2);
// comentários de cada post são lidos com a conta que publicou
rede.chamadas.length = 0; s.exec("UPDATE contas SET lido_em=NULL"); await rodar(); await rodar();
const lidos = rede.chamadas.filter((x) => x.p.endsWith("/conversation")).map((x) => [s.prepare("SELECT conta FROM posts WHERE remoto_id=?").get(x.p.split("/")[2]).conta, x.headers.authorization]);
assert.equal(new Set(lidos.map((x) => x[0])).size, 2); for (const [k, a] of lidos) assert.equal(a, "Bearer token-" + k);
// rotina usa a conta escolhida; criar com IA também
await j("api/marca", { sobre: "Vende pão" }, c); ia.saida = { posts: [{ texto: "Post da padaria" }] };
assert.equal((await j("api/rotina", { ligada: true, horas: ["23:59"] }, c)).st, 400); assert.equal((await j("api/rotina", { ligada: true, horas: ["23:59"], conta: "888" }, c)).st, 200); assert.equal((await j("api/estado", null, c)).rotina.conta, "888");
await j("api/gerar", { rede: "threads", quantos: 1, conta: "888" }, c); assert.equal(s.prepare("SELECT conta FROM posts WHERE origem='ia' ORDER BY id DESC").get().conta, "888");
await j("api/gerar", { rede: "threads", quantos: 1, conta: "" }, c); assert.equal(s.prepare("SELECT conta FROM posts WHERE origem='ia' ORDER BY id DESC").get().conta, null);
// a Meta avisa de uma conta: só ela sai, e só os comentários dela são apagados
const pd = (k) => s.prepare("SELECT id FROM posts WHERE conta=? AND status='publicado'").get(k).id, ins = s.prepare("INSERT INTO comentarios (id, cliente, post, status, criado_em) VALUES (?,1,?,'novo','x')"); ins.run("a", pd("777")); ins.run("b", pd("888"));
await t.cru("/meta/apagar", { method: "POST", body: new URLSearchParams({ signed_request: t.assinado({ user_id: "888" }) }) }); assert.deepEqual((await contas("threads")).map((x) => x.id), ["777"]); assert.deepEqual(s.prepare("SELECT id FROM comentarios").all().map((x) => x.id), ["a"]); assert.equal(post(q.id).status, "agendado");
// TikTok: as opções e o envio são da conta escolhida
rede.conta = "1"; await t.ligar("tiktok", c); rede.conta = "2"; await t.ligar("tiktok", c); assert.equal((await j("api/conta-tiktok", null, c)).st, 502); assert.equal((await j("api/conta-tiktok?conta=open-2", null, c)).usuario, "loja");
const m = (await t.subir(c)).midia, op = { privacidade: "SELF_ONLY", aceito: true }; assert.equal((await j("api/post", { rede: "tiktok", texto: "x", midia: m, opcoes: op, aprovar: true }, c)).st, 400);
s.prepare("UPDATE contas SET token=? WHERE conta_id='open-1'").run(await cifrar(t.env, "1|tiktok", "tk-1")); rede.chamadas.length = 0; r = await j("api/post", { rede: "tiktok", conta: "open-1", texto: "x", midia: m, opcoes: op, aprovar: true }, c); assert.equal(post(r.id).status, "publicando"); assert(rede.chamadas.filter((x) => x.headers?.authorization).every((x) => x.headers.authorization === "Bearer tk-1"));
console.log("contas ok");
