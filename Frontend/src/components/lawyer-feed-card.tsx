import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { api, ApiError } from "@/api/client";
import type { LawyerFeedItem } from "@/types/api";
import { consultationNumber, formatDate } from "@/format";
import { colors, radii, spacing } from "@/theme";
import { Button, Card, ErrorNotice, Field, specialtyLabel, StatusPill, Text } from "@/components/ui";
import { openFileInApp } from "@/files/openInApp";
import { useAuth } from "@/auth/AuthProvider";
import { router } from "expo-router";

export function LawyerFeedCard({ item, onAccepted }: { item: LawyerFeedItem; onAccepted: () => void }) {
  const { user } = useAuth();
  const [price, setPrice] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const accept = async () => {
    if (!user?.isVerified) { router.push("/account/verification"); return; }
    const normalized = price.replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit))).replace(/[^\d]/g, "");
    const amount = Number(normalized);
    if (!Number.isInteger(amount) || amount < 100 || amount > 5000) {
      setError("حدد أتعاباً من 100 إلى 5000 جنيه.");
      return;
    }
    setLoading(true);
    setError("");
    try {
      await api.consultations.accept(item.id, amount);
      onAccepted();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "تعذر قبول الطلب الآن.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card>
      <View style={styles.top}>
        <Text size={12} color={colors.gold} weight="bold">{consultationNumber(item.publicNumber)}</Text>
        <StatusPill status={item.status} />
      </View>
      <Text size={16} weight="bold">{item.title}</Text>
      <Text size={13} color={colors.muted}>{specialtyLabel(item.specialty)} • {formatDate(item.createdAt)}</Text>
      <Text size={14}>{item.description}</Text>
      {item.attachmentIds?.length ? (
        <View style={styles.attachments}>
          <Text size={13} weight="bold">مرفقات الطلب</Text>
          {item.attachmentIds.map((attachmentId, index) => (
            <Pressable key={attachmentId} onPress={async () => {
              try {
                const result = await api.uploads.download(attachmentId);
                await openFileInApp(result.downloadUrl);
              } catch (caught) {
                setError(caught instanceof ApiError ? caught.message : "تعذر تنزيل المرفق.");
              }
            }}>
              <Text size={12} color={colors.navy}>فتح المستند {index + 1} بأمان ←</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      <Field label="أتعابك بالجنيه المصري" placeholder="من 100 إلى 5000" value={price} onChangeText={setPrice} keyboardType="number-pad" />
      {error ? <ErrorNotice message={error} /> : null}
      <Button title="قبول وإرسال عرض السعر" loading={loading} onPress={accept} />
    </Card>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  attachments: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.sm, gap: 7 },
});
