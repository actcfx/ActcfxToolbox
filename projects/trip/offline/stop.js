// 緊急停用用的 Service Worker：建置時設定 TRIP_OFFLINE=off，就用這個檔案取代 /trip/sw.js。
// 瀏覽器檢查更新時會安裝它，它會刪除存下來的網頁程式並解除註冊。旅程資料不受影響。
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) =>
    e.waitUntil(
        (async () => {
            for (const name of await caches.keys()) if (name.startsWith("trip-app:")) await caches.delete(name);
            await self.registration.unregister();
        })(),
    ),
);
