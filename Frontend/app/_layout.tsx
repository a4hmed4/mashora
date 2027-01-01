import "@/i18n/rtl";
import { Stack } from "expo-router";
import { useEffect, useState } from "react";
import * as Notifications from "expo-notifications";
import { router } from "expo-router";
import { StatusBar } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { AuthProvider, IdleActivityCapture } from "@/auth/AuthProvider";
import { NotificationSync } from "@/notifications/NotificationSync";
import { VerificationBanner } from "@/components/verification-banner";
import { colors } from "@/theme";
import Constants from "expo-constants";
import { OfflineBanner } from "@/components/offline-banner";
import { CalendarReminderOverlay, type CalendarReminder } from "@/components/calendar-reminder-overlay";

if (Constants.appOwnership !== "expo") {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: true,
    }),
  });
}

export default function RootLayout() {
  const [calendarReminder, setCalendarReminder] = useState<CalendarReminder | null>(null);
  useEffect(() => {
    const receivedSubscription = Notifications.addNotificationReceivedListener((notification) => {
      const data = notification.request.content.data ?? {};
      if (typeof data.calendarEventId === "string") {
        setCalendarReminder({ title: typeof data.calendarTitle === "string" ? data.calendarTitle : "موعد محفوظ", body: "حان وقت تذكيرك بالموعد.", start: typeof data.calendarStart === "string" ? data.calendarStart : undefined });
      }
    });
    const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
      const data = response.notification.request.content.data ?? {};
      if (typeof data.calendarEventId === "string") {
        router.push("/(tabs)/calendar");
      } else if (typeof data.consultationId === "string") {
        router.push({ pathname: "/consultations/[id]", params: { id: data.consultationId } });
      } else {
        router.push("/notifications");
      }
    });
    return () => { receivedSubscription.remove(); subscription.remove(); };
  }, []);

  return (
    <SafeAreaProvider>
      <AuthProvider>
        <OfflineBanner />
        <NotificationSync />
        <CalendarReminderOverlay reminder={calendarReminder} onClose={() => setCalendarReminder(null)} />
        <StatusBar barStyle="dark-content" />
        <IdleActivityCapture>
        <VerificationBanner />
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.canvas } }}>
          <Stack.Screen name="index" />
          <Stack.Screen name="onboarding" />
          <Stack.Screen name="auth/index" />
          <Stack.Screen name="auth/verify" />
          <Stack.Screen name="auth/register" />
          <Stack.Screen name="auth/register-basic" />
          <Stack.Screen name="auth/pending" />
          <Stack.Screen name="account/verification" />
          <Stack.Screen name="account/documents" />
          <Stack.Screen name="account/payout-details" />
          <Stack.Screen name="account/terms" />
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="consultations/new" />
          <Stack.Screen name="consultations/[id]" />
          <Stack.Screen name="chat/[id]" options={{ presentation: "card" }} />
          <Stack.Screen name="admin/index" />
          <Stack.Screen name="admin/system-health" />
          <Stack.Screen name="admin/accounts" />
          <Stack.Screen name="admin/consultations" />
          <Stack.Screen name="admin/payments" />
          <Stack.Screen name="admin/payments/[id]" />
          <Stack.Screen name="admin/finance" />
          <Stack.Screen name="admin/verifications" />
          <Stack.Screen name="admin/services" />
          <Stack.Screen name="lawyer/feed" />
          <Stack.Screen name="lawyer/earnings" />
          <Stack.Screen name="lawyer/services" />
          <Stack.Screen name="services/index" />
          <Stack.Screen name="services/[id]" />
          <Stack.Screen name="law-office/index" />
          <Stack.Screen name="law-office/services" />
          <Stack.Screen name="law-office/earnings" />
          <Stack.Screen name="law-office/lawyer/[id]" />
          <Stack.Screen name="notifications" />
        </Stack>
        </IdleActivityCapture>
      </AuthProvider>
    </SafeAreaProvider>
  );
}
