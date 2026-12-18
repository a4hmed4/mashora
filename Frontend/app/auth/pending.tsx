import { router } from "expo-router";
import { useState } from "react";
import { useAuth } from "@/auth/AuthProvider";
import { api, ApiError } from "@/api/client";
import { Button, Card, ErrorNotice, Screen, Text, TopBar } from "@/components/ui";
import { colors } from "@/theme";

export default function RegistrationPendingScreen() {
  const { user, updateUser, signOut } = useAuth();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const rejected = user?.accountStatus === "REJECTED";

  const refreshStatus = async () => {
    setLoading(true);
    setError("");
    try {
      const current = await api.auth.me();
      await updateUser(current);
      if (current.accountStatus === "ACTIVE") router.replace("/lawyer/feed");
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "تعذر تحديث حالة الطلب.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Screen>
      <TopBar title="حالة طلب المحامي" subtitle="سيصلك تحديث عند اتخاذ قرار بشأن طلبك" />
      <Card>
        <Text size={18} weight="bold" color={colors.navy}>
          {rejected ? "لم تتم الموافقة على الطلب" : "طلبك قيد المراجعة"}
        </Text>
        <Text color={colors.muted}>
          {user?.accountStatus === "PENDING_OFFICE_APPROVAL"
            ? "أرسلنا الطلب إلى مكتب المحاماة الذي اخترته. سيتاح الحساب بعد تفعيله من المكتب."
            : rejected
              ? "تواصل مع إدارة مشوري لمراجعة بيانات التسجيل."
              : "سيتم تفعيل الحساب بعد مراجعة الإدارة لمستنداتك وبياناتك."}
        </Text>
      </Card>
      {error ? <ErrorNotice message={error} /> : null}
      <Button title="تحديث حالة الطلب" loading={loading} onPress={() => void refreshStatus()} />
      <Button
        title="تسجيل الخروج"
        variant="outline"
        onPress={() => void signOut().then(() => router.replace("/auth"))}
      />
    </Screen>
  );
}
