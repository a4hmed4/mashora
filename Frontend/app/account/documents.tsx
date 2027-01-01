import { useCallback, useState } from "react";
import { Image, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { api, ApiError } from "@/api/client";
import { BackButton, Button, Card, ErrorNotice, Screen, Text, TopBar } from "@/components/ui";
import { openFileInApp } from "@/files/openInApp";
import type { User } from "@/types/api";
import { colors, radii, spacing } from "@/theme";

export default function AccountDocumentsScreen() {
  const [profile, setProfile] = useState<User | null>(null);
  const [error, setError] = useState("");
  const [urls, setUrls] = useState<Record<number, string>>({});
  const load = useCallback(async () => { try { const value = await api.auth.me(); setProfile(value); setError(""); } catch (caught) { setError(caught instanceof ApiError ? caught.message : "تعذر تحميل المستندات."); } }, []);
  useFocusEffect(useCallback(() => { void load(); }, [load]));
  const open = async (id: number) => { try { const file = await api.uploads.download(id); await openFileInApp(file.downloadUrl); } catch (caught) { setError(caught instanceof ApiError ? caught.message : "تعذر فتح المستند."); } };
  const preview = async (id: number) => { try { const file = await api.uploads.download(id); setUrls((current) => ({ ...current, [id]: file.downloadUrl })); } catch { setError("تعذر تحميل معاينة الملف."); } };
  const identity = profile?.identityProfile;
  const images = identity ? [["وجه البطاقة", identity.frontAttachmentId], ["ظهر البطاقة", identity.backAttachmentId], ["صورة الوجه الأمامية", identity.selfieFrontAttachmentId], ["صورة الجانب الأيمن", identity.selfieRightAttachmentId], ["صورة الجانب الأيسر", identity.selfieLeftAttachmentId]].filter((item): item is [string, number] => Boolean(item[1])) : [];
  return <Screen><TopBar title="المستندات والتوثيقات" subtitle="ملفات الحساب وحالة اعتمادها" trailing={<BackButton fallback="/(tabs)/profile" />} />
    {error ? <ErrorNotice message={error} /> : null}
    <Card><Text size={16} weight="bold">مستندات الهوية</Text><Text size={12} color={colors.muted}>تظل الصور مخفية حتى تطلب عرضها.</Text>{images.map(([label, id]) => <View key={id} style={{ gap: spacing.xs, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.sm }}><Text weight="bold">{label}</Text><Text size={12} color={identity?.verified ? colors.green : colors.orange} weight="bold">{identity?.verified ? "✓ تم الاعتماد" : "بانتظار الاعتماد"}</Text>{urls[id] ? <Image source={{ uri: urls[id] }} resizeMode="contain" style={{ width: "100%", height: 180, borderRadius: radii.sm, backgroundColor: colors.canvas }} /> : <Button title="إظهار الملف" variant="outline" onPress={() => void preview(id)} />}</View>)}</Card>
    <Card><Text size={16} weight="bold">المستندات المرفوعة</Text>{profile?.registrationDocuments?.length ? profile.registrationDocuments.map((document) => <View key={document.attachmentId} style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.sm, gap: 4 }}><Text weight="bold">{document.fileName || (document.kind === "LAWYER_BAR_CARD" ? "كارنيه النقابة" : "ترخيص المكتب")}</Text><Text size={12} color={document.verified ? colors.green : colors.orange} weight="bold">{document.verified ? "✓ تم الاعتماد" : "بانتظار الاعتماد"}</Text><Button title="فتح الملف" variant="outline" onPress={() => void open(document.attachmentId)} /></View>) : <Text color={colors.muted}>لا توجد مستندات مرفوعة.</Text>}</Card>
  </Screen>;
}
