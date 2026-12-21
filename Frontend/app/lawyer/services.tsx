import { useCallback, useState } from "react";
import { Alert, Pressable, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { api, ApiError } from "@/api/client";
import { BackButton, Button, Card, ErrorNotice, Field, Screen, Text, TopBar } from "@/components/ui";
import type { LawyerService, Specialty } from "@/types/api";
import { colors, radii, spacing } from "@/theme";

const specialties: { value: Specialty; label: string }[] = [
  { value: "CRIMINAL", label: "الجنائي" }, { value: "CIVIL", label: "المدني" },
  { value: "FAMILY", label: "الأحوال الشخصية" }, { value: "COMMERCIAL", label: "التجاري" },
  { value: "REAL_ESTATE", label: "العقاري" }, { value: "LABOR", label: "العمالي" },
];
const backgrounds = ["#173B63", "#315B75", "#355D52", "#77583A", "#625276", "#46536B"];

export default function LawyerServicesScreen() {
  const [services, setServices] = useState<LawyerService[]>([]);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [title, setTitle] = useState("");
  const [details, setDetails] = useState("");
  const [specialty, setSpecialty] = useState<Specialty>("CIVIL");
  const [backgroundColor, setBackgroundColor] = useState(backgrounds[0]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [fieldErrors, setFieldErrors] = useState<{ title?: string; details?: string }>({});

  const load = useCallback(async () => {
    try { setServices(await api.lawyer.services()); }
    catch (caught) { setError(caught instanceof ApiError ? caught.message : "تعذر تحميل خدماتك."); }
  }, []);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const reset = () => { setEditingId(null); setTitle(""); setDetails(""); setSpecialty("CIVIL"); setBackgroundColor(backgrounds[0]); };
  const edit = (service: LawyerService) => { setEditingId(service.id); setTitle(service.title); setDetails(service.details); setSpecialty(service.specialty); setBackgroundColor(service.backgroundColor); };
  const save = async () => {
    const nextErrors = { ...(title.trim().length < 3 ? { title: "العنوان مطلوب ويجب ألا يقل عن 3 أحرف." } : {}), ...(details.trim().length < 15 ? { details: "أضف تفاصيل لا تقل عن 15 حرفًا." } : {}) };
    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length) { setError("راجع الحقول المحددة باللون الأحمر."); return; }
    setLoading(true); setError(""); setNotice("");
    try {
      const input = { title: title.trim(), details: details.trim(), specialty, backgroundColor };
      if (editingId) await api.lawyer.updateService(editingId, input);
      else await api.lawyer.createService(input);
      reset(); setNotice("تم حفظ الخدمة."); await load();
    } catch (caught) { setError(caught instanceof ApiError ? caught.message : "تعذر حفظ الخدمة."); }
    finally { setLoading(false); }
  };
  const archive = (service: LawyerService) => Alert.alert("إيقاف الخدمة", `لن تظهر خدمة «${service.title}» للعملاء بعد إيقافها.`, [
    { text: "رجوع", style: "cancel" },
    { text: "إيقاف الخدمة", style: "destructive", onPress: () => void api.lawyer.deleteService(service.id).then(load).catch((caught: unknown) => setError(caught instanceof ApiError ? caught.message : "تعذر إيقاف الخدمة.")) },
  ]);

  return <Screen>
    <TopBar title="خدماتي المهنية" subtitle="أنشئ بطاقة مستقلة لكل خدمة" trailing={<BackButton fallback="/(tabs)/profile" />} />
    {error ? <ErrorNotice message={error} /> : null}
    {notice ? <Text color={colors.green} weight="bold">{notice}</Text> : null}
    <Card>
      <Text size={17} weight="bold">{editingId ? "تعديل الخدمة" : "إنشاء خدمة"}</Text>
      <Field label="اسم الخدمة" placeholder="مثال: مراجعة وصياغة العقود" value={title} onChangeText={(v) => { setTitle(v); setFieldErrors((e) => ({ ...e, title: undefined })); }} maxLength={120} error={fieldErrors.title} style={fieldErrors.title ? { borderColor: colors.red, borderWidth: 1.5 } : undefined} />
      <Field label="تفاصيل الخدمة وما تشمل" placeholder="اشرح للعميل ما الذي سيحصل عليه عند إرسال الاستشارة." value={details} onChangeText={(v) => { setDetails(v); setFieldErrors((e) => ({ ...e, details: undefined })); }} multiline maxLength={2500} error={fieldErrors.details} style={fieldErrors.details ? { borderColor: colors.red, borderWidth: 1.5 } : undefined} />
      <Text weight="bold">التخصص</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.xs }}>
        {specialties.map((item) => <Pressable key={item.value} onPress={() => setSpecialty(item.value)} style={{ padding: 8, borderRadius: radii.pill, backgroundColor: specialty === item.value ? colors.navy : colors.canvas }}><Text size={12} color={specialty === item.value ? colors.surface : colors.ink}>{item.label}</Text></Pressable>)}
      </View>
      <Text weight="bold">خلفية بطاقة الخدمة</Text>
      <View style={{ flexDirection: "row", gap: spacing.sm }}>
        {backgrounds.map((color) => <Pressable key={color} onPress={() => setBackgroundColor(color)} style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: color, borderWidth: backgroundColor === color ? 3 : 0, borderColor: colors.gold }} />)}
      </View>
      <Button title={editingId ? "حفظ التعديل" : "إنشاء الخدمة"} loading={loading} onPress={() => void save()} />
      {editingId ? <Button title="إلغاء التعديل" variant="outline" onPress={reset} /> : null}
    </Card>
    <Text size={17} weight="bold">البطاقات المنشأة</Text>
    {services.map((service) => <View key={service.id} style={{ backgroundColor: service.backgroundColor, borderRadius: radii.md, padding: spacing.md, gap: spacing.xs }}>
      <Text size={17} color={colors.surface} weight="bold">{service.title}</Text>
      <Text size={12} color="#E6ECF3">{specialties.find((item) => item.value === service.specialty)?.label} · {service.isActive ? "ظاهرة للعملاء" : "متوقفة"}</Text>
      <Text size={13} color={colors.surface} numberOfLines={2}>{service.details}</Text>
      <View style={{ flexDirection: "row", gap: spacing.sm }}><Button title="تعديل" variant="secondary" onPress={() => edit(service)} />{service.isActive ? <Button title="إيقاف" variant="outline" onPress={() => archive(service)} /> : null}</View>
    </View>)}
    {!services.length ? <Text color={colors.muted}>لم تنشئ خدمات بعد.</Text> : null}
  </Screen>;
}
