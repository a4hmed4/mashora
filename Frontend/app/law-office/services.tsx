import { useCallback, useState } from "react";
import { Pressable, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { api, ApiError } from "@/api/client";
import { BackButton, Button, Card, ErrorNotice, Field, Screen, Text, TopBar } from "@/components/ui";
import type { LawyerService, Specialty } from "@/types/api";
import { colors, radii, spacing } from "@/theme";

const specialties: Array<[Specialty, string]> = [["CRIMINAL", "جنائي"], ["CIVIL", "مدني"], ["FAMILY", "أسرة"], ["COMMERCIAL", "تجاري"], ["REAL_ESTATE", "عقاري"], ["LABOR", "عمالي"]];
const backgrounds = ["#173B63", "#315B75", "#355D52", "#77583A", "#625276", "#46536B"];

export default function OfficeServicesScreen() {
  const [services, setServices] = useState<LawyerService[]>([]);
  const [title, setTitle] = useState(""); const [details, setDetails] = useState("");
  const [selectedSpecialties, setSelectedSpecialties] = useState<Specialty[]>(["CIVIL"]); const [backgroundColor, setBackgroundColor] = useState(backgrounds[0]);
  const [editing, setEditing] = useState<number | null>(null); const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const [notice, setNotice] = useState("");
  const load = useCallback(async () => { try { setServices(await api.lawOffice.services()); } catch (e) { setError(e instanceof ApiError ? e.message : "تعذر تحميل خدمات المكتب."); } }, []);
  useFocusEffect(useCallback(() => { void load(); }, [load]));
  const reset = () => { setEditing(null); setTitle(""); setDetails(""); setSelectedSpecialties(["CIVIL"]); setBackgroundColor(backgrounds[0]); };
  const save = async () => {
    if (title.trim().length < 3 || details.trim().length < 15) { setError("اكتب اسم الخدمة وتفاصيل لا تقل عن 15 حرفًا."); return; }
    if (!selectedSpecialties.length) { setError("اختر مجالًا واحدًا على الأقل."); return; }
    setBusy(true); setError(""); setNotice("");
    try { const input = { title: title.trim(), details: details.trim(), specialties: selectedSpecialties, specialty: selectedSpecialties[0], backgroundColor }; if (editing) await api.lawOffice.updateService(editing, input); else await api.lawOffice.createService(input); reset(); setNotice("تم حفظ الخدمة وستنتظر اعتماد الإدارة."); await load(); } catch (e) { setError(e instanceof ApiError ? e.message : "تعذر حفظ الخدمة."); } finally { setBusy(false); }
  };
  return <Screen><TopBar title="خدمات المكتب" subtitle="أضف خدمات المكتب حسب نوع القضية" trailing={<BackButton fallback="/(tabs)/profile" />} />
    {error ? <ErrorNotice message={error} /> : null}{notice ? <Text color={colors.green} weight="bold">{notice}</Text> : null}
    <Card><Text size={17} weight="bold">{editing ? "تعديل الخدمة" : "إضافة خدمة"}</Text><Field label="اسم الخدمة" value={title} onChangeText={setTitle} placeholder="مثال: تأسيس الشركات" /><Field label="تفاصيل الخدمة" value={details} onChangeText={setDetails} multiline placeholder="اشرح نطاق الخدمة للعميل" /><Text weight="bold">مجالات القضية (يمكن اختيار أكثر من مجال)</Text><View style={{ flexDirection: "row", flexWrap: "wrap", gap: 7 }}>{specialties.map(([value, label]) => { const selected = selectedSpecialties.includes(value); return <Pressable key={value} onPress={() => setSelectedSpecialties((current) => selected ? current.filter((item) => item !== value) : [...current, value])} style={{ padding: 8, borderRadius: radii.pill, backgroundColor: selected ? colors.navy : colors.canvas }}><Text size={12} color={selected ? colors.surface : colors.ink}>{selected ? "✓ " : ""}{label}</Text></Pressable>; })}</View><Text weight="bold">لون البطاقة</Text><View style={{ flexDirection: "row", gap: spacing.sm }}>{backgrounds.map((color) => <Pressable key={color} onPress={() => setBackgroundColor(color)} style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: color, borderWidth: backgroundColor === color ? 3 : 0, borderColor: colors.gold }} />)}</View><Button title={editing ? "حفظ التعديل" : "إضافة الخدمة"} loading={busy} onPress={() => void save()} />{editing ? <Button title="إلغاء التعديل" variant="outline" onPress={reset} /> : null}</Card>
    {services.map((service) => <Card key={service.id} style={{ backgroundColor: service.backgroundColor }}><Text color={colors.surface} size={17} weight="bold">{service.title}</Text><Text color="#E6ECF3" size={12}>{(service.specialties ?? [service.specialty]).join("، ")} · {service.moderationStatus === "PENDING" ? "بانتظار اعتماد الإدارة" : service.moderationStatus === "REJECTED" ? `مرفوضة: ${service.rejectionReason || "راجع البيانات"}` : "معتمدة"}</Text><Text color={colors.surface} size={13}>{service.details}</Text><View style={{ flexDirection: "row", gap: spacing.sm }}><Button title="تعديل" variant="secondary" onPress={() => { setEditing(service.id); setTitle(service.title); setDetails(service.details); setSelectedSpecialties(service.specialties?.length ? service.specialties : [service.specialty]); setBackgroundColor(service.backgroundColor); }} /><Button title="حذف" variant="outline" onPress={() => void api.lawOffice.deleteService(service.id).then(load).catch((e) => setError(e instanceof ApiError ? e.message : "تعذر حذف الخدمة."))} /></View></Card>)}
  </Screen>;
}
