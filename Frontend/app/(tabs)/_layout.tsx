import { Tabs } from "expo-router";
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useAuth } from "@/auth/AuthProvider";
import { api } from "@/api/client";
import { colors } from "@/theme";

export default function TabsLayout() {
  const { user } = useAuth();
  const office = user?.role === "LAW_OFFICE";
  const admin = user?.role === "ADMIN" || user?.role === "MANAGER";
  const [unread, setUnread] = useState(0);
  useFocusEffect(useCallback(() => {
    if (user?.role !== "LAWYER" && user?.role !== "CLIENT") return;
    let mounted = true;
    const refresh = () => void api.chat.unread().then((result) => { if (mounted) setUnread(result.total); }).catch(() => undefined);
    refresh();
    const timer = setInterval(refresh, 30000);
    return () => { mounted = false; clearInterval(timer); };
  }, [user?.role]));
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.surface,
        tabBarInactiveTintColor: colors.muted,
        tabBarActiveBackgroundColor: colors.navy,
        tabBarLabelStyle: { fontSize: 11, fontWeight: "700", marginTop: 2 },
        tabBarItemStyle: { borderRadius: 15, marginHorizontal: 3, marginVertical: 4 },
        tabBarStyle: {
          position: "absolute",
          left: 12,
          right: 12,
          bottom: 8,
          height: 72,
          paddingTop: 6,
          paddingBottom: 7,
          backgroundColor: colors.surface,
          borderTopWidth: 0,
          borderRadius: 21,
          direction: "rtl",
          elevation: 10,
          shadowColor: colors.shadow,
          shadowOpacity: 0.12,
          shadowRadius: 14,
          shadowOffset: { width: 0, height: 5 },
        },
      }}
    >
      <Tabs.Screen name="index" options={{ title: "الرئيسية", tabBarLabel: "الرئيسية", tabBarIcon: ({ focused }) => <MenuIcon name="home" focused={focused} /> }} />
      <Tabs.Screen name="office-team" options={{ href: office ? undefined : null, title: "فريقي", tabBarLabel: "فريقي", tabBarIcon: ({ focused }) => <MenuIcon name="cases" focused={focused} /> }} />
      <Tabs.Screen name="office-stats" options={{ href: office ? undefined : null, title: "الإحصائيات", tabBarLabel: "الإحصائيات", tabBarIcon: ({ focused }) => <MenuIcon name="stats" focused={focused} /> }} />
      <Tabs.Screen name="office-wallet" options={{ href: office ? undefined : null, title: "الرصيد", tabBarLabel: "الرصيد", tabBarIcon: ({ focused }) => <MenuIcon name="payments" focused={focused} /> }} />
      <Tabs.Screen name="consultations" options={{ href: !office && !admin ? undefined : null, title: "استشاراتي", tabBarLabel: "استشاراتي", tabBarBadge: unread > 0 ? (unread > 9 ? "9+" : unread) : undefined, tabBarIcon: ({ focused }) => <MenuIcon name="cases" focused={focused} /> }} />
      <Tabs.Screen name="payments" options={{ href: user?.role === "CLIENT" ? undefined : null, title: "مدفوعاتي", tabBarLabel: "مدفوعاتي", tabBarIcon: ({ focused }) => <MenuIcon name="payments" focused={focused} /> }} />
      <Tabs.Screen name="earnings" options={{ href: user?.role === "LAWYER" ? undefined : null, title: "الرصيد", tabBarLabel: "الرصيد", tabBarIcon: ({ focused }) => <MenuIcon name="payments" focused={focused} /> }} />
      <Tabs.Screen name="admin-users" options={{ href: admin ? undefined : null, title: "المستخدمون", tabBarLabel: "المستخدمون", tabBarIcon: ({ focused }) => <MenuIcon name="users" focused={focused} /> }} />
      <Tabs.Screen name="admin-stats" options={{ href: admin ? undefined : null, title: "الإحصائيات", tabBarLabel: "الإحصائيات", tabBarIcon: ({ focused }) => <MenuIcon name="stats" focused={focused} /> }} />
      <Tabs.Screen name="admin-manage" options={{ href: admin ? undefined : null, title: "إضافة", tabBarLabel: "إضافة", tabBarIcon: ({ focused }) => <MenuIcon name="add" focused={focused} /> }} />
      <Tabs.Screen name="admin-finance" options={{ href: user?.role === "ADMIN" ? undefined : null, title: "التمويل", tabBarLabel: "التمويل", tabBarIcon: ({ focused }) => <MenuIcon name="payments" focused={focused} /> }} />
      <Tabs.Screen name="profile" options={{ title: "حسابي", tabBarLabel: "حسابي", tabBarIcon: ({ focused }) => <MenuIcon name="profile" focused={focused} /> }} />
    </Tabs>
  );
}

function MenuIcon({ name, focused }: { name: "home" | "cases" | "payments" | "profile" | "stats" | "users" | "add"; focused: boolean }) {
  const color = focused ? colors.gold : colors.muted;
  return (
    <View style={styles.icon}>
      {name === "home" ? <>
        <View style={[styles.roofLeft, { backgroundColor: color }]} />
        <View style={[styles.roofRight, { backgroundColor: color }]} />
        <View style={[styles.house, { borderColor: color }]}><View style={[styles.door, { backgroundColor: color }]} /></View>
      </> : null}
      {name === "cases" ? <View style={[styles.document, { borderColor: color }]}>
        <View style={[styles.docLine, { backgroundColor: color }]} /><View style={[styles.docLine, { backgroundColor: color, width: 9 }]} /><View style={[styles.docLine, { backgroundColor: color }]} />
      </View> : null}
      {name === "payments" ? <View style={[styles.coin, { borderColor: color }]}>
        <View style={[styles.coinLine, { backgroundColor: color }]} /><View style={[styles.coinDot, { backgroundColor: color }]} />
      </View> : null}
      {name === "profile" ? <>
        <View style={[styles.head, { borderColor: color }]} />
        <View style={[styles.shoulders, { borderColor: color }]} />
      </> : null}
      {name === "stats" ? <View style={{ width: 20, height: 19, flexDirection: "row", alignItems: "flex-end", justifyContent: "space-around" }}>{[9, 15, 12].map((height, i) => <View key={i} style={{ width: 4, height, borderRadius: 2, backgroundColor: color }} />)}</View> : null}
      {name === "users" ? <><View style={{ width: 7, height: 7, borderRadius: 4, borderWidth: 2, borderColor: color, position: "absolute", top: 1, left: 3 }} /><View style={{ width: 7, height: 7, borderRadius: 4, borderWidth: 2, borderColor: color, position: "absolute", top: 1, right: 3 }} /><View style={{ width: 12, height: 8, borderWidth: 2, borderColor: color, borderBottomWidth: 0, borderTopLeftRadius: 7, borderTopRightRadius: 7, position: "absolute", bottom: 2 }} /></> : null}
      {name === "add" ? <><View style={{ width: 20, height: 3, borderRadius: 2, backgroundColor: color }} /><View style={{ width: 3, height: 20, borderRadius: 2, backgroundColor: color, position: "absolute" }} /></> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  icon: { width: 25, height: 25, alignItems: "center", justifyContent: "center" },
  roofLeft: { position: "absolute", width: 13, height: 2, left: 2, top: 7, borderRadius: 2, transform: [{ rotate: "-42deg" }] },
  roofRight: { position: "absolute", width: 13, height: 2, right: 2, top: 7, borderRadius: 2, transform: [{ rotate: "42deg" }] },
  house: { position: "absolute", width: 15, height: 12, top: 10, borderWidth: 2, borderTopWidth: 0, borderRadius: 2, alignItems: "center", justifyContent: "flex-end" },
  door: { width: 4, height: 7, borderTopLeftRadius: 2, borderTopRightRadius: 2 },
  document: { width: 16, height: 20, borderWidth: 2, borderRadius: 4, paddingHorizontal: 3, justifyContent: "center", gap: 3 },
  docLine: { width: 8, height: 1.5, borderRadius: 2 },
  coin: { width: 20, height: 20, borderWidth: 2, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  coinLine: { width: 8, height: 2, borderRadius: 2 },
  coinDot: { position: "absolute", width: 3, height: 3, borderRadius: 2, top: 3, right: 4 },
  head: { position: "absolute", width: 9, height: 9, borderWidth: 2, borderRadius: 5, top: 1 },
  shoulders: { position: "absolute", width: 19, height: 10, borderWidth: 2, borderBottomWidth: 0, borderTopLeftRadius: 10, borderTopRightRadius: 10, bottom: 1 },
});
