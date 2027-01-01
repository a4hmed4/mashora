import { useEffect, useState } from "react";
import { AppState, Platform, View } from "react-native";
import { API_BASE_URL } from "@/api/client";
import { colors } from "@/theme";
import { Text } from "@/components/ui";

export function OfflineBanner() {
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    let live = true;
    const check = async () => {
      if (Platform.OS === "web" && typeof navigator !== "undefined" && !navigator.onLine) { if (live) setOffline(true); return; }
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 3500);
        const response = await fetch(`${API_BASE_URL.replace(/\/api\/v1$/, "")}/healthz`, { signal: controller.signal });
        clearTimeout(timer);
        if (live) setOffline(!response.ok);
      } catch { if (live) setOffline(true); }
    };
    void check();
    const timer = setInterval(() => void check(), 15000);
    const subscription = AppState.addEventListener("change", (state) => { if (state === "active") void check(); });
    return () => { live = false; clearInterval(timer); subscription.remove(); };
  }, []);
  return offline ? <View style={{ backgroundColor: colors.orange, paddingVertical: 5, paddingHorizontal: 12, alignItems: "center" }}><Text size={12} color={colors.surface} weight="bold">أنت الآن غير متصل — نعرض البيانات المحفوظة محليًا</Text></View> : null;
}
