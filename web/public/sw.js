// Guarda só a casca do app, para abrir rápido e avisar quando falta internet. Dados (/api) nunca são guardados.
const CASA = 'casca-v1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api')) return;
  e.respondWith((async () => {
    const cache = await caches.open(CASA);
    const chave = e.request.mode === 'navigate' ? '/' : e.request;
    try {
      const r = await fetch(e.request);
      if (r.ok) cache.put(chave, r.clone());
      return r;
    } catch (erro) {
      const c = await cache.match(chave);
      if (c) return c;
      throw erro;
    }
  })());
});

// Avisos no celular. O servidor manda só um texto geral, sem nome nem valor.
self.addEventListener('push', (e) => {
  let m = {};
  try { m = e.data.json(); } catch { /* sem texto: mostra o geral */ }
  e.waitUntil(self.registration.showNotification(m.titulo || 'Tem novidade no app', { body: m.texto || 'Toque para ver.', tag: m.marca, icon: '/icone-192.png', lang: 'pt-BR' }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    const [aberto] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (!aberto) return self.clients.openWindow('/#/');
    await aberto.focus().catch(() => {});
    return aberto.navigate('/#/').catch(() => {});
  })());
});
