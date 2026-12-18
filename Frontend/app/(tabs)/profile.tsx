import { router } from "expo-router";
import { useCallback, useState } from "react";
import { Image, Pressable, StyleSheet, View } from "react-native";
import * as ImagePicker from "expo-image-picker";
import { useFocusEffect } from "expo-router";
import { useAuth } from "@/auth/AuthProvider";
import { api, ApiError, registerForPushNotifications, uploadFile } from "@/api/client";
import { Button, Card, ErrorNotice, Field, Screen, StatusPill, Text, TopBar } from "@/components/ui";
import type { Consultation, LawyerProfile } from "@/types/api";
import { consultationNumber, formatDateTime, formatEGP } from "@/format";
import { colors, radii, spacing } from "@/theme";

const roleLabel: Record<string, string> = {
  CLIENT: "عميل",
  LAWYER: "محامٍ",
  LAW_OFFICE: "مكتب محاماة",
  MANAGER: "مدير",
  ADMIN: "مسؤول النظام",
};

export default function ProfileScreen() {
  const { user, updateUser, signOut } = useAuth();
  const [name, setName] = useState(user?.name ?? "");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [registeringPush, setRegisteringPush] = useState(false);
  const [lawyerProfile, setLawyerProfile] = useState<LawyerProfile | null>(null);
  const [profilePhotoUrl, setProfilePhotoUrl] = useState("");
  const [lawyerBio, setLawyerBio] = useState("");
  const [servicesText, setServicesText] = useState("");
  const [lawyerConsultations, setLawyerConsultations] = useState<Consultation[]>([]);
  const [savingLawyerProfile, setSavingLawyerProfile] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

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
      setServicesText(profile.services.join("، "));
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

  const saveLawyerProfile = async () => {
    setSavingLawyerProfile(true);
    setError("");
    setNotice("");
    try {
      const updated = await api.lawyer.updateProfile({
        bio: lawyerBio.trim(),
        services: servicesText.split(/[،,]/).map((item) => item.trim()).filter(Boolean),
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
      const sizeBytes = asset.fileSize ?? asset.file?.size ?? (await fetch(asset.uri).then((response) => response.blob())).size;
      if (!sizeBytes || sizeBytes > 10 * 1024 * 1024 || !["image/jpeg", "image/png"].includes(mimeType)) {
        throw new Error("اختر صورة JPG أو PNG لا يتجاوز حجمها 10 ميجابايت.");
      }
      const upload = await api.uploads.presign({ kind: "IMAGE", fileName: asset.fileName ?? "lawyer-profile.jpg", mimeType, sizeBytes });
      await uploadFile(asset.uri, upload.uploadUrl, mimeType, asset.file);
      await api.uploads.confirm(upload.attachmentId);
      await api.lawyer.updateProfile({ profileImageId: upload.attachmentId });
      await loadLawyerProfile();
      setNotice("تم تحديث صورة الملف الشخصي.");
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : caught instanceof Error ? caught.message : "تعذر تحديث الصورة.");
    } finally {
      setUploadingPhoto(false);
    }
  };

  const save = async () => {
    if (name.trim().length < 2) {
      setError("اكتب اسماً مكوّناً من حرفين على الأقل.");
      return;
    }
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const updated = await api.auth.updateMe(name.trim());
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

  const enableNotifications = async () => {
    setRegisteringPush(true);
    setError("");
    setNotice("");
    try {
      await registerForPushNotifications();
      setNotice("تم تفعيل إشعارات مشوري على هذا الجهاز.");
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : caught instanceof Error ? caught.message : "تعذر تفعيل الإشعارات.");
    } finally {
      setRegisteringPush(false);
    }
  };

  return (
    <Screen>
      <TopBar title="حسابي" subtitle="بياناتك وإعدادات التطبيق" />
      <Card style={styles.profileCard}>
        {user?.role === "LAWYER" ? (
          <Pressable onPress={() => void changeProfilePhoto()} accessibilityRole="button" accessibilityLabel="تغيير صورة المحامي">
            {profilePhotoUrl ? <Image source={{ uri: profilePhotoUrl }} style={styles.avatarImage} /> : <View style={styles.avatar}><Text size={28} color={colors.gold} weight="bold">{user?.name?.trim().charAt(0) || "م"}</Text></View>}
            <Text size={12} color={colors.navy} weight="bold">{uploadingPhoto ? "جارٍ رفع الصورة…" : "تغيير الصورة"}</Text>
          </Pressable>
        ) : <View style={styles.avatar}><Text size={28} color={colors.gold} weight="bold">{user?.name?.trim().charAt(0) || "م"}</Text></View>}
        <Text size={19} weight="bold">{user?.name || "مستخدم مشوري"}</Text>
        <Text size={13} color={colors.muted}>{roleLabel[user?.role ?? "CLIENT"]}</Text>
        {lawyerProfile?.verifiedBadge ? <Text size={13} color={colors.green} weight="bold">✓ محامٍ موثّق</Text> : null}
        {lawyerProfile ? <Text size={13} color={colors.gold} weight="bold">★ {Number(lawyerProfile.ratingAvg).toFixed(1)} · {lawyerProfile.ratingCount} تقييم</Text> : null}
        {user?.phone ? <Text size={13} color={colors.muted}>{user.phone}</Text> : null}
        {user?.email ? <Text size={13} color={colors.muted}>{user.email}</Text> : null}
      </Card>
      {user?.role === "LAWYER" && lawyerProfile ? (
        <>
          <Card>
            <Text size={17} weight="bold">نبذة وخدمات المحامي</Text>
            <Field label="نبذة عنك" value={lawyerBio} onChangeText={setLawyerBio} multiline maxLength={3000} placeholder="اكتب خبراتك ومجالات عملك" />
            <Field label="الخدمات (افصل بينها بفاصلة)" value={servicesText} onChangeText={setServicesText} multiline maxLength={1800} placeholder="صياغة العقود، الاستشارات، التمثيل القانوني" />
            <Button title="حفظ الملف المهني" loading={savingLawyerProfile} onPress={() => void saveLawyerProfile()} />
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
          <Button title="الأرباح والسحب" onPress={() => router.push("/lawyer/earnings")} />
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
      <Card>
        <Text size={16} weight="bold">البيانات الشخصية</Text>
        <Field label="الاسم" value={name} onChangeText={setName} maxLength={160} />
        <Button title="حفظ التغييرات" loading={saving} onPress={save} />
      </Card>
      {error ? <ErrorNotice message={error} /> : null}
      {notice ? <Text color={colors.green} weight="bold">{notice}</Text> : null}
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
  statsGrid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  consultationRow: { paddingVertical: spacing.xs, borderBottomWidth: 1, borderBottomColor: colors.border, gap: 3 },
  reviewRow: { paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.border, gap: 2 },
  verificationRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: spacing.xs },
});

function Stat({ label, value }: { label: string; value: string }) {
  return <Card style={{ width: "48%", minHeight: 78 }}><Text size={12} color={colors.muted}>{label}</Text><Text size={15} weight="bold">{value}</Text></Card>;
}

function Verification({ label, verified }: { label: string; verified: boolean }) {
  return <View style={styles.verificationRow}><Text>{label}</Text><Text color={verified ? colors.green : colors.orange} weight="bold">{verified ? "✓ موثّق" : "بانتظار التوثيق"}</Text></View>;
}
