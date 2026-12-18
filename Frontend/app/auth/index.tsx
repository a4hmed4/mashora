import { router } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { ApiError, api } from "@/api/client";
import { Button, Card, ErrorNotice, Field, Screen, Text } from "@/components/ui";
import { colors, spacing } from "@/theme";

export default function SignInScreen() {
  const [identity, setIdentity] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const requestCode = async (flow: "login" | "register" = "login") => {
    const normalized = identity.trim();
    if (!normalized) {
      setError("أدخل رقم الهاتف أو البريد الإلكتروني للمتابعة.");
      return;
    }
    setLoading(true);
    setError("");
    try {
      await api.auth.requestOtp(normalized);
      router.push({ pathname: "/auth/verify", params: { identity: normalized, flow } });
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "تعذر إرسال رمز التحقق الآن.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Screen contentStyle={{ flexGrow: 1, justifyContent: "center" }}>
      <View style={{ alignItems: "center", gap: spacing.md, marginBottom: spacing.lg }}>
        <View style={{ width: 76, height: 76, borderRadius: 26, backgroundColor: colors.navy, alignItems: "center", justifyContent: "center" }}>
          <Text size={35} color={colors.gold} weight="bold">م</Text>
        </View>
        <Text size={29} weight="bold" color={colors.navy}>مشوري</Text>
        <Text color={colors.muted} style={{ textAlign: "center" }}>استشارتك القانونية تبدأ بخطوة واثقة</Text>
      </View>
      <Card>
        <Text size={19} weight="bold">أهلاً بك</Text>
        <Text color={colors.muted}>سجّل دخولك برقم الهاتف أو البريد الإلكتروني. سنرسل لك رمز تحقق لمرة واحدة.</Text>
        <Field
          label="رقم الهاتف أو البريد الإلكتروني"
          placeholder="01XXXXXXXXX أو name@example.com"
          value={identity}
          onChangeText={setIdentity}
          keyboardType={identity.includes("@") ? "email-address" : "phone-pad"}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="send"
          onSubmitEditing={() => void requestCode()}
        />
        {error ? <ErrorNotice message={error} /> : null}
        <Button title="إرسال رمز الدخول" loading={loading} onPress={() => void requestCode()} />
        <Button
          title="إنشاء حساب جديد"
          variant="outline"
          loading={loading}
          onPress={() => void requestCode("register")}
        />
      </Card>
      <Text size={12} color={colors.muted} style={{ textAlign: "center", marginTop: spacing.md }}>
        بالمتابعة، ستتمكن من التواصل مع محامٍ معتمد ومتابعة طلباتك في مكان آمن.
      </Text>
    </Screen>
  );
}
