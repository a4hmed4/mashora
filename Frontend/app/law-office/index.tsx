import { useCallback, useEffect, useState } from "react";
import { Linking } from "react-native";
import { api, ApiError } from "@/api/client";
import type { LawOfficeLawyerRequest } from "@/types/api";
import { Button, Card, ErrorNotice, Screen, Text, TopBar } from "@/components/ui";
import { colors, spacing } from "@/theme";

export default function LawOfficeScreen() {
  const [lawyers, setLawyers] = useState<LawOfficeLawyerRequest[]>([]);
  const [isApproved, setIsApproved] = useState(false);
  const [isActive, setIsActive] = useState(false);
  const [loading, setLoading] = useState(true);
  const [workingId, setWorkingId] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const result = await api.lawOffice.lawyers();
      setLawyers(result.results);
      setIsApproved(result.isApproved);
      setIsActive(result.isActive);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "تعذر تحميل طلبات المحامين.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const activate = async (lawyerId: string) => {
    setWorkingId(lawyerId);
    setError("");
    try {
      await api.lawOffice.activateLawyer(lawyerId);
      await load();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "تعذر تفعيل حساب المحامي.");
    } finally {
      setWorkingId("");
    }
  };

  return (
    <Screen>
      <TopBar title="حساب مكتب المحاماة" subtitle="مراجعة طلبات المحامين التابعين للمكتب" />
      {!isApproved || !isActive ? (
        <Card>
          <Text size={17} weight="bold">حساب المكتب قيد اعتماد الإدارة</Text>
          <Text color={colors.muted}>سيظهر لك تفعيل المحامين بعد اعتماد بيانات المكتب.</Text>
        </Card>
      ) : null}
      {error ? <ErrorNotice message={error} /> : null}
      {loading ? <Text color={colors.muted}>جارٍ تحميل الطلبات...</Text> : null}
      {!loading && lawyers.length === 0 ? <Text color={colors.muted}>لا توجد طلبات انضمام حتى الآن.</Text> : null}
      {lawyers.map((lawyer) => (
        <Card key={lawyer.id}>
          <Text size={17} weight="bold">{lawyer.name}</Text>
          <Text color={colors.muted}>{lawyer.phone} · كارنيه رقم {lawyer.barNumber}</Text>
          {lawyer.barCardAttachmentId ? (
            <Button
              title="عرض صورة كارنيه النقابة"
              variant="outline"
              onPress={() => void api.uploads.download(lawyer.barCardAttachmentId!).then((file) => Linking.openURL(file.downloadUrl)).catch((caught) => setError(caught instanceof ApiError ? caught.message : "تعذر فتح المستند."))}
            />
          ) : null}
          <Text color={colors.muted} style={{ marginTop: spacing.xs }}>
            {lawyer.reviewStatus === "APPROVED" ? "تم التفعيل" : lawyer.reviewStatus === "REJECTED" ? "مرفوض" : "بانتظار قرار المكتب"}
          </Text>
          {lawyer.reviewStatus === "PENDING" ? (
            <Button
              title="تفعيل حساب المحامي"
              disabled={!isApproved || !isActive}
              loading={workingId === lawyer.id}
              onPress={() => void activate(lawyer.id)}
            />
          ) : null}
        </Card>
      ))}
      <Button title="تحديث الطلبات" variant="outline" onPress={() => void load()} />
    </Screen>
  );
}
