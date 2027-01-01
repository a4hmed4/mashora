import { useCallback, useState } from "react";
import { useFocusEffect } from "expo-router";
import { api, ApiError, cursorFromNext } from "@/api/client";
import { BackButton, Button, Card, EmptyState, ErrorNotice, Field, Screen, Text, TopBar } from "@/components/ui";
import { formatDateTime } from "@/format";
import type { AdminUserRecord, Page, UserRole } from "@/types/api";
import { colors, spacing } from "@/theme";
import { Alert, View } from "react-native";
import { Pressable } from "react-native";
import { AdminUserProfileModal } from "@/components/admin-user-profile-modal";
import { useAuth } from "@/auth/AuthProvider";

const roles: Array<{ value?: UserRole; label: string }> = [
  { label: "الكل" }, { value: "CLIENT", label: "عملاء" }, { value: "LAWYER", label: "محامون" },
  { value: "LAW_OFFICE", label: "مكاتب" }, { value: "MANAGER", label: "إدارة" }, { value: "ADMIN", label: "مديرو النظام" },
];
const roleNames: Record<UserRole, string> = { CLIENT: "عميل", LAWYER: "محامٍ", LAW_OFFICE: "مكتب محاماة", MANAGER: "مدير", ADMIN: "مدير النظام" };

export default function AdminUsersScreen() {
  const { user: currentUser } = useAuth();
  const [role, setRole] = useState<UserRole | undefined>();
  const [verified, setVerified] = useState<"ALL" | "true" | "false">("ALL");
  const [search, setSearch] = useState("");
  const [users, setUsers] = useState<AdminUserRecord[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const load = useCallback(async (cursor?: string, append = false) => {
    setLoading(true); setError("");
    try {
      const page = await api.admin.users(role, search.trim(), cursor, verified === "ALL" ? undefined : verified);
      setUsers((previous) => append ? [...previous, ...page.results] : page.results);
      setNext(page.next);
    } catch (caught) { setError(caught instanceof ApiError ? caught.message : "تعذر تحميل المستخدمين."); }
    finally { setLoading(false); }
  }, [role, search, verified]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));
  const loadMore = () => { const cursor = cursorFromNext(next); if (cursor && !loading) void load(cursor, true); };
  const deleteUser = (item: AdminUserRecord) => Alert.alert("حذف المستخدم", `سيتم تعطيل حساب ${item.name || "هذا المستخدم"} وإلغاء جلساته مع الاحتفاظ بالسجلات القانونية والمالية.`, [{ text: "رجوع", style: "cancel" }, { text: "حذف", style: "destructive", onPress: () => void api.admin.deleteUser(item.id).then(() => setUsers((current) => current.filter((candidate) => candidate.id !== item.id))).catch((caught) => setError(caught instanceof ApiError ? caught.message : "تعذر حذف المستخدم.")) }]);
  return <Screen>
    <TopBar title="مستخدمو المنصة" subtitle="عرض الحسابات حسب النوع والحالة" trailing={<BackButton fallback="/(tabs)/admin-dashboard" />} />
    <Field label="بحث برقم الهاتف أو البريد" value={search} onChangeText={setSearch} autoCapitalize="none" onSubmitEditing={() => void load()} returnKeyType="search" />
    <Text size={13} weight="bold">حالة التوثيق</Text>
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.xs }}>
      {[{ value: "ALL" as const, label: "كل الحسابات" }, { value: "true" as const, label: "موثقة" }, { value: "false" as const, label: "غير موثقة" }].map((item) => <Button key={item.value} title={item.label} style={{ minWidth: 90 }} variant={verified === item.value ? "primary" : "outline"} onPress={() => setVerified(item.value)} />)}
    </View>
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.xs }}>{roles.map((item) => <Button key={item.label} title={item.label} style={{ minWidth: 75 }} variant={role === item.value ? "primary" : "outline"} onPress={() => setRole(item.value)} />)}</View>
    {error ? <ErrorNotice message={error} /> : null}
    {users.map((item) => <Pressable key={item.id} onPress={() => setSelectedUserId(item.id)}><Card>
      <Text weight="bold">{item.name || "بلا اسم"}</Text>
      <Text size={12} color={colors.muted}>{roleNames[item.role]} · {item.phone || item.email || "دون وسيلة اتصال"}</Text>
      <Text size={12} color={item.accountStatus === "ACTIVE" ? colors.green : colors.orange}>{statusLabel(item.accountStatus)} · {item.isActive ? "حساب الدخول فعال" : "حساب الدخول موقوف"}</Text>
      <Text size={12} color={item.isVerified ? colors.green : colors.orange} weight="bold">{item.isVerified ? "✓ موثق ومعتمد" : "○ غير موثق — بانتظار اكتمال البيانات أو اعتماد الإدارة"}</Text>
      {item.needsDataReview ? <Text size={12} color={colors.orange} weight="bold">الحساب معطل مؤقتًا لمراجعة البيانات</Text> : null}
      <Text size={11} color={colors.muted}>تاريخ التسجيل: {formatDateTime(item.dateJoined)}</Text>
      <Text size={11} color={colors.navy} weight="bold">اضغط لعرض الملف الشخصي والتوثيقات ←</Text>
      {currentUser?.role === "ADMIN" && item.role !== "ADMIN" && item.role !== "MANAGER" ? <Button title="حذف الحساب" variant="outline" onPress={() => deleteUser(item)} /> : null}
    </Card></Pressable>)}
    {!users.length && !loading ? <EmptyState title="لا توجد حسابات مطابقة" hint="جرّب تغيير البحث أو نوع الحساب." /> : null}
    {loading ? <Text color={colors.muted}>جارٍ تحميل الحسابات…</Text> : null}
    {next ? <Button title="تحميل المزيد" variant="outline" onPress={loadMore} /> : null}
    <Button title="تحديث القائمة" variant="outline" onPress={() => void load()} />
    <AdminUserProfileModal userId={selectedUserId} onClose={() => setSelectedUserId(null)} />
  </Screen>;
}

function statusLabel(value: string) { return ({ ACTIVE: "نشط", PENDING_ADMIN_APPROVAL: "بانتظار الإدارة", PENDING_OFFICE_APPROVAL: "بانتظار المكتب", REJECTED: "مرفوض" } as Record<string, string>)[value] ?? value; }
