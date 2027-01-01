import { useCallback, useState } from "react";
import { Button } from "@/components/ui";
import { buildReportHtml, exportReportPdf, moneyText, reportTimestamp } from "@/reports/pdf";
import { View } from "react-native";
import { useFocusEffect } from "expo-router";
import { api, ApiError } from "@/api/client";
import type { LawOfficeDashboard as DashboardData } from "@/types/api";
import { Card, ErrorNotice, Field, Screen, Text, TopBar } from "@/components/ui";
import { formatEGP, formatNumber } from "@/format";
import { colors, spacing } from "@/theme";
import { ChartPanel } from "../admin/stats";

export default function LawOfficeStatsScreen() {
  const [period, setPeriod] = useState("6m");
  const [from, setFrom] = useState(""); const [to, setTo] = useState("");
  const [data, setData] = useState<DashboardData | null>(null);
  const [finance, setFinance] = useState<Awaited<ReturnType<typeof api.lawOffice.earnings>> | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => { setError(""); try { const [dashboard, report] = await Promise.all([api.lawOffice.dashboard(period, from || undefined, to || undefined), api.lawOffice.earnings(true)]); setData(dashboard); setFinance(report); } catch (caught) { setError(caught instanceof ApiError ? caught.message : "تعذر تحميل الإحصائيات."); } }, [period, from, to]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));
  return <Screen>
    <TopBar title="إحصائيات المكتب" subtitle="مؤشرات الفريق والأداء المالي" />
    {error ? <ErrorNotice message={error} /> : null}
    {data ? <>
      <ViewMetric label="إجمالي الاستشارات" value={formatNumber(data.consultationCount)} />
      <ViewMetric label="استشارات مكتملة" value={formatNumber(data.completedConsultations)} />
      <ViewMetric label="استشارات نشطة" value={formatNumber(data.activeConsultations)} />
      <ViewMetric label="بانتظار الدفع" value={formatNumber(data.awaitingPayment)} />
      <ViewMetric label="المحامون النشطون من إجمالي الفريق" value={`${data.activeLawyers} / ${data.lawyerCount}`} />
      <ViewMetric label="تقييم المكتب" value={`★ ${Number(data.officeRatingAvg).toFixed(1)} / 5`} />
      <ViewMetric label="إجمالي المدفوع للاستشارات" value={formatEGP(data.grossPaid)} />
      <Card><Text size={16} weight="bold">إنجاز الفريق حسب الفترة</Text><View style={{ flexDirection: "row", gap: 6 }}><Button title="شهر" variant={period === "1m" ? "primary" : "outline"} onPress={() => setPeriod("1m")} /><Button title="6 شهور" variant={period === "6m" ? "primary" : "outline"} onPress={() => setPeriod("6m")} /><Button title="سنة" variant={period === "1y" ? "primary" : "outline"} onPress={() => setPeriod("1y")} /><Button title="مخصصة" variant={period === "custom" ? "primary" : "outline"} onPress={() => setPeriod("custom")} /></View>{period === "custom" ? <View style={{ flexDirection: "row", gap: 8 }}><InputDate label="من YYYY-MM-DD" value={from} onChangeText={setFrom} /><InputDate label="إلى YYYY-MM-DD" value={to} onChangeText={setTo} /><Button title="تطبيق" onPress={() => void load()} /></View> : null}<MonthlyChart items={data.monthlyCompletions} /></Card>
      <Card><Text size={16} weight="bold">أداء المحامين</Text>{data.lawyers.map((lawyer) => <View key={lawyer.id} style={{ paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.border, gap: 5 }}><Text size={14} weight="bold">{lawyer.name}</Text><Text size={12} color={colors.muted}>تقييم ★ {Number(lawyer.ratingAvg).toFixed(1)} · مكتملة {lawyer.completedConsultations} · نشطة {lawyer.activeConsultations} · خدمات {lawyer.servicesCount}</Text><Button title={`طباعة تقرير ${lawyer.name}`} variant="outline" onPress={() => void exportReportPdf(buildReportHtml({ title: `تقرير أداء المحامي: ${lawyer.name}`, subtitle: "تقرير خاص بأداء المحامي ضمن المكتب", generatedAt: reportTimestamp(), sections: [{ title: "مؤشرات الأداء", rows: [["الاستشارات المكتملة", String(lawyer.completedConsultations)], ["الاستشارات النشطة", String(lawyer.activeConsultations)], ["الخدمات المنشورة", String(lawyer.servicesCount)], ["متوسط التقييم", Number(lawyer.ratingAvg).toFixed(1)]] }] }), `تقرير ${lawyer.name}`)} /></View>)}</Card>
      {finance ? <ChartPanel title="إيرادات المكتب وحصته" labels={finance.earnings.map((item) => `#${item.consultationNumber}`)} type="column" money series={[{ label: "إجمالي العملية", color: colors.navy, values: finance.earnings.map((item) => item.grossAmount) }, { label: "حصة المكتب", color: colors.gold, values: finance.earnings.map((item) => item.officeAmount) }]} /> : null}
      {finance ? <Button title="تنزيل تقرير إحصائيات المكتب PDF" onPress={() => void exportReportPdf(buildReportHtml({ title: "تقرير إحصائيات المكتب", subtitle: "الإحصائيات المالية والتشغيلية للمكتب", generatedAt: reportTimestamp(), sections: [{ title: "ملخص المكتب", rows: [["إجمالي الاستشارات", String(data.consultationCount)], ["المكتملة", String(data.completedConsultations)], ["النشطة", String(data.activeConsultations)], ["إجمالي المكتب", moneyText(data.availableBalance)]] }], charts: [{ title: "إيرادات المكتب", type: "column", labels: finance.earnings.map((item) => `#${item.consultationNumber}`), series: [{ label: "الإجمالي", color: colors.navy, values: finance.earnings.map((item) => item.grossAmount) }, { label: "حصة المكتب", color: colors.gold, values: finance.earnings.map((item) => item.officeAmount) }] }] }), "تقرير إحصائيات المكتب")} /> : null}
    </> : null}
  </Screen>;
}

function ViewMetric({ label, value }: { label: string; value: string }) { return <Card style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}><Text size={12} color={colors.muted}>{label}</Text><Text size={16} weight="bold" color={colors.navy}>{value}</Text></Card>; }
function InputDate({ label, value, onChangeText }: { label: string; value: string; onChangeText: (value: string) => void }) { return <View style={{ flex: 1 }}><Field label={label} value={value} onChangeText={onChangeText} placeholder="2026-01-01" /></View>; }
function MonthlyChart({ items }: { items: DashboardData["monthlyCompletions"] }) { const max = Math.max(1, ...items.map((item) => item.completed)); return <View style={{ flexDirection: "row", justifyContent: "space-around", alignItems: "flex-end", height: 120, marginTop: spacing.md }}>{items.map((item) => <View key={item.month} style={{ alignItems: "center", gap: 4 }}><Text size={10} color={colors.muted}>{item.completed}</Text><View style={{ width: 27, height: Math.max(5, item.completed / max * 74), borderRadius: 7, backgroundColor: colors.navy }} /><Text size={10} color={colors.muted}>{item.month.slice(5)}</Text></View>)}</View>; }
