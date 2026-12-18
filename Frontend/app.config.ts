import type { ExpoConfig } from "expo/config";

const config: ExpoConfig = {
  name: "مشوري | Mashora",
  slug: "mashora-mobile",
  scheme: "mashora",
  version: "1.0.0",
  orientation: "portrait",
  userInterfaceStyle: "light",
  plugins: [
    "expo-router",
    "expo-secure-store",
    ["expo-audio", { microphonePermission: "يسمح هذا التطبيق بتسجيل ملاحظات صوتية للمحادثة القانونية." }],
    ["expo-image-picker", {
      cameraPermission: "يسمح مشوري بالتقاط صور بطاقات الهوية والمستندات القانونية.",
      photosPermission: "يسمح مشوري باختيار صور بطاقات الهوية والمستندات القانونية.",
    }],
    "expo-notifications",
  ],
  experiments: { typedRoutes: true },
  android: { package: "com.mashora.mobile" },
  ios: { bundleIdentifier: "com.mashora.mobile", supportsTablet: true },
  extra: {
    eas: { projectId: process.env.EXPO_PUBLIC_EAS_PROJECT_ID },
  },
};

export default config;
