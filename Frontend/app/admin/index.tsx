import { router } from "expo-router";
import { Pressable, View } from "react-native";
import { useAuth } from "@/auth/AuthProvider";
import { Card, Screen, Text, TopBar } from "@/components/ui";
import { colors, spacing } from "@/theme";

export default function AdminHomeScreen() {
  const { user } = useAuth();
  const items = [
    { title: "إحصائيات النظام", path: "/(tabs)/admin-stats" },
    { title: "كل المستخدمين", path: "/(tabs)/admin-users" },
    { title: "إضافة محامٍ أو مكتب", path: "/(tabs)/admin-manage" },
    { title: "إدارة المحامين والمكاتب", path: "/admin/accounts" },
    { title: "مراجعة التوثيقات", path: "/admin/verifications" },
    { title: "خدمات المحامين", path: "/admin/services" },
    ...(user?.role === "ADMIN" ? [{ title: "حالة خدمات المنصة", path: "/admin/system-health" }] : []),
    { title: "سجل إجراءات النظام", path: "/admin/audit-log" },
    ...(user?.role === "ADMIN" ? [{ title: "التقرير الشامل PDF", path: "/admin/report" }] : []),
    { title: "الاستشارات", path: "/admin/consultations" },
    { title: "المدفوعات", path: "/admin/payments" },
    { title: "استشارات بانتظار الدفع", path: "/admin/consultations?status=unpaid" },
    { title: "الاستشارات المتعثرة", path: "/admin/consultations?status=stuck" },
    ...(user?.role === "ADMIN" ? [{ title: "الأرباح والسحوبات", path: "/(tabs)/admin-finance" }] : []),
    { title: "حسابي", path: "/(tabs)/profile" },
  ];
  return <Screen>
    <TopBar title="لوحة مدير النظام" subtitle="اختر القسم الذي تريد إدارته" />
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>
      {items.map((item) => <Pressable key={item.path} onPress={() => router.push(item.path as never)} style={{ width: "48%" }}>
        <Card style={{ minHeight: 74, justifyContent: "center", alignItems: "center", paddingVertical: spacing.sm }}>
          <Text size={13} weight="bold" color={colors.navy} style={{ textAlign: "center" }}>{item.title}</Text>
        </Card>
      </Pressable>)}
    </View>
  </Screen>;
}
