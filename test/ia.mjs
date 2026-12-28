import assert from "node:assert"; import { criar } from "./mock.mjs"; import { semLinkInventado } from "../src/ia.js";
assert.equal(semLinkInventado("Veja https://www.pao.com.br/ e golpe.com agora", "pao.com.br"), "Veja https://www.pao.com.br/ e agora"); assert.equal(semLinkInventado("Custa R$ 9.90. Certo?", ""), "Custa R$ 9.90. Certo?");
const RealDate = Date; let agora = RealDate.parse("2026-12-28T09:30:00Z"); globalThis.Date = class extends RealDate { constructor(...a) { super(...(a.length ? a : [agora])); } static now() { return agora; } }; // segunda, 6h30 em Brasília
const t = criar(), { s, ia, j, rodar } = t, c = await t.entrar(), posts = () => s.prepare("SELECT * FROM posts ORDER BY id").all();
ia.saida = (x) => x.messages[1].content.includes("roteiros") ? { videos: [{ titulo: "Bastidor", cenas: [{ fala: "Oi", imagem: "Forno" }], legenda: "Pão #padaria" }] } : { posts: Array.from({ length: 7 }, (_, i) => ({ texto: `Post número ${i} da padaria` })) };
assert.equal((await j("api/gerar", { rede: "threads", quantos: 3 }, c)).st, 409); await j("api/marca", { sobre: "Padaria em Ribeirão" }, c);
assert.equal((await j("api/gerar", { rede: "threads", quantos: 3, tema: "natal" }, c)).criados, 3); assert(ia.pedidos.at(-1).messages[1].content.includes("natal")); assert.equal((await j("api/gerar", { rede: "tiktok", quantos: 1 }, c)).criados, 1); assert.equal(JSON.parse(posts().at(-1).roteiro)[0].fala, "Oi");
assert(posts().every((p) => p.status === "rascunho")); assert.equal((await j("api/rotina", { ligada: true, horas: ["25:00"] }, c)).st, 400);
// rotina: uma vez por dia, um post por horário que falta, roteiros na segunda
s.exec("DELETE FROM posts"); await j("api/rotina", { ligada: true, horas: ["18:00", "06:35", "09:00"], publicar: "automatico", tiktok: 1 }, c); await rodar(); await rodar();
assert.deepEqual(posts().map((p) => [p.rede, p.status, p.quando]), [["threads", "rascunho", "2026-12-28T12:00:00.000Z"], ["threads", "rascunho", "2026-12-28T21:00:00.000Z"], ["tiktok", "rascunho", null]]);
await t.ligar("threads", c); s.exec("DELETE FROM posts"); agora += 864e5; await rodar(); assert.deepEqual(posts().map((p) => [p.rede, p.status]), [["threads", "agendado"], ["threads", "agendado"]]);
// trava de gastos: por cliente e no total
assert.equal(s.prepare("SELECT neurons n FROM gasto_ia WHERE cliente=0 ORDER BY dia DESC").get().n, 50); s.exec("UPDATE gasto_ia SET neurons=790 WHERE cliente=1"); let n = ia.pedidos.length; const r = await j("api/gerar", { rede: "threads", quantos: 1 }, c); assert(r.st === 503 && r.erro.includes("cota")); assert.equal(ia.pedidos.length, n);
s.exec("UPDATE gasto_ia SET neurons=0 WHERE cliente=1; UPDATE gasto_ia SET neurons=1990 WHERE cliente=0"); assert.equal((await j("api/gerar", { rede: "threads", quantos: 1 }, c)).st, 503); assert.equal(ia.pedidos.length, n);
s.exec("UPDATE gasto_ia SET neurons=0"); ia.erro = "5007: no such model"; await j("api/gerar", { rede: "threads", quantos: 1 }, c); assert.equal(ia.pedidos.length, n + 2); assert(Math.abs(s.prepare("SELECT neurons n FROM gasto_ia WHERE cliente=0 ORDER BY dia DESC").get().n) < 1e-6);
console.log("ia ok");
