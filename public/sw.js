// Service worker cho Web Push nhắc lịch thi (mục 4).
// Nội dung đẩy chỉ có tên môn + giờ thi (xem server/push.mjs). Bấm vào thông
// báo sẽ mở đúng buổi thi. Khi người dùng đã đăng xuất, service worker tự hủy
// đăng ký của thiết bị này để không nhận nhắc nữa.
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { /* payload không phải JSON: bỏ qua */ }
  e.waitUntil((async () => {
    try {
      const r = await fetch('/api/me', { method: 'POST', headers: { 'X-EduMax': '1' }, body: '{}', credentials: 'same-origin' });
      if (!r.ok) { const s = await self.registration.pushManager.getSubscription(); if (s) await s.unsubscribe(); return; }
    } catch { /* không có mạng: vẫn hiện thông báo đã nhận */ }
    await self.registration.showNotification(d.title || 'Lịch thi EduMax', {
      body: d.body || '',
      icon: '/logo.png',
      badge: '/logo.png',
      tag: d.tag || 'sched',
      renotify: false,
      data: { url: d.url || '/#/lich-thi' },
    });
  })());
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || '/#/lich-thi';
  e.waitUntil((async () => {
    const all = await clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) { if (new URL(c.url).origin === self.location.origin) { await c.focus(); await c.navigate(url); return; } }
    await clients.openWindow(url);
  })());
});
