import { router, useLocalSearchParams } from "expo-router";
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable } from "react-native";
import { BackButton, Button, Card, EmptyState, ErrorNotice, Screen, StatusPill, Text, TopBar } from "@/components/ui";
import { api, ApiError, cursorFromNext } from "@/api/client";
import { consultationNumber, formatDate, formatEGP } from "@/format";
import type { Consultation } from "@/types/api";
import { colors } from "@/theme";

export default function AdminConsultationsScreen() {
  const params = useLocalSearchParams<{ status?: "stuck" | "unpaid" }>();
  const status = Array.isArray(params.status) ? params.status[0] : params.status;
  const [results, setResults] = useState<Consultation[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      setError("");
      const page = await api.admin.consultations(status);
      setResults(page.results);
      setNext(page.next);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "تعذر تحميل الاستشارات.");
    } finally {
      setLoading(false);
    }
  }, [status]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  return (
    <Screen>
      <TopBar title={status === "unpaid" ? "استشارات غير مدفوعة" : status === "stuck" ? "استشارات متعثرة" : "كل الاستشارات"} subtitle="قائمة إدارية خاصة" trailing={<BackButton fallback="/admin" />} />
      {error ? <ErrorNotice message={error} /> : null}
      {!results.length && !loading ? <EmptyState title="لا توجد استشارات في هذه القائمة" /> : null}
      {results.map((consultation) => (
        <Card key={consultation.id}>
          <Text size={12} weight="bold" color={colors.gold}>{consultationNumber(consultation.publicNumber)}</Text>
          <Text weight="bold">{consultation.title}</Text>
          <StatusPill status={consultation.status} />
          <Text size={12} color={colors.muted}>{consultation.clientName} · {consultation.lawyerName || "لم يعين محامٍ"}</Text>
          <Text size={12} color={colors.muted}>{formatDate(consultation.createdAt)} · {formatEGP(consultation.price)}</Text>
          <Button title="عرض التفاصيل" variant="outline" onPress={() => router.push({ pathname: "/consultations/[id]", params: { id: consultation.id } })} />
        </Card>
      ))}
      {loading ? <Text color={colors.muted}>جارٍ التحميل…</Text> : null}
      {next ? <Button title="تحميل المزيد" variant="outline" onPress={async () => {
        const cursor = cursorFromNext(next);
        if (!cursor) return;
        const page = await api.admin.consultations(status, cursor);
        setResults((current) => [...current, ...page.results]);
        setNext(page.next);
      }} /> : null}
    </Screen>
  );
}
