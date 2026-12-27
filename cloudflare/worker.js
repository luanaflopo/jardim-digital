// Jardim digital: dados (D1), prints e resumos (Workers AI). A página fica no Render.
const MODELO = '@cf/google/gemma-4-26b-a4b-it', COLECOES = ['refs', 'ideias'], MB = 1048576;
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const sha = async t => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)));
const erro = (status, codigo) => { throw { status, codigo } };
const limpa = s => s.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Math.min(+n, 0x10ffff))).replace(/&quot;/g, '"').replace(/&#x27;|&apos;/g, "'").replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

async function sessao(env) {
  const t = hex(crypto.getRandomValues(new Uint8Array(32)));
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessoes WHERE expira < ?').bind(Date.now()),
    env.DB.prepare('INSERT INTO sessoes (hash, expira) VALUES (?, ?)').bind(await sha(t), Date.now() + 180 * 864e5)]);
  return { token: t };
}
// No máximo 10 tentativas de login por endereço a cada 15 minutos.
async function freio(env, req) {
  const j = Math.floor(Date.now() / 9e5), k = j + '|' + (req.headers.get('CF-Connecting-IP') || '');
  await env.DB.prepare('DELETE FROM tentativas WHERE janela < ?').bind(j).run();
  const r = await env.DB.prepare('INSERT INTO tentativas (chave, janela, n) VALUES (?, ?, 1) ON CONFLICT(chave) DO UPDATE SET n = n + 1 RETURNING n').bind(k, j).first();
  if (r.n > 10) erro(429, 'muitas_tentativas');
}

async function leLink(url) {
  let u; try { u = new URL(url) } catch { erro(400, 'link_invalido') }
  if (!/^https?:$/.test(u.protocol)) erro(400, 'link_invalido');
  const yt = /(^|\.)(youtube\.com|youtu\.be)$/.test(u.hostname);
  try {
    const r = await fetch(yt ? 'https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent(u) : u, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; JardimDigital/1.0)', 'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.7' }, signal: AbortSignal.timeout(12000) });
    if (!r.ok) return { texto: '' };
    if (yt) { const j = await r.json(); return { texto: `Vídeo do YouTube "${j.title}", do canal ${j.author_name}. Só o título é conhecido.` } }
    if (!/text\/|xhtml/.test(r.headers.get('content-type') || '')) return { texto: '' };
    const d = new TextDecoder(), l = r.body.getReader(); let h = '', n = 0;
    while (n < 400000) { const { done, value } = await l.read(); if (done) break; n += value.length; h += d.decode(value, { stream: true }) }
    l.cancel().catch(() => {});
    const meta = k => { const m = h.match(new RegExp(`<meta[^>]+(?:property|name)=["']${k}["'][^>]*>`, 'i')); return m ? limpa(m[0].match(/content="([^"]*)"|content='([^']*)'/i)?.slice(1).find(Boolean) || '') : '' };
    const titulo = meta('og:title') || limpa(h.match(/<title[^>]*>([^<]*)/i)?.[1] || ''), desc = meta('og:description') || meta('description');
    const corpo = limpa(h.replace(/<(script|style|noscript|svg|nav|header|footer|form)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ')).slice(0, 5000);
    return { texto: [titulo && 'Título: ' + titulo, desc && 'Descrição: ' + desc, corpo.length > 200 && 'Texto: ' + corpo].filter(Boolean).join('\n') };
  } catch { return { texto: '' } }
}

async function ia(env, { texto, print }) {
  if (typeof texto !== 'string' || !texto || texto.length > 60000) erro(400, 'texto_invalido');
  let content = texto;
  if (print) {
    const p = await env.DB.prepare('SELECT tipo, bytes FROM prints WHERE id = ?').bind(String(print)).first();
    if (p) content = [{ type: 'text', text: texto }, { type: 'image_url', image_url: { url: `data:${p.tipo};base64,` + Buffer.from(p.bytes).toString('base64') } }];
  }
  try {
    const r = await env.AI.run(MODELO, { messages: [{ role: 'user', content }], max_completion_tokens: 1500, temperature: 0.4, response_format: { type: 'json_object' }, chat_template_kwargs: { enable_thinking: false } });
    return { texto: r.choices?.[0]?.message?.content || r.response || '' };
  } catch (e) { console.log('IA', String(e?.message || e)); erro(...(/neuron|4006|3036|allocation/i.test(String(e?.message || e)) ? [429, 'cota'] : [502, 'ia'])) }
}

// Confere o crachá (ID token) do Google e aceita só a conta da dona do jardim.
async function google(env, { credencial, nonce }) {
  const [c, p, s] = String(credencial).split('.'), le = x => JSON.parse(Buffer.from(x, 'base64url').toString());
  let cab, d; try { cab = le(c); d = le(p) } catch { erro(400, 'google') }
  if (!s || cab.alg !== 'RS256' || !env.EMAIL_DONA || !env.GOOGLE_CLIENT_ID) erro(403, 'google');
  const { keys } = await (await fetch('https://www.googleapis.com/oauth2/v3/certs')).json(), k = keys.find(x => x.kid === cab.kid);
  if (!k) erro(403, 'google');
  const alg = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, chave = await crypto.subtle.importKey('jwk', { kty: k.kty, n: k.n, e: k.e }, alg, false, ['verify']);
  const valido = await crypto.subtle.verify(alg, chave, Buffer.from(s, 'base64url'), new TextEncoder().encode(c + '.' + p));
  if (!valido || !['https://accounts.google.com', 'accounts.google.com'].includes(d.iss) || d.aud !== env.GOOGLE_CLIENT_ID || !(d.exp * 1000 > Date.now()) || String(nonce).length < 32 || d.nonce !== nonce) erro(403, 'google');
  if (d.email_verified !== true || String(d.email).toLowerCase() !== env.EMAIL_DONA.toLowerCase()) erro(403, 'outra_conta');
  return sessao(env);
}

async function rota(req, env) {
  const { pathname } = new URL(req.url), [a, b, c] = pathname.split('/').slice(1).map(decodeURIComponent), m = req.method;
  const corpo = () => req.json().catch(() => erro(400, 'pedido_invalido'));
  if (m === 'POST' && a === 'google') { await freio(env, req); return google(env, await corpo()) }
  const h = await sha((req.headers.get('Authorization') || '').replace(/^Bearer /, ''));
  if (!await env.DB.prepare('SELECT 1 AS ok FROM sessoes WHERE hash = ? AND expira > ?').bind(h, Date.now()).first()) erro(401, 'entre');
  if (m === 'POST' && a === 'sair') { await env.DB.prepare('DELETE FROM sessoes WHERE hash = ?').bind(h).run(); return {} }
  if (m === 'GET' && a === 'tudo') {
    const { results } = await env.DB.prepare('SELECT col, id, dados FROM docs').all(), o = { refs: [], ideias: [] };
    for (const d of results) o[d.col]?.push({ ...JSON.parse(d.dados), id: d.id }); return o;
  }
  if (a === 'doc' && COLECOES.includes(b) && /^[\w-]{1,60}$/.test(c || '')) {
    if (m === 'DELETE') { await env.DB.prepare('DELETE FROM docs WHERE col = ? AND id = ?').bind(b, c).run(); return {} }
    if (m === 'PUT') { const d = await corpo(), t = JSON.stringify(d); if (!d || typeof d !== 'object' || Array.isArray(d) || t.length > 60000) erro(400, 'pedido_invalido'); await env.DB.prepare('INSERT OR REPLACE INTO docs (col, id, dados) VALUES (?, ?, ?)').bind(b, c, t).run(); return {} }
  }
  if (a === 'prints') {
    if (m === 'POST') {
      if (+req.headers.get('Content-Length') > 1.8 * MB) erro(413, 'print_grande');
      const x = await req.arrayBuffer(); if (!x.byteLength || x.byteLength > 1.8 * MB) erro(413, 'print_grande');
      const id = crypto.randomUUID(); await env.DB.prepare("INSERT INTO prints (id, tipo, bytes, criado) VALUES (?, 'image/jpeg', ?, ?)").bind(id, x, Date.now()).run(); return { id };
    }
    if (m === 'GET') { const p = await env.DB.prepare('SELECT tipo, bytes FROM prints WHERE id = ?').bind(b).first(); if (!p) erro(404, 'nao_achei'); return new Response(new Uint8Array(p.bytes), { headers: { 'Content-Type': p.tipo, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=31536000' } }) }
    if (m === 'DELETE') { await env.DB.prepare('DELETE FROM prints WHERE id = ?').bind(b).run(); return {} }
  }
  if (m === 'POST' && a === 'link') return leLink((await corpo()).url);
  if (m === 'POST' && a === 'ia') return ia(env, await corpo());
  erro(404, 'nao_achei');
}

export default {
  async fetch(req, env) {
    const o = req.headers.get('Origin'), ok = env.ORIGENS.split(',').includes(o);
    const cors = ok ? { 'Access-Control-Allow-Origin': o, 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE', 'Access-Control-Max-Age': '86400', Vary: 'Origin' } : {};
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    let r;
    try { const x = await rota(req, env); r = x instanceof Response ? x : Response.json(x) }
    catch (e) { if (!e?.status) console.log('ERRO', String(e?.stack || e)); r = Response.json({ erro: e?.codigo || 'interno' }, { status: e?.status || 500 }) }
    for (const k in cors) r.headers.set(k, cors[k]);
    return r;
  }
};
