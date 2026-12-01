import { useEffect, useState } from "react";
import { Button } from "../components/ui";
import { useLang } from "../i18n";
import type { NtfyStatusDto } from "../modules/sales-pipeline/api/dto";
import { useCrm } from "../state/CrmContext";
import { useErrorText } from "./hooks";
import { ntfyApi } from "./push";

/**
 * Zil penceresinin altındaki "Telefonda sesli uyarı" bölümü (ntfy, 2026-12-01). Kişi kendi kanalını açar; telefonda
 * "ntfy'da abone ol" bağlantısı ntfy uygulamasını açıp kanalı ekler. Kanal adı yalnız sahibine görünür; sızarsa
 * "Yeni kanal adı" eskisini öldürür. Sunucuda kapalıysa bölüm görünmez.
 */
export function PhoneAlert() {
  const { t, lang } = useLang();
  const { toast } = useCrm();
  const errText = useErrorText();
  const [s, setS] = useState<NtfyStatusDto | null>(null);
  const [busy, setBusy] = useState<"" | "toggle" | "test" | "regen">("");

  useEffect(() => {
    let live = true;
    ntfyApi
      .status()
      .then((v) => live && setS(v))
      .catch(() => {
        /* okunamadıysa bölüm görünmez; zil çalışmaya devam eder */
      });
    return () => {
      live = false;
    };
  }, []);

  if (!s?.enabled) return null;

  const run = async (kind: typeof busy, fn: () => Promise<void>) => {
    setBusy(kind);
    try {
      await fn();
    } catch (e) {
      toast(errText(e), { bad: true });
    } finally {
      setBusy("");
    }
  };

  const toggle = () =>
    run("toggle", async () => {
      setS(s.active ? await ntfyApi.disable() : await ntfyApi.enable(lang));
    });
  const test = () =>
    run("test", async () => {
      await ntfyApi.test();
      toast(t("ntfy.testSent"));
    });
  const regenerate = () => {
    if (!window.confirm(t("ntfy.regenConfirm"))) return;
    void run("regen", async () => {
      setS(await ntfyApi.regenerate(lang));
      toast(t("ntfy.regenDone"));
    });
  };
  const copy = () => {
    if (!s.topic) return;
    navigator.clipboard
      .writeText(s.topic)
      .then(() => toast(t("ntfy.copied")))
      .catch(() => toast(t("ntfy.copyFailed"), { bad: true }));
  };

  return (
    <div className="notif-phone">
      <div className="notif-phone-row">
        <span>{t(s.active ? "ntfy.on" : "ntfy.off")}</span>
        <Button variant="ghost" size="sm" loading={busy === "toggle"} onClick={() => void toggle()}>
          {t(s.active ? "ntfy.disable" : "ntfy.enable")}
        </Button>
      </div>
      {s.active && s.topic && s.subscribeUrl ? (
        <>
          <p className="notif-phone-hint">{t("ntfy.installHint")}</p>
          <a className="btn btn-pri btn-sm notif-phone-subscribe" href={s.subscribeUrl}>
            {t("ntfy.subscribe")}
          </a>
          <div className="notif-phone-row">
            <span className="notif-phone-topic">
              {t("ntfy.manual", { server: s.server })} <code>{s.topic}</code>
            </span>
            <Button variant="ghost" size="sm" onClick={copy}>
              {t("ntfy.copy")}
            </Button>
          </div>
          <div className="notif-phone-row">
            <Button variant="ghost" size="sm" loading={busy === "test"} onClick={() => void test()}>
              {t("ntfy.test")}
            </Button>
            <Button variant="ghost" size="sm" loading={busy === "regen"} onClick={regenerate}>
              {t("ntfy.regenerate")}
            </Button>
          </div>
        </>
      ) : (
        <p className="notif-phone-hint">{t("ntfy.offHint")}</p>
      )}
    </div>
  );
}
