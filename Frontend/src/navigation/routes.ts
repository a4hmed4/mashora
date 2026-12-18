export const routes = {
  home: "/(tabs)" as const,
  auth: "/auth" as const,
  notifications: "/notifications" as const,
  admin: "/admin" as const,
  adminConsultations: "/admin/consultations" as const,
  lawyerFeed: "/lawyer/feed" as const,
  newConsultation: "/consultations/new" as const,
  consultation: (id: string) => ({ pathname: "/consultations/[id]" as const, params: { id } }),
  chat: (id: string) => ({ pathname: "/chat/[id]" as const, params: { id } }),
  newConsultationFor: (specialty: string) => ({ pathname: "/consultations/new" as const, params: { specialty } }),
  adminConsultationStatus: (status: "stuck" | "unpaid") => ({ pathname: "/admin/consultations" as const, params: { status } }),
} as const;
