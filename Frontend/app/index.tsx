import { Redirect } from "expo-router";
import { ActivityIndicator, View } from "react-native";
import { useAuth } from "@/auth/AuthProvider";
import { colors } from "@/theme";

export default function IndexRoute() {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.canvas }}>
        <ActivityIndicator color={colors.navy} size="large" />
      </View>
    );
  }
  if (!user) return <Redirect href="/auth" />;
  if (user.role === "LAW_OFFICE") return <Redirect href="/law-office" />;
  if (user.role === "LAWYER") {
    return <Redirect href={user.accountStatus === "ACTIVE" ? "/lawyer/feed" : "/auth/pending"} />;
  }
  return <Redirect href="/(tabs)" />;
}
