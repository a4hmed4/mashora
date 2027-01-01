import { useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, View, type ScrollViewInstance } from "react-native";
import { api, ApiError, connectProfessionalChat, cursorFromNext } from "@/api/client";
import { BackButton, ErrorNotice, Screen, Text, TopBar } from "@/components/ui";
import { formatDateTime } from "@/format";
import { colors, radii, spacing } from "@/theme";
import type { ProfessionalMessage } from "@/types/api";

export default function ProfessionalChatScreen() {
  const params = useLocalSearchParams<{ id: string; name?: string }>();
  const id = Array.isArray(params.id) ? params.id[0] : params.id;
  const name = Array.isArray(params.name) ? params.name[0] : params.name;
  const [messages, setMessages] = useState<ProfessionalMessage[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const socket = useRef<WebSocket | null>(null);
  const scrollRef = useRef<ScrollViewInstance | null>(null);

  useEffect(() => {
    let active = true;
    const start = async () => {
      try {
        const page = await api.professionalChat.messages(id);
        if (!active) return;
        setMessages(page.results); setNext(page.next);
        socket.current = await connectProfessionalChat(id, (frame) => {
          if (frame.type === "message:new" && frame.data) {
            const fresh = frame.data as ProfessionalMessage;
            setMessages((current) => current.some((item) => item.id === fresh.id) ? current : [...current, fresh]);
          }
        });
      } catch (caught) { if (active) setError(caught instanceof ApiError ? caught.message : "تعذر فتح المحادثة."); }
      finally { if (active) setLoading(false); }
    };
    void start();
    return () => { active = false; socket.current?.close(); socket.current = null; };
  }, [id]);

  const send = async () => {
    if (!draft.trim() || sending) return;
    setSending(true); setError("");
    try {
      const sent = await api.professionalChat.send(id, draft.trim());
      setMessages((current) => current.some((item) => item.id === sent.id) ? current : [...current, sent]);
      setDraft(""); requestAnimationFrame(() => scrollRef.current?.scrollToEnd({ animated: true }));
    } catch (caught) { setError(caught instanceof ApiError ? caught.message : "تعذر إرسال الرسالة."); }
    finally { setSending(false); }
  };

  const loadOlder = async () => {
    const cursor = cursorFromNext(next); if (!cursor) return;
    try { const page = await api.professionalChat.messages(id, cursor); setMessages((current) => [...page.results, ...current]); setNext(page.next); }
    catch (caught) { setError(caught instanceof ApiError ? caught.message : "تعذر تحميل الرسائل."); }
  };

  return <Screen scroll={false} contentStyle={styles.screen}>
    <TopBar title={name || "التواصل المهني"} subtitle="محادثة مهنية مفتوحة" trailing={<BackButton fallback="/professional-chat" />} />
    {error ? <ErrorNotice message={error} /> : null}
    {loading ? <ActivityIndicator color={colors.navy} /> : <ScrollView ref={scrollRef} style={styles.messages} contentContainerStyle={styles.list}>
      {next ? <Pressable onPress={() => void loadOlder()}><Text color={colors.navy} weight="bold">تحميل رسائل أقدم</Text></Pressable> : null}
      {messages.map((message) => <View key={message.id} style={styles.bubble}><Text>{message.text}</Text><View style={styles.meta}><Text size={10} color={colors.muted}>{formatDateTime(message.createdAt)}</Text><Text size={11} color={message.read ? "#1689D5" : colors.muted}>{message.read ? "✓✓" : message.delivered ? "✓" : "◷"}</Text></View></View>)}
      {!messages.length ? <Text color={colors.muted}>ابدأ التواصل المهني برسالة.</Text> : null}
    </ScrollView>}
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <View style={styles.composer}><TextInput value={draft} onChangeText={setDraft} editable={!sending} placeholder="اكتب رسالة مهنية…" placeholderTextColor={colors.muted} textAlign="right" style={styles.input} multiline /><Pressable disabled={!draft.trim() || sending} onPress={() => void send()} style={[styles.send, (!draft.trim() || sending) && styles.disabled]}><Text color={colors.surface} size={20}>➤</Text></Pressable></View>
    </KeyboardAvoidingView>
  </Screen>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, gap: 8 },
  messages: { flex: 1, backgroundColor: "#EFF3F7", borderRadius: radii.md },
  list: { padding: spacing.md, gap: spacing.sm, flexGrow: 1, justifyContent: "flex-end" },
  bubble: { alignSelf: "flex-start", maxWidth: "88%", backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 16, padding: 12, gap: 5 },
  meta: { flexDirection: "row", alignItems: "center", gap: 5, alignSelf: "flex-end" },
  composer: { flexDirection: "row", gap: 8, alignItems: "flex-end", paddingVertical: 8 },
  input: { flex: 1, minHeight: 46, maxHeight: 112, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 14, color: colors.ink, paddingHorizontal: 12, paddingVertical: 11 },
  send: { height: 46, width: 50, borderRadius: 14, backgroundColor: colors.navy, alignItems: "center", justifyContent: "center" },
  disabled: { opacity: 0.5 },
});
