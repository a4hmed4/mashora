import { useCallback, useState } from "react";
import { Pressable, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { api, ApiError } from "@/api/client";
import { Button, Card, EmptyState, ErrorNotice, Screen, Text, TopBar } from "@/components/ui";
import { formatEGP, formatNumber } from "@/format";
import type { LawOfficeDashboard as DashboardData } from "@/types/api";
import { colors, radii, spacing } from "@/theme";

export default function LawOfficeDashboard() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    setError("");
    try { setData(await api.lawOffice.dashboard()); }
    catch (caught) { setError(caught instanceof ApiError ? caught.message : "تعذر تحميل لوحة المكتب."); }
  }, []);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  return <Screen>
    <TopBar title={data?.officeName ?? "مكتب المحاماة"} subtitle="لوحة متابعة المكتب وفريق العمل" />
    <Button title="إقرار وشروط المكتب PDF" variant="outline" onPress={() => router.push("/account/terms")} />
    {error ? <ErrorNotice message={error} /> : null}
    {!data && !error ? <Text color={colors.muted}>جارٍ تحميل بيانات المكتب…</Text> : null}
    {data ? <>
      {!data.isActive || !data.isApproved ? <Card style={{ backgroundColor: colors.orangeSoft }}><Text weight="bold" color={colors.orange}>حساب المكتب بانتظار اعتماد الإدارة</Text><Text size={12} color={colors.muted}>أكمل توثيق بيانات المكتب لفتح جميع المزايا.</Text></Card> : null}
      <View style={styles.metrics}>
        <Metric label="المحامون" value={`${formatNumber(data.activeLawyers)} / ${formatNumber(data.lawyerCount)}`} />
        <Metric label="استشارات نشطة" value={formatNumber(data.activeConsultations)} />
        <Metric label="مكتملة" value={formatNumber(data.completedConsultations)} />
        <Metric label="تقييم المكتب" value={`★ ${Number(data.officeRatingAvg).toFixed(1)}`} />
      </View>
      <Card style={styles.modeCard}>
        <Text size={18} weight="bold">العمل من وضع المحامي</Text>
        <Text size={12} color={colors.muted}>اختر محاميًا معتمدًا لعرض الاستشارات المتاحة باسمه وقبولها، ثم متابعة المحادثات والاستشارات النشطة. ستظل جلسة الدخول وسجل الإجراءات باسم المكتب.</Text>
        {data.lawyers.filter((lawyer) => lawyer.isActive).length ? data.lawyers.filter((lawyer) => lawyer.isActive).map((lawyer) => <View key={lawyer.id} style={styles.modeRow}>
          <View style={{ flex: 1 }}><Text weight="bold">{lawyer.name}</Text><Text size={11} color={colors.muted}>★ {Number(lawyer.ratingAvg).toFixed(1)} · نشطة {lawyer.activeConsultations} · مكتملة {lawyer.completedConsultations}</Text></View>
          <Button title="فتح وضع المحامي" onPress={() => router.push({ pathname: "/law-office/lawyer/[id]", params: { id: lawyer.id, name: lawyer.name } })} />
        </View>) : <Text size={12} color={colors.orange}>لا يوجد محامٍ معتمد الآن. ستظهر خيارات التبديل بعد اعتماد الإدارة.</Text>}
      </Card>
      <Pressable onPress={() => router.push("/(tabs)/office-wallet")}>
        <Card style={styles.wallet}>
          <View style={{ flex: 1, gap: 4 }}><Text size={16} color={colors.surface} weight="bold">رصيد المكتب</Text><Text size={12} color="#D3DFEC">متاح للسحب · {formatEGP(data.withdrawableBalance)}</Text><Text size={12} color="#F7D99C">معلق بانتظار الاعتماد · {formatEGP(data.pendingBalance)}</Text></View>
          <Text size={24} color={colors.gold} weight="bold">←</Text>
        </Card>
      </Pressable>
      <Pressable onPress={() => router.push("/(tabs)/office-stats")}>
        <Card><View style={styles.sectionHead}><View><Text weight="bold">إحصائيات المكتب</Text><Text size={12} color={colors.muted}>الإيرادات والاستشارات وإنجاز الفريق</Text></View><Text color={colors.gold} weight="bold">التفاصيل ←</Text></View><View style={styles.statRow}><Text size={12} color={colors.muted}>المدفوع</Text><Text weight="bold">{formatEGP(data.grossPaid)}</Text><Text size={12} color={colors.muted}>· الخدمات</Text><Text weight="bold">{formatNumber(data.serviceCount)}</Text></View><MiniChart items={data.monthlyCompletions} /></Card>
      </Pressable>
      <View style={styles.sectionHead}><View><Text size={17} weight="bold">المحامون</Text><Text size={12} color={colors.muted}>حسابات المكتب وأداؤها</Text></View><Pressable onPress={() => router.push("/(tabs)/office-team")}><Text color={colors.gold} weight="bold">عرض الكل ({data.lawyerCount})</Text></Pressable></View>
      {data.lawyers.slice(0, 3).map((lawyer) => <Card key={lawyer.id}><View style={styles.sectionHead}><View><Text weight="bold">{lawyer.name}</Text><Text size={11} color={colors.muted}>{lawyer.phone ?? ""} · {lawyer.isActive ? "نشط" : "بانتظار التفعيل"}</Text></View><Text size={12} color={colors.gold} weight="bold">★ {Number(lawyer.ratingAvg).toFixed(1)}</Text></View><Text size={12} color={colors.muted}>مكتملة {lawyer.completedConsultations} · نشطة {lawyer.activeConsultations} · خدمات {lawyer.servicesCount}</Text></Card>)}
      {!data.lawyerCount ? <EmptyState title="أضف أول محامٍ إلى فريق المكتب" hint="ستظهر هنا استشارات المحامين وخدماتهم بعد انضمامهم." /> : null}
      <View style={styles.sectionHead}><View><Text size={17} weight="bold">خدمات الفريق</Text><Text size={12} color={colors.muted}>الخدمات المنشورة من محامي المكتب</Text></View></View>
      {data.services.map((service) => <Pressable key={service.id} onPress={() => router.push({ pathname: "/services/[id]", params: { id: String(service.id) } })}><Card style={{ ...styles.service, backgroundColor: service.backgroundColor }}><Text size={12} color="#E7EDF4">{service.lawyerName} · {service.officeName ?? "محامٍ"}</Text><Text size={17} color={colors.surface} weight="bold">{service.title}</Text><Text size={12} color="#EDF2F6" numberOfLines={2}>{service.details}</Text></Card></Pressable>)}
      {!data.services.length ? <Card><Text color={colors.muted}>ستظهر خدمات المحامين المنشورة هنا.</Text></Card> : null}
      <Button title="إدارة فريق المحامين" variant="outline" onPress={() => router.push("/(tabs)/office-team")} />
    </> : null}
  </Screen>;
}

function Metric({ label, value }: { label: string; value: string }) { return <Card style={styles.metric}><Text size={11} color={colors.muted}>{label}</Text><Text size={18} weight="bold" color={colors.navy}>{value}</Text></Card>; }
function MiniChart({ items }: { items: DashboardData["monthlyCompletions"] }) { const max = Math.max(1, ...items.map((item) => item.completed)); return <View style={styles.chart}>{items.map((item) => <View key={item.month} style={styles.chartBar}><Text size={9} color={colors.muted}>{item.completed}</Text><View style={{ width: 20, height: Math.max(5, item.completed / max * 40), borderRadius: 5, backgroundColor: colors.navy }} /><Text size={9} color={colors.muted}>{item.month.slice(5)}</Text></View>)}</View>; }

const styles = {
  metrics: { flexDirection: "row" as const, flexWrap: "wrap" as const, justifyContent: "space-between" as const, gap: 7 },
  metric: { width: "48.5%" as const, minHeight: 76, justifyContent: "center" as const },
  wallet: { flexDirection: "row" as const, alignItems: "center" as const, backgroundColor: colors.navy, borderColor: colors.navy, borderRadius: radii.lg },
  modeCard: { gap: spacing.sm, borderColor: "#D6B66A", backgroundColor: "#FFFCF4" },
  modeRow: { flexDirection: "row" as const, alignItems: "center" as const, gap: spacing.sm, paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border },
  sectionHead: { flexDirection: "row" as const, justifyContent: "space-between" as const, alignItems: "center" as const, gap: spacing.sm },
  statRow: { flexDirection: "row" as const, flexWrap: "wrap" as const, alignItems: "center" as const, gap: 6 },
  chart: { height: 72, flexDirection: "row" as const, justifyContent: "space-around" as const, alignItems: "flex-end" as const, marginTop: spacing.xs },
  chartBar: { alignItems: "center" as const, justifyContent: "flex-end" as const, gap: 2 },
  service: { minHeight: 115, justifyContent: "flex-end" as const, borderWidth: 0 },
};
