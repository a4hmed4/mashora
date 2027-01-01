import { useFocusEffect, router } from "expo-router";
import * as Location from "expo-location";
import { useCallback, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, TextInput, View } from "react-native";
import { api, ApiError } from "@/api/client";
import { useAuth } from "@/auth/AuthProvider";
import { Card, ErrorNotice, Screen, specialtyLabel, Text, TopBar } from "@/components/ui";
import { colors, radii, spacing } from "@/theme";
import type { ProfessionalContact, ProfessionalConversation, Specialty } from "@/types/api";

export default function ProfessionalChatListScreen() {
  const { user } = useAuth();
  const [conversations, setConversations] = useState<ProfessionalConversation[]>([]);
  const [contacts, setContacts] = useState<ProfessionalContact[]>([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [specialty, setSpecialty] = useState<Specialty | undefined>();
  const [governorate, setGovernorate] = useState("");
  const [city, setCity] = useState("");
  const [coordinates, setCoordinates] = useState<{ latitude: number; longitude: number } | null>(null);
  const [locating, setLocating] = useState(false);

  const load = useCallback(async () => {
    try {
      setError("");
      const [items, directory] = await Promise.all([api.professionalChat.conversations(), api.professionalChat.directory({ q: query, specialty, governorate, city, ...(coordinates ?? {}) })]);
      setConversations(items); setContacts(directory);
    } catch (caught) { setError(caught instanceof ApiError ? caught.message : "تعذر تحميل التواصل المهني."); }
    finally { setLoading(false); }
  }, [query, specialty, governorate, city, coordinates]);
  useFocusEffect(useCallback(() => { setLoading(true); void load(); }, [load]));

  const openContact = async (contact: ProfessionalContact) => {
    try {
      const conversation = await api.professionalChat.start(contact.id);
      router.push({ pathname: "/professional-chat/[id]", params: { id: conversation.id, name: conversation.otherUserName } });
    } catch (caught) { setError(caught instanceof ApiError ? caught.message : "تعذر بدء المحادثة."); }
  };

  const useNearby = async () => {
    setLocating(true); setError("");
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) throw new Error("اسمح بتفعيل الموقع لعرض المحامين القريبين منك.");
      const current = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      setCoordinates({ latitude: current.coords.latitude, longitude: current.coords.longitude });
    } catch (caught) { setError(caught instanceof ApiError ? caught.message : caught instanceof Error ? caught.message : "تعذر تحديد موقعك."); }
    finally { setLocating(false); }
  };

  return <Screen>
    <TopBar title="التواصل المهني" subtitle="تواصل مفتوح بين المحامين المستقلين" />
    {error ? <ErrorNotice message={error} /> : null}
    <TextInput value={query} onChangeText={setQuery} onSubmitEditing={() => { setLoading(true); void load(); }} placeholder="ابحث باسم المحامي" placeholderTextColor={colors.muted} style={styles.search} textAlign="right" />
    <View style={styles.filterRow}>{([undefined, "CRIMINAL", "CIVIL", "FAMILY", "COMMERCIAL", "REAL_ESTATE", "LABOR"] as (Specialty | undefined)[]).map((value) => <Pressable key={value ?? "all"} onPress={() => setSpecialty(value)} style={[styles.filterChip, specialty === value && styles.activeFilter]}><Text size={10} color={specialty === value ? colors.surface : colors.ink}>{value ? specialtyLabel(value) : "كل التخصصات"}</Text></Pressable>)}</View>
    <View style={styles.locationFilters}><TextInput value={governorate} onChangeText={setGovernorate} placeholder="المحافظة" placeholderTextColor={colors.muted} style={styles.smallSearch} textAlign="right" /><TextInput value={city} onChangeText={setCity} placeholder="المدينة" placeholderTextColor={colors.muted} style={styles.smallSearch} textAlign="right" /><Pressable onPress={() => void useNearby()} style={styles.nearbyButton}><Text size={11} color={colors.surface} weight="bold">{locating ? "جاري التحديد" : "قريبون مني"}</Text></Pressable></View>
    {loading || locating ? <View style={styles.ripples}><View style={styles.rippleOuter} /><View style={styles.rippleMiddle} /><View style={styles.rippleInner}><ActivityIndicator color={colors.surface} /></View></View> : null}
    <Text weight="bold" color={colors.navy}>محادثاتي</Text>
    {!loading && !conversations.length ? <Card><Text>لا توجد محادثات مهنية بعد.</Text><Text size={12} color={colors.muted}>ابحث عن محامٍ مستقل لبدء تواصل دائم.</Text></Card> : null}
    {conversations.map((item) => <Pressable key={item.id} style={styles.item} onPress={() => router.push({ pathname: "/professional-chat/[id]", params: { id: item.id, name: item.otherUserName } })}>
      <Text weight="bold">{item.otherUserName}</Text><Text size={11} color={colors.muted}>{item.otherUserRole === "LAW_OFFICE" ? "مكتب محاماة" : "محامٍ"}</Text>
      {item.lastMessage ? <Text size={12} color={colors.muted} numberOfLines={1}>{item.lastMessage.text}</Text> : <Text size={12} color={colors.muted}>ابدأ المحادثة</Text>}
    </Pressable>)}
    <Text weight="bold" color={colors.navy}>المحامون المستقلون</Text>
    <View style={styles.contactsGrid}>
      {contacts.map((item) => <View key={item.id} style={styles.contact}>
        <View style={styles.cardTop}><View style={styles.avatar}><Text size={20} color={colors.surface} weight="bold">{(item.name || "م").slice(0, 1)}</Text></View><View style={styles.waveOne} /><View style={styles.waveTwo} /></View>
        <View style={styles.cardBody}>
          <Text size={13} weight="bold" numberOfLines={2} style={{ textAlign: "center" }}>{item.name}</Text>
          <Text size={10} color={colors.muted} style={{ textAlign: "center" }}>محامٍ مستقل</Text>
          {item.location ? <Text size={10} color={colors.muted} numberOfLines={2} style={{ textAlign: "center" }}>📍 {item.location}</Text> : null}
          {item.specialties?.length ? <Text size={10} color={colors.navy} numberOfLines={3} style={{ textAlign: "center" }}>التخصص: {item.specialties.map((specialty) => specialtyLabel(specialty)).join("، ")}</Text> : null}
          <View style={styles.cardActions}><Pressable style={styles.profileButton} onPress={() => router.push({ pathname: "/professional-profile/[id]", params: { id: item.id, name: item.name, role: item.role, location: item.location ?? "", specialties: (item.specialties ?? []).map((specialty) => specialtyLabel(specialty)).join("، ") } })}><Text size={10} color={colors.navy} weight="bold">البروفايل</Text></Pressable><Pressable disabled={item.verified === false} style={[styles.messageButton, item.verified === false && styles.disabledMessageButton]} onPress={() => void openContact(item)}><Text size={10} color={colors.surface} weight="bold">{item.verified === false ? "بانتظار التوثيق" : "مراسلة"}</Text></Pressable></View>
        </View>
      </View>)}
    </View>
  </Screen>;
}

const styles = StyleSheet.create({
  search: { minHeight: 46, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radii.md, paddingHorizontal: 12, color: colors.ink },
  filterRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  filterChip: { paddingHorizontal: 9, paddingVertical: 7, borderRadius: 16, backgroundColor: colors.canvas, borderWidth: 1, borderColor: colors.border },
  activeFilter: { backgroundColor: colors.navy, borderColor: colors.navy },
  locationFilters: { flexDirection: "row", gap: 6, alignItems: "center" },
  smallSearch: { flex: 1, minHeight: 40, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radii.sm, paddingHorizontal: 8, color: colors.ink, fontSize: 12 },
  nearbyButton: { backgroundColor: colors.navy, borderRadius: radii.sm, paddingHorizontal: 9, paddingVertical: 11 },
  ripples: { height: 58, alignItems: "center", justifyContent: "center" },
  rippleOuter: { position: "absolute", width: 56, height: 56, borderRadius: 28, borderWidth: 2, borderColor: colors.gold, opacity: 0.35 },
  rippleMiddle: { position: "absolute", width: 40, height: 40, borderRadius: 20, borderWidth: 2, borderColor: colors.navy, opacity: 0.55 },
  rippleInner: { width: 26, height: 26, borderRadius: 13, backgroundColor: colors.navy, alignItems: "center", justifyContent: "center" },
  item: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radii.md, padding: spacing.md, gap: 3 },
  contact: { flexGrow: 1, flexBasis: "30%", minWidth: 145, maxWidth: 320, backgroundColor: colors.surface, borderWidth: 1, borderColor: "#D5DEE9", borderRadius: 16, overflow: "hidden", elevation: 3, shadowColor: colors.shadow, shadowOpacity: 0.14, shadowRadius: 7, shadowOffset: { width: 0, height: 3 } },
  cardTop: { height: 100, backgroundColor: colors.navy, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  avatar: { width: 66, height: 66, borderRadius: 33, backgroundColor: colors.gold, alignItems: "center", justifyContent: "center", borderWidth: 3, borderColor: colors.surface, zIndex: 2 },
  waveOne: { position: "absolute", bottom: -20, left: -8, right: -8, height: 36, borderRadius: 30, backgroundColor: "#315A86", transform: [{ rotate: "-3deg" }] },
  waveTwo: { position: "absolute", bottom: -26, left: -8, right: -8, height: 28, borderRadius: 30, backgroundColor: colors.gold, transform: [{ rotate: "4deg" }] },
  cardBody: { padding: 8, gap: 5, minHeight: 140 },
  cardActions: { flexDirection: "row", gap: 4, marginTop: "auto" },
  contactsGrid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, justifyContent: "flex-start" },
  profileButton: { flex: 1, marginTop: 4, borderWidth: 1, borderColor: colors.navy, borderRadius: radii.sm, paddingVertical: 8, alignItems: "center" },
  messageButton: { flex: 1, backgroundColor: colors.navy, borderRadius: radii.sm, paddingVertical: 8, alignItems: "center" },
  disabledMessageButton: { backgroundColor: colors.muted },
});
