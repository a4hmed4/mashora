import { useCallback, useState } from "react";
import { Modal, Pressable, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { api, ApiError } from "@/api/client";
import type { LawOfficeLawyerRequest, LawOfficeDashboard as DashboardData } from "@/types/api";
import { Button, Card, EmptyState, ErrorNotice, Field, Screen, Text, TopBar } from "@/components/ui";
import { colors } from "@/theme";
import { openFileInApp } from "@/files/openInApp";

export default function LawOfficeTeamScreen() {
  const [members, setMembers] = useState<LawOfficeLawyerRequest[]>([]);
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [selected, setSelected] = useState<LawOfficeLawyerRequest | null>(null);
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState(""); const [newPhone, setNewPhone] = useState(""); const [newBar, setNewBar] = useState("");
  const load = useCallback(async () => {
    setError("");
    try {
      const [list, stats] = await Promise.all([api.lawOffice.lawyers(), api.lawOffice.dashboard()]);
      setMembers(list.results); setDashboard(stats);
    } catch (caught) { setError(caught instanceof ApiError ? caught.message : "تعذر تحميل فريق المكتب."); }
  }, []);
  useFocusEffect(useCallback(() => { void load(); }, [load]));
  const openDocument = async (attachmentId: number) => {
    try { const file = await api.uploads.download(attachmentId); await openFileInApp(file.downloadUrl); }
    catch (caught) { setError(caught instanceof ApiError ? caught.message : "تعذر فتح المستند."); }
  };
  const addLawyer = async () => { setBusy("new"); setError(""); try { await api.lawOffice.addLawyer({ name: newName.trim(), phone: newPhone.trim(), barNumber: newBar.trim() }); setNewName(""); setNewPhone(""); setNewBar(""); setAdding(false); await load(); } catch (caught) { setError(caught instanceof ApiError ? caught.message : "تعذر إنشاء حساب المحامي."); } finally { setBusy(""); } };
  return <Screen>
    <TopBar title="فريق المكتب" subtitle={`${dashboard?.activeLawyers ?? 0} محامٍ معتمد من ${dashboard?.lawyerCount ?? members.length}`} />
    {error ? <ErrorNotice message={error} /> : null}
    <Card style={{ backgroundColor: colors.navy }}>
      <Text size={17} weight="bold" color={colors.surface}>إدارة فريقك من مكان واحد</Text>
      <Text size={12} color="#D8E2ED">تابع ملفات المحامين والاستشارات، أو افتح وضع المحامي المعتمد للعمل باسم أحد أفراد المكتب.</Text>
      <Button title="＋ إضافة محامٍ جديد" onPress={() => setAdding(true)} />
    </Card>
    {!members.length ? <EmptyState title="لا يوجد محامون مسجلون للمكتب" hint="يظهر المحامون بعد اختيار المكتب أثناء التسجيل." /> : null}
    {members.map((lawyer) => {
      const stats = dashboard?.lawyers.find((item) => item.id === lawyer.id);
      return <Pressable key={lawyer.id} onPress={() => setSelected(lawyer)}><Card>
        <Text size={17} weight="bold">{lawyer.name}</Text>
        <Text size={12} color={colors.muted}>{lawyer.phone ?? ""} · كارنيه رقم {lawyer.barNumber}</Text>
        {stats ? <Text size={12} color={colors.muted}>تقييم ★ {Number(stats.ratingAvg).toFixed(1)} · مكتملة {stats.completedConsultations} · نشطة {stats.activeConsultations}</Text> : null}
        {lawyer.barCardAttachmentId && lawyer.barCardVerified ? <Button title="عرض كارنيه النقابة داخل التطبيق" variant="outline" onPress={() => void openDocument(lawyer.barCardAttachmentId!)} /> : lawyer.barCardAttachmentId ? <Text size={12} color={colors.orange}>تم إرسال الكارنيه، لكنه لم يكتمل التحقق من الملف بعد.</Text> : <Text size={12} color={colors.muted}>لم يرفع المحامي كارنيه النقابة بعد.</Text>}
        <Text size={12} color={lawyer.verificationStatus === "VERIFIED" ? colors.navy : lawyer.verificationStatus === "REJECTED" ? colors.red : colors.orange} weight="bold">{verificationLabel(lawyer.verificationStatus)}</Text>
        <Text size={11} color={colors.muted}>الهوية {lawyer.identityVerified ? "✓" : "بانتظارها"} · الهاتف {lawyer.phoneVerified ? "✓" : "بانتظاره"} · البريد {lawyer.emailVerified ? "✓" : "بانتظاره"} · الكارنيه {lawyer.barCardVerified ? "✓" : "بانتظاره"}</Text>
        {lawyer.verificationStatus === "PENDING_ADMIN_APPROVAL" ? <Text size={12} color={colors.muted}>البيانات مكتملة؛ تنتظر الاعتماد النهائي من إدارة المنصة.</Text> : lawyer.verificationStatus === "PENDING_DATA" ? <Text size={12} color={colors.muted}>المحامي يحتاج إلى استكمال بيانات التوثيق أو تأكيد الهاتف والبريد.</Text> : null}
      </Card></Pressable>;
    })}
    <Modal visible={adding} transparent animationType="slide" onRequestClose={() => setAdding(false)}><View style={{ flex: 1, justifyContent: "center", padding: 20, backgroundColor: "#0008" }}><Card><Text size={18} weight="bold">إنشاء حساب محامٍ للمكتب</Text><Text size={12} color={colors.muted}>سيستكمل المحامي التحقق من الهاتف والهوية بعد تسجيل الدخول.</Text><Field label="اسم المحامي" value={newName} onChangeText={setNewName} /><Field label="رقم الهاتف المصري" value={newPhone} onChangeText={setNewPhone} keyboardType="phone-pad" maxLength={11} /><Field label="رقم كارنيه النقابة" value={newBar} onChangeText={setNewBar} /><Button title="إنشاء الحساب" loading={busy === "new"} onPress={() => void addLawyer()} /><Button title="إلغاء" variant="outline" onPress={() => setAdding(false)} /></Card></View></Modal>
    <Modal visible={!!selected} transparent animationType="fade" onRequestClose={() => setSelected(null)}><Pressable onPress={() => setSelected(null)} style={{ flex: 1, justifyContent: "center", padding: 20, backgroundColor: "#0008" }}><Pressable onPress={(event) => event.stopPropagation()}><Card><Text size={19} weight="bold">{selected?.name}</Text><Text>الهاتف: {selected?.phone ?? "غير مسجل"}</Text><Text>رقم الكارنيه: {selected?.barNumber}</Text><Text>الحالة: {verificationLabel(selected?.verificationStatus)}</Text><Text>التقييم: ★ {Number(dashboard?.lawyers.find((item) => item.id === selected?.id)?.ratingAvg ?? 0).toFixed(1)}</Text><Text>استشارات مكتملة: {dashboard?.lawyers.find((item) => item.id === selected?.id)?.completedConsultations ?? 0}</Text><Text>استشارات نشطة: {dashboard?.lawyers.find((item) => item.id === selected?.id)?.activeConsultations ?? 0}</Text>{selected?.verificationStatus === "VERIFIED" ? <Button title="الدخول إلى وضع المحامي" onPress={() => { setSelected(null); router.push({ pathname: "/law-office/lawyer/[id]", params: { id: selected.id, name: selected.name } }); }} /> : <Text size={12} color={colors.muted}>يظهر وضع المحامي بعد اكتمال التوثيق واعتماد الإدارة.</Text>}<Button title="إغلاق" variant="outline" onPress={() => setSelected(null)} /></Card></Pressable></Pressable></Modal>
    <Button title="تحديث الفريق" variant="outline" onPress={() => void load()} />
  </Screen>;
}

function verificationLabel(status?: LawOfficeLawyerRequest["verificationStatus"]) {
  if (status === "VERIFIED") return "موثق ومعتمد من إدارة المنصة";
  if (status === "REJECTED") return "مرفوض — يحتاج مراجعة بياناته";
  if (status === "PENDING_ADMIN_APPROVAL") return "مكتمل وينتظر اعتماد إدارة المنصة";
  return "بانتظار استكمال بيانات المحامي";
}
