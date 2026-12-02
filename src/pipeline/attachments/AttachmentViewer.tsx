import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { Icon, IconButton } from "../../components/ui";
import { dirOf, localeOf, useLang } from "../../i18n";
import { fileSize } from "./attachmentApi";
import { step, viewerKind } from "./viewerKind";
import { DocxView, PdfView, TableView, TextView } from "./viewers/docViews";
import { ImageView } from "./viewers/ImageView";
import { useObjectUrl, type ViewerSource } from "./viewers/useBlob";

export interface ViewerItem {
  key: string;
  name: string;
  sizeBytes: number;
  /** Kim, ne zaman yükledi (yüklenmemiş dosyada yok). */
  meta?: string;
  source: ViewerSource;
}

/**
 * Ek görüntüleyici (2026-12-02): ekler indirilmeden tam ekran pencerede açılır. Tarayıcının <dialog> öğesi odağı içeride
 * tutar; Esc, Kapat ve boş alana tıklama kapatır. Ok tuşları ve yan düğmeler aynı listedeki öteki eklere geçer.
 * `body` altına çizilir: temas ve aşama pencerelerinin üstünde de açılır.
 */
export function AttachmentViewer({
  items,
  startKey,
  onClose,
}: {
  items: readonly ViewerItem[];
  startKey: string;
  onClose: () => void;
}) {
  const { t, lang } = useLang();
  // Sıra değil kimlik tutulur: liste arkada yenilenirse açık dosya değişmez.
  const [key, setKey] = useState(startKey);
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const rtl = dirOf(lang) === "rtl";
  const at = items.findIndex((x) => x.key === key);
  const item = items[at];

  useEffect(() => {
    const dlg = ref.current!;
    const opener = document.activeElement as HTMLElement | null;
    if (!dlg.open) dlg.showModal();
    dlg.focus();
    // Arkadaki dosya kutusu yapıştırmayı `document` üzerinde dinler: görüntüleyici açıkken dosya eklenmesin.
    const noPaste = (e: ClipboardEvent) => e.stopPropagation();
    window.addEventListener("paste", noPaste, true);
    return () => {
      window.removeEventListener("paste", noPaste, true);
      if (dlg.open) dlg.close();
      opener?.focus?.();
    };
  }, []);

  // Öteki eke geçince eski çerçeve silinir, odak kaybolabilir: ok tuşları çalışsın diye pencereye döner.
  useEffect(() => {
    const dlg = ref.current!;
    if (!dlg.contains(document.activeElement)) dlg.focus();
  }, [at]);

  // Açık dosya listeden çıkarsa (silindiyse) pencere kapanır.
  const gone = !item;
  useEffect(() => {
    if (gone) onClose();
  }, [gone, onClose]);

  const go = (by: 1 | -1) => setKey(items[step(at, by, items.length)]?.key ?? key);

  const onKey = (e: KeyboardEvent) => {
    // Arkadaki pencerenin ve sayfanın kısayolları çalışmasın (Esc'yi tarayıcı `cancel` olarak verir).
    e.stopPropagation();
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    // Tablo ve metin odaktayken ok tuşları içeriği kaydırır.
    if ((e.target as HTMLElement).closest(".av-scroll")) return;
    e.preventDefault();
    go((e.key === "ArrowRight") !== rtl ? 1 : -1);
  };

  return createPortal(
    <dialog
      ref={ref}
      className="av"
      tabIndex={-1}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }}
      onKeyDown={onKey}
      onMouseDown={(e) => e.stopPropagation()}
      onDragOver={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      {item && (
        <div className="av-inner">
          <header className="av-head">
            <div className="av-title">
              <h2 id={titleId} className="no-cap">
                <bdi>{item.name}</bdi>
              </h2>
              <small>
                {fileSize(item.sizeBytes, localeOf(lang))}
                {item.meta ? ` · ${item.meta}` : ""}
              </small>
            </div>
            {items.length > 1 && (
              <span className="av-count" aria-live="polite" dir="ltr">
                {at + 1} / {items.length}
              </span>
            )}
            <DownloadLink item={item} className="icon-btn icon-md" iconOnly />
            <IconButton icon="x" label={t("common.close")} onClick={onClose} />
          </header>
          <div className="av-stage" onClick={(e) => e.target === e.currentTarget && onClose()}>
            <Body key={item.key} item={item} rtl={rtl} onSwipe={go} onClose={onClose} />
            {items.length > 1 && (
              <>
                <NavButton side="prev" off={at === 0} onClick={() => go(-1)} />
                <NavButton side="next" off={at === items.length - 1} onClick={() => go(1)} />
              </>
            )}
          </div>
        </div>
      )}
    </dialog>,
    document.body,
  );
}

function NavButton({ side, off, onClick }: { side: "prev" | "next"; off: boolean; onClick: () => void }) {
  const { t } = useLang();
  return (
    <IconButton
      icon={side === "prev" ? "arrowL" : "arrow"}
      label={t(side === "prev" ? "attach.view.prev" : "attach.view.next")}
      className={"av-nav av-" + side}
      aria-disabled={off}
      onClick={onClick}
    />
  );
}

function DownloadLink({ item, className, iconOnly }: { item: ViewerItem; className: string; iconOnly?: boolean }) {
  const { t } = useLang();
  const fileUrl = useObjectUrl("file" in item.source ? item.source.file : null);
  const href = "url" in item.source ? item.source.url : (fileUrl ?? undefined);
  const label = t("attach.view.downloadNamed", { name: item.name });
  return (
    <a href={href} download={item.name} className={className} aria-label={label} title={label}>
      <Icon name="download" size={18} />
      {!iconOnly && t("attach.view.download")}
    </a>
  );
}

/** Türüne göre görünüm; gösterilemeyen ya da açılamayan dosyada açıklama ve İndir. */
function Body({
  item,
  rtl,
  onSwipe,
  onClose,
}: {
  item: ViewerItem;
  rtl: boolean;
  onSwipe: (dir: 1 | -1) => void;
  onClose: () => void;
}) {
  const { t } = useLang();
  const [failed, setFailed] = useState(false);
  const kind = viewerKind(item.name);
  const onError = () => setFailed(true);
  const props = { name: item.name, source: item.source, onError };

  if (failed || kind === "none") {
    const key = kind === "none" ? "none" : kind === "heic" ? "heic" : "failed";
    return (
      <div className="av-msg" role={failed ? "alert" : undefined}>
        <Icon name={failed ? "warn" : "file"} size={32} />
        <p>{t(`attach.view.${key}`)}</p>
        <DownloadLink item={item} className="btn btn-pri btn-md" />
      </div>
    );
  }
  if (kind === "pdf") return <PdfView {...props} />;
  if (kind === "text") return <TextView {...props} />;
  if (kind === "csv" || kind === "xlsx") return <TableView {...props} kind={kind} />;
  if (kind === "docx") return <DocxView {...props} />;
  return <ImageView {...props} rtl={rtl} onSwipe={onSwipe} onBlank={onClose} />;
}
