self.addEventListener("push", (event) => {
  if (!event.data) return;
  let message;
  try {
    message = event.data.json();
  } catch {
    return;
  }
  if (typeof message.title !== "string" || typeof message.body !== "string") return;
  event.waitUntil(self.registration.showNotification(message.title, {
    body: message.body,
    icon: "/app-icons/grahita-192.png",
    data: { path: message.path },
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const target = new URL(event.notification.data?.path || "/", self.location.origin);
    if (target.origin !== self.location.origin) return;
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const window = windows.find((client) => new URL(client.url).origin === target.origin);
    if (window) {
      await window.navigate(target.href);
      await window.focus();
    } else {
      await self.clients.openWindow(target.href);
    }
  })());
});
