import { useEffect, useState } from "react";
import { router, useLocalSearchParams } from "expo-router";
import { useAuth } from "@/auth/AuthProvider";
import { api, ApiError } from "@/api/client";
import { BackButton, Button, Card, ErrorNotice, Screen, Text, TopBar } from "@/components/ui";
import type { LawyerService } from "@/types/api";
import { colors, spacing } from "@/theme";

export default function ServiceDetailsScreen() {
  const { user } = useAuth();
  const params = useLocalSearchParams<{ id?: string | string[]; serviceId?: string | string[] }>();
  const rawParam = params.id ?? params.serviceId;
  const rawId = Array.isArray(rawParam) ? rawParam[0] : rawParam;
  const id = rawId?.trim();
  const [service, setService] = useState<LawyerService | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    const load = async () => {
      const serviceId = Number(String(id ?? "").replace(/[^0-9]/g, ""));
      if (!id || !Number.isInteger(serviceId) || serviceId < 1) { setError("معرّف الخدمة غير صالح."); return; }
      setError(""); setService(null);
      try {
        const item = await api.services.detail(serviceId);
        if (live) setService(item);
      } catch (caught) {
        // Some deployed API containers can lag behind the app route update.
        // Reuse the visible list item so tapping a service never dead-ends.
        try {
          const visible = (await api.services.list()).results.find((candidate) => candidate.id === serviceId);
          if (live && visible) setService(visible);
          else if (live) setError(caught instanceof ApiError ? caught.message : "تعذر تحميل الخدمة.");
        } catch {
          if (live) setError(caught instanceof ApiError ? caught.message : "تعذر تحميل الخدمة.");
        }
      }
    };
    void load();
    return () => { live = false; };
  }, [id]);
  return <Screen>
    <TopBar title="تفاصيل الخدمة" trailing={<BackButton fallback="/services/index" />} />
    {error ? <ErrorNotice message={error} /> : null}
    {!service && !error ? <Text color={colors.muted}>جارٍ تحميل تفاصيل الخدمة…</Text> : null}
    {service ? <>
      <Card style={{ backgroundColor: service.backgroundColor, minHeight: 180, justifyContent: "flex-end", borderColor: service.backgroundColor }}>
        <Text size={12} color="#E7EDF4">{service.specialty.replaceAll("_", " ")}</Text>
        <Text size={24} color={colors.surface} weight="bold">{service.title}</Text>
        <Text color={colors.surface}>{service.lawyerName}{service.lawyerVerified ? " · ✓ موثّق" : ""}</Text>
        <Text size={12} color="#EDF2F6">{service.lawyerFreelance ? "محامٍ حر" : `تابع لمكتب ${service.officeName ?? "محاماة"}`}</Text>
      </Card>
      <Card style={{ gap: spacing.sm }}>
        <Text size={17} weight="bold">تفاصيل الخدمة</Text>
        <Text>{service.details}</Text>
        <Text size={14} weight="bold">مقدم الخدمة</Text>
        <Text>{service.lawyerName}{service.lawyerFreelance ? " · محامٍ حر" : ` · مكتب ${service.officeName ?? "محاماة"}`}</Text>
        {service.lawyerAddress ? <Text size={13} color={colors.muted}>العنوان: {service.lawyerAddress}</Text> : <Text size={13} color={colors.muted}>لم يضف مقدم الخدمة عنواناً للعرض.</Text>}
        <Text color={colors.gold} weight="bold">★ {Number(service.lawyerRatingAvg).toFixed(1)} / 5</Text>
        <Text size={12} color={colors.muted}>شاهدها {service.viewCount} مرة · أُرسلت منها {service.consultationCount} استشارة</Text>
        <Text size={12} color={colors.muted}>إرسال الطلب لا يبدأ الخدمة مباشرة. سيصلك عرض الأتعاب من المحامي، ثم يمكنك الدفع لفتح المحادثة.</Text>
      </Card>
      {user?.role === "CLIENT" ? <Button title={user?.isVerified ? "التواصل وطلب استشارة" : "أكمل التوثيق للتواصل"} onPress={() => user?.isVerified
        ? router.push({ pathname: "/consultations/new", params: { serviceId: String(service.id), specialty: service.specialty, serviceTitle: service.title } })
        : router.push("/account/verification")} /> : <Card><Text size={13} color={colors.muted}>يمكن للمكتب والمحامي الاطلاع على تفاصيل الخدمة فقط. إرسال الاستشارة متاح للعميل.</Text></Card>}
    </> : null}
  </Screen>;
}
