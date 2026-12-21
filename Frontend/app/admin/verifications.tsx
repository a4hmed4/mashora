import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Image, Modal, Pressable, ScrollView, View } from "react-native";
import { useAuth } from "@/auth/AuthProvider";
import { api, ApiError } from "@/api/client";
import { BackButton, Button, Card, EmptyState, ErrorNotice, Field, Screen, Text, TopBar } from "@/components/ui";
import type { AdminVerificationItem } from "@/types/api";
import { colors } from "@/theme";
import { openFileInApp } from "@/files/openInApp";
import { AdminUserProfileModal } from "@/components/admin-user-profile-modal";

export default function AdminVerificationsScreen() {
  const { user } = useAuth();
  const [items, setItems] = useState<AdminVerificationItem[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [roleFilter, setRoleFilter] = useState("ALL");
  const [sort, setSort] = useState("oldest");
  const [preview, setPreview] = useState<{ title: string; url: string } | null>(null);
  const [issueField, setIssueField] = useState<{ item: AdminVerificationItem; field: string; label: string } | null>(null);
  const [issueReason, setIssueReason] = useState("");
  const load = useCallback(async () => {
    setError("");
    try { setItems((await api.admin.verifications()).results); }
    catch (caught) { setError(caught instanceof ApiError ? caught.message : "تعذر تحميل طلبات التوثيق."); }
  }, []);
  useFocusEffect(useCallback(() => { void load(); }, [load]));
  const open = async (id: number | null) => {
    if (!id) { setError("لم يرفع المستخدم هذا المستند بعد."); return; }
    try { const file = await api.uploads.download(id); setPreview({ title: "معاينة المستند", url: file.downloadUrl }); }
    catch (caught) { setError(caught instanceof ApiError ? caught.message : "تعذر فتح المستند."); }
  };
  const visibleItems = items.filter((item) => roleFilter === "ALL" || item.role === roleFilter).sort((a, b) => sort === "newest" ? b.submittedAt.localeCompare(a.submittedAt) : a.submittedAt.localeCompare(b.submittedAt));
  const verify = async (item: AdminVerificationItem) => {
    setBusy(item.userId); setError("");
    try { await api.admin.verifyIdentity(item.userId); await load(); }
    catch (caught) { setError(caught instanceof ApiError ? caught.message : "تعذر اعتماد الهوية."); }
    finally { setBusy(null); }
  };
  const reviewFile = async (item: AdminVerificationItem, field: string, action: "approve" | "resubmit", reason = "") => { setBusy(item.userId); try { await api.admin.reviewVerificationDocument(item.userId, field, action, reason); setIssueField(null); setIssueReason(""); await load(); } catch (caught) { setError(caught instanceof ApiError ? caught.message : "تعذر حفظ مراجعة المستند."); } finally { setBusy(null); } };
  if (user?.role !== "ADMIN" && user?.role !== "MANAGER") return <Screen><TopBar title="مراجعة التوثيقات" trailing={<BackButton fallback="/admin" />} /><EmptyState title="هذه الصفحة للإدارة فقط" /></Screen>;
  return <Screen>
    <TopBar title="مراجعة التوثيقات" subtitle="راجع الصور قبل اعتماد الهوية" trailing={<BackButton fallback="/admin" />} />
    {error ? <ErrorNotice message={error} /> : null}
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
      {[ ["ALL", "الكل"], ["LAWYER", "محامون"], ["LAW_OFFICE", "مكاتب"], ["CLIENT", "عملاء"] ].map(([value, label]) => <Button key={value} title={label} variant={roleFilter === value ? "primary" : "outline"} onPress={() => setRoleFilter(value)} />)}
      <Button title={sort === "oldest" ? "الأقدم أولاً" : "الأحدث أولاً"} variant="outline" onPress={() => setSort(sort === "oldest" ? "newest" : "oldest")} />
    </View>
    {visibleItems.map((item) => <Card key={item.userId}>
      <Pressable onPress={() => setSelectedUserId(item.userId)}><Text size={16} weight="bold">{item.name} · عرض الملف الشخصي</Text></Pressable>
      <Text size={12} color={colors.muted}>{item.phone ?? "بلا رقم هاتف"} · {roleName(item.role)} · {item.phoneVerified ? "الهاتف موثق" : "الهاتف غير موثق"} · {item.emailVerified ? "البريد موثق" : "البريد غير موثق"}</Text>
      <Text size={12}>البريد: {item.email || "غير مسجل"} · الرقم القومي: {item.nationalId}</Text><Text size={12}>العنوان: {item.address}</Text>
      {item.role === "LAWYER" ? <Text size={12}>الكارنيه: {item.barNumber || "غير مسجل"} · التخصصات: {item.specialties?.join("، ") || "غير محددة"}{item.practiceAddress ? ` · مقر العمل: ${item.practiceAddress}` : ""}</Text> : null}
      {item.role === "LAW_OFFICE" ? <Text size={12}>المكتب: {item.officeName || ""} · سجل {item.officeRegistrationNumber || ""} · هاتف {item.officePhone || ""} · العنوان {item.officeAddress || ""}</Text> : null}
      <DocumentActions title="وجه البطاقة" approved={item.verificationIssues?.identityFrontAttachmentId === ""} open={() => void open(item.identityFrontAttachmentId)} approve={() => void reviewFile(item, "identityFrontAttachmentId", "approve")} reject={() => { setIssueField({ item, field: "identityFrontAttachmentId", label: "وجه البطاقة" }); setIssueReason(""); }} />
      <DocumentActions title="ظهر البطاقة" approved={item.verificationIssues?.identityBackAttachmentId === ""} open={() => void open(item.identityBackAttachmentId)} approve={() => void reviewFile(item, "identityBackAttachmentId", "approve")} reject={() => { setIssueField({ item, field: "identityBackAttachmentId", label: "ظهر البطاقة" }); setIssueReason(""); }} />
      <DocumentActions title="صورة الوجه الأمامية" approved={item.verificationIssues?.selfieFrontAttachmentId === ""} open={() => void open(item.selfieFrontAttachmentId)} approve={() => void reviewFile(item, "selfieFrontAttachmentId", "approve")} reject={() => { setIssueField({ item, field: "selfieFrontAttachmentId", label: "صورة الوجه الأمامية" }); setIssueReason(""); }} />
      <DocumentActions title="صورة الجانب الأيمن" approved={item.verificationIssues?.selfieRightAttachmentId === ""} open={() => void open(item.selfieRightAttachmentId)} approve={() => void reviewFile(item, "selfieRightAttachmentId", "approve")} reject={() => { setIssueField({ item, field: "selfieRightAttachmentId", label: "صورة الجانب الأيمن" }); setIssueReason(""); }} />
      <DocumentActions title="صورة الجانب الأيسر" approved={item.verificationIssues?.selfieLeftAttachmentId === ""} open={() => void open(item.selfieLeftAttachmentId)} approve={() => void reviewFile(item, "selfieLeftAttachmentId", "approve")} reject={() => { setIssueField({ item, field: "selfieLeftAttachmentId", label: "صورة الجانب الأيسر" }); setIssueReason(""); }} />
      {item.role === "LAWYER" ? <DocumentActions title="كارنيه المحاماة" approved={item.verificationIssues?.barCardAttachmentId === ""} open={() => void open(item.barCardAttachmentId)} approve={() => void reviewFile(item, "barCardAttachmentId", "approve")} reject={() => { setIssueField({ item, field: "barCardAttachmentId", label: "كارنيه المحاماة" }); setIssueReason(""); }} /> : null}
      {item.role === "LAW_OFFICE" ? <DocumentActions title="ترخيص المكتب" approved={item.verificationIssues?.officeLicenseAttachmentId === ""} open={() => void open(item.officeLicenseAttachmentId ?? null)} approve={() => void reviewFile(item, "officeLicenseAttachmentId", "approve")} reject={() => { setIssueField({ item, field: "officeLicenseAttachmentId", label: "مستند المكتب" }); setIssueReason(""); }} /> : null}
      <Button title="اعتماد الهوية" loading={busy === item.userId} onPress={() => void verify(item)} />
      {item.role === "LAWYER" ? <Text size={11} color={colors.muted}>بعد اعتماد الهوية، فعّل المحامي من لوحة الإدارة بعد مراجعة كارنيه النقابة.</Text> : null}
    </Card>)}
    {!visibleItems.length ? <EmptyState title="لا توجد طلبات مطابقة" hint="غيّر فلتر النوع أو راجع الطلبات الجديدة بعد إرسالها." /> : null}
    <Button title="تحديث القائمة" variant="outline" onPress={() => void load()} />
    <AdminUserProfileModal userId={selectedUserId} onClose={() => setSelectedUserId(null)} />
    <Modal visible={!!issueField} transparent animationType="slide" onRequestClose={() => setIssueField(null)}><View style={{ flex: 1, justifyContent: "center", padding: 18, backgroundColor: "#0008" }}><Card><Text size={17} weight="bold">سبب إعادة رفع {issueField?.label}</Text>{["الصورة غير واضحة", "المستند غير كامل", "البيانات لا تطابق الحساب", "صورة خاطئة أو لمستند آخر", "الملف تالف أو لا يفتح"].map((reason) => <Button key={reason} title={reason} variant={issueReason === reason ? "primary" : "outline"} onPress={() => setIssueReason(reason)} />)}<Button title="إرسال طلب إعادة الرفع" disabled={!issueReason} loading={busy === issueField?.item.userId} onPress={() => issueField && void reviewFile(issueField.item, issueField.field, "resubmit", issueReason)} /><Button title="إلغاء" variant="outline" onPress={() => setIssueField(null)} /></Card></View></Modal>
    <Modal visible={!!preview} transparent animationType="fade" onRequestClose={() => setPreview(null)}><View style={{ flex: 1, backgroundColor: "#000D", justifyContent: "center", padding: 16 }}><Text color="#fff" weight="bold">{preview?.title}</Text>{preview?.url ? <Image source={{ uri: preview.url }} resizeMode="contain" style={{ width: "100%", height: "75%" }} /> : null}<Button title="فتح الملف داخل التطبيق" variant="outline" onPress={() => preview?.url && void openFileInApp(preview.url)} /><Button title="إغلاق" onPress={() => setPreview(null)} /></View></Modal>
  </Screen>;
}

function roleName(role: string) { return role === "LAWYER" ? "محامٍ" : role === "LAW_OFFICE" ? "مكتب محاماة" : "عميل"; }
function DocumentActions({ title, approved, open, approve, reject }: { title: string; approved: boolean; open: () => void; approve: () => void; reject: () => void }) { return <View style={{ gap: 4, marginVertical: 3 }}><Text size={12} weight="bold">{title}</Text>{approved ? <Text size={12} weight="bold" color={colors.green}>✓ تم الاعتماد</Text> : <View style={{ flexDirection: "row", gap: 8 }}><View style={{ flex: 1 }}><Button title={`فتح ${title}`} variant="outline" onPress={open} /></View><View style={{ flex: 1 }}><Button title="اعتماد الملف" onPress={approve} /></View><View style={{ flex: 1 }}><Button title="طلب إعادة رفع" variant="outline" onPress={reject} /></View></View>}</View>; }
