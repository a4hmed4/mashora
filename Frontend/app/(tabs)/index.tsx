import { useFocusEffect, router } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useAuth } from "@/auth/AuthProvider";
import { api, ApiError } from "@/api/client";
import { ConsultationCard } from "@/components/consultation-card";
import { LawyerFeedCard } from "@/components/lawyer-feed-card";
import { Button, Card, EmptyState, ErrorNotice, Screen, Text, TopBar, specialtyLabel } from "@/components/ui";
import { formatNumber } from "@/format";
import type { Consultation, LawyerFeedItem, LawyerProfile, LawyerService, Specialty } from "@/types/api";
import { colors, radii, spacing } from "@/theme";
import LawOfficeDashboard from "../law-office";
import AdminScreen from "../admin";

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
  const { user } = useAuth();
  const [clientCases, setClientCases] = useState<Consultation[]>([]);
  const [feed, setFeed] = useState<LawyerFeedItem[]>([]);
  const [lawyerProfile, setLawyerProfile] = useState<LawyerProfile | null>(null);
  const [lawyerServices, setLawyerServices] = useState<LawyerService[]>([]);
  const [specialty, setSpecialty] = useState<Specialty | undefined>();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const isLawyer = user?.role === "LAWYER";

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      if (isLawyer) {
        const [profile, services] = await Promise.all([api.lawyer.profile(), api.services.list()]);
        setLawyerProfile(profile);
        setLawyerServices(user?.isVerified ? services.results : []);
        if (user?.isVerified && profile.isActive) {
          const result = await api.consultations.feed(specialty);
          setFeed(result.results);
        } else {
          setFeed([]);
        }
      } else if (user?.role === "CLIENT") {
        const result = await api.consultations.mine();
        setClientCases(result.results.slice(0, 3));
      }
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "تعذر تحميل البيانات الآن.");
    } finally {
      setLoading(false);
    }
  }, [isLawyer, specialty, user?.role, user?.isVerified]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  if (user?.role === "LAW_OFFICE" && !user.isVerified) return <Screen>
    <TopWelcome name={user?.name ?? ""} />
    <Card><Text size={17} weight="bold">الحساب بانتظار التوثيق</Text><Text color={colors.muted}>أكمل بيانات المكتب وارفع مستندات التوثيق حتى يتم اعتماد الحساب وتفعيل الخدمات والاستشارات.</Text><Button title="إكمال البيانات والتوثيق" onPress={() => router.push("/account/verification")} /></Card>
  </Screen>;
  if (user?.role === "LAW_OFFICE") return <LawOfficeDashboard />;
  if (user?.role === "ADMIN" || user?.role === "MANAGER") return <AdminScreen />;

  return (
    <Screen>
      <TopWelcome name={user?.name ?? ""} />
      {isLawyer ? (
        <Card style={{ gap: spacing.sm }}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
            <View><Text size={17} weight="bold">إنجازاتك</Text><Text size={12} color={colors.muted}>مستواك {lawyerProfile?.level ?? "مبتدئ"} · خبرة {formatNumber(lawyerProfile?.yearsExperience ?? 0)} سنة</Text></View>
            <Text size={21} color={colors.gold} weight="bold">★ {Number(lawyerProfile?.ratingAvg ?? 0).toFixed(1)}</Text>
          </View>
          <View style={{ flexDirection: "row", justifyContent: "space-around" }}>
            <Achievement value={lawyerProfile?.completedConsultations ?? 0} label="مكتملة" />
            <Achievement value={lawyerProfile?.activeConsultations ?? 0} label="نشطة" />
            <Achievement value={lawyerProfile?.successRate ?? 0} label="نسبة النجاح٪" />
          </View>
          <Text size={12} weight="bold">الاستشارات المكتملة آخر ٦ أشهر</Text>
          <View style={{ height: 94, flexDirection: "row", alignItems: "flex-end", justifyContent: "space-around", gap: 8, paddingHorizontal: 6 }}>
            {(lawyerProfile?.monthlyCompletions ?? []).map((item) => {
              const max = Math.max(1, ...(lawyerProfile?.monthlyCompletions ?? []).map((entry) => entry.completed));
              return <View key={item.month} style={{ alignItems: "center", flex: 1, gap: 3 }}><Text size={10} color={colors.muted}>{formatNumber(item.completed)}</Text><View style={{ width: "100%", maxWidth: 28, height: Math.max(5, (item.completed / max) * 58), backgroundColor: colors.navy, borderRadius: 7 }} /><Text size={9} color={colors.muted}>{item.month.slice(5)}</Text></View>;
            })}
          </View>
        </Card>
      ) : null}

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
          <Button title="تصفح خدمات المحامين" variant="outline" onPress={() => router.push("/services/index")} />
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

      {isLawyer ? <>
        <View style={styles.sectionHeader}><View><Text size={18} weight="bold">خدمات المحامين</Text><Text size={12} color={colors.muted}>الخدمات المنشورة على المنصة</Text></View><Pressable onPress={() => router.push("/services/index")}><Text size={13} color={colors.gold} weight="bold">عرض الكل</Text></Pressable></View>
        {lawyerServices.slice(0, 3).map((service) => <Pressable key={service.id} onPress={() => router.push({ pathname: "/services/[id]", params: { id: String(service.id) } })}><Card style={{ backgroundColor: service.backgroundColor, borderColor: service.backgroundColor }}><Text size={17} color={colors.surface} weight="bold">{service.title}</Text><Text size={12} color="#E7EDF4">اضغط لعرض التفاصيل</Text></Card></Pressable>)}
        {!lawyerServices.length && !loading ? <Text size={12} color={colors.muted}>لا يوجد خدمات.</Text> : null}
      </> : null}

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

function Achievement({ value, label }: { value: number; label: string }) {
  return <View style={{ alignItems: "center" }}><Text size={17} weight="bold" color={colors.navy}>{formatNumber(value)}</Text><Text size={10} color={colors.muted}>{label}</Text></View>;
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
