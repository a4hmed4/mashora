import { useCallback, useState } from "react";
import { useFocusEffect } from "expo-router";
import { ScrollView, View } from "react-native";
import Svg, { Circle, Line, Path, Polyline, Text as SvgText } from "react-native-svg";
import { useAuth } from "@/auth/AuthProvider";
import { api, ApiError } from "@/api/client";
import { BackButton, Button, Card, EmptyState, ErrorNotice, Field, Screen, Text, TopBar } from "@/components/ui";
import { formatEGP, formatNumber } from "@/format";
import type { AdminAnalytics, AdminAnalyticsPoint, AdminFinanceData, AdminStats, Specialty } from "@/types/api";
import { buildReportHtml, exportReportPdf, moneyText, reportTimestamp, type ReportChart } from "@/reports/pdf";
import { colors, spacing } from "@/theme";

type Period = AdminAnalytics["period"];
export type ChartType = "column" | "line" | "pie";
export type ChartSeries = { label: string; color: string; values: number[] };
const presetPeriods: Array<{ key: Exclude<Period, "custom">; label: string }> = [
  { key: "1m", label: "آخر شهر" }, { key: "6m", label: "٦ أشهر" }, { key: "1y", label: "سنة" }, { key: "all", label: "منذ البداية" },
];
const specialtyLabels: Record<Specialty, string> = { CRIMINAL: "الجنائي", CIVIL: "المدني", FAMILY: "الأحوال الشخصية", COMMERCIAL: "الشركات والتجاري", REAL_ESTATE: "العقاري", LABOR: "العمالي" };

function todayValue() { return new Date().toISOString().slice(0, 10); }
function monthStartValue() { return `${todayValue().slice(0, 7)}-01`; }

export default function AdminStatsScreen() {
  const { user } = useAuth();
  const [period, setPeriod] = useState<Period>("6m");
  const [customFrom, setCustomFrom] = useState(monthStartValue);
  const [customTo, setCustomTo] = useState(todayValue);
  const [activeRange, setActiveRange] = useState<{ from: string; to: string } | null>(null);
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [analytics, setAnalytics] = useState<AdminAnalytics | null>(null);
  const [finance, setFinance] = useState<AdminFinanceData | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [printing, setPrinting] = useState(false);

  const load = useCallback(async () => {
    if (period === "custom" && !activeRange) return;
    setLoading(true);
    try {
      const selected = period === "custom" ? activeRange! : period;
      const [summary, chartData, financeData] = await Promise.all([
        api.admin.stats(), api.admin.analytics(selected), user?.role === "ADMIN" ? api.admin.finance() : Promise.resolve(null),
      ]);
      setStats(summary); setAnalytics(chartData); setFinance(financeData); setError("");
    } catch (caught) { setError(caught instanceof ApiError ? caught.message : "تعذر تحميل إحصائيات النظام."); }
    finally { setLoading(false); }
  }, [activeRange, period, user?.role]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const totalUsers = stats && Number.isFinite(Number(stats.totalUsers))
    ? Number(stats.totalUsers)
    : (stats?.totalClients ?? 0) + (stats?.totalLawyers ?? 0) + (stats?.totalOffices ?? 0);

  const charts = analytics ? buildCharts(analytics.points, analytics.consultationsBySpecialty, analytics.performance, "column") : [];
  const exportReport = async () => {
    if (!stats || !analytics) return;
    setPrinting(true); setError("");
    try {
      const customRangeLabel = period === "custom" && activeRange ? `${activeRange.from} إلى ${activeRange.to}` : presetPeriods.find((item) => item.key === period)?.label;
      const html = buildReportHtml({
        title: "تقرير إحصائيات منصة مشوري",
        subtitle: `الرسوم والمقاييس للفترة: ${customRangeLabel ?? "المحددة"}`,
        generatedAt: reportTimestamp(),
        sections: [
          { title: "المستخدمون", rows: [["الإجمالي", formatNumber(totalUsers)], ["العملاء", formatNumber(stats.totalClients)], ["المحامون", formatNumber(stats.totalLawyers)], ["المكاتب", formatNumber(stats.totalOffices)], ["هويات تنتظر المراجعة", formatNumber(stats.pendingIdentities)]] },
          { title: "مؤشرات الفترة ومقارنتها", rows: [["الإيرادات المحصلة", `${moneyText(analytics.performance.revenue)} · ${changeText(analytics.comparison.revenue.changePercent)}`], ["حصة المنصة قبل المصروفات", `${moneyText(analytics.performance.netProfit)} · ${changeText(analytics.comparison.netProfit.changePercent)}`], ["هامش حصة المنصة", `${analytics.performance.platformCommissionRate}% · ${changeText(analytics.comparison.platformCommissionRate.changePercent)}`], ["معدل إكمال الاستشارات", `${analytics.performance.completionRate}% · ${changeText(analytics.comparison.completionRate.changePercent)}`], ["نجاح الدفع", `${analytics.performance.paymentSuccessRate}% · ${changeText(analytics.comparison.paymentSuccessRate.changePercent)}`], ["معدل الاسترداد", `${analytics.performance.refundRate}% · ${changeText(analytics.comparison.refundRate.changePercent)}`], ["متوسط مبلغ الدفع الناجح", `${moneyText(analytics.performance.averagePaymentValue)} · ${changeText(analytics.comparison.averagePaymentValue.changePercent)}`], ["تقييم العملاء", `${analytics.performance.averageRating} / 5 · ${changeText(analytics.comparison.averageRating.changePercent)}`]] },
          { title: "ملخص النظام الكلي", rows: [["إجمالي الاستشارات", formatNumber(stats.totalConsultations)], ["بانتظار الدفع", formatNumber(stats.awaitingPayment)], ["نشطة الآن", formatNumber(stats.active)], ["إجمالي المدفوعات المسجلة", moneyText(stats.totalRevenue)], ...(finance ? [["حصة المنصة", moneyText(finance.summary.platformCommission)], ["السحوبات المحولة", moneyText(finance.summary.withdrawnTotal)]] as Array<[string, string]> : [])] },
        ],
        charts,
        tables: [{ title: "عدد القضايا حسب التخصص", columns: ["التخصص", "عدد القضايا"], rows: analytics.consultationsBySpecialty.map((item) => [specialtyLabels[item.specialty], formatNumber(item.count)]) }],
      });
      await exportReportPdf(html, "تقرير إحصائيات مشوري");
    } catch (caught) { setError(caught instanceof ApiError ? caught.message : "تعذر طباعة التقرير."); }
    finally { setPrinting(false); }
  };

  const applyCustomRange = () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(customFrom) || !/^\d{4}-\d{2}-\d{2}$/.test(customTo) || customFrom > customTo || customTo > todayValue()) {
      setError("أدخل تاريخين صحيحين بصيغة سنة-شهر-يوم، وتأكد أن تاريخ النهاية لا يتجاوز اليوم."); return;
    }
    setError(""); setActiveRange({ from: customFrom, to: customTo }); setPeriod("custom");
  };

  return <Screen>
    <TopBar title="إحصائيات المنصة" subtitle="مقاييس ورسوم قابلة للطباعة حسب التاريخ" trailing={<BackButton fallback="/(tabs)" />} />
    {error ? <ErrorNotice message={error} /> : null}
    <Text size={14} weight="bold">الفترة الزمنية</Text>
    <View style={{ flexDirection: "row", gap: 7, flexWrap: "wrap" }}>{presetPeriods.map((item) => <Button key={item.key} title={item.label} variant={period === item.key ? "primary" : "outline"} onPress={() => { setActiveRange(null); setPeriod(item.key); }} />)}</View>
    <Card><Text weight="bold">اختيار يوم أو فترة محددة</Text><View style={{ flexDirection: "row", gap: spacing.sm }}><View style={{ flex: 1 }}><Field label="من تاريخ" value={customFrom} onChangeText={setCustomFrom} placeholder="YYYY-MM-DD" /></View><View style={{ flex: 1 }}><Field label="إلى تاريخ" value={customTo} onChangeText={setCustomTo} placeholder="YYYY-MM-DD" /></View></View><Button title="عرض الفترة المحددة" variant={period === "custom" ? "primary" : "outline"} onPress={applyCustomRange} /></Card>
    {loading && !stats ? <EmptyState title="جارٍ تحميل المؤشرات" /> : null}
    {stats ? <>
      <Text size={16} weight="bold">المستخدمون المسجلون</Text>
      <ViewGrid items={[["إجمالي المستخدمين على النظام", totalUsers], ["العملاء", stats.totalClients], ["المحامون", stats.totalLawyers], ["مكاتب المحاماة", stats.totalOffices], ["توثيق بانتظار المراجعة", stats.pendingIdentities]]} />
      <Text size={16} weight="bold">الاستشارات</Text><ViewGrid items={[["الإجمالي", stats.totalConsultations], ["بانتظار الدفع", stats.awaitingPayment], ["نشطة الآن", stats.active]]} />
    </> : null}
    {analytics ? <>
      <Text size={16} weight="bold" style={{ marginTop: spacing.sm }}>الرسوم البيانية · {periodLabel(period, activeRange)}</Text>
      <Card style={{ gap: spacing.xs }}><Text weight="bold">مؤشرات الأداء للفترة</Text>
        <ComparisonMetric title="الإيرادات المحصلة" metric="revenue" value={analytics.performance.revenue} comparison={analytics.comparison.revenue} money />
        <ComparisonMetric title="صافي حصة المنصة قبل المصروفات" metric="netProfit" value={analytics.performance.netProfit} comparison={analytics.comparison.netProfit} money />
        <ComparisonMetric title="هامش ربح المنصة" metric="platformCommissionRate" value={analytics.performance.platformCommissionRate} comparison={analytics.comparison.platformCommissionRate} percent />
        <ComparisonMetric title="معدل إكمال الاستشارات" metric="completionRate" value={analytics.performance.completionRate} comparison={analytics.comparison.completionRate} percent />
        <ComparisonMetric title="نجاح عمليات الدفع" metric="paymentSuccessRate" value={analytics.performance.paymentSuccessRate} comparison={analytics.comparison.paymentSuccessRate} percent />
        <ComparisonMetric title="معدل الاسترداد" metric="refundRate" value={analytics.performance.refundRate} comparison={analytics.comparison.refundRate} percent />
        <ComparisonMetric title="متوسط مبلغ الدفع الناجح" metric="averagePaymentValue" value={analytics.performance.averagePaymentValue} comparison={analytics.comparison.averagePaymentValue} money />
        <ComparisonMetric title="متوسط تقييم العملاء" metric="averageRating" value={analytics.performance.averageRating} comparison={analytics.comparison.averageRating} rating />
        <Text size={10} color={colors.muted}>مقارنة بالفترة السابقة: {analytics.comparisonPeriod.from} إلى {analytics.comparisonPeriod.to}</Text>
      </Card>
      <ChartPanel title="تسجيل المستخدمين" labels={analytics.points.map((point) => point.period)} type="column" money={false} series={[
        { label: "عملاء", color: colors.navy, values: analytics.points.map((point) => point.clients) }, { label: "محامون", color: colors.gold, values: analytics.points.map((point) => point.lawyers) }, { label: "مكاتب", color: colors.green, values: analytics.points.map((point) => point.offices) },
      ]} />
      <ChartPanel title="الاستشارات وحالاتها" labels={analytics.points.map((point) => point.period)} type="column" money={false} series={[
        { label: "جديدة", color: colors.navy, values: analytics.points.map((point) => point.consultations) }, { label: "مكتملة", color: colors.green, values: analytics.points.map((point) => point.completedConsultations) },
        { label: "نشطة", color: colors.gold, values: analytics.points.map((point) => point.activeConsultations) }, { label: "بانتظار الدفع", color: colors.orange, values: analytics.points.map((point) => point.awaitingPaymentConsultations) },
        { label: "ملغاة", color: colors.red, values: analytics.points.map((point) => point.cancelledConsultations) }, { label: "منتهية", color: colors.blue, values: analytics.points.map((point) => point.expiredConsultations) },
      ]} />
      <ChartPanel title="الإيرادات وصافي ربح المنصة" labels={analytics.points.map((point) => point.period)} type="column" money series={[
        { label: "الإيرادات المحصلة", color: colors.navy, values: analytics.points.map((point) => point.paidAmount) },
        { label: "صافي ربح المنصة", color: colors.gold, values: analytics.points.map((point) => point.platformCommission) },
      ]} />
      <ChartPanel title="المدفوعات والاستردادات" labels={analytics.points.map((point) => point.period)} type="column" money series={[
        { label: "مدفوعة", color: colors.navy, values: analytics.points.map((point) => point.paidAmount) }, { label: "مستردة", color: colors.orange, values: analytics.points.map((point) => point.refundedAmount) }, { label: "فشلت", color: colors.red, values: analytics.points.map((point) => point.failedPaymentAmount) },
      ]} />
      <ChartPanel title="توزيع العمولات والأرباح" labels={analytics.points.map((point) => point.period)} type="column" money series={[
        { label: "عمولة المنصة", color: colors.gold, values: analytics.points.map((point) => point.platformCommission) }, { label: "صافي المحامين", color: colors.navy, values: analytics.points.map((point) => point.lawyerEarnings) },
        { label: "حصة المكاتب", color: colors.green, values: analytics.points.map((point) => point.officeEarnings) }, { label: "معلق للمحامين", color: colors.orange, values: analytics.points.map((point) => point.pendingEarnings) }, { label: "معلق للمكاتب", color: colors.red, values: analytics.points.map((point) => point.pendingOfficeEarnings) },
      ]} />
      <ChartPanel title="السحوبات" labels={analytics.points.map((point) => point.period)} type="column" money series={[
        { label: "تم تحويلها", color: colors.green, values: analytics.points.map((point) => point.withdrawalsPaid) }, { label: "بانتظار الإجراء", color: colors.orange, values: analytics.points.map((point) => point.pendingWithdrawals) },
      ]} />
      <ChartPanel title="مقارنة عدد القضايا حسب التخصص" labels={analytics.consultationsBySpecialty.map((item) => specialtyLabels[item.specialty])} type="column" money={false} series={[{ label: "عدد القضايا", color: colors.navy, values: analytics.consultationsBySpecialty.map((item) => item.count) }]} />
      <ChartPanel title="مقارنة نسب كفاءة النظام" labels={["إكمال الاستشارات", "نجاح الدفع", "هامش حصة المنصة", "الاستردادات"]} type="column" money={false} series={[{ label: "النسبة %", color: colors.green, values: [analytics.performance.completionRate, analytics.performance.paymentSuccessRate, analytics.performance.platformCommissionRate, analytics.performance.refundRate] }]} />
      <Button title="طباعة الإحصائيات والرسوم PDF" loading={printing} onPress={() => void exportReport()} />
    </> : null}
    {user?.role === "ADMIN" ? <Card style={{ gap: spacing.xs }}><Text weight="bold">ملخص التمويل الحالي</Text><Metric label="إجمالي المدفوعات" value={formatEGP(stats?.totalRevenue ?? 0)} /><Metric label="حصة المنصة المسجلة قبل المصروفات" value={formatEGP(finance?.summary.platformCommission ?? 0)} /><Metric label="صافي المحامين" value={formatEGP(finance?.summary.lawyerNetEarnings ?? 0)} /><Metric label="حصة المكاتب" value={formatEGP(finance?.summary.officeEarnings ?? 0)} /><Metric label="السحوبات المحولة" value={formatEGP(finance?.summary.withdrawnTotal ?? 0)} /></Card> : null}
  </Screen>;
}

type ChartKey = keyof AdminAnalyticsPoint;
function buildCharts(points: AdminAnalyticsPoint[], specialties: Array<{ specialty: Specialty; count: number }>, performance: AdminAnalytics["performance"], chartType: ChartType): ReportChart[] {
  const labels = points.map((point) => point.period);
  const values = (key: ChartKey) => points.map((point) => Number(point[key]));
  return [
    { title: "تسجيل المستخدمين", type: chartType, labels, series: [{ label: "عملاء", color: colors.navy, values: values("clients") }, { label: "محامون", color: colors.gold, values: values("lawyers") }, { label: "مكاتب", color: colors.green, values: values("offices") }] },
    { title: "الاستشارات وحالاتها", type: chartType, labels, series: [{ label: "جديدة", color: colors.navy, values: values("consultations") }, { label: "مكتملة", color: colors.green, values: values("completedConsultations") }, { label: "نشطة", color: colors.gold, values: values("activeConsultations") }, { label: "بانتظار الدفع", color: colors.orange, values: values("awaitingPaymentConsultations") }, { label: "ملغاة", color: colors.red, values: values("cancelledConsultations") }, { label: "منتهية", color: colors.blue, values: values("expiredConsultations") }] },
    { title: "الإيرادات وصافي حصة المنصة", type: chartType, labels, series: [{ label: "الإيرادات", color: colors.navy, values: values("paidAmount") }, { label: "حصة المنصة", color: colors.gold, values: values("platformCommission") }] },
    { title: "المدفوعات والاستردادات", type: chartType, labels, series: [{ label: "مدفوعة", color: colors.navy, values: values("paidAmount") }, { label: "مستردة", color: colors.orange, values: values("refundedAmount") }, { label: "فشلت", color: colors.red, values: values("failedPaymentAmount") }] },
    { title: "توزيع العمولات والأرباح", type: chartType, labels, series: [{ label: "المنصة", color: colors.gold, values: values("platformCommission") }, { label: "المحامون", color: colors.navy, values: values("lawyerEarnings") }, { label: "المكاتب", color: colors.green, values: values("officeEarnings") }] },
    { title: "السحوبات", type: chartType, labels, series: [{ label: "تم تحويلها", color: colors.green, values: values("withdrawalsPaid") }, { label: "بانتظار الإجراء", color: colors.orange, values: values("pendingWithdrawals") }] },
    { title: "القضايا حسب التخصص", type: chartType, labels: specialties.map((item) => specialtyLabels[item.specialty]), series: [{ label: "القضايا", color: colors.navy, values: specialties.map((item) => item.count) }] },
    { title: "نسب كفاءة النظام", type: "column", labels: ["إكمال الاستشارات", "نجاح الدفع", "هامش المنصة", "الاسترداد"], series: [{ label: "النسبة %", color: colors.green, values: [performance.completionRate, performance.paymentSuccessRate, performance.platformCommissionRate, performance.refundRate] }] },
  ];
}

function periodLabel(period: Period, range: { from: string; to: string } | null) { return period === "custom" && range ? `${range.from} إلى ${range.to}` : presetPeriods.find((item) => item.key === period)?.label ?? "الفترة"; }
function changeText(value: number) { return `${value > 0 ? "↑ +" : value < 0 ? "↓ " : "→ "}${value.toFixed(1)}% مقارنة بالفترة السابقة`; }
export function ChartPanel({ title, labels, series, type: initialType, money }: { title: string; labels: string[]; series: ChartSeries[]; type: ChartType; money: boolean }) {
  const [type, setType] = useState<ChartType>(initialType);
  const [percentage, setPercentage] = useState(false);
  const plottedSeries = percentage ? series.map((item) => ({ ...item, values: item.values.map((value, index) => {
    const divisor = series.length === 1 ? item.values.reduce((sum, candidate) => sum + candidate, 0) : series.reduce((sum, candidate) => sum + (candidate.values[index] ?? 0), 0);
    return divisor ? value / divisor * 100 : 0;
  }) })) : series;
  const legend = type === "pie" && series.length === 1 ? labels.map((label, index) => ({ label, color: pieColors[index % pieColors.length], value: series[0].values[index] ?? 0 })) : series.map((item) => ({ label: item.label, color: item.color, value: item.values.reduce((sum, value) => sum + value, 0) }));
  const chartWidth = Math.max(340, labels.length * 48); const height = 182; const left = 30; const top = 12; const bottom = 143; const plotHeight = bottom - top; const maxValue = percentage ? 100 : Math.max(1, ...plottedSeries.flatMap((item) => item.values));
  return <Card style={{ gap: spacing.sm }}><Text weight="bold">{title}</Text>
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 5 }}><Text size={11} weight="bold" style={{ alignSelf: "center" }}>شكل الرسم:</Text>{([ ["column", "أعمدة"], ["line", "خطي"], ["pie", "دائري"] ] as Array<[ChartType, string]>).map(([key, label]) => <Button key={key} title={label} variant={type === key ? "primary" : "outline"} style={{ minHeight: 34, paddingHorizontal: 10 }} onPress={() => setType(key)} />)}{type === "pie" ? <Text size={10} color={colors.muted} style={{ alignSelf: "center" }}>يعرض الدائري نسب الفئات تلقائياً</Text> : <Button title={percentage ? "عرض القيم" : "عرض النسب %"} variant={percentage ? "primary" : "outline"} style={{ minHeight: 34, paddingHorizontal: 10 }} onPress={() => setPercentage((value) => !value)} />}</View>
    {type === "pie" ? <View style={{ alignItems: "center" }}><Svg width={210} height={190} viewBox="0 0 210 190">{pieSvgElements(legend.map((item) => ({ color: item.color, value: item.value })))}</Svg></View> : <ScrollView horizontal showsHorizontalScrollIndicator><Svg width={chartWidth} height={height} viewBox={`0 0 ${chartWidth} ${height}`}>
      {[0, 1, 2, 3, 4].map((tick) => <Line key={`grid-${tick}`} x1={left} y1={top + tick * plotHeight / 4} x2={chartWidth - 8} y2={top + tick * plotHeight / 4} stroke={colors.border} strokeWidth={1} />)}
      {[0, 1, 2, 3, 4].map((tick) => <SvgText key={`scale-${tick}`} x={2} y={top + tick * plotHeight / 4 + 3} fontSize={8} fill={colors.muted}>{percentage ? `${100 - tick * 25}%` : formatNumber(Math.round(maxValue * (1 - tick / 4)))}</SvgText>)}
      {type === "column" ? plottedSeries.flatMap((item, seriesIndex) => item.values.map((value, index) => { const group = (chartWidth - left - 8) / Math.max(labels.length, 1); const barWidth = Math.min(22, group * .74 / plottedSeries.length); const x = left + index * group + group / 2 + (seriesIndex - (plottedSeries.length - 1) / 2) * barWidth - barWidth / 2; const barHeight = Math.max(value > 0 ? 2 : 0, value / maxValue * (plotHeight - 4)); return <SvgRect key={`${item.label}:${index}`} x={x} y={bottom - barHeight} width={Math.max(3, barWidth - 2)} height={barHeight} color={item.color} />; })) : plottedSeries.map((item) => { const coords = item.values.map((value, index) => { const group = (chartWidth - left - 8) / Math.max(labels.length - 1, 1); return `${left + (labels.length === 1 ? (chartWidth - left - 8) / 2 : index * group)},${bottom - value / maxValue * (plotHeight - 4)}`; }).join(" "); return <Polyline key={item.label} points={coords} fill="none" stroke={item.color} strokeWidth={3} strokeLinejoin="round" strokeLinecap="round" />; })}
      {labels.length <= 16 ? plottedSeries.flatMap((item, seriesIndex) => item.values.map((value, index) => {
        if (!value) return null;
        const group = (chartWidth - left - 8) / Math.max(type === "column" ? labels.length : labels.length - 1, 1);
        const x = type === "column"
          ? left + index * group + group / 2 + (seriesIndex - (plottedSeries.length - 1) / 2) * Math.min(22, group * .74 / plottedSeries.length)
          : left + (labels.length === 1 ? (chartWidth - left - 8) / 2 : index * group);
        const y = bottom - value / maxValue * (plotHeight - 4) - 5;
        const categoryTotal = plottedSeries.length === 1
          ? plottedSeries[0].values.reduce((sum, candidate) => sum + candidate, 0)
          : plottedSeries.reduce((sum, candidate) => sum + (candidate.values[index] ?? 0), 0);
        const sharePercent = categoryTotal ? value / categoryTotal * 100 : 0;
        return <SvgText key={`percent-${item.label}-${index}`} x={x} y={Math.max(top + 8, y)} fontSize={7} fill={item.color} fontWeight="bold" textAnchor="middle">{percentage ? value.toFixed(0) : sharePercent.toFixed(0)}%</SvgText>;
      })) : null}
      {labels.map((label, index) => { const stride = Math.ceil(labels.length / 14); if (index % stride) return null; const x = left + (index + .5) * ((chartWidth - left - 8) / Math.max(labels.length, 1)); return <SvgText key={label + index} x={x} y={height - 10} fontSize={9} fill={colors.muted} textAnchor="middle">{label.length === 7 ? label.slice(2) : label.slice(-2)}</SvgText>; })}
    </Svg></ScrollView>}
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 9 }}>{legend.map((item) => { const total = legend.reduce((sum, entry) => sum + entry.value, 0); const share = total ? item.value / total * 100 : 0; return <View key={item.label} style={{ flexDirection: "row", alignItems: "center", gap: 4 }}><View style={{ width: 9, height: 9, borderRadius: type === "pie" ? 5 : 2, backgroundColor: item.color }} /><Text size={10} color={colors.muted}>{item.label}{type === "pie" ? ` · ${share.toFixed(1)}% (${formatNumber(item.value)})` : ""}</Text></View>; })}</View>
    {type !== "pie" && labels.length ? <Text size={10} color={colors.muted}>{percentage ? "القيم معروضة كنسبة من إجمالي الفترة/الفئة." : `أعلى قيمة: ${money ? formatEGP(maxValue) : formatNumber(maxValue)}`}</Text> : null}
  </Card>;
}

function SvgRect({ x, y, width, height, color }: { x: number; y: number; width: number; height: number; color: string }) { return <Path d={`M${x} ${y} h${width} v${height} h-${width} Z`} fill={color} />; }
const pieColors = [colors.navy, colors.gold, colors.green, colors.orange, colors.red, colors.blue];
function pieSvgElements(slices: Array<{ color: string; value: number }>) {
  const total = slices.reduce((sum, slice) => sum + slice.value, 0); if (!total) return [];
  let angle = -Math.PI / 2;
  return slices.map((slice, index) => {
    const next = angle + slice.value / total * Math.PI * 2;
    let element;
    if (slice.value >= total) element = <Circle key={index} cx={105} cy={92} r={78} fill={slice.color} />;
    else { const x1 = 105 + 78 * Math.cos(angle), y1 = 92 + 78 * Math.sin(angle), x2 = 105 + 78 * Math.cos(next), y2 = 92 + 78 * Math.sin(next); const large = next - angle > Math.PI ? 1 : 0; const d = `M105 92 L${x1} ${y1} A78 78 0 ${large} 1 ${x2} ${y2} Z`; element = <Path key={index} d={d} fill={slice.color} stroke={colors.surface} strokeWidth={1} />; }
    angle = next; return element;
  });
}

function ViewGrid({ items }: { items: Array<[string, number]> }) { return <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 9 }}>{items.map(([label, value]) => <Card key={label} style={{ width: "48%", minHeight: 78, justifyContent: "center" }}><Text size={22} weight="bold" color={colors.navy}>{formatNumber(Number.isFinite(value) ? value : 0)}</Text><Text size={11} color={colors.muted}>{label}</Text></Card>)}</View>; }
function Metric({ label, value }: { label: string; value: string }) { return <View style={{ flexDirection: "row", justifyContent: "space-between" }}><Text size={12} color={colors.muted}>{label}</Text><Text size={12} weight="bold">{value}</Text></View>; }

function ComparisonMetric({ title, metric, value, comparison, money = false, percent = false, rating = false }: { title: string; metric: string; value: number; comparison: { previous: number; changePercent: number; direction: "UP" | "DOWN" | "FLAT" }; money?: boolean; percent?: boolean; rating?: boolean }) {
  const beneficial = metric === "refundRate" ? comparison.direction === "DOWN" : comparison.direction === "UP";
  const trendColor = comparison.direction === "FLAT" ? colors.muted : beneficial ? colors.green : colors.red;
  const arrow = comparison.direction === "UP" ? "↑" : comparison.direction === "DOWN" ? "↓" : "→";
  const valueText = money ? formatEGP(value) : percent ? `${Number(value).toFixed(1)}%` : rating ? `${Number(value).toFixed(2)} / 5` : formatNumber(value);
  return <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8, borderBottomWidth: 1, borderBottomColor: colors.border, paddingVertical: 7 }}>
    <View style={{ flex: 1 }}><Text size={12} color={colors.muted}>{title}</Text><Text size={17} weight="bold" color={colors.navy}>{valueText}</Text></View>
    <Text size={12} weight="bold" color={trendColor}>{arrow} {comparison.changePercent > 0 ? "+" : ""}{comparison.changePercent.toFixed(1)}% عن الفترة السابقة</Text>
  </View>;
}
