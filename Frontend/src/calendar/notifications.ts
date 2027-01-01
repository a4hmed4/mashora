import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import type { LawyerCalendarEvent } from "@/types/api";

export async function scheduleCalendarReminder(event: LawyerCalendarEvent): Promise<string | null> {
  if (Platform.OS === "web") return null;
  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync("mashora-calendar", {
      name: "تذكيرات التقويم",
      importance: Notifications.AndroidImportance.HIGH,
      sound: "default",
      vibrationPattern: [0, 500, 250, 500],
      enableVibrate: true,
    });
  }
  const permissions = await Notifications.getPermissionsAsync();
  const result = permissions.status === "granted" ? permissions : await Notifications.requestPermissionsAsync();
  if (result.status !== "granted") return null;
  const start = new Date(event.startAt).getTime();
  const reminderAt = new Date(start - event.reminderMinutes * 60_000);
  if (reminderAt.getTime() <= Date.now()) return null;
  return Notifications.scheduleNotificationAsync({
    content: {
      title: "تذكير بموعد",
      body: event.title,
      sound: "default",
      data: { calendarEventId: String(event.id), calendarTitle: event.title, calendarStart: event.startAt },
      ...(Platform.OS === "android" ? { channelId: "mashora-calendar" } : {}),
    },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: reminderAt },
  });
}

export async function cancelCalendarReminder(notificationId?: string | null): Promise<void> {
  if (notificationId) await Notifications.cancelScheduledNotificationAsync(notificationId);
}
