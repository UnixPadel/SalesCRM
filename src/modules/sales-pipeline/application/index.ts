// sales-pipeline/application: komutlar ve sorgular. Portları kullanır, uygulamaları enjekte alır.
export type { Actor, PoolAlerts, TeamDirectory, UseCaseDeps } from "./types";
export { Vacations, type StartVacationInput, type StartVacationResult, type VacationStatus } from "./vacation";
// Faz 7g kod listeleri: diğer modüller (lead-intake) yalnız application'dan içe aktarır (dependency-cruiser).
export {
  COURT_COUNT_BANDS,
  CUSTOMER_PROFILES,
  CUSTOMER_STATUSES,
  INSTALL_SITES,
  INSTALL_TIMELINES,
  bandForCount,
  isCustomerStatus,
  type CourtCountBand,
  type CustomerProfile,
  type CustomerStatus,
  type InstallSite,
  type InstallTimeline,
} from "../domain";
export {
  CreateLead,
  LEAD_DUPLICATE,
  LEAD_DUPLICATE_CLOSED,
  REP_CREATABLE_LEAD_FIELDS,
  type CreateLeadInput,
  type CreateLeadResult,
} from "./createLead";
export { ChangeLeadStage, type ChangeLeadStageInput, type ChangeLeadStageResult } from "./changeLeadStage";
export {
  BULK_ASSIGN_MAX,
  BULK_STAGE_MAX,
  BULK_STAGES,
  BulkLeads,
  type BulkAssignResult,
  type BulkSkipped,
  type BulkStageDone,
  type BulkStageResult,
  type BulkUndoResult,
} from "./bulkLeads";
export { UndoStageChange, type UndoStageChangeInput, type UndoStageChangeResult } from "./undoStageChange";
export { AssignLead, type AssignLeadInput } from "./assignLead";
export { LostReturns, SYSTEM_ACTOR, type LostReturnResult } from "./lostReturn";
export { UpdateLeadFields, type UpdateLeadFieldsInput } from "./updateLeadFields";
export {
  ActivityQueries,
  AddActivity,
  DeleteActivity,
  SetActivityDone,
  UpdateActivity,
  type ActivityWithLead,
  type AddActivityInput,
  type DeleteActivityInput,
  type SetActivityDoneInput,
  type UpdateActivityInput,
  type TodayList,
  type TodayResult,
} from "./activities";
export {
  CONTACT_FILTERS,
  LeadQueries,
  isContactFilter,
  isResponseFilter,
  matchesTracking,
  type Board,
  type BoardInput,
  type ContactFilter,
  type ContactLogRef,
  type LeadFilterInput,
  type TrackingFilter,
  type LeadDetail,
  type LeadListItem,
  type ListLeadsInput,
  type OutboundStageEvent,
} from "./queries";
export { ProductCatalog, type CatalogImportInput } from "./productCatalog";
export { ReportQueries, type ReportInputDto, type TrackingReportInput, type TrackingReportResult } from "./reports";
export {
  ContactQueries,
  localDayStart,
  parseDayRange,
  type HistoryInput,
  type HistoryItem,
  type HistoryPage,
} from "./contactQueries";
export {
  CONTACT_DELETE_REASON_MIN,
  ContactFormQuery,
  DeleteContactLog,
  LogContact,
  UndoLogContact,
  type ContactForm,
  type DeleteContactLogInput,
  type ContactFormDefaults,
  type LogContactInput,
  type LogContactResult,
  type UndoLogContactInput,
} from "./contacts";
export {
  CheckWarning,
  SetCustomerStatus,
  type CheckWarningInput,
  type SetCustomerStatusInput,
  type SetCustomerStatusResult,
  type StatusStageChange,
} from "./leadStatus";
export {
  AddAttachment,
  AttachmentQueries,
  DeleteAttachment,
  type AddAttachmentInput,
  type AttachmentContent,
  type DeleteAttachmentInput,
} from "./attachments";
export {
  DeleteLead,
  DeletedLeadQueries,
  LEAD_DELETE_REASON_MIN,
  RestoreLead,
  validateLeadDeleteReason,
  type DeleteLeadInput,
  type RestoreLeadInput,
} from "./deleteLead";
export {
  CreateOrganization,
  PeopleQueries,
  UpdateLeadContact,
  UpdateOrganization,
  type CreateOrganizationInput,
  type OrganizationSummary,
  type PersonSummary,
  type SearchResult,
  type UpdateLeadContactInput,
  type UpdateOrganizationInput,
} from "./organizations";
export { ArchiveOrganization, MergePersons, type MergePersonsResult } from "./peopleAdmin";
export {
  TerritoryAdmin,
  type NonSalesReassignResult,
  type PoolApplyResult,
  type TerritoryOverview,
  type TerritoryRow,
} from "./territories";
export { currentEurRates } from "./types";
export {
  ACTION_RESULTS,
  ACTION_TYPES,
  ANONYMOUS_ACTOR,
  ActionLog,
  ActionLogQueries,
  InMemoryActionLogStore,
  LEGACY_BULK_GAP_MS,
  LOG_PAGE_MAX,
  TARGET_TYPES,
  isActionResult,
  isActionType,
  isTargetType,
  type ActionResult,
  type TargetType,
  type ActionLogEntry,
  type ActionLogFilter,
  type ActionLogPage,
  type ActionLogStore,
  type ActionRecorder,
  type ActionType,
  type ListActionsInput,
  type ListedAction,
  type RecordActionInput,
} from "./actionLog";
export { canAct, canSee, loadActionableLead } from "./visibility";
export {
  ADMIN_ONLY,
  REP_EDITABLE_LEAD_FIELDS,
  fieldsForbiddenForRep,
  requireAdmin,
  requireFieldAccess,
} from "./permissions";
export {
  COLLAPSED_PUSH_TYPES,
  InMemoryNotificationStore,
  LeadNotifier,
  MANAGER_ALERT_TYPES,
  NOTIFICATION_TYPES,
  NotificationDelivery,
  NotificationQueries,
  RecordingEmailSender,
  StaticUserDirectory,
  bodyOf,
  leadLink,
  type DirectoryUser,
  type EmailMessage,
  type EmailSender,
  type LeadNotifierDeps,
  type Notification,
  type NotificationStore,
  type NotificationType,
  type PushSender,
  type UserDirectory,
} from "./notifications";
export {
  InMemoryRuleStarts,
  InMemorySweepSource,
  NotificationSweeps,
  parseQuietHours,
  type DueActivityRow,
  LOST_FOLLOW_UP_STEPS_HOURS,
  NO_REPLY_STEPS_HOURS,
  type LostLeadRow,
  type NoReplyLeadRow,
  type NotificationSweepsDeps,
  type PoolLeadRow,
  type QuietHours,
  type RuleStarts,
  type SweepSource,
  type UntouchedLeadRow,
} from "./notificationSweeps";
export { isPushLang, pushLangOf, pushSummaryText, pushText, type PushLang } from "./notificationText";
export {
  InMemoryNtfyChannelStore,
  NTFY_PRIORITY,
  NTFY_URGENT_TYPES,
  NtfyChannels,
  NtfySender,
  RecordingNtfyTransport,
  SequentialTopicGenerator,
  combinePushSenders,
  isNtfyTopic,
  ntfyText,
  type NtfyChannel,
  type NtfyChannelStore,
  type NtfyMessage,
  type NtfyStatus,
  type NtfyTransport,
  type TopicGenerator,
} from "./ntfy";
export {
  InMemoryPushSubscriptionStore,
  PushNotifier,
  PushSubscriptions,
  RecordingPushTransport,
  isPushEndpoint,
  type PushSubscription,
  type PushSubscriptionStore,
  type PushTransport,
} from "./push";

import { ActivityQueries, AddActivity, DeleteActivity, SetActivityDone, UpdateActivity } from "./activities";
import { AssignLead } from "./assignLead";
import { AddAttachment, AttachmentQueries, DeleteAttachment } from "./attachments";
import { BulkLeads } from "./bulkLeads";
import { ChangeLeadStage } from "./changeLeadStage";
import { ContactQueries } from "./contactQueries";
import { ContactFormQuery, DeleteContactLog, LogContact, UndoLogContact } from "./contacts";
import { CheckWarning, SetCustomerStatus } from "./leadStatus";
import { CreateLead } from "./createLead";
import { DeleteLead, DeletedLeadQueries, RestoreLead } from "./deleteLead";
import { CreateOrganization, PeopleQueries, UpdateLeadContact, UpdateOrganization } from "./organizations";
import { ArchiveOrganization, MergePersons } from "./peopleAdmin";
import { ProductCatalog } from "./productCatalog";
import { LeadQueries } from "./queries";
import { ReportQueries } from "./reports";
import { TerritoryAdmin } from "./territories";
import type { UseCaseDeps } from "./types";
import { UndoStageChange } from "./undoStageChange";
import { UpdateLeadFields } from "./updateLeadFields";
import { Vacations } from "./vacation";
import { LostReturns } from "./lostReturn";

export interface SalesPipeline {
  createLead: CreateLead;
  changeLeadStage: ChangeLeadStage;
  undoStageChange: UndoStageChange;
  /** Toplu işlem (2026-12-22): seçilen lead'lerin aşaması, geri alması ve sorumlusu. */
  bulk: BulkLeads;
  assignLead: AssignLead;
  updateLeadFields: UpdateLeadFields;
  updateLeadContact: UpdateLeadContact;
  createOrganization: CreateOrganization;
  updateOrganization: UpdateOrganization;
  addActivity: AddActivity;
  setActivityDone: SetActivityDone;
  deleteActivity: DeleteActivity;
  /** Açık işi (sahibi) ya da tamamlanmış temayı (yönetici) düzenler. */
  updateActivity: UpdateActivity;
  queries: LeadQueries;
  activities: ActivityQueries;
  reports: ReportQueries;
  people: PeopleQueries;
  /** Faz 7g: temas kaydı, geri alma, diyalog verisi, müşteri durumu, uyarı kontrolü. */
  logContact: LogContact;
  undoLogContact: UndoLogContact;
  /** Yönetici: temas kaydını nedenle siler (süre sınırı yok). */
  deleteContactLog: DeleteContactLog;
  contactForm: ContactFormQuery;
  setCustomerStatus: SetCustomerStatus;
  checkWarning: CheckWarning;
  history: ContactQueries;
  /** Faz 7b/7d: bölge kuralları, kişi birleştirme, kuruluş arşivleme (yalnız yönetici). */
  territories: TerritoryAdmin;
  mergePersons: MergePersons;
  archiveOrganization: ArchiveOrganization;
  /** Ürün listesi: herkes okur, yönetici ürün dosyasından günceller. */
  productCatalog: ProductCatalog;
  /** Lead dosya ekleri: ekleme, nedenli silme, liste ve indirme. */
  addAttachment: AddAttachment;
  deleteAttachment: DeleteAttachment;
  attachments: AttachmentQueries;
  /** Lead silme ("çöp kutusu"), geri alma ve silinenler listesi: yalnız yönetici. */
  deleteLead: DeleteLead;
  restoreLead: RestoreLead;
  deletedLeads: DeletedLeadQueries;
  /** Satışçı tatili (2026-12-10): kendisi ya da yönetici açar / kapatır; tatildekinin yeni lead'i havuza düşer. */
  vacations: Vacations;
  /** Kaybedildi'de bir yılı dolan lead'leri Yeni lead'e döndüren saatlik iş (2026-12-23). */
  lostReturns: LostReturns;
}

/** Modülün dışa açık yüzü: api katmanı ve diğer modüller bunu kullanır. */
export function createSalesPipeline(deps: UseCaseDeps): SalesPipeline {
  const changeLeadStage = new ChangeLeadStage(deps);
  const undoStageChange = new UndoStageChange(deps);
  const setCustomerStatus = new SetCustomerStatus(deps, { change: changeLeadStage, undo: undoStageChange });
  return {
    createLead: new CreateLead(deps),
    changeLeadStage,
    undoStageChange,
    bulk: new BulkLeads(deps, { change: changeLeadStage, undo: undoStageChange, status: setCustomerStatus }),
    assignLead: new AssignLead(deps),
    updateLeadFields: new UpdateLeadFields(deps),
    updateLeadContact: new UpdateLeadContact(deps),
    createOrganization: new CreateOrganization(deps),
    updateOrganization: new UpdateOrganization(deps),
    addActivity: new AddActivity(deps),
    setActivityDone: new SetActivityDone(deps, { change: changeLeadStage }),
    deleteActivity: new DeleteActivity(deps),
    updateActivity: new UpdateActivity(deps),
    queries: new LeadQueries(deps),
    activities: new ActivityQueries(deps),
    reports: new ReportQueries(deps),
    people: new PeopleQueries(deps),
    logContact: new LogContact(deps, { change: changeLeadStage, undo: undoStageChange }),
    undoLogContact: new UndoLogContact(deps, undoStageChange),
    deleteContactLog: new DeleteContactLog(deps, undoStageChange),
    contactForm: new ContactFormQuery(deps),
    setCustomerStatus,
    checkWarning: new CheckWarning(deps),
    history: new ContactQueries(deps),
    territories: new TerritoryAdmin(deps),
    mergePersons: new MergePersons(deps),
    archiveOrganization: new ArchiveOrganization(deps),
    productCatalog: new ProductCatalog(deps),
    addAttachment: new AddAttachment(deps),
    deleteAttachment: new DeleteAttachment(deps),
    attachments: new AttachmentQueries(deps),
    deleteLead: new DeleteLead(deps),
    restoreLead: new RestoreLead(deps),
    deletedLeads: new DeletedLeadQueries(deps),
    vacations: new Vacations(deps),
    lostReturns: new LostReturns(deps),
  };
}
