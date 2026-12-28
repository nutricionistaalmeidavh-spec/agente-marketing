// Site público. A Meta e o TikTok exigem um site com a apresentação, a privacidade e os termos à vista.
const NOME = "Agente Social ArtiSys";
const base = (titulo, corpo) => `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${titulo}</title><style>
*{box-sizing:border-box}body{margin:0;font:17px/1.6 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#081a35;background:#fff}a{color:#0b6cff}.w{max-width:880px;margin:0 auto;padding:0 20px}
header{border-bottom:1px solid #e3e9f3}header .w{display:flex;flex-wrap:wrap;gap:6px 20px;align-items:center;padding-block:16px}header b{flex:1 1 200px;font-size:18px}header a{font-size:15px}
h1{font-size:clamp(30px,6vw,46px);line-height:1.12;letter-spacing:-.02em;margin:56px 0 16px;max-width:17ch;text-wrap:balance}h2{font-size:21px;margin:36px 0 6px}p{max-width:62ch;margin:0 0 14px}
.b{display:inline-block;background:#0b6cff;color:#fff;text-decoration:none;font-weight:600;border-radius:10px;padding:12px 20px;margin:10px 0 30px}dl{border-top:1px solid #e3e9f3;margin:24px 0}dl div{display:grid;grid-template-columns:minmax(0,220px) 1fr;gap:4px 28px;padding:18px 0;border-bottom:1px solid #e3e9f3}dt{font-weight:700}dd{margin:0;color:#3c4b66}
@media(max-width:600px){dl div{grid-template-columns:1fr}h1{margin-top:36px}}footer{border-top:1px solid #e3e9f3;margin-top:56px;font-size:14px;color:#52607a}footer .w{padding-block:22px}</style></head><body>
<header><div class="w"><b>${NOME}</b><a href="/">Início</a><a href="/privacidade">Privacidade</a><a href="/termos">Termos de uso</a><a href="/painel">Entrar</a></div></header><main class="w">${corpo}</main>
<footer><div class="w">ArtiSys, Ribeirão Preto-SP. Contato: <a href="https://artisys.dev">artisys.dev</a>. Produto independente, sem vínculo com a Meta ou o TikTok.</div></footer></body></html>`;

const PAGINAS = {
  "/": base(NOME, `<h1>Posts prontos para a sua empresa aprovar e publicar</h1><p>O ${NOME} escreve posts e roteiros de vídeo com base no que a sua empresa faz. Você revisa, escolhe o horário e publica na sua própria conta do Threads ou do TikTok.</p><a class="b" href="/painel">Entrar no painel</a>
<dl><div><dt>Textos no seu jeito</dt><dd>Você conta o que vende, para quem e como gosta de falar. A IA escreve a partir disso.</dd></div><div><dt>Você no controle</dt><dd>Cada post pode ser editado ou apagado. No TikTok, nada é enviado sem você ver o vídeo e aprovar.</dd></div><div><dt>Comentários do Threads</dt><dd>Os comentários dos seus posts chegam no painel com uma sugestão de resposta.</dd></div><div><dt>Conexão oficial</dt><dd>Você entra pela página do próprio Threads ou TikTok. Não pedimos nem guardamos a sua senha dessas redes.</dd></div></dl>`),
  "/privacidade": base("Privacidade · " + NOME, `<h1>Política de privacidade</h1><p>Vale a partir de 28 de dezembro de 2026. Responsável pelos dados: ArtiSys, Ribeirão Preto-SP, Brasil.</p>
<h2>O que guardamos</h2><p>Os dados da sua marca que você digita, os posts, as fotos e os vídeos que você envia, o identificador e o nome de usuário das contas conectadas e a autorização de acesso que o Threads e o TikTok nos dão, que fica cifrada. No Threads, também o texto, o nome de usuário e o link dos comentários feitos nos posts publicados por aqui.</p>
<h2>Para que usamos</h2><p>Para escrever, agendar e publicar os seus posts, mostrar os comentários e publicar as respostas. Não vendemos dados, não usamos para anúncios e não juntamos dados de clientes diferentes.</p>
<h2>Com quem compartilhamos</h2><p>Com o Threads e o TikTok, quando você publica. Com o Cloudflare, que hospeda o sistema e processa os textos com IA.</p>
<h2>Por quanto tempo</h2><p>Fotos e vídeos são apagados do nosso armazenamento depois da publicação ou quando você apaga o post. Os outros dados ficam enquanto a sua conta estiver ativa.</p>
<h2>Como apagar</h2><p>Em Ajustes, no painel, você desconecta cada rede e apagamos na hora a autorização de acesso. Você também pode remover o aplicativo nas configurações do Threads ou do TikTok. Para apagar todo o resto, ou para ver e corrigir seus dados, fale com a gente pelo site <a href="https://artisys.dev">artisys.dev</a>.</p>`),
  "/termos": base("Termos de uso · " + NOME, `<h1>Termos de uso</h1><p>Valem a partir de 28 de dezembro de 2026.</p>
<h2>O serviço</h2><p>O ${NOME} ajuda a criar, agendar e publicar conteúdo nas suas contas do Threads e do TikTok e a responder comentários do Threads.</p>
<h2>Sua responsabilidade</h2><p>Você é responsável pelo que publica, inclusive pelos textos sugeridos pela IA, que podem ter erros. Conecte só contas que são suas ou que você tem autorização para usar, e publique só imagens, vídeos e músicas que você tem direito de usar.</p>
<h2>Regras das redes</h2><p>O uso também segue os termos do Threads e do TikTok. Eles podem limitar, recusar ou remover posts, e isso não depende da ArtiSys.</p>
<h2>O que não pode</h2><p>Spam, golpe, conteúdo ilegal, conteúdo enganoso ou tentativa de burlar os limites das redes. Nesses casos, o acesso pode ser suspenso.</p>
<h2>Encerramento</h2><p>Você pode parar de usar e desconectar as redes quando quiser. Dúvidas: <a href="https://artisys.dev">artisys.dev</a>.</p>`),
  "/exclusao": base("Exclusão de dados · " + NOME, `<h1>Exclusão de dados</h1><p>Se você pediu a exclusão pelo Threads, a autorização de acesso e os comentários ligados à sua conta já foram apagados quando a Meta gerou o código de confirmação.</p><p>Para apagar também os dados da marca e os posts guardados no painel, fale com a gente pelo site <a href="https://artisys.dev">artisys.dev</a> e informe o código.</p>`),
};
export const pagina = (p) => PAGINAS[p];
