import { router, useLocalSearchParams } from "expo-router";
import { Button, Card, Screen, Text, TopBar, BackButton } from "@/components/ui";
import { colors } from "@/theme";

export default function ProfessionalProfileScreen() {
  const params = useLocalSearchParams<{ id?: string; name?: string; role?: string; location?: string; specialties?: string }>();
  const isOffice = params.role === "LAW_OFFICE";
  return <Screen>
    <TopBar title="الملف المهني" trailing={<BackButton fallback="/professional-chat" />} />
    <Card>
      <Text size={22} weight="bold" color={colors.navy}>{params.name || "حساب مهني"}</Text>
      <Text color={colors.muted}>{isOffice ? "مكتب محاماة" : "محامٍ"}</Text>
      {params.location ? <Text style={{ marginTop: 10 }}>المحافظة والمدينة: {params.location}</Text> : null}
      {!isOffice && params.specialties ? <Text style={{ marginTop: 8 }}>التخصصات: {params.specialties}</Text> : null}
      <Button title="مراسلة" onPress={() => router.push({ pathname: "/professional-chat/[id]", params: { id: String(params.id), name: params.name ?? "" } })} />
    </Card>
  </Screen>;
}
