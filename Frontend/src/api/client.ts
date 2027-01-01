import * as SecureStore from "expo-secure-store";
import * as Notifications from "expo-notifications";
import Constants from "expo-constants";
import { File as ExpoFile, UploadType } from "expo-file-system";
import { Platform } from "react-native";
import type {
  ApiErrorBody,
  AuthSession,
  AdminStats,
  AdminReportData,
  AdminAnalytics,
  AdminFinanceData,
  AdminServiceList,
  AdminVerificationItem,
  AdminUserRecord,
  AdminUserDetail,
  AdminAuditRecord,
  AdminSystemHealth,
  AdminLawOfficeReport,
  PlatformWithdrawalItem,
  CheckoutResponse,
  Consultation,
  ConsultationStatus,
  LawyerFeedItem,
  LawyerRecord,
  LawyerProfile,
  LawyerService,
  LawyerCalendarEvent,
  LawyerFinanceSummary,
  OfficeFinanceSummary,
  PayoutProfile,
  WithdrawalRequest,
  Message,
  Notification,
  Page,
  Payment,
  PaymentMethod,
  PaymentStatus,
  PaymentStatusResponse,
  RegistrationInput,
  RegistrationResponse,
  IdentityScanResult,
  LawOfficeLawyersResponse,
  LawOfficeRecord,
  LawOfficeDashboard,
  Specialty,
  User,
  TransactionRecord,
  ProfessionalContact,
  ProfessionalConversation,
  ProfessionalMessage,
  ProfessionalFileRecord,
  ConsultationOffer,
} from "@/types/api";
import { readLocalCache, writeLocalCache } from "@/storage/localCache";

const configuredApiUrl = (process.env.EXPO_PUBLIC_API_URL ?? "http://localhost:8000/api/v1")
  .trim()
  .replace(/\/$/, "");

function resolveApiBaseUrl(): string {
  try {
    const configured = new URL(configuredApiUrl);
    if (Platform.OS === "web" && typeof window !== "undefined") {
      configured.hostname = window.location.hostname || "localhost";
    } else if (Platform.OS !== "web" && isLocalNetworkHost(configured.hostname)) {
      // Expo Go exposes the Metro host in different manifest fields depending
      // on the SDK/build.  0.0.0.0 is a bind address, never a client address.
      const legacyManifest = Constants.manifest as { debuggerHost?: string } | null;
      const expoHost = (
        Constants.expoConfig?.hostUri
        ?? legacyManifest?.debuggerHost
      )?.split(":")[0];
      if (expoHost && expoHost !== "localhost" && expoHost !== "127.0.0.1") configured.hostname = expoHost;
    }
    return configured.toString().replace(/\/$/, "");
  } catch {
    return configuredApiUrl;
  }
}

function isLocalNetworkHost(hostname: string): boolean {
  if (["0.0.0.0", "localhost", "127.0.0.1"].includes(hostname)) return true;
  const octets = hostname.split(".").map(Number);
  if (octets.length !== 4 || octets.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  return octets[0] === 10 || (octets[0] === 192 && octets[1] === 168) || (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31);
}

export const API_BASE_URL = resolveApiBaseUrl();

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

function isFormDataBody(body: unknown): body is FormData {
  if (body == null || typeof body !== "object") return false;
  if (typeof FormData !== "undefined" && body instanceof FormData) return true;
  return body.constructor?.name === "FormData";
}

function throwIfApiErrorPayload(
  payload: unknown,
  status: number,
  pathOrUrl: string,
): never {
  const error = payload as ApiErrorBody | null;
  throw new ApiError(
    error?.error?.message
      ?? (status === 404
        ? `المسار غير موجود (${pathOrUrl})`
        : `الخدمة أعادت خطأ HTTP ${status}`),
    error?.error?.code ?? "NETWORK_ERROR",
    status,
    error?.error?.details ?? {},
  );
}

function parseJsonBody(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

async function uploadNativeMultipart<T>(
  path: string,
  uri: string,
  fileName: string,
  mimeType: string,
  fields: Record<string, string | undefined>,
  hasRetried = false,
): Promise<T> {
  const accessToken = await getStoredItem(ACCESS_KEY);
  const parameters = Object.fromEntries(
    Object.entries(fields).filter((entry): entry is [string, string] => Boolean(entry[1])),
  );
  try {
    const response = await new ExpoFile(uri).upload(`${API_BASE_URL}${path}`, {
      httpMethod: "POST",
      uploadType: UploadType.MULTIPART,
      fieldName: "file",
      mimeType,
      parameters: { ...parameters, filename: fileName },
      headers: {
        Accept: "application/json",
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
    });
    if (response.status === 401 && !hasRetried && (await refreshAccessToken())) {
      return uploadNativeMultipart<T>(path, uri, fileName, mimeType, fields, true);
    }
    const payload = parseJsonBody(response.body);
    if (response.status < 200 || response.status >= 300) {
      throwIfApiErrorPayload(payload, response.status, path);
    }
    return payload as T;
  } catch (cause: unknown) {
    if (cause instanceof ApiError) throw cause;
    throw new ApiError(
      `تعذر رفع الملف إلى الخادم (${API_BASE_URL}). تأكد من تشغيل Django واتصال الجهاز بالشبكة نفسها.`,
      "SERVICE_UNREACHABLE",
      0,
    );
  }
}

async function performRequest<T>(
  pathOrUrl: string,
  options: RequestOptions,
  hasRetried = false,
): Promise<T> {
  const { auth = true, ...init } = options;
  const headers = new Headers(init.headers);
  headers.set("Accept", "application/json");
  if (init.body !== undefined && !isFormDataBody(init.body)) {
    headers.set("Content-Type", "application/json");
  }
  const accessToken = auth ? await getStoredItem(ACCESS_KEY) : null;
  if (accessToken) headers.set("Authorization", `Bearer ${accessToken}`);

  const body =
    init.body === undefined
      ? undefined
      : isFormDataBody(init.body)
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
      throwIfApiErrorPayload(payload, response.status, pathOrUrl);
    }
    return payload as T;
  }).catch((cause: unknown) => {
    if (cause instanceof ApiError) throw cause;
    throw new ApiError(
      `تعذر الوصول إلى الخادم (${API_BASE_URL}). تأكد من تشغيل Django واتصال الجهاز بالشبكة نفسها.`,
      "SERVICE_UNREACHABLE",
      0,
    );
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
    requestOtp: (identity: string, flow: "login" | "register" = "login") =>
      request<{ message: string }>("/auth/otp/request", {
        method: "POST",
        auth: false,
        body: { identity, flow },
      }),
    verifyOtp: (identity: string, code: string, name?: string, accountType?: RegistrationInput["accountType"]) =>
      request<AuthSession>("/auth/otp/verify", {
        method: "POST",
        auth: false,
        body: { identity, code, ...(name ? { name } : {}), ...(accountType ? { accountType } : {}) },
      }),
    googleLogin: (idToken: string) =>
      request<AuthSession>("/auth/google", { method: "POST", auth: false, body: { idToken } }),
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
    reactivate: () => request<User>("/me/reactivate", { method: "POST" }),
    updateMe: (changes: { bio?: string; profileImageId?: number | null }) => request<User>("/me", { method: "PATCH", body: changes }),
    deleteAccount: () => request<void>("/me", { method: "DELETE" }),
    requestEmailVerification: (email: string) => request<{ message: string }>("/me/email/otp/request", { method: "POST", body: { email } }),
    verifyEmail: (email: string, code: string) => request<User>("/me/email/otp/verify", { method: "POST", body: { email, code } }),
    requestPhoneVerification: (phone: string) => request<{ message: string }>("/me/phone/otp/request", { method: "POST", body: { phone } }),
    verifyPhone: (phone: string, code: string) => request<User>("/me/phone/otp/verify", { method: "POST", body: { phone, code } }),
    submitVerification: (input: { name: string; nationalId: string; address: string; phone: string; practiceAddress?: string; legalName?: string; registrationNumber?: string; officePhone?: string; officeAddress?: string; latitude?: number; longitude?: number; identityFrontAttachmentId: number; identityBackAttachmentId: number; selfieFrontAttachmentId: number; selfieLeftAttachmentId: number; selfieRightAttachmentId: number; barCardAttachmentId?: number; officeLicenseAttachmentId?: number }) =>
      request<{ status: string; message: string }>("/me/verification", { method: "POST", body: input }),
  },
  consultations: {
    create: (input: { specialty: Specialty; initialPrice: number; attachmentIds?: number[]; lawyerServiceId?: number }) =>
      request<Consultation>("/consultations", { method: "POST", body: input }),
    mine: async (status?: ConsultationStatus, cursor?: string) => {
      const key = `consultations.${status ?? "all"}.${cursor ?? "first"}`;
      try {
        const page = await request<Page<Consultation>>(`/consultations/mine${queryString({ status, cursor, page_size: 20 })}`);
        if (!cursor) await writeLocalCache(key, page);
        return page;
      } catch (error) {
        const cached = !cursor ? await readLocalCache<Page<Consultation>>(key) : null;
        if (cached) return cached;
        throw error;
      }
    },
    detail: (id: string, actingLawyerId?: string) => request<Consultation>(`/consultations/${id}`, actingLawyerId ? { headers: { "X-Acting-Lawyer-Id": actingLawyerId } } : {}),
    delete: (id: string) => request<void>(`/consultations/${id}`, { method: "DELETE" }),
    cancel: (id: string, reason: string) => request<Consultation>(`/consultations/${id}/cancel`, { method: "POST", body: { reason } }),
    updateRevision: (id: string, input: { title: string; description: string }) => request<Consultation>(`/consultations/${id}/revision`, { method: "PATCH", body: input }),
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
      request<ConsultationOffer>(`/lawyer/consultations/${id}/accept`, {
        method: "POST",
        body: { price },
      }),
    offers: (id: string) => request<ConsultationOffer[]>(`/consultations/${id}/offers`),
    submitOffer: (id: string, amount: number, message = "") => request<ConsultationOffer>(`/consultations/${id}/offers`, { method: "POST", body: { amount, message } }),
    acceptOffer: (id: string, offerId: number) => request<Consultation>(`/consultations/${id}/offers/${offerId}/accept`, { method: "POST" }),
    rejectOffer: (id: string, offerId: number) => request<ConsultationOffer>(`/consultations/${id}/offers/${offerId}/reject`, { method: "POST" }),
    updateBudget: (id: string, amount: number) => request<Consultation>(`/consultations/${id}/budget`, { method: "PATCH", body: { amount } }),
    lawyerMine: (status?: ConsultationStatus, cursor?: string) =>
      request<Page<Consultation>>(
        `/lawyer/consultations/mine${queryString({ status, cursor, page_size: 20 })}`,
      ),
  },
  services: {
    list: async (specialty?: Specialty, cursor?: string, provider?: "LAWYER" | "OFFICE") => {
      const key = `services.${specialty ?? "all"}.${provider ?? "all"}`;
      try {
        const page = await request<Page<LawyerService>>(`/services${queryString({ specialty, provider, cursor, page_size: 20 })}`);
        if (!cursor) await writeLocalCache(key, page);
        return page;
      } catch (error) {
        const cached = !cursor ? await readLocalCache<Page<LawyerService>>(key) : null;
        if (cached) return cached;
        throw error;
      }
    },
    detail: (id: number) => request<LawyerService>(`/services/${id}`),
  },
  payments: {
    mine: (cursor?: string) =>
      request<Page<Payment>>(`/payments/mine${queryString({ cursor, page_size: 20 })}`),
    start: (id: string, method: PaymentMethod) =>
      request<CheckoutResponse>(`/consultations/${id}/payments`, {
        method: "POST",
        body: { method },
      }),
    submitProof: (id: string, input: { method: PaymentMethod; amount: number; paymentDetails: string; proofAttachmentId: number }) =>
      request<{ paymentId: number; status: PaymentStatus; message: string }>(`/consultations/${id}/payments/proof`, { method: "POST", body: input }),
    status: (id: string) =>
      request<PaymentStatusResponse>(`/consultations/${id}/payment-status`),
    mockPay: (providerRef: string) =>
      request<{ received: boolean; duplicate?: boolean }>(`/dev/mock-pay/${encodeURIComponent(providerRef)}`, {
        method: "POST",
        auth: false,
      }),
  },
  chat: {
    messages: (id: string, cursor?: string, actingLawyerId?: string) =>
      request<Page<Message>>(
        `/consultations/${id}/messages${queryString({ cursor, page_size: 30 })}`,
        actingLawyerId ? { headers: { "X-Acting-Lawyer-Id": actingLawyerId } } : {},
      ),
    send: (id: string, input: { text?: string; attachmentId?: number }, actingLawyerId?: string) =>
      request<Message>(`/consultations/${id}/messages`, { method: "POST", body: input, ...(actingLawyerId ? { headers: { "X-Acting-Lawyer-Id": actingLawyerId } } : {}) }),
    unread: () => request<{ total: number; consultations: Array<{ consultationId: string; unreadCount: number }> }>("/chat/unread"),
  },
  professionalChat: {
    directory: (filters: { q?: string; specialty?: Specialty; governorate?: string; city?: string; latitude?: number; longitude?: number } = {}) => request<ProfessionalContact[]>(`/professional-chat/directory${queryString(filters)}`),
    conversations: () => request<ProfessionalConversation[]>("/professional-chat/conversations"),
    start: (userId: string) => request<ProfessionalConversation>("/professional-chat/conversations", { method: "POST", body: { userId } }),
    messages: (id: string, cursor?: string) => request<Page<ProfessionalMessage>>(`/professional-chat/conversations/${id}/messages${queryString({ cursor, page_size: 40 })}`),
    send: (id: string, text: string) => request<ProfessionalMessage>(`/professional-chat/conversations/${id}/messages`, { method: "POST", body: { text } }),
  },
  professionalFiles: {
    list: (cursor?: string) => request<Page<ProfessionalFileRecord>>(`/professional-files${queryString({ cursor, page_size: 30 })}`),
  },
  uploads: {
    presign: (input: {
      kind: "DOCUMENT" | "PDF" | "IMAGE" | "VOICE";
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
    directUpload: (uri: string, fileName: string, mimeType: string, kind: "DOCUMENT" | "IMAGE" | "VOICE" | "PDF" = "DOCUMENT", purpose?: "CHAT" | "VERIFICATION") => {
      if (Platform.OS !== "web") {
        return uploadNativeMultipart<{ verified: boolean; attachmentId: number }>(
          "/uploads/direct",
          uri,
          fileName,
          mimeType,
          { kind, purpose },
        );
      }
      return fetch(uri).then((response) => response.blob()).then((blob) => {
        const form = new FormData();
        form.append("file", new globalThis.File([blob], fileName, { type: mimeType }));
        form.append("kind", kind);
        if (purpose) form.append("purpose", purpose);
        return request<{ verified: boolean; attachmentId: number }>("/uploads/direct", { method: "POST", body: form });
      });
    },
    download: (id: number, actingLawyerId?: string) =>
      request<{ downloadUrl: string; expiresIn: number }>(`/uploads/${id}/download`, actingLawyerId ? { headers: { "X-Acting-Lawyer-Id": actingLawyerId } } : {}),
  },
  notifications: {
    list: async (cursor?: string) => {
      const session = await readStoredSession();
      const key = `notifications.${session?.user.id ?? "guest"}`;
      try {
        const page = await request<Page<Notification>>(`/notifications${queryString({ cursor, page_size: 20 })}`);
        if (!cursor) await writeLocalCache(key, page);
        return page;
      } catch (error) {
        const cached = !cursor ? await readLocalCache<Page<Notification>>(key) : null;
        if (cached) return cached;
        throw error;
      }
    },
    unreadCount: () => request<{ count: number }>("/notifications/unread-count"),
    readAll: () => request<{ marked: boolean }>("/notifications/read-all", { method: "POST" }),
    registerDevice: (expoPushToken: string, platform = "EXPO") =>
      request<{ registered: boolean }>("/devices", {
        method: "POST",
        body: { expoPushToken, platform },
      }),
  },
  admin: {
    stats: () => request<AdminStats>("/admin/stats"),
    systemHealth: () => request<AdminSystemHealth>("/admin/system-health"),
      analytics: (selection: "1m" | "6m" | "1y" | "all" | { from: string; to: string }) =>
        request<AdminAnalytics>(`/admin/analytics${queryString(typeof selection === "string" ? { period: selection } : selection)}`),
      report: () => request<AdminReportData>("/admin/report"),
    services: () => request<AdminServiceList>("/admin/services"),
    moderateService: (id: number, action: "approve" | "reject", reason = "") => request<LawyerService>(`/admin/services/${id}`, { method: "PATCH", body: { action, reason } }),
    auditLog: (cursor?: string, action?: string) => request<Page<AdminAuditRecord>>(`/admin/audit-log${queryString({ cursor, action, page_size: 30 })}`),
    users: (role?: string, search?: string, cursor?: string, verified?: "true" | "false") =>
      request<Page<AdminUserRecord>>(`/admin/users${queryString({ role, search, cursor, verified, page_size: 20 })}`),
    userDetail: (userId: string) => request<AdminUserDetail>(`/admin/users/${userId}`),
    deleteUser: (userId: string) => request<{ id: string; deleted: boolean }>(`/admin/users/${userId}`, { method: "DELETE" }),
      finance: (report = false) => request<AdminFinanceData>(`/admin/finance${queryString({ report: report ? 1 : undefined })}`),
    requestPlatformWithdrawal: (input: { amount: number; method: "BANK" | "WALLET" | "CARD"; destination: string }) =>
      request<PlatformWithdrawalItem>("/admin/platform-withdrawals", { method: "POST", body: input }),
    settlePlatformWithdrawal: (id: number, action: "paid" | "reject") =>
      request<PlatformWithdrawalItem>(`/admin/platform-withdrawals/${id}/${action}`, { method: "POST" }),
    financeAction: (kind: string, id: number, action: "approve" | "reject" | "paid") =>
      request<{ id: number; status: string }>(`/admin/finance/${kind}/${id}/${action}`, { method: "POST" }),
    verifications: () => request<{ results: AdminVerificationItem[] }>("/admin/verifications"),
    verifyIdentity: (userId: string) => request<{ userId: string; verified: boolean }>(`/admin/verifications/${userId}/verify`, { method: "POST" }),
    reviewVerificationDocument: (userId: string, field: string, action: "approve" | "resubmit", reason = "") => request<{ userId: string; field: string; action: string; reason: string }>(`/admin/verifications/${userId}/request-resubmission`, { method: "POST", body: { field, action, reason } }),
    lawyers: (cursor?: string) =>
      request<Page<LawyerRecord>>(`/admin/lawyers${queryString({ cursor, page_size: 20 })}`),
    lawOffices: () => request<{ results: LawOfficeRecord[] }>("/admin/law-offices"),
    lawOfficeReport: (officeId: string) => request<AdminLawOfficeReport>(`/admin/law-offices/${officeId}/report`),
    createLawOffice: (input: { phone: string; email?: string; name: string; legalName: string; registrationNumber: string; officePhone: string; officeAddress: string }) =>
      request<{ id: string; legalName: string; isActive: boolean }>("/admin/law-offices", { method: "POST", body: input }),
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
    consultations: (status?: string, cursor?: string, specialty?: Specialty, search?: string) =>
      request<Page<Consultation>>(`/admin/consultations${queryString({ status, specialty, search, cursor, page_size: 20 })}`),
    consultationAction: (id: string, action: "delete" | "request_edit", reason: string) =>
      request<Consultation>(`/admin/consultations/${id}`, { method: "PATCH", body: { action, reason } }),
      transactions: (cursor?: string) =>
        request<Page<TransactionRecord>>(`/admin/transactions${queryString({ cursor, page_size: 20 })}`),
      paymentDetail: (id: number) => request<TransactionRecord>(`/admin/payments/${id}`),
      transactionsReport: () => request<TransactionRecord[]>("/admin/transactions?report=1"),
    refund: (paymentId: number) =>
      request<{ id: string; status: "REFUNDED" }>(`/admin/payments/${paymentId}/refund`, { method: "POST" }),
  },
  lawOffice: {
    dashboard: (period = "6m", from?: string, to?: string) => request<LawOfficeDashboard>(`/law-office/dashboard${queryString({ period, from, to })}`),
    lawyers: () => request<LawOfficeLawyersResponse>("/law-office/lawyers"),
    services: () => request<LawyerService[]>("/law-office/services"),
    createService: (input: Pick<LawyerService, "title" | "details" | "specialty" | "backgroundColor"> & { specialties: Specialty[] }) => request<LawyerService>("/law-office/services", { method: "POST", body: input }),
    updateService: (id: number, input: Partial<Pick<LawyerService, "title" | "details" | "specialty" | "backgroundColor" | "isActive"> & { specialties: Specialty[] }>) => request<LawyerService>(`/law-office/services/${id}`, { method: "PATCH", body: input }),
    deleteService: (id: number) => request<void>(`/law-office/services/${id}`, { method: "DELETE" }),
    addLawyer: (input: { name?: string; phone: string; barNumber?: string; existing?: boolean }) => request<{ id: string; name: string; phone: string; reviewStatus: string; isActive: boolean; pendingAdminApproval?: boolean }>("/law-office/lawyers", { method: "POST", body: input }),
    removeLawyer: (lawyerId: string) => request<void>(`/law-office/lawyers/${lawyerId}`, { method: "DELETE" }),
      earnings: (report = false, period?: { year?: string; month?: string; from?: string; to?: string }) => request<OfficeFinanceSummary>(`/law-office/earnings${queryString({ report: report ? 1 : undefined, ...period })}`),
    requestWithdrawal: (input: { amount: number; method: "BANK" | "WALLET" | "CARD"; destination: string }) =>
      request<WithdrawalRequest>("/law-office/withdrawals", { method: "POST", body: input }),
    activateLawyer: (lawyerId: string) =>
      request<{ id: string; isActive: boolean }>(`/law-office/lawyers/${lawyerId}/activate`, {
        method: "POST",
      }),
    lawyerFeed: (lawyerId: string, specialty?: Specialty, cursor?: string) =>
      request<Page<Consultation>>(`/law-office/lawyers/${lawyerId}/feed${queryString({ specialty, cursor, page_size: 20 })}`),
    lawyerConsultations: (lawyerId: string, status?: ConsultationStatus, cursor?: string) =>
      request<Page<Consultation>>(`/law-office/lawyers/${lawyerId}/consultations${queryString({ status, cursor, page_size: 20 })}`),
    acceptAsLawyer: (lawyerId: string, consultationId: string, price: number) =>
      request<Consultation>(`/law-office/lawyers/${lawyerId}/consultations/${consultationId}/accept`, { method: "POST", body: { price } }),
    completeAsLawyer: (lawyerId: string, consultationId: string) =>
      request<Consultation>(`/law-office/lawyers/${lawyerId}/consultations/${consultationId}/complete`, { method: "POST" }),
  },
  payout: {
    get: () => request<PayoutProfile | null>("/account/payout-details"),
    save: (input: Omit<PayoutProfile, "confirmedByUser" | "confirmedAt" | "updatedAt"> & { confirmedByUser: true; cvv?: string }) => request<PayoutProfile>("/account/payout-details", { method: "PUT", body: input }),
  },
  lawyer: {
    profile: () => request<LawyerProfile>("/lawyer/profile"),
    updateProfile: (changes: { bio?: string; services?: string[]; specialties?: Specialty[]; profileImageId?: number | null; credentialTitle?: string }) =>
      request<LawyerProfile>("/lawyer/profile", { method: "PATCH", body: changes }),
    services: () => request<LawyerService[]>("/lawyer/services"),
    createService: (input: Pick<LawyerService, "title" | "details" | "specialty" | "backgroundColor"> & { specialties?: Specialty[] }) =>
      request<LawyerService>("/lawyer/services", { method: "POST", body: input }),
    updateService: (id: number, input: Partial<Pick<LawyerService, "title" | "details" | "specialty" | "backgroundColor" | "isActive"> & { specialties?: Specialty[] }>) =>
      request<LawyerService>(`/lawyer/services/${id}`, { method: "PATCH", body: input }),
    deleteService: (id: number) => request<void>(`/lawyer/services/${id}`, { method: "DELETE" }),
    calendar: () => request<LawyerCalendarEvent[]>("/lawyer/calendar"),
    createCalendarEvent: (input: Pick<LawyerCalendarEvent, "title" | "description" | "startAt" | "endAt" | "allDay" | "reminderMinutes">) =>
      request<LawyerCalendarEvent>("/lawyer/calendar", { method: "POST", body: input }),
    updateCalendarEvent: (id: number, input: Partial<Pick<LawyerCalendarEvent, "title" | "description" | "startAt" | "endAt" | "allDay" | "reminderMinutes">>) =>
      request<LawyerCalendarEvent>(`/lawyer/calendar/${id}`, { method: "PATCH", body: input }),
    deleteCalendarEvent: (id: number) => request<void>(`/lawyer/calendar/${id}`, { method: "DELETE" }),
    profileConsultations: (status: "ACTIVE" | "COMPLETED" | "IN_PROGRESS", cursor?: string) =>
      request<Page<Consultation>>(`/lawyer/profile/consultations${queryString({ status, cursor, page_size: 20 })}`),
      earnings: (report = false, period?: { year?: string; month?: string; from?: string; to?: string }) => request<LawyerFinanceSummary>(`/lawyer/earnings${queryString({ report: report ? 1 : undefined, ...period })}`),
    requestWithdrawal: (input: { amount: number; method: "BANK" | "WALLET" | "CARD"; destination: string }) =>
      request<WithdrawalRequest>("/lawyer/withdrawals", { method: "POST", body: input }),
    withdrawals: (cursor?: string) => request<Page<WithdrawalRequest>>(`/lawyer/withdrawals${queryString({ cursor, page_size: 20 })}`),
  },
};

export async function registerForPushNotifications(): Promise<"local" | "push"> {
  if (Platform.OS === "web") {
    if (!("Notification" in globalThis)) throw new Error("المتصفح الحالي لا يدعم تنبيهات سطح المكتب.");
    const permission = await globalThis.Notification.requestPermission();
    if (permission !== "granted") throw new Error("اسمح بإشعارات المتصفح من إعدادات الموقع ثم أعد المحاولة.");
    return "local";
  }
  if (Constants.appOwnership === "expo") return "local";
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
  if (!projectId) return "local";
  try {
    const token = await Notifications.getExpoPushTokenAsync({ projectId });
    await api.notifications.registerDevice(token.data);
    return "push";
  } catch {
    return "local";
  }
}

export async function uploadFile(
  uri: string,
  uploadUrl: string,
  mimeType: string,
  sourceFile?: Blob,
): Promise<void> {
  const resolvedUploadUrl = resolveLocalServiceUrl(uploadUrl);
  if (Platform.OS === "web") {
    try {
      const file = sourceFile ?? await (await fetch(uri)).blob();
      if (!file.size) {
        throw new ApiError("الملف المختار فارغ أو لم يتمكن المتصفح من قراءته.", "EMPTY_UPLOAD", 0);
      }
      const response = await fetch(resolvedUploadUrl, {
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

  const response = await new ExpoFile(uri).upload(resolvedUploadUrl, {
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

/** Read a local file size without materialising it through React Native's Blob store. */
export async function getLocalFileSize(uri: string, fallback?: number): Promise<number> {
  if (fallback && fallback > 0) return fallback;
  if (Platform.OS !== "web") {
    return new ExpoFile(uri).size;
  }
  return (await (await fetch(uri)).blob()).size;
}

function resolveLocalServiceUrl(rawUrl: string): string {
  try {
    const url = new URL(rawUrl);
    if (isLocalNetworkHost(url.hostname)) {
      const host = Platform.OS === "web" && typeof window !== "undefined"
        ? window.location.hostname
        : Constants.expoConfig?.hostUri?.split(":")[0];
      if (host) url.hostname = host;
    }
    return url.toString();
  } catch {
    return rawUrl;
  }
}

export function chatWebSocketUrl(consultationId: string): string {
  const origin = API_BASE_URL.replace(/\/api\/v1$/, "").replace(/^http/, "ws");
  return `${origin}/ws/chat/${consultationId}/`;
}

export function negotiationWebSocketUrl(consultationId: string): string {
  const origin = API_BASE_URL.replace(/\/api\/v1$/, "").replace(/^http/, "ws");
  return `${origin}/ws/consultation-negotiation/${consultationId}/`;
}

export async function connectNegotiation(
  consultationId: string,
  onFrame: (frame: { type: string; data?: unknown }) => void,
): Promise<WebSocket> {
  const token = await getStoredItem(ACCESS_KEY);
  if (!token) throw new ApiError("سجل الدخول لمتابعة التفاوض", "AUTHENTICATION_REQUIRED", 401);
  const socket = new WebSocket(negotiationWebSocketUrl(consultationId));
  socket.onopen = () => { socket.send(JSON.stringify({ type: "auth", token })); onFrame({ type: "socket:open" }); };
  socket.onclose = () => onFrame({ type: "socket:close" });
  socket.onerror = () => onFrame({ type: "socket:close" });
  socket.onmessage = (event) => { try { onFrame(JSON.parse(String(event.data)) as { type: string; data?: unknown }); } catch { /* ignore malformed frames */ } };
  return socket;
}

export function professionalChatWebSocketUrl(conversationId: string): string {
  const origin = API_BASE_URL.replace(/\/api\/v1$/, "").replace(/^http/, "ws");
  return `${origin}/ws/professional-chat/${conversationId}/`;
}

export async function connectChat(
  consultationId: string,
  onFrame: (frame: { type: string; data?: unknown }) => void,
  actingLawyerId?: string,
): Promise<WebSocket> {
  const token = await getStoredItem(ACCESS_KEY);
  if (!token) throw new ApiError("سجل الدخول لمتابعة المحادثة", "AUTHENTICATION_REQUIRED", 401);
  const socket = new WebSocket(chatWebSocketUrl(consultationId));
  socket.onopen = () => {
    socket.send(JSON.stringify({ type: "auth", token, ...(actingLawyerId ? { actingLawyerId } : {}) }));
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

export async function connectProfessionalChat(
  conversationId: string,
  onFrame: (frame: { type: string; data?: unknown }) => void,
): Promise<WebSocket> {
  const token = await getStoredItem(ACCESS_KEY);
  if (!token) throw new ApiError("سجل الدخول لمتابعة المحادثة", "AUTHENTICATION_REQUIRED", 401);
  const socket = new WebSocket(professionalChatWebSocketUrl(conversationId));
  socket.onopen = () => {
    socket.send(JSON.stringify({ type: "auth", token }));
    onFrame({ type: "socket:open" });
  };
  socket.onclose = () => onFrame({ type: "socket:close" });
  socket.onerror = () => onFrame({ type: "socket:close" });
  socket.onmessage = (event) => {
    try { onFrame(JSON.parse(event.data as string)); } catch { /* ignore malformed frames */ }
  };
  return socket;
}
