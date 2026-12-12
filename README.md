# Aferia

Aplicação de monitoramento de qualidade para arquivos CSV. A interface estática é publicada na Netlify; autenticação e metadados ficam no Cloudflare D1; arquivos de trabalho compactados ficam em um bucket R2 privado.

## Desenvolvimento

- Requer Node.js 24 ou superior.
- `npm run build` copia `web/` para `dist/`.
- `npm test` executa os testes do Worker com banco SQLite isolado e armazenamento R2 simulado.
- `npm run check` verifica a sintaxe dos arquivos JavaScript.
- Sirva `web/` em `http://localhost:8888` para testar a interface. A API de produção aceita essa origem para homologação.

## Dados e limites atuais

- Cada conta tem seu próprio espaço de trabalho, sessão e histórico. O Worker confere o usuário em cada leitura e gravação.
- CSV: até 2 MB por arquivo. O histórico é compactado no navegador e salvo no R2; o D1 guarda os metadados e a revisão para controlar concorrência.
- Limites por conta: 60 conjuntos, 800 versões e 500 mil linhas de histórico, além do limite de 50 MB descompactados por solicitação.
- Senhas novas exigem 12 caracteres. O navegador deriva um verificador com PBKDF2-SHA-256 (600 mil iterações); o Worker aplica um HMAC com segredo privado antes de gravá-lo no D1. A senha original não é enviada à API. Sessões duram sete dias; trocar senha revoga as outras sessões.
- Cadastro não confirma o endereço de e-mail e recuperação por e-mail ainda não está disponível. A pessoa pode alterar a senha após entrar.
- A demonstração pública usa dados fictícios apenas na memória do navegador e não grava na conta.

## Publicação

O `netlify.toml` gera o site em `dist/`. Os cabeçalhos em `web/_headers` aplicam CSP, restringem scripts à própria origem e permitem as chamadas autenticadas apenas ao Worker da Aferia. Não há scripts ou manipuladores de evento inline; essa política impede a injeção do selo de rodapé da Netlify.

O Worker usa os bindings `DB` e `STORAGE` declarados em `worker/wrangler.toml`. O arquivo de migração `worker/migrations/0001_initial.sql` cria o esquema inicial.

O segredo `PASSWORD_PEPPER` é obrigatório e deve ser criado no ambiente de produção do Worker, fora do Git. Para configurar pelo Wrangler, execute `npx wrangler secret put PASSWORD_PEPPER` dentro de `worker/` e gere uma chave aleatória com pelo menos 32 caracteres.
