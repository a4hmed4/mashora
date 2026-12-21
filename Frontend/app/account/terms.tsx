import { useAuth } from "@/auth/AuthProvider";
import { BackButton, Button, Card, Screen, Text, TopBar } from "@/components/ui";
import { buildReportHtml, exportReportPdf, reportTimestamp } from "@/reports/pdf";
import { colors, spacing } from "@/theme";
import { useState } from "react";
import { View } from "react-native";

const clauses: Record<string, string[]> = {
  CLIENT: ["يستخدم العميل المنصة لطلب الاستشارات القانونية والتواصل مع المحامين المسجلين من خلال خدماتها.", "تقتصر مسؤولية مشوري على تشغيل الخدمات والعمليات التي تتم داخل المنصة، ولا تمتد إلى اتفاقات أو مدفوعات أو تواصل يجري خارجها.", "يلتزم العميل بتقديم معلومات صحيحة، والمحافظة على سرية بيانات الدخول، واحترام المحامي وعدم إساءة استخدام المنصة.", "لا تضمن المنصة نتيجة قانونية معينة؛ ويظل الرأي المهني ومسؤولية العمل القانوني للمحامي وفق نطاق الاستشارة المتفق عليها.", "يلتزم العميل بعدم تجاوز وسائل الدفع والتواصل والإبلاغ المعتمدة داخل المنصة أو التحايل عليها."],
  LAWYER: ["يقدم المحامي خدماته المهنية عبر المنصة ضمن التخصصات والبيانات التي اعتمدها، ويلتزم بصحة بيانات الترخيص والهوية.", "تقتصر مسؤولية مشوري على تشغيل خدمات المنصة والعمليات المسجلة داخلها، ولا تتحمل مسؤولية أعمال أو اتفاقات أو مبالغ تتم خارجها.", "يلتزم المحامي بحفظ سرية ملفات العملاء، وعدم نسخها أو مشاركتها خارج غرض تقديم الاستشارة، والرد باحترام ومهنية.", "تتم المدفوعات والتسويات والاعتراضات من خلال المنصة، وتطبق النسب والرسوم المعروضة وقت إتمام العملية.", "يحظر تحويل العميل خارج المنصة أو طلب رسوم غير موضحة فيها أو استخدام بيانات العملاء لأغراض أخرى."],
  LAW_OFFICE: ["يقر المكتب بصحة بياناته وبيانات المحامين التابعين له، ويتولى متابعة صلاحية التراخيص والتوثيقات.", "تقتصر مسؤولية مشوري على تشغيل خدمات المنصة والعمليات المسجلة داخلها، ولا تتحمل مسؤولية اتفاقات أو مدفوعات أو أعمال تتم خارجها.", "يلتزم المكتب والمحامون التابعون له بحماية سرية العملاء وملفاتهم، وعدم استخدامها خارج نطاق تقديم الخدمات المطلوبة.", "تتم المدفوعات وطلبات السحب والتسويات عبر المنصة وفق تفاصيل ونسب الخدمة المعروضة فيها.", "يحظر على المكتب أو تابعيه تحويل العملاء خارج المنصة أو تحصيل مبالغ غير مسجلة فيها أو مشاركة بيانات الحساب."],
};
const roleNames: Record<string, string> = { CLIENT: "العميل", LAWYER: "المحامي", LAW_OFFICE: "مكتب المحاماة", ADMIN: "الإدارة", MANAGER: "الإدارة" };

export default function AccountTermsScreen() {
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);
  const role = user?.role ?? "CLIENT";
  const items = clauses[role] ?? clauses.CLIENT;
  const title = `إقرار وشروط استخدام مشوري — ${roleNames[role] ?? "المستخدم"}`;
  const html = buildReportHtml({ title, subtitle: "نسخة حساب المستخدم", generatedAt: reportTimestamp(), sections: [{ title: "الإقرار والشروط", rows: items.map((item, index) => [`${index + 1}.`, item]) }, { title: "الإقرار والتوقيع", rows: [["الاسم", user?.name ?? "................................"], ["رقم الهاتف", user?.phone ?? "................................"], ["التاريخ", "................................"], ["التوقيع", "\n\n........................................................"]] }] });
  return <Screen><TopBar title="إقرار وشروط الحساب" subtitle={`النسخة الخاصة بـ ${roleNames[role] ?? "المستخدم"}`} trailing={<BackButton fallback="/(tabs)/profile" />} />
    <Card><Text size={16} weight="bold">نطاق المسؤولية والاستخدام</Text>{items.map((item, i) => <View key={i} style={{ flexDirection: "row", gap: spacing.sm, paddingVertical: 6 }}><Text weight="bold" color={colors.gold}>{i + 1}.</Text><Text style={{ flex: 1 }}>{item}</Text></View>)}</Card>
    <Card><Text size={15} weight="bold">الإقرار والتوقيع</Text><Text color={colors.muted}>الاسم: {user?.name || "................................"}</Text><Text color={colors.muted}>التاريخ: ................................</Text><Text color={colors.muted}>التوقيع: ........................................................</Text></Card>
    <Button title="طباعة / حفظ نسخة PDF" loading={busy} onPress={() => { setBusy(true); void exportReportPdf(html, `شروط مشوري - ${roleNames[role]}`).finally(() => setBusy(false)); }} />
  </Screen>;
}
