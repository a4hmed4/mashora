import { useCallback, useState } from "react";
import { Pressable, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { api, ApiError } from "@/api/client";
import { Card, EmptyState, ErrorNotice, Screen, Text, TopBar } from "@/components/ui";
import type { LawyerService } from "@/types/api";
import { colors, radii, spacing } from "@/theme";

export default function PublicServicesScreen() {
  const [services, setServices] = useState<LawyerService[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    try { setError(""); setServices((await api.services.list()).results); }
    catch (caught) { setError(caught instanceof ApiError ? caught.message : "تعذر تحميل الخدمات."); }
    finally { setLoading(false); }
  }, []);
  useFocusEffect(useCallback(() => { void load(); }, [load]));
  return <Screen>
    <TopBar title="خدمات المحامين" subtitle="اختر الخدمة المناسبة لاستشارتك" />
    {error ? <ErrorNotice message={error} /> : null}
    {loading ? <Text color={colors.muted}>جارٍ تحميل الخدمات…</Text> : null}
    {!loading && !error && services.length === 0 ? <EmptyState title="لا توجد خدمات منشورة بعد" hint="ستظهر هنا خدمات المحامين المعتمدين." /> : null}
    {services.map((service) => <Pressable key={service.id} onPress={() => router.push({ pathname: "/services/[id]", params: { id: String(service.id) } })}>
      <View style={{ backgroundColor: service.backgroundColor, borderRadius: radii.lg, padding: spacing.lg, gap: spacing.sm }}>
        <Text size={12} color="#E6ECF3">{service.specialty.replaceAll("_", " ")}</Text>
        <Text size={20} color={colors.surface} weight="bold">{service.title}</Text>
        <Text size={13} color="#F1F4F7" numberOfLines={2}>{service.details}</Text>
        <View style={{ borderTopWidth: 1, borderTopColor: "#FFFFFF45", paddingTop: spacing.sm, flexDirection: "row", justifyContent: "space-between" }}>
          <Text size={12} color={colors.surface}>{service.lawyerName} · {service.officeName ? `مكتب ${service.officeName}` : "محامٍ حر"}</Text>
          <Text size={12} color={colors.gold} weight="bold">عرض التفاصيل ←</Text>
        </View>
        {service.lawyerVerified ? <Text size={11} color="#E5F4EA">✓ محامٍ موثّق · ★ {Number(service.lawyerRatingAvg).toFixed(1)}</Text> : null}
      </View>
    </Pressable>)}
    <Card><Text size={12} color={colors.muted}>الخدمة تعرض نطاق العمل المتوقع. يرسل العميل طلبًا للمحامي، ويحدد المحامي الأتعاب قبل بدء الدفع.</Text></Card>
  </Screen>;
}
