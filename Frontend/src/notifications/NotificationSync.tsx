import { useEffect } from "react";
import { Platform } from "react-native";
import * as Notifications from "expo-notifications";
import Constants from "expo-constants";
import { api, registerForPushNotifications } from "@/api/client";
import { useAuth } from "@/auth/AuthProvider";

export function NotificationSync() {
  const { user } = useAuth();
  useEffect(() => {
    if (!user) return;
    if (Constants.appOwnership === "expo") return;
    let live = true;
    let initialized = false;
    const seen = new Set<number>();

    // Register every signed-in account type for this device, rather than only
    // enabling notifications from a role-specific profile screen.
    void registerForPushNotifications().catch(() => undefined);

    const poll = async () => {
      if (!live) return;
      try {
        const permission = Platform.OS === "web"
          ? ("Notification" in globalThis && globalThis.Notification.permission === "granted")
          : (await Notifications.getPermissionsAsync()).status === "granted";
        if (!permission) return;
        const page = await api.notifications.list();
        if (!live) return;
        const fresh = page.results.filter((item) => !seen.has(item.id));
        if (!initialized) {
          for (const item of fresh) seen.add(item.id);
          initialized = true;
          return;
        }
        for (const item of fresh.reverse()) {
          seen.add(item.id);
          if (Platform.OS === "web") {
            const notification = new globalThis.Notification(item.title, { body: item.body, data: item.data });
            notification.onclick = () => {
              window.focus();
              const consultationId = item.data.consultationId;
              window.location.href = typeof consultationId === "string" ? `/consultations/${consultationId}` : "/notifications";
            };
          } else {
            await Notifications.scheduleNotificationAsync({
              content: { title: item.title, body: item.body, data: item.data, sound: "default" },
              trigger: null,
            });
          }
        }
      } catch {
        // Polling is best effort; notification list remains available in the inbox.
      }
    };
    void poll();
    const timer = setInterval(() => void poll(), 30000);
    return () => { live = false; clearInterval(timer); };
  }, [user?.id]);
  return null;
}
