import type { PropsWithChildren, ReactNode } from "react";
import { router, type Href } from "expo-router";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text as NativeText,
  TextInput,
  type TextInputProps,
  type StyleProp,
  type TextStyle,
  View,
  type ViewStyle,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { ConsultationStatus, Specialty } from "@/types/api";
import { colors, radii, spacing } from "@/theme";
import { useAuth } from "@/auth/AuthProvider";

type TextProps = PropsWithChildren<{
  size?: number;
  weight?: "regular" | "medium" | "bold";
  color?: string;
  style?: StyleProp<TextStyle>;
  numberOfLines?: number;
}>;

export function Text({
  children,
  size = 15,
  weight = "regular",
  color = colors.ink,
  style,
  numberOfLines,
}: TextProps) {
  return (
    <NativeText
      numberOfLines={numberOfLines}
      style={[
        styles.text,
        { fontSize: size, color, fontWeight: weight === "regular" ? "400" : weight === "medium" ? "500" : "700" },
        style,
      ]}
    >
      {children}
    </NativeText>
  );
}

export function Screen({
  children,
  scroll = true,
  contentStyle,
}: PropsWithChildren<{ scroll?: boolean; contentStyle?: ViewStyle }>) {
  return (
    <SafeAreaView style={styles.safeArea} edges={["top", "right", "bottom", "left"]}>
      {scroll ? (
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={[styles.screenContent, contentStyle]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {children}
        </ScrollView>
      ) : (
        <View style={[styles.screenContent, styles.fill, contentStyle]}>{children}</View>
      )}
    </SafeAreaView>
  );
}

export function TopBar({
  title,
  subtitle,
  trailing,
}: {
  title: string;
  subtitle?: string;
  trailing?: ReactNode;
}) {
  return (
    <View style={styles.topBar}>
      <View style={styles.topBarCopy}>
        <Text size={23} weight="bold">{title}</Text>
        {subtitle ? <Text size={13} color={colors.muted}>{subtitle}</Text> : null}
      </View>
      {trailing}
    </View>
  );
}

export function BackButton({
  fallback,
  label = "رجوع",
}: {
  fallback: Href;
  label?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint="العودة إلى الصفحة السابقة"
      hitSlop={8}
      onPress={() => (router.canGoBack() ? router.back() : router.replace(fallback))}
      style={({ pressed }) => [styles.backButton, pressed && styles.backButtonPressed]}
    >
      <Text size={18} weight="bold" color={colors.navy}>›</Text>
      <Text size={13} weight="bold" color={colors.navy}>{label}</Text>
    </Pressable>
  );
}

export function Card({
  children,
  style,
}: PropsWithChildren<{ style?: ViewStyle }>) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function Button({
  title,
  onPress,
  variant = "primary",
  disabled = false,
  loading = false,
  style,
}: {
  title: string;
  onPress: () => void;
  variant?: "primary" | "secondary" | "outline" | "danger";
  disabled?: boolean;
  loading?: boolean;
  style?: ViewStyle;
}) {
  const buttonColor =
    variant === "primary"
      ? colors.navy
      : variant === "danger"
        ? colors.red
        : variant === "secondary"
          ? colors.goldSoft
          : colors.surface;
  const textColor = variant === "secondary" ? colors.navy : variant === "outline" ? colors.navy : colors.surface;
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: buttonColor, opacity: disabled ? 0.52 : pressed ? 0.86 : 1 },
        variant === "outline" && styles.outlineButton,
        style,
      ]}
    >
      {loading ? <ActivityIndicator color={textColor} /> : <Text color={textColor} weight="bold">{title}</Text>}
    </Pressable>
  );
}

export function Field({
  label,
  error,
  multiline,
  ...props
}: TextInputProps & { label: string; error?: string }) {
  const { notifyActivity } = useAuth();
  return (
    <View style={styles.fieldWrap}>
      <Text size={14} weight="medium" style={styles.fieldLabel}>{label}</Text>
      <TextInput
        placeholderTextColor="#9BA5B3"
        selectionColor={colors.navy}
        textAlign="right"
        multiline={multiline}
        onFocus={(event) => { notifyActivity(); props.onFocus?.(event); }}
        onChangeText={(value) => { notifyActivity(); props.onChangeText?.(value); }}
        style={[styles.input, multiline && styles.multiline, props.editable === false && styles.disabledInput]}
        {...props}
      />
      {error ? <Text size={12} color={colors.red}>{error}</Text> : null}
    </View>
  );
}

export function StatusPill({ status }: { status: ConsultationStatus }) {
  const statusStyle: Record<ConsultationStatus, { label: string; foreground: string; background: string }> = {
    AVAILABLE: { label: "متاحة", foreground: colors.blue, background: colors.blueSoft },
    LOCKED: { label: "محجوزة", foreground: colors.orange, background: colors.orangeSoft },
    AWAITING_PAYMENT: { label: "بانتظار الدفع", foreground: colors.orange, background: colors.orangeSoft },
    ACTIVE: { label: "نشطة", foreground: colors.green, background: colors.greenSoft },
    COMPLETED: { label: "مكتملة", foreground: colors.muted, background: "#EEF1F4" },
    EXPIRED: { label: "منتهية", foreground: colors.red, background: colors.redSoft },
    CANCELLED: { label: "ملغاة", foreground: colors.muted, background: "#EEF1F4" },
  };
  const value = statusStyle[status];
  return (
    <View style={[styles.pill, { backgroundColor: value.background }]}>
      <View style={[styles.pillDot, { backgroundColor: value.foreground }]} />
      <Text size={12} weight="bold" color={value.foreground}>{value.label}</Text>
    </View>
  );
}

export const specialtyLabels: Record<Specialty, string> = {
  CRIMINAL: "الجنائي",
  CIVIL: "المدني",
  FAMILY: "الأحوال الشخصية",
  COMMERCIAL: "الشركات والتجاري",
  REAL_ESTATE: "العقاري",
  LABOR: "العمالي",
};

export function ErrorNotice({ message }: { message: string }) {
  return (
    <View style={styles.errorBox}>
      <Text color={colors.red} size={13}>{message}</Text>
    </View>
  );
}

export function EmptyState({ title, hint }: { title: string; hint?: string }) {
  return (
    <Card style={styles.empty}>
      <View style={styles.emptyMark}><Text size={24} color={colors.navy}>م</Text></View>
      <Text size={16} weight="bold">{title}</Text>
      {hint ? <Text color={colors.muted} style={styles.centerText}>{hint}</Text> : null}
    </Card>
  );
}

export function specialtyLabel(specialty: Specialty): string {
  return specialtyLabels[specialty] ?? specialty;
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.canvas },
  scroll: { flex: 1 },
  screenContent: { paddingHorizontal: spacing.md, paddingTop: spacing.md, paddingBottom: 44, gap: spacing.md },
  fill: { flex: 1 },
  text: { textAlign: "right", writingDirection: "rtl", includeFontPadding: false, lineHeight: 23 },
  topBar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.md, paddingVertical: spacing.xs },
  topBarCopy: { alignItems: "flex-start", gap: 2 },
  backButton: { minHeight: 40, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4, paddingHorizontal: 10, borderWidth: 1, borderColor: colors.border, borderRadius: radii.sm, backgroundColor: colors.surface },
  backButtonPressed: { opacity: 0.72 },
  card: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radii.md, padding: spacing.md, gap: spacing.sm, shadowColor: colors.shadow, shadowOpacity: 0.035, shadowRadius: 12, shadowOffset: { width: 0, height: 3 }, elevation: 1 },
  button: { minHeight: 50, borderRadius: radii.sm, paddingHorizontal: spacing.lg, paddingVertical: 12, alignItems: "center", justifyContent: "center" },
  outlineButton: { borderColor: colors.border, borderWidth: 1 },
  fieldWrap: { gap: spacing.xs },
  fieldLabel: { alignSelf: "flex-start" },
  input: { minHeight: 52, borderRadius: radii.sm, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, color: colors.ink, paddingHorizontal: spacing.md, paddingVertical: 12, fontSize: 15, writingDirection: "rtl" },
  multiline: { minHeight: 132, textAlignVertical: "top" },
  disabledInput: { backgroundColor: colors.canvas },
  pill: { alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 6, borderRadius: radii.pill, paddingHorizontal: 11, paddingVertical: 5 },
  pillDot: { width: 6, height: 6, borderRadius: radii.pill },
  errorBox: { backgroundColor: colors.redSoft, borderRadius: radii.sm, padding: spacing.md, borderWidth: 1, borderColor: "#F2D4D4" },
  empty: { alignItems: "center", paddingVertical: spacing.xl },
  emptyMark: { width: 54, height: 54, borderRadius: 18, backgroundColor: colors.goldSoft, alignItems: "center", justifyContent: "center" },
  centerText: { textAlign: "center" },
});
