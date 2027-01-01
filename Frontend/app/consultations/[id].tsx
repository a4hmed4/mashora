import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import * as DocumentPicker from "expo-document-picker";
import { useCallback, useEffect, useState } from "react";
import { Alert, Image, Platform, Pressable, StyleSheet, View } from "react-native";
import { useAuth } from "@/auth/AuthProvider";
import { API_BASE_URL, api, ApiError, connectNegotiation, getLocalFileSize, uploadFile } from "@/api/client";
import { BackButton, Button, Card, ErrorNotice, Field, Screen, specialtyLabel, StatusPill, Text, TopBar } from "@/components/ui";
import { consultationNumber, formatDate, formatDateTime, formatEGP } from "@/format";
import type { Consultation, ConsultationOffer, PaymentMethod, PaymentState } from "@/types/api";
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
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentDetails, setPaymentDetails] = useState("");
  const [proofAttachment, setProofAttachment] = useState<{ id: number; name: string } | null>(null);
  const [recipientPaymentDetails, setRecipientPaymentDetails] = useState<{ method: "WALLET" | "BANK" | "CARD"; accountName: string; accountNumber: string; bankName: string; iban: string; cardNumber: string; cardExpiry: string } | null>(null);
  const [price, setPrice] = useState("");
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState("");
  const [officeComment, setOfficeComment] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);
  const [revisionTitle, setRevisionTitle] = useState("");
  const [revisionDescription, setRevisionDescription] = useState("");
  const [offers, setOffers] = useState<ConsultationOffer[]>([]);
  const [budget, setBudget] = useState("");
  const [negotiationOnline, setNegotiationOnline] = useState(false);

  const load = useCallback(async () => {
    if (!id) return;
    setError("");
    try {
      const item = await api.consultations.detail(id);
      setConsultation(item);
      setOffers(await api.consultations.offers(id).catch(() => []));
      setBudget(String(item.clientBudget ?? ""));
      setRevisionTitle(item.title);
      setRevisionDescription(item.description);
      if (item.lawyerProfileImageId) {
        const photo = await api.uploads.download(item.lawyerProfileImageId).catch(() => null);
        setLawyerPhotoUrl(photo?.downloadUrl ?? "");
      } else setLawyerPhotoUrl("");
      if (["LOCKED", "AWAITING_PAYMENT", "ACTIVE", "COMPLETED", "EXPIRED", "CANCELLED"].includes(item.status)) {
        const payment = await api.payments.status(id).catch(() => null);
        if (payment) { setPaymentStatus(payment.status); setRecipientPaymentDetails(payment.recipientPaymentDetails ?? null); }
      }
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "تعذر تحميل تفاصيل الاستشارة.");
    }
  }, [id]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  useEffect(() => {
    if (!id || !consultation || consultation.status !== "AVAILABLE" || !user?.isVerified || !["CLIENT", "LAWYER"].includes(user.role)) return;
    let socket: WebSocket | null = null;
    let active = true;
    void connectNegotiation(id, (frame) => {
      if (!active) return;
      if (frame.type === "socket:open") setNegotiationOnline(true);
      if (frame.type === "socket:close") setNegotiationOnline(false);
      if (frame.type !== "negotiation:event" || !frame.data || typeof frame.data !== "object") return;
      const data = frame.data as { event?: string; id?: number; offerId?: number; amount?: number; status?: ConsultationOffer["status"] } & Partial<ConsultationOffer>;
      if (data.event === "offer.created" && data.id) setOffers((current) => current.some((item) => item.id === data.id) ? current : [...current, data as ConsultationOffer]);
      if (data.event === "budget.updated" && typeof data.amount === "number") { setBudget(String(data.amount)); setConsultation((current) => current ? { ...current, clientBudget: data.amount } : current); }
      if (data.event === "offer.rejected" && data.offerId) setOffers((current) => current.map((item) => item.id === data.offerId ? { ...item, status: "REJECTED" } : item));
      if (data.event === "offer.accepted") void load();
    }).then((value) => { socket = value; }).catch(() => setNegotiationOnline(false));
    return () => { active = false; setNegotiationOnline(false); socket?.close(); };
  }, [consultation?.status, id, load, user?.isVerified, user?.role]);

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

  const updateBudget = async () => {
    const amount = Number(budget.replace(/[^\d]/g, ""));
    if (!Number.isInteger(amount) || amount < 100 || amount > 5000) { setError("حدد ميزانية بين 100 و5000 جنيه."); return; }
    await run(() => api.consultations.updateBudget(id, amount), "تم تحديث ميزانية الاستشارة وإبلاغ المحامين.");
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
        if ((process.env.EXPO_PUBLIC_ENABLE_MOCK_PAY === "true" || result.checkoutUrl.includes("/dev/mock-pay/")) && result.providerRef) {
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

  const choosePaymentProof = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({ type: "*/*", copyToCacheDirectory: true, multiple: false });
      if (result.canceled || !result.assets[0]) return;
      const file = result.assets[0];
      const size = await getLocalFileSize(file.uri, file.size);
      if (!size || size > 100 * 1024 * 1024) { setError("حجم إثبات الدفع يجب ألا يتجاوز 100 ميجابايت."); return; }
      setBusy(true); setError("");
      const mimeType = file.mimeType || "application/octet-stream";
      try {
        const presigned = await api.uploads.presign({ kind: "DOCUMENT", fileName: file.name, mimeType, sizeBytes: size });
        await uploadFile(file.uri, presigned.uploadUrl, mimeType, file.file);
        await api.uploads.confirm(presigned.attachmentId);
        setProofAttachment({ id: presigned.attachmentId, name: file.name });
      } catch {
        const direct = await api.uploads.directUpload(file.uri, file.name, mimeType);
        setProofAttachment({ id: direct.attachmentId, name: file.name });
      }
    } catch (caught) { setError(caught instanceof ApiError ? caught.message : "تعذر رفع إثبات الدفع."); }
    finally { setBusy(false); }
  };

  const submitPaymentProof = async () => {
    const amount = Number(paymentAmount.replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit))).replace(/[^\d]/g, ""));
    if (!consultation || amount !== consultation.price) { setError("أكد إدخال نفس مبلغ العرض الظاهر بالأعلى."); return; }
    if (paymentDetails.trim().length < 3) { setError("أدخل بيانات التحويل أو رقم العملية."); return; }
    if (!proofAttachment) { setError("ارفع صورة أو ملف إثبات التحويل أولاً."); return; }
    await run(() => api.payments.submitProof(id, { method: selectedMethod, amount, paymentDetails: paymentDetails.trim(), proofAttachmentId: proofAttachment.id }), "تم إرسال إثبات الدفع للمراجعة.");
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

  const cancel = () => Alert.alert("سبب إلغاء الاستشارة", "اختر سبب الإلغاء", [
    { text: "رجوع", style: "cancel" },
    { text: "لم أعد أحتاجها", style: "destructive", onPress: () => void run(() => api.consultations.cancel(id, "لم أعد أحتاج الاستشارة"), "تم إلغاء الاستشارة.") },
    { text: "أريد تعديل الطلب", style: "destructive", onPress: () => void run(() => api.consultations.cancel(id, "أريد تعديل بيانات الطلب"), "تم إلغاء الاستشارة.") },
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
      {consultation.revisionRequested ? <Card style={{ borderColor: colors.orange, backgroundColor: "#FFF8EC" }}><Text color={colors.orange} weight="bold">تعديل مطلوب من الإدارة</Text><Text size={12}>{consultation.revisionReason}</Text></Card> : null}
      {consultation.revisionRequested && user?.role === "CLIENT" ? <Card><Text weight="bold">استكمال التعديل المطلوب</Text><Field label="عنوان الاستشارة" value={revisionTitle} onChangeText={setRevisionTitle} /><Field label="وصف الاستشارة" value={revisionDescription} onChangeText={setRevisionDescription} multiline /><Button title="إرسال التعديل للإدارة" loading={busy} onPress={() => void run(() => api.consultations.updateRevision(id, { title: revisionTitle.trim(), description: revisionDescription.trim() }), "تم إرسال التعديل للمراجعة.")} /></Card> : null}

      {consultation.status === "AVAILABLE" ? <Card style={styles.negotiationCard}>
        <Text size={16} weight="bold">عروض المحامين</Text>
        <Text size={12} color={colors.muted}>تفاوض مباشر مثل inDrive: عدّل ميزانيتك، راجع العروض، واقبل أو ارفض حتى تصل للسعر المناسب.</Text>
        <View style={styles.liveRow}><View style={[styles.liveDot, { backgroundColor: negotiationOnline ? colors.green : colors.muted }]} /><Text size={12} color={negotiationOnline ? colors.green : colors.muted}>{negotiationOnline ? "التفاوض مباشر الآن" : "جاري الاتصال بالتفاوض"}</Text></View>
        {user?.role === "CLIENT" ? <View style={styles.budgetBox}><Text size={13} weight="bold">ميزانيتك الحالية</Text><View style={styles.budgetRow}><Field label="المبلغ بالجنيه" value={budget} onChangeText={setBudget} keyboardType="number-pad" /><Button title="تحديث" loading={busy} onPress={() => void updateBudget()} /></View></View> : null}
        {!offers.length ? <Text size={13} color={colors.muted}>لم تصل عروض بعد، سيظهر أي عرض جديد هنا فورًا.</Text> : null}
        {offers.map((offer) => <View key={offer.id} style={styles.offerRow}>
          <View style={{ flex: 1 }}><Text weight="bold">{offer.lawyerName}</Text><Text size={15} color={colors.navy} weight="bold">{formatEGP(offer.amount)}</Text>{offer.message ? <Text size={12} color={colors.muted}>{offer.message}</Text> : null}<Text size={11} color={offer.status === "REJECTED" ? colors.red : colors.muted}>{offer.status === "REJECTED" ? "تم رفض العرض" : "عرض قابل للتفاوض"}</Text></View>
          {user?.role === "CLIENT" && offer.status === "PROPOSED" ? <View style={styles.offerActions}><Button title="قبول" loading={busy} onPress={() => void run(() => api.consultations.acceptOffer(id, offer.id), "تم قبول العرض. يمكنك إتمام الدفع الآن.")} /><Button title="رفض" variant="outline" disabled={busy} onPress={() => void run(() => api.consultations.rejectOffer(id, offer.id), "تم رفض العرض.")} /></View> : null}
        </View>)}
      </Card> : null}

      {error ? <ErrorNotice message={error} /> : null}
      {notice ? <Card style={styles.notice}><Text color={colors.green} weight="bold">{notice}</Text></Card> : null}

      {isLawyer && consultation.status === "AVAILABLE" ? (
        <Card>
          <Text size={16} weight="bold">إرسال عرض سعر</Text>
          <Text color={colors.muted}>اقترح أتعابك بين 100 و5000 جنيه، ويمكن للعميل قبولها أو التفاوض عليها.</Text>
          <Field label="قيمة الأتعاب بالجنيه" placeholder="مثال: 1200" keyboardType="number-pad" value={price} onChangeText={setPrice} />
          <Button title="إرسال العرض" loading={busy} onPress={accept} />
        </Card>
      ) : null}

      {user?.role === "CLIENT" && ["LOCKED", "AWAITING_PAYMENT"].includes(consultation.status) ? (
        <Card>
          <Text size={16} weight="bold">تأكيد الدفع داخل التطبيق</Text>
          <Text size={12} color={colors.muted}>استخدم الدفع الإلكتروني ليؤكد الخادم وصول المبلغ تلقائيًا ويبدأ الاستشارة فورًا. إثبات التحويل اليدوي يظل للمراجعة الإدارية.</Text>
          {recipientPaymentDetails ? <Card style={{ backgroundColor: colors.goldSoft }}><Text weight="bold">بيانات المستفيد</Text><Text size={12}>الاسم: {recipientPaymentDetails.accountName}</Text>{recipientPaymentDetails.method === "WALLET" ? <Text size={12}>رقم هاتف المحفظة: {recipientPaymentDetails.accountNumber}</Text> : null}{recipientPaymentDetails.method === "BANK" ? <><Text size={12}>رقم الحساب: {recipientPaymentDetails.accountNumber}</Text>{recipientPaymentDetails.bankName ? <Text size={12}>البنك: {recipientPaymentDetails.bankName}</Text> : null}{recipientPaymentDetails.iban ? <Text size={12}>IBAN: {recipientPaymentDetails.iban}</Text> : null}</> : null}{recipientPaymentDetails.method === "CARD" ? <><Text size={12}>رقم الفيزا: {recipientPaymentDetails.cardNumber}</Text>{recipientPaymentDetails.cardExpiry ? <Text size={12}>تاريخ الانتهاء: {recipientPaymentDetails.cardExpiry}</Text> : null}</> : null}</Card> : <Text size={12} color={colors.orange}>لم يضف مقدم الخدمة بيانات تحويل معتمدة بعد.</Text>}
          <Button title="الدفع الإلكتروني والتحقق التلقائي" loading={busy} onPress={() => void startPayment()} />
          {methods.map((method) => (
            <Pressable key={method.value} onPress={() => setSelectedMethod(method.value)} style={[styles.method, selectedMethod === method.value && styles.selectedMethod]}>
              <View style={[styles.radio, selectedMethod === method.value && styles.radioSelected]} />
              <View style={{ flex: 1 }}>
                <Text weight="bold">{method.label}</Text>
                <Text size={12} color={colors.muted}>{method.hint}</Text>
              </View>
            </Pressable>
          ))}
          <Field label={`تأكيد مبلغ العرض (${formatEGP(consultation.price)})`} value={paymentAmount} onChangeText={setPaymentAmount} keyboardType="number-pad" placeholder={String(consultation.price ?? "")} />
          <Field label="بيانات التحويل / رقم العملية" value={paymentDetails} onChangeText={setPaymentDetails} multiline placeholder="اكتب اسم المحول ورقم العملية أو بيانات التحويل" />
          <Button title={proofAttachment ? `تم اختيار: ${proofAttachment.name}` : "رفع إثبات التحويل"} variant="outline" loading={busy} onPress={() => void choosePaymentProof()} />
          <Button
            title={paymentStatus === "PENDING" ? "الإثبات قيد المراجعة" : "إرسال إثبات الدفع للمراجعة"}
            loading={busy}
            disabled={paymentStatus === "PENDING"}
            onPress={() => void submitPaymentProof()}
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
  offerRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border, paddingVertical: spacing.sm },
  negotiationCard: { borderColor: colors.gold, borderWidth: 1.5 },
  liveRow: { flexDirection: "row", alignItems: "center", gap: 6, marginVertical: spacing.sm },
  liveDot: { width: 8, height: 8, borderRadius: 4 },
  budgetBox: { backgroundColor: colors.goldSoft, borderRadius: radii.md, padding: spacing.sm, marginVertical: spacing.sm },
  budgetRow: { flexDirection: "row", alignItems: "flex-end", gap: spacing.sm },
  offerActions: { width: 92, gap: spacing.xs },
  method: { flexDirection: "row", alignItems: "center", gap: 12, borderWidth: 1, borderColor: colors.border, borderRadius: radii.sm, padding: spacing.md },
  selectedMethod: { backgroundColor: colors.goldSoft, borderColor: colors.gold },
  radio: { width: 18, height: 18, borderWidth: 1.5, borderColor: colors.muted, borderRadius: 9 },
  radioSelected: { borderWidth: 6, borderColor: colors.navy },
  stars: { flexDirection: "row", gap: 9, alignSelf: "flex-start" },
  star: { width: 38, height: 38, backgroundColor: colors.canvas, borderRadius: radii.sm, alignItems: "center", justifyContent: "center" },
  activeStar: { backgroundColor: colors.goldSoft },
  notice: { borderColor: "#D0E8D8", backgroundColor: colors.greenSoft },
});
