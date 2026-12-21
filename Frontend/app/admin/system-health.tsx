import { useCallback, useEffect, useState } from "react";
import { useFocusEffect } from "expo-router";
import { api, ApiError } from "@/api/client";
import { BackButton, Button, Card, EmptyState, ErrorNotice, Screen, Text, TopBar } from "@/components/ui";
import { formatDateTime } from "@/format";
import type { AdminSystemHealth, ServiceHealth, ServiceHealthStatus } from "@/types/api";
import { colors, spacing } from "@/theme";

const serviceLabels: Record<keyof AdminSystemHealth["services"], string> = {
  api: "واجهة API",
  backend: "خادم Django",
  database: "قاعدة البيانات PostgreSQL",
  redis: "Redis",
  celeryWorker: "عامل مهام Celery",
  celeryBeat: "الجدولة Celery Beat",
  storage: "تخزين الملفات MinIO / S3",
  payments: "بوابة الدفع",
};

export default function AdminSystemHealthScreen() {
  const [health, setHealth] = useState<AdminSystemHealth | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [updatedAt, setUpdatedAt] = useState("");
  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const result = await api.admin.systemHealth();
      setHealth(result); setUpdatedAt(result.checkedAt);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "تعذر فحص الخدمات المتصلة.");
    } finally { setLoading(false); }
  }, []);
  useFocusEffect(useCallback(() => { void load(); }, [load]));
  useEffect(() => {
    const timer = setInterval(() => { if (!loading) void load(); }, 30000);
    return () => clearInterval(timer);
  }, [load, loading]);

  return <Screen>
    <TopBar title="حالة خدمات المنصة" subtitle="فحص اتصال الخوادم والخدمات الأساسية" trailing={<BackButton fallback="/admin" />} />
    {error ? <ErrorNotice message={error} /> : null}
    {health ? <>
      <Card style={{ gap: 5, borderWidth: 1, borderColor: statusColor(health.status) }}>
        <Text size={19} weight="bold" color={statusColor(health.status)}>الحالة العامة: {statusLabel(health.status)}</Text>
        <Text size={11} color={colors.muted}>آخر فحص: {formatDateTime(updatedAt)}</Text>
        <Text size={11} color={colors.muted}>يُحدّث الفحص تلقائياً كل 30 ثانية عند بقاء الصفحة مفتوحة.</Text>
      </Card>
      {Object.entries(health.services).map(([key, service]) => (
        <ServiceCard key={key} title={serviceLabels[key as keyof AdminSystemHealth["services"]]} service={service} />
      ))}
    </> : null}
    {!health && loading ? <EmptyState title="جارٍ فحص الخدمات" hint="يتم اختبار اتصال قاعدة البيانات وRedis والخدمات المرتبطة." /> : null}
    <Card style={{ gap: spacing.xs }}>
      <Text weight="bold">ملاحظات الحالة</Text>
      <Text size={11} color={colors.muted}>حالة الدفع تعرض إعداد المزود واتصال خادمه. لا يتم تنفيذ معاملة أو طلب دفع حقيقي أثناء الفحص.</Text>
      <Text size={11} color={colors.muted}>حالة ملفات التخزين تختبر الوصول إلى الـ bucket فقط، ولا تعرض بيانات الاعتماد أو عنوان الاتصال.</Text>
    </Card>
    <Button title="إعادة الفحص الآن" loading={loading} variant="outline" onPress={() => void load()} />
  </Screen>;
}

function ServiceCard({ title, service }: { title: string; service: ServiceHealth }) {
  const color = statusColor(service.status);
  return <Card style={{ gap: 4 }}>
    <Text size={15} weight="bold">{title}</Text>
    <Text size={12} weight="bold" color={color}>{statusLabel(service.status)}</Text>
    <Text size={12} color={colors.muted}>{service.message}</Text>
    {service.provider ? <Text size={11} color={colors.muted}>المزود: {service.provider}</Text> : null}
    {service.version ? <Text size={11} color={colors.muted}>Django {service.version} · Python {service.pythonVersion}</Text> : null}
  </Card>;
}

function statusLabel(status: ServiceHealthStatus | AdminSystemHealth["status"]) {
  return ({ UP: "تعمل", DEGRADED: "تعمل جزئياً", DOWN: "متوقفة أو غير متاحة", NOT_CONFIGURED: "غير مكتملة الإعداد" } as Record<string, string>)[status] ?? status;
}
function statusColor(status: ServiceHealthStatus | AdminSystemHealth["status"]) {
  return status === "UP" ? colors.green : status === "DEGRADED" || status === "NOT_CONFIGURED" ? colors.orange : colors.red;
}
