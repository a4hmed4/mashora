import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Platform, View } from "react-native";
import { useAuth } from "@/auth/AuthProvider";
import { api, ApiError } from "@/api/client";
import { BackButton, Button, Card, EmptyState, ErrorNotice, Field, Screen, Text, TopBar } from "@/components/ui";
import { formatEGP } from "@/format";
import type { AdminEarningItem, AdminFinanceData, AdminWithdrawalItem, Specialty } from "@/types/api";
import { colors } from "@/theme";
import { buildReportHtml, exportReportPdf, moneyText, prepareReportPrintWindow, reportTimestamp, statusText } from "@/reports/pdf";

export default function AdminFinanceScreen() {
  const { user } = useAuth();
  const [data, setData] = useState<AdminFinanceData | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [platformAmount, setPlatformAmount] = useState("");
  const [platformDestination, setPlatformDestination] = useState("");
  const [platformMethod, setPlatformMethod] = useState<"BANK" | "WALLET" | "CARD">("BANK");
  const [platformBusy, setPlatformBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [section, setSection] = useState<"LAWYER_EARNINGS" | "OFFICE_EARNINGS" | "TRANSFERS">("LAWYER_EARNINGS");
  const [transferKind, setTransferKind] = useState<"LAWYER_WITHDRAWAL" | "OFFICE_WITHDRAWAL">("LAWYER_WITHDRAWAL");
  const [showPlatformForm, setShowPlatformForm] = useState(false);
  const [showPlatformHistory, setShowPlatformHistory] = useState(false);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setError(""); setLoading(true);
    try { setData(await api.admin.finance()); }
    catch (caught) { setError(caught instanceof ApiError ? caught.message : "تعذر تحميل بيانات التمويل."); }
    finally { setLoading(false); }
  }, []);
  useFocusEffect(useCallback(() => { void load(); }, [load]));
  const act = async (kind: string, id: number, action: "approve" | "reject" | "paid") => {
    const key = `${kind}:${id}:${action}`; setBusy(key); setError("");
    try { await api.admin.financeAction(kind.toLowerCase().replaceAll("_", "-"), id, action); await load(); }
    catch (caught) { setError(caught instanceof ApiError ? caught.message : "تعذر تنفيذ الإجراء المالي."); }
    finally { setBusy(null); }
  };
  const exportReport = async () => {
    const printWindow = prepareReportPrintWindow();
    setExporting(true); setError("");
    try {
      const report = await api.admin.report();
      const consultationNames: Record<string, string> = { AVAILABLE: "متاحة", LOCKED: "محجوزة", AWAITING_PAYMENT: "بانتظار الدفع", ACTIVE: "نشطة", COMPLETED: "مكتملة", EXPIRED: "منتهية", CANCELLED: "ملغاة" };
      const paymentStatuses: Record<string, string> = { PENDING: "قيد الانتظار", PAID: "مدفوعة", FAILED: "فاشلة", REFUNDED: "مستردة" };
      const withdrawalRows = Object.entries(report.withdrawals).map(([status, entry]) => [statusText(status), String(entry.lawyerCount), moneyText(entry.lawyerAmount), String(entry.officeCount), moneyText(entry.officeAmount), moneyText(entry.totalAmount)]);
      const html = buildReportHtml({
        title: "التقرير الشامل لمنصة مشوري",
        subtitle: "تقرير إداري ومالي شامل لجميع الحسابات والاستشارات والمدفوعات والأرباح والسحوبات المسجلة بالنظام.",
        generatedAt: reportTimestamp(new Date(report.generatedAt)),
        sections: [
          { title: "الحسابات المسجلة", rows: [["إجمالي الحسابات", String(report.users.total)], ["العملاء", String(report.users.clients)], ["المحامون", String(report.users.lawyers)], ["مكاتب المحاماة", String(report.users.offices)], ["المديرون", String(report.users.managers)], ["مديرو النظام", String(report.users.admins)], ["الحسابات النشطة", String(report.users.active)], ["هويات بانتظار المراجعة", String(report.users.pendingIdentities)]] },
          { title: "الاستشارات", rows: [["إجمالي الاستشارات", String(report.consultations.total)], ...Object.entries(report.consultations.byStatus).map(([status, count]) => [consultationNames[status] ?? status, String(count)] as [string, string])] },
          { title: "المدفوعات", rows: [["عدد عمليات الدفع", String(report.payments.totalCount)], ["إجمالي المبالغ المدفوعة", moneyText(report.payments.paidVolume)], ...Object.entries(report.payments.byStatus).map(([status, item]) => [`${statusText(status)} · ${item.count} عملية`, moneyText(item.amount)] as [string, string])] },
          { title: "توزيع الأرباح والأرصدة", rows: [["قيمة الاستشارات المدفوعة", moneyText(report.earnings.grossAmount)], ["حصة المنصة", moneyText(report.earnings.platformCommission)], ["صافي حصة المحامين", moneyText(report.earnings.lawyerNet)], ["صافي حصة المكاتب", moneyText(report.earnings.officeNet)], ["أرباح المحامين المعلقة", moneyText(report.earnings.lawyerPending)], ["أرباح المكاتب المعلقة", moneyText(report.earnings.officePending)], ["أرباح المحامين المعتمدة", moneyText(report.earnings.lawyerAvailable)], ["أرباح المكاتب المعتمدة", moneyText(report.earnings.officeAvailable)]] },
        ],
        tables: [
          { title: "ملخص السحوبات حسب الحالة", columns: ["الحالة", "عدد سحوبات المحامين", "مبلغ المحامين", "عدد سحوبات المكاتب", "مبلغ المكاتب", "الإجمالي"], rows: withdrawalRows },
          { title: "ملخص المدفوعات", columns: ["الحالة", "عدد العمليات", "القيمة"], rows: Object.entries(report.payments.byStatus).map(([status, item]) => [paymentStatuses[status] ?? status, String(item.count), moneyText(item.amount)]) },
        ],
      });
      await exportReportPdf(html, "التقرير الشامل لمنصة مشوري", printWindow);
    } catch (caught) { if (Platform.OS === "web") printWindow?.close(); setError(caught instanceof ApiError ? caught.message : caught instanceof Error ? `تعذر إنشاء التقرير الشامل: ${caught.message}` : "تعذر إنشاء التقرير الشامل."); }
    finally { setExporting(false); }
  };
  const requestPlatformWithdrawal = async () => {
    setError(""); setPlatformBusy(true);
    try {
      await api.admin.requestPlatformWithdrawal({ amount: Number(platformAmount), method: platformMethod, destination: platformDestination.trim() });
      setPlatformAmount(""); setPlatformDestination(""); await load();
    } catch (caught) { setError(caught instanceof ApiError ? caught.message : "تعذر إنشاء طلب سحب أرباح المنصة."); }
    finally { setPlatformBusy(false); }
  };
  const settlePlatformWithdrawal = async (id: number, action: "paid" | "reject") => {
    const key = `platform:${id}:${action}`; setBusy(key); setError("");
    try { await api.admin.settlePlatformWithdrawal(id, action); await load(); }
    catch (caught) { setError(caught instanceof ApiError ? caught.message : "تعذر تحديث طلب السحب."); }
    finally { setBusy(null); }
  };
  const lawyerEarnings = data?.earnings.filter((item) => item.kind === "LAWYER_EARNING") ?? [];
  const officeEarnings = data?.earnings.filter((item) => item.kind === "OFFICE_EARNING") ?? [];
  const lawyerWithdrawals = data?.withdrawals.filter((item) => item.kind === "LAWYER_WITHDRAWAL") ?? [];
  const officeWithdrawals = data?.withdrawals.filter((item) => item.kind === "OFFICE_WITHDRAWAL") ?? [];
  if (user?.role !== "ADMIN") return <Screen><TopBar title="التمويل" trailing={<BackButton fallback="/admin" />} /><EmptyState title="هذه الصفحة متاحة للمدير العام فقط" /></Screen>;
  return <Screen>
    <TopBar title="التمويل والسحوبات" subtitle="مراجعة أرباح المحامين والمكاتب" trailing={<BackButton fallback="/admin" />} />
    {error ? <ErrorNotice message={error} /> : null}
    <Button title="إصدار التقرير الشامل PDF" variant="outline" loading={exporting} onPress={() => void exportReport()} />
    {loading && !data ? <EmptyState title="جارٍ تحميل بيانات التمويل" /> : null}
    {data ? <>
      <Card style={{ gap: 10, borderColor: colors.gold, borderWidth: 1 }}>
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
          <View><Text size={17} weight="bold">أرباح المنصة</Text><Text size={11} color={colors.muted}>ملخص السحب والتحويل</Text></View>
          <Text size={12} color={colors.gold} weight="bold">{data.summary.platformCommissionPercent}%</Text>
        </View>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          <BalanceTile label="رصيد متاح" amount={data.summary.platformWithdrawable} accent={colors.green} />
          <BalanceTile label="معلق للسحب" amount={data.summary.platformReserved} accent={colors.orange} />
          <BalanceTile label="تم تحويله" amount={data.summary.platformWithdrawn} accent={colors.navy} />
        </View>
        <Text size={11} color={colors.muted}>إجمالي المدفوعات {formatEGP(data.summary.totalPaidVolume)} · إجمالي حصة المنصة {formatEGP(data.summary.platformCommission)}</Text>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Button title={showPlatformForm ? "إغلاق طلب السحب" : "طلب سحب أرباح المنصة"} variant="primary" onPress={() => setShowPlatformForm((value) => !value)} />
          <Button title={showPlatformHistory ? "إخفاء السجل" : `سجل السحب (${data.platformWithdrawals.length})`} variant="outline" onPress={() => setShowPlatformHistory((value) => !value)} />
        </View>
        {showPlatformForm ? <View style={{ gap: 8 }}>
          <Text size={12} color={colors.orange}>يسجل النظام الطلب فقط. حوّل المبلغ عبر البنك أو المحفظة يدوياً، ثم أكّد التحويل بعد إرساله فعلياً.</Text>
          <Field label="المبلغ بالجنيه" value={platformAmount} onChangeText={setPlatformAmount} keyboardType="number-pad" />
          <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}><Button title="تحويل بنكي" variant={platformMethod === "BANK" ? "primary" : "outline"} onPress={() => setPlatformMethod("BANK")} /><Button title="محفظة إلكترونية" variant={platformMethod === "WALLET" ? "primary" : "outline"} onPress={() => setPlatformMethod("WALLET")} /><Button title="فيزا" variant={platformMethod === "CARD" ? "primary" : "outline"} onPress={() => setPlatformMethod("CARD")} /></View>
          <Field label={platformMethod === "CARD" ? "رقم الفيزا وبياناتها" : platformMethod === "WALLET" ? "رقم الحساب أو المحفظة" : "بيانات الحساب البنكي"} value={platformDestination} onChangeText={setPlatformDestination} />
          <Button title="إنشاء طلب السحب" loading={platformBusy} disabled={!platformAmount || !platformDestination.trim()} onPress={() => void requestPlatformWithdrawal()} />
        </View> : null}
        {showPlatformHistory ? <View style={{ gap: 8 }}>
          {!data.platformWithdrawals.length ? <Text size={12} color={colors.muted}>لا توجد طلبات سحب مسجلة للمنصة.</Text> : null}
          {data.platformWithdrawals.map((item) => <View key={`platform-${item.id}`} style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 8, gap: 4 }}>
            <Text weight="bold">{formatEGP(item.amount)} · {item.method === "BANK" ? "تحويل بنكي" : item.method === "CARD" ? "فيزا" : "محفظة إلكترونية"}</Text>
            <Text size={11} color={colors.muted}>{platformStatus(item.status)} · أنشأه {item.createdBy} · {item.destination}</Text>
            {item.status === "PENDING" ? <View style={{ flexDirection: "row", gap: 8 }}><Button title="تأكيد التحويل" loading={busy === `platform:${item.id}:paid`} onPress={() => void settlePlatformWithdrawal(item.id, "paid")} /><Button title="إلغاء" variant="outline" loading={busy === `platform:${item.id}:reject`} onPress={() => void settlePlatformWithdrawal(item.id, "reject")} /></View> : null}
          </View>)}
        </View> : null}
      </Card>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 7 }}>
        <Button title="أرباح المحامين" variant={section === "LAWYER_EARNINGS" ? "primary" : "outline"} onPress={() => setSection("LAWYER_EARNINGS")} />
        <Button title="أرباح المكاتب" variant={section === "OFFICE_EARNINGS" ? "primary" : "outline"} onPress={() => setSection("OFFICE_EARNINGS")} />
        <Button title="التحويلات" variant={section === "TRANSFERS" ? "primary" : "outline"} onPress={() => setSection("TRANSFERS")} />
      </View>
      <Card style={{ gap: 7 }}><Text weight="bold">توزيع الأرباح</Text><Metric label="المحامي" amount={data.summary.lawyerCommissionPercent} percent /><Metric label="المكتب" amount={data.summary.officeCommissionPercent} percent /><Metric label="المنصة" amount={data.summary.platformCommissionPercent} percent /></Card>
    </> : null}
    {section === "LAWYER_EARNINGS" ? <>
      <Text size={17} weight="bold">أرباح المحامين</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}><BalanceTile label="إجمالي الحصة" amount={data?.summary.lawyerNetEarnings ?? 0} /><BalanceTile label="بانتظار الاعتماد" amount={data?.summary.pendingLawyerEarnings ?? 0} accent={colors.orange} /></View>
      {lawyerEarnings.map((item) => <EarningCard key={`lawyer-${item.id}`} item={item} busy={busy} onApprove={() => void act(item.kind, item.id, "approve")} />)}
      {!lawyerEarnings.length ? <EmptyState title="لا توجد أرباح محامين بانتظار الاعتماد" /> : null}
    </> : null}
    {section === "OFFICE_EARNINGS" ? <>
      <Text size={17} weight="bold">أرباح المكاتب</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}><BalanceTile label="إجمالي الحصة" amount={data?.summary.officeEarnings ?? 0} /><BalanceTile label="بانتظار الاعتماد" amount={data?.summary.pendingOfficeEarnings ?? 0} accent={colors.orange} /></View>
      {officeEarnings.map((item) => <EarningCard key={`office-${item.id}`} item={item} busy={busy} onApprove={() => void act(item.kind, item.id, "approve")} />)}
      {!officeEarnings.length ? <EmptyState title="لا توجد أرباح مكاتب بانتظار الاعتماد" /> : null}
    </> : null}
    {section === "TRANSFERS" ? <>
      <View style={{ flexDirection: "row", gap: 8 }}><Button title="المحامون" variant={transferKind === "LAWYER_WITHDRAWAL" ? "primary" : "outline"} onPress={() => setTransferKind("LAWYER_WITHDRAWAL")} /><Button title="المكاتب" variant={transferKind === "OFFICE_WITHDRAWAL" ? "primary" : "outline"} onPress={() => setTransferKind("OFFICE_WITHDRAWAL")} /></View>
      {transferKind === "LAWYER_WITHDRAWAL" ? <>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}><BalanceTile label="بانتظار الموافقة" amount={data?.summary.pendingWithdrawals ?? 0} accent={colors.orange} /><BalanceTile label="معتمد للتحويل" amount={data?.summary.approvedWithdrawals ?? 0} /><BalanceTile label="تم تحويله" amount={data?.summary.withdrawnLawyerTotal ?? 0} accent={colors.green} /></View>
        {lawyerWithdrawals.map((item) => <WithdrawalCard key={`lawyer-${item.id}`} item={item} busy={busy} onAction={(action) => void act(item.kind, item.id, action)} />)}
        {!lawyerWithdrawals.length ? <EmptyState title="لا توجد تحويلات معلقة للمحامين" /> : null}
      </> : <>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}><BalanceTile label="بانتظار الموافقة" amount={data?.summary.pendingOfficeWithdrawals ?? 0} accent={colors.orange} /><BalanceTile label="معتمد للتحويل" amount={data?.summary.approvedOfficeWithdrawals ?? 0} /><BalanceTile label="تم تحويله" amount={data?.summary.withdrawnOfficeTotal ?? 0} accent={colors.green} /></View>
        {officeWithdrawals.map((item) => <WithdrawalCard key={`office-${item.id}`} item={item} busy={busy} onAction={(action) => void act(item.kind, item.id, action)} />)}
        {!officeWithdrawals.length ? <EmptyState title="لا توجد تحويلات معلقة للمكاتب" /> : null}
      </>}
    </> : null}
    {loading ? <Text size={11} color={colors.muted}>جارٍ تحديث البيانات…</Text> : null}
    <Button title="تحديث البيانات" variant="outline" loading={loading} onPress={() => void load()} />
  </Screen>;
}

function Metric({ label, amount, percent = false }: { label: string; amount?: number; percent?: boolean }) { return <Text size={13} color={colors.muted}>{label}: <Text weight="bold" color={colors.navy}>{percent ? `${amount ?? 0}%` : formatEGP(amount ?? 0)}</Text></Text>; }
function BalanceTile({ label, amount, accent = colors.navy }: { label: string; amount: number; accent?: string }) { return <Card style={{ flexGrow: 1, flexBasis: "30%", minWidth: 105, paddingVertical: 10, gap: 3 }}><Text size={10} color={colors.muted}>{label}</Text><Text size={14} weight="bold" color={accent}>{formatEGP(amount)}</Text></Card>; }
function platformStatus(value: string) { return ({ PENDING: "بانتظار التحويل", PAID: "تم التحويل", REJECTED: "ملغي" } as Record<string, string>)[value] ?? value; }
function specialtyName(value: Specialty) { return ({ CRIMINAL: "الجنائي", CIVIL: "المدني", FAMILY: "الأحوال الشخصية", COMMERCIAL: "الشركات والتجاري", REAL_ESTATE: "العقاري", LABOR: "العمالي" } as Record<Specialty, string>)[value]; }

function EarningCard({ item, busy, onApprove }: { item: AdminEarningItem; busy: string | null; onApprove: () => void }) {
  const kind = item.kind.toLowerCase().replaceAll("_", "-");
  return <Card>
    <Text weight="bold">{item.recipient} · #{item.consultationNumber}</Text>
    <Text size={12} color={colors.navy} weight="bold">نوع القضية: {specialtyName(item.specialty)}</Text>
    <Text size={12} color={colors.muted}>إجمالي الاستشارة {formatEGP(item.grossAmount)} · حصة المنصة {formatEGP(item.platformAmount)} · حصة المكتب {formatEGP(item.officeAmount)} · صافي المستفيد {formatEGP(item.amount)}</Text>
    <Button title="اعتماد وإضافة للرصيد المتاح" loading={busy === `${kind}:${item.id}:approve`} onPress={onApprove} />
  </Card>;
}

function WithdrawalCard({ item, busy, onAction }: { item: AdminWithdrawalItem; busy: string | null; onAction: (action: "approve" | "reject" | "paid") => void }) {
  const kind = item.kind.toLowerCase().replaceAll("_", "-");
  const next = item.status === "PENDING" ? "approve" : "paid";
  return <Card>
    <Text weight="bold">{item.recipient} · {formatEGP(item.amount)}</Text>
    <Text size={12} color={colors.muted}>{item.method === "BANK" ? "تحويل بنكي" : item.method === "CARD" ? "فيزا" : "محفظة إلكترونية"} · {item.status === "PENDING" ? "بانتظار الموافقة" : "بانتظار التحويل"}</Text>
    <Text size={12}>بيانات التحويل: {item.destination}</Text>
    <Button title={next === "approve" ? "الموافقة على السحب" : "تأكيد التحويل"} loading={busy === `${kind}:${item.id}:${next}`} onPress={() => onAction(next)} />
    {item.status === "PENDING" ? <Button title="رفض الطلب" variant="outline" loading={busy === `${kind}:${item.id}:reject`} onPress={() => onAction("reject")} /> : null}
  </Card>;
}
