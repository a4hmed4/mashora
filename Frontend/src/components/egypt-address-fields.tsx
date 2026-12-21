import { useState } from "react";
import { Modal, Pressable, ScrollView, View } from "react-native";
import { Button, Card, Field, Text } from "@/components/ui";
import { colors, spacing } from "@/theme";

export const egyptGovernorates: Record<string, string[]> = {
  "القاهرة": ["القاهرة", "حلوان", "التجمع الخامس", "مدينة نصر", "المعادي", "الشروق", "بدر"],
  "الجيزة": ["الجيزة", "6 أكتوبر", "الشيخ زايد", "الهرم", "العجوزة", "الدقي", "البدرشين", "أطفيح"],
  "الإسكندرية": ["الإسكندرية", "برج العرب", "أبو قير", "العجمي", "المنتزه"],
  "الدقهلية": ["المنصورة", "طلخا", "ميت غمر", "دكرنس", "بلقاس", "أجا"],
  "البحر الأحمر": ["الغردقة", "رأس غارب", "سفاجا", "القصير", "مرسى علم"],
  "البحيرة": ["دمنهور", "كفر الدوار", "رشيد", "إدكو", "أبو حمص"],
  "الفيوم": ["الفيوم", "سنورس", "إطسا", "طامية"],
  "الغربية": ["طنطا", "المحلة الكبرى", "زفتى", "كفر الزيات", "سمنود"],
  "الإسماعيلية": ["الإسماعيلية", "فايد", "القنطرة شرق", "القنطرة غرب"],
  "المنوفية": ["شبين الكوم", "منوف", "السادات", "أشمون", "قويسنا"],
  "المنيا": ["المنيا", "ملوي", "مغاغة", "بني مزار", "سمالوط"],
  "القليوبية": ["بنها", "شبرا الخيمة", "قليوب", "طوخ", "القناطر الخيرية"],
  "الوادي الجديد": ["الخارجة", "الداخلة", "الفرافرة"],
  "السويس": ["السويس", "عتاقة", "الأربعين"],
  "أسوان": ["أسوان", "كوم أمبو", "إدفو", "نصر النوبة"],
  "أسيوط": ["أسيوط", "ديروط", "منفلوط", "القوصية", "أبو تيج"],
  "بني سويف": ["بني سويف", "ناصر", "الواسطى", "ببا", "الفشن"],
  "بورسعيد": ["بورسعيد", "بورفؤاد"],
  "دمياط": ["دمياط", "دمياط الجديدة", "رأس البر", "فارسكور"],
  "جنوب سيناء": ["الطور", "شرم الشيخ", "دهب", "نويبع", "طابا"],
  "كفر الشيخ": ["كفر الشيخ", "دسوق", "فوه", "بلطيم", "الحامول"],
  "مطروح": ["مرسى مطروح", "العلمين", "الحمام", "الضبعة", "سيوة"],
  "الأقصر": ["الأقصر", "إسنا", "القرنة", "الطود"],
  "قنا": ["قنا", "نجع حمادي", "قوص", "دشنا", "أبو تشت"],
  "شمال سيناء": ["العريش", "بئر العبد", "رفح", "الشيخ زويد"],
  "سوهاج": ["سوهاج", "أخميم", "جرجا", "طهطا", "البلينا"],
  "الشرقية": ["الزقازيق", "العاشر من رمضان", "بلبيس", "فاقوس", "منيا القمح"],
};

export function EgyptAddressFields({ governorate, city, details, onGovernorate, onCity, onDetails }: { governorate: string; city: string; details: string; onGovernorate: (v: string) => void; onCity: (v: string) => void; onDetails: (v: string) => void }) {
  const [picker, setPicker] = useState<"governorate" | "city" | null>(null);
  const options = picker === "governorate" ? Object.keys(egyptGovernorates) : egyptGovernorates[governorate] ?? [];
  return <Card style={{ gap: spacing.xs }}><Text weight="bold">العنوان</Text>
    <Pressable onPress={() => setPicker("governorate")}><View pointerEvents="none"><Field label="المحافظة" value={governorate} placeholder="اختر المحافظة" editable={false} /></View></Pressable>
    <Pressable disabled={!governorate} onPress={() => setPicker("city")}><View pointerEvents="none"><Field label="المدينة" value={city} placeholder={governorate ? "اختر المدينة" : "اختر المحافظة أولاً"} editable={false} /></View></Pressable>
    <Field label="العنوان بالتفصيل (الشارع ورقم المبنى)" value={details} onChangeText={onDetails} multiline />
    <Modal visible={!!picker} transparent animationType="slide" onRequestClose={() => setPicker(null)}><View style={{ flex: 1, justifyContent: "flex-end", backgroundColor: "#0007" }}><Card style={{ maxHeight: "75%" }}><Text size={17} weight="bold">{picker === "governorate" ? "اختر المحافظة" : "اختر المدينة"}</Text><ScrollView>{options.map((option) => <Pressable key={option} onPress={() => { if (picker === "governorate") { onGovernorate(option); onCity(""); } else onCity(option); setPicker(null); }} style={{ padding: 13, borderBottomWidth: 1, borderColor: colors.border }}><Text>{option}</Text></Pressable>)}</ScrollView><Button title="إغلاق" variant="outline" onPress={() => setPicker(null)} /></Card></View></Modal>
  </Card>;
}
