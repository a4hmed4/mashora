import { useCallback, useState } from "react";
import { useFocusEffect } from "expo-router";
import { api, ApiError } from "@/api/client";
import { BackButton, Button, Card, EmptyState, ErrorNotice, Screen, Text, TopBar } from "@/components/ui";
import { formatDateTime, formatEGP, formatNumber } from "@/format";
import { buildReportHtml, exportReportPdf, moneyText, reportTimestamp } from "@/reports/pdf";
import type { AdminReportData } from "@/types/api";
import { colors } from "@/theme";

const statusLabels: Record<string, string> = { AVAILABLE: "متاحة", LOCKED: "محجوزة", AWAITING_PAYMENT: "بانتظار الدفع", ACTIVE: "نشطة", COMPLETED: "مكتملة", EXPIRED: "منتهية", CANCELLED: "ملغاة" };
const payLabels: Record<string, string> = { PENDING: "قيد الانتظار", PAID: "مدفوع", FAILED: "فشل", REFUNDED: "مسترد" };

export default function AdminReportScreen() {
  const [report, setReport] = useState<AdminReportData | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [printing, setPrinting] = useState(false);
  const load = useCallback(async () => {
    setLoading(true); setError("");
    try { setReport(await api.admin.report()); }
    catch (caught) { setError(caught instanceof ApiError ? caught.message : caught instanceof Error ? `تعذر تحميل التقرير الشامل: ${caught.message}` : "تعذر تحميل التقرير الشامل."); }
    finally { setLoading(false); }
  }, []);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const print = async () => {
    if (!report) return;
    setPrinting(true); setError("");
    try {
      const withdrawalRows = Object.entries(report.withdrawals).map(([status, value]) => [
        withdrawalLabel(status), formatNumber(value.lawyerCount + value.officeCount), moneyText(value.totalAmount), moneyText(value.lawyerAmount), moneyText(value.officeAmount),
      ]);
      const html = buildReportHtml({
        title: "التقرير الشامل لإدارة منصة مشوري", subtitle: "ملخص المستخدمين والاستشارات والمدفوعات والأرباح والسحوبات",
        generatedAt: reportTimestamp(new Date(report.generatedAt)),
        sections: [
          { title: "المستخدمون", rows: [["الإجمالي", formatNumber(report.users.total)], ["العملاء", formatNumber(report.users.clients)], ["المحامون", formatNumber(report.users.lawyers)], ["مكاتب المحاماة", formatNumber(report.users.offices)], ["المديرون", formatNumber(report.users.managers)], ["الحسابات النشطة", formatNumber(report.users.active)], ["هويات قيد المراجعة", formatNumber(report.users.pendingIdentities)]] },
          { title: "الاستشارات", rows: [["الإجمالي", formatNumber(report.consultations.total)], ...Object.entries(report.consultations.byStatus).map(([key, value]) => [statusLabels[key] ?? key, formatNumber(value)] as [string, string])] },
          { title: "المدفوعات والأرباح", rows: [["حجم المدفوعات المكتملة", moneyText(report.payments.paidVolume)], ["عمولات المنصة المكتسبة", moneyText(report.platform.commissionEarned)], ["رصيد المنصة المتاح للسحب", moneyText(report.platform.available)], ["سحوبات المنصة المحولة", moneyText(report.platform.withdrawn)], ["طلبات سحب المنصة المعلقة", moneyText(report.platform.pendingWithdrawal)], ["صافي المحامين", moneyText(report.earnings.lawyerNet)], ["حصة المكاتب", moneyText(report.earnings.officeNet)], ["أرباح المحامين المعلقة", moneyText(report.earnings.lawyerPending)], ["أرباح المكاتب المعلقة", moneyText(report.earnings.officePending)]] },
        ],
        tables: [
          { title: "حالات المدفوعات", columns: ["الحالة", "عدد العمليات", "القيمة"], rows: Object.entries(report.payments.byStatus).map(([key, value]) => [payLabels[key] ?? key, formatNumber(value.count), moneyText(value.amount)]) },
          { title: "السحوبات", columns: ["الحالة", "عدد الطلبات", "الإجمالي", "للمحامين", "للمكاتب"], rows: withdrawalRows },
        ],
      });
      await exportReportPdf(html, "التقرير الشامل لمنصة مشوري");
    } catch (caught) { setError(caught instanceof ApiError ? caught.message : caught instanceof Error ? `تعذر إنشاء التقرير بصيغة PDF: ${caught.message}` : "تعذر إنشاء التقرير بصيغة PDF."); }
    finally { setPrinting(false); }
  };

  return <Screen>
    <TopBar title="التقرير الشامل" subtitle="المؤشرات الكلية والسجل المالي للمنصة" trailing={<BackButton fallback="/(tabs)" />} />
    {error ? <ErrorNotice message={error} /> : null}
    {loading && !report ? <EmptyState title="جارٍ تجهيز التقرير" /> : null}
    {report ? <>
      <Text size={11} color={colors.muted}>آخر تحديث: {formatDateTime(report.generatedAt)}</Text>
      <Card><Text weight="bold">المستخدمون</Text><Row label="إجمالي المستخدمين" value={formatNumber(report.users.total)} /><Row label="العملاء · المحامون · المكاتب" value={`${formatNumber(report.users.clients)} · ${formatNumber(report.users.lawyers)} · ${formatNumber(report.users.offices)}`} /><Row label="حسابات نشطة" value={formatNumber(report.users.active)} /><Row label="هويات بانتظار المراجعة" value={formatNumber(report.users.pendingIdentities)} /></Card>
      <Card><Text weight="bold">الاستشارات</Text><Row label="الإجمالي" value={formatNumber(report.consultations.total)} />{Object.entries(report.consultations.byStatus).map(([key, value]) => <Row key={key} label={statusLabels[key] ?? key} value={formatNumber(value)} />)}</Card>
      <Card><Text weight="bold">التمويل والأرباح</Text><Row label="حجم المدفوعات المكتملة" value={formatEGP(report.payments.paidVolume)} /><Row label="عدد عمليات الدفع" value={formatNumber(report.payments.totalCount)} /><Row label="عمولات المنصة المكتسبة" value={formatEGP(report.platform.commissionEarned)} /><Row label="رصيد المنصة المتاح للسحب" value={formatEGP(report.platform.available)} /><Row label="سحوبات المنصة المحولة" value={formatEGP(report.platform.withdrawn)} /><Row label="طلبات سحب المنصة المعلقة" value={formatEGP(report.platform.pendingWithdrawal)} /><Row label="صافي أرباح المحامين" value={formatEGP(report.earnings.lawyerNet)} /><Row label="حصة المكاتب" value={formatEGP(report.earnings.officeNet)} /><Row label="سحوبات المحامين والمكاتب" value={formatEGP(report.withdrawals.PAID.totalAmount)} /></Card>
      <Button title="طباعة التقرير الشامل PDF" loading={printing} onPress={() => void print()} />
    </> : null}
    {!loading && !report && !error ? <EmptyState title="لا تتوفر بيانات للتقرير" /> : null}
    <Button title="تحديث التقرير" variant="outline" onPress={() => void load()} />
  </Screen>;
}

function Row({ label, value }: { label: string; value: string }) { return <Text size={12} color={colors.muted}>{label}: <Text size={12} weight="bold" color={colors.ink}>{value}</Text></Text>; }
function withdrawalLabel(value: string) { return ({ PENDING: "بانتظار المراجعة", APPROVED: "معتمد", REJECTED: "مرفوض", PAID: "تم التحويل" } as Record<string, string>)[value] ?? value; }
