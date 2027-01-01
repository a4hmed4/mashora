import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { useAuth } from "@/auth/AuthProvider";
import { ApiError, api } from "@/api/client";
import { BackButton, Button, Card, ErrorNotice, Field, Screen, Text } from "@/components/ui";
import { colors } from "@/theme";

export default function VerifyScreen() {
  const params = useLocalSearchParams<{ identity?: string; flow?: string; name?: string; accountType?: "CLIENT" | "LAWYER" }>();
  const identity = Array.isArray(params.identity) ? params.identity[0] : params.identity ?? "";
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const { signIn } = useAuth();

  const verify = async () => {
    const normalizedCode = code.replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)));
    if (!/^\d{6}$/.test(normalizedCode)) {
      setError("أدخل رمز التحقق المكوّن من 6 أرقام.");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const name = Array.isArray(params.name) ? params.name[0] : params.name;
      const session = await api.auth.verifyOtp(identity, normalizedCode, name, params.flow === "register" ? params.accountType ?? "CLIENT" : undefined);
      await signIn(session);
      router.replace(params.flow === "register" ? { pathname: "/(tabs)/profile", params: { complete: "true", accountType: params.accountType ?? "CLIENT" } } : "/(tabs)");
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "تعذر التحقق من الرمز.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Screen contentStyle={{ flexGrow: 1, justifyContent: "center" }}>
      <Text size={13} weight="bold" color={colors.gold}>تسجيل آمن برمز لمرة واحدة</Text>
      <Text size={27} weight="bold" color={colors.navy}>تحقق من هويتك</Text>
      <Text color={colors.muted}>أدخل الرمز المكوّن من 6 أرقام الذي أرسلناه إلى {identity}</Text>
      <Card>
        <Field
          label="رمز التحقق"
          placeholder="٠٠٠٠٠٠"
          value={code}
          onChangeText={(value) => setCode(value.replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit))).replace(/\D/g, "").slice(0, 6))}
          keyboardType="number-pad"
          textAlign="center"
          maxLength={6}
          autoFocus
          returnKeyType="done"
          onSubmitEditing={verify}
        />
        {error ? <ErrorNotice message={error} /> : null}
        <Button title="تأكيد الدخول" loading={loading} onPress={verify} />
        <BackButton fallback="/auth" label="تغيير رقم الهاتف أو البريد" />
      </Card>
    </Screen>
  );
}
