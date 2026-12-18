export type UserRole = "CLIENT" | "LAWYER" | "LAW_OFFICE" | "MANAGER" | "ADMIN";

export type Specialty =
  | "CRIMINAL"
  | "CIVIL"
  | "FAMILY"
  | "COMMERCIAL"
  | "REAL_ESTATE"
  | "LABOR";

export type ConsultationStatus =
  | "AVAILABLE"
  | "LOCKED"
  | "AWAITING_PAYMENT"
  | "ACTIVE"
  | "COMPLETED"
  | "EXPIRED"
  | "CANCELLED";

export type PaymentMethod = "CARD" | "WALLET" | "FAWRY";
export type PaymentStatus = "PENDING" | "PAID" | "FAILED" | "REFUNDED";
export type PaymentState = PaymentStatus | "NONE";

export interface User {
  id: string;
  role: UserRole;
  name: string;
  phone?: string | null;
  email?: string | null;
  accountStatus?: "ACTIVE" | "PENDING_ADMIN_APPROVAL" | "PENDING_OFFICE_APPROVAL" | "REJECTED";
}

export interface AuthSession {
  accessToken: string;
  refreshToken: string;
  user: User;
}

export type RegistrationInput = {
  accountType: "CLIENT" | "LAWYER" | "LAW_OFFICE";
  acceptedPrivacy: boolean;
  name: string;
  nationalId: string;
  address: string;
  identityFrontAttachmentId: number;
  identityBackAttachmentId?: number;
  specialties?: Specialty[];
  barNumber?: string;
  barCardAttachmentId?: number;
  isFreelance?: boolean;
  officeRegistrationNumber?: string;
  legalName?: string;
  registrationNumber?: string;
  officePhone?: string;
  officeAddress?: string;
  officeLicenseAttachmentId?: number;
};

export interface RegistrationResponse {
  status: "COMPLETED" | "PENDING_ADMIN_APPROVAL" | "PENDING_OFFICE_APPROVAL";
  message: string;
}

export interface IdentityScanResult {
  name: string;
  address: string;
  nationalId: string;
  reviewRequired: boolean;
}

export interface LawOfficeLawyerRequest {
  id: string;
  name: string;
  phone: string | null;
  barNumber: string;
  barCardAttachmentId: number | null;
  reviewStatus: "PENDING" | "APPROVED" | "REJECTED";
}

export interface LawOfficeLawyersResponse {
  isApproved: boolean;
  isActive: boolean;
  results: LawOfficeLawyerRequest[];
}

export interface LawOfficeRecord {
  id: string;
  legalName: string;
  phone: string;
  isApproved: boolean;
  isActive: boolean;
  licenseAttachmentId: number;
}

export interface Consultation {
  id: string;
  publicNumber: number;
  clientName?: string;
  lawyerName?: string | null;
  lawyerOfficeName?: string | null;
  lawyerRatingAvg?: number | string | null;
  lawyerVerified?: boolean;
  lawyerProfileImageId?: number | null;
  lawyerOfficeRatingAvg?: number | string | null;
  rating?: { stars: number; comment: string; officeStars?: number | null; officeComment?: string | null } | null;
  specialty: Specialty;
  title: string;
  description: string;
  attachmentIds?: number[];
  status: ConsultationStatus;
  price: number | null;
  currency: "EGP" | string;
  lockedAt?: string | null;
  paymentDeadline: string | null;
  paidAt: string | null;
  completedAt: string | null;
  createdAt: string;
}

export interface LawyerReview {
  stars: number;
  comment: string;
  officeComment?: string;
  officeName?: string | null;
  consultationNumber: number;
  createdAt: string;
}

export interface LawyerProfile {
  name: string;
  bio: string;
  credentialTitle: string;
  specialties: Specialty[];
  services: string[];
  profileImageId: number | null;
  ratingAvg: string | number;
  ratingCount: number;
  casesCount: number;
  reviewStatus: "PENDING" | "APPROVED" | "REJECTED";
  isActive: boolean;
  verifiedBadge: boolean;
  phoneVerified: boolean;
  emailVerified: boolean;
  identityVerified: boolean;
  barCardVerified: boolean;
  officeName: string | null;
  joinedAt: string;
  lastSeenAt: string | null;
  completedConsultations: number;
  activeConsultations: number;
  inProgressConsultations: number;
  successRate: number;
  level: string;
  averageResponseMinutes: number | null;
  officeRatingAvg: string | number | null;
  recentRatings: LawyerReview[];
}

export interface LawyerEarning {
  id: number;
  grossAmount: number;
  commissionAmount: number;
  netAmount: number;
  status: "PENDING" | "AVAILABLE" | "REVERSED";
  consultationNumber: number;
  consultationTitle: string;
  createdAt: string;
}

export interface WithdrawalRequest {
  id: number;
  amount: number;
  method: "BANK" | "WALLET";
  destination: string;
  status: "PENDING" | "APPROVED" | "REJECTED" | "PAID";
  adminNote: string;
  createdAt: string;
  reviewedAt: string | null;
  paidAt: string | null;
}

export interface LawyerFinanceSummary {
  grossEarnings: number;
  platformCommission: number;
  totalBalance: number;
  pendingBalance: number;
  availableBalance: number;
  withdrawableBalance: number;
  withdrawnTotal: number;
  commissionPercent: number;
  minimumWithdrawal: number;
  maximumWithdrawal: number;
  earnings: LawyerEarning[];
  withdrawals: WithdrawalRequest[];
}

export type LawyerFeedItem = Pick<
  Consultation,
  "id" | "publicNumber" | "specialty" | "title" | "description" | "attachmentIds" | "status" | "createdAt"
>;

export interface Payment {
  id: number;
  consultationId: string;
  amount: number;
  currency: string;
  method: PaymentMethod;
  provider: string;
  providerRef: string;
  status: PaymentStatus;
  createdAt: string;
}

export interface PaymentStatusResponse {
  status: PaymentState;
  consultationStatus: ConsultationStatus;
}

export interface CheckoutResponse {
  paymentId: number;
  providerRef: string;
  checkoutUrl?: string;
  fawryReference?: string;
}

export interface Page<T> {
  next: string | null;
  previous: string | null;
  results: T[];
}

export interface Message {
  id: number;
  senderName: string;
  kind: "TEXT" | "VOICE" | "FILE";
  text: string;
  attachment: number | null;
  createdAt: string;
}

export interface Notification {
  id: number;
  title: string;
  body: string;
  data: Record<string, unknown>;
  readAt: string | null;
  createdAt: string;
}

export interface AdminStats {
  totalConsultations: number;
  awaitingPayment: number;
  active: number;
  totalRevenue: number;
}

export interface LawyerRecord {
  id: string;
  name: string;
  phone: string | null;
  specialties: Specialty[];
  barNumber: string;
  isActive: boolean;
  reviewStatus?: "PENDING" | "APPROVED" | "REJECTED";
  identityFrontAttachmentId?: number | null;
  identityBackAttachmentId?: number | null;
  barCardAttachmentId?: number | null;
}

export interface TransactionRecord {
  id: number;
  consultationId: string;
  amount: number;
  currency: string;
  method: PaymentMethod;
  provider: string;
  providerRef: string;
  status: PaymentStatus;
  createdAt: string;
}

export interface ApiErrorBody {
  error: { code: string; message: string; details: Record<string, unknown> };
}
