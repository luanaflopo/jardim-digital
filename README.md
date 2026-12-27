# Jardim digital

Um lugar para guardar links, prints e ideias, com resumo automático e mapa mental.

- `site/`: a página. O Render publica esta pasta a cada mudança na branch `main`.
- `cloudflare/`: a API. Guarda os dados e os prints no banco D1 `jardim-digital` e faz os resumos com o Workers AI.

Nenhum dado guardado, senha ou chave fica neste repositório.

## Atualizar

- **Página:** edite `site/index.html` no GitHub e salve. O Render atualiza sozinho.
- **API:** mudanças em `cloudflare/` precisam ser enviadas: `cd cloudflare && npx wrangler deploy`.

## Login

Só uma conta Google entra. Ela fica na variável `EMAIL_DONA` do Worker, no painel do Cloudflare, e não neste repositório.

O cliente OAuth do Google precisa ter `https://jardim-digital.onrender.com/` (com a barra no fim) em "URIs de redirecionamento autorizados".

## Limites gratuitos

O Workers AI dá 10.000 neurons por dia para a conta inteira, renovados às 21h de Brasília. Quando acaba, o jardim continua guardando tudo; só o resumo espera.
