import * as SecureStore from "expo-secure-store";
import * as Notifications from "expo-notifications";
import Constants from "expo-constants";
import { Platform } from "react-native";
import type {
  ApiErrorBody,
  AuthSession,
  AdminStats,
  CheckoutResponse,
  Consultation,
  ConsultationStatus,
  LawyerFeedItem,
  LawyerRecord,
  LawyerProfile,
  LawyerFinanceSummary,
  WithdrawalRequest,
  Message,
  Notification,
  Page,
  PaymentMethod,
  PaymentStatusResponse,
  RegistrationInput,
  RegistrationResponse,
  IdentityScanResult,
  LawOfficeLawyersResponse,
  LawOfficeRecord,
  Specialty,
  User,
  TransactionRecord,
} from "@/types/api";

export const API_BASE_URL = (process.env.EXPO_PUBLIC_API_URL ?? "http://localhost:8000/api/v1")
  .trim()
  .replace(/\/$/, "");

const ACCESS_KEY = "mashora.accessToken";
const REFRESH_KEY = "mashora.refreshToken";
const USER_KEY = "mashora.user";
const webSessionFallback = new Map<string, string>();

function browserSessionStorage(): Storage | null {
  if (Platform.OS !== "web" || typeof window === "undefined") return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

async function getStoredItem(key: string): Promise<string | null> {
  if (Platform.OS === "web") {
    return browserSessionStorage()?.getItem(key) ?? webSessionFallback.get(key) ?? null;
  }
  return SecureStore.getItemAsync(key);
}

async function setStoredItem(key: string, value: string): Promise<void> {
  if (Platform.OS === "web") {
    const storage = browserSessionStorage();
    if (storage) storage.setItem(key, value);
    else webSessionFallback.set(key, value);
    return;
  }
  await SecureStore.setItemAsync(key, value);
}

async function removeStoredItem(key: string): Promise<void> {
  if (Platform.OS === "web") {
    browserSessionStorage()?.removeItem(key);
    webSessionFallback.delete(key);
    return;
  }
  await SecureStore.deleteItemAsync(key);
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: number,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export async function saveSession(session: AuthSession): Promise<void> {
  await Promise.all([
    setStoredItem(ACCESS_KEY, session.accessToken),
    setStoredItem(REFRESH_KEY, session.refreshToken),
    setStoredItem(USER_KEY, JSON.stringify(session.user)),
  ]);
}

export async function readStoredSession(): Promise<AuthSession | null> {
  const [accessToken, refreshToken, rawUser] = await Promise.all([
    getStoredItem(ACCESS_KEY),
    getStoredItem(REFRESH_KEY),
    getStoredItem(USER_KEY),
  ]);
  if (!accessToken || !refreshToken || !rawUser) return null;
  try {
    return { accessToken, refreshToken, user: JSON.parse(rawUser) as User };
  } catch {
    await clearSession();
    return null;
  }
}

export async function clearSession(): Promise<void> {
  await Promise.all([
    removeStoredItem(ACCESS_KEY),
    removeStoredItem(REFRESH_KEY),
    removeStoredItem(USER_KEY),
  ]);
}

let refreshInFlight: Promise<boolean> | null = null;

async function refreshAccessToken(): Promise<boolean> {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = (async () => {
    const refreshToken = await getStoredItem(REFRESH_KEY);
    if (!refreshToken) return false;
    try {
      const response = await fetch(`${API_BASE_URL}/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ refreshToken }),
      });
      const result = (await response.json()) as AuthSession | ApiErrorBody;
      if (!response.ok || !("accessToken" in result)) {
        await clearSession();
        return false;
      }
      await saveSession(result);
      return true;
    } catch {
      return false;
    }
  })();
  try {
    return await refreshInFlight;
  } finally {
    refreshInFlight = null;
  }
}

type RequestOptions = Omit<RequestInit, "body"> & { body?: unknown; auth?: boolean };

async function performRequest<T>(
  pathOrUrl: string,
  options: RequestOptions,
  hasRetried = false,
): Promise<T> {
  const { auth = true, ...init } = options;
  const headers = new Headers(init.headers);
  headers.set("Accept", "application/json");
  if (init.body !== undefined && !(init.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }
  const accessToken = auth ? await getStoredItem(ACCESS_KEY) : null;
  if (accessToken) headers.set("Authorization", `Bearer ${accessToken}`);

  const body =
    init.body === undefined
      ? undefined
      : init.body instanceof FormData
        ? init.body
        : JSON.stringify(init.body);
  return fetch(pathOrUrl.startsWith("http") ? pathOrUrl : `${API_BASE_URL}${pathOrUrl}`, {
    ...init,
    headers,
    body,
  }).then(async (response) => {
    if (response.status === 401 && auth && !hasRetried && (await refreshAccessToken())) {
      const retryOptions = pathOrUrl === "/auth/logout"
        ? { ...options, body: { refreshToken: await getStoredItem(REFRESH_KEY) } }
        : options;
      return performRequest<T>(pathOrUrl, retryOptions, true);
    }
    if (response.status === 204) return undefined as T;
    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      const error = payload as ApiErrorBody | null;
      throw new ApiError(
        error?.error?.message ?? "تعذر الاتصال بالخدمة. حاول مرة أخرى.",
        error?.error?.code ?? "NETWORK_ERROR",
        response.status,
        error?.error?.details ?? {},
      );
    }
    return payload as T;
  });
}

function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  return performRequest<T>(path, options);
}

function queryString(values: Record<string, string | number | undefined>): string {
  const params = new URLSearchParams();
  Object.entries(values).forEach(([key, value]) => {
    if (value !== undefined && value !== "") params.set(key, String(value));
  });
  const value = params.toString();
  return value ? `?${value}` : "";
}

export function cursorFromNext(next: string | null): string | undefined {
  if (!next) return undefined;
  try {
    return new URL(next, API_BASE_URL).searchParams.get("cursor") ?? undefined;
  } catch {
    return undefined;
  }
}

export const api = {
  auth: {
    requestOtp: (identity: string) =>
      request<{ message: string }>("/auth/otp/request", {
        method: "POST",
        auth: false,
        body: { identity },
      }),
    verifyOtp: (identity: string, code: string) =>
      request<AuthSession>("/auth/otp/verify", {
        method: "POST",
        auth: false,
        body: { identity, code },
      }),
    registerAccount: (input: RegistrationInput) =>
      request<RegistrationResponse>("/auth/register", { method: "POST", body: input }),
    scanIdentity: (attachmentId: number) =>
      request<IdentityScanResult>("/auth/register/identity-ocr", {
        method: "POST",
        body: { attachmentId },
      }),
    logout: (refreshToken: string) =>
      request<void>("/auth/logout", { method: "POST", body: { refreshToken } }),
    me: () => request<User>("/me"),
    updateMe: (name: string) => request<User>("/me", { method: "PATCH", body: { name } }),
  },
  consultations: {
    create: (input: { specialty: Specialty; title: string; description: string; attachmentIds?: number[] }) =>
      request<Consultation>("/consultations", { method: "POST", body: input }),
    mine: (status?: ConsultationStatus, cursor?: string) =>
      request<Page<Consultation>>(
        `/consultations/mine${queryString({ status, cursor, page_size: 20 })}`,
      ),
    detail: (id: string) => request<Consultation>(`/consultations/${id}`),
    cancel: (id: string) => request<Consultation>(`/consultations/${id}/cancel`, { method: "POST" }),
    complete: (id: string) =>
      request<Consultation>(`/consultations/${id}/complete`, { method: "POST" }),
    rate: (id: string, stars: number, comment: string, officeStars?: number, officeComment?: string) =>
      request<{ stars: number; comment: string; officeStars?: number; officeComment?: string }>(`/consultations/${id}/rating`, {
        method: "POST",
        body: {
          stars,
          comment,
          ...(officeStars ? { officeStars } : {}),
          ...(officeComment?.trim() ? { officeComment: officeComment.trim() } : {}),
        },
      }),
    feed: (specialty?: Specialty, cursor?: string) =>
      request<Page<LawyerFeedItem>>(
        `/lawyer/feed${queryString({ specialty, cursor, page_size: 20 })}`,
      ),
    accept: (id: string, price: number) =>
      request<Consultation>(`/lawyer/consultations/${id}/accept`, {
        method: "POST",
        body: { price },
      }),
    lawyerMine: (status?: ConsultationStatus, cursor?: string) =>
      request<Page<Consultation>>(
        `/lawyer/consultations/mine${queryString({ status, cursor, page_size: 20 })}`,
      ),
  },
  payments: {
    start: (id: string, method: PaymentMethod) =>
      request<CheckoutResponse>(`/consultations/${id}/payments`, {
        method: "POST",
        body: { method },
      }),
    status: (id: string) =>
      request<PaymentStatusResponse>(`/consultations/${id}/payment-status`),
    mockPay: (providerRef: string) =>
      request<{ received: boolean; duplicate?: boolean }>(`/dev/mock-pay/${encodeURIComponent(providerRef)}`, {
        method: "POST",
        auth: false,
      }),
  },
  chat: {
    messages: (id: string, cursor?: string) =>
      request<Page<Message>>(
        `/consultations/${id}/messages${queryString({ cursor, page_size: 30 })}`,
      ),
    send: (id: string, input: { text?: string; attachmentId?: number }) =>
      request<Message>(`/consultations/${id}/messages`, { method: "POST", body: input }),
  },
  uploads: {
    presign: (input: {
      kind: "PDF" | "IMAGE" | "VOICE";
      fileName: string;
      mimeType: string;
      sizeBytes: number;
    }) =>
      request<{ attachmentId: number; uploadUrl: string; expiresIn: number }>("/uploads/presign", {
        method: "POST",
        body: input,
      }),
    confirm: (id: number) =>
      request<{ verified: boolean; attachmentId: number }>(`/uploads/${id}/confirm`, {
        method: "POST",
      }),
    download: (id: number) =>
      request<{ downloadUrl: string; expiresIn: number }>(`/uploads/${id}/download`),
  },
  notifications: {
    list: (cursor?: string) =>
      request<Page<Notification>>(`/notifications${queryString({ cursor, page_size: 20 })}`),
    registerDevice: (expoPushToken: string, platform = "EXPO") =>
      request<{ registered: boolean }>("/devices", {
        method: "POST",
        body: { expoPushToken, platform },
      }),
  },
  admin: {
    stats: () => request<AdminStats>("/admin/stats"),
    lawyers: (cursor?: string) =>
      request<Page<LawyerRecord>>(`/admin/lawyers${queryString({ cursor, page_size: 20 })}`),
    lawOffices: () => request<{ results: LawOfficeRecord[] }>("/admin/law-offices"),
    updateLawOffice: (id: string, isActive: boolean) =>
      request<{ id: string; isApproved: boolean; isActive: boolean }>(
        `/admin/law-offices/${id}`,
        { method: "PATCH", body: { isActive } },
      ),
    createLawyer: (input: {
      phone: string;
      name: string;
      email?: string;
      barNumber: string;
      specialties: Specialty[];
      isActive?: boolean;
    }) => request<{ id: string; name?: string; isActive: boolean; specialties?: Specialty[] }>("/admin/lawyers", { method: "POST", body: input }),
    updateLawyer: (lawyerId: string, changes: { isActive?: boolean; specialties?: Specialty[] }) =>
      request<{ id: string; isActive: boolean; specialties: Specialty[] }>(`/admin/lawyers/${lawyerId}`, {
        method: "PATCH",
        body: changes,
      }),
    consultations: (status?: "stuck" | "unpaid", cursor?: string) =>
      request<Page<Consultation>>(`/admin/consultations${queryString({ status, cursor, page_size: 20 })}`),
    transactions: (cursor?: string) =>
      request<Page<TransactionRecord>>(`/admin/transactions${queryString({ cursor, page_size: 20 })}`),
    refund: (paymentId: number) =>
      request<{ id: string; status: "REFUNDED" }>(`/admin/payments/${paymentId}/refund`, { method: "POST" }),
  },
  lawOffice: {
    lawyers: () => request<LawOfficeLawyersResponse>("/law-office/lawyers"),
    activateLawyer: (lawyerId: string) =>
      request<{ id: string; isActive: boolean }>(`/law-office/lawyers/${lawyerId}/activate`, {
        method: "POST",
      }),
  },
  lawyer: {
    profile: () => request<LawyerProfile>("/lawyer/profile"),
    updateProfile: (changes: { bio?: string; services?: string[]; profileImageId?: number | null; credentialTitle?: string }) =>
      request<LawyerProfile>("/lawyer/profile", { method: "PATCH", body: changes }),
    profileConsultations: (status: "ACTIVE" | "COMPLETED" | "IN_PROGRESS", cursor?: string) =>
      request<Page<Consultation>>(`/lawyer/profile/consultations${queryString({ status, cursor, page_size: 20 })}`),
    earnings: () => request<LawyerFinanceSummary>("/lawyer/earnings"),
    requestWithdrawal: (input: { amount: number; method: "BANK" | "WALLET"; destination: string }) =>
      request<WithdrawalRequest>("/lawyer/withdrawals", { method: "POST", body: input }),
    withdrawals: (cursor?: string) => request<Page<WithdrawalRequest>>(`/lawyer/withdrawals${queryString({ cursor, page_size: 20 })}`),
  },
};

export async function registerForPushNotifications(): Promise<void> {
  if (Platform.OS === "web") throw new Error("الإشعارات متاحة على أجهزة iOS وAndroid فقط.");
  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync("mashora-updates", {
      name: "تحديثات مشوري",
      importance: Notifications.AndroidImportance.DEFAULT,
    });
  }
  const permissions = await Notifications.getPermissionsAsync();
  const result = permissions.status === "granted" ? permissions : await Notifications.requestPermissionsAsync();
  if (result.status !== "granted") throw new Error("لم يتم السماح بإرسال الإشعارات.");
  const projectId = Constants.easConfig?.projectId ?? Constants.expoConfig?.extra?.eas?.projectId;
  if (!projectId) throw new Error("أضف EXPO_PUBLIC_EAS_PROJECT_ID إلى إعداد Expo لإكمال التسجيل.");
  const token = await Notifications.getExpoPushTokenAsync({ projectId });
  await api.notifications.registerDevice(token.data);
}

export async function uploadFile(
  uri: string,
  uploadUrl: string,
  mimeType: string,
  sourceFile?: Blob,
): Promise<void> {
  if (Platform.OS === "web") {
    try {
      const file = sourceFile ?? await (await fetch(uri)).blob();
      if (!file.size) {
        throw new ApiError("الملف المختار فارغ أو لم يتمكن المتصفح من قراءته.", "EMPTY_UPLOAD", 0);
      }
      const response = await fetch(uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": mimeType },
        body: file,
      });
      if (!response.ok) {
        const message = response.status === 403
          ? "رفض مخزن الملفات الرابط الموقع. أعد اختيار الملف وحاول مرة أخرى."
          : response.status === 413
            ? "حجم الملف أكبر من الحد المسموح."
            : `فشل رفع الملف إلى التخزين (HTTP ${response.status}).`;
        throw new ApiError(message, "UPLOAD_FAILED", response.status);
      }
      return;
    } catch (caught) {
      if (caught instanceof ApiError) throw caught;
      throw new ApiError(
        "تعذر الاتصال بمخزن الملفات. تحقق من اتصال الشبكة وتشغيل خدمة التخزين ثم أعد المحاولة.",
        "UPLOAD_NETWORK_ERROR",
        0,
      );
    }
  }

  const { File, UploadType } = await import("expo-file-system");
  const response = await new File(uri).upload(uploadUrl, {
    httpMethod: "PUT",
    uploadType: UploadType.BINARY_CONTENT,
    mimeType,
  });
  if (response.status < 200 || response.status >= 300) {
    const message = response.status === 0
      ? "تعذر الوصول لمخزن الملفات. تحقق من عنوان الشبكة وتشغيل MinIO ثم أعد المحاولة."
      : `فشل رفع الملف إلى التخزين (HTTP ${response.status}).`;
    throw new ApiError(message, "UPLOAD_FAILED", response.status);
  }
}

export function chatWebSocketUrl(consultationId: string): string {
  const origin = API_BASE_URL.replace(/\/api\/v1$/, "").replace(/^http/, "ws");
  return `${origin}/ws/chat/${consultationId}/`;
}

export async function connectChat(
  consultationId: string,
  onFrame: (frame: { type: string; data?: unknown }) => void,
): Promise<WebSocket> {
  const token = await getStoredItem(ACCESS_KEY);
  if (!token) throw new ApiError("سجل الدخول لمتابعة المحادثة", "AUTHENTICATION_REQUIRED", 401);
  const socket = new WebSocket(chatWebSocketUrl(consultationId));
  socket.onopen = () => {
    socket.send(JSON.stringify({ type: "auth", token }));
    onFrame({ type: "socket:open" });
  };
  socket.onclose = () => onFrame({ type: "socket:close" });
  socket.onerror = () => onFrame({ type: "socket:close" });
  socket.onmessage = (event) => {
    try {
      onFrame(JSON.parse(String(event.data)) as { type: string; data?: unknown });
    } catch {
      // Ignore malformed frames; REST remains the single write path for messages.
    }
  };
  return socket;
}
