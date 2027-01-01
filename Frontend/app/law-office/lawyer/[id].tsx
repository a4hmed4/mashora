import { useCallback, useState } from "react";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { api, ApiError } from "@/api/client";
import type { Consultation } from "@/types/api";
import { Button, Card, EmptyState, ErrorNotice, Field, Screen, Text, TopBar } from "@/components/ui";
import { colors } from "@/theme";

export default function OfficeLawyerWorkspace() {
  const { id, name, ownerName } = useLocalSearchParams<{ id: string; name?: string; ownerName?: string }>();
  const [items, setItems] = useState<Consultation[]>([]);
  const [tab, setTab] = useState<"AVAILABLE" | "ACTIVE">("AVAILABLE");
  const [price, setPrice] = useState("1000");
  const [selected, setSelected] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    if (!id) return;
    setError("");
    try {
      const page = tab === "AVAILABLE" ? await api.lawOffice.lawyerFeed(id) : await api.lawOffice.lawyerConsultations(id, "ACTIVE");
      setItems(page.results);
    } catch (caught) { setError(caught instanceof ApiError ? caught.message : "تعذر تحميل مهام المحامي."); }
  }, [id, tab]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));
  const accept = async (consultation: Consultation) => {
    const amount = Number(price);
    if (!Number.isInteger(amount) || amount < 100 || amount > 5000) { setError("الأتعاب يجب أن تكون من 100 إلى 5000 جنيه."); return; }
    setBusy(consultation.id); setError("");
    try { await api.lawOffice.acceptAsLawyer(id, consultation.id, amount); setSelected(""); setTab("ACTIVE"); }
    catch (caught) { setError(caught instanceof ApiError ? caught.message : "تعذر قبول الاستشارة."); }
    finally { setBusy(""); }
  };
  const complete = async (consultation: Consultation) => {
    setBusy(consultation.id); setError("");
    try { await api.lawOffice.completeAsLawyer(id, consultation.id); await load(); }
    catch (caught) { setError(caught instanceof ApiError ? caught.message : "تعذر إكمال الاستشارة."); }
    finally { setBusy(""); }
  };
  return <Screen>
    <TopBar title={`وضع المحامي · ${ownerName ?? "صاحب المكتب"}`} subtitle={`المحامي المسؤول: ${name ?? "غير محدد"}`} />
    <Button title="← العودة إلى حساب المكتب" variant="outline" onPress={() => router.replace("/law-office")} />
    {error ? <ErrorNotice message={error} /> : null}
    <Card><Text size={13} color={colors.muted}>كل قبول أو إكمال يُسجل باسم صاحب المكتب مع المحامي المختار في سجل التدقيق.</Text></Card>
    <Button title="استشارات متاحة للمحامي" variant={tab === "AVAILABLE" ? "primary" : "outline"} onPress={() => setTab("AVAILABLE")} />
    <Button title="استشاراته النشطة" variant={tab === "ACTIVE" ? "primary" : "outline"} onPress={() => setTab("ACTIVE")} />
    {!items.length ? <EmptyState title={tab === "AVAILABLE" ? "لا توجد استشارات متاحة" : "لا توجد استشارات نشطة"} hint="سيظهر هنا العمل المسند للمحامي المختار." /> : null}
    {items.map((consultation) => <Card key={consultation.id}>
      <Text size={17} weight="bold">#{consultation.publicNumber} · {consultation.title}</Text>
      <Text size={12} color={colors.muted}>{consultation.specialty} · {consultation.status}</Text>
      <Text>{consultation.description}</Text>
      {tab === "AVAILABLE" ? <>
        {selected === consultation.id ? <Field label="الأتعاب بالجنيه المصري" value={price} onChangeText={setPrice} keyboardType="number-pad" /> : null}
        <Button title={selected === consultation.id ? "تأكيد القبول وإرسال العرض" : "تحديد الأتعاب"} loading={busy === consultation.id} onPress={() => selected === consultation.id ? void accept(consultation) : setSelected(consultation.id)} />
        {selected === consultation.id ? <Button title="إلغاء" variant="outline" onPress={() => setSelected("")} /> : null}
      </> : <Button title="إكمال الاستشارة" loading={busy === consultation.id} onPress={() => void complete(consultation)} />}
      {tab === "ACTIVE" ? <Button title="فتح المحادثة باسم المحامي" variant="outline" onPress={() => router.push({ pathname: "/chat/[id]", params: { id: consultation.id, actingLawyerId: id } })} /> : null}
    </Card>)}
    <Button title="تحديث" variant="outline" onPress={() => void load()} />
  </Screen>;
}
