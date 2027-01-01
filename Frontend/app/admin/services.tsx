import { useCallback, useState } from "react";
import { useFocusEffect } from "expo-router";
import { Alert, View } from "react-native";
import { api, ApiError } from "@/api/client";
import { BackButton, Button, Card, ErrorNotice, Field, Screen, Text, TopBar } from "@/components/ui";
import type { LawyerService } from "@/types/api";
import { colors } from "@/theme";

const statusLabel = { PENDING: "بانتظار الاعتماد", APPROVED: "معتمدة", REJECTED: "مرفوضة" } as const;

export default function AdminServicesScreen() {
  const [items, setItems] = useState<LawyerService[]>([]);
  const [reason, setReason] = useState<Record<number, string>>({});
  const [error, setError] = useState("");
  const load = useCallback(async () => { try { setError(""); setItems((await api.admin.services()).results); } catch (caught) { setError(caught instanceof ApiError ? caught.message : "تعذر تحميل خدمات المحامين."); } }, []);
  useFocusEffect(useCallback(() => { void load(); }, [load]));
  const moderate = async (service: LawyerService, action: "approve" | "reject") => {
    if (action === "reject" && !reason[service.id]?.trim()) { setError("اكتب سبب رفض الخدمة أولاً."); return; }
    try { await api.admin.moderateService(service.id, action, reason[service.id] ?? ""); await load(); Alert.alert("تمت العملية", action === "approve" ? "تم اعتماد الخدمة." : "تم رفض الخدمة وإرسال السبب للمحامي."); }
    catch (caught) { setError(caught instanceof ApiError ? caught.message : "تعذر تنفيذ العملية."); }
  };
  return <Screen><TopBar title="خدمات المحامين" subtitle="مراجعة واعتماد الخدمات المنشورة" trailing={<BackButton fallback="/(tabs)" />} />
    {error ? <ErrorNotice message={error} /> : null}
    {!items.length && !error ? <Text color={colors.muted}>لا توجد خدمات للمراجعة.</Text> : null}
    {items.map((service) => <Card key={service.id} style={{ gap: 6 }}><Text size={17} weight="bold">{service.title}</Text><Text size={12} color={colors.muted}>{service.lawyerName} · {service.specialty} · {statusLabel[service.moderationStatus]}</Text><Text>{service.details}</Text>{service.rejectionReason ? <Text size={12} color={colors.red}>سبب الرفض: {service.rejectionReason}</Text> : null}<Field label="سبب الرفض للمحامي" value={reason[service.id] ?? ""} onChangeText={(value) => setReason((current) => ({ ...current, [service.id]: value }))} multiline /><View style={{ flexDirection: "row", gap: 8 }}><Button title="اعتماد الخدمة" onPress={() => void moderate(service, "approve")} /><Button title="رفض وحذف" variant="danger" onPress={() => void moderate(service, "reject")} /></View></Card>)}
  </Screen>;
}
