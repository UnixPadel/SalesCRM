import { useEffect, useMemo, useState } from "react";
import { Button, Modal, Skeleton, StatusTag } from "../../components/ui";
import { useLang } from "../../i18n";
import type { PoolDistributeResultDto } from "../../modules/sales-pipeline/api/dto";
import { useCrm } from "../../state/CrmContext";
import { useErrorText, useTeamNames } from "../hooks";
import { groupOwners } from "../ownerGroups";
import { useVacations } from "../vacation";
import { adminApi } from "./adminApi";

/**
 * "Havuzu dağıt" (2026-12-10, yalnız yönetici): ortak havuzdaki bütün açık lead'ler seçilen satışçılara rastgele ve
 * eşit dağıtılır (kişiler arasındaki fark en çok 1). Pencere açılınca havuzdaki açık lead sayısı okunur; kişi
 * seçtikçe kişi başı sayı canlı gösterilir. Tatildekiler etiketlidir ve "Tümünü seç" onları almaz. Yöneticiler
 * listede yoktur (2026-12-17); sunucu da onları reddeder.
 */
export function PoolDistributeDialog({
  onClose,
  onDone,
}: {
  onClose: () => void;
  onDone: (result: PoolDistributeResultDto) => void;
}) {
  const { t } = useLang();
  const { toast } = useCrm();
  const errText = useErrorText();
  const { team: everyone } = useTeamNames();
  // Yöneticiler rastgele dağıtımdan lead almaz (2026-12-17): pencerede yalnız satışçılar görünür.
  const team = useMemo(() => groupOwners(everyone).reps, [everyone]);
  const { away } = useVacations();
  const [total, setTotal] = useState<number | null>(null);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const people = useMemo(
    () => [...team].sort((a, b) => Number(away.has(a.id)) - Number(away.has(b.id)) || a.name.localeCompare(b.name)),
    [team, away],
  );
  const present = people.filter((m) => !away.has(m.id)).map((m) => m.id);

  // Havuzdaki açık lead sayısı kişiden bağımsızdır: ekipteki herkesle kuru çalıştırma.
  useEffect(() => {
    if (!team.length) return;
    let alive = true;
    adminApi
      .distributePool(
        team.map((m) => m.id),
        true,
      )
      .then((r) => alive && setTotal(r.total))
      .catch((e: unknown) => alive && setError(errText(e)));
    return () => {
      alive = false;
    };
  }, [team, errText]);

  const toggle = (id: string) =>
    setPicked((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const allPicked = present.length > 0 && present.every((id) => picked.has(id));

  const k = picked.size;
  const share = (): string => {
    if (total === null || total === 0) return "";
    if (k === 0) return t("pool.dist.pickSome");
    const base = Math.floor(total / k);
    const extra = total % k;
    if (base === 0) return t("pool.dist.fewLeads", { n: total, rest: k - total });
    if (extra === 0) return t("pool.dist.each", { n: base });
    return t("pool.dist.eachOr", { n: base, m: base + 1, extra });
  };

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      const done = await adminApi.distributePool([...picked], false);
      const msg = t("pool.dist.done", { n: done.total, k: done.byUser.length });
      toast(done.skipped ? `${msg} ${t("pool.dist.skipped", { n: done.skipped })}` : msg);
      onDone(done);
      onClose();
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={t("pool.dist.title")}
      onClose={onClose}
      width={520}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {t("admin.cancel")}
          </Button>
          {total !== null && total > 0 && (
            <Button variant="pri" icon="users" loading={busy} disabled={k === 0} onClick={() => void confirm()}>
              {t("pool.dist.confirm", { n: total })}
            </Button>
          )}
        </>
      }
    >
      {total === null && !error ? (
        <Skeleton h={120} />
      ) : total === 0 ? (
        <p className="adm-confirm">{t("pool.dist.none")}</p>
      ) : total !== null ? (
        <div className="vac-form">
          <p className="adm-confirm">{t("pool.dist.intro", { n: total })}</p>
          <fieldset className="vac-pick pool-pick">
            <legend>{t("pool.dist.who")}</legend>
            <div className="pool-pick-all">
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setPicked(allPicked ? new Set() : new Set(present))}
                disabled={!present.length}
              >
                {allPicked ? t("pool.dist.clear") : t("pool.dist.all")}
              </Button>
            </div>
            <div className="pool-pick-list">
              {people.map((m) => (
                <label key={m.id} className="vac-opt">
                  <input type="checkbox" checked={picked.has(m.id)} onChange={() => toggle(m.id)} />
                  <span>{m.name}</span>
                  {away.has(m.id) && (
                    <StatusTag tone="warn" icon="sun">
                      {t("vacation.tag")}
                    </StatusTag>
                  )}
                </label>
              ))}
            </div>
          </fieldset>
          <p className="pool-share" aria-live="polite">
            {share()}
          </p>
        </div>
      ) : null}
      {error && (
        <p className="field-err" role="alert">
          {error}
        </p>
      )}
    </Modal>
  );
}
