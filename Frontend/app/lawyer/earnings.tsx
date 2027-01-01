import { useCallback, useState } from "react";
import { Pressable, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { api, ApiError } from "@/api/client";
import { BackButton, Button, Card, ErrorNotice, Field, Screen, Text, TopBar } from "@/components/ui";
import { formatDateTime, formatEGP } from "@/format";
import type { LawyerFinanceSummary } from "@/types/api";
import { colors, spacing } from "@/theme";
import { buildReportHtml, dateText, exportReportPdf, moneyText, reportTimestamp, statusText } from "@/reports/pdf";
import { ChartPanel } from "../admin/stats";

const withdrawalStatus = {
  PENDING: "بانتظار موافقة المدير العام",
  APPROVED: "تمت الموافقة · بانتظار التحويل",
  REJECTED: "مرفوض",
  PAID: "تم التحويل",
} as const;

export default function LawyerEarningsScreen() {
  const [summary, setSummary] = useState<LawyerFinanceSummary | null>(null);
  const [amount, setAmount] = useState("");
  const [destination, setDestination] = useState("");
  const [method, setMethod] = useState<"WALLET" | "BANK" | "CARD">("WALLET");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [exporting, setExporting] = useState(false);
  const [year, setYear] = useState("");
  const [month, setMonth] = useState("");

  const load = useCallback(async () => {
    try {
      setError("");
      setSummary(await api.lawyer.earnings(false, { year: year || undefined, month: month || undefined }));
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "تعذر تحميل الأرباح.");
    } finally {
      setLoading(false);
    }
  }, [year, month]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const exportReport = async () => {
    setExporting(true); setError("");
    try {
      const report = await api.lawyer.earnings(true);
      const html = buildReportHtml({
        title: "تقرير الأرباح والسحوبات للمحامي",
        subtitle: "كشف شامل بالأرباح والعمولات والأرصدة وطلبات السحب المسجلة على الحساب.",
        generatedAt: reportTimestamp(),
        sections: [{ title: "ملخص الحساب المالي", rows: [
          ["إجمالي قيمة الاستشارات المدفوعة", moneyText(report.grossEarnings)], ["عمولة المنصة", moneyText(report.platformCommission)],
          ["حصة المكتب", moneyText(report.officeShareTotal)], ["صافي الأرباح الكلي", moneyText(report.totalBalance)],
          ["الرصيد المعلق بانتظار الاعتماد", moneyText(report.pendingBalance)], ["الأرباح المعتمدة", moneyText(report.availableBalance)],
          ["المتاح للسحب", moneyText(report.withdrawableBalance)], ["إجمالي ما تم تحويله", moneyText(report.withdrawnTotal)],
          ["نسبة المنصة", `${report.commissionPercent}%`], ["نسبة المكتب", `${report.officePercent}%`],
        ] }],
        tables: [
          { title: "تفاصيل الأرباح", columns: ["الاستشارة", "الإجمالي", "المنصة", "المكتب", "صافي المحامي", "الحالة", "التاريخ"], rows: report.earnings.map((item) => [`#${item.consultationNumber} · ${item.consultationTitle}`, moneyText(item.grossAmount), moneyText(item.commissionAmount), moneyText(item.officeAmount), moneyText(item.netAmount), statusText(item.status), dateText(item.createdAt)]) },
          { title: "طلبات السحب والتحويلات", columns: ["المبلغ", "الوسيلة", "الحالة", "تاريخ الطلب", "تاريخ التحويل", "ملاحظة الإدارة"], rows: report.withdrawals.map((item) => [moneyText(item.amount), item.method === "BANK" ? "تحويل بنكي" : item.method === "CARD" ? "فيزا" : "محفظة إلكترونية", statusText(item.status), dateText(item.createdAt), item.paidAt ? dateText(item.paidAt) : "—", item.adminNote || "—"]) },
        ],
        charts: [{ title: "إيرادات المحامي", type: "column", labels: report.earnings.map((item) => `#${item.consultationNumber}`), series: [{ label: "الإجمالي", color: colors.navy, values: report.earnings.map((item) => item.grossAmount) }, { label: "صافي المحامي", color: colors.green, values: report.earnings.map((item) => item.netAmount) }] }],
      });
      await exportReportPdf(html, "تقرير أرباح المحامي");
    } catch (caught) { setError(caught instanceof ApiError ? caught.message : "تعذر إنشاء تقرير PDF."); }
    finally { setExporting(false); }
  };

  const submit = async () => {
    if (!summary) return;
    const requested = Number(amount.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[^\d]/g, ""));
    if (!Number.isInteger(requested) || requested < summary.minimumWithdrawal || requested > summary.maximumWithdrawal) {
      setError(`اكتب مبلغًا من ${summary.minimumWithdrawal} إلى ${summary.maximumWithdrawal} جنيه.`);
      return;
    }
    if (destination.trim().length < 6) {
      setError("أدخل رقم المحفظة أو بيانات الحساب البنكي لاستلام التحويل.");
      return;
    }
    setSubmitting(true);
    setError("");
    setNotice("");
    try {
      await api.lawyer.requestWithdrawal({ amount: requested, method, destination: destination.trim() });
      setAmount("");
      setDestination("");
      setNotice("أُرسل طلب السحب إلى المدير العام للمراجعة. سيظهر التحديث هنا.");
      await load();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "تعذر إرسال طلب السحب.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Screen>
      <TopBar title="الأرباح والسحب" subtitle="توزيع الأرباح وطلبات التحويل" trailing={<BackButton fallback="/(tabs)/profile" />} />
      {error ? <ErrorNotice message={error} /> : null}
      {notice ? <Card><Text color={colors.green} weight="bold">{notice}</Text></Card> : null}
      <Card><Text weight="bold">فلترة الإيرادات</Text><View style={{ flexDirection: "row", gap: spacing.sm }}><Field label="السنة" value={year} onChangeText={setYear} keyboardType="number-pad" /><Field label="الشهر" value={month} onChangeText={setMonth} keyboardType="number-pad" /></View><Text size={12} color={colors.muted}>اترك الحقول فارغة لعرض كل الفترات.</Text></Card>
      <Button title="طباعة تقرير الأرباح والسحب PDF" variant="outline" loading={exporting} disabled={!summary} onPress={() => void exportReport()} />
      {loading ? <Text color={colors.muted}>جارٍ تحميل الرصيد…</Text> : null}
      {summary ? (
        <>
          <ChartPanel title="إيرادات المحامي حسب العملية" labels={summary.earnings.map((item) => `#${item.consultationNumber}`)} type="column" money series={[{ label: "الإجمالي", color: colors.navy, values: summary.earnings.map((item) => item.grossAmount) }, { label: "صافي المحامي", color: colors.green, values: summary.earnings.map((item) => item.netAmount) }]} />
          <View style={{ gap: spacing.sm }}>
            <Money label="إجمالي قيمة الاستشارات المدفوعة" amount={summary.grossEarnings} />
            {summary.officeShareTotal > 0 ? <Money label="إجمالي حصة المكتب من استشاراتك" amount={summary.officeShareTotal} /> : null}
            <Money label="صافي أرباحك الكلي" amount={summary.totalBalance} />
            <Money label="رصيد معلق بانتظار اعتماد الإدارة" amount={summary.pendingBalance} accent={colors.orange} />
            <Money label="أرباح معتمدة" amount={summary.availableBalance} accent={colors.green} />
            <Money label="المتاح لطلب السحب" amount={summary.withdrawableBalance} accent={colors.navy} />
            <Money label="مبالغ تم تحويلها لك" amount={summary.withdrawnTotal} />
          </View>
          <Card>
            <Text size={17} weight="bold">طلب سحب</Text>
            <Text size={12} color={colors.muted}>حدود الطلب: {formatEGP(summary.minimumWithdrawal)} إلى {formatEGP(summary.maximumWithdrawal)}. يراجعه المدير العام، ثم يسجل التحويل بعد إرساله.</Text>
            <Field label="المبلغ بالجنيه" value={amount} onChangeText={setAmount} keyboardType="number-pad" placeholder="مثال: 1500" />
            <View style={{ flexDirection: "row", gap: spacing.sm }}>
              <Button title="محفظة إلكترونية" variant={method === "WALLET" ? "primary" : "outline"} onPress={() => setMethod("WALLET")} />
              <Button title="تحويل بنكي" variant={method === "BANK" ? "primary" : "outline"} onPress={() => setMethod("BANK")} />
              <Button title="فيزا" variant={method === "CARD" ? "primary" : "outline"} onPress={() => setMethod("CARD")} />
            </View>
            <Field label={method === "WALLET" ? "رقم المحفظة" : method === "CARD" ? "رقم الفيزا وبياناتها" : "بيانات الحساب البنكي / IBAN"} value={destination} onChangeText={setDestination} autoCapitalize="none" />
            <Button title="إرسال طلب السحب للمراجعة" loading={submitting} disabled={summary.withdrawableBalance < summary.minimumWithdrawal} onPress={() => void submit()} />
            {summary.withdrawableBalance < summary.minimumWithdrawal ? <Text size={12} color={colors.muted}>لا يوجد رصيد متاح يكفي الحد الأدنى للسحب.</Text> : null}
          </Card>
          <Card>
            <Text size={17} weight="bold">طلبات السحب والتحويلات</Text>
            {summary.withdrawals.length ? summary.withdrawals.map((item) => (
              <View key={item.id} style={{ paddingVertical: spacing.xs, borderBottomWidth: 1, borderBottomColor: colors.border }}>
                <Text weight="bold">{formatEGP(item.amount)} · {withdrawalStatus[item.status]}</Text>
                <Text size={12} color={colors.muted}>{item.method === "WALLET" ? "محفظة إلكترونية" : item.method === "CARD" ? "فيزا" : "تحويل بنكي"} · {formatDateTime(item.createdAt)}</Text>
                {item.adminNote ? <Text size={12} color={colors.red}>ملاحظة الإدارة: {item.adminNote}</Text> : null}
              </View>
            )) : <Text color={colors.muted}>لم ترسل طلبات سحب بعد.</Text>}
          </Card>
          <Card>
            <Text size={17} weight="bold">تفاصيل الأرباح</Text>
            {summary.earnings.length ? summary.earnings.map((item) => (
              <View key={item.id} style={{ paddingVertical: spacing.xs, borderBottomWidth: 1, borderBottomColor: colors.border }}>
                <Text weight="bold">#{item.consultationNumber} · {item.consultationTitle}</Text>
                <Text size={12} color={colors.muted}>مستحق المحامي {formatEGP(item.netAmount)}</Text>
                <Text size={12} color={item.status === "AVAILABLE" ? colors.green : colors.orange} weight="bold">صافي {formatEGP(item.netAmount)} · {item.status === "AVAILABLE" ? "معتمد" : item.status === "PENDING" ? "معلق" : "ملغي"}</Text>
              </View>
            )) : <Text color={colors.muted}>ستظهر الأرباح بعد تأكيد دفع الاستشارات.</Text>}
          </Card>
        </>
      ) : null}
    </Screen>
  );
}

function Money({ label, amount, accent = colors.ink }: { label: string; amount: number; accent?: string }) {
  return <Card style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}><Text size={13} color={colors.muted}>{label}</Text><Text size={16} weight="bold" color={accent}>{formatEGP(amount)}</Text></Card>;
}
