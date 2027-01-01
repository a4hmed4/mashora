import { useCallback, useState } from "react";
import { ActivityIndicator, Pressable } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { api, ApiError, cursorFromNext } from "@/api/client";
import { BackButton, Button, Card, ErrorNotice, Screen, Text, TopBar } from "@/components/ui";
import { consultationNumber, formatDateTime, formatEGP } from "@/format";
import type { Payment } from "@/types/api";
import { colors, spacing } from "@/theme";
import { buildReportHtml, exportReportPdf, moneyText, reportTimestamp, statusText } from "@/reports/pdf";

const labels = { PENDING: "بانتظار تأكيد الدفع", PAID: "تم الدفع", FAILED: "تعذر الدفع", REFUNDED: "تم رد المبلغ" } as const;
const methods = { CARD: "بطاقة بنكية", WALLET: "محفظة إلكترونية", FAWRY: "فوري" } as const;

export default function PaymentsScreen() {
  const [items, setItems] = useState<Payment[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async (cursor?: string, append = false) => {
    try {
      setError("");
      const page = await api.payments.mine(cursor);
      setItems((current) => append ? [...current, ...page.results] : page.results);
      setNext(page.next);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "تعذر تحميل سجل المدفوعات.");
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const loadMore = () => {
    const cursor = cursorFromNext(next);
    if (!cursor || loadingMore) return;
    setLoadingMore(true);
    void load(cursor, true);
  };

  const exportPayment = async (payment: Payment) => {
    const html = buildReportHtml({
      title: "إيصال عملية دفع",
      subtitle: "بيانات الدفع الخاصة بالاستشارة والحساب المستفيد.",
      generatedAt: reportTimestamp(),
      sections: [{ title: "بيانات العملية", rows: [
        ["رقم الاستشارة", consultationNumber(payment.consultationNumber)], ["الخدمة / الاستشارة", payment.consultationTitle],
        ["المبلغ", moneyText(payment.amount)], ["طريقة الدفع", methods[payment.method]], ["الحالة", statusText(payment.status)],
        ["مزود الدفع", payment.provider], ["مرجع العملية", payment.providerRef], ["تاريخ العملية", new Date(payment.createdAt).toLocaleString("ar-EG")],
        ["بيانات المحول", payment.clientPaymentDetails || "غير مضافة"],
        ["الحساب المحول إليه", payment.recipientPaymentDetails ? payment.recipientPaymentDetails.accountName + " · " + (payment.recipientPaymentDetails.accountNumber || payment.recipientPaymentDetails.iban) : "غير متاح"],
      ] }],
    });
    await exportReportPdf(html, `إيصال دفع ${payment.consultationNumber}`);
  };

  return (
    <Screen>
      <TopBar title="الرصيد" subtitle="سجل عمليات الدفع والاستشارات" trailing={<BackButton fallback="/(tabs)" />} />
      <Card style={{ gap: spacing.xs }}>
        <Text size={15} weight="bold">مدفوعات الاستشارات</Text>
        <Text size={12} color={colors.muted}>تابع حالة الدفع والمبلغ وطريقة السداد لكل استشارة.</Text>
      </Card>
      {error ? <ErrorNotice message={error} /> : null}
      {loading ? <ActivityIndicator color={colors.navy} style={{ marginTop: spacing.md }} /> : null}
      {!loading && !error && !items.length ? <Card><Text color={colors.muted}>لا توجد عمليات دفع حتى الآن. عند استلام عرض سعر، ستظهر تفاصيل الدفع في صفحة الاستشارة.</Text></Card> : null}
      {error ? <Button title="إعادة المحاولة" variant="outline" onPress={() => { setLoading(true); void load(); }} /> : null}
      {items.map((payment) => (
        <Pressable key={payment.id} onPress={() => router.push({ pathname: "/consultations/[id]", params: { id: payment.consultationId } })}>
          <Card style={{ gap: spacing.xs }}>
            <Text weight="bold">{consultationNumber(payment.consultationNumber)} · {payment.consultationTitle}</Text>
            <Text size={18} weight="bold" color={colors.navy}>{formatEGP(payment.amount)}</Text>
            <Text size={12} color={payment.status === "PAID" ? colors.green : payment.status === "FAILED" || payment.status === "REFUNDED" ? colors.red : colors.orange} weight="bold">{labels[payment.status]}</Text>
            <Text size={12} color={colors.muted}>{methods[payment.method]} · {formatDateTime(payment.createdAt)}</Text>
            {payment.clientPaymentDetails ? <Text size={12}>المحول: {payment.clientPaymentDetails}</Text> : null}
            {payment.recipientPaymentDetails ? <Text size={12} color={colors.muted}>المستفيد: {payment.recipientPaymentDetails.accountName} · {payment.recipientPaymentDetails.accountNumber || payment.recipientPaymentDetails.iban}</Text> : null}
            <Button title="تنزيل إيصال PDF" variant="outline" onPress={() => void exportPayment(payment)} />
            {payment.status === "PENDING" ? <Text size={12} color={colors.navy}>اضغط لفتح الاستشارة ومتابعة الدفع</Text> : null}
          </Card>
        </Pressable>
      ))}
      {next ? <Pressable disabled={loadingMore} onPress={loadMore} style={{ padding: spacing.md, alignItems: "center" }}>
        <Text color={colors.navy} weight="bold">{loadingMore ? "جارٍ التحميل…" : "عرض عمليات أقدم"}</Text>
      </Pressable> : null}
    </Screen>
  );
}
