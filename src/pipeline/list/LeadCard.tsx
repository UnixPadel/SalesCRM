import { memo } from "react";
import { Icon, relDays } from "../../components/ui";
import { countryName } from "../../domain/constants";
import type { LeadListDto } from "../../modules/sales-pipeline/api/dto";
import { navigate } from "../../router";
import { ACTIVITY_ICON, dueState, followUpLabel } from "../activityBits";
import { SourceBadge, StageTag } from "../bits";
import { OLD_FORM_SOURCE } from "../boardFilter";
import { ContactLinks } from "../contact/ContactQuickBar";
import { WaitingProposalTag } from "../contact/LeadSections";
import { dateText, daysAgo, productLine } from "../contact/trackingView";
import { ageTone } from "../hooks";
import { RowSelect, type RowEnv } from "./LeadRows";
import { cellPerms } from "./cellEdit";

/**
 * Telefon kartı: listenin ilk bakışta gereken kısmı (ad, aşama, sorumlu, yaş, sonraki adım, ürünler) ve tek
 * dokunuşla arama / WhatsApp / iletişim kaydı. Kartın tamamı lead sayfasını açar; ayrıntılı düzenleme orada.
 */
export const LeadCard = memo(function LeadCard({ l, picked, env }: { l: LeadListDto; picked: boolean; env: RowEnv }) {
  const { ctx, lang, who, act } = env;
  const { t, now } = ctx;
  const { canAct } = cellPerms(l, who);
  const tone = ageTone(l, now);
  const products = productLine(l.products, ctx.productName, 2);
  const due = l.nextActivity && dueState(l.nextActivity.dueAt, now);
  return (
    <li className="ll-card">
      <div className="ll-card-top">
        {canAct && <RowSelect l={l} picked={picked} env={env} />}
        <a
          className="ll-card-name"
          href={`#/lead/${encodeURIComponent(l.id)}`}
          onClick={(e) => (e.preventDefault(), navigate("lead", undefined, l.id))}
        >
          {l.fullName}
          {l.hot && (
            <span className="hot" title={t("hot.label")}>
              {" "}
              <Icon name="flame" size={14} />
              <span className="sr-only">{t("hot.short")}</span>
            </span>
          )}
        </a>
        {l.source === OLD_FORM_SOURCE && <SourceBadge source={l.source} />}
        <StageTag code={l.currentStage} />
      </div>
      <WaitingProposalTag lead={l} />
      <div className="ll-card-meta ll-card-who">
        {l.company && <span dir="auto">{l.company}</span>}
        {l.country && <span>{countryName(l.country, lang)}</span>}
        <span>{l.assignedUserId ? ctx.nameOf(l.assignedUserId) : t("common.pool")}</span>
      </div>
      <div className="ll-card-meta">
        <span className="ll-date">
          {dateText(l.createdAt, false, t, lang)}
          {tone && (
            <>
              <span className="ll-dot"> · </span>
              <span className={"age age-" + tone}>{daysAgo(l.createdAt, now, lang)}</span>
            </>
          )}
        </span>
        {l.contact.state === "never" ? (
          <span className="age age-bad">{t("summary.never")}</span>
        ) : l.nextActivity ? (
          <span className={"ll-due is-" + due}>
            <Icon name={ACTIVITY_ICON[l.nextActivity.type]} size={13} />
            {due === "overdue" && <span className="sr-only">{t("activity.overdue")}, </span>}
            {t("board.nextAt", { d: relDays(l.nextActivity.dueAt) })}
          </span>
        ) : l.followUp ? (
          <span className="ll-chain" title={followUpLabel(l.followUp, t)}>
            <Icon name="bell" size={13} />
            {t("board.nextAt", { d: relDays(l.followUp.at) })}
          </span>
        ) : null}
      </div>
      {products && <div className="ll-card-sub">{products}</div>}
      {(l.phoneE164 || canAct) && (
        <div className="ll-card-acts">
          {l.phoneE164 && (
            <ContactLinks
              compact
              phone={l.phoneE164}
              email={null}
              canLog={canAct}
              onQuick={(type, outcome) => act.quick(l.id, type, outcome)}
              onDetails={(type, outcome, focus) =>
                act.log({ leadId: l.id, leadName: l.fullName, type, outcome, ...(focus ? { focus } : {}) })
              }
            />
          )}
          {canAct && (
            <button
              type="button"
              className="ll-log"
              onClick={() => act.log({ leadId: l.id, leadName: l.fullName })}
              aria-label={t("contact.logFor", { name: l.fullName })}
            >
              <Icon name="edit" size={14} /> {t("contact.log")}
            </button>
          )}
        </div>
      )}
    </li>
  );
});
