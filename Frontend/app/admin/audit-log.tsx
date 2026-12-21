import { useCallback, useState } from "react";
import { useFocusEffect } from "expo-router";
import { api, ApiError, cursorFromNext } from "@/api/client";
import { BackButton, Button, Card, EmptyState, ErrorNotice, Field, Screen, Text, TopBar } from "@/components/ui";
import { formatDateTime } from "@/format";
import type { AdminAuditRecord } from "@/types/api";
import { colors } from "@/theme";

export default function AdminAuditLogScreen() {
  const [items, setItems] = useState<AdminAuditRecord[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [action, setAction] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const load = useCallback(async (after?: string, append = false) => {
    setLoading(true); setError("");
    try {
      const page = await api.admin.auditLog(after, action.trim() || undefined);
      setItems((old) => append ? [...old, ...page.results] : page.results); setNext(page.next);
    } catch (caught) { setError(caught instanceof ApiError ? caught.message : "تعذر تحميل سجل النظام."); }
    finally { setLoading(false); }
  }, [action]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));
  return <Screen>
    <TopBar title="سجل إجراءات النظام" subtitle="تتبع التغييرات الإدارية والمالية" trailing={<BackButton fallback="/(tabs)" />} />
    <Field label="تصفية بنوع الإجراء" value={action} onChangeText={setAction} placeholder="مثال: payment أو lawyer" autoCapitalize="none" onSubmitEditing={() => void load()} />
    <Button title="تطبيق التصفية" variant="outline" onPress={() => void load()} />
    {error ? <ErrorNotice message={error} /> : null}
    {items.map((item) => <Card key={item.id} style={{ gap: 4 }}>
      <Text weight="bold">{actionLabel(item.action)}</Text>
      <Text size={12} color={colors.muted}>{item.actorName} · {roleLabel(item.actorRole)}</Text>
      <Text size={12}>العنصر: {item.objectType} · {item.objectId}</Text>
      <Text size={11} color={colors.muted}>{formatDateTime(item.createdAt)}</Text>
    </Card>)}
    {!items.length && !loading ? <EmptyState title="لا توجد إجراءات مسجلة" hint="ستظهر هنا أحداث الإدارة والتمويل." /> : null}
    {loading ? <Text color={colors.muted}>جارٍ التحميل…</Text> : null}
    {next ? <Button title="تحميل المزيد" variant="outline" onPress={() => { const after = cursorFromNext(next); if (after) void load(after, true); }} /> : null}
    <Button title="تحديث السجل" variant="outline" onPress={() => void load()} />
  </Screen>;
}

function actionLabel(value: string) { return value.replaceAll(".", " · ").replaceAll("_", " "); }
function roleLabel(value: string) { return ({ ADMIN: "مدير النظام", MANAGER: "مدير", SYSTEM: "النظام" } as Record<string, string>)[value] ?? value; }
