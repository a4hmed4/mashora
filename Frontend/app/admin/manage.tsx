import { useState } from "react";
import { router } from "expo-router";
import { Pressable, View } from "react-native";
import { api, ApiError } from "@/api/client";
import { BackButton, Button, Card, ErrorNotice, Field, Screen, Text, TopBar } from "@/components/ui";
import type { Specialty } from "@/types/api";
import { colors, spacing } from "@/theme";

const specialties: Specialty[] = ["CRIMINAL", "CIVIL", "FAMILY", "COMMERCIAL", "REAL_ESTATE", "LABOR"];
const labels: Record<Specialty, string> = { CRIMINAL: "الجنائي", CIVIL: "المدني", FAMILY: "الأحوال الشخصية", COMMERCIAL: "التجاري", REAL_ESTATE: "العقاري", LABOR: "العمالي" };
export default function AdminManageScreen() {
  const [kind, setKind] = useState<"LAWYER" | "OFFICE">("LAWYER");
  const [fields, setFields] = useState<Record<string, string>>({}); const [chosen, setChosen] = useState<Specialty[]>([]);
  const [error, setError] = useState(""); const [notice, setNotice] = useState(""); const [busy, setBusy] = useState(false);
  const field = (key: string, label: string, extra: object = {}) => <Field label={label} value={fields[key] ?? ""} onChangeText={(value) => setFields((old) => ({ ...old, [key]: value }))} {...extra} />;
  const submit = async () => {
    setError(""); setNotice(""); setBusy(true);
    try {
      if (kind === "LAWYER") {
        if (!fields.name?.trim() || !/^01\d{9}$/.test(fields.phone ?? "") || !fields.barNumber?.trim() || chosen.length === 0) throw new Error("أكمل بيانات المحامي واختر تخصصاً واحداً على الأقل.");
        await api.admin.createLawyer({ name: fields.name.trim(), phone: fields.phone.trim(), barNumber: fields.barNumber.trim(), specialties: chosen, isActive: false });
        setNotice("تم إنشاء حساب المحامي، وسيظل غير مفعّل حتى استكمال التوثيق.");
      } else {
        if (!fields.ownerName?.trim() || !/^01\d{9}$/.test(fields.phone ?? "") || !fields.legalName?.trim() || !fields.registrationNumber?.trim() || !fields.officePhone?.trim() || !fields.officeAddress?.trim()) throw new Error("أكمل بيانات المالك والمكتب ورقم الهاتف.");
        await api.admin.createLawOffice({ name: fields.ownerName.trim(), phone: fields.phone.trim(), email: fields.email?.trim() || undefined, legalName: fields.legalName.trim(), registrationNumber: fields.registrationNumber.trim(), officePhone: fields.officePhone.trim(), officeAddress: fields.officeAddress.trim() });
        setNotice("تم إنشاء حساب المكتب، ويظل بانتظار التوثيق والاعتماد.");
      }
      setFields({}); setChosen([]);
    } catch (e) { setError(e instanceof ApiError ? e.message : e instanceof Error ? e.message : "تعذر إنشاء الحساب."); }
    finally { setBusy(false); }
  };
  return <Screen><TopBar title="إضافة حساب" subtitle="إنشاء حساب محامٍ أو مكتب محاماة" trailing={<BackButton fallback="/(tabs)" />} />
    <View style={{ flexDirection: "row", gap: spacing.sm }}><Button title="محامٍ" variant={kind === "LAWYER" ? "primary" : "outline"} onPress={() => setKind("LAWYER")} /><Button title="مكتب محاماة" variant={kind === "OFFICE" ? "primary" : "outline"} onPress={() => setKind("OFFICE")} /></View>
    {error ? <ErrorNotice message={error} /> : null}{notice ? <Card><Text color={colors.green} weight="bold">{notice}</Text><Button title="عرض المستخدمين" variant="outline" onPress={() => router.push("/(tabs)/admin-users")} /></Card> : null}
    {kind === "LAWYER" ? <Card><Text size={16} weight="bold">بيانات المحامي</Text>{field("name", "اسم المحامي")}{field("phone", "رقم الهاتف", { keyboardType: "phone-pad", maxLength: 11 })}{field("barNumber", "رقم القيد بالنقابة")}
      <Text size={13} weight="bold">التخصصات</Text><View style={{ flexDirection: "row", flexWrap: "wrap", gap: 7 }}>{specialties.map((s) => <Pressable key={s} onPress={() => setChosen((v) => v.includes(s) ? v.filter((x) => x !== s) : [...v, s])} style={{ paddingHorizontal: 11, paddingVertical: 8, borderRadius: 16, backgroundColor: chosen.includes(s) ? colors.navy : colors.canvas }}><Text size={11} color={chosen.includes(s) ? colors.surface : colors.ink}>{labels[s]}</Text></Pressable>)}</View>
    </Card> : <Card><Text size={16} weight="bold">بيانات المكتب وصاحب الحساب</Text>{field("ownerName", "اسم صاحب المكتب")}{field("phone", "رقم هاتف صاحب الحساب", { keyboardType: "phone-pad", maxLength: 11 })}{field("email", "البريد الإلكتروني", { keyboardType: "email-address", autoCapitalize: "none" })}{field("legalName", "الاسم الرسمي للمكتب")}{field("registrationNumber", "رقم تسجيل المكتب")}{field("officePhone", "هاتف المكتب", { keyboardType: "phone-pad" })}{field("officeAddress", "عنوان المكتب")}</Card>}
    <Button title={kind === "LAWYER" ? "إنشاء حساب المحامي" : "إنشاء حساب المكتب"} loading={busy} onPress={() => void submit()} />
  </Screen>;
}
