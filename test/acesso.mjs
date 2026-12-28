import assert from "node:assert"; import { criar } from "./mock.mjs";
const t = criar(), { s, rede, j, cru, ligar } = t;
// site público e portas fechadas
for (const p of ["/", "/privacidade", "/termos", "/exclusao", "/painel"]) assert.equal((await cru(p)).status, 200, p);
assert((await (await cru("/")).text()).includes('href="/privacidade"')); assert.equal((await j("api/estado")).st, 401); assert.equal((await cru("/nada")).status, 404);
assert.equal(await (await cru("/tiktokBtXwL0HUTtAamk7nR0QDnDEFu5pBPPLV.txt")).text(), "tiktok-developers-site-verification=BtXwL0HUTtAamk7nR0QDnDEFu5pBPPLV");
assert.equal((await cru("/painel/login", { method: "POST", body: "{}" })).status, 403);
const dono = await t.entrar(), A = await t.cliente("Padaria São João", dono), B = await t.cliente("Oficina", dono);
assert(A.codigo.startsWith("padaria-sao-joao-")); assert.equal((await j("api/clientes", null, A.c)).st, 403); assert.equal((await j("api/cliente-criar", { nome: "x" }, A.c)).st, 403);
// conexão: pedido de outro cliente, adulterado e conta repetida não passam
const outro = new URL((await j("api/conectar", { rede: "threads" }, B.c)).url).searchParams.get("state");
assert.equal((await ligar("threads", A.c, () => `/painel/volta/threads?code=abc&state=${outro}`)).aviso, "expirou"); assert.equal((await ligar("threads", A.c, (u) => u + "0")).aviso, "expirou");
// A rede recusa a chave: o painel recebe o motivo. Espaço colado na chave não atrapalha.
rede.quebrar = (c) => (c.p === "/oauth/access_token" ? [{ error_message: rede.motivo }, 400] : null);
for (const [motivo, espera] of [["Invalid client_secret: seg-threads", "chave secreta"], ["Falhou com seg-threads", "[oculto]"]]) {
  rede.motivo = motivo; assert.equal((await ligar("threads", A.c)).aviso, "erro");
  const x = (await j("api/estado", null, A.c)).erro_conexao; assert(x.includes(espera)); assert(!x.includes("seg-threads"));
}
rede.quebrar = null;
t.env.THREADS_APP_SECRET = " seg-threads\n"; const l = await ligar("threads", A.c); t.env.THREADS_APP_SECRET = "seg-threads";
assert.equal(rede.chamadas.findLast((c) => c.p === "/oauth/access_token").body.client_secret, "seg-threads"); assert.equal(l.aviso, "ok"); assert.equal(l.url.searchParams.get("redirect_uri"), "https://agente.exemplo/painel/volta/threads"); assert(l.url.searchParams.get("scope").includes("threads_manage_replies"));
assert.equal((await ligar("threads", B.c)).aviso, "outra"); assert(!JSON.stringify(s.prepare("SELECT * FROM contas").all()).includes("longo"));
rede.tkScope = "user.info.basic"; assert.equal((await ligar("tiktok", A.c)).aviso, "sem_permissao"); rede.tkScope = "user.info.basic,video.publish"; assert.equal((await ligar("tiktok", A.c)).aviso, "ok");
// cada cliente só mexe no que é dele
const p = await j("api/post", { rede: "threads", texto: "da padaria" }, A.c), m = (await t.subir(A.c, "image/png")).midia;
assert.equal((await j("api/posts", null, B.c)).posts.length, 0); assert.equal((await j("api/post", { id: p.id, texto: "x" }, B.c)).st, 404); assert.equal((await j("api/post-apagar", { id: p.id }, B.c)).st, 404);
assert.equal((await j("api/post", { rede: "threads", texto: "x", midia: m }, B.c)).st, 400); assert.equal((await t.subir(A.c, "text/html")).erro.includes("JPG"), true); assert.equal((await cru("/midia/" + m.chave + "?ate=9999999999&s=00")).status, 403);
// a Meta avisa que removeram o app; assinatura falsa não vale
const meta = (p, d) => cru(p, { method: "POST", body: new URLSearchParams({ signed_request: d }) });
assert.equal((await meta("/meta/apagar", t.assinado({ user_id: "777" }, "errado"))).status, 401); assert.equal((await meta("/meta/apagar", "lixo")).status, 401);
const x = await (await meta("/meta/apagar", t.assinado({ user_id: "777" }))).json(); assert(x.confirmation_code.length === 16 && x.url.startsWith("https://agente.exemplo/exclusao")); assert.equal(s.prepare("SELECT count(*) n FROM contas WHERE rede='threads'").get().n, 0);
// pausar e trocar a senha derrubam a sessão
const id = s.prepare("SELECT id FROM clientes WHERE codigo=?").get(A.codigo).id; await j("api/cliente-mudar", { id, acao: "senha" }, dono); assert.equal((await j("api/estado", null, A.c)).st, 401);
await j("api/cliente-mudar", { id: id + 1, acao: "ativa", ativa: false }, dono); assert.equal((await j("api/estado", null, B.c)).st, 401); assert.equal((await j("api/cliente-mudar", { id: 1, acao: "senha" }, dono)).st, 404);
for (let i = 0; i < 5; i++) assert.equal((await j("login", { senha: "errada" })).st, 401); assert.equal((await j("login", { senha: "errada" })).st, 429);
console.log("acesso ok");
