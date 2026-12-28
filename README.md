# Agente Social

Escreve, agenda e publica posts no Threads e no TikTok pelas APIs oficiais, para a ArtiSys e para clientes. Roda no Cloudflare Workers, com D1, R2 e a IA do Cloudflare. Segue o mesmo desenho do Agente Vendas e é um Worker separado dele.

**Situação:** no ar em https://social.artisys.dev. Threads já publicado com conta real; TikTok conectado, falta o primeiro vídeo real.

## O que faz

| | Threads | TikTok |
| --- | --- | --- |
| IA cria | posts de texto | roteiro e legenda; a pessoa grava o vídeo |
| Publicar | texto, uma foto ou um vídeo, com aprovação ou sozinho | vídeo, sempre com aprovação da pessoa |
| Comentários | lê, sugere resposta e responde (com aprovação ou sozinho) | não |
| Mensagem direta | não existe na API | não |

Cada cliente pode conectar várias contas da mesma rede e escolhe a conta em cada post. A rotina diária usa uma conta do Threads. Uma conta só pode estar em um cliente.

Não gera vídeo por IA. No TikTok, comentários e mensagens ficam em outra API (TikTok API for Business), com cadastro próprio.

## Postar pelo Claude

Endereço do conector: `https://social.artisys.dev/mcp`. No Claude, em Conectores, adicione um conector personalizado com esse endereço. O dono entra só com a senha do painel; cada cliente entra com o código e a senha dele e só alcança o que é dele.

- "Só ler" ou "Ler, criar e publicar" é escolhido na entrada.
- Threads: o Claude cria o rascunho, mostra, espera o ok e publica ou agenda. O texto e a conta aprovados precisam bater com o rascunho.
- TikTok: o Claude deixa o rascunho pronto e a pessoa aprova no painel, porque o TikTok exige que ela veja o vídeo e escolha a privacidade.
- Trocar a senha do painel corta o acesso.

## Testar

```bash
npm ci
npm test
node test/servidor.mjs   # painel com dados inventados em http://localhost:4320/painel, senha senha-de-teste-123
```

## Publicar

Push na `main` roda os testes e publica sozinho pelo Cloudflare. Se um teste falhar, nada é publicado.

- Segredos, só no Cloudflare: `CHAVE_DADOS` (já criada, aleatória), `PAINEL_SENHA` (12 caracteres ou mais), `THREADS_APP_ID`, `THREADS_APP_SECRET`, `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET`.
- `ENDERECO` e `TIKTOK_AUDITADO` ficam no `wrangler.jsonc`. Mude `TIKTOK_AUDITADO` para `1` só depois da auditoria do TikTok.
- `LIMITE_IA` (opcional): neurons por dia. O padrão é 2.000, porque o Agente Vendas usa até 7.000 dos 10.000 grátis da conta.

Trocar `CHAVE_DADOS` obriga todos a conectar as contas de novo.

## Aprovação na Meta (Threads)

1. Crie um app com o caso de uso "Acessar a API do Threads". Use um app separado, para não mexer no do Agente Vendas. O ID e a chave são os **do Threads**, não os do app.
2. Endereço de retorno: `https://social.artisys.dev/painel/volta/threads`. Desinstalação: `https://social.artisys.dev/meta/desconectar`. Exclusão de dados: `https://social.artisys.dev/meta/apagar`. Privacidade: `https://social.artisys.dev/privacidade`.
3. Adicione a sua conta como testadora do Threads. Com isso o painel já funciona nela, sem análise.
4. Para vender: peça na análise `threads_basic`, `threads_content_publish`, `threads_read_replies` e `threads_manage_replies`, com um vídeo mostrando cada uma no painel, e faça a verificação de acesso de provedor de tecnologia, se o painel da Meta pedir.

Limites por conta em 24 horas: 250 posts e 1.000 respostas.

Fontes: [caso de uso](https://developers.facebook.com/docs/development/create-an-app/threads-use-case), [provedor de tecnologia](https://developers.facebook.com/docs/development/release/tech-providers/), [limites](https://developers.facebook.com/docs/threads/overview).

## Aprovação no TikTok

1. Crie o app em developers.tiktok.com com Login Kit e Content Posting API (Direct Post) e as permissões `user.info.basic` e `video.publish`.
2. Endereço de retorno: `https://social.artisys.dev/painel/volta/tiktok`. Site: `https://social.artisys.dev`. Termos: `https://social.artisys.dev/termos`. Privacidade: `https://social.artisys.dev/privacidade`.
3. Grave o vídeo de demonstração no ambiente de teste (sandbox), no mesmo endereço do site, mostrando a conexão e a publicação inteira.
4. Depois da análise do app, peça a auditoria da Content Posting API. Até ela sair, cada post só pode ser "Só eu", a conta precisa estar privada e o limite é de 5 contas por dia.

O TikTok recusa app de uso próprio: apresente como produto para vários clientes. O nome não pode citar rede social nem só descrever o app. "Agente Social ArtiSys" é provisório.

Fontes: [regras de publicação](https://developers.tiktok.com/doc/content-sharing-guidelines), [regras de análise](https://developers.tiktok.com/doc/app-review-guidelines).

## Arquivos

| Arquivo | O que tem |
| --- | --- |
| `src/worker.js` | login, API do painel e a rodada a cada 5 minutos |
| `src/redes.js` | conexão das contas, renovação de acesso e avisos da Meta |
| `src/publicar.js` | publicação no Threads e no TikTok, sem repetir post |
| `src/posts.js` | criar, editar, aprovar e rotina diária |
| `src/comentarios.js` | comentários do Threads |
| `src/ia.js` | textos da IA e trava de gastos |
| `src/midia.js` | fotos e vídeos |
| `src/clientes.js` | clientes |
| `src/conector.js` | conector do Claude: entrada, permissões e ferramentas |
| `src/login.js` | senha e limite de tentativas |
| `src/base.js` | banco, criptografia e configuração |
| `src/painel.html`, `src/site.js` | painel e site público |
