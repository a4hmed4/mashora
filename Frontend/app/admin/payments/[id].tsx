import { useCallback, useState } from "react";
import { useFocusEffect, useLocalSearchParams } from "expo-router";
import { BackButton, Card, ErrorNotice, Screen, Text, TopBar } from "@/components/ui";
import { api, ApiError } from "@/api/client";
import { formatDateTime, formatEGP } from "@/format";
import type { TransactionRecord } from "@/types/api";
import { colors } from "@/theme";

const labels: Record<string, string> = { CARD: "بطاقة بنكية", WALLET: "محفظة إلكترونية", FAWRY: "فوري", PENDING: "قيد الانتظار", PAID: "مدفوعة", FAILED: "فشلت", REFUNDED: "مستردة" };

export default function AdminPaymentDetailScreen() {
  const params = useLocalSearchParams<{ id: string }>();
  const id = Number(Array.isArray(params.id) ? params.id[0] : params.id);
  const [payment, setPayment] = useState<TransactionRecord | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try { setPayment(await api.admin.paymentDetail(id)); }
    catch (caught) { setError(caught instanceof ApiError ? caught.message : "تعذر تحميل تفاصيل الدفع."); }
  }, [id]);
  useFocusEffect(useCallback(() => { if (id) void load(); }, [id, load]));
  return <Screen>
    <TopBar title="تفاصيل عملية الدفع" trailing={<BackButton fallback="/admin/payments" />} />
    {error ? <ErrorNotice message={error} /> : null}
    {payment ? <Card>
      <Text size={17} weight="bold">{payment.consultationTitle || `عملية دفع #${payment.id}`}</Text>
      <Text>المبلغ: {formatEGP(payment.amount)} {payment.currency}</Text>
      <Text>الحالة: {labels[payment.status] || payment.status}</Text>
      <Text>طريقة الدفع: {labels[payment.method] || payment.method}</Text>
      <Text>مزود الدفع: {payment.provider}</Text>
      <Text size={12} color={colors.muted}>مرجع العملية: {payment.providerRef}</Text>
      <Text size={12} color={colors.muted}>العميل: {payment.clientName || "—"}</Text>
      <Text size={12} color={colors.muted}>المحامي: {payment.lawyerName || "—"}</Text>
      <Text size={12} color={colors.muted}>الاستشارة: {payment.consultationNumber ? `#${payment.consultationNumber}` : "—"} · {payment.consultationStatus || "—"}</Text>
      <Text size={12} color={colors.muted}>تاريخ الإنشاء: {formatDateTime(payment.createdAt)}</Text>
      {payment.clientPaymentDetails ? <Text>بيانات الدفع التي أدخلها العميل: {payment.clientPaymentDetails}</Text> : null}
      <Text>تأكيد المبلغ من العميل: {payment.clientConfirmedAmount ? "نعم" : "لا"}</Text>
      <Text>إثبات الدفع: {payment.proofAttachmentId ? `ملف رقم ${payment.proofAttachmentId}` : "غير مرفوع"}</Text>
      {payment.proofSubmittedAt ? <Text size={12} color={colors.muted}>وقت رفع الإثبات: {formatDateTime(payment.proofSubmittedAt)}</Text> : null}
    </Card> : null}
  </Screen>;
}
