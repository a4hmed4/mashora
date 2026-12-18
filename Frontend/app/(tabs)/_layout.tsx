import { Tabs } from "expo-router";
import { colors } from "@/theme";

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.navy,
        tabBarInactiveTintColor: colors.muted,
        tabBarLabelStyle: { fontSize: 11, fontWeight: "600", marginTop: 2 },
        tabBarStyle: {
          height: 66,
          paddingTop: 8,
          paddingBottom: 8,
          backgroundColor: colors.surface,
          borderTopColor: colors.border,
          direction: "rtl",
        },
      }}
    >
      <Tabs.Screen name="index" options={{ title: "الرئيسية", tabBarLabel: "الرئيسية" }} />
      <Tabs.Screen name="consultations" options={{ title: "استشاراتي", tabBarLabel: "استشاراتي" }} />
      <Tabs.Screen name="profile" options={{ title: "حسابي", tabBarLabel: "حسابي" }} />
    </Tabs>
  );
}
