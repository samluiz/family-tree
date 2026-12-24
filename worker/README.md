# Worker — Envio de Pistas (`arquivo-familia-clues`)

Cloudflare Worker sem dependências de runtime que recebe pistas enviadas pelo modal nativo do **Arquivo da Família** e cria automaticamente uma Issue com a label `pista-familia` em `samluiz/family-tree`.

## Deploy em 4 passos

1. **Criar um Fine-grained PAT no GitHub** com permissão apenas **`Issues: Read and write`** no repositório `samluiz/family-tree` (em *Settings → Developer settings → Personal access tokens → Fine-grained tokens*).
2. **Fazer login no Cloudflare Wrangler:**
   ```bash
   cd worker
   npx wrangler login
   ```
3. **Salvar o token como segredo e publicar o Worker:**
   ```bash
   npx wrangler secret put GITHUB_TOKEN
   npx wrangler deploy
   ```
4. **Ativar o envio no GitHub Pages:**
   Copie a URL gerada pelo Wrangler (ex.: `https://arquivo-familia-clues.<subdominio>.workers.dev`), salve como variável de repositório **`PUBLIC_CLUE_ENDPOINT`** em *Settings → Secrets and variables → Actions → Variables* no GitHub e dispare um novo deploy do workflow **Deploy Arquivo da Família to GitHub Pages**.

## Verificação rápida

Após o deploy:

```bash
curl https://<sua-url>.workers.dev/health
```

Deve retornar `{"ok":true,"service":"arquivo-familia-clues"}`.

## Proteções incluídas

- Allowlist estrita de CORS via `ALLOWED_ORIGINS` em `wrangler.toml`.
- Limite de payload (`16 KB`), validação e sanitização dos campos.
- Honeypot silencioso (`website`) para bloquear bots.
- Rate limit básico em memória por IP dentro de cada isolate (`429`).
- Suporte opcional ao Cloudflare Turnstile caso a secret `TURNSTILE_SECRET` seja configurada.
- Nenhuma exposição de `GITHUB_TOKEN`, stack traces ou erros crus da API do GitHub.
