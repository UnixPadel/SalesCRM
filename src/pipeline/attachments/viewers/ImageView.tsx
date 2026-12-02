import { useEffect, useRef, useState, type PointerEvent } from "react";
import { IconButton } from "../../../components/ui";
import { useLang } from "../../../i18n";
import { FIT, ZOOM_MAX, ZOOM_MIN, clampView, fitSize, swipeDir, zoomAt, type View } from "../viewerKind";
import { useObjectUrl, type ViewerSource } from "./useBlob";

interface Gesture {
  /** Basılı parmaklar / fare: kimlik → konum. */
  points: Map<number, { x: number; y: number }>;
  startX: number;
  startY: number;
  last: { x: number; y: number };
  /** İki parmak arası uzaklık (kıstırma). */
  dist: number;
  moved: boolean;
  pinched: boolean;
  onBlank: boolean;
}

/**
 * Resim: ekrana sığar; fare tekerleği, çift tıklama, iki parmak, düğmeler ve + − 0 tuşları yakınlaştırır. Yakınken
 * sürükleme resmi kaydırır; sığan boyda parmak kaydırması öteki eke geçer.
 */
export function ImageView({
  name,
  source,
  rtl,
  onSwipe,
  onBlank,
  onError,
}: {
  name: string;
  source: ViewerSource;
  rtl: boolean;
  onSwipe: (dir: 1 | -1) => void;
  /** Resmin dışındaki boş alana tıklandı. */
  onBlank: () => void;
  onError: () => void;
}) {
  const { t } = useLang();
  const fileUrl = useObjectUrl("file" in source ? source.file : null);
  const src = "url" in source ? source.url : fileUrl;
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [natural, setNatural] = useState({ w: 0, h: 0 });
  const [turns, setTurns] = useState(0);
  const [view, setView] = useState<View>(FIT);
  const gesture = useRef<Gesture | null>(null);

  const fit = fitSize(natural.w, natural.h, size.w, size.h, turns);
  const side = turns % 2 !== 0;
  const bound = (v: View) => clampView(v, side ? fit.h : fit.w, side ? fit.w : fit.h, size.w, size.h);
  const zoom = (factor: number, px = 0, py = 0) => setView((v) => bound(zoomAt(v, factor, px, py)));
  const shown = bound(view);

  useEffect(() => {
    const el = box.current!;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Tekerlek dinleyicisi sayfayı kaydırmamak için edilgen olmamalı (React'ınki edilgen); güncel ölçülerle çalışır.
  const act = useRef(zoom);
  useEffect(() => {
    act.current = zoom;
  });
  useEffect(() => {
    const el = box.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      act.current(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "+" || e.key === "=") act.current(1.25);
      else if (e.key === "-") act.current(0.8);
      else if (e.key === "0") setView(FIT);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("keydown", onKey, true);
    return () => {
      el.removeEventListener("wheel", onWheel);
      window.removeEventListener("keydown", onKey, true);
    };
  }, []);

  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const at = { x: e.clientX, y: e.clientY };
    const g = gesture.current;
    if (g && g.points.size) {
      g.points.set(e.pointerId, at);
      const [a, b] = [...g.points.values()];
      if (a && b) g.dist = Math.hypot(a.x - b.x, a.y - b.y);
      g.pinched = true;
      return;
    }
    gesture.current = {
      points: new Map([[e.pointerId, at]]),
      startX: at.x,
      startY: at.y,
      last: at,
      dist: 0,
      moved: false,
      pinched: false,
      onBlank: e.target === e.currentTarget,
    };
  };

  const move = (e: PointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    if (!g || !g.points.has(e.pointerId)) return;
    g.points.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (!g.moved && Math.hypot(e.clientX - g.startX, e.clientY - g.startY) > 4) {
      g.moved = true;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    const [a, b] = [...g.points.values()];
    if (a && b) {
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const r = e.currentTarget.getBoundingClientRect();
      if (g.dist) {
        zoom(dist / g.dist, (a.x + b.x) / 2 - r.left - r.width / 2, (a.y + b.y) / 2 - r.top - r.height / 2);
      }
      g.dist = dist;
      return;
    }
    if (!g.moved || g.pinched) return;
    const dx = e.clientX - g.last.x;
    const dy = e.clientY - g.last.y;
    g.last = { x: e.clientX, y: e.clientY };
    if (shown.scale > 1) setView((v) => bound({ ...v, x: v.x + dx, y: v.y + dy }));
  };

  const up = (e: PointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    if (!g || !g.points.delete(e.pointerId) || g.points.size) return;
    gesture.current = null;
    if (e.type === "pointercancel" || g.pinched) return;
    if (!g.moved) {
      if (g.onBlank) onBlank();
    } else if (shown.scale === 1 && e.pointerType !== "mouse") {
      const dir = swipeDir(e.clientX - g.startX, e.clientY - g.startY, rtl);
      if (dir) onSwipe(dir);
    }
  };

  const percent = Math.round(fit.ratio * shown.scale * 100);
  return (
    <div className="av-image">
      <div
        ref={box}
        className={"av-canvas" + (shown.scale > 1 ? " is-zoomed" : "")}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onDoubleClick={(e) => {
          if (e.target === e.currentTarget) return;
          const r = e.currentTarget.getBoundingClientRect();
          if (shown.scale > 1) setView(FIT);
          else zoom(2.5, e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2);
        }}
      >
        {src && (
          <img
            src={src}
            alt={name}
            draggable={false}
            onLoad={(e) => setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
            onError={onError}
            style={{
              inlineSize: fit.w,
              blockSize: fit.h,
              transform: `translate(${shown.x}px, ${shown.y}px) scale(${shown.scale}) rotate(${turns * 90}deg)`,
            }}
          />
        )}
        {!natural.w && <span className="spinner av-spin" role="status" aria-label={t("common.loading")} />}
      </div>
      <div className="av-tools" role="group" aria-label={t("attach.view.tools")}>
        <IconButton
          icon="zoomOut"
          label={t("attach.view.zoomOut")}
          aria-disabled={shown.scale <= ZOOM_MIN}
          onClick={() => zoom(0.8)}
        />
        <button
          type="button"
          className="av-percent"
          title={t("attach.view.fit")}
          aria-label={`${t("attach.view.fit")} (%${percent})`}
          onClick={() => setView(FIT)}
        >
          %{percent}
        </button>
        <IconButton
          icon="zoomIn"
          label={t("attach.view.zoomIn")}
          aria-disabled={shown.scale >= ZOOM_MAX}
          onClick={() => zoom(1.25)}
        />
        <IconButton
          icon="rotate"
          label={t("attach.view.rotate")}
          onClick={() => {
            setTurns((n) => n + 1);
            setView(FIT);
          }}
        />
      </div>
    </div>
  );
}
