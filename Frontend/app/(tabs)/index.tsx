import { useFocusEffect, router } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useAuth } from "@/auth/AuthProvider";
import { api, ApiError } from "@/api/client";
import { ConsultationCard } from "@/components/consultation-card";
import { LawyerFeedCard } from "@/components/lawyer-feed-card";
import { Button, Card, EmptyState, ErrorNotice, Screen, Text, TopBar, specialtyLabel } from "@/components/ui";
import { formatNumber } from "@/format";
import type { Consultation, LawyerFeedItem, Specialty } from "@/types/api";
import { colors, radii, spacing } from "@/theme";

const specialties: Specialty[] = ["CIVIL", "FAMILY", "CRIMINAL", "COMMERCIAL", "REAL_ESTATE", "LABOR"];
const specialtyGlyphs: Record<Specialty, string> = {
  CRIMINAL: "ج",
  CIVIL: "م",
  FAMILY: "أ",
  COMMERCIAL: "ت",
  REAL_ESTATE: "ع",
  LABOR: "ع",
};

export default function HomeScreen() {
  const { user, signOut } = useAuth();
  const [clientCases, setClientCases] = useState<Consultation[]>([]);
  const [feed, setFeed] = useState<LawyerFeedItem[]>([]);
  const [specialty, setSpecialty] = useState<Specialty | undefined>();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const isLawyer = user?.role === "LAWYER";

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      if (isLawyer) {
        const result = await api.consultations.feed(specialty);
        setFeed(result.results);
      } else if (user?.role === "CLIENT") {
        const result = await api.consultations.mine();
        setClientCases(result.results.slice(0, 3));
      }
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "تعذر تحميل البيانات الآن.");
    } finally {
      setLoading(false);
    }
  }, [isLawyer, specialty, user?.role]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  if (user?.role === "ADMIN" || user?.role === "MANAGER") {
    return (
      <Screen>
        <TopWelcome name={user.name} />
        <Card>
          <Text size={19} weight="bold">مرحباً بك في مشوري</Text>
          <Text color={colors.muted}>تابع مؤشرات المنصة وطلبات المحامين والمعاملات من لوحة الإدارة.</Text>
          <Button title="فتح لوحة الإدارة" onPress={() => router.push("/admin")} />
          <Button title="تسجيل الخروج" variant="outline" onPress={() => void signOut()} />
        </Card>
      </Screen>
    );
  }

  return (
    <Screen>
      <TopWelcome name={user?.name ?? ""} />
      {isLawyer ? (
        <View style={styles.hero}>
          <Text size={13} color="#E2EAF2">مساحة المحامي</Text>
          <Text size={22} color={colors.surface} weight="bold">استشارات تحتاج إلى خبرتك</Text>
          <Text color="#D3DFEC">تصفح الطلبات المتاحة واختر ما يناسب تخصصك.</Text>
          <View style={styles.heroNumber}>
            <Text size={24} color={colors.gold} weight="bold">{formatNumber(feed.length)}</Text>
            <Text size={13} color="#E2EAF2">طلب في القائمة</Text>
          </View>
        </View>
      ) : (
        <View style={styles.hero}>
          <Text size={13} color="#E2EAF2">مشورتك القانونية في مكان آمن</Text>
          <Text size={24} color={colors.surface} weight="bold">أهلاً {user?.name?.split(" ")[0] ?? "بك"}</Text>
          <Text color="#D3DFEC">احكِ لنا ما تحتاجه، وسنوصلك بمحامٍ متخصص.</Text>
        </View>
      )}

      {isLawyer ? (
        <View>
          <Text size={17} weight="bold" style={styles.sectionTitle}>التخصص</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.specialtyList}>
            <SpecialtyFilter selected={!specialty} title="الكل" onPress={() => setSpecialty(undefined)} />
            {specialties.map((item) => (
              <SpecialtyFilter key={item} selected={specialty === item} title={specialtyLabel(item)} onPress={() => setSpecialty(item)} />
            ))}
          </ScrollView>
        </View>
      ) : (
        <>
          <Pressable onPress={() => router.push("/consultations/new")}>
            <Card style={styles.requestCard}>
              <View style={styles.requestBadge}><Text size={22} color={colors.gold} weight="bold">＋</Text></View>
              <View style={{ flex: 1, gap: 3 }}>
                <Text size={16} weight="bold" color={colors.navy}>اطلب استشارة جديدة</Text>
                <Text size={12} color={colors.muted}>ابدأ طلبك بسرية، وتابع كل خطوة بوضوح.</Text>
              </View>
              <Text size={20} color={colors.gold}>←</Text>
            </Card>
          </Pressable>
          <View style={styles.specialtyHeader}>
            <Text size={17} weight="bold">اختر مجال استشارتك</Text>
            <Text size={12} color={colors.muted}>خبرة قانونية تناسب احتياجك</Text>
          </View>
          <View style={styles.clientSpecialties}>
            {specialties.map((item) => (
              <Pressable
                key={item}
                onPress={() => router.push({ pathname: "/consultations/new", params: { specialty: item } })}
                style={styles.clientSpecialty}
              >
                <View style={styles.specialtyGlyph}><Text color={colors.navy} weight="bold">{specialtyGlyphs[item]}</Text></View>
                <Text size={11} weight="medium" numberOfLines={1}>{specialtyLabel(item)}</Text>
              </Pressable>
            ))}
          </View>
        </>
      )}

      <View style={styles.sectionHeader}>
        <View>
          <Text size={18} weight="bold">{isLawyer ? "طلبات جديدة" : "استشارات قيد المتابعة"}</Text>
          <Text size={13} color={colors.muted}>{isLawyer ? "طلبات مطابقة للتخصصات المتاحة" : "الحالات النشطة وبانتظار الدفع"}</Text>
        </View>
        <Pressable onPress={() => router.push(isLawyer ? "/lawyer/feed" : "/(tabs)/consultations")}><Text size={13} color={colors.gold} weight="bold">عرض الكل</Text></Pressable>
      </View>

      {error ? <ErrorNotice message={error} /> : null}
      {isLawyer ? (
        feed.length ? feed.slice(0, 4).map((item) => (
          <LawyerFeedCard key={item.id} item={item} onAccepted={() => { setFeed((items) => items.filter((entry) => entry.id !== item.id)); router.push({ pathname: "/consultations/[id]", params: { id: item.id } }); }} />
        )) : !loading ? <EmptyState title="لا توجد طلبات جديدة الآن" hint="سنُظهر هنا الطلبات المطابقة لتخصصاتك." /> : null
      ) : (
        clientCases.filter((item) => ["ACTIVE", "AWAITING_PAYMENT", "LOCKED"].includes(item.status)).length ? clientCases.filter((item) => ["ACTIVE", "AWAITING_PAYMENT", "LOCKED"].includes(item.status)).map((item) => (
          <ConsultationCard key={item.id} consultation={item} onPress={() => router.push({ pathname: "/consultations/[id]", params: { id: item.id } })} />
        )) : !loading ? <EmptyState title="لا توجد استشارات قيد المتابعة" hint="أرسل طلباً جديداً لمتابعة تقدمه هنا." /> : null
      )}
      {loading ? <Text color={colors.muted}>جارٍ التحديث…</Text> : null}
      <View style={{ height: spacing.xs }} />
    </Screen>
  );
}

function TopWelcome({ name }: { name: string }) {
  return (
    <TopBar
      title="مشوري"
      subtitle={name ? `مرحباً، ${name}` : "منصة الاستشارات القانونية"}
      trailing={<View style={styles.logo}><Text size={17} color={colors.gold} weight="bold">م</Text></View>}
    />
  );
}

function SpecialtyFilter({ selected, title, onPress }: { selected: boolean; title: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={[styles.filter, selected && styles.filterSelected]}>
      <Text size={12} color={selected ? colors.surface : colors.ink} weight={selected ? "bold" : "medium"}>{title}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  logo: { width: 42, height: 42, borderRadius: 15, backgroundColor: colors.navy, alignItems: "center", justifyContent: "center" },
  hero: { backgroundColor: colors.navy, borderRadius: radii.lg, padding: spacing.lg, gap: spacing.sm, overflow: "hidden" },
  requestCard: { flexDirection: "row", alignItems: "center", borderColor: "#EAD9B6", backgroundColor: "#FFFCF5" },
  requestBadge: { width: 48, height: 48, backgroundColor: colors.navy, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  specialtyHeader: { gap: 1, marginTop: spacing.xs },
  clientSpecialties: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 8 },
  clientSpecialty: { width: "31.7%", minHeight: 78, backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radii.md, alignItems: "center", justifyContent: "center", gap: 5, paddingHorizontal: 5 },
  specialtyGlyph: { width: 30, height: 30, borderRadius: 11, backgroundColor: colors.blueSoft, alignItems: "center", justifyContent: "center" },
  heroNumber: { alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: spacing.sm, marginTop: spacing.xs, paddingVertical: 7, paddingHorizontal: 12, borderRadius: radii.pill, backgroundColor: "#254A70" },
  sectionTitle: { marginBottom: spacing.xs },
  sectionHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: spacing.xs },
  specialtyList: { gap: 8, paddingVertical: 5, flexDirection: "row" },
  filter: { borderWidth: 1, borderColor: colors.border, paddingHorizontal: 12, paddingVertical: 8, borderRadius: radii.pill, backgroundColor: colors.surface },
  filterSelected: { backgroundColor: colors.navy, borderColor: colors.navy },
});
