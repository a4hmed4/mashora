import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

const prefix = "mashora.cache.";

export async function readLocalCache<T>(key: string): Promise<T | null> {
  try {
    const raw = Platform.OS === "web"
      ? (typeof window !== "undefined" ? window.localStorage.getItem(`${prefix}${key}`) : null)
      : await SecureStore.getItemAsync(`${prefix}${key}`);
    return raw ? JSON.parse(raw) as T : null;
  } catch {
    return null;
  }
}

export async function writeLocalCache(key: string, value: unknown): Promise<void> {
  try {
    const raw = JSON.stringify(value);
    if (Platform.OS === "web") window.localStorage.setItem(`${prefix}${key}`, raw);
    else await SecureStore.setItemAsync(`${prefix}${key}`, raw);
  } catch {
    // Cache is best effort and must never block the main flow.
  }
}

export async function readLocalFlag(key: string): Promise<boolean> {
  return (await readLocalCache<boolean>(key)) === true;
}
