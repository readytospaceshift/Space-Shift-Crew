/* Firebase Cloud Messaging service worker for Space Shift Crew.
   Served from the app root on GitHub Pages (/Space-Shift-Crew/), so its
   scope covers the whole app. Shows background push notifications and
   focuses/opens the app when one is tapped. */
importScripts("https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging-compat.js");

firebase.initializeApp({
  apiKey: "AIzaSyBRCn2AjSQt53BUZjOpY4Us70-NmlB-tZY",
  authDomain: "space-shift-crew.firebaseapp.com",
  projectId: "space-shift-crew",
  storageBucket: "space-shift-crew.firebasestorage.app",
  messagingSenderId: "890735691721",
  appId: "1:890735691721:web:7e4be0cb15b7bc8d084a18",
  measurementId: "G-X3Z8NW9M8G"
});

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

const messaging = firebase.messaging();

messaging.onBackgroundMessage(function (payload) {
  // The Cloud Function sends a data-only payload, so this handler is the one
  // and only display path. Title/body arrive in payload.data (fall back to a
  // notification payload for any message sent by an older function version).
  const data = (payload && payload.data) || {};
  const title = data.title || (payload && payload.notification && payload.notification.title) || "Space Shift Crew";
  const body = data.body || (payload && payload.notification && payload.notification.body) || "";
  const options = {
    body: body,
    data: data,
    icon: "/Space-Shift-Crew/icon-192.png",
    badge: "/Space-Shift-Crew/icon-192.png",
    // Tag with the notification's id so a duplicate delivery replaces the
    // existing alert instead of posting a second identical one.
    tag: data.notificationId || undefined,
    vibrate: [200, 100, 200]
  };
  return self.registration.showNotification(title, options);
});

self.addEventListener("notificationclick", function (event) {
  event.notification.close();
  const appUrl = "https://readytospaceshift.github.io/Space-Shift-Crew/";
  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (clientList) {
      for (const client of clientList) {
        if (client.url === appUrl || client.url.indexOf("/Space-Shift-Crew/") !== -1) {
          return client.focus();
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(appUrl);
      }
    })
  );
});
