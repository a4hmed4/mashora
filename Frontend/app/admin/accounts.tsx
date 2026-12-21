import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Alert, Image, Modal, Pressable, StyleSheet, View } from "react-native";
import { useAuth } from "@/auth/AuthProvider";
import { api, ApiError, cursorFromNext } from "@/api/client";
import { Button, Card, EmptyState, ErrorNotice, Screen, Text, TopBar } from "@/components/ui";
import { formatEGP, formatNumber } from "@/format";
import type { AdminStats, LawOfficeRecord, LawyerRecord, Specialty, TransactionRecord } from "@/types/api";
import { colors, radii, spacing } from "@/theme";
import { buildReportHtml, exportReportPdf, reportTimestamp } from "@/reports/pdf";
import { openFileInApp } from "@/files/openInApp";

const specialties: Specialty[] = ["CRIMINAL", "CIVIL", "FAMILY", "COMMERCIAL", "REAL_ESTATE", "LABOR"];
const labels: Record<Specialty, string> = {
  CRIMINAL: "الجنائي", CIVIL: "المدني", FAMILY: "الأحوال الشخصية",
  COMMERCIAL: "الشركات والتجاري", REAL_ESTATE: "العقاري", LABOR: "العمالي",
};

export default function AdminScreen() {
  const { user } = useAuth();
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [lawyers, setLawyers] = useState<LawyerRecord[]>([]);
  const [offices, setOffices] = useState<LawOfficeRecord[]>([]);
  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [lawyerCursor, setLawyerCursor] = useState<string | null>(null);
  const [transactionCursor, setTransactionCursor] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | number | null>(null);
  const [preview, setPreview] = useState<{ url: string; title: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [summary, lawyerPage, transactionPage, officePage] = await Promise.all([
        api.admin.stats(), api.admin.lawyers(), api.admin.transactions(), api.admin.lawOffices(),
      ]);
      setStats(summary);
      setLawyers(lawyerPage.results);
      setLawyerCursor(lawyerPage.next);
      setTransactions(transactionPage.results);
      setTransactionCursor(transactionPage.next);
      setOffices(officePage.results);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "تعذر تحميل لوحة الإدارة.");
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const toggleLawyer = async (lawyer: LawyerRecord) => {
    const nextActive = !lawyer.isActive;
    if (!nextActive) {
      Alert.alert("إيقاف حساب المحامي", `هل تريد إيقاف حساب ${lawyer.name}؟`, [
        { text: "رجوع", style: "cancel" },
        { text: "إيقاف", style: "destructive", onPress: () => void updateLawyerStatus(lawyer, nextActive) },
      ]);
      return;
    }
    await updateLawyerStatus(lawyer, nextActive);
  };

  const updateLawyerStatus = async (lawyer: LawyerRecord, isActive: boolean) => {
    setBusyId(lawyer.id);
    setError("");
    try {
      const updated = await api.admin.updateLawyer(lawyer.id, { isActive });
      setLawyers((items) => items.map((item) => item.id === lawyer.id ? { ...item, isActive: updated.isActive } : item));
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "تعذر تحديث الحساب.");
    } finally {
      setBusyId(null);
    }
  };

  const updateLawyerSpecialties = async (lawyer: LawyerRecord, next: Specialty[]) => {
    setBusyId(lawyer.id);
    setError("");
    try {
      const updated = await api.admin.updateLawyer(lawyer.id, { specialties: next });
      setLawyers((items) => items.map((item) => item.id === lawyer.id ? { ...item, specialties: updated.specialties } : item));
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "تعذر تحديث تخصصات المحامي.");
    } finally {
      setBusyId(null);
    }
  };

  const setOfficeStatus = async (office: LawOfficeRecord, isActive: boolean) => {
    setBusyId(office.id);
    setError("");
    try {
      const result = await api.admin.updateLawOffice(office.id, isActive);
      setOffices((items) => items.map((item) => item.id === office.id ? { ...item, isActive: result.isActive, isApproved: result.isApproved } : item));
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "تعذر تحديث اعتماد المكتب.");
    } finally {
      setBusyId(null);
    }
  };

  const refund = async (transaction: TransactionRecord) => {
    Alert.alert("تأكيد استرداد المبلغ", `سيتم طلب رد ${formatEGP(transaction.amount)} إلى وسيلة الدفع.`, [
      { text: "رجوع", style: "cancel" },
      { text: "تأكيد الاسترداد", style: "destructive", onPress: () => void processRefund(transaction) },
    ]);
  };

  const openDocument = async (attachmentId: number) => {
    try {
      const { downloadUrl } = await api.uploads.download(attachmentId);
      setPreview({ url: downloadUrl, title: "مستند الحساب" });
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "تعذر فتح المستند.");
    }
  };

  const processRefund = async (transaction: TransactionRecord) => {
    setBusyId(transaction.id);
    setError("");
    try {
      await api.admin.refund(transaction.id);
      setTransactions((items) => items.map((item) => item.id === transaction.id ? { ...item, status: "REFUNDED" } : item));
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "تعذر استرداد المبلغ.");
    } finally {
      setBusyId(null);
    }
  };

  if (user?.role !== "ADMIN" && user?.role !== "MANAGER") {
    return <Screen><EmptyState title="هذه الصفحة للإدارة فقط" /></Screen>;
  }

  return (
    <Screen>
      <TopBar title="إدارة المحامين والمكاتب" subtitle="مراجعة الحسابات وتحديث التخصصات والاعتماد" trailing={<Button title="رجوع للوحة" variant="outline" onPress={() => router.replace("/(tabs)")} />} />
      {error ? <ErrorNotice message={error} /> : null}
      <Pressable onPress={() => router.push("/(tabs)/admin-stats")}><Card><View style={styles.lawyerHeader}><View><Text size={16} weight="bold">إحصائيات المنصة</Text><Text size={12} color={colors.muted}>مستخدمون واستشارات وإيرادات</Text></View><Text color={colors.gold} weight="bold">التفاصيل ←</Text></View><View style={styles.lawyerHeader}><Text size={12}>المستخدمون {formatNumber(stats?.totalUsers ?? 0)}</Text><Text size={12}>الاستشارات {formatNumber(stats?.totalConsultations ?? 0)}</Text><Text size={12}>الإيرادات {formatEGP(stats?.totalRevenue ?? 0)}</Text></View></Card></Pressable>
      <Pressable onPress={() => router.push("/(tabs)/admin-users")}><Card><Text size={16} weight="bold">مستخدمو المنصة</Text><Text size={12} color={colors.muted}>إدارة وعرض حسابات العملاء والمحامين والمكاتب</Text><Text size={12} color={colors.navy} weight="bold">{formatNumber(stats?.totalUsers ?? 0)} حساب · عرض المستخدمين ←</Text></Card></Pressable>
      {user.role === "ADMIN" ? <Pressable onPress={() => router.push("/(tabs)/admin-finance")}><Card><View style={styles.lawyerHeader}><View><Text size={16} weight="bold">الرصيد والتمويل</Text><Text size={12} color={colors.muted}>الأرصدة وطلبات السحب والتحويلات</Text></View><Text color={colors.gold} weight="bold">فتح الصفحة ←</Text></View></Card></Pressable> : null}
      <Card>
        <Text size={16} weight="bold">مركز الإدارة</Text>
        <Text size={12} color={colors.muted}>راجع مستندات الهوية وتابع اعتماد الأرصدة وطلبات التحويل.</Text>
        <Button title="مراجعة التوثيقات" variant="outline" onPress={() => router.push("/admin/verifications")} />
        <Button title="إضافة محامٍ أو مكتب" variant="outline" onPress={() => router.push("/(tabs)/admin-manage")} />
      </Card>
      <Text size={17} weight="bold">المحامون</Text>
      {lawyers.length ? lawyers.map((lawyer) => (
        <Card key={lawyer.id}>
          <View style={styles.lawyerHeader}>
            <View style={{ flex: 1 }}>
              <Text weight="bold">{lawyer.name}</Text>
              <Text size={12} color={colors.muted}>{lawyer.phone} · {lawyer.barNumber}</Text>
            </View>
            <View style={[styles.activePill, lawyer.isActive ? styles.active : styles.inactive]}><Text size={11} weight="bold" color={lawyer.isActive ? colors.green : colors.orange}>{lawyer.isActive ? "مفعّل" : "غير مفعّل"}</Text></View>
          </View>
          <Text size={12} color={colors.muted}>{lawyer.specialties.map((item) => labels[item]).join("، ")}</Text>
          {lawyer.reviewStatus === "PENDING" ? <Text size={12} color={colors.orange}>طلب جديد بانتظار مراجعة المستندات</Text> : null}
          {lawyer.identityFrontAttachmentId ? <Button title="عرض صورة بطاقة الهوية" variant="outline" onPress={() => void openDocument(lawyer.identityFrontAttachmentId!)} /> : null}
          {lawyer.identityBackAttachmentId ? <Button title="عرض ظهر بطاقة الهوية" variant="outline" onPress={() => void openDocument(lawyer.identityBackAttachmentId!)} /> : null}
          {lawyer.identitySelfieFrontAttachmentId ? <Button title="عرض صورة الوجه الأمامية" variant="outline" onPress={() => void openDocument(lawyer.identitySelfieFrontAttachmentId!)} /> : null}
          {lawyer.identitySelfieRightAttachmentId ? <Button title="عرض صورة الجانب الأيمن" variant="outline" onPress={() => void openDocument(lawyer.identitySelfieRightAttachmentId!)} /> : null}
          {lawyer.identitySelfieLeftAttachmentId ? <Button title="عرض صورة الجانب الأيسر" variant="outline" onPress={() => void openDocument(lawyer.identitySelfieLeftAttachmentId!)} /> : null}
          {lawyer.identityVerified ? <Text size={12} color={colors.green} weight="bold">تم اعتماد الهوية</Text> : null}
          {lawyer.barCardAttachmentId ? <Button title="عرض كارنيه النقابة" variant="outline" onPress={() => void openDocument(lawyer.barCardAttachmentId!)} /> : null}
          <View style={styles.tags}>
            {specialties.map((specialty) => {
              const selected = lawyer.specialties.includes(specialty);
              return (
                <Pressable
                  key={specialty}
                  disabled={busyId === lawyer.id || (!selected && lawyer.specialties.length === specialties.length) || (selected && lawyer.specialties.length === 1)}
                  onPress={() => {
                    const next = selected
                      ? lawyer.specialties.filter((item) => item !== specialty)
                      : [...lawyer.specialties, specialty];
                    if (next.length) void updateLawyerSpecialties(lawyer, next);
                  }}
                  style={[styles.tag, selected && styles.selectedTag]}
                >
                  <Text size={10} color={selected ? colors.surface : colors.ink}>{labels[specialty]}</Text>
                </Pressable>
              );
            })}
          </View>
          <Button title={lawyer.isActive ? "إيقاف الحساب" : "تفعيل الحساب"} variant={lawyer.isActive ? "outline" : "secondary"} loading={busyId === lawyer.id} onPress={() => void toggleLawyer(lawyer)} />
        </Card>
      )) : !loading ? <EmptyState title="لم تتم إضافة محامين بعد" /> : null}
      {lawyerCursor ? <Button title="عرض المزيد من المحامين" variant="outline" onPress={async () => {
        const cursor = cursorFromNext(lawyerCursor);
        if (!cursor) return;
        const page = await api.admin.lawyers(cursor);
        setLawyers((current) => [...current, ...page.results]);
        setLawyerCursor(page.next);
      }} /> : null}

      <Text size={17} weight="bold">مكاتب المحاماة</Text>
      {offices.length ? offices.map((office) => (
        <Card key={office.id}>
          <View style={styles.lawyerHeader}>
            <View style={{ flex: 1 }}>
              <Text weight="bold">{office.legalName}</Text>
              <Text size={12} color={colors.muted}>{office.phone}</Text>
            </View>
            <View style={[styles.activePill, office.isActive ? styles.active : styles.inactive]}>
              <Text size={11} weight="bold" color={office.isActive ? colors.green : colors.orange}>{office.isActive ? "معتمد" : "بانتظار الاعتماد"}</Text>
            </View>
          </View>
          {office.licenseAttachmentId ? <Button title="عرض مستند تسجيل المكتب" variant="outline" onPress={() => void openDocument(office.licenseAttachmentId!)} /> : <Text size={12} color={colors.orange}>لم يرفع المكتب مستند التسجيل بعد</Text>}
          <Button title="تقرير شامل للمكتب PDF" variant="outline" onPress={() => void (async () => { try { const report = await api.admin.lawOfficeReport(office.id); const html = buildReportHtml({ title: `تقرير مكتب ${report.office.name}`, subtitle: `تقرير شامل للمكتب ومحاميه وعملائه واستشاراته · ${report.office.phone}`, generatedAt: reportTimestamp(), sections: [{ title: "بيانات المكتب", rows: [["العنوان", report.office.address], ["رقم التسجيل", report.office.registrationNumber], ["الحالة", report.office.approved ? "معتمد" : "بانتظار الاعتماد"], ["عدد المحامين", String(report.lawyers.length)], ["عدد العملاء", String(report.clients.length)], ["عدد الاستشارات", String(report.consultations.length)]] }], tables: [{ title: "المحامون", columns: ["المحامي", "الهاتف", "الكارنيه", "التقييم", "مكتملة", "نشطة"], rows: report.lawyers.map((l) => [l.name, l.phone ?? "—", l.barNumber, String(l.rating), String(l.completed), String(l.activeCases)]) }, { title: "العملاء", columns: ["الاسم", "الهاتف", "الاستشارات"], rows: report.clients.map((c) => [c.name, c.phone ?? "—", String(c.consultationCount)]) }, { title: "الاستشارات", columns: ["رقم", "العنوان", "النوع", "الحالة", "العميل", "المحامي"], rows: report.consultations.map((c) => [`#${c.publicNumber}`, c.title, c.specialty, c.status, c.client, c.lawyer]) }] }); await exportReportPdf(html, `تقرير مكتب ${report.office.name}`); } catch (e) { setError(e instanceof ApiError ? e.message : "تعذر إنشاء تقرير المكتب."); } })()} />
          <Button
            title={office.isActive ? "إيقاف المكتب" : "اعتماد المكتب"}
            variant={office.isActive ? "outline" : "secondary"}
            loading={busyId === office.id}
            onPress={() => void setOfficeStatus(office, !office.isActive)}
          />
        </Card>
      )) : !loading ? <EmptyState title="لا توجد طلبات مكاتب محاماة" /> : null}

      <Text size={17} weight="bold">آخر المعاملات</Text>
      {transactions.map((item) => (
        <Card key={item.id}>
          <View style={styles.lawyerHeader}>
            <Text weight="bold">{formatEGP(item.amount)}</Text>
            <Text size={12} color={item.status === "PAID" ? colors.green : item.status === "REFUNDED" ? colors.muted : colors.orange}>{paymentLabel(item.status)}</Text>
          </View>
          <Text size={12} color={colors.muted}>#{item.consultationId.slice(0, 8)} · {methodLabel(item.method)} · {item.provider}</Text>
          {user.role === "ADMIN" && item.status === "PAID" ? <Button title="استرداد المعاملة" variant="outline" loading={busyId === item.id} onPress={() => void refund(item)} /> : null}
        </Card>
      ))}
      <Modal visible={!!preview} transparent animationType="fade" onRequestClose={() => setPreview(null)}><View style={{ flex: 1, backgroundColor: "#000D", justifyContent: "center", padding: 16 }}><Text color="#fff" weight="bold">{preview?.title}</Text>{preview?.url ? <Image source={{ uri: preview.url }} resizeMode="contain" style={{ width: "100%", height: "75%" }} /> : null}<Button title="فتح الملف داخل التطبيق" variant="outline" onPress={() => preview?.url && void openFileInApp(preview.url)} /><Button title="إغلاق" onPress={() => setPreview(null)} /></View></Modal>
      {transactionCursor ? <Button title="عرض المزيد من المعاملات" variant="outline" onPress={async () => {
        const cursor = cursorFromNext(transactionCursor);
        if (!cursor) return;
        const page = await api.admin.transactions(cursor);
        setTransactions((current) => [...current, ...page.results]);
        setTransactionCursor(page.next);
      }} /> : null}
      <Button title="الاستشارات غير المدفوعة" variant="outline" onPress={() => router.push({ pathname: "/admin/consultations", params: { status: "unpaid" } })} />
      <Button title="الاستشارات المتعثرة" variant="outline" onPress={() => router.push({ pathname: "/admin/consultations", params: { status: "stuck" } })} />
    </Screen>
  );
}

function Stat({ label, value, money = false }: { label: string; value?: number; money?: boolean }) {
  return <Card style={styles.stat}><Text size={11} color={colors.muted}>{label}</Text><Text size={18} weight="bold" color={colors.navy}>{money ? formatEGP(value ?? 0) : formatNumber(value ?? 0)}</Text></Card>;
}

function paymentLabel(status: TransactionRecord["status"]): string {
  return { PENDING: "قيد الانتظار", PAID: "مدفوعة", FAILED: "فشلت", REFUNDED: "مستردة" }[status];
}

function methodLabel(method: TransactionRecord["method"]): string {
  return { CARD: "بطاقة بنكية", WALLET: "محفظة إلكترونية", FAWRY: "فوري" }[method];
}

const styles = StyleSheet.create({
  statsGrid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 8 },
  stat: { width: "48.5%", minHeight: 84, justifyContent: "center" },
  tags: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  tag: { borderRadius: radii.pill, borderColor: colors.border, borderWidth: 1, backgroundColor: colors.surface, paddingHorizontal: 11, paddingVertical: 7 },
  selectedTag: { backgroundColor: colors.navy, borderColor: colors.navy },
  lawyerHeader: { flexDirection: "row", justifyContent: "space-between", gap: spacing.sm, alignItems: "center" },
  activePill: { borderRadius: radii.pill, paddingHorizontal: 10, paddingVertical: 4 },
  active: { backgroundColor: colors.greenSoft },
  inactive: { backgroundColor: colors.orangeSoft },
  notice: { backgroundColor: colors.greenSoft, borderColor: "#D0E8D8" },
});
