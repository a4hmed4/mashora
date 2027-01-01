import * as ImagePicker from "expo-image-picker";
import * as Location from "expo-location";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable } from "react-native";
import { api, ApiError, getLocalFileSize } from "@/api/client";
import { useAuth } from "@/auth/AuthProvider";
import {
  BackButton,
  Button,
  Card,
  ErrorNotice,
  Field,
  Screen,
  Text,
  TopBar,
} from "@/components/ui";
import { colors } from "@/theme";
import { EgyptAddressFields } from "@/components/egypt-address-fields";

const fields = [
  ["identityFrontAttachmentId", "وجه البطاقة الشخصية"],
  ["identityBackAttachmentId", "ظهر البطاقة الشخصية"],
  ["selfieFrontAttachmentId", "الوجه من الأمام"],
  ["selfieRightAttachmentId", "الوجه من الجانب الأيمن"],
  ["selfieLeftAttachmentId", "الوجه من الجانب الأيسر"],
  ["barCardAttachmentId", "كارنيه المحاماة"],
  ["officeLicenseAttachmentId", "ترخيص أو سجل المكتب"],
] as const;
type FieldKey = (typeof fields)[number][0];
type IdentityForm = {
  name: string;
  nationalId: string;
  address: string;
  phone: string;
  practiceAddress: string;
  legalName: string;
  registrationNumber: string;
  officePhone: string;
  officeAddress: string;
  barRegistrationDate: string;
};

export default function VerificationScreen() {
  const { user, updateUser } = useAuth();
  const [documents, setDocuments] = useState<Partial<Record<FieldKey, number>>>(
    {}
  );
  const [verificationIssues, setVerificationIssues] = useState<Partial<Record<FieldKey, string>>>({});
  const [form, setForm] = useState<IdentityForm>({
    name: user?.name ?? "",
    nationalId: "",
    address: "",
    phone: user?.phone ?? "",
    practiceAddress: "",
    legalName: "",
    registrationNumber: "",
    officePhone: "",
    officeAddress: "",
    barRegistrationDate: "",
  });
  const [email, setEmail] = useState(user?.email ?? "");
  const [emailCode, setEmailCode] = useState("");
  const [emailSending, setEmailSending] = useState(false);
  const [emailVerifying, setEmailVerifying] = useState(false);
  const [emailVerified, setEmailVerified] = useState(Boolean(user?.emailVerified));
  const [emailEditing, setEmailEditing] = useState(false);
  const [phoneCode, setPhoneCode] = useState("");
  const [phoneSending, setPhoneSending] = useState(false);
  const [phoneVerifying, setPhoneVerifying] = useState(false);
  const [phoneVerified, setPhoneVerified] = useState(Boolean(user?.phoneVerified));
  const [phoneEditing, setPhoneEditing] = useState(false);
  const [governorate, setGovernorate] = useState(""); const [city, setCity] = useState("");
  const [officeGovernorate, setOfficeGovernorate] = useState(""); const [officeCity, setOfficeCity] = useState("");
  const [workSameAsHome, setWorkSameAsHome] = useState(true);
  const [busy, setBusy] = useState<FieldKey | null>(null);
  const [error, setError] = useState("");
  const [fileErrors, setFileErrors] = useState<Partial<Record<FieldKey, string>>>({});
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);
  const required = fields
    .filter(([key]) => key !== "barCardAttachmentId" || user?.role === "LAWYER")
    .filter(
      ([key]) =>
        key !== "officeLicenseAttachmentId" || user?.role === "LAW_OFFICE"
    );

  useEffect(() => {
    let active = true;
    void api.auth
      .me()
      .then((profile) => {
        if (!active) return;
        setForm((current) => ({
          ...current,
          name: profile.name ?? current.name,
          phone: profile.phone ?? current.phone,
          nationalId: profile.identityProfile?.nationalId ?? current.nationalId,
        address: profile.identityProfile?.address ?? current.address,
          legalName: profile.officeProfile?.legalName ?? current.legalName,
          registrationNumber:
            profile.officeProfile?.registrationNumber ??
            current.registrationNumber,
          officePhone: profile.officeProfile?.phone ?? current.officePhone,
          officeAddress:
            profile.officeProfile?.address ?? current.officeAddress,
          practiceAddress:
            profile.lawyerAccount?.practiceAddress ?? current.practiceAddress,
          barRegistrationDate:
            profile.lawyerAccount?.barRegistrationDate ?? current.barRegistrationDate,
        }));
        setEmail(profile.email ?? "");
        setEmailVerified(Boolean(profile.emailVerified));
        setPhoneVerified(Boolean(profile.phoneVerified));
        const uploaded: Partial<Record<FieldKey, number>> = {};
        setVerificationIssues(profile.identityProfile?.verificationIssues ?? {});
        const identity = profile.identityProfile;
        if (identity) {
          if (identity.frontAttachmentId)
            uploaded.identityFrontAttachmentId = identity.frontAttachmentId;
          if (identity.backAttachmentId)
            uploaded.identityBackAttachmentId = identity.backAttachmentId;
          if (identity.selfieFrontAttachmentId)
            uploaded.selfieFrontAttachmentId = identity.selfieFrontAttachmentId;
          if (identity.selfieLeftAttachmentId)
            uploaded.selfieLeftAttachmentId = identity.selfieLeftAttachmentId;
          if (identity.selfieRightAttachmentId)
            uploaded.selfieRightAttachmentId = identity.selfieRightAttachmentId;
        }
        for (const document of profile.registrationDocuments ?? []) {
          if (document.kind === "LAWYER_BAR_CARD")
            uploaded.barCardAttachmentId = document.attachmentId;
          if (document.kind === "OFFICE_LICENSE")
            uploaded.officeLicenseAttachmentId = document.attachmentId;
        }
        setDocuments(uploaded);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const set = <K extends keyof IdentityForm>(key: K, value: IdentityForm[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  const sendEmailCode = async () => {
    const normalized = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
      setError("أدخل بريدًا إلكترونيًا صحيحًا.");
      return;
    }
    setEmailSending(true); setError(""); setNotice("");
    try {
      const result = await api.auth.requestEmailVerification(normalized);
      setNotice(result.message);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "تعذر إرسال رمز التحقق إلى البريد.");
    } finally { setEmailSending(false); }
  };

  const verifyEmailCode = async () => {
    setEmailVerifying(true); setError(""); setNotice("");
    try {
      const updated = await api.auth.verifyEmail(email.trim().toLowerCase(), emailCode.trim());
      setEmailVerified(Boolean(updated.emailVerified));
      setEmailEditing(false);
      await updateUser(updated);
      setNotice("تم التحقق من البريد الإلكتروني وحفظه في حسابك.");
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "رمز البريد غير صحيح أو انتهت صلاحيته.");
    } finally { setEmailVerifying(false); }
  };

  const sendPhoneCode = async () => {
    const normalized = form.phone.trim().replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)));
    if (!/^01\d{9}$/.test(normalized)) { setError("أدخل رقم هاتف مصرياً من 11 رقمًا يبدأ بـ 01."); return; }
    setPhoneSending(true); setError(""); setNotice("");
    try {
      const result = await api.auth.requestPhoneVerification(normalized);
      setNotice(result.message);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "تعذر إرسال رمز التحقق إلى الهاتف.");
    } finally { setPhoneSending(false); }
  };

  const verifyPhoneCode = async () => {
    const normalized = form.phone.trim().replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)));
    setPhoneVerifying(true); setError(""); setNotice("");
    try {
      const updated = await api.auth.verifyPhone(normalized, phoneCode.trim());
      setPhoneVerified(Boolean(updated.phoneVerified));
      setPhoneEditing(false);
      setForm((current) => ({ ...current, phone: updated.phone ?? normalized }));
      await updateUser(updated);
      setNotice("تم التحقق من رقم الهاتف وحفظه في حسابك. ستحتاج الإدارة إلى مراجعة التوثيق من جديد.");
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "رمز الهاتف غير صحيح أو انتهت صلاحيته.");
    } finally { setPhoneVerifying(false); }
  };

  const capture = async (key: FieldKey, label: string, fromGallery = false) => {
    if (documents[key] && !verificationIssues[key]) {
      setNotice(`تم رفع ${label} بالفعل. لا يمكن استبداله من التطبيق.`);
      return;
    }
    setBusy(key);
    setFileErrors((current) => ({ ...current, [key]: undefined }));
    setError("");
    setNotice("");
    try {
      const permission = fromGallery
        ? await ImagePicker.requestMediaLibraryPermissionsAsync()
        : await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted)
        throw new Error(fromGallery ? "اسمح بالوصول للصور لاختيار المستند." : "اسمح باستخدام الكاميرا لالتقاط الصورة.");
      const pickerOptions: ImagePicker.ImagePickerOptions = {
        mediaTypes: ["images"],
        allowsEditing: true,
        quality: 0.85,
        preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
      };
      const result = fromGallery
        ? await ImagePicker.launchImageLibraryAsync(pickerOptions)
        : await ImagePicker.launchCameraAsync(pickerOptions);
      if (result.canceled || !result.assets[0]) return;
      const asset = result.assets[0];
      const mime = asset.mimeType ?? "image/jpeg";
      const size = await getLocalFileSize(asset.uri, asset.fileSize);
      if (
        !size ||
        size > 10 * 1024 * 1024 ||
        !mime.startsWith("image/")
      )
        throw new Error(
          "الملف ليس صورة مدعومة أو تجاوز حد 10 ميجابايت."
        );
      const { attachmentId } = await api.uploads.directUpload(
        asset.uri, asset.fileName ?? `${key}.jpg`, mime, "IMAGE", "VERIFICATION"
      );
      setDocuments((current) => ({ ...current, [key]: attachmentId }));
      setVerificationIssues((current) => ({ ...current, [key]: undefined }));
      if (
        key === "identityFrontAttachmentId" ||
        key === "identityBackAttachmentId"
      ) {
        try {
          const scanned = await api.auth.scanIdentity(attachmentId);
          setForm((current) => ({
            ...current,
            name: scanned.name || current.name,
            address: scanned.address || current.address,
            nationalId: scanned.nationalId || current.nationalId,
          }));
          setNotice(
            scanned.name || scanned.address || scanned.nationalId
              ? "تم التقاط البطاقة وقراءة البيانات. راجعها وصححها."
              : `تم التقاط ${label} مباشرة. أكمل البيانات يدويًا.`
          );
        } catch {
          setNotice(`تم التقاط ${label} مباشرة. أكمل البيانات يدويًا.`);
        }
      } else setNotice(`تم التقاط وإرسال ${label} مباشرة بأمان.`);
    } catch (caught) {
      const message = caught instanceof ApiError ? caught.message : caught instanceof Error ? caught.message : "تعذر رفع هذا الملف.";
      setFileErrors((current) => ({ ...current, [key]: message }));
      setError(
        `${label}: ${message}`
      );
    } finally {
      setBusy(null);
    }
  };

  const submit = async () => {
    setFieldErrors({});
    if (!phoneVerified) {
      setError("تحقق من رقم الهاتف أولاً لإكمال توثيق الحساب.");
      return;
    }
    if (!emailVerified) {
      setError("تحقق من بريدك الإلكتروني أولاً لإكمال توثيق الحساب.");
      return;
    }
    if (required.some(([key]) => !documents[key])) {
      const missing = Object.fromEntries(required.filter(([key]) => !documents[key]).map(([key]) => [key, "هذا المستند مطلوب"]));
      setFileErrors((current) => ({ ...current, ...missing }));
      setError("التقط كل الصور والمستندات المطلوبة بالكاميرا قبل الإرسال.");
      return;
    }
    if (
      !form.name.trim() ||
      !/^\d{14}$/.test(
        form.nationalId.replace(/[٠-٩]/g, (d) =>
          String("٠١٢٣٤٥٦٧٨٩".indexOf(d))
        )
      ) ||
      form.address.trim().length < 5
    ) {
      setError(
        "أكمل الاسم والرقم القومي المكوّن من 14 رقمًا والعنوان بالتفصيل."
      );
      return;
    }
    if (user?.role === "LAWYER" && !form.barRegistrationDate.trim()) {
      setFieldErrors({ barRegistrationDate: "تاريخ القيد مطلوب للمحامي" });
      setError("أدخل تاريخ القيد بنقابة المحامين قبل إرسال التوثيق.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      let coordinates: { latitude?: number; longitude?: number } = {};
      try {
        const permission = await Location.requestForegroundPermissionsAsync();
        if (permission.granted) {
          const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
          coordinates = { latitude: position.coords.latitude, longitude: position.coords.longitude };
        }
      } catch {
        coordinates = {};
      }
      const result = await api.auth.submitVerification({
        name: form.name.trim(),
        nationalId: form.nationalId.trim(),
        address: `${governorate}، ${city}، ${form.address.trim()}`,
        phone: form.phone,
        ...coordinates,
        ...(user?.role === "LAWYER"
          ? {
              practiceAddress: workSameAsHome ? `${governorate}، ${city}، ${form.address.trim()}` : `${officeGovernorate}، ${officeCity}، ${form.practiceAddress.trim()}`,
              barCardAttachmentId: documents.barCardAttachmentId!,
              barRegistrationDate: form.barRegistrationDate,
            }
          : {}),
        ...(user?.role === "LAW_OFFICE"
          ? {
              legalName: form.legalName.trim(),
              registrationNumber: form.registrationNumber.trim(),
              officePhone: form.officePhone.trim(),
              officeAddress: `${officeGovernorate}، ${officeCity}، ${form.officeAddress.trim()}`,
              officeLicenseAttachmentId: documents.officeLicenseAttachmentId!,
            }
          : {}),
        identityFrontAttachmentId: documents.identityFrontAttachmentId!,
        identityBackAttachmentId: documents.identityBackAttachmentId!,
        selfieFrontAttachmentId: documents.selfieFrontAttachmentId!,
        selfieLeftAttachmentId: documents.selfieLeftAttachmentId!,
        selfieRightAttachmentId: documents.selfieRightAttachmentId!,
      });
      setNotice(result.message);
      router.back();
    } catch (caught) {
      if (caught instanceof ApiError) {
        const mapped: Record<string, string> = {};
        const apiToForm: Record<string, string> = {
          name: "name", nationalId: "nationalId", address: "address", phone: "phone",
          practiceAddress: "practiceAddress", barRegistrationDate: "barRegistrationDate",
          barCardAttachmentId: "barCardAttachmentId", officeLicenseAttachmentId: "officeLicenseAttachmentId",
          bar_registration_date: "barRegistrationDate", bar_card_attachment_id: "barCardAttachmentId", office_license_attachment_id: "officeLicenseAttachmentId",
          identityFrontAttachmentId: "identityFrontAttachmentId", identityBackAttachmentId: "identityBackAttachmentId",
          identity_front_attachment_id: "identityFrontAttachmentId", identity_back_attachment_id: "identityBackAttachmentId",
          selfieFrontAttachmentId: "selfieFrontAttachmentId", selfieLeftAttachmentId: "selfieLeftAttachmentId", selfieRightAttachmentId: "selfieRightAttachmentId",
          selfie_front_attachment_id: "selfieFrontAttachmentId", selfie_left_attachment_id: "selfieLeftAttachmentId", selfie_right_attachment_id: "selfieRightAttachmentId",
        };
        Object.entries(caught.details ?? {}).forEach(([key, value]) => {
          const formKey = apiToForm[key] ?? key;
          const message = Array.isArray(value) ? value.join("، ") : String(value);
          if (formKey in form || formKey.endsWith("AttachmentId")) mapped[formKey] = message;
        });
        setFieldErrors(mapped);
        const fileMapped = Object.fromEntries(Object.entries(mapped).filter(([key]) => key.endsWith("AttachmentId")));
        setFileErrors((current) => ({ ...current, ...fileMapped }));
        setError(caught.message);
      } else {
        setError("تعذر إرسال البيانات والمستندات للمراجعة.");
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Screen>
      <TopBar
        title="بيانات الحساب والتوثيق"
        subtitle="أكمل البيانات والتقط الصور مباشرة"
        trailing={<BackButton fallback="/(tabs)/profile" />}
      />
      <Card>
        <Text weight="bold">بيانات الهوية والاتصال</Text>
        <Field
          label="الاسم بالكامل كما في البطاقة"
          value={form.name}
          error={fieldErrors.name}
          onChangeText={(v) => set("name", v)}
        />
        <Field
          label="الرقم القومي (14 رقمًا)"
          value={form.nationalId}
          error={fieldErrors.nationalId}
          onChangeText={(v) => set("nationalId", v)}
          keyboardType="number-pad"
          maxLength={14}
        />
        <EgyptAddressFields governorate={governorate} city={city} details={form.address} onGovernorate={setGovernorate} onCity={setCity} onDetails={(v) => set("address", v)} />
        {fieldErrors.address ? <Text size={12} color={colors.red} weight="bold">{fieldErrors.address}</Text> : null}
        <Field label={phoneEditing ? "رقم الهاتف الجديد" : "رقم الهاتف"} value={form.phone} onChangeText={(value) => { set("phone", value); setPhoneVerified(false); }} editable={phoneEditing} keyboardType="phone-pad" maxLength={11} />
        {phoneVerified && !phoneEditing ? <>
          <Text color={colors.green} weight="bold">✓ رقم الهاتف موثق</Text>
          <Button title="تغيير رقم الهاتف" variant="outline" onPress={() => { setPhoneEditing(true); setPhoneVerified(false); }} />
        </> : <>
          {!phoneEditing ? <Button title="تأكيد رقم الهاتف" variant="outline" onPress={() => { setPhoneEditing(true); setPhoneVerified(false); }} /> : null}
          {phoneEditing ? <>
            <Button title="إرسال رمز للهاتف" variant="outline" loading={phoneSending} onPress={() => void sendPhoneCode()} />
            <Field label="رمز التحقق المرسل للهاتف" value={phoneCode} onChangeText={setPhoneCode} keyboardType="number-pad" maxLength={6} />
            <Button title="تحقق واحفظ رقم الهاتف" loading={phoneVerifying} onPress={() => void verifyPhoneCode()} />
            {user?.phone ? <Button title="إلغاء تغيير الرقم" variant="outline" disabled={phoneVerifying} onPress={() => { set("phone", user.phone ?? ""); setPhoneVerified(Boolean(user.phoneVerified)); setPhoneEditing(false); setPhoneCode(""); }} /> : null}
          </> : null}
        </>}
      </Card>
      <Card>
        <Text weight="bold">البريد الإلكتروني والتحقق</Text>
        {emailVerified && !emailEditing ? <>
          <Text color={colors.green} weight="bold">✓ تم التحقق من البريد الإلكتروني</Text>
          <Button title="تغيير البريد الإلكتروني" variant="outline" onPress={() => { setEmailEditing(true); setEmailCode(""); }} />
        </> : <>
          <Field label="البريد الإلكتروني الجديد" value={email} onChangeText={(value) => { setEmail(value); setEmailVerified(false); }} keyboardType="email-address" autoCapitalize="none" />
          <Button title="إرسال رمز إلى البريد" variant="outline" loading={emailSending} onPress={() => void sendEmailCode()} />
          <Field label="رمز التحقق المرسل إلى البريد" value={emailCode} onChangeText={setEmailCode} keyboardType="number-pad" maxLength={6} />
          <Button title="تحقق من البريد الإلكتروني" loading={emailVerifying} onPress={() => void verifyEmailCode()} />
          {emailVerified || user?.email ? <Button title="إلغاء تغيير البريد" variant="outline" onPress={() => { setEmail(user?.email ?? ""); setEmailVerified(Boolean(user?.emailVerified)); setEmailEditing(false); setEmailCode(""); }} /> : null}
        </>}
      </Card>
      {user?.role === "LAWYER" ? (
        <Card>
          <Text weight="bold">بيانات المحامي ومقر العمل</Text>
          {user?.lawyerAccount?.officeName ? <Text size={12} color={colors.muted}>عنوان مقر العمل هو عنوان المكتب: {user.lawyerAccount.officeName}</Text> : <><Pressable onPress={() => setWorkSameAsHome(!workSameAsHome)} style={{ paddingVertical: 10 }}><Text color={colors.navy} weight="bold">{workSameAsHome ? "☑" : "□"} مقر العمل هو محل الإقامة</Text></Pressable>{!workSameAsHome ? <EgyptAddressFields governorate={officeGovernorate} city={officeCity} details={form.practiceAddress} onGovernorate={setOfficeGovernorate} onCity={setOfficeCity} onDetails={(v) => set("practiceAddress", v)} /> : null}</>}
          <Field label="تاريخ القيد بنقابة المحامين" placeholder="YYYY-MM-DD" value={form.barRegistrationDate} error={fieldErrors.barRegistrationDate} onChangeText={(v) => set("barRegistrationDate", v)} />
        </Card>
      ) : null}
      {user?.role === "LAW_OFFICE" ? (
        <Card>
          <Text weight="bold">بيانات المكتب</Text>
          <Field
            label="الاسم الرسمي للمكتب"
            value={form.legalName}
            onChangeText={(v) => set("legalName", v)}
          />
          <Field
            label="رقم تسجيل المكتب"
            value={form.registrationNumber}
            onChangeText={(v) => set("registrationNumber", v)}
          />
          <Field
            label="هاتف المكتب"
            value={form.officePhone}
            onChangeText={(v) => set("officePhone", v)}
            keyboardType="phone-pad"
            maxLength={11}
          />
          <EgyptAddressFields governorate={officeGovernorate} city={officeCity} details={form.officeAddress} onGovernorate={setOfficeGovernorate} onCity={setOfficeCity} onDetails={(v) => set("officeAddress", v)} />
        </Card>
      ) : null}
      <Card>
        <Text weight="bold">رفع مستندات التوثيق</Text>
        <Text size={12} color={colors.muted}>
          اختر صورة المستند من المعرض أو التقطها بالكاميرا.
        </Text>
      </Card>
        {required.map(([key, label]) => (
          <Card key={key} style={fileErrors[key] ? { borderColor: colors.red, borderWidth: 2 } : undefined}>
          <Text weight="bold">{label}</Text>
          {verificationIssues[key] ? <Text color={colors.red} weight="bold">طلبت الإدارة إعادة رفع الملف: {verificationIssues[key]}</Text> : null}
          {documents[key] && !verificationIssues[key] ? (
            <Text color={colors.green} weight="bold">
              ✓ تم الرفع والتحقق — لا يمكن رفعه مرة أخرى
            </Text>
          ) : (
            <><Button
              title={verificationIssues[key] ? `التقاط نسخة جديدة من ${label}` : `التقاط ${label} بالكاميرا`}
              variant="outline"
              loading={busy === key}
              onPress={() => void capture(key, label)}
            /><Button title="اختيار صورة من المعرض" variant="outline" loading={busy === key} onPress={() => void capture(key, label, true)} /></>
          )}
            {fileErrors[key] ? <Text color={colors.red} size={12} weight="bold">{fileErrors[key]}</Text> : null}
        </Card>
      ))}
      {error ? <ErrorNotice message={error} /> : null}
      {notice ? (
        <Text color={colors.green} weight="bold">
          {notice}
        </Text>
      ) : null}
      <Button
        title="إرسال البيانات والمستندات للمراجعة"
        loading={saving}
        onPress={() => void submit()}
      />
    </Screen>
  );
}
