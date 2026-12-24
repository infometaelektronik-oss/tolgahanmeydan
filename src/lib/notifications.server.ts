import { loadStore, saveStore } from "../db/native-db.ts";

/** Records an internal administrator notification in native store.notifications */
export function recordSystemNotification(title: string, message: string): void {
  const store = loadStore();
  if (!Array.isArray(store.notifications)) store.notifications = [];
  store.notifications.unshift({
    id: `notif-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title,
    message,
    type: "system",
    read: false,
    created_at: new Date().toISOString(),
  });
  if (store.notifications.length > 100) {
    store.notifications = store.notifications.slice(0, 100);
  }
  saveStore(store);
}
