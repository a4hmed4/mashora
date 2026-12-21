import { Pressable, StyleSheet, View } from "react-native";
import type { Consultation, LawyerFeedItem } from "@/types/api";
import { consultationNumber, formatDate, formatEGP } from "@/format";
import { colors, radii, spacing } from "@/theme";
import { Card, specialtyLabel, StatusPill, Text } from "@/components/ui";

type CardConsultation = Consultation | LawyerFeedItem;

export function ConsultationCard({
  consultation,
  onPress,
  unreadCount = 0,
}: {
  consultation: CardConsultation;
  onPress: () => void;
  unreadCount?: number;
}) {
  const details = consultation as Consultation;
  return (
    <Pressable onPress={onPress} accessibilityRole="button">
      <Card>
        <View style={styles.cardTop}>
          <View style={styles.numberTag}><Text size={12} weight="bold" color={colors.navy}>{consultationNumber(consultation.publicNumber)}</Text></View>
          <StatusPill status={consultation.status} />
          {unreadCount > 0 ? <View style={{ paddingHorizontal: 9, paddingVertical: 4, borderRadius: 20, backgroundColor: colors.goldSoft }}><Text size={11} weight="bold" color={colors.navy}>{unreadCount > 9 ? "9+" : unreadCount} غير مقروءة</Text></View> : null}
        </View>
        <Text size={16} weight="bold" numberOfLines={1}>{consultation.title}</Text>
        <Text size={13} color={colors.muted}>{specialtyLabel(consultation.specialty)}</Text>
        {details.lawyerName ? <Text size={12} color={colors.navy} weight="medium">{details.lawyerName}{details.lawyerOfficeName ? ` · مكتب ${details.lawyerOfficeName}` : details.lawyerFreelance ? " · محامٍ حر" : ""}</Text> : null}
        <Text size={13} color={colors.muted} numberOfLines={2}>{consultation.description}</Text>
        <View style={styles.footer}>
          <Text size={12} color={colors.muted}>{formatDate(consultation.createdAt)}</Text>
          {"price" in consultation ? <Text size={13} weight="bold" color={colors.navy}>{formatEGP(details.price)}</Text> : <Text size={12} weight="medium" color={colors.gold}>عرض التفاصيل ←</Text>}
        </View>
      </Card>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  cardTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  numberTag: { backgroundColor: colors.canvas, borderRadius: radii.pill, paddingHorizontal: 10, paddingVertical: 4 },
  footer: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.sm, marginTop: 2, flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
});
