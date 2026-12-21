import * as DocumentPicker from "expo-document-picker";
import { AudioModule, RecordingPresets, setAudioModeAsync, useAudioPlayer, useAudioRecorder, useAudioRecorderState } from "expo-audio";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, View, type ScrollViewInstance } from "react-native";
import { api, ApiError, connectChat, cursorFromNext, uploadFile } from "@/api/client";
import { useAuth } from "@/auth/AuthProvider";
import { BackButton, ErrorNotice, Screen, StatusPill, Text, TopBar } from "@/components/ui";
import { formatDateTime } from "@/format";
import type { Consultation, Message } from "@/types/api";
import { colors, radii, spacing } from "@/theme";
import { openFileInApp } from "@/files/openInApp";

export default function ChatScreen() {
  const params = useLocalSearchParams<{ id: string; actingLawyerId?: string }>();
  const id = Array.isArray(params.id) ? params.id[0] : params.id;
  const actingLawyerId = Array.isArray(params.actingLawyerId) ? params.actingLawyerId[0] : params.actingLawyerId;
  const [consultation, setConsultation] = useState<Consultation | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [socketState, setSocketState] = useState<"connecting" | "connected" | "offline">("connecting");
  const [typing, setTyping] = useState(false);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const socket = useRef<WebSocket | null>(null);
  const scrollRef = useRef<ScrollViewInstance | null>(null);
  const lastTypingAt = useRef(0);
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recorderState = useAudioRecorderState(recorder);
  const audioPlayer = useAudioPlayer(null);
  const { user } = useAuth();

  useEffect(() => {
    let active = true;
    let currentSocket: WebSocket | null = null;
    const start = async () => {
      setLoading(true);
      setError("");
      try {
        const [caseData, page] = await Promise.all([api.consultations.detail(id, actingLawyerId), api.chat.messages(id, undefined, actingLawyerId)]);
        if (!active) return;
        setConsultation(caseData);
        setMessages([...page.results].reverse());
        setNext(page.next);
        currentSocket = await connectChat(id, (frame) => {
          if (!active) return;
          if (frame.type === "message:new" && frame.data) {
            const fresh = frame.data as Message;
            setMessages((existing) => existing.some((item) => item.id === fresh.id) ? existing : [...existing, fresh]);
          }
          if (frame.type === "consultation:status" && frame.data) {
            const data = frame.data as { status?: Consultation["status"] };
            if (data.status) setConsultation((current) => current ? { ...current, status: data.status! } : current);
          }
          if (frame.type === "socket:open") setSocketState("connected");
          if (frame.type === "socket:close") setSocketState("offline");
          if (frame.type === "typing") {
            setTyping(true);
            setTimeout(() => setTyping(false), 1800);
          }
        }, actingLawyerId);
        socket.current = currentSocket;
      } catch (caught) {
        if (active) setError(caught instanceof ApiError ? caught.message : "تعذر فتح المحادثة.");
      } finally {
        if (active) setLoading(false);
      }
    };
    void start();
    return () => {
      active = false;
      currentSocket?.close();
      socket.current = null;
    };
  }, [id, actingLawyerId]);

  const send = async (content: { text?: string; attachmentId?: number }, fromUpload = false) => {
    if (!consultation || consultation.status !== "ACTIVE" || (sending && !fromUpload)) return;
    setSending(true);
    setError("");
    try {
      const sent = await api.chat.send(id, content, actingLawyerId);
      setMessages((existing) => existing.some((item) => item.id === sent.id) ? existing : [...existing, sent]);
      setDraft("");
      requestAnimationFrame(() => scrollRef.current?.scrollToEnd({ animated: true }));
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "تعذر إرسال الرسالة.");
    } finally {
      setSending(false);
    }
  };

  const pickAndSendFile = async () => {
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: ["application/pdf", "image/jpeg", "image/png", "audio/mp4", "audio/aac", "audio/webm", "audio/x-m4a"],
        copyToCacheDirectory: true,
      });
      if (picked.canceled) return;
      const file = picked.assets[0];
      const mimeType = file.mimeType ?? "application/octet-stream";
      const kind = mimeType === "application/pdf" ? "PDF" : mimeType.startsWith("image/") ? "IMAGE" : "VOICE";
      const limit = kind === "VOICE" ? 5 * 1024 * 1024 : 10 * 1024 * 1024;
      if (!file.size || file.size > limit) {
        setError(kind === "VOICE" ? "الحد الأقصى للملاحظة الصوتية 5 ميجابايت." : "الحد الأقصى للمرفق 10 ميجابايت.");
        return;
      }
      setSending(true);
      setError("");
      const presigned = await api.uploads.presign({ kind, fileName: file.name, mimeType, sizeBytes: file.size });
      await uploadFile(file.uri, presigned.uploadUrl, mimeType, file.file);
      await api.uploads.confirm(presigned.attachmentId);
      await send({ attachmentId: presigned.attachmentId }, true);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "تعذر إرفاق الملف.");
    } finally {
      setSending(false);
    }
  };

  const loadOlder = async () => {
    const cursor = cursorFromNext(next);
    if (!cursor) return;
    try {
      const page = await api.chat.messages(id, cursor, actingLawyerId);
      const older = [...page.results].reverse();
      setMessages((current) => [...older.filter((item) => !current.some((existing) => existing.id === item.id)), ...current]);
      setNext(page.next);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "تعذر تحميل الرسائل الأقدم.");
    }
  };

  const sendTyping = () => {
    const now = Date.now();
    if (now - lastTypingAt.current < 1000) return;
    lastTypingAt.current = now;
    if (socket.current?.readyState === WebSocket.OPEN) socket.current.send(JSON.stringify({ type: "typing" }));
  };

  const download = async (attachmentId: number) => {
    try {
      const result = await api.uploads.download(attachmentId, actingLawyerId);
      await openFileInApp(result.downloadUrl);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "تعذر فتح الملف.");
    }
  };

  const toggleRecording = async () => {
    try {
      if (recorderState.isRecording) {
        await recorder.stop();
        const uri = recorder.uri;
        if (!uri) throw new Error("تعذر حفظ الملاحظة الصوتية.");
        const { File } = await import("expo-file-system");
        const file = new File(uri);
        if (file.size > 5 * 1024 * 1024) throw new Error("حجم الملاحظة الصوتية يتجاوز 5 ميجابايت.");
        setSending(true);
        const presigned = await api.uploads.presign({ kind: "VOICE", fileName: "voice-note.m4a", mimeType: "audio/mp4", sizeBytes: file.size });
        await uploadFile(uri, presigned.uploadUrl, "audio/mp4");
        const result = await api.uploads.confirm(presigned.attachmentId);
        if (!result.verified) throw new Error("تعذر التحقق من الملاحظة الصوتية.");
        await send({ attachmentId: result.attachmentId }, true);
      } else {
        const permission = await AudioModule.requestRecordingPermissionsAsync();
        if (!permission.granted) throw new Error("اسمح باستخدام الميكروفون لتسجيل ملاحظة صوتية.");
        await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
        await recorder.prepareToRecordAsync();
        recorder.record();
      }
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : caught instanceof Error ? caught.message : "تعذر تسجيل الصوت.");
    } finally {
      setSending(false);
    }
  };

  const playVoice = async (attachmentId: number) => {
    try {
      const result = await api.uploads.download(attachmentId, actingLawyerId);
      audioPlayer.replace(result.downloadUrl);
      audioPlayer.play();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "تعذر تشغيل الملاحظة الصوتية.");
    }
  };

  return (
    <Screen scroll={false} contentStyle={styles.screen}>
      <TopBar
        title={user?.role === "CLIENT" ? consultation?.lawyerName || "المحادثة القانونية" : consultation?.clientName || "المحادثة القانونية"}
        subtitle={consultation ? `استشارة #${consultation.publicNumber}${consultation.lawyerOfficeName ? ` · مكتب ${consultation.lawyerOfficeName}` : consultation.lawyerFreelance ? " · محامٍ حر" : ""}${consultation.lawyerVerified ? " · ✓ محامٍ موثّق" : ""}${consultation.lawyerRatingAvg != null ? ` · ★ ${Number(consultation.lawyerRatingAvg).toFixed(1)}` : ""}` : "رسائل مشفرة وخاصة"}
        trailing={<BackButton fallback={{ pathname: "/consultations/[id]", params: { id } }} />}
      />
      {consultation ? <View style={styles.chatStatus}><StatusPill status={consultation.status} /><Text size={12} color={socketState === "connected" ? colors.green : colors.muted}>{socketState === "connected" ? "متصل الآن" : "اتصال آمن"}</Text></View> : null}
      {consultation ? (
        <View style={styles.summaryBox}>
          <Pressable onPress={() => setSummaryOpen((open) => !open)} style={styles.summaryHeader}>
            <Text size={13} weight="bold">ملخص الاستشارة · {consultation.clientName || consultation.lawyerName || "مشوري"}</Text>
            <Text size={15} color={colors.navy}>{summaryOpen ? "−" : "+"}</Text>
          </Pressable>
          {summaryOpen ? (
            <View style={styles.summaryContent}>
              <Text weight="bold">{consultation.title}</Text>
              <Text size={12} color={colors.muted}>{consultation.description}</Text>
              {consultation.attachmentIds?.map((attachmentId, index) => (
                <Pressable key={attachmentId} onPress={() => void download(attachmentId)}>
                  <Text size={12} color={colors.navy}>تنزيل المرفق {index + 1} بأمان</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
        </View>
      ) : null}
      {error ? <ErrorNotice message={error} /> : null}
      {loading ? <ActivityIndicator color={colors.navy} style={{ marginTop: spacing.xl }} /> : (
        <ScrollView ref={scrollRef} style={styles.messages} contentContainerStyle={styles.messageList} keyboardShouldPersistTaps="handled">
          {next ? <Pressable style={styles.older} onPress={() => void loadOlder()}><Text color={colors.navy} size={12} weight="bold">تحميل رسائل أقدم</Text></Pressable> : null}
          {!messages.length ? <Text color={colors.muted} style={{ textAlign: "center", marginVertical: 24 }}>ابدأ المحادثة برسالة ترحيب.</Text> : null}
          {typing ? <Text size={12} color={colors.muted}>الطرف الآخر يكتب…</Text> : null}
          {messages.map((message) => {
            const mine = actingLawyerId ? message.senderName === consultation?.lawyerName : message.senderName === user?.name;
            return (
              <View key={message.id} style={[styles.messageRow, mine ? styles.myRow : styles.otherRow]}>
                <View style={[styles.bubble, mine ? styles.myBubble : styles.otherBubble]}>
                  {message.text ? <Text color={mine ? colors.surface : colors.ink}>{message.text}</Text> : null}
                  {message.attachment ? <Pressable onPress={() => void (message.kind === "VOICE" ? playVoice(message.attachment!) : download(message.attachment!))}><Text color={mine ? "#F7D990" : colors.navy} weight="bold">{message.kind === "VOICE" ? "▶ تشغيل الملاحظة الصوتية" : "فتح المرفق"}</Text></Pressable> : null}
                  <Text size={10} color={mine ? "#D9E3ED" : colors.muted} style={styles.time}>{formatDateTime(message.createdAt)}</Text>
                </View>
              </View>
            );
          })}
          {user?.role === "LAWYER" && consultation?.rating ? (
            <View style={styles.clientRating}>
              <Text weight="bold" color={colors.navy}>تقييم العميل للاستشارة</Text>
              <Text color={colors.gold} weight="bold">{"★".repeat(consultation.rating.stars)}{"☆".repeat(5 - consultation.rating.stars)}</Text>
              {consultation.rating.comment ? <Text>{consultation.rating.comment}</Text> : null}
              <Text size={10} color={colors.muted}>يظهر هذا التقييم أيضًا في ملفك المهني.</Text>
            </View>
          ) : null}
        </ScrollView>
      )}
      {consultation?.status === "ACTIVE" ? (
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} keyboardVerticalOffset={12}>
          <View style={styles.composer}>
            <Pressable disabled={sending} onPress={() => void pickAndSendFile()} style={styles.attachButton}><Text size={20} color={colors.navy}>＋</Text></Pressable>
            <Pressable disabled={sending} onPress={() => void toggleRecording()} style={[styles.attachButton, recorderState.isRecording && styles.recordingButton]}>
              <Text size={17} color={recorderState.isRecording ? colors.surface : colors.navy}>{recorderState.isRecording ? "■" : "●"}</Text>
            </Pressable>
            <TextInput
              placeholder="اكتب رسالتك…"
              placeholderTextColor={colors.muted}
              value={draft}
              onChangeText={(value) => { setDraft(value); sendTyping(); }}
              onSubmitEditing={() => draft.trim() && void send({ text: draft.trim() })}
              editable={!sending}
              multiline
              textAlign="right"
              style={styles.composerInput}
            />
            <Pressable disabled={!draft.trim() || sending} onPress={() => void send({ text: draft.trim() })} style={[styles.sendButton, (!draft.trim() || sending) && styles.sendDisabled]}>
              <Text color={colors.surface} weight="bold">إرسال</Text>
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      ) : consultation ? (
        <View style={styles.readOnly}><Text size={13} color={colors.muted}>المحادثة للقراءة فقط بعد انتهاء الاستشارة.</Text></View>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, paddingBottom: 0, gap: 8 },
  chatStatus: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 3 },
  summaryBox: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radii.sm, overflow: "hidden" },
  summaryHeader: { minHeight: 40, flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 12 },
  summaryContent: { borderTopWidth: 1, borderTopColor: colors.border, padding: 12, gap: 6 },
  messages: { flex: 1, backgroundColor: "#EFF3F7", borderRadius: radii.md },
  messageList: { padding: spacing.md, gap: spacing.sm, flexGrow: 1, justifyContent: "flex-end" },
  messageRow: { width: "100%", flexDirection: "row" },
  myRow: { justifyContent: "flex-start" },
  otherRow: { justifyContent: "flex-end" },
  bubble: { maxWidth: "84%", padding: 12, borderRadius: 16, gap: 3 },
  clientRating: { alignSelf: "stretch", backgroundColor: "#FFF9EB", borderWidth: 1, borderColor: colors.gold, borderRadius: radii.md, padding: spacing.md, gap: 5, marginTop: spacing.md },
  myBubble: { backgroundColor: colors.navy, borderBottomRightRadius: 4 },
  otherBubble: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderBottomLeftRadius: 4 },
  time: { alignSelf: "flex-start", marginTop: 2 },
  older: { alignSelf: "center", padding: 6 },
  composer: { flexDirection: "row", gap: 8, alignItems: "flex-end", paddingTop: 8, paddingBottom: 8 },
  attachButton: { width: 43, height: 46, backgroundColor: colors.surface, borderRadius: 14, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.border },
  recordingButton: { backgroundColor: colors.red, borderColor: colors.red },
  composerInput: { flex: 1, maxHeight: 112, minHeight: 46, borderRadius: 15, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, color: colors.ink, paddingHorizontal: 13, paddingVertical: 12, fontSize: 15, writingDirection: "rtl" },
  sendButton: { height: 46, borderRadius: 14, backgroundColor: colors.navy, paddingHorizontal: 15, alignItems: "center", justifyContent: "center" },
  sendDisabled: { opacity: 0.5 },
  readOnly: { alignItems: "center", paddingVertical: 14 },
});
