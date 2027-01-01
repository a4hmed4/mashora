import { useCallback, useState } from "react";
import { router, useFocusEffect } from "expo-router";
import { Pressable } from "react-native";
import { BackButton, Card, EmptyState, ErrorNotice, Screen, Text, TopBar } from "@/components/ui";
import { api, ApiError } from "@/api/client";
import { formatDateTime, formatEGP } from "@/format";
import type { TransactionRecord } from "@/types/api";
import { colors } from "@/theme";

const statusLabels: Record<TransactionRecord["status"], string> = {
  PENDING: "قيد الانتظار",
  PAID: "مدفوعة",
  FAILED: "فشلت",
  REFUNDED: "مستردة",
};

const methodLabels: Record<TransactionRecord["method"], string> = {
  CARD: "بطاقة بنكية",
  WALLET: "محفظة إلكترونية",
  FAWRY: "فوري",
};

export default function AdminPaymentsScreen() {
  const [items, setItems] = useState<TransactionRecord[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setError("");
      setItems((await api.admin.transactions()).results);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "تعذر تحميل المدفوعات.");
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  return (
    <Screen>
      <TopBar title="المدفوعات" subtitle="متابعة حالات عمليات الدفع" trailing={<BackButton fallback="/admin" />} />
      {error ? <ErrorNotice message={error} /> : null}
      {!items.length && !loading ? <EmptyState title="لا توجد عمليات دفع" /> : null}
      {items.map((item) => (
        <Pressable key={item.id} onPress={() => router.push({ pathname: "/admin/payments/[id]", params: { id: String(item.id) } })} accessibilityRole="button">
        <Card>
          <Text weight="bold" color={colors.navy}>{item.consultationTitle || `عملية دفع #${item.id}`}</Text>
          <Text size={12} color={colors.muted}>{item.clientName || "عميل"} · {item.lawyerName || "لم يعيّن محامٍ"}</Text>
          <Text size={12} color={colors.muted}>{item.consultationNumber ? `استشارة #${item.consultationNumber} · ` : ""}{methodLabels[item.method]} · {item.provider}</Text>
          <Text size={13} weight="bold">{formatEGP(item.amount)}</Text>
          <Text size={12} weight="bold" color={item.status === "PAID" ? colors.green : item.status === "FAILED" ? colors.red : colors.orange}>{statusLabels[item.status]}</Text>
          <Text size={11} color={colors.muted}>{formatDateTime(item.createdAt)}</Text>
        </Card>
        </Pressable>
      ))}
      {loading ? <Text color={colors.muted}>جارٍ تحميل المدفوعات…</Text> : null}
    </Screen>
  );
}
