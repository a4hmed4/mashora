import * as ImagePicker from "expo-image-picker";
import { router } from "expo-router";
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { useAuth } from "@/auth/AuthProvider";
import { api, ApiError, getLocalFileSize } from "@/api/client";
import type { RegistrationInput, Specialty } from "@/types/api";
import { Button, Card, ErrorNotice, Field, Screen, Text, TopBar } from "@/components/ui";
import { colors, radii, spacing } from "@/theme";
import { EgyptAddressFields } from "@/components/egypt-address-fields";

type AccountType = Exclude<RegistrationInput["accountType"], "LAW_OFFICE">;
type UploadSlot = "identityFrontAttachmentId" | "identityBackAttachmentId" | "selfieFrontAttachmentId" | "selfieLeftAttachmentId" | "selfieRightAttachmentId" | "barCardAttachmentId" | "officeLicenseAttachmentId";
type FormState = {
  name: string;
  nationalId: string;
  address: string;
  specialties: Specialty[];
  barNumber: string;
  barRegistrationDate: string;
  practiceAddress: string;
  yearsExperience: string;
  isFreelance: boolean;
  officeName: string;
  officeRegistrationNumber: string;
  legalName: string;
  registrationNumber: string;
  officePhone: string;
  officeAddress: string;
};

const specialtyLabels: Record<Specialty, string> = {
  CRIMINAL: "الجنائي",
  CIVIL: "المدني",
  FAMILY: "الأحوال الشخصية",
  COMMERCIAL: "الشركات والتجاري",
  REAL_ESTATE: "العقاري",
  LABOR: "العمالي",
};

export default function RegisterScreen() {
  const params = useLocalSearchParams<{ privacyAccepted?: string; accountType?: AccountType }>();
  const { user, updateUser } = useAuth();
  const [accountType, setAccountType] = useState<AccountType>(params.accountType ?? "CLIENT");
  const [form, setForm] = useState<FormState>({
    name: user?.name ?? "",
    nationalId: "",
    address: "",
    specialties: [],
    barNumber: "",
    barRegistrationDate: "",
    practiceAddress: "",
    yearsExperience: "0",
    isFreelance: true,
    officeName: "",
    officeRegistrationNumber: "",
    legalName: "",
    registrationNumber: "",
    officePhone: user?.phone ?? "",
    officeAddress: "",
  });
  const [governorate, setGovernorate] = useState(""); const [city, setCity] = useState("");
  const [officeGovernorate, setOfficeGovernorate] = useState(""); const [officeCity, setOfficeCity] = useState("");
  const [workSameAsHome, setWorkSameAsHome] = useState(true);
  const [documents, setDocuments] = useState<Partial<Record<UploadSlot, number>>>({});
  const [busySlot, setBusySlot] = useState<UploadSlot | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [acceptedPrivacy, setAcceptedPrivacy] = useState(params.privacyAccepted === "true");

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  const uploadDocument = async (slot: UploadSlot, label: string) => {
    setError("");
    setNotice("");
    setBusySlot(slot);
    try {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        setError("اسمح باستخدام الكاميرا لالتقاط صورة المستند.");
        return;
      }
      const result = await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], allowsEditing: true, quality: 0.85 });
      if (result.canceled || !result.assets?.[0]) return;
      const asset = result.assets[0];
      const mimeType = asset.mimeType ?? "image/jpeg";
      const fileSize = await getLocalFileSize(asset.uri, asset.fileSize);
      if (!fileSize || fileSize > 10 * 1024 * 1024 || !["image/jpeg", "image/png"].includes(mimeType)) {
        setError("ارفع صورة JPG أو PNG لا يتجاوز حجمها 10 ميجابايت.");
        return;
      }
      const { attachmentId } = await api.uploads.directUpload(
        asset.uri, asset.fileName ?? `${slot}.jpg`, mimeType, "IMAGE", "VERIFICATION"
      );
      setDocuments((current) => ({ ...current, [slot]: attachmentId }));
      setNotice(`تم رفع ${label} بأمان.`);
      if (slot === "identityFrontAttachmentId" || slot === "identityBackAttachmentId") {
        try {
          const scanned = await api.auth.scanIdentity(attachmentId);
          setForm((current) => ({
            ...current,
            name: scanned.name || current.name,
            address: scanned.address || current.address,
            nationalId: scanned.nationalId || current.nationalId,
          }));
          if (scanned.name || scanned.address || scanned.nationalId) {
            setNotice("قرأنا البيانات الظاهرة على البطاقة. راجعها وصححها قبل الإرسال.");
          } else {
            setNotice("تعذر قراءة بعض بيانات البطاقة تلقائياً؛ أدخلها يدوياً ثم تابع.");
          }
        } catch (caught) {
          setNotice(caught instanceof ApiError ? caught.message : "تم رفع الصورة. أكمل البيانات يدوياً.");
        }
      }
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "تعذر رفع المستند. حاول مرة أخرى.");
    } finally {
      setBusySlot(null);
    }
  };

  const toggleSpecialty = (specialty: Specialty) => {
    setForm((current) => ({
      ...current,
      specialties: current.specialties.includes(specialty)
        ? current.specialties.filter((value) => value !== specialty)
        : [...current.specialties, specialty],
    }));
  };

  const submit = async () => {
    const requiredDocuments: UploadSlot[] = ["identityFrontAttachmentId", "identityBackAttachmentId", "selfieFrontAttachmentId", "selfieLeftAttachmentId", "selfieRightAttachmentId"];
    if (accountType === "LAWYER") requiredDocuments.push("barCardAttachmentId");
    if (requiredDocuments.some((slot) => !documents[slot])) {
      setError("أكمل صور وجهي البطاقة وصور الوجه الثلاثة قبل التسجيل، وأرفق مستند المهنة عند الحاجة.");
      return;
    }
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const input: RegistrationInput = {
        accountType,
        acceptedPrivacy,
        name: form.name.trim(),
        nationalId: form.nationalId.trim(),
        address: `${governorate}، ${city}، ${form.address.trim()}`,
        identityFrontAttachmentId: documents.identityFrontAttachmentId ?? 0,
        identityBackAttachmentId: documents.identityBackAttachmentId!,
        selfieFrontAttachmentId: documents.selfieFrontAttachmentId!,
        selfieLeftAttachmentId: documents.selfieLeftAttachmentId!,
        selfieRightAttachmentId: documents.selfieRightAttachmentId!,
        ...(accountType === "LAWYER"
          ? {
              specialties: form.specialties,
              barNumber: form.barNumber.trim(),
              barRegistrationDate: form.barRegistrationDate,
              yearsExperience: Number(form.yearsExperience),
              practiceAddress: workSameAsHome ? `${governorate}، ${city}، ${form.address.trim()}` : `${officeGovernorate}، ${officeCity}، ${form.practiceAddress.trim()}`,
              barCardAttachmentId: documents.barCardAttachmentId,
              isFreelance: true,
            }
          : {}),
      };
      const result = await api.auth.registerAccount(input);
      await updateUser(await api.auth.me());
      setNotice(result.message);
      if (accountType === "LAWYER") router.replace("/auth/pending");
      if (accountType === "CLIENT") router.replace("/(tabs)");
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "تعذر إرسال طلب التسجيل.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Screen>
      <TopBar title={accountType === "CLIENT" ? "إنشاء حساب عميل" : "إنشاء حساب محامٍ"} subtitle="أدخل البيانات الخاصة بنوع الحساب المختار" />
      <Card>
        <Text size={17} weight="bold">نوع الحساب</Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.xs, marginTop: spacing.sm }}>
          {([
            ["CLIENT", "عميل"],
            ["LAWYER", "محامٍ"],
          ] as [AccountType, string][]).map(([value, label]) => (
            <Pressable
              key={value}
              onPress={() => setAccountType(value)}
              style={{ borderWidth: 1, borderColor: accountType === value ? colors.navy : colors.border, backgroundColor: accountType === value ? "#eef2f8" : colors.surface, borderRadius: radii.md, padding: spacing.sm }}
            >
              <Text weight="bold" color={accountType === value ? colors.navy : colors.muted}>{label}</Text>
            </Pressable>
          ))}
        </View>
      </Card>

      <Card>
        <Text size={17} weight="bold">بيانات الهوية</Text>
        <Field label="الاسم كما يظهر في البطاقة" value={form.name} onChangeText={(v) => set("name", v)} />
        <Field label="الرقم القومي (14 رقمًا)" value={form.nationalId} onChangeText={(v) => set("nationalId", v)} keyboardType="number-pad" maxLength={14} />
        <EgyptAddressFields governorate={governorate} city={city} details={form.address} onGovernorate={setGovernorate} onCity={setCity} onDetails={(v) => set("address", v)} />
        <Field label="رقم الهاتف الموثق" value={user?.phone ?? ""} editable={false} />
        <Button title="تصوير وجه البطاقة بالكاميرا" variant="outline" loading={busySlot === "identityFrontAttachmentId"} onPress={() => void uploadDocument("identityFrontAttachmentId", "وجه البطاقة")} />
        {
          <>
            <Button title="تصوير ظهر البطاقة بالكاميرا" variant="outline" loading={busySlot === "identityBackAttachmentId"} onPress={() => void uploadDocument("identityBackAttachmentId", "ظهر البطاقة")} />
          </>
        }
        <Text size={14} weight="bold">صور التحقق الحي من الهوية</Text>
        <Text size={12} color={colors.muted}>التقط صورًا واضحة للوجه من الأمام والجانب الأيمن والجانب الأيسر. هذه الصور خاصة بمراجعة الهوية.</Text>
        <Button title="تصوير الوجه من الأمام" variant="outline" loading={busySlot === "selfieFrontAttachmentId"} onPress={() => void uploadDocument("selfieFrontAttachmentId", "صورة الوجه الأمامية")} />
        <Button title="تصوير الجانب الأيمن" variant="outline" loading={busySlot === "selfieRightAttachmentId"} onPress={() => void uploadDocument("selfieRightAttachmentId", "صورة الجانب الأيمن")} />
        <Button title="تصوير الجانب الأيسر" variant="outline" loading={busySlot === "selfieLeftAttachmentId"} onPress={() => void uploadDocument("selfieLeftAttachmentId", "صورة الجانب الأيسر")} />
        <Text size={12} color={colors.muted}>سيحاول النظام قراءة الاسم والعنوان والرقم القومي من الصورة. راجع البيانات بنفسك قبل الإرسال.</Text>
        <Pressable onPress={() => setAcceptedPrivacy((value) => !value)} style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm, marginTop: spacing.md }}>
          <Text size={20} color={acceptedPrivacy ? colors.green : colors.muted}>{acceptedPrivacy ? "☑" : "□"}</Text>
          <Text style={{ flex: 1 }}>أوافق على حفظ بيانات الهوية والمستندات للتحقق من الحساب، وفق سياسة الخصوصية.</Text>
        </Pressable>
      </Card>

      {accountType === "LAWYER" ? (
        <Card>
          <Text size={17} weight="bold">بيانات المحامي</Text>
          <Field label="رقم كارنيه النقابة" value={form.barNumber} onChangeText={(v) => set("barNumber", v)} />
          <Field label="تاريخ القيد بالنقابة" value={form.barRegistrationDate} onChangeText={(v) => set("barRegistrationDate", v)} placeholder="YYYY-MM-DD" />
          <Field label="سنوات الخبرة القانونية" value={form.yearsExperience} onChangeText={(v) => set("yearsExperience", v.replace(/\D/g, ""))} keyboardType="number-pad" maxLength={2} />
          <Button title="تصوير كارنيه النقابة بالكاميرا" variant="outline" loading={busySlot === "barCardAttachmentId"} onPress={() => void uploadDocument("barCardAttachmentId", "كارنيه النقابة")} />
          <Text weight="bold">التخصصات</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.xs, marginTop: spacing.xs }}>
            {(Object.keys(specialtyLabels) as Specialty[]).map((specialty) => (
              <Pressable key={specialty} onPress={() => toggleSpecialty(specialty)} style={{ borderWidth: 1, borderColor: form.specialties.includes(specialty) ? colors.gold : colors.border, borderRadius: radii.md, padding: spacing.sm }}>
                <Text>{specialtyLabels[specialty]}</Text>
              </Pressable>
            ))}
          </View>
          <Pressable onPress={() => setWorkSameAsHome(!workSameAsHome)} style={{ paddingVertical: 10 }}><Text color={colors.navy} weight="bold">{workSameAsHome ? "☑" : "□"} مقر العمل هو محل الإقامة</Text></Pressable>{!workSameAsHome ? <EgyptAddressFields governorate={officeGovernorate} city={officeCity} details={form.practiceAddress} onGovernorate={setOfficeGovernorate} onCity={setOfficeCity} onDetails={(v) => set("practiceAddress", v)} /> : null}
          <Text size={12} color={colors.muted}>التسجيل متاح حاليًا للمحامي الحر فقط.</Text>
        </Card>
      ) : null}


      {error ? <ErrorNotice message={error} /> : null}
      {notice ? <Text color={colors.green} weight="bold">{notice}</Text> : null}
      <Button title={saving ? "جارٍ إرسال الطلب..." : "إرسال طلب التسجيل"} loading={saving} disabled={!acceptedPrivacy || saving} onPress={() => void submit()} />
      <Button title="العودة للتطبيق" variant="outline" onPress={() => router.replace("/(tabs)")} />
    </Screen>
  );
}
