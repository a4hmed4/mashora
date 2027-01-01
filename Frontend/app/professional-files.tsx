import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { api, ApiError, cursorFromNext } from "@/api/client";
import { useAuth } from "@/auth/AuthProvider";
import { Card, ErrorNotice, Screen, Text, TopBar } from "@/components/ui";
import { formatDateTime } from "@/format";
import { openFileInApp } from "@/files/openInApp";
import { colors, radii, spacing } from "@/theme";
import type { ProfessionalFileRecord } from "@/types/api";

export default function ProfessionalFilesScreen() {
  const { user } = useAuth();
  const [files, setFiles] = useState<ProfessionalFileRecord[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async (cursor?: string) => {
    try {
      setError("");
      const page = await api.professionalFiles.list(cursor);
      setFiles((current) => cursor ? [...current, ...page.results] : page.results);
      setNext(page.next);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "تعذر تحميل سجل الملفات.");
    } finally { setLoading(false); }
  }, []);

  useFocusEffect(useCallback(() => { setLoading(true); void load(); }, [load]));

  const open = async (file: ProfessionalFileRecord) => {
    try { await openFileInApp((await api.uploads.download(file.id)).downloadUrl); }
    catch (caught) { setError(caught instanceof ApiError ? caught.message : "تعذر فتح الملف."); }
  };

  return <Screen>
    <TopBar title="ملفات القضايا" subtitle={user?.role === "LAW_OFFICE" ? "ملفات استشارات المكتب" : "ملفات استشاراتي"} />
    <Text size={12} color={colors.muted}>السجلات الظاهرة تخص الاستشارات المسندة إليك أو إلى محامي مكتبك فقط.</Text>
    {error ? <ErrorNotice message={error} /> : null}
    {loading ? <ActivityIndicator color={colors.navy} /> : null}
    {!loading && !files.length ? <Card><Text weight="bold">لا توجد ملفات استشارات</Text><Text size={12} color={colors.muted}>ستظهر الملفات بعد رفعها داخل استشارة مسندة إليك.</Text></Card> : null}
    {files.map((file) => <Pressable key={file.id} onPress={() => void open(file)} style={styles.fileCard}>
      <View style={styles.fileVisual}><Text size={26} color={colors.navy}>▤</Text><Text size={10} color={colors.muted}>{file.mimeType || "FILE"}</Text></View>
      <View style={styles.fileInfo}><Text weight="bold" color={colors.navy} numberOfLines={2}>{file.fileName}</Text><Text size={11} color={colors.muted}>{Math.ceil(file.sizeBytes / 1024)} KB · اضغط لفتح الملف</Text></View>
      <Text size={12}>استشارة #{file.consultation.publicNumber} · {file.consultation.title}</Text>
      <Text size={12} color={colors.muted}>صاحبها: {file.owner.name} · {file.owner.phone || file.owner.email || "بيانات اتصال غير متاحة"}</Text>
      <Text size={11} color={colors.muted}>{file.consultation.specialty} · {file.consultation.status} · {formatDateTime(file.createdAt)}</Text>
      <Text size={12} color={colors.navy} weight="bold">فتح الملف</Text>
    </Pressable>)}
    {next ? <Pressable onPress={() => { const cursor = cursorFromNext(next); if (cursor) void load(cursor); }} style={styles.more}><Text color={colors.navy} weight="bold">تحميل ملفات أكثر</Text></Pressable> : null}
  </Screen>;
}

const styles = StyleSheet.create({
  fileCard: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radii.md, padding: spacing.md, gap: 7 },
  fileVisual: { width: 72, height: 68, borderRadius: radii.sm, backgroundColor: colors.canvas, alignItems: "center", justifyContent: "center", gap: 3 },
  fileInfo: { gap: 3 },
  more: { alignItems: "center", padding: spacing.md },
});
