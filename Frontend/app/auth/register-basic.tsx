import { useState } from "react";
import { router } from "expo-router";
import { Pressable, View } from "react-native";
import { ApiError, api } from "@/api/client";
import { BackButton, Button, Card, ErrorNotice, Field, Screen, Text, TopBar } from "@/components/ui";
import type { RegistrationInput } from "@/types/api";
import { colors, radii, spacing } from "@/theme";

type AccountType = RegistrationInput["accountType"];

export default function BasicRegistrationScreen() {
  const [name, setName] = useState(""); const [identity, setIdentity] = useState(""); const [accountType, setAccountType] = useState<Exclude<AccountType, "LAW_OFFICE">>("CLIENT"); const [accepted, setAccepted] = useState(false); const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const submit = async () => {
    if (name.trim().length < 2 || !identity.trim() || !accepted) { setError("أدخل الاسم ووسيلة التواصل ووافق على سياسة الخصوصية."); return; }
    setBusy(true); setError("");
    try { await api.auth.requestOtp(identity.trim(), "register"); router.push({ pathname: "/auth/verify", params: { identity: identity.trim(), flow: "register", name: name.trim(), accountType } }); }
    catch (caught) { setError(caught instanceof ApiError ? caught.message : "تعذر بدء التسجيل."); }
    finally { setBusy(false); }
  };
  return <Screen contentStyle={{ flexGrow: 1, justifyContent: "center" }}><TopBar title="إنشاء حساب" subtitle="البيانات الأساسية أولاً" trailing={<BackButton fallback="/auth" />} /><Card><Text size={18} weight="bold">بيانات الحساب</Text><Field label="الاسم" value={name} onChangeText={setName} placeholder="اكتب اسمك" /><Field label="رقم الهاتف أو البريد الإلكتروني" value={identity} onChangeText={setIdentity} keyboardType={identity.includes("@") ? "email-address" : "phone-pad"} autoCapitalize="none" /><Text weight="bold">نوع الحساب</Text><View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.xs }}>{([["CLIENT", "عميل"], ["LAWYER", "محامٍ"]] as [Exclude<AccountType, "LAW_OFFICE">, string][]).map(([value, label]) => <Pressable key={value} onPress={() => setAccountType(value)} style={{ padding: spacing.sm, borderRadius: radii.md, borderWidth: 1, borderColor: accountType === value ? colors.navy : colors.border, backgroundColor: accountType === value ? colors.blueSoft : colors.surface }}><Text color={colors.navy} weight="bold">{label}</Text></Pressable>)}</View><Pressable onPress={() => setAccepted((current) => !current)} style={{ flexDirection: "row", gap: spacing.sm, alignItems: "center", marginTop: spacing.md }}><Text size={21} color={accepted ? colors.green : colors.muted}>{accepted ? "☑" : "□"}</Text><Text style={{ flex: 1 }}>أوافق على سياسة الخصوصية ومعالجة بيانات التسجيل.</Text></Pressable>{error ? <ErrorNotice message={error} /> : null}<Button title="متابعة والتحقق" loading={busy} onPress={() => void submit()} /></Card></Screen>;
}
