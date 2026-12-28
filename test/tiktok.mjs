import assert from "node:assert"; import { criar } from "./mock.mjs";
const t = criar(), { s, rede, j, depois, rodar } = t, c = await t.entrar(), post = (id) => s.prepare("SELECT * FROM posts WHERE id=?").get(id); await t.ligar("tiktok", c);
const m = (await t.subir(c)).midia, base = { privacidade: "SELF_ONLY", aceito: true }, tenta = (o, mais = {}) => j("api/post", { rede: "tiktok", texto: "Legenda", midia: { ...m, segundos: 30 }, aprovar: true, opcoes: { ...base, ...o }, ...mais }, c), inits = () => rede.chamadas.filter((x) => x.p.endsWith("/video/init/"));
// exigências do TikTok
for (const [o, mais, trecho] of [[{ aceito: false }, {}, "concorda"], [{ aceito: "sim" }, {}, "concorda"], [{ privacidade: "" }, {}, "quem pode ver"], [{ privacidade: "PUBLIC_TO_EVERYONE" }, {}, "Só eu"], [{ privacidade: "FOLLOWER_OF_CREATOR" }, {}, "quem pode ver"], [{ dueto: true }, {}, "interações"], [{ divulgacao: true }, {}, "divulgação"], [{ divulgacao: true, parceria: true }, {}, "Parceria"], [{}, { midia: null }, "vídeo"], [{}, { midia: { ...m, segundos: 90 } }, "60 segundos"]]) { const r = await tenta(o, mais); assert(r.st === 400 && r.erro.includes(trecho), trecho + ": " + r.erro); }
assert.equal(inits().length, 0); const foto = (await t.subir(c, "image/png")).midia; assert.equal((await tenta({}, { midia: foto })).st, 400);
// envia, espera e confirma
let p = await tenta({ comentar: true, feito_com_ia: true }); const i = inits()[0].body; assert.equal(post(p.id).status, "publicando"); assert.equal(rede.subiu.toString(), "video-de-teste");
assert.deepEqual([i.post_info.privacy_level, i.post_info.disable_comment, i.post_info.disable_duet, i.post_info.disable_stitch, i.post_info.is_aigc, i.source_info.video_size, i.source_info.total_chunk_count], ["SELF_ONLY", false, true, true, true, 14, 1]);
depois(); await rodar(); assert.equal(post(p.id).status, "publicando"); rede.tkStatus = "PUBLISH_COMPLETE"; depois(); await rodar(); assert.equal(post(p.id).status, "publicado"); assert(!t.arq.has(m.chave)); assert.equal(inits().length, 1);
// envio caiu no meio: não repete; recusa explica
const novo = async () => (await t.subir(c)).midia; rede.tkStatus = "PROCESSING_UPLOAD"; rede.quebrar = (x) => (x.p === "/v" ? "cai" : null); p = await tenta({}, { midia: await novo() }); assert.equal(post(p.id).status, "publicando"); depois(); await rodar(); assert.equal(inits().length, 2);
s.prepare("UPDATE posts SET envio_em='2020-01-01T00:00:00.000Z' WHERE id=?").run(p.id); depois(); await rodar(); assert(post(p.id).status === "falhou" && post(p.id).erro.includes("Confira no perfil")); rede.quebrar = null;
rede.tkStatus = "FAILED"; rede.motivo = "spam_risk_too_many_posts"; p = await tenta({}, { midia: await novo() }); depois(); await rodar(); assert(post(p.id).erro.includes("limite de posts")); p = await tenta({}, { id: p.id, midia: undefined }); assert.equal(post(p.id).tentativas, 0);
// privacidade mudou entre aprovar e publicar
p = await tenta({}, { midia: await novo(), quando: new Date(Date.now() + 3600e3).toISOString() }); rede.privacidades = ["PUBLIC_TO_EVERYONE"]; const antes = inits().length; depois(); await rodar(); assert.equal(post(p.id).status, "falhou"); assert.equal(inits().length, antes);
// app aprovado libera público; chave de renovação nova é guardada
rede.privacidades = ["PUBLIC_TO_EVERYONE", "SELF_ONLY"]; t.env.TIKTOK_AUDITADO = "1"; s.exec("UPDATE contas SET expira='2020-01-01T00:00:00.000Z'"); p = await tenta({ privacidade: "PUBLIC_TO_EVERYONE" }, { midia: await novo() }); assert.equal(p.st, 200); assert.equal(inits().at(-1).body.post_info.privacy_level, "PUBLIC_TO_EVERYONE");
const ren = () => rede.chamadas.filter((x) => x.body?.grant_type === "refresh_token"); s.exec("UPDATE contas SET expira='2020-01-01T00:00:00.000Z'"); await j("api/conta-tiktok", null, c); assert.equal(ren().length, 2); assert.notEqual(ren()[0].body.refresh_token, ren()[1].body.refresh_token);
await j("api/desconectar", { rede: "tiktok", conta: "open-777" }, c); assert(rede.chamadas.some((x) => x.p === "/v2/oauth/revoke/")); assert.equal(s.prepare("SELECT count(*) n FROM contas").get().n, 0);
console.log("tiktok ok");
