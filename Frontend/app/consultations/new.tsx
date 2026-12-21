import { router } from "expo-router";
import * as DocumentPicker from "expo-document-picker";
import { useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { ApiError, api, uploadFile } from "@/api/client";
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

type PreparedAttachment = { id: number; name: string; kind: "PDF" | "IMAGE" };

export default function CreateConsultationScreen() {
  const { user } = useAuth();
  const params = useLocalSearchParams<{ specialty?: string; serviceId?: string; serviceTitle?: string }>();
  const initialSpecialty = options.some((item) => item.value === params.specialty)
    ? (params.specialty as Specialty)
    : null;
  const [specialty, setSpecialty] = useState<Specialty | null>(initialSpecialty);
  const [title, setTitle] = useState(params.serviceTitle ? `استشارة حول: ${params.serviceTitle}` : "");
  const [description, setDescription] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [attachments, setAttachments] = useState<PreparedAttachment[]>([]);

  useEffect(() => {
    if (initialSpecialty) setSpecialty(initialSpecialty);
  }, [initialSpecialty, params.serviceTitle]);

  const chooseAttachments = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ["application/pdf", "image/jpeg", "image/png"],
        copyToCacheDirectory: true,
        multiple: true,
      });
      if (result.canceled) return;
      setLoading(true);
      setError("");
      const uploaded: PreparedAttachment[] = [];
      for (const file of result.assets) {
        const mimeType = file.mimeType ?? "";
        const kind = mimeType === "application/pdf" ? "PDF" : mimeType === "image/jpeg" || mimeType === "image/png" ? "IMAGE" : null;
        if (!kind || !file.size || file.size > 10 * 1024 * 1024) {
          throw new Error("أرفق ملفات PDF أو JPEG أو PNG، بحد أقصى 10 ميجابايت للملف.");
        }
        const presigned = await api.uploads.presign({ kind, fileName: file.name, mimeType, sizeBytes: file.size });
        await uploadFile(file.uri, presigned.uploadUrl, mimeType, file.file);
        const confirmed = await api.uploads.confirm(presigned.attachmentId);
        if (!confirmed.verified) throw new Error("تعذر التحقق من أحد الملفات المرفقة.");
        uploaded.push({ id: presigned.attachmentId, name: file.name, kind });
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
    if (!specialty || title.trim().length < 4 || description.trim().length < 10) {
      setError("اختر التخصص واكتب عنواناً ووصفاً واضحين للاستشارة.");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const consultation = await api.consultations.create({
        specialty,
        title: title.trim(),
        description: description.trim(),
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
      <Field label="عنوان الطلب" placeholder="مثال: مراجعة عقد إيجار" value={title} onChangeText={setTitle} maxLength={200} />
      <Field
        label="اشرح تفاصيل استشارتك"
        placeholder="اشرح الوقائع بترتيبها الزمني، وما الإجراء أو النتيجة التي تحتاج إليها. لا ترسل بيانات دخول أو دفع."
        value={description}
        onChangeText={setDescription}
        multiline
        maxLength={10000}
      />
      <Card style={styles.hints}>
        <Text weight="bold">لإجابة أدق، وضّح:</Text>
        <Text size={13} color={colors.muted}>• ماذا حدث؟ ومتى بدأ الموضوع؟</Text>
        <Text size={13} color={colors.muted}>• ما المستندات أو المراسلات المتاحة؟</Text>
        <Text size={13} color={colors.muted}>• ما النتيجة التي تريد الوصول إليها؟</Text>
      </Card>
      <Card>
        <Text weight="bold">مستندات مساندة (اختياري)</Text>
        <Text size={12} color={colors.muted}>PDF أو صورة JPEG/PNG، حتى 10 ميجابايت لكل ملف.</Text>
        <Button title="اختيار مستندات أو صور" variant="outline" loading={loading} onPress={chooseAttachments} />
        {attachments.map((file) => <Text key={file.id} size={12} color={colors.green}>✓ {file.name}</Text>)}
      </Card>
      <Card style={styles.privacy}>
        <Text weight="bold" color={colors.navy}>خصوصيتك محفوظة</Text>
        <Text size={12} color={colors.muted}>لا نعرض تفاصيل القضية أو المرفقات إلا للمحامي الذي يقبل الطلب والأطراف المخولين.</Text>
      </Card>
      <Text size={12} color={colors.muted} style={{ alignSelf: "flex-start" }}>{description.length}/10000</Text>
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
