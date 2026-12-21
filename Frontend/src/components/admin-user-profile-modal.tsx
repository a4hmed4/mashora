import { useEffect, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { api, ApiError } from "@/api/client";
import { Button, Card, ErrorNotice, Text } from "@/components/ui";
import { formatDateTime } from "@/format";
import type { AdminUserDetail, Specialty } from "@/types/api";
import { colors, spacing } from "@/theme";
import { buildReportHtml, exportReportPdf, reportTimestamp } from "@/reports/pdf";
import { openFileInApp } from "@/files/openInApp";

const specialtyLabels: Record<Specialty, string> = { CRIMINAL: "الجنائي", CIVIL: "المدني", FAMILY: "الأحوال الشخصية", COMMERCIAL: "الشركات والتجاري", REAL_ESTATE: "العقاري", LABOR: "العمالي" };

export function AdminUserProfileModal({ userId, onClose }: { userId: string | null; onClose: () => void }) {
  const [profile, setProfile] = useState<AdminUserDetail | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!userId) { setProfile(null); return; }
    let live = true;
    setLoading(true); setError("");
    api.admin.userDetail(userId).then((value) => { if (live) setProfile(value); })
      .catch((caught) => { if (live) setError(caught instanceof ApiError ? caught.message : "تعذر تحميل ملف المستخدم."); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [userId]);

  const openDocument = async (id: number | null, title: string) => {
    if (!id) { setError(`لم يتم رفع مستند ${title}.`); return; }
    try { const result = await api.uploads.download(id); await openFileInApp(result.downloadUrl); }
    catch (caught) { setError(caught instanceof ApiError ? caught.message : "تعذر فتح المستند."); }
  };

  const documents = profile ? [
    ["الصورة الشخصية", profile.lawyerProfile?.profileImageAttachmentId ?? null],
    ["وجه البطاقة", profile.identityProfile?.idFrontAttachmentId ?? null],
    ["ظهر البطاقة", profile.identityProfile?.idBackAttachmentId ?? null],
    ["صورة الوجه الأمامية", profile.identityProfile?.selfieFrontAttachmentId ?? null],
    ["صورة الجانب الأيمن", profile.identityProfile?.selfieRightAttachmentId ?? null],
    ["صورة الجانب الأيسر", profile.identityProfile?.selfieLeftAttachmentId ?? null],
    ["كارنيه المحاماة", profile.lawyerProfile?.barCardAttachmentId ?? null],
    ["ترخيص المكتب", profile.officeProfile?.licenseAttachmentId ?? null],
  ] as Array<[string, number | null]> : [];

  const exportTerms = async () => {
    if (!profile) return;
    const titleByRole: Record<string, string> = { CLIENT: "العميل", LAWYER: "المحامي", LAW_OFFICE: "مكتب المحاماة" };
    const roleTitle = titleByRole[profile.role] ?? "مستخدم المنصة";
    const clauses = [
      "تقتصر مسؤولية منصة مشوري على تشغيل الخدمات والعمليات المسجلة داخل المنصة، ولا تمتد لاتفاقات أو مدفوعات أو تواصل يجري خارجها.",
      "يلتزم صاحب الحساب بصحة بياناته وحماية بيانات الدخول والمحافظة على سرية المعلومات والملفات التي يطلع عليها.",
      "يلتزم صاحب الحساب باستخدام وسائل التواصل والدفع والإبلاغ المعتمدة داخل المنصة وعدم تجاوزها أو التحايل عليها.",
      profile.role === "LAWYER" || profile.role === "LAW_OFFICE" ? "يلتزم مقدم الخدمة بالمحافظة على سرية العملاء وتقديم الخدمات وفق بيانات الحساب والتخصصات المعتمدة." : "يلتزم العميل بتقديم معلومات صحيحة والتواصل باحترام واستخدام الخدمات للغرض القانوني المطلوب.",
      "تتم معالجة الشكاوى والمدفوعات والتسويات المتعلقة بخدمات المنصة عبر القنوات الرسمية داخل التطبيق.",
    ];
    const html = buildReportHtml({ title: `مستند شروط الحساب — ${roleTitle}`, subtitle: "نسخة رسمية من نظام مشوري", generatedAt: reportTimestamp(), sections: [
      { title: "بيانات الحساب", rows: [["الاسم", profile.name], ["الدور", roleTitle], ["الهاتف", profile.phone ?? "—"], ["البريد الإلكتروني", profile.email ?? "—"], ["تاريخ تسجيل الحساب", formatDateTime(profile.dateJoined)], ["تاريخ إصدار المستند", formatDateTime(new Date().toISOString())]] },
      { title: "الإقرار وشروط استخدام المنصة", rows: clauses.map((clause, index) => [`${index + 1}.`, clause]) },
      { title: "الإقرار والتوقيع", rows: [["أقر بالاطلاع على الشروط أعلاه والالتزام بها.", ""], ["اسم صاحب الحساب", profile.name], ["التاريخ", "........................................"], ["التوقيع", "\n\n........................................................"]] },
    ] });
    await exportReportPdf(html, `شروط حساب ${profile.name}`);
  };

  return <Modal visible={Boolean(userId)} animationType="slide" transparent onRequestClose={onClose}>
    <View style={styles.overlay}>
      <View style={styles.sheet}>
        <View style={styles.header}><View><Text size={18} weight="bold">ملف المستخدم</Text><Text size={11} color={colors.muted}>البيانات والتوثيقات المسجلة</Text></View><Pressable onPress={onClose} style={styles.close}><Text size={18} weight="bold" color={colors.navy}>×</Text></Pressable></View>
        <ScrollView contentContainerStyle={{ gap: spacing.sm }}>
          {loading ? <Text color={colors.muted}>جارٍ تحميل الملف…</Text> : null}
          {error ? <ErrorNotice message={error} /> : null}
          {profile ? <>
            <Card><Text size={17} weight="bold">{profile.name || "بلا اسم"}</Text><Text size={12} color={colors.muted}>{roleLabel(profile.role)} · {profile.phone || "لا يوجد هاتف"}</Text><Text size={12} color={colors.muted}>{profile.email || "لا يوجد بريد إلكتروني"}</Text><Text size={12}>الحساب: {statusLabel(profile.accountStatus)} · {profile.isActive ? "الدخول فعال" : "الدخول موقوف"}</Text><Text size={11} color={colors.muted}>تاريخ التسجيل: {formatDateTime(profile.dateJoined)}</Text><Text size={11} color={colors.muted}>الهاتف {profile.phoneVerified ? "موثق" : "غير موثق"} · البريد {profile.emailVerified ? "موثق" : "غير موثق"}</Text></Card>
            {profile.identityProfile ? <Card><Text weight="bold">الهوية والعنوان</Text><Text size={12}>الرقم القومي: {profile.identityProfile.nationalId || "—"}</Text><Text size={12}>العنوان: {profile.identityProfile.address || "—"}</Text><Text size={12} color={profile.identityProfile.verified ? colors.green : colors.orange}>{profile.identityProfile.verified ? "الهوية موثقة" : "الهوية بانتظار المراجعة"}</Text></Card> : null}
            {profile.lawyerProfile ? <Card><Text weight="bold">الملف المهني للمحامي</Text><Text size={12}>رقم القيد: {profile.lawyerProfile.barNumber || "—"} · {profile.lawyerProfile.credentialTitle || ""}</Text><Text size={12}>التخصصات: {profile.lawyerProfile.specialties.map((item) => specialtyLabels[item]).join("، ") || "—"}</Text><Text size={12}>الخبرة: {profile.lawyerProfile.yearsExperience} سنة · القضايا المكتملة: {profile.lawyerProfile.casesCount}</Text><Text size={12}>التقييم: ★ {Number(profile.lawyerProfile.ratingAvg).toFixed(1)} · {profile.lawyerProfile.isActive ? "محامٍ موثق ونشط" : "غير نشط"}</Text>{profile.lawyerProfile.bio ? <Text size={12}>{profile.lawyerProfile.bio}</Text> : null}</Card> : null}
            {profile.officeProfile ? <Card><Text weight="bold">بيانات مكتب المحاماة</Text><Text size={12}>الاسم: {profile.officeProfile.legalName}</Text><Text size={12}>رقم التسجيل: {profile.officeProfile.registrationNumber}</Text><Text size={12}>الهاتف: {profile.officeProfile.phone} · العنوان: {profile.officeProfile.address}</Text><Text size={12} color={profile.officeProfile.isActive && profile.officeProfile.isApproved ? colors.green : colors.orange}>{profile.officeProfile.isActive && profile.officeProfile.isApproved ? "المكتب معتمد" : "المكتب بانتظار الاعتماد"}</Text></Card> : null}
            <Card><Text weight="bold">المستندات والتوثيقات</Text>{documents.map(([title, id]) => <Button key={title} title={`${title}${id ? " · عرض" : " · غير مرفوع"}`} variant="outline" disabled={!id} onPress={() => void openDocument(id, title)} />)}</Card>
            <Card><Text weight="bold">المستند الرسمي للحساب</Text><Text size={12} color={colors.muted}>يتضمن بيانات الحساب وتاريخ التسجيل وشروط المنصة وموضع التوقيع.</Text><Button title={`إنشاء PDF — ${roleLabel(profile.role)}`} variant="outline" onPress={() => void exportTerms()} /></Card>
          </> : null}
        </ScrollView>
        <Button title="إغلاق" variant="outline" onPress={onClose} />
      </View>
    </View>
  </Modal>;
}

function roleLabel(role: string) { return ({ CLIENT: "عميل", LAWYER: "محامٍ", LAW_OFFICE: "مكتب محاماة", MANAGER: "مدير", ADMIN: "مدير النظام" } as Record<string, string>)[role] ?? role; }
function statusLabel(value: string) { return ({ ACTIVE: "نشط", PENDING_ADMIN_APPROVAL: "بانتظار الإدارة", PENDING_OFFICE_APPROVAL: "بانتظار المكتب", REJECTED: "مرفوض" } as Record<string, string>)[value] ?? value; }

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: "rgba(10,25,40,.55)", justifyContent: "flex-end" },
  sheet: { maxHeight: "92%", backgroundColor: colors.canvas, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: spacing.md, gap: spacing.sm },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  close: { width: 38, height: 38, borderRadius: 19, backgroundColor: colors.surface, alignItems: "center", justifyContent: "center" },
});
