import { Redirect } from "expo-router";
import { StyleSheet, Text, View } from "react-native";
import { useAuth } from "@/auth/AuthProvider";
import { useEffect, useState } from "react";
import { readLocalFlag } from "@/storage/localCache";
import { colors } from "@/theme";

export default function IndexRoute() {
  const { user, loading } = useAuth();
  const [splashDone, setSplashDone] = useState(false);
  const [checkingWelcome, setCheckingWelcome] = useState(true);
  const [welcomeSeen, setWelcomeSeen] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSplashDone(true), 1600);
    return () => clearTimeout(timer);
  }, []);
  useEffect(() => { void readLocalFlag("onboarding.seen").then((seen) => { setWelcomeSeen(seen); setCheckingWelcome(false); }); }, []);
  if (!splashDone || loading || checkingWelcome) return <BrandSplash />;
  if (!user) return <Redirect href={welcomeSeen ? "/auth" : "/onboarding"} />;
  if (user.role === "LAW_OFFICE") return <Redirect href="/(tabs)" />;
  if (user.role === "LAWYER") {
    return <Redirect href={user.accountStatus === "ACTIVE" ? "/lawyer/feed" : "/auth/pending"} />;
  }
  return <Redirect href="/(tabs)" />;
}

function BrandSplash() {
  return (
    <View style={styles.splash} accessibilityLabel="مشوري، دايمًا جنبك">
      <View style={styles.messageWrap}>
        <Text style={styles.message}>دايمًا{`\n`}جنبك</Text>
      </View>
      <Text style={styles.brand}><Text style={styles.brandLatin}>mashora</Text><Text style={styles.separator}> | </Text>مشوري</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  splash: { flex: 1, backgroundColor: "#A8F018", alignItems: "center", justifyContent: "space-between", paddingVertical: 52, paddingHorizontal: 24 },
  messageWrap: { flex: 1, justifyContent: "center", alignItems: "center" },
  message: { color: "#07120A", fontSize: 54, lineHeight: 66, fontWeight: "800", letterSpacing: -1.5, textAlign: "center" },
  brand: { color: "#07120A", fontSize: 18, fontWeight: "800", letterSpacing: 0.2 },
  brandLatin: { fontSize: 19, fontWeight: "900" },
  separator: { fontWeight: "400" },
});
