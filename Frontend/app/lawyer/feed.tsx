import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { api, ApiError, cursorFromNext } from "@/api/client";
import { LawyerFeedCard } from "@/components/lawyer-feed-card";
import { BackButton, Button, EmptyState, ErrorNotice, Screen, Text, TopBar } from "@/components/ui";
import type { LawyerFeedItem } from "@/types/api";
import type { Specialty } from "@/types/api";
import { colors, radii, spacing } from "@/theme";
import { useAuth } from "@/auth/AuthProvider";

const specialties: (Specialty | undefined)[] = [undefined, "CRIMINAL", "CIVIL", "FAMILY", "COMMERCIAL", "REAL_ESTATE", "LABOR"];
const labels: Record<Specialty, string> = {
  CRIMINAL: "الجنائي", CIVIL: "المدني", FAMILY: "الأحوال الشخصية",
  COMMERCIAL: "الشركات والتجاري", REAL_ESTATE: "العقاري", LABOR: "العمالي",
};

export default function LawyerFeedScreen() {
  const { user } = useAuth();
  const [results, setResults] = useState<LawyerFeedItem[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [specialty, setSpecialty] = useState<Specialty | undefined>();

  const load = useCallback(async () => {
    if (!user?.isVerified) {
      setResults([]);
      setNext(null);
      setLoading(false);
      return;
    }
    try {
      setError("");
      const page = await api.consultations.feed(specialty);
      setResults(page.results);
      setNext(page.next);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "تعذر تحميل الطلبات.");
    } finally {
      setLoading(false);
    }
  }, [specialty, user?.isVerified]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const loadMore = async () => {
    if (!user?.isVerified) return;
    const cursor = cursorFromNext(next);
    if (!cursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const page = await api.consultations.feed(specialty, cursor);
      setResults((current) => [...current, ...page.results]);
      setNext(page.next);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "تعذر تحميل المزيد.");
    } finally {
      setLoadingMore(false);
    }
  };

  if (!user?.isVerified) return <Screen>
    <TopBar title="طلبات المحامين" trailing={<BackButton fallback="/(tabs)" />} />
    <EmptyState title="أكمل توثيق حسابك" hint="يمكنك رفع مستندات التوثيق من صفحة حسابي." />
    <Button title="إكمال البيانات" onPress={() => router.push("/account/verification")} />
  </Screen>;

  return (
    <Screen>
      <TopBar title="طلبات المحامين" subtitle="استشارات متاحة بحسب تخصصك" trailing={<BackButton fallback="/(tabs)" />} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
        {specialties.map((item) => (
          <Pressable
            key={item ?? "ALL"}
            onPress={() => setSpecialty(item)}
            style={[styles.filter, specialty === item && styles.selectedFilter]}
          >
            <Text size={12} weight="bold" color={specialty === item ? colors.surface : colors.ink}>
              {item ? labels[item] : "الكل"}
            </Text>
          </Pressable>
        ))}
      </ScrollView>
      {error ? <ErrorNotice message={error} /> : null}
      {!results.length && !loading ? <EmptyState title="لا توجد طلبات جديدة" hint="ستظهر هنا الطلبات التي تطابق تخصصاتك." /> : null}
      {results.map((item) => (
        <LawyerFeedCard
          key={item.id}
          item={item}
          onAccepted={() => {
            setResults((current) => current.filter((entry) => entry.id !== item.id));
            router.push({ pathname: "/consultations/[id]", params: { id: item.id } });
          }}
        />
      ))}
      {loading ? <Text color={colors.muted}>جارٍ تحميل الطلبات…</Text> : null}
      {next ? <Button title="تحميل المزيد" variant="outline" loading={loadingMore} onPress={loadMore} /> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  filters: { flexDirection: "row", gap: 8, paddingVertical: 3 },
  filter: { borderWidth: 1, borderColor: colors.border, borderRadius: radii.pill, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: colors.surface },
  selectedFilter: { backgroundColor: colors.navy, borderColor: colors.navy },
});
