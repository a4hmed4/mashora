import { router, useLocalSearchParams } from "expo-router";
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Alert, Pressable, View } from "react-native";
import { BackButton, Button, Card, EmptyState, ErrorNotice, Field, Screen, StatusPill, Text, TopBar } from "@/components/ui";
import { api, ApiError, cursorFromNext } from "@/api/client";
import { consultationNumber, formatDate, formatEGP } from "@/format";
import type { Consultation, Specialty } from "@/types/api";
import { colors } from "@/theme";

export default function AdminConsultationsScreen() {
  const params = useLocalSearchParams<{ status?: "stuck" | "unpaid" }>();
  const initialStatus = Array.isArray(params.status) ? params.status[0] : params.status;
  const [status, setStatus] = useState(initialStatus || "");
  const [specialty, setSpecialty] = useState<Specialty | undefined>();
  const [search, setSearch] = useState("");
  const [results, setResults] = useState<Consultation[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      setError("");
      const page = await api.admin.consultations(status || undefined, undefined, specialty, search || undefined);
      setResults(page.results);
      setNext(page.next);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "تعذر تحميل الاستشارات.");
    } finally {
      setLoading(false);
    }
  }, [status, specialty, search]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  return (
    <Screen>
      <TopBar title={status === "unpaid" ? "استشارات غير مدفوعة" : status === "stuck" ? "استشارات متعثرة" : "كل الاستشارات"} subtitle="قائمة إدارية خاصة" trailing={<BackButton fallback="/admin" />} />
      {error ? <ErrorNotice message={error} /> : null}
      <Card><Text weight="bold">فلترة الاستشارات</Text><Field label="بحث بالعنوان أو الرقم" value={search} onChangeText={setSearch} onSubmitEditing={() => void load()} /><View style={{ flexDirection: "row", flexWrap: "wrap", gap: 7 }}>{["", "AVAILABLE", "AWAITING_PAYMENT", "ACTIVE", "COMPLETED", "CANCELLED", "stuck", "unpaid"].map((item) => <Pressable key={item || "all"} onPress={() => setStatus(item)} style={{ padding: 8, borderRadius: 16, backgroundColor: status === item ? colors.navy : colors.canvas }}><Text size={11} color={status === item ? colors.surface : colors.ink}>{item === "" ? "الكل" : item === "AVAILABLE" ? "متاحة" : item === "AWAITING_PAYMENT" ? "بانتظار الدفع" : item === "ACTIVE" ? "نشطة" : item === "COMPLETED" ? "مكتملة" : item === "CANCELLED" ? "ملغاة" : item === "stuck" ? "متعثر" : "غير مدفوعة"}</Text></Pressable>)}</View><View style={{ flexDirection: "row", flexWrap: "wrap", gap: 7 }}>{[undefined, "CRIMINAL", "CIVIL", "FAMILY", "COMMERCIAL", "REAL_ESTATE", "LABOR"].map((item) => <Pressable key={item || "all-specialty"} onPress={() => setSpecialty(item as Specialty | undefined)} style={{ padding: 8, borderRadius: 16, backgroundColor: specialty === item ? colors.goldSoft : colors.surface, borderWidth: 1, borderColor: colors.border }}><Text size={11}>{item ? item.replaceAll("_", " ") : "كل التخصصات"}</Text></Pressable>)}</View><Button title="تطبيق الفلتر" variant="outline" onPress={() => void load()} /></Card>
      {!results.length && !loading ? <EmptyState title="لا توجد استشارات في هذه القائمة" /> : null}
      {results.map((consultation) => (
        <Card key={consultation.id}>
          <Text size={12} weight="bold" color={colors.gold}>{consultationNumber(consultation.publicNumber)}</Text>
          <Text weight="bold">{consultation.title}</Text>
          <StatusPill status={consultation.status} />
          <Text size={12} color={colors.muted}>{consultation.clientName} · {consultation.lawyerName || "لم يعين محامٍ"}</Text>
          <Text size={12} color={colors.muted}>{formatDate(consultation.createdAt)} · {formatEGP(consultation.price)}</Text>
          <Button title="عرض التفاصيل" variant="outline" onPress={() => router.push({ pathname: "/consultations/[id]", params: { id: consultation.id } })} />
          <Button title="طلب تعديل من العميل" variant="secondary" onPress={() => Alert.alert("طلب تعديل", "اختر سبب طلب التعديل", [{ text: "رجوع", style: "cancel" }, { text: "استكمال البيانات", onPress: () => void api.admin.consultationAction(consultation.id, "request_edit", "يرجى استكمال بيانات الاستشارة والمستندات المطلوبة").then(load).catch((e) => setError(e instanceof ApiError ? e.message : "تعذر تنفيذ الطلب.")) }, { text: "توضيح الوصف", onPress: () => void api.admin.consultationAction(consultation.id, "request_edit", "يرجى توضيح وصف القضية والطلب المطلوب").then(load).catch((e) => setError(e instanceof ApiError ? e.message : "تعذر تنفيذ الطلب.")) }])} />
          <Button title="حذف الاستشارة" variant="outline" onPress={() => Alert.alert("حذف الاستشارة", "سيتم إلغاؤها وإخفاؤها كاستشارة فعالة.", [{ text: "رجوع", style: "cancel" }, { text: "حذف", style: "destructive", onPress: () => void api.admin.consultationAction(consultation.id, "delete", "تم حذف الاستشارة بواسطة الإدارة").then(load).catch((e) => setError(e instanceof ApiError ? e.message : "تعذر حذف الاستشارة.")) }])} />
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
