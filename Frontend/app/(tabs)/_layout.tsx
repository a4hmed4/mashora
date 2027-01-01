import { Tabs, useSegments } from "expo-router";
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Modal, Pressable, StyleSheet, Text as NativeText, View } from "react-native";
import { router } from "expo-router";
import { useAuth } from "@/auth/AuthProvider";
import { api } from "@/api/client";
import { colors } from "@/theme";

export default function TabsLayout() {
  const { user } = useAuth();
  const segments = useSegments();
  const office = user?.role === "LAW_OFFICE";
  const admin = user?.role === "ADMIN" || user?.role === "MANAGER";
  const professional = user?.role === "LAWYER" || user?.role === "LAW_OFFICE";
  const verified = Boolean(user?.isVerified);
  const consultationsTab = (segments as string[]).includes("consultations");
  const [unread, setUnread] = useState(0);
  const [notificationUnread, setNotificationUnread] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  useFocusEffect(useCallback(() => {
    if (!user) return;
    let mounted = true;
    const refresh = () => void Promise.allSettled([
      user.role === "LAWYER" || user.role === "CLIENT" ? api.chat.unread() : Promise.resolve({ total: 0 }),
      api.notifications.unreadCount(),
    ]).then(([chat, notifications]) => { if (mounted) { setUnread(chat.status === "fulfilled" ? chat.value.total : 0); setNotificationUnread(notifications.status === "fulfilled" ? notifications.value.count : 0); } });
    refresh();
    const timer = setInterval(refresh, 30000);
    return () => { mounted = false; clearInterval(timer); };
  }, [user?.role]));
  return <View style={{ flex: 1 }}>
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
      <Tabs.Screen name="office-team" options={{ href: null, title: "فريقي", tabBarLabel: "فريقي", tabBarIcon: ({ focused }) => <MenuIcon name="cases" focused={focused} /> }} />
      <Tabs.Screen name="office-stats" options={{ href: null, title: "الإحصائيات", tabBarLabel: "الإحصائيات", tabBarIcon: ({ focused }) => <MenuIcon name="stats" focused={focused} /> }} />
      <Tabs.Screen name="office-wallet" options={{ href: null, title: "الرصيد", tabBarLabel: "الرصيد", tabBarIcon: ({ focused }) => <MenuIcon name="payments" focused={focused} /> }} />
      <Tabs.Screen name="consultations" options={{ href: !office && !admin && verified ? undefined : null, title: "استشاراتي", tabBarLabel: "استشاراتي", tabBarBadge: unread > 0 ? (unread > 9 ? "9+" : unread) : undefined, tabBarIcon: ({ focused }) => <MenuIcon name="cases" focused={focused} /> }} />
      <Tabs.Screen name="calendar" options={{ href: user?.role === "LAWYER" && verified ? undefined : null, title: "التقويم", tabBarLabel: "التقويم", tabBarIcon: ({ focused }) => <MenuIcon name="calendar" focused={focused} /> }} />
      <Tabs.Screen name="lawyer-services" options={{ href: user?.role === "LAWYER" && verified ? undefined : null, title: "خدماتي", tabBarLabel: "خدماتي", tabBarIcon: ({ focused }) => <MenuIcon name="cases" focused={focused} /> }} />
      <Tabs.Screen name="office-services" options={{ href: null, title: "خدماتي", tabBarLabel: "خدماتي", tabBarIcon: ({ focused }) => <MenuIcon name="cases" focused={focused} /> }} />
      <Tabs.Screen name="professional-chat" options={{ href: professional && verified ? undefined : null, title: "تواصل", tabBarLabel: "تواصل", tabBarIcon: ({ focused }) => <MenuIcon name="users" focused={focused} /> }} />
      <Tabs.Screen name="professional-files" options={{ href: professional && verified ? undefined : null, title: "ملفات القضايا", tabBarLabel: "الملفات", tabBarIcon: ({ focused }) => <MenuIcon name="cases" focused={focused} /> }} />
      <Tabs.Screen name="payments" options={{ href: user?.role === "CLIENT" && verified ? undefined : null, title: "الرصيد", tabBarLabel: "الرصيد", tabBarIcon: ({ focused }) => <MenuIcon name="payments" focused={focused} /> }} />
      <Tabs.Screen name="earnings" options={{ href: user?.role === "LAWYER" && verified ? undefined : null, title: "الرصيد", tabBarLabel: "الرصيد", tabBarIcon: ({ focused }) => <MenuIcon name="payments" focused={focused} /> }} />
      <Tabs.Screen name="admin-users" options={{ href: admin ? undefined : null, title: "المستخدمون", tabBarLabel: "المستخدمون", tabBarIcon: ({ focused }) => <MenuIcon name="users" focused={focused} /> }} />
      <Tabs.Screen name="admin-stats" options={{ href: admin ? undefined : null, title: "الإحصائيات", tabBarLabel: "الإحصائيات", tabBarIcon: ({ focused }) => <MenuIcon name="stats" focused={focused} /> }} />
      <Tabs.Screen name="admin-manage" options={{ href: admin ? undefined : null, title: "إضافة", tabBarLabel: "إضافة", tabBarIcon: ({ focused }) => <MenuIcon name="add" focused={focused} /> }} />
      <Tabs.Screen name="admin-finance" options={{ href: user?.role === "ADMIN" ? undefined : null, title: "التمويل", tabBarLabel: "التمويل", tabBarIcon: ({ focused }) => <MenuIcon name="payments" focused={focused} /> }} />
      <Tabs.Screen name="profile" options={{ title: "حسابي", tabBarLabel: "حسابي", tabBarIcon: ({ focused }) => <MenuIcon name="profile" focused={focused} /> }} />
    </Tabs>
    <Pressable accessibilityRole="button" accessibilityLabel={`الإشعارات، ${notificationUnread} غير مقروء`} onPress={() => router.push("/notifications")} style={styles.notificationBubble}>
      <TextBell />
      {notificationUnread > 0 ? <View style={styles.notificationBadge}><TextBadge>{notificationUnread > 99 ? "99+" : String(notificationUnread)}</TextBadge></View> : null}
    </Pressable>
    {user?.role === "CLIENT" && consultationsTab ? <Pressable accessibilityRole="button" accessibilityLabel="إضافة استشارة جديدة" onPress={() => router.push("/consultations/new")} style={styles.addConsultationBubble}><NativeText style={styles.addConsultationText}>+</NativeText></Pressable> : null}
    <Pressable accessibilityRole="button" accessibilityLabel="فتح القائمة الجانبية" onPress={() => setMenuOpen(true)} style={styles.menuButton}>
      <View style={styles.menuDot} /><View style={styles.menuDot} /><View style={styles.menuDot} />
    </Pressable>
    <Modal visible={menuOpen} transparent animationType="fade" onRequestClose={() => setMenuOpen(false)}>
      <View style={styles.drawerBackdrop}>
        <Pressable style={styles.drawerDismiss} onPress={() => setMenuOpen(false)} accessibilityLabel="إغلاق القائمة" />
        <View style={styles.drawer}>
          <View style={styles.drawerHeader}><View><NativeText style={styles.drawerBrand}>مشوري</NativeText><NativeText style={styles.drawerSubtitle}>{user?.name ?? "حسابك"}</NativeText></View><Pressable onPress={() => setMenuOpen(false)} accessibilityLabel="إغلاق القائمة"><NativeText style={styles.drawerClose}>×</NativeText></Pressable></View>
          {[
            { label: "الرئيسية", path: "/(tabs)" },
            { label: "استشاراتي", path: "/(tabs)/consultations", show: user?.role === "CLIENT" || user?.role === "LAWYER" },
            { label: "التقويم", path: "/(tabs)/calendar", show: user?.role === "LAWYER" && verified },
            { label: "التواصل المهني", path: "/(tabs)/professional-chat", show: professional && verified },
            { label: "الإشعارات", path: "/notifications" },
            { label: "حسابي", path: "/(tabs)/profile" },
          ].filter((item) => item.show !== false).map((item) => <Pressable key={item.path} onPress={() => { setMenuOpen(false); router.push(item.path as never); }} style={styles.drawerItem}><NativeText style={styles.drawerIcon}>›</NativeText><NativeText style={styles.drawerLabel}>{item.label}</NativeText></Pressable>)}
        </View>
      </View>
    </Modal>
  </View>;
}

function TextBell() { return <View style={styles.bell}><View style={styles.bellBody} /><View style={styles.bellClapper} /></View>; }
function TextBadge({ children }: { children: string }) { return <View><NativeText style={{ color: "#fff", fontSize: 10, fontWeight: "700" }}>{children}</NativeText></View>; }

function MenuIcon({ name, focused }: { name: "home" | "cases" | "payments" | "profile" | "stats" | "users" | "add" | "calendar"; focused: boolean }) {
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
      {name === "calendar" ? <View style={[styles.calendarIcon, { borderColor: color }]}><View style={[styles.calendarTop, { backgroundColor: color }]} /><View style={styles.calendarGrid}>{[1, 2, 3, 4].map((item) => <View key={item} style={[styles.calendarDot, { backgroundColor: color }]} />)}</View></View> : null}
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
  notificationBubble: { position: "absolute", right: 18, bottom: 92, width: 50, height: 50, borderRadius: 25, backgroundColor: colors.navy, alignItems: "center", justifyContent: "center", elevation: 8, shadowColor: colors.shadow, shadowOpacity: 0.2, shadowRadius: 8, shadowOffset: { width: 0, height: 3 } },
  notificationBadge: { position: "absolute", top: -4, right: -4, minWidth: 22, height: 22, paddingHorizontal: 4, borderRadius: 11, backgroundColor: colors.red, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: colors.canvas },
  addConsultationBubble: { position: "absolute", right: 23, bottom: 151, width: 40, height: 40, borderRadius: 20, backgroundColor: colors.gold, alignItems: "center", justifyContent: "center", elevation: 7, shadowColor: colors.shadow, shadowOpacity: 0.18, shadowRadius: 7, shadowOffset: { width: 0, height: 3 } },
  addConsultationText: { color: colors.navy, fontSize: 27, lineHeight: 30, fontWeight: "700" },
  menuButton: { position: "absolute", right: 18, top: 54, width: 44, height: 44, borderRadius: 22, backgroundColor: colors.surface, alignItems: "center", justifyContent: "center", elevation: 7, shadowColor: colors.shadow, shadowOpacity: 0.16, shadowRadius: 8, shadowOffset: { width: 0, height: 3 } },
  menuDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: colors.navy, marginVertical: 2 },
  drawerBackdrop: { flex: 1, flexDirection: "row", backgroundColor: "rgba(16,45,77,0.38)" },
  drawerDismiss: { flex: 1 },
  drawer: { width: "78%", maxWidth: 320, backgroundColor: colors.surface, paddingTop: 54, paddingHorizontal: 18, shadowColor: colors.shadow, shadowOpacity: 0.2, shadowRadius: 14, elevation: 12 },
  drawerHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingBottom: 20, borderBottomWidth: 1, borderBottomColor: colors.border, marginBottom: 12 },
  drawerBrand: { color: colors.navy, fontSize: 24, fontWeight: "800" },
  drawerSubtitle: { color: colors.muted, fontSize: 12, marginTop: 3 },
  drawerClose: { color: colors.muted, fontSize: 30, lineHeight: 30 },
  drawerItem: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: 12, borderBottomWidth: 1, borderBottomColor: "#F0F2F5" },
  drawerIcon: { color: colors.navy, fontSize: 24, fontWeight: "700" },
  drawerLabel: { color: colors.ink, fontSize: 15, fontWeight: "600" },
  bell: { width: 22, height: 24, alignItems: "center", justifyContent: "flex-end" },
  bellBody: { width: 18, height: 17, borderWidth: 2, borderColor: colors.gold, borderTopLeftRadius: 10, borderTopRightRadius: 10, borderBottomWidth: 0 },
  bellClapper: { width: 6, height: 3, borderRadius: 3, backgroundColor: colors.gold, marginTop: 2 },
  calendarIcon: { width: 20, height: 19, borderWidth: 2, borderRadius: 4, overflow: "hidden" },
  calendarTop: { height: 4, width: "100%" },
  calendarGrid: { flexDirection: "row", flexWrap: "wrap", gap: 2, padding: 3 },
  calendarDot: { width: 3, height: 3, borderRadius: 2 },
  head: { position: "absolute", width: 9, height: 9, borderWidth: 2, borderRadius: 5, top: 1 },
  shoulders: { position: "absolute", width: 19, height: 10, borderWidth: 2, borderBottomWidth: 0, borderTopLeftRadius: 10, borderTopRightRadius: 10, bottom: 1 },
});
