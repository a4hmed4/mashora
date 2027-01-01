import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useState } from "react";
import { Alert, Image, Pressable, StyleSheet, View } from "react-native";
import * as ImagePicker from "expo-image-picker";
import { useFocusEffect } from "expo-router";
import { useAuth } from "@/auth/AuthProvider";
import { api, ApiError, getLocalFileSize, registerForPushNotifications, uploadFile } from "@/api/client";
import { Button, Card, ErrorNotice, Field, Screen, StatusPill, Text, TopBar } from "@/components/ui";
import type { Consultation, LawyerProfile, Specialty } from "@/types/api";
import { consultationNumber, formatDateTime, formatEGP } from "@/format";
import { colors, radii, spacing } from "@/theme";

const roleLabel: Record<string, string> = {
  CLIENT: "عميل",
  LAWYER: "محامٍ",
  LAW_OFFICE: "مكتب محاماة",
  MANAGER: "مدير",
  ADMIN: "مسؤول النظام",
};
const lawyerSpecialties: Array<{ value: Specialty; label: string }> = [
  { value: "CRIMINAL", label: "جنائي" }, { value: "CIVIL", label: "مدني" },
  { value: "FAMILY", label: "أحوال شخصية" }, { value: "COMMERCIAL", label: "شركات وتجاري" },
  { value: "REAL_ESTATE", label: "عقاري" }, { value: "LABOR", label: "عمالي" },
];

export default function ProfileScreen() {
  const params = useLocalSearchParams<{ complete?: string; accountType?: "CLIENT" | "LAWYER" | "LAW_OFFICE" }>();
  const { user, updateUser, signOut } = useAuth();
  const needsCompletion = params.complete === "true";
  const [bio, setBio] = useState(user?.bio ?? "");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [registeringPush, setRegisteringPush] = useState(false);
  const [lawyerProfile, setLawyerProfile] = useState<LawyerProfile | null>(null);
  const [accountDetails, setAccountDetails] = useState<typeof user | null>(null);
  const [profilePhotoUrl, setProfilePhotoUrl] = useState("");
  const [lawyerBio, setLawyerBio] = useState("");
  const [lawyerConsultations, setLawyerConsultations] = useState<Consultation[]>([]);
  const [savingLawyerProfile, setSavingLawyerProfile] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [reactivating, setReactivating] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);

  const loadLawyerProfile = useCallback(async () => {
    if (user?.role !== "LAWYER") return;
    try {
      const [profile, active, completed] = await Promise.all([
        api.lawyer.profile(),
        api.lawyer.profileConsultations("IN_PROGRESS"),
        api.lawyer.profileConsultations("COMPLETED"),
      ]);
      setLawyerProfile(profile);
      setLawyerBio(profile.bio);
      setLawyerConsultations([...active.results, ...completed.results]);
      if (profile.profileImageId) {
        const signed = await api.uploads.download(profile.profileImageId);
        setProfilePhotoUrl(signed.downloadUrl);
      } else setProfilePhotoUrl("");
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "تعذر تحميل ملف المحامي.");
    }
  }, [user?.role]);

  useFocusEffect(useCallback(() => { void loadLawyerProfile(); }, [loadLawyerProfile]));

  const loadAccountDetails = useCallback(async () => {
    try {
      const details = await api.auth.me(); setAccountDetails(details); setBio(details.bio ?? ""); await updateUser(details);
      if (user?.role !== "LAWYER" && details.profileImageId) {
        const signed = await api.uploads.download(details.profileImageId);
        setProfilePhotoUrl(signed.downloadUrl);
      } else if (user?.role !== "LAWYER") setProfilePhotoUrl("");
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "تعذر تحميل بيانات الحساب.");
    }
  }, [user?.role, updateUser]);
  useFocusEffect(useCallback(() => { void loadAccountDetails(); }, [loadAccountDetails]));

  const saveLawyerProfile = async () => {
    if (!lawyerProfile?.specialties.length) {
      setError("اختر مجالاً قانونياً واحداً على الأقل.");
      return;
    }
    setSavingLawyerProfile(true);
    setError("");
    setNotice("");
    try {
      const updated = await api.lawyer.updateProfile({
        bio: lawyerBio.trim(),
        specialties: lawyerProfile?.specialties ?? [],
      });
      setLawyerProfile(updated);
      setNotice("تم حفظ النبذة والخدمات.");
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "تعذر حفظ ملف المحامي.");
    } finally {
      setSavingLawyerProfile(false);
    }
  };

  const changeProfilePhoto = async () => {
    setUploadingPhoto(true);
    setError("");
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) throw new Error("اسمح بالوصول إلى الصور لاختيار صورة الملف الشخصي.");
      const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], allowsEditing: true, aspect: [1, 1], quality: 0.85 });
      const asset = picked.assets?.[0];
      if (picked.canceled || !asset) return;
      const mimeType = asset.mimeType ?? "image/jpeg";
      const sizeBytes = await getLocalFileSize(asset.uri, asset.fileSize ?? asset.file?.size);
      if (!sizeBytes || sizeBytes > 10 * 1024 * 1024 || !["image/jpeg", "image/png"].includes(mimeType)) {
        throw new Error("اختر صورة JPG أو PNG لا يتجاوز حجمها 10 ميجابايت.");
      }
      const upload = await api.uploads.presign({ kind: "IMAGE", fileName: asset.fileName ?? "lawyer-profile.jpg", mimeType, sizeBytes });
      await uploadFile(asset.uri, upload.uploadUrl, mimeType, asset.file);
      await api.uploads.confirm(upload.attachmentId);
      if (user?.role === "LAWYER") {
        await api.lawyer.updateProfile({ profileImageId: upload.attachmentId });
        await loadLawyerProfile();
      } else {
        const updated = await api.auth.updateMe({ profileImageId: upload.attachmentId });
        await updateUser(updated);
        setProfilePhotoUrl((await api.uploads.download(upload.attachmentId)).downloadUrl);
      }
      await loadAccountDetails();
      setNotice("تم تحديث صورة الملف الشخصي.");
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : caught instanceof Error ? caught.message : "تعذر تحديث الصورة.");
    } finally {
      setUploadingPhoto(false);
    }
  };

  const save = async () => {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const updated = await api.auth.updateMe({ bio: bio.trim() });
      await updateUser(updated);
      setNotice("تم تحديث بياناتك.");
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "تعذر حفظ التغييرات.");
    } finally {
      setSaving(false);
    }
  };

  const logout = async () => {
    setLoggingOut(true);
    await signOut();
    router.replace("/auth");
  };

  const deleteAccount = () => Alert.alert(
    "حذف الحساب نهائيًا",
    "سيتم حذف بيانات الملف الشخصي والمستندات والإشعارات وبيانات التحويل نهائيًا. لا يمكن التراجع عن العملية.",
    [
      { text: "إلغاء", style: "cancel" },
      { text: "حذف نهائيًا", style: "destructive", onPress: () => {
        setSaving(true); setError("");
        void api.auth.deleteAccount().then(async () => { await signOut(); router.replace("/auth"); }).catch((caught) => setError(caught instanceof ApiError ? caught.message : "تعذر حذف الحساب.")).finally(() => setSaving(false));
      } },
    ],
  );

  const enableNotifications = async () => {
    setRegisteringPush(true);
    setError("");
    setNotice("");
    try {
      const mode = await registerForPushNotifications();
      setNotice(mode === "push"
        ? "تم تفعيل الإشعارات الفورية لهذا الجهاز. ستصل التنبيهات الجديدة عند إغلاق التطبيق أيضاً."
        : "تم تفعيل تنبيهات الجهاز أثناء استخدام التطبيق. لتصل عند إغلاقه، ثبّت Development Build واربط المشروع بـ EAS.");
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : caught instanceof Error ? caught.message : "تعذر تفعيل الإشعارات.");
    } finally {
      setRegisteringPush(false);
    }
  };

  const accountVerified = Boolean(accountDetails?.isVerified);

  return (
    <Screen>
      <TopBar title="حسابي" subtitle="بياناتك وإعدادات التطبيق" trailing={<Pressable onPress={() => setAccountMenuOpen((open) => !open)} hitSlop={12} accessibilityRole="button" accessibilityLabel="قائمة الحساب"><Text size={26} color={colors.navy}>⋮</Text></Pressable>} />
      {accountMenuOpen ? <Card><Button title="حذف الحساب نهائيًا" variant="outline" loading={saving} onPress={() => { setAccountMenuOpen(false); deleteAccount(); }} /></Card> : null}
      <Card style={styles.profileCard}>
        <Pressable onPress={() => void changeProfilePhoto()} accessibilityRole="button" accessibilityLabel="تغيير صورة الملف الشخصي">
            {profilePhotoUrl ? <Image source={{ uri: profilePhotoUrl }} style={styles.avatarImage} /> : <View style={styles.avatar}><Text size={28} color={colors.gold} weight="bold">{user?.name?.trim().charAt(0) || "م"}</Text></View>}
            <Text size={12} color={colors.navy} weight="bold">{uploadingPhoto ? "جارٍ رفع الصورة…" : "إضافة أو تغيير الصورة"}</Text>
        </Pressable>
        <View style={styles.nameRow}>
          <View accessibilityLabel={accountVerified ? "حساب موثّق" : "حساب غير موثّق"} style={[styles.verifiedCheck, !accountVerified && styles.unverifiedCheck]}><Text size={11} color="#FFFFFF" weight="bold">✓</Text></View>
          <Text size={19} weight="bold">{user?.name || "مستخدم مشوري"}</Text>
        </View>
        <Text size={13} color={colors.muted}>{roleLabel[user?.role ?? "CLIENT"]}</Text>
        {lawyerProfile ? <Text size={13} color={colors.gold} weight="bold">★ {Number(lawyerProfile.ratingAvg).toFixed(1)} · {lawyerProfile.ratingCount} تقييم</Text> : null}
        {user?.phone ? <Text size={13} color={colors.muted}>{user.phone}</Text> : null}
        {user?.email ? <Text size={13} color={colors.muted}>{user.email}</Text> : null}
      </Card>
      {needsCompletion ? <Card style={{ borderColor: colors.gold, backgroundColor: colors.goldSoft }}><Text size={17} weight="bold">أكمل بيانات حسابك</Text><Text size={12} color={colors.muted}>تم إنشاء الحساب الأساسي. أكمل بيانات {params.accountType === "LAWYER" ? "المحامي" : params.accountType === "LAW_OFFICE" ? "المكتب" : "العميل"} لتفعيل الحساب.</Text><Button title="استكمال البيانات الآن" onPress={() => router.push({ pathname: "/auth/register", params: { privacyAccepted: "true", accountType: params.accountType ?? "CLIENT" } })} /></Card> : null}
      {user?.needsDataReview ? <Card style={{ borderColor: colors.orange, backgroundColor: colors.orangeSoft }}><Text size={17} weight="bold">مراجعة بيانات الحساب</Text><Text size={12} color={colors.muted}>لم يتم استخدام الحساب لمدة 3 أشهر، لذلك تم إيقافه مؤقتًا. راجع بياناتك أو اتركها كما هي ثم فعّل الحساب.</Text><Button title="البيانات صحيحة — تفعيل الحساب" loading={reactivating} onPress={() => { setReactivating(true); void api.auth.reactivate().then(updateUser).then(() => setNotice("تم تفعيل الحساب بنجاح.")).catch((e) => setError(e instanceof ApiError ? e.message : "تعذر تفعيل الحساب.")).finally(() => setReactivating(false)); }} /><Button title="مراجعة وتحديث البيانات" variant="outline" onPress={() => router.push("/account/verification")} /></Card> : null}
      <Card>
        <Text size={16} weight="bold">بيانات الحساب والتوثيق</Text>
        <Info label="حالة الحساب" value={accountDetails?.accountStatus || "نشط"} />
        <Text size={12} color={colors.muted}>بيانات الهوية والمستندات محفوظة في تبويب المستندات المنفصل.</Text>
        <Button title="المستندات والتوثيقات" variant="outline" onPress={() => router.push("/account/documents")} />
        <Info label="رقم الهاتف" value={`${accountDetails?.phone || user?.phone || "غير مسجل"} · ${accountDetails?.phoneVerified ? "موثق" : "غير موثق"}`} positive={Boolean(accountDetails?.phoneVerified)} />
        <Info label="البريد الإلكتروني" value={`${accountDetails?.email || user?.email || "غير مسجل"} · ${accountDetails?.emailVerified ? "موثق" : "غير موثق"}`} positive={Boolean(accountDetails?.emailVerified)} />
        <Text size={12} color={colors.muted}>أكمل أو حدّث بيانات الهوية والعنوان ومقر العمل والمستندات. تُلتقط صور التوثيق بالكاميرا مباشرة.</Text>
        <Button title="إكمال البيانات والتقاط المستندات" variant="outline" onPress={() => router.push("/account/verification")} />
      </Card>
      {accountDetails?.officeProfile ? (
        <Card>
          <Text size={16} weight="bold">بيانات المكتب</Text>
          <Info label="اسم المكتب" value={accountDetails.officeProfile.legalName} />
          <Info label="رقم المكتب" value={accountDetails.officeProfile.phone} />
          <Info label="العنوان" value={accountDetails.officeProfile.address} />
          <Info label="حالة الاعتماد" value={accountDetails.officeProfile.isApproved ? "معتمد" : "بانتظار اعتماد الإدارة"} positive={accountDetails.officeProfile.isApproved} />
          <Info label="تقييم المكتب" value={`★ ${Number(accountDetails.officeProfile.ratingAvg).toFixed(1)} / 5`} />
          <Button title="رصيد المكتب والأرباح" onPress={() => router.push("/law-office/earnings")} />
        </Card>
      ) : null}
      {user?.role === "CLIENT" ? <Card><Text size={16} weight="bold">رصيد العميل</Text><Text size={12} color={colors.muted}>تابع عمليات الدفع والإيصالات الخاصة بكل استشارة.</Text><Button title="فتح صفحة الرصيد" onPress={() => router.push("/(tabs)/payments")} /></Card> : null}
      {(user?.role === "LAWYER" || user?.role === "LAW_OFFICE") ? <Card><Text size={16} weight="bold">بيانات استلام التحويل</Text><Text size={12} color={colors.muted}>أضف الحساب أو المحفظة التي تستقبل عليها مستحقاتك.</Text><Button title="إدارة بيانات التحويل" variant="outline" onPress={() => router.push("/account/payout-details")} /></Card> : null}
      {user?.role === "LAWYER" && lawyerProfile ? (
        <>
          <Card>
            <Text size={17} weight="bold">نبذة وخدمات المحامي</Text>
            <Text size={13} weight="bold">مجالات المحاماة</Text>
            <View style={styles.specialtiesWrap}>
              {lawyerSpecialties.map((item) => {
                const selected = lawyerProfile.specialties.includes(item.value);
                return <Pressable key={item.value} accessibilityRole="button" accessibilityState={{ selected }} onPress={() => setLawyerProfile((current) => current ? { ...current, specialties: selected ? current.specialties.filter((value) => value !== item.value) : [...current.specialties, item.value] } : current)} style={[styles.specialtyChip, selected && styles.specialtyChipSelected]}><Text size={12} color={selected ? colors.surface : colors.navy} weight="bold">{selected ? "✓ " : ""}{item.label}</Text></Pressable>;
              })}
            </View>
            <Field label="نبذة عنك" value={lawyerBio} onChangeText={setLawyerBio} multiline maxLength={3000} placeholder="اكتب خبراتك ومجالات عملك" />
            <Button title="حفظ الملف المهني" loading={savingLawyerProfile} onPress={() => void saveLawyerProfile()} />
            <Button title="إدارة بطاقات الخدمات" variant="outline" onPress={() => router.push("/lawyer/services")} />
          </Card>
          <View style={styles.statsGrid}>
            <Stat label="التقييم" value={`${Number(lawyerProfile.ratingAvg).toFixed(1)} / 5`} />
            {lawyerProfile.officeName ? <Stat label="متوسط تقييم المكتب" value={`${Number(lawyerProfile.officeRatingAvg ?? 0).toFixed(1)} / 5`} /> : null}
            <Stat label="نجاح التواصل" value={`${lawyerProfile.successRate}%`} />
            <Stat label="استشارات مكتملة" value={String(lawyerProfile.completedConsultations)} />
            <Stat label="استشارات جارية" value={String(lawyerProfile.inProgressConsultations)} />
            <Stat label="المستوى" value={lawyerProfile.level} />
            <Stat label="متوسط الرد" value={lawyerProfile.averageResponseMinutes == null ? "لا توجد بيانات" : `${lawyerProfile.averageResponseMinutes} دقيقة`} />
            <Stat label="تاريخ التسجيل" value={formatDateTime(lawyerProfile.joinedAt)} />
            <Stat label="آخر تواجد" value={lawyerProfile.lastSeenAt ? formatDateTime(lawyerProfile.lastSeenAt) : "غير مسجل"} />
          </View>
          <Card>
            <Text size={17} weight="bold">توثيقات الحساب</Text>
            <Verification label="الهوية الشخصية" verified={lawyerProfile.identityVerified} />
            <Verification label="رقم الجوال" verified={lawyerProfile.phoneVerified} />
            <Verification label="البريد الإلكتروني" verified={lawyerProfile.emailVerified} />
            <Verification label="كارنيه مزاولة المهنة" verified={lawyerProfile.barCardVerified} />
          </Card>
          <Card>
            <Text size={17} weight="bold">استشاراتي الجارية والمكتملة</Text>
            {lawyerConsultations.length ? lawyerConsultations.map((item) => (
              <Pressable key={item.id} onPress={() => router.push({ pathname: "/consultations/[id]", params: { id: item.id } })} style={styles.consultationRow}>
                <Text weight="bold">{consultationNumber(item.publicNumber)} · {item.title}</Text>
                <StatusPill status={item.status} />
                <Text size={12} color={colors.muted}>{formatEGP(item.price)} · {item.clientName}</Text>
              </Pressable>
            )) : <Text color={colors.muted}>لا توجد استشارات جارية أو مكتملة.</Text>}
          </Card>
          <Card>
            <Text size={17} weight="bold">تقييمات العملاء</Text>
            {lawyerProfile.recentRatings.length ? lawyerProfile.recentRatings.map((review, index) => (
              <View key={`${review.consultationNumber}-${index}`} style={styles.reviewRow}>
                <Text weight="bold">★ {review.stars} من 5 · الاستشارة #{review.consultationNumber}</Text>
                {review.comment ? <Text>{review.comment}</Text> : null}
                {review.officeComment ? <Text size={12} color={colors.muted}>عن المكتب: {review.officeComment}</Text> : null}
                <Text size={11} color={colors.muted}>{formatDateTime(review.createdAt)}</Text>
              </View>
            )) : <Text color={colors.muted}>لم تصل تقييمات بعد.</Text>}
          </Card>
        </>
      ) : null}
      {user?.role === "LAWYER" ? (
        <Button title="الأرباح والسحب" onPress={() => router.push("/lawyer/earnings")} />
      ) : null}
      {user?.role === "LAW_OFFICE" ? <Button title="رصيد المكتب والأرباح" onPress={() => router.push("/(tabs)/office-wallet")} /> : null}
      {user?.role === "LAWYER" && !lawyerProfile ? (
        <Card>
          <Text weight="bold">الملف المهني غير متاح حاليًا</Text>
          <Text size={12} color={colors.muted}>تأكد من تشغيل خدمة الباك اند وتحديثها بآخر migrations، ثم أعد المحاولة.</Text>
          <Button title="إعادة تحميل الملف" variant="outline" onPress={() => void loadLawyerProfile()} />
        </Card>
      ) : null}
      {user?.role !== "LAWYER" ? <Card>
        <Text size={16} weight="bold">{user?.role === "LAW_OFFICE" ? "نبذة المكتب" : "نبذتك الشخصية"}</Text>
        <Field label={user?.role === "LAW_OFFICE" ? "عن المكتب وخدماته" : "نبذة عنك"} value={bio} onChangeText={setBio} multiline maxLength={3000} placeholder={user?.role === "LAW_OFFICE" ? "اكتب نبذة المكتب وخبراته وخدماته" : "اكتب نبذة قصيرة عنك"} />
        <Button title="حفظ النبذة" loading={saving} onPress={save} />
      </Card> : null}
      {error ? <ErrorNotice message={error} /> : null}
      {notice ? <Text color={colors.green} weight="bold">{notice}</Text> : null}
      <Button title="إقرار وشروط استخدام الحساب PDF" variant="outline" onPress={() => router.push("/account/terms")} />
      <Button title="الإشعارات" variant="outline" onPress={() => router.push("/notifications")} />
      <Button title="تفعيل إشعارات هذا الجهاز" variant="outline" loading={registeringPush} onPress={() => void enableNotifications()} />
      <Button title="تسجيل الخروج" variant="outline" loading={loggingOut} onPress={() => void logout()} />
      <Text size={12} color={colors.muted} style={{ textAlign: "center", marginTop: spacing.xs }}>مشوري — استشارات قانونية بخطوات واضحة</Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  profileCard: { alignItems: "center", paddingVertical: spacing.xl },
  avatar: { width: 74, height: 74, borderRadius: 26, backgroundColor: colors.navy, alignItems: "center", justifyContent: "center", marginBottom: spacing.xs },
  avatarImage: { width: 84, height: 84, borderRadius: 42, marginBottom: spacing.xs, borderWidth: 2, borderColor: colors.gold },
  nameRow: { flexDirection: "row-reverse", alignItems: "center", gap: 7, marginTop: spacing.xs },
  verifiedCheck: { width: 19, height: 19, borderRadius: 10, backgroundColor: "#1877F2", alignItems: "center", justifyContent: "center" },
  unverifiedCheck: { backgroundColor: "#9AA3AD" },
  statsGrid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  consultationRow: { paddingVertical: spacing.xs, borderBottomWidth: 1, borderBottomColor: colors.border, gap: 3 },
  reviewRow: { paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.border, gap: 2 },
  specialtiesWrap: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs },
  specialtyChip: { borderWidth: 1, borderColor: colors.border, borderRadius: radii.pill, paddingHorizontal: spacing.sm, paddingVertical: spacing.xs },
  specialtyChipSelected: { backgroundColor: colors.navy, borderColor: colors.navy },
  verificationRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: spacing.xs },
});

function Stat({ label, value }: { label: string; value: string }) {
  return <Card style={{ width: "48%", minHeight: 78 }}><Text size={12} color={colors.muted}>{label}</Text><Text size={15} weight="bold">{value}</Text></Card>;
}

function Verification({ label, verified }: { label: string; verified: boolean }) {
  return <View style={styles.verificationRow}><Text>{label}</Text><Text color={verified ? colors.green : colors.orange} weight="bold">{verified ? "✓ موثّق" : "بانتظار التوثيق"}</Text></View>;
}

function Info({ label, value, positive }: { label: string; value: string; positive?: boolean }) {
  return <View style={styles.verificationRow}><Text size={12} color={colors.muted}>{label}</Text><Text size={12} color={positive === undefined ? colors.ink : positive ? colors.green : colors.orange} weight="medium">{value}</Text></View>;
}
