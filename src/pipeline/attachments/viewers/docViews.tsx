import { useEffect, useRef, useState } from "react";
import { useLang } from "../../../i18n";
import { readSheets } from "../../list/excelFile";
import { TEXT_MAX_CHARS, cutTable, decodeText, looksLikePdf, parseCsvTable, type TableRow } from "../viewerKind";
import { useBlob, useObjectUrl, type ViewerSource } from "./useBlob";

/** Görünümlerin ortak girdisi; dosya okunamazsa `onError` çağrılır, pencere "açılamadı" görünümüne geçer. */
export interface DocViewProps {
  name: string;
  source: ViewerSource;
  onError: () => void;
}

const bytesOf = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer());

/** Yükleme sürerken dönen simge; hata olursa pencereye haber verir. */
function Pending({ failed, onError }: { failed: boolean; onError: () => void }) {
  const { t } = useLang();
  const tell = useRef(onError);
  useEffect(() => {
    tell.current = onError;
  });
  useEffect(() => {
    if (failed) tell.current();
  }, [failed]);
  return <span className="spinner av-spin" role="status" aria-label={t("common.loading")} />;
}

/* ---------------- PDF ---------------- */

// Tür elle verilir: içerik ne olursa olsun tarayıcı onu yalnız PDF olarak yorumlar.
const readPdf = async (blob: Blob): Promise<Blob> => {
  const bytes = await bytesOf(blob);
  if (!looksLikePdf(bytes)) throw new Error("not a pdf");
  return new Blob([bytes], { type: "application/pdf" });
};

/**
 * Tarayıcının kendi PDF görüntüleyicisi. İçerik adresi doğrudan çerçeveye konamaz (sunucu `X-Frame-Options: DENY`
 * gönderir); dosya alınıp geçici adresle gösterilir.
 */
export function PdfView({ name, source, onError }: DocViewProps) {
  const { t } = useLang();
  const doc = useBlob(source, readPdf);
  const url = useObjectUrl(doc.state === "ready" ? doc.value : null);
  if (!url) return <Pending failed={doc.state === "error"} onError={onError} />;
  return (
    <div className="av-doc">
      {navigator.pdfViewerEnabled === false ? (
        <p className="av-note">{t("attach.view.pdfTab")}</p>
      ) : (
        <iframe className="av-frame" src={url} title={name} />
      )}
      <p className="av-foot">
        <a className="btn btn-sec btn-sm" href={url} target="_blank" rel="noreferrer">
          {t("attach.view.newTab")}
        </a>
      </p>
    </div>
  );
}

/* ---------------- düz metin ---------------- */

const readText = async (blob: Blob) => decodeText(await bytesOf(blob));

export function TextView({ name, source, onError }: DocViewProps) {
  const { t } = useLang();
  const doc = useBlob(source, readText);
  if (doc.state !== "ready") return <Pending failed={doc.state === "error"} onError={onError} />;
  return (
    <div className="av-doc">
      <div className="av-scroll" role="region" aria-label={name} tabIndex={0}>
        <pre className="av-text" dir="auto">
          {doc.value.slice(0, TEXT_MAX_CHARS)}
        </pre>
      </div>
      {doc.value.length > TEXT_MAX_CHARS && <p className="av-foot">{t("attach.view.cut")}</p>}
    </div>
  );
}

/* ---------------- tablo (CSV, XLSX) ---------------- */

interface SheetData {
  name: string;
  rows: TableRow[];
}
const readCsv = async (blob: Blob): Promise<SheetData[]> => [
  { name: "", rows: parseCsvTable(decodeText(await bytesOf(blob))) },
];
// exceljs yalnız burada, bir Excel dosyası açılınca yüklenir.
const readXlsx = async (blob: Blob): Promise<SheetData[]> => readSheets(await blob.arrayBuffer());

export function TableView({ kind, name, source, onError }: DocViewProps & { kind: "csv" | "xlsx" }) {
  const { t } = useLang();
  const doc = useBlob(source, kind === "csv" ? readCsv : readXlsx);
  const [tab, setTab] = useState(0);
  if (doc.state !== "ready") return <Pending failed={doc.state === "error"} onError={onError} />;
  const sheet = doc.value[tab];
  const cut = cutTable(sheet?.rows ?? []);
  return (
    <div className="av-doc">
      {doc.value.length > 1 && (
        <div className="av-tabs" role="group" aria-label={t("attach.view.sheets")}>
          {doc.value.map((s, i) => (
            <button key={s.name} type="button" className="chip" aria-pressed={i === tab} onClick={() => setTab(i)}>
              {s.name}
            </button>
          ))}
        </div>
      )}
      {/* Sayfa değişince kaydırma başa döner (key). */}
      <div key={tab} className="av-scroll" role="region" aria-label={sheet?.name || name} tabIndex={0}>
        {cut.rows.length === 0 ? (
          <p className="av-note">{t("attach.view.emptySheet")}</p>
        ) : (
          <table className="av-table">
            <tbody>
              {cut.rows.map((r) => (
                <tr key={r.n}>
                  <th scope="row">{r.n}</th>
                  {r.cells.map((c, i) => (
                    <td key={i} dir="auto">
                      {c}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {cut.truncated && <p className="av-foot">{t("attach.view.cut")}</p>}
    </div>
  );
}

/* ---------------- Word (DOCX) ---------------- */

/** Çerçeve belgesi: dışarıdan hiçbir şey yüklenmez (yalnız dosyanın içindeki görsel ve yazı tipleri). */
const DOCX_SHELL =
  '<!doctype html><html><head><meta charset="utf-8">' +
  '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data: blob:; ' +
  "font-src data: blob:; style-src 'unsafe-inline'\">" +
  "<style>body{margin:0;background:#e8e2d4}.docx-wrapper{background:none!important;padding:16px!important}" +
  ".docx-wrapper>section.docx{max-width:100%;box-sizing:border-box;overflow-wrap:anywhere}</style>" +
  "</head><body></body></html>";

const readDocx = async (blob: Blob) => {
  const [lib, data] = await Promise.all([import("docx-preview"), blob.arrayBuffer()]);
  return { lib, data };
};

/**
 * Word belgesi korumalı çerçevede çizilir: betik izni yoktur (`allow-scripts` verilmez), bu yüzden dosyanın içindeki
 * kod çalışmaz. Gömülü HTML kapalıdır; dış bağlantılar tıklanamaz, adresi ipucunda görünür.
 */
export function DocxView({ name, source, onError }: DocViewProps) {
  const doc = useBlob(source, readDocx);
  const frame = useRef<HTMLIFrameElement>(null);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const inner = frame.current?.contentDocument;
    if (!loaded || !inner || doc.state !== "ready") return;
    let live = true;
    const { lib, data } = doc.value;
    const body = inner.createElement("div");
    const style = inner.createElement("div");
    lib
      .renderAsync(data, body, style, {
        renderAltChunks: false,
        renderComments: false,
        renderChanges: false,
        useBase64URL: true,
        ignoreLastRenderedPageBreak: false,
      })
      .then(() => {
        if (!live) return;
        for (const a of body.querySelectorAll("a[href]")) {
          const href = a.getAttribute("href") ?? "";
          if (href.startsWith("#")) continue;
          a.removeAttribute("href");
          a.setAttribute("title", href);
        }
        inner.body.replaceChildren(style, body);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [doc, loaded]);
  if (failed || doc.state !== "ready") {
    return <Pending failed={failed || doc.state === "error"} onError={onError} />;
  }
  return (
    <div className="av-doc">
      <iframe
        ref={frame}
        className="av-frame"
        title={name}
        sandbox="allow-same-origin"
        srcDoc={DOCX_SHELL}
        onLoad={() => setLoaded(true)}
      />
    </div>
  );
}
