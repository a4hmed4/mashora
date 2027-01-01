import { useCallback, useMemo, useState } from "react";
import { Alert, Modal, Pressable, StyleSheet, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { api, ApiError } from "@/api/client";
import { useAuth } from "@/auth/AuthProvider";
import { BackButton, Button, Card, ErrorNotice, Field, Screen, Text, TopBar } from "@/components/ui";
import { colors, radii, spacing } from "@/theme";
import type { LawyerCalendarEvent } from "@/types/api";
import { cancelCalendarReminder, scheduleCalendarReminder } from "@/calendar/notifications";
import { readLocalCache, writeLocalCache } from "@/storage/localCache";

type ViewMode = "month" | "week" | "year";
const weekdayNames = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
const reminderOptions = [{ value: 1440, label: "قبل الموعد بيوم" }, { value: 60, label: "قبل الموعد بساعة" }, { value: 30, label: "قبل الموعد بـ30 دقيقة" }, { value: 0, label: "وقت الموعد" }];

function keyFor(date: Date) { return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`; }
function localDate(value: string) { const date = new Date(value); return keyFor(date); }
function monthCells(date: Date) {
  const first = new Date(date.getFullYear(), date.getMonth(), 1);
  const start = new Date(first); start.setDate(1 - first.getDay());
  return Array.from({ length: 42 }, (_, index) => { const cell = new Date(start); cell.setDate(start.getDate() + index); return cell; });
}
function formatTime(value: string) { return new Date(value).toLocaleTimeString("ar-EG", { hour: "2-digit", minute: "2-digit" }); }

export default function CalendarScreen() {
  const { user } = useAuth();
  const [events, setEvents] = useState<LawyerCalendarEvent[]>([]);
  const [viewDate, setViewDate] = useState(new Date());
  const [selectedDate, setSelectedDate] = useState(keyFor(new Date()));
  const [mode, setMode] = useState<ViewMode>("month");
  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [date, setDate] = useState(keyFor(new Date()));
  const [startTime, setStartTime] = useState("09:00");
  const [endTime, setEndTime] = useState("");
  const [reminderMinutes, setReminderMinutes] = useState(1440);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (user?.role !== "LAWYER" || !user.isVerified) return;
    try { setEvents(await api.lawyer.calendar()); setError(""); }
    catch (caught) { setError(caught instanceof ApiError ? caught.message : "تعذر تحميل التقويم."); }
  }, [user?.isVerified, user?.role]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const grouped = useMemo(() => events.reduce<Record<string, LawyerCalendarEvent[]>>((result, event) => { const key = localDate(event.startAt); (result[key] ??= []).push(event); return result; }, {}), [events]);
  const cells = useMemo(() => monthCells(viewDate), [viewDate]);
  const selectedEvents = grouped[selectedDate] ?? [];
  const monthTitle = viewDate.toLocaleDateString("ar-EG", { month: "long", year: "numeric" });

  const move = (amount: number) => {
    const next = new Date(viewDate);
    if (mode === "month") next.setMonth(next.getMonth() + amount);
    else if (mode === "year") next.setFullYear(next.getFullYear() + amount);
    else next.setDate(next.getDate() + amount * 7);
    setViewDate(next); setSelectedDate(keyFor(next));
  };
  const openForm = () => { setDate(selectedDate); setTitle(""); setDescription(""); setStartTime("09:00"); setEndTime(""); setReminderMinutes(1440); setError(""); setShowForm(true); };
  const save = async () => {
    if (!title.trim()) { setError("اكتب عنوان الموعد."); return; }
    const startAt = new Date(`${date}T${startTime || "09:00"}:00`);
    const endAt = endTime ? new Date(`${date}T${endTime}:00`) : null;
    if (Number.isNaN(startAt.getTime()) || (endAt && Number.isNaN(endAt.getTime()))) { setError("اكتب التاريخ والوقت بصيغة صحيحة."); return; }
    if (endAt && endAt <= startAt) { setError("وقت الانتهاء يجب أن يكون بعد وقت البداية."); return; }
    setSaving(true); setError("");
    try {
      const event = await api.lawyer.createCalendarEvent({ title: title.trim(), description: description.trim(), startAt: startAt.toISOString(), endAt: endAt?.toISOString() ?? null, allDay: false, reminderMinutes });
      const notificationId = await scheduleCalendarReminder(event);
      const saved = (await readLocalCache<Record<string, string>>("calendar-notifications")) ?? {};
      if (notificationId) { saved[String(event.id)] = notificationId; await writeLocalCache("calendar-notifications", saved); }
      setShowForm(false); setSelectedDate(date); await load();
    } catch (caught) { setError(caught instanceof ApiError ? caught.message : "تعذر حفظ الموعد."); }
    finally { setSaving(false); }
  };
  const remove = (event: LawyerCalendarEvent) => Alert.alert("حذف الموعد", `هل تريد حذف «${event.title}» نهائيًا؟`, [
    { text: "إلغاء", style: "cancel" },
    { text: "حذف", style: "destructive", onPress: () => void (async () => { const saved = (await readLocalCache<Record<string, string>>("calendar-notifications")) ?? {}; await cancelCalendarReminder(saved[String(event.id)]); delete saved[String(event.id)]; await writeLocalCache("calendar-notifications", saved); await api.lawyer.deleteCalendarEvent(event.id); await load(); })().catch((caught: unknown) => setError(caught instanceof ApiError ? caught.message : "تعذر حذف الموعد.")) },
  ]);

  if (user?.role !== "LAWYER") return <Screen><TopBar title="التقويم" trailing={<BackButton fallback="/(tabs)" />} /><Card><Text weight="bold">التقويم متاح للمحامين فقط.</Text></Card></Screen>;
  if (!user.isVerified) return <Screen><TopBar title="التقويم" trailing={<BackButton fallback="/(tabs)" />} /><Card><Text weight="bold">يجب اعتماد حسابك أولًا لاستخدام التقويم.</Text></Card></Screen>;

  return <Screen>
    <TopBar title="تقويم المواعيد" subtitle="قضاياك ومواعيدك في مكان واحد" trailing={<BackButton fallback="/(tabs)" />} />
    {error ? <ErrorNotice message={error} /> : null}
    <View style={styles.toolbar}><Button title="+ موعد جديد" onPress={openForm} style={styles.addButton} /><View style={styles.arrows}><Pressable onPress={() => move(-1)} style={styles.arrow}><Text size={20} color={colors.navy}>‹</Text></Pressable><Text weight="bold" style={styles.monthTitle}>{monthTitle}</Text><Pressable onPress={() => move(1)} style={styles.arrow}><Text size={20} color={colors.navy}>›</Text></Pressable></View></View>
    <View style={styles.modeRow}>{([{ value: "month", label: "الشهر" }, { value: "week", label: "الأسبوع" }, { value: "year", label: "السنة" }] as const).map((item) => <Pressable key={item.value} onPress={() => setMode(item.value)} style={[styles.mode, mode === item.value && styles.modeActive]}><Text size={13} color={mode === item.value ? colors.surface : colors.navy} weight="bold">{item.label}</Text></Pressable>)}</View>
    {mode === "month" ? <Card style={styles.calendarCard}><View style={styles.weekdays}>{weekdayNames.map((day) => <Text key={day} size={11} color={colors.muted} weight="bold" style={styles.weekday}>{day.slice(0, 3)}</Text>)}</View><View style={styles.grid}>{cells.map((cell) => { const key = keyFor(cell); const active = key === selectedDate; const outside = cell.getMonth() !== viewDate.getMonth(); return <Pressable key={key} onPress={() => setSelectedDate(key)} style={[styles.day, outside && styles.outsideDay, active && styles.selectedDay]}><Text size={13} color={active ? colors.surface : outside ? colors.muted : colors.ink} weight={active ? "bold" : "regular"}>{cell.getDate()}</Text>{grouped[key]?.length ? <View style={styles.eventDot}><Text size={9} color={colors.surface} weight="bold">{grouped[key].length}</Text></View> : null}</Pressable>; })}</View></Card> : <Card><Text weight="bold">{mode === "week" ? "أحداث هذا الأسبوع" : "ملخص السنة"}</Text>{events.filter((event) => mode === "year" ? new Date(event.startAt).getFullYear() === viewDate.getFullYear() : new Date(event.startAt).getTime() >= viewDate.getTime() - 3 * 86_400_000 && new Date(event.startAt).getTime() <= viewDate.getTime() + 10 * 86_400_000).map((event) => <EventRow key={event.id} event={event} onDelete={remove} />)}{!events.length ? <Text color={colors.muted}>لا توجد مواعيد محفوظة.</Text> : null}</Card>}
    <Text size={17} weight="bold" style={styles.sectionTitle}>مواعيد {new Date(`${selectedDate}T12:00:00`).toLocaleDateString("ar-EG", { day: "numeric", month: "long" })}</Text>
    {selectedEvents.map((event) => <EventRow key={event.id} event={event} onDelete={remove} />)}
    {!selectedEvents.length ? <Card><Text color={colors.muted}>لا توجد مواعيد في هذا اليوم.</Text></Card> : null}
    <Modal visible={showForm} transparent animationType="slide" onRequestClose={() => setShowForm(false)}><View style={styles.modalBackdrop}><View style={styles.form}><Text size={19} weight="bold">إضافة موعد</Text><Field label="عنوان القضية أو الموعد" value={title} onChangeText={setTitle} placeholder="مثال: جلسة دعوى أو مقابلة عميل" /><Field label="التفاصيل" value={description} onChangeText={setDescription} multiline placeholder="تفاصيل اختيارية" /><Field label="التاريخ (YYYY-MM-DD)" value={date} onChangeText={setDate} /><View style={styles.formRow}><Field label="وقت البداية (HH:mm)" value={startTime} onChangeText={setStartTime} /><Field label="وقت الانتهاء (HH:mm)" value={endTime} onChangeText={setEndTime} /></View><Text weight="bold">وقت التنبيه</Text><View style={styles.reminders}>{reminderOptions.map((option) => <Pressable key={option.value} onPress={() => setReminderMinutes(option.value)} style={[styles.reminder, reminderMinutes === option.value && styles.reminderActive]}><Text size={12} color={reminderMinutes === option.value ? colors.surface : colors.navy}>{option.label}</Text></Pressable>)}</View>{error ? <ErrorNotice message={error} /> : null}<Button title="حفظ الموعد" loading={saving} onPress={() => void save()} /><Button title="إلغاء" variant="outline" onPress={() => setShowForm(false)} /></View></View></Modal>
  </Screen>;
}

function EventRow({ event, onDelete }: { event: LawyerCalendarEvent; onDelete: (event: LawyerCalendarEvent) => void }) { return <Card style={styles.eventCard}><View style={styles.eventCopy}><Text weight="bold">{event.title}</Text><Text size={12} color={colors.muted}>{formatTime(event.startAt)}{event.endAt ? ` - ${formatTime(event.endAt)}` : ""}</Text>{event.description ? <Text size={12} color={colors.muted} numberOfLines={2}>{event.description}</Text> : null}</View><Pressable accessibilityRole="button" accessibilityLabel={`حذف ${event.title}`} onPress={() => onDelete(event)}><Text size={13} color={colors.red} weight="bold">حذف</Text></Pressable></Card>; }

const styles = StyleSheet.create({
  toolbar: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: spacing.sm }, addButton: { paddingHorizontal: spacing.md }, arrows: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: spacing.sm }, arrow: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.goldSoft, alignItems: "center", justifyContent: "center" }, monthTitle: { minWidth: 120, textAlign: "center" }, modeRow: { flexDirection: "row", gap: spacing.xs, marginVertical: spacing.md }, mode: { flex: 1, alignItems: "center", paddingVertical: 9, borderRadius: radii.pill, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border }, modeActive: { backgroundColor: colors.navy, borderColor: colors.navy }, calendarCard: { padding: spacing.sm }, weekdays: { flexDirection: "row" }, weekday: { flex: 1, textAlign: "center" }, grid: { flexDirection: "row", flexWrap: "wrap" }, day: { width: "14.285%", minHeight: 47, alignItems: "center", justifyContent: "center", borderWidth: 0.5, borderColor: colors.border, gap: 3 }, outsideDay: { backgroundColor: colors.canvas }, selectedDay: { backgroundColor: colors.navy }, eventDot: { minWidth: 17, height: 17, paddingHorizontal: 3, borderRadius: 9, backgroundColor: colors.gold, alignItems: "center", justifyContent: "center" }, sectionTitle: { marginTop: spacing.lg }, eventCard: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: spacing.md }, eventCopy: { flex: 1, gap: 4 }, modalBackdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(16,45,77,0.55)" }, form: { backgroundColor: colors.surface, borderTopLeftRadius: radii.lg, borderTopRightRadius: radii.lg, padding: spacing.lg, gap: spacing.sm, maxHeight: "90%" }, formRow: { flexDirection: "row", gap: spacing.sm }, reminders: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs }, reminder: { paddingHorizontal: 10, paddingVertical: 8, borderRadius: radii.pill, backgroundColor: colors.canvas }, reminderActive: { backgroundColor: colors.navy },
});
