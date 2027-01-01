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
  bio?: string;
  profileImageId?: number | null;
  isVerified?: boolean;
  phone?: string | null;
  email?: string | null;
  accountStatus?: "ACTIVE" | "INACTIVE_REVIEW" | "DELETED" | "PENDING_ADMIN_APPROVAL" | "PENDING_OFFICE_APPROVAL" | "REJECTED";
  needsDataReview?: boolean;
  dateJoined?: string;
  phoneVerified?: boolean;
  emailVerified?: boolean;
  identityProfile?: {
    nationalId: string;
    address: string;
    verified: boolean;
    verifiedAt?: string | null;
    verificationIssues?: Record<string, string>;
    frontAttachmentId: number;
    backAttachmentId: number | null;
    selfieFrontAttachmentId: number | null;
    selfieLeftAttachmentId: number | null;
    selfieRightAttachmentId: number | null;
  } | null;
  officeProfile?: {
    legalName: string;
    registrationNumber: string;
    phone: string;
    address: string;
    isApproved: boolean;
    isActive: boolean;
    ratingAvg: number | string;
    createdAt: string;
  } | null;
  registrationAttachmentIds?: { barCardAttachmentId?: number | null; officeLicenseAttachmentId?: number | null };
  lawyerAccount?: {
    barNumber: string;
    barRegistrationDate?: string | null;
    practiceAddress: string;
    reviewStatus: "PENDING" | "APPROVED" | "REJECTED";
    isActive: boolean;
    officeName: string | null;
  } | null;
  registrationDocuments?: Array<{
    kind: string;
    attachmentId: number;
    fileName: string;
    verified: boolean;
    createdAt: string;
  }>;
}

export interface AuthSession {
  accessToken: string;
  refreshToken: string;
  user: User;
}

export type RegistrationInput = {
  accountType: "CLIENT" | "LAWYER";
  acceptedPrivacy: boolean;
  name: string;
  nationalId: string;
  address: string;
  identityFrontAttachmentId: number;
  identityBackAttachmentId: number;
  selfieFrontAttachmentId: number;
  selfieLeftAttachmentId: number;
  selfieRightAttachmentId: number;
  specialties?: Specialty[];
  verified?: boolean;
  governorate?: string;
  city?: string;
  barNumber?: string;
  barRegistrationDate?: string;
  yearsExperience?: number;
  practiceAddress?: string;
  barCardAttachmentId?: number;
  isFreelance?: boolean;
  officeName?: string;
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
  isActive?: boolean;
  verificationStatus?: "VERIFIED" | "REJECTED" | "PENDING_ADMIN_APPROVAL" | "PENDING_DATA";
  identityVerified?: boolean;
  phoneVerified?: boolean;
  emailVerified?: boolean;
  barCardVerified?: boolean;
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
  licenseAttachmentId: number | null;
}
export interface AdminLawOfficeReport { office: { id: string; name: string; phone: string; address: string; registrationNumber: string; active: boolean; approved: boolean; rating: number | string }; lawyers: Array<{ id: string; name: string; phone: string | null; barNumber: string; specialties: Specialty[]; active: boolean; rating: number | string; completed: number; activeCases: number }>; clients: Array<{ id: string; name: string; phone: string | null; consultationCount: number }>; consultations: Array<{ id: string; publicNumber: number; title: string; status: ConsultationStatus; specialty: Specialty; client: string; lawyer: string; createdAt: string }> }

export interface Consultation {
  id: string;
  publicNumber: number;
  clientName?: string;
  lawyerName?: string | null;
  lawyerOfficeName?: string | null;
  lawyerFreelance?: boolean;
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
  clientBudget?: number | null;
  currency: "EGP" | string;
  lockedAt?: string | null;
  paymentDeadline: string | null;
  paidAt: string | null;
  completedAt: string | null;
  cancellationReason?: string;
  revisionRequested?: boolean;
  revisionReason?: string;
  createdAt: string;
}

export interface ConsultationOffer {
  id: number;
  lawyer: string;
  lawyerName: string;
  lawyerRating?: number | string | null;
  amount: number;
  message: string;
  status: "PROPOSED" | "ACCEPTED" | "REJECTED";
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
  barRegistrationDate?: string | null;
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
  yearsExperience?: number;
  monthlyCompletions?: Array<{ month: string; completed: number }>;
}

export interface LawyerService {
  id: number;
  lawyerId: string;
  lawyerName: string;
  officeName: string | null;
  lawyerFreelance: boolean;
  providerType: "LAWYER" | "OFFICE";
  lawyerAddress: string;
  lawyerRatingAvg: number | string;
  lawyerVerified: boolean;
  title: string;
  details: string;
  specialty: Specialty;
  specialties?: Specialty[];
  backgroundColor: string;
  isActive: boolean;
  viewCount: number;
  consultationCount: number;
  moderationStatus: "PENDING" | "APPROVED" | "REJECTED";
  rejectionReason: string;
  createdAt: string;
  updatedAt: string;
}

export interface LawyerCalendarEvent {
  id: number;
  title: string;
  description: string;
  startAt: string;
  endAt: string | null;
  allDay: boolean;
  reminderMinutes: number;
  createdAt: string;
  updatedAt: string;
}

export interface LawyerEarning {
  id: number;
  grossAmount: number;
  commissionAmount: number;
  officeAmount: number;
  netAmount: number;
  status: "PENDING" | "AVAILABLE" | "REVERSED";
  consultationNumber: number;
  consultationTitle: string;
  createdAt: string;
}

export interface WithdrawalRequest {
  id: number;
  amount: number;
  method: "BANK" | "WALLET" | "CARD";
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
  officeShareTotal: number;
  totalBalance: number;
  pendingBalance: number;
  availableBalance: number;
  withdrawableBalance: number;
  withdrawnTotal: number;
  commissionPercent: number;
  officePercent: number;
  minimumWithdrawal: number;
  maximumWithdrawal: number;
  earnings: LawyerEarning[];
  withdrawals: WithdrawalRequest[];
}

export interface OfficeEarning {
  id: number;
  consultationId: string;
  grossAmount: number;
  platformCommission: number;
  officeAmount: number;
  status: "PENDING" | "AVAILABLE" | "REVERSED";
  consultationNumber: number;
  consultationTitle: string;
  lawyerName: string;
  createdAt: string;
}

export interface OfficeFinanceSummary {
  grossEarnings: number;
  platformCommission: number;
  officeEarnings: number;
  totalBalance: number;
  pendingBalance: number;
  availableBalance: number;
  withdrawableBalance: number;
  withdrawnTotal: number;
  commissionPercent: number;
  officePercent: number;
  minimumWithdrawal: number;
  maximumWithdrawal: number;
  earnings: OfficeEarning[];
  withdrawals: WithdrawalRequest[];
}

export type LawyerFeedItem = Pick<
  Consultation,
  "id" | "publicNumber" | "specialty" | "title" | "description" | "attachmentIds" | "status" | "clientBudget" | "createdAt"
>;

export interface Payment {
  id: number;
  consultationId: string;
  consultationNumber: number;
  consultationTitle: string;
  amount: number;
  currency: string;
  method: PaymentMethod;
  provider: string;
  providerRef: string;
  status: PaymentStatus;
  createdAt: string;
  clientPaymentDetails?: string;
  proofAttachmentId?: number | null;
  recipientPaymentDetails?: PaymentStatusResponse["recipientPaymentDetails"];
}

export interface PaymentStatusResponse {
  status: PaymentState;
  consultationStatus: ConsultationStatus;
  recipientPaymentDetails?: {
    method: "WALLET" | "BANK" | "CARD";
    accountName: string;
    accountNumber: string;
    bankName: string;
    iban: string;
    cardNumber: string;
    cardExpiry: string;
  };
}

export interface PayoutProfile {
  method: "WALLET" | "BANK" | "CARD";
  accountName: string;
  accountNumber: string;
  bankName: string;
  iban: string;
  cardNumber: string;
  cardExpiry: string;
  confirmedByUser: boolean;
  confirmedAt: string | null;
  updatedAt: string;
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
  delivered?: boolean;
  read?: boolean;
  voiceDuration?: number | null;
}

export interface ProfessionalContact {
  id: string;
  name: string;
  role: "LAWYER" | "LAW_OFFICE";
  location?: string;
  specialties?: Specialty[];
  verified?: boolean;
}

export interface ProfessionalMessage {
  id: number;
  senderName: string;
  text: string;
  createdAt: string;
  delivered: boolean;
  read: boolean;
}

export interface ProfessionalConversation {
  id: string;
  otherUserId: string;
  otherUserName: string;
  otherUserRole: "LAWYER" | "LAW_OFFICE";
  lastMessage: { id: number; text: string; senderName: string; createdAt: string; read: boolean } | null;
  updatedAt: string;
}

export interface ProfessionalFileRecord {
  id: number;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
  consultation: {
    id: string;
    publicNumber: number;
    title: string;
    specialty: string;
    status: string;
    createdAt: string;
  };
  owner: { id: string; name: string; phone: string | null; email: string | null };
  assignedLawyer: { id: string | null; name: string | null };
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
  totalUsers: number;
  totalLawyers: number;
  totalOffices: number;
  pendingIdentities: number;
  totalClients: number;
}

export interface AdminAnalyticsPoint {
  period: string;
  clients: number;
  lawyers: number;
  offices: number;
  consultations: number;
  completedConsultations: number;
  activeConsultations: number;
  awaitingPaymentConsultations: number;
  cancelledConsultations: number;
  expiredConsultations: number;
  paidAmount: number;
  refundedAmount: number;
  failedPaymentAmount: number;
  platformCommission: number;
  lawyerEarnings: number;
  officeEarnings: number;
  pendingEarnings: number;
  pendingOfficeEarnings: number;
  withdrawalsPaid: number;
  pendingWithdrawals: number;
}

export interface AdminMetricComparison { current: number; previous: number; changePercent: number; direction: "UP" | "DOWN" | "FLAT" }
export interface AdminPerformance { revenue: number; netProfit: number; platformCommissionRate: number; completionRate: number; paymentSuccessRate: number; refundRate: number; averagePaymentValue: number; newUsers: number; consultations: number; averageRating: number; refundAmount: number }
export interface AdminAnalytics {
  period: "1m" | "6m" | "1y" | "all" | "custom"; granularity: "day" | "month"; generatedAt: string;
  points: AdminAnalyticsPoint[]; consultationsBySpecialty: Array<{ specialty: Specialty; count: number }>;
  performance: AdminPerformance; comparison: Record<keyof AdminPerformance, AdminMetricComparison>;
  comparisonPeriod: { from: string; to: string };
}
export interface AdminAuditRecord { id: number; actorName: string; actorRole: string; action: string; objectType: string; objectId: string; createdAt: string }
export type ServiceHealthStatus = "UP" | "DEGRADED" | "DOWN" | "NOT_CONFIGURED";
export interface ServiceHealth { status: ServiceHealthStatus; message: string; provider?: string; version?: string; pythonVersion?: string }
export interface AdminSystemHealth { status: "UP" | "DEGRADED" | "DOWN"; checkedAt: string; services: Record<"api" | "backend" | "database" | "redis" | "celeryWorker" | "celeryBeat" | "storage" | "payments", ServiceHealth> }

export interface AdminReportData {
  generatedAt: string;
  users: { total: number; clients: number; lawyers: number; offices: number; managers: number; admins: number; active: number; pendingIdentities: number };
  consultations: { total: number; byStatus: Record<ConsultationStatus, number> };
  payments: { totalCount: number; paidVolume: number; byStatus: Record<PaymentStatus, { count: number; amount: number }> };
  earnings: { grossAmount: number; platformCommission: number; lawyerNet: number; officeNet: number; lawyerPending: number; officePending: number; lawyerAvailable: number; officeAvailable: number };
  withdrawals: Record<"PENDING" | "APPROVED" | "REJECTED" | "PAID", { lawyerCount: number; lawyerAmount: number; officeCount: number; officeAmount: number; totalAmount: number }>;
  platform: { commissionEarned: number; withdrawn: number; pendingWithdrawal: number; available: number };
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
  identitySelfieFrontAttachmentId?: number | null;
  identitySelfieLeftAttachmentId?: number | null;
  identitySelfieRightAttachmentId?: number | null;
  identityVerified?: boolean;
  barCardAttachmentId?: number | null;
}

export interface AdminFinanceSummary {
  totalPaidVolume: number;
  platformCommission: number;
  platformWithdrawable: number;
  platformReserved: number;
  platformWithdrawn: number;
  lawyerNetEarnings: number;
  officeEarnings: number;
  pendingLawyerEarnings: number;
  pendingOfficeEarnings: number;
  pendingWithdrawals: number;
  approvedWithdrawals: number;
  pendingOfficeWithdrawals: number;
  approvedOfficeWithdrawals: number;
  withdrawnLawyerTotal: number;
  withdrawnOfficeTotal: number;
  withdrawnTotal: number;
  platformCommissionPercent: number;
  officeCommissionPercent: number;
  lawyerCommissionPercent: number;
}
export interface AdminEarningItem { id: number; kind: "LAWYER_EARNING" | "OFFICE_EARNING"; recipient: string; amount: number; grossAmount: number; platformAmount: number; officeAmount: number; lawyerAmount: number; specialty: Specialty; status: "PENDING" | "AVAILABLE" | "REVERSED"; consultationNumber: number; createdAt: string }
export interface AdminWithdrawalItem { id: number; kind: "LAWYER_WITHDRAWAL" | "OFFICE_WITHDRAWAL"; recipient: string; amount: number; method: "BANK" | "WALLET" | "CARD"; destination: string; status: "PENDING" | "APPROVED" | "REJECTED" | "PAID"; createdAt: string }
export interface PlatformWithdrawalItem { id: number; amount: number; method: "BANK" | "WALLET" | "CARD"; destination: string; status: "PENDING" | "PAID" | "REJECTED"; createdBy: string; createdAt: string; paidAt: string | null }
export interface AdminFinanceData { summary: AdminFinanceSummary; earnings: AdminEarningItem[]; withdrawals: AdminWithdrawalItem[]; platformWithdrawals: PlatformWithdrawalItem[] }
export interface AdminServiceList { results: LawyerService[] }
export interface AdminVerificationItem {
  userId: string; name: string; phone: string | null; role: UserRole; phoneVerified: boolean; emailVerified: boolean;
  email: string | null; nationalId: string; address: string; barNumber?: string | null; specialties?: Specialty[]; credentialTitle?: string | null; bio?: string | null; practiceAddress?: string | null; officeName?: string | null; officeRegistrationNumber?: string | null; officePhone?: string | null; officeAddress?: string | null;
  verificationIssues: Record<string, string>;
  identityFrontAttachmentId: number; identityBackAttachmentId: number | null;
  selfieFrontAttachmentId: number | null; selfieLeftAttachmentId: number | null; selfieRightAttachmentId: number | null;
  barCardAttachmentId: number | null; submittedAt: string;
  officeLicenseAttachmentId?: number | null;
}

export interface AdminUserRecord { id: string; name: string; phone: string | null; email: string | null; role: UserRole; isActive: boolean; dateJoined: string; accountStatus: string; isVerified: boolean; needsDataReview?: boolean }
export interface AdminUserDetail extends AdminUserRecord {
  phoneVerified: boolean; emailVerified: boolean;
  identityProfile: null | { nationalId: string; address: string; verified: boolean; verifiedAt: string | null; idFrontAttachmentId: number; idBackAttachmentId: number | null; selfieFrontAttachmentId: number | null; selfieLeftAttachmentId: number | null; selfieRightAttachmentId: number | null };
  lawyerProfile: null | { barNumber: string; credentialTitle: string; bio: string; specialties: Specialty[]; ratingAvg: number | string; casesCount: number; yearsExperience: number; isActive: boolean; reviewStatus: string; profileImageAttachmentId: number | null; barCardAttachmentId: number | null };
  officeProfile: null | { legalName: string; registrationNumber: string; address: string; phone: string; isApproved: boolean; isActive: boolean; licenseAttachmentId: number | null };
}
export interface LawOfficeDashboard {
  officeName: string; isApproved: boolean; isActive: boolean; lawyerCount: number; activeLawyers: number; pendingLawyers: number;
  serviceCount: number; consultationCount: number; activeConsultations: number; awaitingPayment: number; completedConsultations: number;
  officeRatingAvg: number | string; grossPaid: number; pendingBalance: number; availableBalance: number; withdrawableBalance: number; withdrawnTotal: number;
  monthlyCompletions: Array<{ month: string; completed: number }>;
  lawyers: Array<{ id: string; name: string; phone: string | null; barNumber: string; reviewStatus: string; isActive: boolean; ratingAvg: number | string; completedConsultations: number; activeConsultations: number; servicesCount: number }>;
  services: LawyerService[];
}

export interface TransactionRecord {
  id: number;
  consultationId: string;
  consultationNumber?: number;
  consultationTitle?: string;
  clientName?: string;
  lawyerName?: string | null;
  consultationStatus?: ConsultationStatus;
  amount: number;
  currency: string;
  method: PaymentMethod;
  provider: string;
  providerRef: string;
  status: PaymentStatus;
  clientPaymentDetails?: string;
  clientConfirmedAmount?: boolean;
  proofAttachmentId?: number | null;
  proofSubmittedAt?: string | null;
  createdAt: string;
}

export interface ApiErrorBody {
  error: { code: string; message: string; details: Record<string, unknown> };
}
