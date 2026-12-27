# Jardim digital

Um lugar para guardar links, prints e ideias, com resumo automático e mapa mental.

- `site/`: a página. O Render publica esta pasta a cada mudança na branch `main`.
- `cloudflare/`: a API. Guarda os dados e os prints no banco D1 `jardim-digital` e faz os resumos com o Workers AI.

Nenhum dado guardado, senha ou chave fica neste repositório.

## Atualizar

- **Página:** edite `site/index.html` no GitHub e salve. O Render atualiza sozinho.
- **API:** mudanças em `cloudflare/` precisam ser enviadas: `cd cloudflare && npx wrangler deploy`.

## Esqueci a senha

No painel do Cloudflare, abra D1 > `jardim-digital` > Console. Escolha um código longo e aleatório, calcule o SHA-256 dele e rode:

```sql
DELETE FROM sessoes;
DELETE FROM conf WHERE chave = 'senha';
INSERT OR REPLACE INTO conf (chave, valor) VALUES ('codigo', '<SHA-256 do código, em minúsculas>');
```

Depois abra `https://jardim-digital.onrender.com/#codigo=<código>` e crie uma senha nova. O código só pode ter números de 0 a 9 e letras de a a f. As referências não são apagadas.

## Limites gratuitos

O Workers AI dá 10.000 neurons por dia para a conta inteira, renovados às 21h de Brasília. Quando acaba, o jardim continua guardando tudo; só o resumo espera.
