import type { TeamMember } from "../domain/types";
import { useLang } from "../i18n";

/**
 * Sorumlu seçicilerinde satışçılar ve yöneticiler ayrı gruplarda (2026-12-17): önce satışçılar, sonra yöneticiler.
 * Grup içindeki sıra ekip listesinin sırasıdır (sunucu ada göre verir). Yönetici elle seçilebilir; rastgele havuz
 * dağıtımı ise yalnız satışçılara gider (PoolDistributeDialog).
 */
export function groupOwners<T extends Pick<TeamMember, "role">>(team: readonly T[]): { reps: T[]; managers: T[] } {
  return { reps: team.filter((m) => m.role !== "admin"), managers: team.filter((m) => m.role === "admin") };
}

/** `<select>` içine iki `<optgroup>`: «Satışçılar» ve «Yöneticiler»; boş grup çizilmez. */
export function OwnerOptions({
  team,
  label = (m) => m.name,
}: {
  team: readonly TeamMember[];
  label?: (m: TeamMember) => string;
}) {
  const { t } = useLang();
  const { reps, managers } = groupOwners(team);
  const group = (title: string, members: TeamMember[]) =>
    members.length > 0 && (
      <optgroup label={title}>
        {members.map((m) => (
          <option key={m.id} value={m.id}>
            {label(m)}
          </option>
        ))}
      </optgroup>
    );
  return (
    <>
      {group(t("team.group.reps"), reps)}
      {group(t("team.group.managers"), managers)}
    </>
  );
}
