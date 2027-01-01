import { router } from "expo-router";
import { Button, Card, Screen, Text } from "@/components/ui";
import { readLocalFlag, writeLocalCache } from "@/storage/localCache";
import { colors, spacing } from "@/theme";

const features = [
  ["استشارة قانونية موثوقة", "تواصل مع محامين ومكاتب معتمدة حسب تخصص قضيتك."],
  ["ملفاتك في مكان آمن", "ارفع مستنداتك وتابع حالة الاستشارة والدفع من التطبيق."],
  ["متابعة واضحة", "إشعارات فورية ونسخة محلية تساعدك عند ضعف الاتصال."],
];

export default function OnboardingScreen() {
  const continueToAuth = async () => { await writeLocalCache("onboarding.seen", true); router.replace("/auth"); };
  return <Screen contentStyle={{ flexGrow: 1, justifyContent: "center" }}>
    <Card style={{ alignItems: "center", backgroundColor: colors.navy, paddingVertical: spacing.xl }}><Text size={42} color={colors.gold} weight="bold">م</Text><Text size={28} color={colors.surface} weight="bold">مشوري</Text><Text color="#E4EBF3" style={{ textAlign: "center" }}>منصة آمنة للاستشارات القانونية</Text></Card>
    {features.map(([title, body], index) => <Card key={title}><Text size={18} color={colors.navy} weight="bold">{index + 1}. {title}</Text><Text color={colors.muted}>{body}</Text></Card>)}
    <Button title="ابدأ الآن" onPress={() => void continueToAuth()} />
  </Screen>;
}
