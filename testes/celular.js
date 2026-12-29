// "Celular" de teste, usado pelo agente inquilino-leigo. Mostra só o que cabe na tela, como uma pessoa veria.
//   node testes/celular.js ligar [endereço]     liga o celular (deixe rodando em segundo plano)
//   node testes/celular.js ver                  o que aparece na tela agora
//   node testes/celular.js tocar "Texto"        toca no botão ou link com esse texto
//   node testes/celular.js escrever "Campo" "x" escreve em um campo
//   node testes/celular.js foto "Botão" arq     toca no botão e escolhe um arquivo
//   node testes/celular.js rolar [cima]  |  voltar  |  abrir <endereço>  |  assinar <pdf>  |  desligar
import http from 'node:http';
import { appendFileSync, copyFileSync, mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';

const PORTA = Number(process.env.CELULAR_PORTA) || 3999;
const PASTA = process.env.CELULAR_PASTA || 'dados/celular';
const [cmd, ...args] = process.argv.slice(2);

if (cmd === 'assinar') { // faz as vezes do Gov.br: marca o PDF como assinado, só para teste
  const novo = args[0].replace(/\.pdf$/, '-assinado.pdf');
  copyFileSync(args[0], novo);
  appendFileSync(novo, '\n% TESTE /ByteRange [0 0 0 0] /Contents <00>\n');
  console.log('Arquivo assinado (teste):', novo);
} else if (cmd !== 'ligar') {
  const r = await fetch(`http://127.0.0.1:${PORTA}`, { method: 'POST', body: JSON.stringify([cmd, ...args]) }).catch(() => null);
  console.log(r ? await r.text() : 'O celular está desligado. Rode: node testes/celular.js ligar');
} else {
  mkdirSync(PASTA, { recursive: true });
  const inicio = args[0] || 'http://localhost:3000';
  const nav = await chromium.launch({ channel: 'chrome' });
  const ctx = await nav.newContext({ viewport: { width: 375, height: 667 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
  process.on('unhandledRejection', (e) => console.error('celular:', e.message)); // um tropeço não desliga o celular
  const p = await ctx.newPage();
  p.setDefaultTimeout(4000);
  let avisos = [], n = 0;
  p.on('download', async (d) => { const f = `${PASTA}/${d.suggestedFilename()}`; await d.saveAs(f); avisos.push(`O celular baixou um arquivo: ${f}`); });
  p.on('pageerror', (e) => avisos.push(`ERRO NO APP: ${e.message}`));
  ctx.on('page', async (nova) => { if (nova !== p) { await new Promise((ok) => setTimeout(ok, 300)); avisos.push(nova.url().startsWith(new URL(inicio).origin) ? `DEFEITO: abriu uma janela sem botão de voltar: ${nova.url()}` : `Abriu outro site: ${nova.url()} (fechado, volte ao app)`); await nova.close().catch(() => {}); } });
  const achar = async (t) => {
    const exato = { name: t, exact: true };
    for (const l of [p.getByRole('button', exato), p.getByRole('radio', exato), p.getByRole('link', exato), p.getByRole('button', { name: t }), p.getByRole('link', { name: t }), p.getByText(t)]) if (await l.count()) return l.first();
    throw new Error(`Não achei "${t}" na tela.`);
  };
  const acoes = {
    ver: () => {},
    abrir: (u) => p.goto(u),
    tocar: async (t) => (await achar(t)).tap(),
    escrever: async (c, v) => { const l = p.getByLabel(c).first(); if (await l.evaluate((e) => e.tagName === 'SELECT')) return l.selectOption(v); await l.fill(v); },
    foto: async (t, f) => { const [e] = await Promise.all([p.waitForEvent('filechooser'), (await achar(t)).tap()]); await e.setFiles(f); },
    rolar: (d) => p.evaluate((s) => scrollBy(0, s * innerHeight * 0.8), d === 'cima' ? -1 : 1),
    voltar: () => p.goBack(),
  };
  await p.goto(inicio);
  http.createServer((req, res) => {
    let b = ''; req.on('data', (x) => { b += x; }).on('end', async () => {
      const [c, ...a] = JSON.parse(b);
      if (c === 'desligar') { res.end('Desligado.'); await nav.close(); process.exit(0); }
      let erro = '';
      try { if (!acoes[c]) throw new Error('Comando desconhecido.'); await acoes[c](...a); await p.waitForTimeout(700); } catch (e) { erro = `NÃO DEU: ${e.message.split('\n')[0]}\n`; }
      const texto = await p.evaluate(() => {
        const vistos = [];
        const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        const barra = document.querySelector('nav')?.getBoundingClientRect().top ?? innerHeight;
        while (w.nextNode()) {
          const el = w.currentNode.parentElement, t = w.currentNode.textContent.trim();
          if (!t || !el.checkVisibility()) continue;
          const r = document.createRange(); r.selectNode(w.currentNode); const q = r.getBoundingClientRect();
          if (q.bottom > 0 && q.top < (el.closest('nav') ? innerHeight : barra) && q.height) vistos.push(el.closest('button,a,label.botao,summary') ? `[${t}]` : t);
        }
        for (const i of document.querySelectorAll('input:not([type=file]),textarea,select')) { const q = i.getBoundingClientRect(); if (q.bottom > 0 && q.top < barra) vistos.push(`(campo ${i.closest('label')?.querySelector('span')?.textContent ?? ''}: "${i.value}")`); }
        const resta = document.documentElement.scrollHeight - scrollY - innerHeight;
        return vistos.join('\n') + (resta > 20 ? '\n... tem mais coisa para baixo' : '') + (document.documentElement.scrollWidth > innerWidth ? '\nDEFEITO: a tela passa da largura do celular' : '');
      });
      const f = `${PASTA}/tela-${String(++n).padStart(3, '0')}.png`;
      await p.screenshot({ path: f });
      res.end(`${erro}${avisos.map((x) => x + '\n').join('')}--- TELA (${f}) ---\n${texto}`);
      avisos = [];
    });
  }).listen(PORTA, '127.0.0.1');
  console.log('Celular ligado.');
}
