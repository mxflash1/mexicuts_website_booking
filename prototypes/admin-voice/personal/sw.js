self.addEventListener("push", (e) =>
  e.waitUntil(
    self.registration.showNotification("Jarvis", {
      body: e.data.json().body,
      icon: "./icon.png",
    }),
  ),
);
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(clients.openWindow("/jarvis/"));
});
