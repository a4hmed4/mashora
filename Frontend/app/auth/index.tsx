import { router } from "expo-router";
import { useState } from "react";
import { useEffect } from "react";
import * as Google from "expo-auth-session/providers/google";
import * as WebBrowser from "expo-web-browser";
import { Modal, ScrollView, View } from "react-native";
import { ApiError, api } from "@/api/client";
import { useAuth } from "@/auth/AuthProvider";
import { Button, Card, ErrorNotice, Field, Screen, Text } from "@/components/ui";
import { colors, spacing } from "@/theme";

WebBrowser.maybeCompleteAuthSession();

export default function SignInScreen() {
  const [identity, setIdentity] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [privacyVisible, setPrivacyVisible] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const { signIn } = useAuth();
  const [googleRequest, googleResponse, promptGoogle] = Google.useAuthRequest({
    webClientId: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID || undefined,
    androidClientId: process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID || undefined,
    iosClientId: process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID || undefined,
    scopes: ["openid", "profile", "email"],
  });

  useEffect(() => {
    if (googleResponse?.type !== "success") return;
    const idToken = googleResponse.authentication?.idToken ?? googleResponse.params?.id_token;
    if (!idToken) { setError("لم يصل رمز Google. حاول مرة أخرى."); return; }
    setGoogleLoading(true);
    void api.auth.googleLogin(idToken)
      .then((session) => signIn(session))
      .then(() => router.replace("/(tabs)"))
      .catch((caught: unknown) => setError(caught instanceof ApiError ? caught.message : "تعذر تسجيل الدخول بحساب Google."))
      .finally(() => setGoogleLoading(false));
  }, [googleResponse, signIn]);

  const requestCode = async (flow: "login" | "register" = "login") => {
    const normalized = identity.trim();
    if (!normalized) {
      setError("أدخل رقم الهاتف أو البريد الإلكتروني للمتابعة.");
      return;
    }
    setLoading(true);
    setError("");
    try {
      await api.auth.requestOtp(normalized, flow);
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
        <Button title="الدخول بحساب Google" variant="secondary" loading={googleLoading} disabled={googleLoading} onPress={() => { if (!googleRequest) { setError("لم يتم إعداد Google OAuth بعد. أضف مفاتيح Google في ملف البيئة ثم أعد تشغيل Expo."); return; } setError(""); void promptGoogle(); }} />
        <Button
          title="إنشاء حساب جديد"
          variant="outline"
          loading={loading}
          onPress={() => { setError(""); router.push("/auth/register-basic"); }}
        />
      </Card>
      <Text size={12} color={colors.muted} style={{ textAlign: "center", marginTop: spacing.md }}>
        بالمتابعة، ستتمكن من التواصل مع محامٍ معتمد ومتابعة طلباتك في مكان آمن.
      </Text>
      <Modal visible={privacyVisible} transparent animationType="fade" onRequestClose={() => setPrivacyVisible(false)}>
        <View style={{ flex: 1, backgroundColor: "rgba(13,31,50,0.6)", justifyContent: "center", padding: 22 }}>
          <Card style={{ maxHeight: "82%", gap: spacing.sm }}>
            <Text size={20} weight="bold" color={colors.navy}>الخصوصية والموافقة</Text>
            <ScrollView showsVerticalScrollIndicator>
              <Text color={colors.muted} style={{ lineHeight: 25 }}>
                لمعالجة طلب التسجيل، سيُطلب منك تقديم بيانات الهوية والعنوان ورقم الهاتف، وقد نطلب صور وجهي البطاقة وصورًا مباشرة للوجه من الأمام والجانبين. تُخزن هذه البيانات بشكل خاص وتُتاح لموظفي التوثيق المخولين لمراجعة الحساب، ولا تظهر للعملاء الآخرين. عند اختيار حساب محامٍ، تُستخدم بيانات المهنة والعنوان والمستندات للتحقق من الصفة المهنية. يمكنك طلب تحديث بياناتك أو حذف الحساب عبر الدعم، مع مراعاة السجلات الواجب الاحتفاظ بها للعمليات القانونية والمالية.
              </Text>
            </ScrollView>
            {error ? <ErrorNotice message={error} /> : null}
            <Button title="أوافق وأتابع برمز التحقق" loading={loading} onPress={() => { setPrivacyVisible(false); void requestCode("register"); }} />
            <Button title="ليس الآن" variant="outline" onPress={() => setPrivacyVisible(false)} />
          </Card>
        </View>
      </Modal>
    </Screen>
  );
}
