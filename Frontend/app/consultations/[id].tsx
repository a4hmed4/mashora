import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Alert, Image, Platform, Pressable, StyleSheet, View } from "react-native";
import { useAuth } from "@/auth/AuthProvider";
import { API_BASE_URL, api, ApiError } from "@/api/client";
import { BackButton, Button, Card, ErrorNotice, Field, Screen, specialtyLabel, StatusPill, Text, TopBar } from "@/components/ui";
import { consultationNumber, formatDate, formatDateTime, formatEGP } from "@/format";
import type { Consultation, PaymentMethod, PaymentState } from "@/types/api";
import { colors, radii, spacing } from "@/theme";
import { openFileInApp } from "@/files/openInApp";

const methods: { value: PaymentMethod; label: string; hint: string }[] = [
  { value: "CARD", label: "بطاقة بنكية", hint: "دفع إلكتروني آمن" },
  { value: "WALLET", label: "محفظة إلكترونية", hint: "فودافون كاش أو غيرها" },
  { value: "FAWRY", label: "فوري", hint: "الدفع برقم مرجعي" },
];

const paymentLabels: Record<PaymentState, string> = {
  NONE: "لم يبدأ الدفع",
  PENDING: "عملية الدفع قيد الانتظار",
  PAID: "تم تأكيد الدفع",
  FAILED: "لم تكتمل عملية الدفع",
  REFUNDED: "تم رد المبلغ",
};

export default function ConsultationDetailScreen() {
  const params = useLocalSearchParams<{ id: string }>();
  const id = Array.isArray(params.id) ? params.id[0] : params.id;
  const { user } = useAuth();
  const [consultation, setConsultation] = useState<Consultation | null>(null);
  const [lawyerPhotoUrl, setLawyerPhotoUrl] = useState("");
  const [paymentStatus, setPaymentStatus] = useState<PaymentState>("NONE");
  const [selectedMethod, setSelectedMethod] = useState<PaymentMethod>("CARD");
  const [price, setPrice] = useState("");
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState("");
  const [officeComment, setOfficeComment] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);

  const load = useCallback(async () => {
    if (!id) return;
    setError("");
    try {
      const item = await api.consultations.detail(id);
      setConsultation(item);
      if (item.lawyerProfileImageId) {
        const photo = await api.uploads.download(item.lawyerProfileImageId).catch(() => null);
        setLawyerPhotoUrl(photo?.downloadUrl ?? "");
      } else setLawyerPhotoUrl("");
      if (["LOCKED", "AWAITING_PAYMENT", "ACTIVE", "COMPLETED", "EXPIRED", "CANCELLED"].includes(item.status)) {
        const payment = await api.payments.status(id).catch(() => null);
        if (payment) setPaymentStatus(payment.status);
      }
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "تعذر تحميل تفاصيل الاستشارة.");
    }
  }, [id]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  useEffect(() => {
    const deadline = consultation?.paymentDeadline ? new Date(consultation.paymentDeadline).getTime() : null;
    if (!deadline || !["LOCKED", "AWAITING_PAYMENT"].includes(consultation?.status ?? "")) {
      setRemainingSeconds(null);
      return;
    }
    const update = () => setRemainingSeconds(Math.max(0, Math.floor((deadline - Date.now()) / 1000)));
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [consultation?.paymentDeadline, consultation?.status]);

  useEffect(() => {
    if (paymentStatus !== "PENDING" || consultation?.status !== "AWAITING_PAYMENT") return;
    const poll = async () => {
      try {
        const result = await api.payments.status(id);
        setPaymentStatus(result.status);
        if (result.consultationStatus !== consultation.status) await load();
      } catch {
        // Keep the current screen state; the user can still check manually.
      }
    };
    const timer = setInterval(() => { void poll(); }, 8000);
    return () => clearInterval(timer);
  }, [consultation?.status, id, load, paymentStatus]);

  const run = async (action: () => Promise<unknown>, message: string) => {
    if (!user?.isVerified) { router.push("/account/verification"); return; }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
      setNotice(message);
      await load();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "تعذر تنفيذ الإجراء الآن.");
    } finally {
      setBusy(false);
    }
  };

  const accept = async () => {
    const amount = Number(price.replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit))).replace(/[^\d]/g, ""));
    if (!Number.isInteger(amount) || amount < 100 || amount > 5000) {
      setError("حدد أتعاباً من 100 إلى 5000 جنيه.");
      return;
    }
    await run(async () => api.consultations.accept(id, amount), "تم قبول الاستشارة وإرسال عرض السعر.");
  };

  const startPayment = async () => {
    if (!user?.isVerified) { router.push("/account/verification"); return; }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await api.payments.start(id, selectedMethod);
      if (result.fawryReference) {
        setNotice(`رقم فوري: ${result.fawryReference}`);
      } else if (result.checkoutUrl) {
        if (process.env.EXPO_PUBLIC_ENABLE_MOCK_PAY === "true" && result.providerRef) {
          await api.payments.mockPay(result.providerRef);
          setNotice("تمت محاكاة الدفع التجريبي بنجاح.");
        } else {
          const url = result.checkoutUrl.startsWith("http")
            ? result.checkoutUrl
            : `${API_BASE_URL.replace(/\/api\/v1$/, "")}${result.checkoutUrl}`;
          await openFileInApp(url);
          setNotice("تم فتح بوابة الدفع الآمنة. عد إلى هنا بعد إتمام الدفع.");
        }
      }
      const status = await api.payments.status(id);
      setPaymentStatus(status.status);
      await load();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "تعذر بدء عملية الدفع.");
    } finally {
      setBusy(false);
    }
  };

  const checkPayment = async () => {
    setBusy(true);
    setError("");
    try {
      const result = await api.payments.status(id);
      setPaymentStatus(result.status);
      setNotice(paymentLabels[result.status]);
      await load();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "تعذر التحقق من حالة الدفع.");
    } finally {
      setBusy(false);
    }
  };

  const cancel = () => Alert.alert("إلغاء الاستشارة", "هل تريد إلغاء هذا الطلب؟", [
    { text: "رجوع", style: "cancel" },
    { text: "إلغاء الطلب", style: "destructive", onPress: () => void run(() => api.consultations.cancel(id), "تم إلغاء الاستشارة.") },
  ]);

  const deleteConfirmed = () => {
    if (!user?.isVerified) { router.push("/account/verification"); return; }
    setBusy(true);
    setError("");
    void api.consultations.delete(id)
      .then(() => router.replace("/(tabs)/consultations"))
      .catch((caught: unknown) => setError(caught instanceof ApiError ? caught.message : "تعذر حذف الاستشارة."))
      .finally(() => setBusy(false));
  };

  const permanentlyDelete = () => {
    const confirmation = isLawyer
      ? "ستختفي الاستشارة من قائمتك فقط، وستظل ظاهرة للعميل بكل رسائلها وبياناتها."
      : "سيتم حذف الاستشارة ورسائلها ومرفقاتها وسجلاتها نهائيًا من قاعدة البيانات، ولن يستطيع المحامي الوصول إليها. لا يمكن التراجع عن هذا الإجراء.";
    if (Platform.OS === "web") {
      if (typeof window !== "undefined" && window.confirm(confirmation)) deleteConfirmed();
      return;
    }
    Alert.alert(
    isLawyer ? "إخفاء الاستشارة من قائمتك" : "حذف الاستشارة نهائيًا",
    confirmation,
    [
      { text: "رجوع", style: "cancel" },
      {
        text: isLawyer ? "إخفاء من قائمتي" : "حذف نهائيًا",
        style: "destructive",
        onPress: deleteConfirmed,
      },
    ],
    );
  };

  const submitRating = () => run(
    () => api.consultations.rate(
      id,
      rating,
      comment.trim(),
      undefined,
      consultation?.lawyerOfficeName ? officeComment.trim() : undefined,
    ),
    "شكراً لك، تم تسجيل تقييمك للمحامي والمكتب.",
  );
  const isLawyer = user?.role === "LAWYER";
  const canDelete = user?.role === "CLIENT" || (isLawyer && Boolean(consultation?.lawyerName));
  const lawyerIdentity = consultation?.lawyerName
    ? [
        `${consultation.lawyerName}${consultation.lawyerVerified ? " · ✓ موثّق" : ""}`,
        consultation.lawyerOfficeName ? `مكتب ${consultation.lawyerOfficeName}` : consultation.lawyerFreelance ? "محامٍ حر" : "",
      ].filter(Boolean).join(" · ")
    : "بانتظار قبول محامٍ";
  if (!consultation) {
    return (
      <Screen>
        <TopBar title="تفاصيل الاستشارة" />
        {error ? <ErrorNotice message={error} /> : <Text color={colors.muted}>جارٍ تحميل التفاصيل…</Text>}
      </Screen>
    );
  }

  return (
    <Screen>
      <TopBar title="تفاصيل الاستشارة" subtitle={consultationNumber(consultation.publicNumber)} trailing={<BackButton fallback={isLawyer ? "/lawyer/feed" : "/(tabs)/consultations"} />} />
      <Card style={styles.summaryCard}>
        <View style={styles.topline}>
          <Text color={colors.gold} size={13} weight="bold">{specialtyLabel(consultation.specialty)}</Text>
          <StatusPill status={consultation.status} />
        </View>
        <Text size={21} weight="bold">{consultation.title}</Text>
        <Text size={13} color={colors.muted}>أُرسلت في {formatDateTime(consultation.createdAt)}</Text>
        <View style={styles.divider} />
        <Text size={15}>{consultation.description}</Text>
        {consultation.attachmentIds?.length ? (
          <View style={styles.attachmentList}>
            <Text size={13} weight="bold">المستندات المرفقة</Text>
            {consultation.attachmentIds.map((attachmentId, index) => (
              <Pressable key={attachmentId} onPress={() => void openAttachment(attachmentId)}>
                <Text size={13} color={colors.navy}>📎 مستند {index + 1} · تنزيل آمن</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
      </Card>

      <Card>
        <Text size={16} weight="bold">تفاصيل العرض</Text>
        {lawyerPhotoUrl ? <Image source={{ uri: lawyerPhotoUrl }} style={styles.lawyerPhoto} /> : null}
        <InfoRow label="المحامي" value={lawyerIdentity} />
        {consultation.lawyerRatingAvg != null ? <InfoRow label="تقييم المحامي" value={`★ ${Number(consultation.lawyerRatingAvg).toFixed(1)} / 5`} /> : null}
        <InfoRow label="الأتعاب" value={formatEGP(consultation.price)} />
        <InfoRow label="آخر موعد للدفع" value={formatDateTime(consultation.paymentDeadline)} />
        {remainingSeconds != null ? <InfoRow label="الوقت المتبقي للدفع" value={formatCountdown(remainingSeconds)} /> : null}
        {consultation.paidAt ? <InfoRow label="تأكيد الدفع" value={formatDateTime(consultation.paidAt)} /> : null}
        <InfoRow label="حالة الدفع" value={paymentLabels[paymentStatus]} />
      </Card>

      {error ? <ErrorNotice message={error} /> : null}
      {notice ? <Card style={styles.notice}><Text color={colors.green} weight="bold">{notice}</Text></Card> : null}

      {isLawyer && consultation.status === "AVAILABLE" ? (
        <Card>
          <Text size={16} weight="bold">قبول الاستشارة</Text>
          <Text color={colors.muted}>حدد أتعابك بالجنيه المصري بين 100 و5000 جنيه.</Text>
          <Field label="قيمة الأتعاب بالجنيه" placeholder="مثال: 1200" keyboardType="number-pad" value={price} onChangeText={setPrice} />
          <Button title="إرسال عرض السعر وقبول الطلب" loading={busy} onPress={accept} />
        </Card>
      ) : null}

      {!isLawyer && ["LOCKED", "AWAITING_PAYMENT"].includes(consultation.status) ? (
        <Card>
          <Text size={16} weight="bold">اختر طريقة الدفع</Text>
          {methods.map((method) => (
            <Pressable key={method.value} onPress={() => setSelectedMethod(method.value)} style={[styles.method, selectedMethod === method.value && styles.selectedMethod]}>
              <View style={[styles.radio, selectedMethod === method.value && styles.radioSelected]} />
              <View style={{ flex: 1 }}>
                <Text weight="bold">{method.label}</Text>
                <Text size={12} color={colors.muted}>{method.hint}</Text>
              </View>
            </Pressable>
          ))}
          <Button
            title={paymentStatus === "PENDING" ? "تحقق من حالة الدفع" : "متابعة إلى الدفع"}
            loading={busy}
            onPress={paymentStatus === "PENDING" ? checkPayment : startPayment}
          />
        </Card>
      ) : null}

      {["ACTIVE", "COMPLETED"].includes(consultation.status) ? (
        <Button title={consultation.status === "ACTIVE" ? "فتح المحادثة مع المحامي" : "عرض المحادثة"} onPress={() => router.push({ pathname: "/chat/[id]", params: { id } })} />
      ) : null}
      {isLawyer && consultation.status === "ACTIVE" ? (
        <Button title="إنهاء الاستشارة" variant="secondary" loading={busy} onPress={() => void run(() => api.consultations.complete(id), "تم إكمال الاستشارة.")} />
      ) : null}
      {!isLawyer && consultation.status === "COMPLETED" && consultation.rating ? (
        <Card>
          <Text size={16} weight="bold">تم إرسال تقييمك</Text>
          <Text>تقييم المحامي: {consultation.rating.stars} من 5</Text>
          {consultation.rating.comment ? <Text color={colors.muted}>{consultation.rating.comment}</Text> : null}
          {consultation.rating.officeStars ? <Text>تقييم المكتب: {consultation.rating.officeStars} من 5</Text> : null}
          {consultation.rating.officeComment ? <Text color={colors.muted}>{consultation.rating.officeComment}</Text> : null}
        </Card>
      ) : null}
      {!isLawyer && consultation.status === "COMPLETED" && !consultation.rating ? (
        <Card>
          <Text size={16} weight="bold">قيّم جودة المحامي</Text>
          <Text color={colors.muted}>يساعد تقييمك العملاء الآخرين على اختيار الخدمة المناسبة.</Text>
          <View style={styles.stars}>
            {[1, 2, 3, 4, 5].map((star) => (
              <Pressable key={star} onPress={() => setRating(star)} style={[styles.star, star <= rating && styles.activeStar]}>
                <Text size={18} color={star <= rating ? colors.gold : colors.muted}>★</Text>
              </Pressable>
            ))}
          </View>
          <Field label="تعليق عن جودة المحامي (اختياري)" placeholder="شاركنا رأيك في خبرة المحامي وتعامله" value={comment} onChangeText={setComment} maxLength={1000} />
          {consultation.lawyerOfficeName ? (
            <>
              <Text size={15} weight="bold">تقييم مكتب {consultation.lawyerOfficeName}</Text>
              <Text color={colors.muted}>متوسط المكتب يُحسب من متوسط تقييمات المحامين المنتسبين إليه.</Text>
              <Field label="تعليق عن جودة المكتب (اختياري)" placeholder="شاركنا رأيك في جودة المكتب" value={officeComment} onChangeText={setOfficeComment} maxLength={1000} />
            </>
          ) : null}
          <Button title="إرسال التقييم" loading={busy} onPress={submitRating} />
        </Card>
      ) : null}
      {!isLawyer && ["AVAILABLE", "AWAITING_PAYMENT"].includes(consultation.status) ? (
        <Button title="إلغاء الطلب" variant="outline" onPress={cancel} />
      ) : null}
      {canDelete ? <Button title={isLawyer ? "إزالة من قائمتي" : "حذف الاستشارة نهائيًا"} variant="outline" loading={busy} onPress={permanentlyDelete} /> : null}
    </Screen>
  );
}

async function openAttachment(id: number) {
  try {
    const result = await api.uploads.download(id);
    await openFileInApp(result.downloadUrl);
  } catch {
    Alert.alert("تعذر فتح الملف", "لا يمكن تنزيل هذا المرفق من الحساب الحالي.");
  }
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return <View style={styles.infoRow}><Text size={13} color={colors.muted}>{label}</Text><Text size={13} weight="medium">{value}</Text></View>;
}

function formatCountdown(seconds: number): string {
  if (seconds <= 0) return "انتهت المهلة";
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remaining = seconds % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(remaining).padStart(2, "0")}`;
}

const styles = StyleSheet.create({
  lawyerPhoto: { width: 76, height: 76, borderRadius: 38, alignSelf: "flex-start", borderWidth: 2, borderColor: colors.gold },
  summaryCard: { padding: spacing.lg },
  topline: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  divider: { height: 1, backgroundColor: colors.border, marginVertical: spacing.xs },
  attachmentList: { gap: 8, marginTop: spacing.xs, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.sm },
  infoRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 12, borderBottomWidth: 1, borderBottomColor: colors.border, paddingVertical: 8 },
  method: { flexDirection: "row", alignItems: "center", gap: 12, borderWidth: 1, borderColor: colors.border, borderRadius: radii.sm, padding: spacing.md },
  selectedMethod: { backgroundColor: colors.goldSoft, borderColor: colors.gold },
  radio: { width: 18, height: 18, borderWidth: 1.5, borderColor: colors.muted, borderRadius: 9 },
  radioSelected: { borderWidth: 6, borderColor: colors.navy },
  stars: { flexDirection: "row", gap: 9, alignSelf: "flex-start" },
  star: { width: 38, height: 38, backgroundColor: colors.canvas, borderRadius: radii.sm, alignItems: "center", justifyContent: "center" },
  activeStar: { backgroundColor: colors.goldSoft },
  notice: { borderColor: "#D0E8D8", backgroundColor: colors.greenSoft },
});
