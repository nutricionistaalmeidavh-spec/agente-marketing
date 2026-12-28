import assert from "node:assert"; import { createHash } from "node:crypto"; import { criar, X } from "./mock.mjs";
const t = criar(), { s, env, rede, arq, j, cru, depois, rodar } = t, CB = "https://claude.ai/api/mcp/auth_callback", post = (id) => s.prepare("SELECT * FROM posts WHERE id=?").get(id);
const form = (p, d, h = {}) => cru(p, { method: "POST", body: new URLSearchParams(d), headers: h }), dono = await t.entrar(); await t.ligar("threads", dono); const B = await t.cliente("Oficina", dono);

// descoberta e registro
let r = await cru("/mcp", { method: "POST", body: "{}" }); assert.equal(r.status, 401); assert(r.headers.get("www-authenticate").includes(X + "/.well-known/oauth-protected-resource/mcp"));
assert.equal((await (await cru("/.well-known/oauth-protected-resource/mcp")).json()).resource, X + "/mcp"); assert.deepEqual((await (await cru("/.well-known/oauth-authorization-server")).json()).code_challenge_methods_supported, ["S256"]);
const reg = (u) => cru("/oauth/register", { method: "POST", body: JSON.stringify({ redirect_uris: u }) }); assert.equal((await reg([CB, "https://mal.example/cb"])).status, 400); r = await reg([CB]); assert.equal(r.status, 201); const { client_id } = await r.json();
// tela de senha
const ver = "v".repeat(50), q = { client_id, redirect_uri: CB, response_type: "code", code_challenge: createHash("sha256").update(ver).digest("base64url"), code_challenge_method: "S256", state: '"><script>x' };
const html = await (await cru("/oauth/authorize?" + new URLSearchParams(q))).text(); assert(!html.includes("<script>") && html.includes("Só ler"));
for (const x of [{ redirect_uri: "https://mal.example/cb" }, { redirect_uri: CB + "/x" }, { code_challenge_method: "plain" }, { code_challenge: "" }, { client_id: "outro" }]) { r = await form("/oauth/authorize", { ...q, ...x, senha: env.PAINEL_SENHA, permissao: "ler" }); assert.equal(r.status, 400); assert(!r.headers.get("location")); }
assert.equal((await form("/oauth/authorize", { ...q, senha: env.PAINEL_SENHA })).status, 400, "sem escolher a permissão");
const ip = { "cf-connecting-ip": "9.9.9.9" }; for (let i = 0; i < 5; i++) assert.equal((await form("/oauth/authorize", { ...q, senha: "errada", permissao: "ler" }, ip)).status, 401);
assert.equal((await form("/oauth/authorize", { ...q, senha: env.PAINEL_SENHA, permissao: "ler" }, ip)).status, 429); assert.equal((await cru("/painel/login", { method: "POST", headers: { "x-artisys": "1", ...ip }, body: JSON.stringify({ senha: env.PAINEL_SENHA }) })).status, 429, "o limite é o mesmo do painel");
const codigo = async (permissao, quem = { senha: env.PAINEL_SENHA }) => { const l = new URL((await form("/oauth/authorize", { ...q, ...quem, permissao })).headers.get("location")); assert(l.href.startsWith(CB) && l.searchParams.get("state") === q.state); return l.searchParams.get("code"); };
const troca = (d) => form("/oauth/token", { client_id, ...d }), G = { grant_type: "authorization_code", redirect_uri: CB }, chave = async (...a) => (await troca({ ...G, code: await codigo(...a), code_verifier: ver })).json();
assert.equal((await troca({ ...G, code: await codigo("ler"), code_verifier: "errado" })).status, 400); const cd = await codigo("ler");
const rpc = (k, method, params, id = 1) => cru("/mcp", { method: "POST", headers: { authorization: "Bearer " + k }, body: JSON.stringify({ jsonrpc: "2.0", ...(id ? { id } : {}), method, params }) });
assert.equal((await rpc(cd, "ping")).status, 401, "código não serve de acesso"); const L = await (await troca({ ...G, code: cd, code_verifier: ver })).json(); assert.equal((await troca({ ...G, code: cd, code_verifier: ver })).status, 400, "código usado duas vezes");
assert(!JSON.stringify(s.prepare("select * from acessos_conector").all()).includes(L.access_token), "token puro no banco");
assert.equal((await troca({ grant_type: "refresh_token", refresh_token: L.refresh_token })).status, 200); assert.equal((await troca({ grant_type: "refresh_token", refresh_token: L.refresh_token })).status, 400);

const P = await chave("publicar"), K = await chave("publicar", { codigo: B.codigo, senha: B.senha }), usa = async (k, name, a) => { const x = (await (await rpc(k.access_token, "tools/call", { name, arguments: a })).json()).result; return x.isError ? { falhou: x.content[0].text } : JSON.parse(x.content[0].text); };
const nomes = async (k) => (await (await rpc(k.access_token, "tools/list")).json()).result.tools;
r = (await (await rpc(P.access_token, "initialize", { protocolVersion: "2025-06-18" })).json()).result; assert(r.protocolVersion === "2025-06-18" && r.capabilities.tools); assert.equal((await rpc(P.access_token, "notifications/initialized", {}, 0)).status, 202);
assert.equal((await (await rpc(P.access_token, "x/y")).json()).error.code, -32601); assert.equal((await (await rpc(P.access_token, "tools/call", { name: "constructor" })).json()).error.code, -32602);

// só leitura não escreve
const antes = JSON.stringify(s.prepare("select * from posts").all()); let f = await nomes(L); assert.deepEqual(f.map((x) => x.name), ["listar_contas", "ver_marca", "listar_posts", "listar_comentarios"]); assert(f.every((x) => x.annotations.readOnlyHint));
for (const n of ["criar_rascunho", "editar_rascunho", "apagar_rascunho", "publicar_no_threads", "responder_comentario"]) assert((await usa(L, n, { rede: "threads", texto: "x", id: 1, conta: "@loja777" })).falhou.includes("só de leitura")); assert.equal(JSON.stringify(s.prepare("select * from posts").all()), antes);
f = await nomes(P); assert.deepEqual(f.filter((x) => x.annotations.destructiveHint).map((x) => x.name), ["apagar_rascunho", "publicar_no_threads", "responder_comentario"]);

// Threads: rascunho não publica; só sai o texto e a conta aprovados; uma vez só
assert.deepEqual((await usa(P, "listar_contas")).contas, [{ rede: "threads", conta: "@loja777", situacao: "conectada" }]);
rede.chamadas.length = 0; let p = await usa(P, "criar_rascunho", { rede: "threads", texto: "Oi, gente!\r\nTudo bem?" }); assert(p.situacao === "rascunho" && p.conta === "@loja777"); assert.equal(rede.chamadas.length, 0);
const ap = { id: p.id, texto: "Oi, gente!\nTudo bem?", conta: "loja777" };
assert((await usa(P, "publicar_no_threads", { ...ap, texto: "outro" })).falhou.includes("diferente")); assert((await usa(P, "publicar_no_threads", { ...ap, conta: "@outra" })).falhou.includes("Não achei")); for (const quando of ["amanhã", "2020-01-01T10:00", "2099-13-45T10:00"]) assert((await usa(P, "publicar_no_threads", { ...ap, quando })).falhou, quando); assert.equal(post(p.id).status, "rascunho"); assert.equal(rede.chamadas.length, 0);
r = await usa(P, "publicar_no_threads", ap); assert(r.situacao === "publicado" && r.link.startsWith("https://www.threads.com/")); assert((await usa(P, "publicar_no_threads", ap)).falhou.includes("já saiu")); assert((await usa(P, "editar_rascunho", { id: p.id, texto: "x" })).falhou); assert((await usa(P, "apagar_rascunho", { id: p.id })).falhou);
assert.equal(rede.chamadas.filter((x) => x.p.endsWith("/threads_publish")).length, 1);
// agendar no horário de Brasília; editar tira da fila
const dia = new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10); p = await usa(P, "criar_rascunho", { rede: "threads", texto: "agendado" }); r = await usa(P, "publicar_no_threads", { id: p.id, texto: "agendado", conta: "@loja777", quando: dia + "T09:00" }); assert.equal(r.situacao, "agendado"); assert.equal(post(p.id).quando, dia + "T12:00:00.000Z");
assert((await usa(P, "publicar_no_threads", { id: p.id, texto: "agendado", conta: "@loja777" })).falhou.includes("fila")); assert.equal((await usa(P, "editar_rascunho", { id: p.id, texto: "novo" })).situacao, "rascunho");
// erro da rede chega para a pessoa
rede.quebrar = (c) => c.p.endsWith("/me/threads") && [{ error: { message: "recusado", code: 100 } }, 400]; r = await usa(P, "publicar_no_threads", { id: p.id, texto: "novo", conta: "@loja777" }); assert(r.situacao === "agendado" && r.erro.includes("recusado"), "tenta de novo sozinho"); rede.quebrar = null;
// duas contas: precisa dizer qual
rede.conta = "888"; await t.ligar("threads", dono); p = await usa(P, "criar_rascunho", { rede: "threads", texto: "duas" }); assert.equal(p.conta, null); r = await usa(P, "publicar_no_threads", { id: p.id, texto: "duas", conta: "@loja888" }); assert(r.situacao === "publicado" && r.conta === "@loja888");
p = await usa(P, "criar_rascunho", { rede: "threads", texto: "da 777", conta: "@loja777" }); assert((await usa(P, "publicar_no_threads", { id: p.id, texto: "da 777", conta: "@loja888" })).falhou.includes("diferente"));

// arquivo por link
const net = globalThis.fetch, serve = (h, b = Buffer.from("video")) => { globalThis.fetch = async (u, o) => (String(u).startsWith("https://arquivos.exemplo/") ? new Response(b, { headers: h }) : net(u, o)); }, U = "https://arquivos.exemplo/v";
serve({ "content-type": "video/mp4", "content-length": "5" }); await t.ligar("tiktok", dono); let n = arq.size; p = await usa(P, "criar_rascunho", { rede: "tiktok", texto: "legenda", arquivo_url: U }); assert(p.arquivo === "video" && p.falta.includes("/painel")); assert.equal(arq.size, n + 1);
assert((await usa(P, "criar_rascunho", { rede: "threads", texto: "x".repeat(501), arquivo_url: U })).falhou.includes("500")); assert.equal(arq.size, n + 1, "arquivo sobrou"); assert((await usa(P, "criar_rascunho", { rede: "threads", texto: "x", arquivo_url: "http://arquivos.exemplo/v" })).falhou.includes("https"));
serve({ "content-type": "text/html", "content-length": "5" }); assert((await usa(P, "criar_rascunho", { rede: "threads", texto: "x", arquivo_url: U })).falhou.includes("JPG")); serve({ "content-type": "video/mp4" }); assert((await usa(P, "criar_rascunho", { rede: "threads", texto: "x", arquivo_url: U })).falhou.includes("tamanho")); globalThis.fetch = net;
// TikTok: não existe caminho para aprovar por aqui
rede.chamadas.length = 0; for (const x of [{}, { opcoes: { aceito: true, privacidade: "SELF_ONLY" }, aprovar: true }]) { assert((await usa(P, "publicar_no_threads", { id: p.id, texto: "legenda", conta: "@loja", ...x })).falhou.includes("painel")); await usa(P, "editar_rascunho", { id: p.id, texto: "legenda", ...x }); } depois(); await rodar(); assert.equal(post(p.id).status, "rascunho"); assert(!rede.chamadas.some((x) => x.p.includes("/video/init/")));

// comentários
const pub = s.prepare("SELECT id FROM posts WHERE conta='777' AND status='publicado'").get().id; s.prepare("INSERT INTO comentarios (id, cliente, post, usuario, texto, status, criado_em) VALUES ('55',1,?,'ana','Quanto custa?','novo','2026-12-28T12:00:00.000Z')").run(pub);
assert.equal((await usa(L, "listar_comentarios")).comentarios[0].de, "ana"); assert((await usa(P, "responder_comentario", { id: "55", texto: "x".repeat(501) })).falhou.includes("500")); assert.equal((await usa(P, "responder_comentario", { id: "55", texto: "Oi, Ana!" })).situacao, "respondido"); assert((await usa(P, "responder_comentario", { id: "55", texto: "Oi de novo" })).falhou.includes("já foi"));

// outro cliente não alcança nada
assert.deepEqual((await usa(K, "listar_posts")).posts, []); assert.deepEqual((await usa(K, "listar_contas")).contas, []); assert.deepEqual((await usa(K, "listar_comentarios")).comentarios, []); const cópia = JSON.stringify(post(p.id));
for (const [a, b] of [["editar_rascunho", { texto: "x" }], ["apagar_rascunho", {}], ["publicar_no_threads", { texto: "legenda", conta: "@loja777" }]]) assert((await usa(K, a, { id: p.id, ...b })).falhou.includes("não encontrado"), a); assert((await usa(K, "criar_rascunho", { rede: "threads", texto: "x", conta: "@loja777" })).falhou); assert((await usa(K, "responder_comentario", { id: "55", texto: "x" })).falhou); assert.equal(JSON.stringify(post(p.id)), cópia);
assert.equal((await usa(P, "apagar_rascunho", { id: p.id })).apagado, p.id); assert.equal(post(p.id), undefined);

// senha trocada, cliente desligado ou prazo vencido cortam o acesso
await j("api/cliente-mudar", { id: s.prepare("SELECT id FROM clientes WHERE codigo=?").get(B.codigo).id, acao: "senha" }, dono); assert.equal((await rpc(K.access_token, "ping")).status, 401); assert.equal((await rpc(P.access_token, "ping")).status, 200);
env.PAINEL_SENHA = "outra-senha-456"; assert.equal((await rpc(P.access_token, "ping")).status, 401); assert.equal((await troca({ grant_type: "refresh_token", refresh_token: P.refresh_token })).status, 400); env.PAINEL_SENHA = "senha-de-teste-123"; s.exec("update acessos_conector set expira='2000-01-01'"); assert.equal((await rpc(P.access_token, "ping")).status, 401);
console.log("conector ok");
