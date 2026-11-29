import { useEffect, useRef, useState } from 'react';
import { Loader2, Upload, X, ZoomIn, ZoomOut } from 'lucide-react';
import { usePreferences } from '../context/PreferencesContext';

interface AvatarCropModalProps {
  file: File;
  onClose: () => void;
  onConfirm: (blob: Blob) => Promise<void>;
}

const PREVIEW_SIZE = 260;
const EXPORT_SIZE = 512;

export function AvatarCropModal({ file, onClose, onConfirm }: AvatarCropModalProps) {
  const { t } = usePreferences();
  const [imgEl, setImgEl] = useState<HTMLImageElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const draggingRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(
    null
  );

  useEffect(() => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      setImgEl(img);
      setZoom(1);
      setOffset({ x: 0, y: 0 });
      setError(null);
    };
    img.onerror = () => {
      setError(t.avatarInvalidFile);
    };
    img.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file, t.avatarInvalidFile]);

  // Clamp pan offset cleanly inside image bounds
  const clampOffset = (nextX: number, nextY: number, currentZoom: number, img: HTMLImageElement) => {
    const iw = img.naturalWidth || img.width;
    const ih = img.naturalHeight || img.height;
    const baseScale = Math.max(PREVIEW_SIZE / iw, PREVIEW_SIZE / ih);
    const drawW = iw * baseScale * currentZoom;
    const drawH = ih * baseScale * currentZoom;
    const maxOffsetX = Math.max(0, (drawW - PREVIEW_SIZE) / 2);
    const maxOffsetY = Math.max(0, (drawH - PREVIEW_SIZE) / 2);
    return {
      x: Math.max(-maxOffsetX, Math.min(maxOffsetX, nextX)),
      y: Math.max(-maxOffsetY, Math.min(maxOffsetY, nextY)),
    };
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !imgEl) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const iw = imgEl.naturalWidth || imgEl.width;
    const ih = imgEl.naturalHeight || imgEl.height;
    const baseScale = Math.max(PREVIEW_SIZE / iw, PREVIEW_SIZE / ih);
    const drawW = iw * baseScale * zoom;
    const drawH = ih * baseScale * zoom;
    const clamped = clampOffset(offset.x, offset.y, zoom, imgEl);

    ctx.clearRect(0, 0, PREVIEW_SIZE, PREVIEW_SIZE);
    ctx.drawImage(
      imgEl,
      (PREVIEW_SIZE - drawW) / 2 + clamped.x,
      (PREVIEW_SIZE - drawH) / 2 + clamped.y,
      drawW,
      drawH
    );
  }, [imgEl, zoom, offset]);

  const handleSave = async () => {
    if (!imgEl) return;
    setSaving(true);
    setError(null);
    try {
      const exportCanvas = document.createElement('canvas');
      exportCanvas.width = EXPORT_SIZE;
      exportCanvas.height = EXPORT_SIZE;
      const ctx = exportCanvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unsupported');

      const ratio = EXPORT_SIZE / PREVIEW_SIZE;
      const iw = imgEl.naturalWidth || imgEl.width;
      const ih = imgEl.naturalHeight || imgEl.height;
      const baseScale = Math.max(PREVIEW_SIZE / iw, PREVIEW_SIZE / ih);
      const drawW = iw * baseScale * zoom * ratio;
      const drawH = ih * baseScale * zoom * ratio;
      const clamped = clampOffset(offset.x, offset.y, zoom, imgEl);

      ctx.drawImage(
        imgEl,
        (EXPORT_SIZE - drawW) / 2 + clamped.x * ratio,
        (EXPORT_SIZE - drawH) / 2 + clamped.y * ratio,
        drawW,
        drawH
      );

      const blob = await new Promise<Blob>((resolve, reject) => {
        exportCanvas.toBlob(
          (b) => {
            if (b) resolve(b);
            else {
              exportCanvas.toBlob(
                (jb) => (jb ? resolve(jb) : reject(new Error('Image encode failed'))),
                'image/jpeg',
                0.88
              );
            }
          },
          'image/webp',
          0.88
        );
      });

      await onConfirm(blob);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : t.errorText);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-sm rounded-2xl bg-[#13151c] border border-white/15 p-5 space-y-4 shadow-2xl">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-display text-sm font-bold text-[#f3efe6]">{t.avatarCropTitle}</h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-[#9ca3af] hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-[#9ca3af]">{t.avatarCropHint}</p>

        <div className="flex justify-center">
          <div className="relative rounded-2xl overflow-hidden border-2 border-[#e09f5a]/50 bg-[#0b0c10] touch-none select-none shadow-lg">
            <canvas
              ref={canvasRef}
              width={PREVIEW_SIZE}
              height={PREVIEW_SIZE}
              onPointerDown={(e) => {
                (e.target as HTMLElement).setPointerCapture(e.pointerId);
                draggingRef.current = {
                  startX: e.clientX,
                  startY: e.clientY,
                  origX: offset.x,
                  origY: offset.y,
                };
              }}
              onPointerMove={(e) => {
                if (!draggingRef.current || !imgEl) return;
                const dx = e.clientX - draggingRef.current.startX;
                const dy = e.clientY - draggingRef.current.startY;
                setOffset(
                  clampOffset(
                    draggingRef.current.origX + dx,
                    draggingRef.current.origY + dy,
                    zoom,
                    imgEl
                  )
                );
              }}
              onPointerUp={() => {
                draggingRef.current = null;
              }}
              onPointerCancel={() => {
                draggingRef.current = null;
              }}
              className="block cursor-grab active:cursor-grabbing"
              style={{ width: PREVIEW_SIZE, height: PREVIEW_SIZE }}
            />
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <ZoomOut className="w-4 h-4 text-[#9ca3af] shrink-0" />
          <input
            type="range"
            min={1}
            max={3}
            step={0.05}
            value={zoom}
            onChange={(e) => {
              const nextZoom = Number(e.target.value);
              setZoom(nextZoom);
              if (imgEl) {
                setOffset((prev) => clampOffset(prev.x, prev.y, nextZoom, imgEl));
              }
            }}
            aria-label={t.avatarZoomLabel}
            className="flex-1 h-1.5 accent-[#e09f5a] cursor-pointer"
          />
          <ZoomIn className="w-4 h-4 text-[#9ca3af] shrink-0" />
        </div>

        {error && (
          <p className="text-xs text-[#f87171] bg-[#d95d4e]/10 border border-[#d95d4e]/30 rounded-xl px-3 py-2">
            {error}
          </p>
        )}

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-xs text-[#d1d5db] cursor-pointer"
          >
            {t.close}
          </button>
          <button
            type="button"
            disabled={saving || !imgEl}
            onClick={() => void handleSave()}
            className="px-4 py-2 rounded-xl bg-[#d95d4e] hover:bg-[#c84d3e] disabled:opacity-40 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
            <span>{t.avatarSaveUploadBtn}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
