import type { Db, Queryable } from "../../shared/db";
import type { IdGenerator } from "../../shared/kernel";
import type { Repositories, UnitOfWork } from "../domain";
import { pgActionLogStore } from "./actionLogStore";
import { pgActivityRepository } from "./activityRepository";
import { pgAttachmentRepository } from "./attachmentRepository";
import { pgContactLogRepository } from "./contactLogRepository";
import { pgOrganizationRepository } from "./organizationRepository";
import {
  pgLeadRepository,
  pgLostReasonSource,
  pgOutboxWriter,
  pgPersonRepository,
  pgProductCatalogRepository,
  pgStageEventRepository,
  pgTerritoryRuleSource,
} from "./repositories";
import { pgVacationRepository } from "./vacationRepository";

export function repositoriesFor(q: Queryable, ids: IdGenerator): Repositories {
  return {
    actionLog: pgActionLogStore(q),
    leads: pgLeadRepository(q),
    persons: pgPersonRepository(q),
    organizations: pgOrganizationRepository(q),
    stageEvents: pgStageEventRepository(q),
    activities: pgActivityRepository(q),
    contactLogs: pgContactLogRepository(q),
    attachments: pgAttachmentRepository(q),
    outbox: pgOutboxWriter(q, ids),
    territories: pgTerritoryRuleSource(q),
    lostReasons: pgLostReasonSource(q),
    products: pgProductCatalogRepository(q),
    vacations: pgVacationRepository(q),
  };
}

/** Postgres transaction'ı: fn içindeki her repository çağrısı aynı bağlantıda, BEGIN…COMMIT arasında. */
export class PgUnitOfWork implements UnitOfWork {
  constructor(
    private readonly db: Db,
    private readonly ids: IdGenerator,
  ) {}
  run<T>(fn: (repos: Repositories) => Promise<T>): Promise<T> {
    return this.db.transaction((tx) => fn(repositoriesFor(tx, this.ids)));
  }
}
