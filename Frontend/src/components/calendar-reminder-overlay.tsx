import { useEffect } from "react";
import { Modal, Pressable, StyleSheet, Vibration, View } from "react-native";
import { Button, Text } from "@/components/ui";
import { colors, radii, spacing } from "@/theme";

export type CalendarReminder = { title: string; body: string; start?: string };

export function CalendarReminderOverlay({ reminder, onClose }: { reminder: CalendarReminder | null; onClose: () => void }) {
  useEffect(() => {
    if (reminder) Vibration.vibrate([0, 500, 250, 500]);
  }, [reminder]);

  return (
    <Modal visible={Boolean(reminder)} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <Pressable accessibilityRole="button" accessibilityLabel="إغلاق التذكير" onPress={onClose} style={styles.close}>
            <Text style={styles.closeText}>×</Text>
          </Pressable>
          <Text style={styles.kicker}>تذكير بالموعد</Text>
          <Text style={styles.title}>{reminder?.title}</Text>
          <Text style={styles.body}>{reminder?.body}</Text>
          {reminder?.start ? <Text style={styles.time}>{new Date(reminder.start).toLocaleString("ar-EG")}</Text> : null}
          <Button title="حسنًا" onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(16,45,77,0.62)", alignItems: "center", justifyContent: "center", padding: spacing.lg },
  card: { width: "100%", maxWidth: 420, backgroundColor: colors.surface, borderRadius: radii.lg, padding: spacing.xl, alignItems: "center" },
  close: { position: "absolute", top: 10, left: 14, width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  closeText: { color: colors.muted, fontSize: 28, lineHeight: 28 },
  kicker: { color: colors.gold, fontWeight: "700", marginBottom: spacing.sm },
  title: { color: colors.navyDeep, fontSize: 22, fontWeight: "800", textAlign: "center" },
  body: { color: colors.ink, textAlign: "center", marginTop: spacing.sm },
  time: { color: colors.muted, marginTop: spacing.md, marginBottom: spacing.lg, textAlign: "center" },
});
