import { useCallback, useState } from "react";
import { Pressable, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { api, ApiError } from "@/api/client";
import { Card, EmptyState, ErrorNotice, Screen, Text, TopBar } from "@/components/ui";
import type { LawyerService, Specialty } from "@/types/api";
import { colors, radii, spacing } from "@/theme";
import { useAuth } from "@/auth/AuthProvider";

export default function PublicServicesScreen() {
  const { user } = useAuth();
  const [services, setServices] = useState<LawyerService[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [specialty, setSpecialty] = useState<Specialty | undefined>();
  const [provider, setProvider] = useState<"LAWYER" | "OFFICE" | undefined>();
  const load = useCallback(async () => {
    if (!user?.isVerified) {
      setServices([]);
      setLoading(false);
      return;
    }
    try { setError(""); setServices((await api.services.list(specialty, undefined, provider)).results); }
    catch (caught) { setError(caught instanceof ApiError ? caught.message : "تعذر تحميل الخدمات."); }
    finally { setLoading(false); }
  }, [specialty, provider, user?.isVerified]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));
  if (!user?.isVerified) return <Screen>
    <TopBar title="خدمات المحامين" />
    <EmptyState title="أكمل توثيق حسابك أولًا" hint="ستظهر الخدمات والاستشارات بعد اعتماد الحساب." />
  </Screen>;
  return <Screen>
    <TopBar title="خدمات المحامين" subtitle="اختر الخدمة المناسبة لاستشارتك" />
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
      {[undefined, "LAWYER", "OFFICE"].map((item) => <Pressable key={item ?? "all"} onPress={() => setProvider(item as "LAWYER" | "OFFICE" | undefined)} style={{ padding: 9, borderRadius: 18, backgroundColor: provider === item ? colors.navy : colors.canvas }}><Text size={12} color={provider === item ? colors.surface : colors.ink}>{item === "LAWYER" ? "محامي" : item === "OFFICE" ? "مكتب" : "الكل"}</Text></Pressable>)}
    </View>
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
      {[undefined, "CRIMINAL", "CIVIL", "FAMILY", "COMMERCIAL", "REAL_ESTATE", "LABOR"].map((item) => <Pressable key={item ?? "all-specialties"} onPress={() => setSpecialty(item as Specialty | undefined)} style={{ padding: 8, borderRadius: 18, backgroundColor: specialty === item ? colors.goldSoft : colors.surface, borderWidth: 1, borderColor: colors.border }}><Text size={11}>{item ? item.replaceAll("_", " ") : "كل أنواع القضايا"}</Text></Pressable>)}
    </View>
    {error ? <ErrorNotice message={error} /> : null}
    {loading ? <Text color={colors.muted}>جارٍ تحميل الخدمات…</Text> : null}
    {!loading && !error && services.length === 0 ? <EmptyState title="لا يوجد خدمات" hint="ستظهر هنا خدمات المحامين المعتمدين." /> : null}
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>
    {services.map((service) => <Pressable key={service.id} style={{ width: "31.5%" }} onPress={() => router.push({ pathname: "/services/[id]", params: { id: String(Number(service.id)) } })}>
      <View style={{ backgroundColor: service.backgroundColor, borderRadius: radii.md, padding: spacing.sm, gap: 5, minHeight: 150 }}>
        <Text size={12} color="#E6ECF3">{service.specialty.replaceAll("_", " ")}</Text>
        <Text size={14} color={colors.surface} weight="bold" numberOfLines={2}>{service.title}</Text>
        <Text size={10} color="#F1F4F7">اضغط للتفاصيل</Text>
        <View style={{ borderTopWidth: 1, borderTopColor: "#FFFFFF45", paddingTop: spacing.sm, flexDirection: "row", justifyContent: "space-between" }}>
          <Text size={10} color={colors.surface} numberOfLines={1}>{service.lawyerName}</Text>
        </View>
        {service.lawyerVerified ? <Text size={9} color="#E5F4EA">✓ موثّق · ★ {Number(service.lawyerRatingAvg).toFixed(1)}</Text> : null}
      </View>
    </Pressable>)}
    </View>
    <Card><Text size={12} color={colors.muted}>الخدمة تعرض نطاق العمل المتوقع. يرسل العميل طلبًا للمحامي، ويحدد المحامي الأتعاب قبل بدء الدفع.</Text></Card>
  </Screen>;
}
