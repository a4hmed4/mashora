import { router } from "expo-router";
import * as DocumentPicker from "expo-document-picker";
import { useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { ApiError, api, getLocalFileSize } from "@/api/client";
import { BackButton, Button, Card, ErrorNotice, Field, Screen, Text, TopBar } from "@/components/ui";
import type { Specialty } from "@/types/api";
import { colors, radii, spacing } from "@/theme";
import { useAuth } from "@/auth/AuthProvider";

const options: { value: Specialty; label: string; glyph: string }[] = [
  { value: "CRIMINAL", label: "الجنائي", glyph: "ج" },
  { value: "CIVIL", label: "المدني", glyph: "م" },
  { value: "FAMILY", label: "الأحوال الشخصية", glyph: "أ" },
  { value: "COMMERCIAL", label: "الشركات والتجاري", glyph: "ت" },
  { value: "REAL_ESTATE", label: "العقاري", glyph: "ع" },
  { value: "LABOR", label: "العمالي", glyph: "ع" },
];

type PreparedAttachment = { id: number; name: string; kind: "DOCUMENT" };

export default function CreateConsultationScreen() {
  const { user } = useAuth();
  const params = useLocalSearchParams<{ specialty?: string; serviceId?: string; serviceTitle?: string }>();
  const initialSpecialty = options.some((item) => item.value === params.specialty)
    ? (params.specialty as Specialty)
    : null;
  const [specialty, setSpecialty] = useState<Specialty | null>(initialSpecialty);
  const [initialPrice, setInitialPrice] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [attachments, setAttachments] = useState<PreparedAttachment[]>([]);

  useEffect(() => {
    if (initialSpecialty) setSpecialty(initialSpecialty);
  }, [initialSpecialty, params.serviceTitle]);

  const chooseAttachments = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: "*/*",
        copyToCacheDirectory: true,
        multiple: true,
      });
      if (result.canceled) return;
      setLoading(true);
      setError("");
      const uploaded: PreparedAttachment[] = [];
      for (const file of result.assets) {
        const mimeType = file.mimeType?.toLowerCase() || "application/octet-stream";
        const kind = "DOCUMENT" as const;
        const size = await getLocalFileSize(file.uri, file.size);
        if (!size || size > 100 * 1024 * 1024) {
          throw new Error("حجم الملف يجب ألا يتجاوز 100 ميجابايت.");
        }
        const attachmentId = (await api.uploads.directUpload(file.uri, file.name, mimeType)).attachmentId;
        uploaded.push({ id: attachmentId, name: file.name, kind });
      }
      setAttachments((current) => [...current, ...uploaded]);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : caught instanceof Error ? caught.message : "تعذر رفع المرفقات.");
    } finally {
      setLoading(false);
    }
  };

  const submit = async () => {
    if (!user?.isVerified) { router.push("/account/verification"); return; }
    const amount = Number(initialPrice.replace(/[^\d]/g, ""));
    if (!specialty || !Number.isInteger(amount) || amount < 100 || amount > 5000) {
      setError("اختر الفئة وحدد سعراً مبدئياً بين 100 و5000 جنيه.");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const consultation = await api.consultations.create({
        specialty,
        initialPrice: amount,
        attachmentIds: attachments.map((item) => item.id),
        ...(params.serviceId ? { lawyerServiceId: Number(params.serviceId) } : {}),
      });
      router.replace({ pathname: "/consultations/[id]", params: { id: consultation.id } });
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "تعذر إرسال الطلب.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Screen>
      <TopBar title="طلب استشارة" subtitle="أخبرنا بما تحتاج إليه" trailing={<BackButton fallback="/(tabs)/consultations" />} />
      <Card style={styles.intro}>
        <View style={styles.introIcon}><Text size={20} color={colors.gold} weight="bold">م</Text></View>
        <Text size={16} weight="bold">طلبك خاص وآمن</Text>
        <Text color={colors.muted}>لن يظهر وصف قضيتك إلا للمحامي الذي يقبل الاستشارة والأشخاص المخولين.</Text>
      </Card>
      {params.serviceTitle ? <Card style={{ borderColor: colors.gold, backgroundColor: colors.goldSoft }}><Text weight="bold">الخدمة المختارة: {params.serviceTitle}</Text><Text size={12} color={colors.muted}>سيصل طلبك إلى المحامي مقدم هذه الخدمة.</Text></Card> : null}
      <View style={styles.fieldGroup}>
        <Text weight="bold">اختر التخصص القانوني</Text>
        <View style={styles.specialties}>
          {options.map((option) => (
            <Pressable
              key={option.value}
              onPress={() => setSpecialty(option.value)}
              style={[styles.specialty, specialty === option.value && styles.selectedSpecialty]}
            >
              <View style={[styles.specialtyGlyph, specialty === option.value && styles.selectedGlyph]}>
                <Text weight="bold" color={specialty === option.value ? colors.surface : colors.navy}>{option.glyph}</Text>
              </View>
              <Text size={12} weight={specialty === option.value ? "bold" : "medium"}>{option.label}</Text>
            </Pressable>
          ))}
        </View>
      </View>
      <Field label="السعر المبدئي بالجنيه" placeholder="مثال: 500" value={initialPrice} onChangeText={setInitialPrice} keyboardType="number-pad" />
      <Card style={styles.hints}><Text weight="bold">كيف تعمل العروض؟</Text><Text size={13} color={colors.muted}>ضع الفئة والسعر المبدئي فقط. يرسل المحامون عروضهم أو يقترحون سعرًا جديدًا، ويمكنك التفاوض معهم داخل المحادثة حتى تختار العرض المناسب.</Text></Card>
      <Card>
        <Text weight="bold">مستندات مساندة (اختياري)</Text>
        <Text size={12} color={colors.muted}>يمكنك رفع أي نوع ملف، حتى 100 ميجابايت لكل ملف.</Text>
        <Button title="اختيار مستندات أو صور" variant="outline" loading={loading} onPress={chooseAttachments} />
        {attachments.map((file) => <Text key={file.id} size={12} color={colors.green}>✓ {file.name}</Text>)}
      </Card>
      <Card style={styles.privacy}>
        <Text weight="bold" color={colors.navy}>خصوصيتك محفوظة</Text>
        <Text size={12} color={colors.muted}>لا نعرض تفاصيل القضية أو المرفقات إلا للمحامي الذي يقبل الطلب والأطراف المخولين.</Text>
      </Card>
      {error ? <ErrorNotice message={error} /> : null}
      <Button title="إرسال طلب الاستشارة" loading={loading} disabled={!specialty} onPress={submit} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  intro: { backgroundColor: "#FBFCFE" },
  hints: { backgroundColor: "#FBFCFE" },
  privacy: { borderColor: "#EAD9B6", backgroundColor: colors.goldSoft },
  introIcon: { width: 42, height: 42, borderRadius: 14, backgroundColor: colors.navy, alignItems: "center", justifyContent: "center" },
  fieldGroup: { gap: spacing.sm },
  specialties: { flexDirection: "row", flexWrap: "wrap", gap: 9 },
  specialty: { width: "31%", minHeight: 92, backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radii.md, alignItems: "center", justifyContent: "center", gap: 7, padding: spacing.sm },
  selectedSpecialty: { borderColor: colors.gold, backgroundColor: colors.goldSoft },
  specialtyGlyph: { width: 35, height: 35, borderRadius: 13, backgroundColor: colors.blueSoft, alignItems: "center", justifyContent: "center" },
  selectedGlyph: { backgroundColor: colors.navy },
});
