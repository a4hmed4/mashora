import { useCallback, useState } from "react";
import { useEffect } from "react";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { Pressable, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { api, ApiError } from "@/api/client";
import {
  BackButton,
  Button,
  Card,
  ErrorNotice,
  Field,
  Screen,
  Text,
  TopBar,
} from "@/components/ui";
import { formatDateTime, formatEGP } from "@/format";
import type { OfficeFinanceSummary } from "@/types/api";
import { colors, spacing } from "@/theme";
import {
  buildReportHtml,
  dateText,
  exportReportPdf,
  moneyText,
  reportTimestamp,
  statusText,
} from "@/reports/pdf";

const withdrawalStatus = {
  PENDING: "بانتظار الموافقة ",
  APPROVED: "تمت الموافقة · بانتظار التحويل",
  REJECTED: "مرفوض",
  PAID: "تم التحويل",
} as const;

export default function OfficeEarningsScreen() {
  const [summary, setSummary] = useState<OfficeFinanceSummary | null>(null);
  const [amount, setAmount] = useState("");
  const [destination, setDestination] = useState("");
  const [accountName, setAccountName] = useState("");
  const [method, setMethod] = useState<"WALLET" | "BANK" | "CARD">("WALLET");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [exporting, setExporting] = useState(false);
  const [year, setYear] = useState("");
  const [month, setMonth] = useState("");

  const load = useCallback(async () => {
    try {
      setError("");
      setSummary(await api.lawOffice.earnings(false, { year: year || undefined, month: month || undefined }));
    } catch (caught) {
      setError(
        caught instanceof ApiError ? caught.message : "تعذر تحميل رصيد المكتب."
      );
    } finally {
      setLoading(false);
    }
  }, [year, month]);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );
  useEffect(() => {
    if (Platform.OS === "web") return;
    void SecureStore.getItemAsync("mashora.office.withdrawal.v1")
      .then((saved) => {
        if (!saved) return;
        const data = JSON.parse(saved) as {
          destination?: string;
          accountName?: string;
          method?: "WALLET" | "BANK" | "CARD";
        };
        setDestination(data.destination ?? "");
        setAccountName(data.accountName ?? "");
        if (data.method) setMethod(data.method);
      })
      .catch(() => undefined);
  }, []);
  const savePayoutDetails = async (next: {
    destination: string;
    accountName: string;
    method: "WALLET" | "BANK" | "CARD";
  }) => {
    if (Platform.OS !== "web")
      await SecureStore.setItemAsync(
        "mashora.office.withdrawal.v1",
        JSON.stringify(next)
      );
  };

  const exportReport = async () => {
    setExporting(true);
    setError("");
    try {
      const report = await api.lawOffice.earnings(true);
      const html = buildReportHtml({
        title: "التقرير المالي لمكتب المحاماة",
        subtitle: "كشف شامل لأرباح المكتب وتوزيع العمولات والأرصدة والسحوبات.",
        generatedAt: reportTimestamp(),
        sections: [
          {
            title: "ملخص الحساب المالي",
            rows: [
              [
                "إجمالي قيمة الاستشارات المدفوعة",
                moneyText(report.grossEarnings),
              ],
              ["حصة المنصة", moneyText(report.platformCommission)],
              ["حصة المكتب", moneyText(report.officeEarnings)],
              ["الرصيد الكلي", moneyText(report.totalBalance)],
              [
                "الرصيد المعلق بانتظار الاعتماد",
                moneyText(report.pendingBalance),
              ],
              ["الرصيد المعتمد", moneyText(report.availableBalance)],
              ["المتاح للسحب", moneyText(report.withdrawableBalance)],
              ["إجمالي ما تم تحويله", moneyText(report.withdrawnTotal)],
              ["نسبة المنصة", `${report.commissionPercent}%`],
              ["نسبة المكتب", `${report.officePercent}%`],
            ],
          },
        ],
        tables: [
          {
            title: "تفاصيل أرباح الاستشارات",
            columns: [
              "الاستشارة",
              "المحامي",
              "الإجمالي",
              "المنصة",
              "حصة المكتب",
              "الحالة",
              "التاريخ",
            ],
            rows: report.earnings.map((item) => [
              `#${item.consultationNumber} · ${item.consultationTitle}`,
              item.lawyerName,
              moneyText(item.grossAmount),
              moneyText(item.platformCommission),
              moneyText(item.officeAmount),
              statusText(item.status),
              dateText(item.createdAt),
            ]),
          },
          {
            title: "طلبات سحب المكتب",
            columns: [
              "المبلغ",
              "الوسيلة",
              "الحالة",
              "تاريخ الطلب",
              "تاريخ التحويل",
              "ملاحظة الإدارة",
            ],
            rows: report.withdrawals.map((item) => [
              moneyText(item.amount),
              item.method === "BANK" ? "تحويل بنكي" : item.method === "CARD" ? "فيزا" : "محفظة إلكترونية",
              statusText(item.status),
              dateText(item.createdAt),
              item.paidAt ? dateText(item.paidAt) : "—",
              item.adminNote || "—",
            ]),
          },
        ],
      });
      await exportReportPdf(html, "التقرير المالي لمكتب المحاماة");
    } catch (caught) {
      setError(
        caught instanceof ApiError ? caught.message : "تعذر إنشاء تقرير PDF."
      );
    } finally {
      setExporting(false);
    }
  };

  const submit = async () => {
    if (!summary) return;
    const value = Number(
      amount
        .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
        .replace(/[^\d]/g, "")
    );
    if (
      !Number.isInteger(value) ||
      value < summary.minimumWithdrawal ||
      value > summary.maximumWithdrawal
    ) {
      setError(
        `اكتب مبلغًا من ${summary.minimumWithdrawal} إلى ${summary.maximumWithdrawal} جنيه.`
      );
      return;
    }
    if (destination.trim().length < 6) {
      setError("أدخل رقم المحفظة أو بيانات الحساب البنكي للمكتب.");
      return;
    }
    setSubmitting(true);
    setError("");
    setNotice("");
    try {
      await savePayoutDetails({
        destination: destination.trim(),
        accountName: accountName.trim(),
        method,
      });
      await api.lawOffice.requestWithdrawal({
        amount: value,
        method,
        destination: `${accountName.trim()} | ${destination.trim()}`,
      });
      setAmount("");
      setDestination("");
      setNotice("أُرسل طلب سحب المكتب للمدير العام للمراجعة.");
      await load();
    } catch (caught) {
      setError(
        caught instanceof ApiError ? caught.message : "تعذر إرسال طلب السحب."
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Screen>
      <TopBar
        title="رصيد المكتب"
        subtitle="أرباح المكتب وطلبات التحويل"
        trailing={<BackButton fallback="/(tabs)/profile" />}
      />
      {error ? <ErrorNotice message={error} /> : null}
      {notice ? (
        <Card>
          <Text color={colors.green} weight="bold">
            {notice}
          </Text>
        </Card>
      ) : null}
      <Card><Text weight="bold">فلترة إيرادات المكتب</Text><View style={{ flexDirection: "row", gap: spacing.sm }}><Field label="السنة" value={year} onChangeText={setYear} keyboardType="number-pad" /><Field label="الشهر" value={month} onChangeText={setMonth} keyboardType="number-pad" /></View><Text size={12} color={colors.muted}>يمكنك كتابة سنة وشهر، أو تركهما فارغين لعرض كل الإيرادات.</Text></Card>
      <Button
        title="طباعة التقرير المالي PDF"
        variant="outline"
        loading={exporting}
        disabled={!summary}
        onPress={() => void exportReport()}
      />
      {loading ? <Text color={colors.muted}>جارٍ تحميل الرصيد…</Text> : null}
      {summary ? (
        <>
          <View style={{ gap: spacing.sm }}>
            <Money
              label="إجمالي الاستشارات المدفوعة"
              amount={summary.grossEarnings}
            />
            <Money
              label={`حصة المكتب (${summary.officePercent}%)`}
              amount={summary.officeEarnings}
            />
            <Money label="الرصيد الكلي للمكتب" amount={summary.totalBalance} />
            <Money
              label="رصيد معلق بانتظار اعتماد الإدارة"
              amount={summary.pendingBalance}
              accent={colors.orange}
            />
            <Money
              label="أرباح معتمدة"
              amount={summary.availableBalance}
              accent={colors.green}
            />
            <Money
              label="المتاح لطلب السحب"
              amount={summary.withdrawableBalance}
              accent={colors.navy}
            />
            <Money label="مبالغ حُولت للمكتب" amount={summary.withdrawnTotal} />
          </View>
          <Card>
            <Text size={17} weight="bold">
              طلب سحب للمكتب
            </Text>
            <Text size={12} color={colors.muted}>
             حدود السحب{" "}
              {formatEGP(summary.minimumWithdrawal)}–
              {formatEGP(summary.maximumWithdrawal)}.
            </Text>
            <Field
              label="المبلغ بالجنيه"
              value={amount}
              onChangeText={setAmount}
              keyboardType="number-pad"
              placeholder="مثال: 3000"
            />
            <View style={{ flexDirection: "row", gap: spacing.sm }}>
              <Button
                title="محفظة إلكترونية"
                variant={method === "WALLET" ? "primary" : "outline"}
                onPress={() => setMethod("WALLET")}
              />
              <Button
                title="تحويل بنكي"
                variant={method === "BANK" ? "primary" : "outline"}
                onPress={() => setMethod("BANK")}
              />
              <Button
                title="فيزا"
                variant={method === "CARD" ? "primary" : "outline"}
                onPress={() => setMethod("CARD")}
              />
            </View>
            <Field
              label="اسم صاحب الحساب"
              value={accountName}
              onChangeText={(v) => {
                setAccountName(v);
                void savePayoutDetails({ destination, accountName: v, method });
              }}
            />
            <Field
              label={
                method === "WALLET"
                  ? "رقم محفظة المكتب"
                  : method === "CARD"
                  ? "رقم الفيزا وبياناتها"
                  : "رقم الحساب أو IBAN"
              }
              value={destination}
              onChangeText={(v) => {
                setDestination(v);
                void savePayoutDetails({ destination: v, accountName, method });
              }}
              autoCapitalize="none"
            />
            {Platform.OS === "web" ? (
              <Text size={11} color={colors.muted}>
                الحفظ الآمن التلقائي متاح في تطبيق الهاتف.
              </Text>
            ) : null}
            <Button
              title="إرسال طلب السحب للمراجعة"
              loading={submitting}
              disabled={summary.withdrawableBalance < summary.minimumWithdrawal}
              onPress={() => void submit()}
            />
          </Card>
          <Card>
            <Text size={17} weight="bold">
              طلبات السحب
            </Text>
            {summary.withdrawals.length ? (
              summary.withdrawals.map((item) => (
                <View
                  key={item.id}
                  style={{
                    paddingVertical: spacing.xs,
                    borderBottomWidth: 1,
                    borderBottomColor: colors.border,
                  }}
                >
                  <Text weight="bold">
                    {formatEGP(item.amount)} · {withdrawalStatus[item.status]}
                  </Text>
                  <Text size={12} color={colors.muted}>
                    {item.method === "WALLET"
                      ? "محفظة إلكترونية"
                      : item.method === "CARD" ? "فيزا" : "تحويل بنكي"}{" "}
                    · {formatDateTime(item.createdAt)}
                  </Text>
                  {item.adminNote ? (
                    <Text size={12} color={colors.red}>
                      ملاحظة الإدارة: {item.adminNote}
                    </Text>
                  ) : null}
                </View>
              ))
            ) : (
              <Text color={colors.muted}>لا توجد طلبات سحب.</Text>
            )}
          </Card>
          <Card>
            <Text size={17} weight="bold">
              تفاصيل حصة المكتب
            </Text>
            {summary.earnings.length ? (
              summary.earnings.map((item) => (
                <Pressable
                  key={item.id}
                  onPress={() =>
                    router.push({
                      pathname: "/consultations/[id]",
                      params: { id: item.consultationId },
                    })
                  }
                  style={{
                    paddingVertical: spacing.xs,
                    borderBottomWidth: 1,
                    borderBottomColor: colors.border,
                  }}
                >
                  <Text weight="bold">
                    #{item.consultationNumber} · {item.consultationTitle}
                  </Text>
                  <Text size={12} color={colors.muted}>
                    المحامي: {item.lawyerName}
                  </Text>
                  <Text
                    size={12}
                    color={
                      item.status === "AVAILABLE" ? colors.green : colors.orange
                    }
                    weight="bold"
                  >
                    حصة المكتب {formatEGP(item.officeAmount)} ·{" "}
                    {item.status === "AVAILABLE"
                      ? "معتمدة"
                      : item.status === "PENDING"
                      ? "معلقة"
                      : "ملغاة"}
                  </Text>
                </Pressable>
              ))
            ) : (
              <Text color={colors.muted}>
                ستظهر الأرباح بعد دفع استشارات محامي المكتب.
              </Text>
            )}
          </Card>
        </>
      ) : null}
    </Screen>
  );
}

function Money({
  label,
  amount,
  accent = colors.ink,
}: {
  label: string;
  amount: number;
  accent?: string;
}) {
  return (
    <Card
      style={{
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
      }}
    >
      <Text size={13} color={colors.muted}>
        {label}
      </Text>
      <Text size={16} weight="bold" color={accent}>
        {formatEGP(amount)}
      </Text>
    </Card>
  );
}
