import { useCallback, useEffect, useState } from "react";
import { router } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";
import { api, ApiError, cursorFromNext } from "@/api/client";
import { useAuth } from "@/auth/AuthProvider";
import { BackButton, Button, Card, EmptyState, ErrorNotice, Screen, Text, TopBar } from "@/components/ui";
import { formatDateTime } from "@/format";
import type { Notification } from "@/types/api";
import { colors } from "@/theme";

export default function NotificationsScreen() {
  const { user } = useAuth();
  const [items, setItems] = useState<Notification[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [moreLoading, setMoreLoading] = useState(false);

  const load = useCallback(async () => {
    if (!user) return;
    setError("");
    try {
      const page = await api.notifications.list();
      setItems(page.results);
      setNext(page.next);
      await api.notifications.readAll();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "تعذر تحميل الإشعارات.");
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => { void load(); }, [load]);

  const loadMore = async () => {
    const cursor = cursorFromNext(next);
    if (!cursor) return;
    setMoreLoading(true);
    try {
      const page = await api.notifications.list(cursor);
      setItems((current) => [...current, ...page.results]);
      setNext(page.next);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "تعذر تحميل المزيد.");
    } finally {
      setMoreLoading(false);
    }
  };

  return (
    <Screen>
      <TopBar title="الإشعارات" subtitle="آخر التحديثات المتعلقة باستشاراتك" trailing={<BackButton fallback="/(tabs)" />} />
      {error ? <ErrorNotice message={error} /> : null}
      {error ? <Button title="إعادة المحاولة" variant="outline" onPress={() => { setLoading(true); void load(); }} /> : null}
      {!items.length && !loading ? <EmptyState title="لا توجد إشعارات جديدة" hint="سنخبرك هنا عند وصول تحديث مهم." /> : null}
      {items.map((item) => (
        <Card key={item.id}>
          <View style={styles.notificationTop}>
            <View style={styles.mark}><Text color={colors.navy} weight="bold">م</Text></View>
            <Text size={12} color={colors.muted}>{formatDateTime(item.createdAt)}</Text>
          </View>
          <Text size={15} weight="bold">{item.title}</Text>
          <Text size={13} color={colors.muted}>{item.body}</Text>
          {typeof item.data.consultationId === "string" ? (
            <Pressable onPress={() => router.push({ pathname: "/consultations/[id]", params: { id: item.data.consultationId as string } })}>
              <Text size={13} color={colors.gold} weight="bold">عرض الاستشارة ←</Text>
            </Pressable>
          ) : null}
        </Card>
      ))}
      {loading ? <Text color={colors.muted}>جارٍ التحميل…</Text> : null}
      {next ? <Button title="تحميل المزيد" variant="outline" loading={moreLoading} onPress={loadMore} /> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  notificationTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  mark: { width: 34, height: 34, borderRadius: 12, backgroundColor: colors.goldSoft, alignItems: "center", justifyContent: "center" },
});
