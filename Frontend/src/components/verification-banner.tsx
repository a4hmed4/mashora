import { router, usePathname } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";
import { useAuth } from "@/auth/AuthProvider";
import { Text } from "@/components/ui";
import { colors, spacing } from "@/theme";

export function VerificationBanner() {
  const { user } = useAuth();
  const pathname = usePathname();
  if (!user || user.isVerified || pathname === "/account/verification") return null;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="الحساب غير موثق، اضغط لإكمال التوثيق" onPress={() => router.push("/account/verification")} style={styles.banner}>
      <View style={styles.alertMark}><Text size={16} weight="bold" color={colors.surface}>!</Text></View>
      <View style={styles.copy}>
        <Text size={14} weight="bold" color={colors.navy}>حسابك غير موثّق</Text>
        <Text size={12} color={colors.ink}>التصفح متاح، أما إرسال الاستشارات والتواصل والإجراءات الأخرى فتُفتح بعد رفع المستندات واعتمادها من الإدارة.</Text>
      </View>
      <View style={styles.action}><Text size={12} weight="bold" color={colors.surface}>ابدأ التوثيق</Text></View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  banner: { backgroundColor: "#FFF6DF", borderWidth: 1.5, borderColor: colors.orange, borderRadius: 12, marginHorizontal: spacing.sm, marginTop: spacing.xs, marginBottom: spacing.xs, paddingHorizontal: spacing.sm, paddingVertical: spacing.sm, flexDirection: "row", alignItems: "center", gap: spacing.sm },
  alertMark: { width: 28, height: 28, borderRadius: 14, backgroundColor: colors.orange, alignItems: "center", justifyContent: "center" },
  copy: { flex: 1, gap: 3 },
  action: { backgroundColor: colors.navy, paddingHorizontal: 9, paddingVertical: 8, borderRadius: 9 },
});
