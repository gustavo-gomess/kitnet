export async function api(caminho, { metodo, corpo, arquivo } = {}) {
  let r;
  try {
    r = await fetch('/api' + caminho, {
      method: metodo ?? (corpo ? 'POST' : arquivo ? 'PUT' : 'GET'),
      headers: arquivo ? { 'Content-Type': 'application/octet-stream' } : corpo ? { 'Content-Type': 'application/json' } : {},
      body: arquivo ?? (corpo && JSON.stringify(corpo)),
    });
  } catch {
    throw new Error('Sem internet. Confira a conexão e tente de novo.');
  }
  const j = await r.json().catch(() => null);
  if (r.status === 401 && caminho !== '/entrar') dispatchEvent(new Event('sessao-caiu')); // main.jsx mostra a tela de entrar
  if (!r.ok || j === null) throw Object.assign(new Error(j?.erro ?? 'O app está acordando. Espere um minuto e tente de novo.'), { status: r.status, campo: j?.campo });
  return j;
}

// Foto de celular tem 5 MB ou mais. Aqui ela vira um JPEG leve antes de subir.
export async function prepararArquivo(f) {
  if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) return f;
  const url = URL.createObjectURL(f);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k);
    c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.82));
  } catch {
    throw new Error('Não consegui abrir essa foto. Tire outra e tente de novo.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

export const reais = (c) => ((c ?? 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
export const dataBR = (d) => (d ? d.slice(0, 10).split('-').reverse().join('/') : '');
export const maisNovaPrimeiro = (a, b) => (a.paga_em === b.paga_em ? b.id - a.id : a.paga_em < b.paga_em ? 1 : -1);
export const hoje = () => new Date().toLocaleDateString('en-CA');
// "1.200,00", "1.200" e "800.50" valem. O que não é número vira NaN, e o servidor recusa.
export function centavos(s) {
  const t = String(s).replace(/R\$|\s/gi, '');
  if (/^\d+\.\d{1,2}$/.test(t)) return Math.round(Number(t) * 100);
  if (!/^(\d+|\d{1,3}(\.\d{3})+)(,\d{0,2})?$/.test(t)) return NaN;
  return Math.round(Number(t.replace(/\./g, '').replace(',', '.')) * 100);
}
export const semCentavos = (c) => (c / 100).toFixed(2).replace('.', ',');
export const zap = (numero, msg) => `https://wa.me/55${numero}?text=${encodeURIComponent(msg)}`;
export const foneBR = (n) => { const d = n.replace(/\D/g, '').slice(0, 11); return d.replace(/^(\d{2})(\d)/, '($1) $2').replace(/(\d{4,5})(\d{4})$/, '$1-$2'); };
export const cpfBR = (n) => n.replace(/\D/g, '').slice(0, 11).replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2');
