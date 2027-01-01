import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { useAuth } from "@/auth/AuthProvider";
import { api, ApiError, cursorFromNext } from "@/api/client";
import { ConsultationCard } from "@/components/consultation-card";
import { Button, EmptyState, ErrorNotice, Screen, Text, TopBar } from "@/components/ui";
import type { Consultation, ConsultationStatus } from "@/types/api";
import { colors, radii } from "@/theme";

const statusOptions: { value: ConsultationStatus | undefined; label: string }[] = [
  { value: undefined, label: "الكل" },
  { value: "AVAILABLE", label: "متاحة" },
  { value: "LOCKED", label: "محجوزة" },
  { value: "AWAITING_PAYMENT", label: "بانتظار الدفع" },
  { value: "ACTIVE", label: "نشطة" },
  { value: "COMPLETED", label: "مكتملة" },
  { value: "EXPIRED", label: "منتهية" },
  { value: "CANCELLED", label: "ملغاة" },
];

export default function ConsultationsScreen() {
  const { user } = useAuth();
  const [status, setStatus] = useState<ConsultationStatus | undefined>();
  const [results, setResults] = useState<Consultation[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [unreadByConsultation, setUnreadByConsultation] = useState<Record<string, number>>({});
  const isLawyer = user?.role === "LAWYER";

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError("");
    try {
      const page = isLawyer
        ? await api.consultations.lawyerMine(status)
        : await api.consultations.mine(status);
      setResults(page.results);
      setNext(page.next);
      const unread = await api.chat.unread().catch(() => ({ total: 0, consultations: [] }));
      setUnreadByConsultation(Object.fromEntries(unread.consultations.map((item) => [item.consultationId, item.unreadCount])));
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "تعذر تحميل الاستشارات.");
    } finally {
      setLoading(false);
    }
  }, [isLawyer, status, user]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const loadMore = async () => {
    const cursor = cursorFromNext(next);
    if (!cursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const page = isLawyer
        ? await api.consultations.lawyerMine(status, cursor)
        : await api.consultations.mine(status, cursor);
      setResults((previous) => [...previous, ...page.results]);
      setNext(page.next);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "تعذر تحميل المزيد.");
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <Screen>
      <TopBar title="استشاراتي" subtitle={isLawyer ? "الطلبات التي قبلتها" : "كل طلباتك القانونية"} />
      {!isLawyer ? <Button title="＋ إضافة استشارة جديدة" onPress={() => router.push("/consultations/new")} /> : null}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
        {statusOptions.map((option) => (
          <Button
            key={option.label}
            title={option.label}
            variant={status === option.value ? "primary" : "outline"}
            onPress={() => setStatus(option.value)}
            style={styles.filterButton}
          />
        ))}
      </ScrollView>
      {error ? <ErrorNotice message={error} /> : null}
      {!results.length && !loading ? (
        <EmptyState title="لا توجد استشارات في هذا التصنيف" hint="يمكنك تغيير الحالة أو العودة لاحقاً." />
      ) : null}
      {results.map((consultation) => (
        <ConsultationCard
          key={consultation.id}
          consultation={consultation}
          unreadCount={unreadByConsultation[consultation.id] ?? 0}
          onPress={() => router.push({ pathname: "/consultations/[id]", params: { id: consultation.id } })}
        />
      ))}
      {loading ? <Text color={colors.muted}>جارٍ تحميل الاستشارات…</Text> : null}
      {next ? <Button title="تحميل المزيد" variant="outline" loading={loadingMore} onPress={loadMore} /> : null}
      {!isLawyer && <View style={{ height: 2 }} />}
    </Screen>
  );
}

const styles = StyleSheet.create({
  filters: { flexDirection: "row", gap: 8, paddingVertical: 2 },
  filterButton: { minHeight: 40, paddingVertical: 6, paddingHorizontal: 13, borderRadius: radii.pill },
});
