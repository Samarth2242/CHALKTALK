import React, { useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  ChevronLeft,
  ChevronRight,
  Eraser,
  Hand,
  Highlighter,
  MousePointer2,
  PenTool,
  Square,
  ArrowUpRight,
  Type,
  Sparkles,
  Undo2,
  Trash2,
  Youtube,
  Clock,
  PhoneCall,
  PhoneOff,
  Mic,
  MicOff,
  Loader2,
} from 'lucide-react';
import type { CanvasAnnotation, CanvasTool, StrokePoint, StudyDocument } from '../types';
import {
  UploadDocsIllustration,
  IndexBadge,
  VideoLectureIllustration,
  LiveDrawIllustration,
  FourierSampleIllustration,
  SplitSessionButton,
} from './EditorialIllustrations';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface InteractiveCanvasHandle {
  captureSnapshot: () => string | null;
}

interface InteractiveCanvasProps {
  document: StudyDocument;
  annotations: CanvasAnnotation[];
  activeTool: CanvasTool;
  activeColor: string;
  onToolChange: (tool: CanvasTool) => void;
  onColorChange: (color: string) => void;
  onAddAnnotation: (ann: CanvasAnnotation) => void;
  onRemoveAnnotation?: (id: string) => void;
  onUndoAnnotation: () => void;
  onClearAnnotations: () => void;
  onHighlightCompleted: (bounds: { x1: number; y1: number; x2: number; y2: number }, ann: CanvasAnnotation) => void;
  onPageChange: (page: number, extractedText: string) => void;
  onPdfLoaded: (pageCount: number, firstPageText: string) => void;
  onSelectQuickMode: (mode: 'upload' | 'youtube' | 'sample') => void;
  onAskAboutTimestamp?: (seconds: number, lineText: string) => void;
  youtubeSeekRequest?: { seconds: number; nonce: number } | null;
  onYouTubeSeeked?: (seconds: number) => void;
  onExploreMoreYouTube?: (startSeconds: number) => void;
  isExploringYouTube?: boolean;
  liveStatus?: 'disconnected' | 'connecting' | 'connected' | 'error';
  micMuted?: boolean;
  micLevel?: number;
  teacherSpeaking?: boolean;
  onToggleLiveSession?: () => void;
  onToggleMicMute?: () => void;
  canvasOverlay?: React.ReactNode;
  hasCanvasArtifacts?: boolean;
  onZoomChange?: (zoom: number) => void;
}

const PALETTE = [
  { name: 'Ink', hex: '#0D1520' },
  { name: 'Coral', hex: '#FF5D22' },
  { name: 'Blue', hex: '#5298FF' },
  { name: 'Mint', hex: '#4ADE80' },
  { name: 'Lavender', hex: '#C084FC' },
];

function distToSegment(p: StrokePoint, a: StrokePoint, b: StrokePoint): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function hitTestAnnotation(pt: StrokePoint, ann: CanvasAnnotation): boolean {
  if (!ann.points || ann.points.length === 0) return false;
  if (ann.tool === 'text') {
    const p0 = ann.points[0];
    return pt.x >= p0.x - 0.02 && pt.x <= p0.x + 0.28 && pt.y >= p0.y - 0.06 && pt.y <= p0.y + 0.03;
  }
  if ((ann.tool === 'rect' || ann.tool === 'spotlight') && ann.points.length >= 2) {
    const p0 = ann.points[0];
    const p1 = ann.points[ann.points.length - 1];
    const minX = Math.min(p0.x, p1.x) - 0.02;
    const maxX = Math.max(p0.x, p1.x) + 0.02;
    const minY = Math.min(p0.y, p1.y) - 0.02;
    const maxY = Math.max(p0.y, p1.y) + 0.02;
    return pt.x >= minX && pt.x <= maxX && pt.y >= minY && pt.y <= maxY;
  }
  if (ann.points.length === 1) {
    return Math.hypot(pt.x - ann.points[0].x, pt.y - ann.points[0].y) <= 0.035;
  }
  for (let i = 0; i < ann.points.length - 1; i++) {
    if (distToSegment(pt, ann.points[i], ann.points[i + 1]) <= 0.03) return true;
  }
  return false;
}

export const InteractiveCanvas = React.forwardRef<InteractiveCanvasHandle, InteractiveCanvasProps>(
  (
    {
      document,
      annotations,
      activeTool,
      activeColor,
      onToolChange,
      onColorChange,
      onAddAnnotation,
      onRemoveAnnotation,
      onUndoAnnotation,
      onClearAnnotations,
      onHighlightCompleted,
      onPageChange,
      onPdfLoaded,
      onSelectQuickMode,
      onAskAboutTimestamp,
      youtubeSeekRequest,
      onYouTubeSeeked,
      onExploreMoreYouTube,
      isExploringYouTube,
      liveStatus = 'disconnected',
      micMuted = false,
      micLevel = 0,
      teacherSpeaking = false,
      onToggleLiveSession,
      onToggleMicMute,
      canvasOverlay,
      hasCanvasArtifacts = false,
      onZoomChange,
    },
    ref
  ) => {
    const stageRef = useRef<HTMLDivElement | null>(null);
    const baseCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const pdfDocRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);
    const pdfCacheRef = useRef<{ key: string; canvas: HTMLCanvasElement; w: number; h: number } | null>(null);
    const imgRef = useRef<HTMLImageElement | null>(null);
    const [pdfRenderTick, setPdfRenderTick] = useState(0);

    const [stageSize, setStageSize] = useState({ width: 920, height: 620 });
    const [viewport, setViewport] = useState({ zoom: 1, panX: 0, panY: 0 });
    const viewportRef = useRef(viewport);
    useEffect(() => {
      viewportRef.current = viewport;
    }, [viewport]);
    const [isPanning, setIsPanning] = useState(false);
    const [spaceHeld, setSpaceHeld] = useState(false);
    const currentPage = document.currentPage || 1;
    const panStartRef = useRef<{ clientX: number; clientY: number; panX: number; panY: number } | null>(null);
    const pinchRef = useRef<{ dist: number; midX: number; midY: number; zoom: number; panX: number; panY: number } | null>(null);

    const clampViewport = useCallback(
      (rawPanX: number, rawPanY: number, zoom: number) => {
        const W = stageSize.width;
        const H = stageSize.height;
        const margin = 96;

        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        let hasElement = false;

        if (document.kind !== 'whiteboard') {
          minX = Math.min(minX, 16);
          minY = Math.min(minY, 16);
          maxX = Math.max(maxX, W - 16);
          maxY = Math.max(maxY, H - 16);
          hasElement = true;
        }

        const pageAnns = annotations.filter((a) => !a.page || a.page === currentPage);
        for (const ann of pageAnns) {
          for (const p of ann.points || []) {
            minX = Math.min(minX, p.x * W);
            minY = Math.min(minY, p.y * H);
            maxX = Math.max(maxX, p.x * W);
            maxY = Math.max(maxY, p.y * H);
            hasElement = true;
          }
        }

        const stageEl = stageRef.current;
        const curVp = viewportRef.current;
        if (stageEl) {
          const sr = stageEl.getBoundingClientRect();
          const cards = stageEl.querySelectorAll<HTMLElement>('[data-canvas-artifact]');
          cards.forEach((card) => {
            const cr = card.getBoundingClientRect();
            const wx1 = (cr.left - sr.left - curVp.panX - W / 2) / curVp.zoom + W / 2;
            const wy1 = (cr.top - sr.top - curVp.panY - H / 2) / curVp.zoom + H / 2;
            const wx2 = (cr.right - sr.left - curVp.panX - W / 2) / curVp.zoom + W / 2;
            const wy2 = (cr.bottom - sr.top - curVp.panY - H / 2) / curVp.zoom + H / 2;
            minX = Math.min(minX, wx1);
            minY = Math.min(minY, wy1);
            maxX = Math.max(maxX, wx2);
            maxY = Math.max(maxY, wy2);
            hasElement = true;
          });
        }

        // Fallback box on completely fresh blank whiteboard so hand panning works comfortably with a bounded margin
        if (!hasElement) {
          minX = 0;
          minY = 0;
          maxX = W;
          maxY = H;
        }

        const minPanX = margin - W / 2 - (maxX - W / 2) * zoom;
        const maxPanX = (W - margin) - W / 2 - (minX - W / 2) * zoom;
        const minPanY = margin - H / 2 - (maxY - H / 2) * zoom;
        const maxPanY = (H - margin) - H / 2 - (minY - H / 2) * zoom;

        return {
          zoom,
          panX: Math.min(Math.max(rawPanX, Math.min(minPanX, maxPanX)), Math.max(minPanX, maxPanX)),
          panY: Math.min(Math.max(rawPanY, Math.min(minPanY, maxPanY)), Math.max(minPanY, maxPanY)),
        };
      },
      [stageSize.width, stageSize.height, document.kind, annotations, currentPage]
    );
    const [draftAnnotation, setDraftAnnotation] = useState<CanvasAnnotation | null>(null);
    const [laserPos, setLaserPos] = useState<StrokePoint | null>(null);
    const [textPromptPos, setTextPromptPos] = useState<StrokePoint | null>(null);
    const [textDraft, setTextDraft] = useState('');
    const [hoveredAnnId, setHoveredAnnId] = useState<string | null>(null);
    const [ytSeekSeconds, setYtSeekSeconds] = useState<number>(0);
    const [ytAutoplay, setYtAutoplay] = useState<boolean>(false);
    const [ytSideTab, setYtSideTab] = useState<'chapters' | 'transcript'>('chapters');

    useEffect(() => {
      setViewport({ zoom: 1, panX: 0, panY: 0 });
    }, [document.id]);

    useEffect(() => {
      const onKeyDown = (ev: KeyboardEvent) => {
        const tag = (ev.target as HTMLElement)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA') return;
        if (ev.code === 'Space') setSpaceHeld(true);
      };
      const onKeyUp = (ev: KeyboardEvent) => {
        if (ev.code === 'Space') setSpaceHeld(false);
      };
      window.addEventListener('keydown', onKeyDown);
      window.addEventListener('keyup', onKeyUp);
      return () => {
        window.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('keyup', onKeyUp);
      };
    }, []);

    useEffect(() => {
      onZoomChange?.(viewport.zoom);
    }, [viewport.zoom, onZoomChange]);

    const zoomBy = useCallback(
      (delta: number) => {
        setViewport((prev) => {
          const nextZoom = Math.min(3, Math.max(0.45, Number((prev.zoom + delta).toFixed(2))));
          return clampViewport(prev.panX, prev.panY, nextZoom);
        });
      },
      [clampViewport]
    );

    const stageInteractRef = useRef({
      activeTool,
      hasElements: false,
      zoomBy,
      clampViewport,
    });
    stageInteractRef.current = {
      activeTool,
      hasElements: annotations.length > 0 || hasCanvasArtifacts,
      zoomBy,
      clampViewport,
    };

    // Attach non-passive native listeners so trackpad/touch pinching inside the canvas
    // zooms ONLY the canvas area and never triggers whole-browser page zoom.
    useEffect(() => {
      if (document.kind === 'youtube') return;
      const el = stageRef.current;
      if (!el) return;

      const onNativeWheel = (e: WheelEvent) => {
        const { activeTool: tool, hasElements, zoomBy: zoomFn, clampViewport: clampFn } = stageInteractRef.current;
        if (e.ctrlKey || e.metaKey || tool === 'hand') {
          e.preventDefault();
          e.stopPropagation();
          const delta =
            e.ctrlKey || e.metaKey
              ? Math.max(-0.22, Math.min(0.22, -e.deltaY * 0.005))
              : e.deltaY < 0
              ? 0.14
              : -0.14;
          if (delta !== 0) zoomFn(delta);
        } else if (viewportRef.current.zoom > 1 || Math.abs(e.deltaX) > 2 || hasElements) {
          e.preventDefault();
          setViewport((prev) => clampFn(prev.panX - e.deltaX, prev.panY - e.deltaY, prev.zoom));
        }
      };

      const onNativeTouchStart = (e: TouchEvent) => {
        if (e.touches.length === 2) {
          e.preventDefault();
          e.stopPropagation();
          const [t1, t2] = [e.touches[0], e.touches[1]];
          setDraftAnnotation(null);
          setIsPanning(false);
          pinchRef.current = {
            dist: Math.max(1, Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY)),
            midX: (t1.clientX + t2.clientX) / 2,
            midY: (t1.clientY + t2.clientY) / 2,
            zoom: viewportRef.current.zoom,
            panX: viewportRef.current.panX,
            panY: viewportRef.current.panY,
          };
        }
      };

      const onNativeTouchMove = (e: TouchEvent) => {
        if (e.touches.length === 2 && pinchRef.current) {
          e.preventDefault();
          e.stopPropagation();
          const [t1, t2] = [e.touches[0], e.touches[1]];
          const dist = Math.max(1, Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY));
          const midX = (t1.clientX + t2.clientX) / 2;
          const midY = (t1.clientY + t2.clientY) / 2;
          const nextZoom = Math.min(
            3,
            Math.max(0.45, Number((pinchRef.current.zoom * (dist / pinchRef.current.dist)).toFixed(2)))
          );
          const nextPanX = pinchRef.current.panX + (midX - pinchRef.current.midX);
          const nextPanY = pinchRef.current.panY + (midY - pinchRef.current.midY);
          setViewport(stageInteractRef.current.clampViewport(nextPanX, nextPanY, nextZoom));
        }
      };

      const onNativeTouchEnd = (e: TouchEvent) => {
        if (e.touches.length < 2) {
          pinchRef.current = null;
        }
      };

      let gestureBaseZoom = 1;
      const onGestureStart = (e: Event) => {
        e.preventDefault();
        gestureBaseZoom = viewportRef.current.zoom;
      };
      const onGestureChange = (e: any) => {
        e.preventDefault();
        const scale = typeof e?.scale === 'number' ? e.scale : 1;
        const nextZoom = Math.min(3, Math.max(0.45, Number((gestureBaseZoom * scale).toFixed(2))));
        setViewport((prev) => stageInteractRef.current.clampViewport(prev.panX, prev.panY, nextZoom));
      };
      const onGestureEnd = (e: Event) => {
        e.preventDefault();
      };

      el.addEventListener('wheel', onNativeWheel, { passive: false });
      el.addEventListener('touchstart', onNativeTouchStart, { passive: false });
      el.addEventListener('touchmove', onNativeTouchMove, { passive: false });
      el.addEventListener('touchend', onNativeTouchEnd);
      el.addEventListener('touchcancel', onNativeTouchEnd);
      el.addEventListener('gesturestart', onGestureStart, { passive: false });
      el.addEventListener('gesturechange', onGestureChange, { passive: false });
      el.addEventListener('gestureend', onGestureEnd, { passive: false });

      return () => {
        el.removeEventListener('wheel', onNativeWheel);
        el.removeEventListener('touchstart', onNativeTouchStart);
        el.removeEventListener('touchmove', onNativeTouchMove);
        el.removeEventListener('touchend', onNativeTouchEnd);
        el.removeEventListener('touchcancel', onNativeTouchEnd);
        el.removeEventListener('gesturestart', onGestureStart);
        el.removeEventListener('gesturechange', onGestureChange);
        el.removeEventListener('gestureend', onGestureEnd);
      };
    }, [document.id, document.kind]);

    useEffect(() => {
      if (youtubeSeekRequest) {
        setYtSeekSeconds(youtubeSeekRequest.seconds);
        setYtAutoplay(true);
      }
    }, [youtubeSeekRequest]);

    // ResizeObserver to keep overlay crisp across both board and YouTube video stages
    useEffect(() => {
      const el = stageRef.current;
      if (!el) return;
      const obs = new ResizeObserver((entries) => {
        for (const entry of entries) {
          const w = Math.max(280, Math.floor(entry.contentRect.width));
          const h = Math.max(180, Math.floor(entry.contentRect.height));
          setStageSize({ width: w, height: h });
        }
      });
      obs.observe(el);
      return () => obs.disconnect();
    }, [document.kind, document.id]);

    // Load PDF document when dataUrl changes
    useEffect(() => {
      if (document.kind !== 'pdf' || !document.dataUrl) {
        pdfDocRef.current = null;
        return;
      }
      let cancelled = false;
      (async () => {
        try {
          const loadingTask = pdfjsLib.getDocument({ url: document.dataUrl! });
          const pdf = await loadingTask.promise;
          if (cancelled) return;
          pdfDocRef.current = pdf;
          const page = await pdf.getPage(1);
          const txt = await page.getTextContent();
          const pageText = txt.items.map((it: any) => it.str || '').join(' ');
          onPdfLoaded(pdf.numPages, pageText);
        } catch (err) {
          console.error('PDF load error:', err);
        }
      })();
      return () => {
        cancelled = true;
      };
    }, [document.id, document.kind, document.dataUrl]);

    // Cache rendered PDF page to offscreen canvas so 60fps panning & zooming never flickers
    useEffect(() => {
      if (document.kind !== 'pdf' || !pdfDocRef.current) {
        pdfCacheRef.current = null;
        return;
      }
      const safePage = Math.min(Math.max(1, currentPage), pdfDocRef.current.numPages);
      const cacheKey = `${document.id}:${safePage}:${stageSize.width}x${stageSize.height}`;
      if (pdfCacheRef.current?.key === cacheKey) return;

      let cancelled = false;
      (async () => {
        try {
          const pdf = pdfDocRef.current!;
          const page = await pdf.getPage(safePage);
          if (cancelled) return;
          const viewport0 = page.getViewport({ scale: 1 });
          const fitScale = Math.min(
            (stageSize.width - 32) / viewport0.width,
            (stageSize.height - 32) / viewport0.height
          );
          const dpr = Math.min(2, window.devicePixelRatio || 1);
          const viewport = page.getViewport({ scale: fitScale * dpr });
          const off = window.document.createElement('canvas');
          off.width = Math.max(1, Math.floor(viewport.width));
          off.height = Math.max(1, Math.floor(viewport.height));
          const offCtx = off.getContext('2d');
          if (!offCtx) return;
          await page.render({ canvasContext: offCtx, viewport, canvas: off }).promise;
          if (cancelled) return;
          pdfCacheRef.current = {
            key: cacheKey,
            canvas: off,
            w: viewport.width / dpr,
            h: viewport.height / dpr,
          };
          setPdfRenderTick((t) => t + 1);
        } catch (err) {
          console.error('PDF cache render error:', err);
        }
      })();
      return () => {
        cancelled = true;
      };
    }, [document.id, document.kind, document.pdfPageCount, currentPage, stageSize]);

    // Render base layer with smooth camera pan & zoom across infinite viewport
    useEffect(() => {
      const canvas = baseCanvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const dpr = window.devicePixelRatio || 1;
      const W = stageSize.width;
      const H = stageSize.height;
      canvas.width = W * dpr;
      canvas.height = H * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Fill entire viewport cleanly & draw synced infinite grid
      ctx.fillStyle = '#F7F7F5';
      ctx.fillRect(0, 0, W, H);

      const step = Math.max(8, 28 * viewport.zoom);
      const originX = ((W / 2 + viewport.panX - (W / 2) * viewport.zoom) % step + step) % step;
      const originY = ((H / 2 + viewport.panY - (H / 2) * viewport.zoom) % step + step) % step;
      ctx.strokeStyle = '#DCE8F7';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let gx = originX; gx < W; gx += step) {
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, H);
      }
      for (let gy = originY; gy < H; gy += step) {
        ctx.moveTo(0, gy);
        ctx.lineTo(W, gy);
      }
      ctx.stroke();

      // Apply camera transform for world-space document layer
      ctx.save();
      ctx.translate(W / 2 + viewport.panX, H / 2 + viewport.panY);
      ctx.scale(viewport.zoom, viewport.zoom);
      ctx.translate(-W / 2, -H / 2);

      if (document.kind === 'pdf' && pdfCacheRef.current) {
        const { canvas: off, w: pw, h: ph } = pdfCacheRef.current;
        const offsetX = (W - pw) / 2;
        const offsetY = (H - ph) / 2;
        ctx.save();
        ctx.fillStyle = '#FFFFFF';
        ctx.shadowColor = 'rgba(13,21,32,0.12)';
        ctx.shadowBlur = 14;
        ctx.fillRect(offsetX, offsetY, pw, ph);
        ctx.restore();
        ctx.drawImage(off, offsetX, offsetY, pw, ph);
      } else if (document.kind === 'image' && document.dataUrl) {
        const paintImg = (img: HTMLImageElement) => {
          const scale = Math.min((W - 32) / img.width, (H - 32) / img.height);
          const w = img.width * scale;
          const h = img.height * scale;
          const x = (W - w) / 2;
          const y = (H - h) / 2;
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(x, y, w, h);
          ctx.drawImage(img, x, y, w, h);
          ctx.strokeStyle = '#0D1520';
          ctx.lineWidth = 1.2;
          ctx.strokeRect(x, y, w, h);
        };
        if (imgRef.current && imgRef.current.src === document.dataUrl && imgRef.current.complete) {
          paintImg(imgRef.current);
        } else {
          const img = new Image();
          img.onload = () => {
            imgRef.current = img;
            setPdfRenderTick((t) => t + 1);
          };
          img.src = document.dataUrl;
        }
      } else if (document.kind === 'notes' && document.textContent) {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(28, 24, W - 56, H - 48);
        ctx.strokeStyle = '#0D1520';
        ctx.lineWidth = 1;
        ctx.strokeRect(28, 24, W - 56, H - 48);

        ctx.fillStyle = '#0D1520';
        ctx.font = '600 15px "Space Grotesk", sans-serif';
        ctx.fillText(document.title.toUpperCase(), 48, 56);

        ctx.font = '400 14px "DM Sans", sans-serif';
        const words = document.textContent.split(/\s+/);
        let line = '';
        let y = 88;
        const maxWidth = W - 96;
        for (const word of words) {
          const test = line ? `${line} ${word}` : word;
          if (ctx.measureText(test).width > maxWidth) {
            ctx.fillText(line, 48, y);
            line = word;
            y += 22;
            if (y > H - 48) break;
          } else {
            line = test;
          }
        }
        if (line && y <= H - 48) {
          ctx.fillText(line, 48, y);
        }
      }

      ctx.restore();
    }, [document.id, document.kind, document.dataUrl, document.textContent, document.title, currentPage, stageSize, viewport, pdfRenderTick]);

    const drawAnnotationItem = useCallback(
      (ctx: CanvasRenderingContext2D, ann: CanvasAnnotation, w: number, h: number, progress = 1) => {
        if (!ann.points || ann.points.length === 0) return;
        const pClamp = Math.min(1, Math.max(0, progress));
        ctx.save();

        const getPolylinePrefix = (pts: StrokePoint[], prog: number): { sliced: StrokePoint[]; tip: StrokePoint } => {
          if (pts.length === 0) return { sliced: [], tip: { x: 0.5, y: 0.5 } };
          if (pts.length === 1 || prog >= 0.999) return { sliced: pts, tip: pts[pts.length - 1] };
          if (prog <= 0.001) return { sliced: [pts[0]], tip: pts[0] };

          const segLens: number[] = [];
          let totalLen = 0;
          for (let i = 0; i < pts.length - 1; i++) {
            const len = Math.hypot((pts[i + 1].x - pts[i].x) * w, (pts[i + 1].y - pts[i].y) * h);
            segLens.push(len);
            totalLen += len;
          }
          if (totalLen < 0.5) return { sliced: pts, tip: pts[pts.length - 1] };

          const targetLen = totalLen * prog;
          let acc = 0;
          const sliced: StrokePoint[] = [pts[0]];
          for (let i = 0; i < segLens.length; i++) {
            const slen = segLens[i];
            if (acc + slen <= targetLen) {
              sliced.push(pts[i + 1]);
              acc += slen;
            } else {
              const frac = slen > 0 ? (targetLen - acc) / slen : 0;
              const interp: StrokePoint = {
                x: pts[i].x + (pts[i + 1].x - pts[i].x) * frac,
                y: pts[i].y + (pts[i + 1].y - pts[i].y) * frac,
              };
              sliced.push(interp);
              return { sliced, tip: interp };
            }
          }
          return { sliced, tip: pts[pts.length - 1] };
        };

        const traceSmoothCurve = (pts: StrokePoint[]) => {
          if (pts.length === 0) return;
          ctx.beginPath();
          if (pts.length === 1) {
            ctx.arc(pts[0].x * w, pts[0].y * h, 1.5, 0, Math.PI * 2);
            return;
          }
          ctx.moveTo(pts[0].x * w, pts[0].y * h);
          if (pts.length === 2) {
            ctx.lineTo(pts[1].x * w, pts[1].y * h);
            return;
          }
          for (let i = 1; i < pts.length - 1; i++) {
            const xc = ((pts[i].x + pts[i + 1].x) / 2) * w;
            const yc = ((pts[i].y + pts[i + 1].y) / 2) * h;
            ctx.quadraticCurveTo(pts[i].x * w, pts[i].y * h, xc, yc);
          }
          const last = pts[pts.length - 1];
          ctx.lineTo(last.x * w, last.y * h);
        };

        const drawPenCursor = (tip: StrokePoint) => {
          if (pClamp >= 0.999) return;
          ctx.save();
          ctx.globalAlpha = 1;
          ctx.fillStyle = ann.color || '#FF5D22';
          ctx.beginPath();
          ctx.arc(tip.x * w, tip.y * h, 4.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#FFFFFF';
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.restore();
        };

        if (ann.tool === 'highlighter') {
          const { sliced, tip } = getPolylinePrefix(ann.points, pClamp);
          ctx.strokeStyle = ann.color;
          ctx.globalAlpha = 0.28;
          ctx.lineWidth = ann.strokeWidth || 18;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          traceSmoothCurve(sliced);
          ctx.stroke();
          drawPenCursor(tip);
        } else if (ann.tool === 'pen') {
          const { sliced, tip } = getPolylinePrefix(ann.points, pClamp);
          ctx.strokeStyle = ann.color;
          ctx.lineWidth = ann.strokeWidth || 2.8;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          traceSmoothCurve(sliced);
          ctx.stroke();
          drawPenCursor(tip);
          if (ann.text && ann.points.length > 0 && pClamp > 0.65) {
            const anchor = ann.points[0];
            ctx.font = '600 13px "DM Sans", sans-serif';
            ctx.lineWidth = 3.5;
            ctx.strokeStyle = 'rgba(247, 247, 245, 0.92)';
            ctx.strokeText(ann.text, anchor.x * w, Math.max(16, anchor.y * h - 8), 240);
            ctx.fillStyle = ann.color;
            ctx.fillText(ann.text, anchor.x * w, Math.max(16, anchor.y * h - 8), 240);
          }
        } else if ((ann.tool === 'rect' || ann.tool === 'spotlight') && ann.points.length >= 2) {
          const p0 = ann.points[0];
          const p1 = ann.points[ann.points.length - 1];
          const minX = Math.min(p0.x, p1.x);
          const minY = Math.min(p0.y, p1.y);
          const maxX = Math.max(p0.x, p1.x);
          const maxY = Math.max(p0.y, p1.y);
          const rx = minX * w;
          const ry = minY * h;
          const rw = (maxX - minX) * w;
          const rh = (maxY - minY) * h;

          if (pClamp >= 0.999) {
            ctx.fillStyle = ann.color;
            ctx.globalAlpha = 0.05;
            ctx.fillRect(rx, ry, rw, rh);
            ctx.globalAlpha = 0.9;
            ctx.strokeStyle = ann.color;
            ctx.lineWidth = 1.8;
            ctx.strokeRect(rx, ry, rw, rh);
          } else {
            const boxPts: StrokePoint[] = [
              { x: minX, y: minY },
              { x: maxX, y: minY },
              { x: maxX, y: maxY },
              { x: minX, y: maxY },
              { x: minX, y: minY },
            ];
            const { sliced, tip } = getPolylinePrefix(boxPts, pClamp);
            ctx.globalAlpha = 0.9;
            ctx.strokeStyle = ann.color;
            ctx.lineWidth = 1.8;
            ctx.beginPath();
            sliced.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x * w, p.y * h) : ctx.lineTo(p.x * w, p.y * h)));
            ctx.stroke();
            drawPenCursor(tip);
          }
        } else if (ann.tool === 'arrow' && ann.points.length >= 2) {
          const { sliced, tip } = getPolylinePrefix(ann.points, pClamp);
          ctx.strokeStyle = ann.color;
          ctx.fillStyle = ann.color;
          ctx.lineWidth = ann.strokeWidth || 2.6;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          traceSmoothCurve(sliced);
          ctx.stroke();
          drawPenCursor(tip);

          if (pClamp >= 0.85 && sliced.length >= 2) {
            const pPrev = sliced[sliced.length - 2];
            const pEnd = sliced[sliced.length - 1];
            const x1 = pPrev.x * w;
            const y1 = pPrev.y * h;
            const x2 = pEnd.x * w;
            const y2 = pEnd.y * h;
            const angle = Math.atan2(y2 - y1, x2 - x1);
            const headLen = 11;
            ctx.beginPath();
            ctx.moveTo(x2, y2);
            ctx.lineTo(x2 - headLen * Math.cos(angle - Math.PI / 6), y2 - headLen * Math.sin(angle - Math.PI / 6));
            ctx.lineTo(x2 - headLen * Math.cos(angle + Math.PI / 6), y2 - headLen * Math.sin(angle + Math.PI / 6));
            ctx.closePath();
            ctx.fill();
          }

          if (ann.text && pClamp > 0.65) {
            const tail = ann.points[0];
            ctx.font = '600 13px "DM Sans", sans-serif';
            ctx.lineWidth = 3.5;
            ctx.strokeStyle = 'rgba(247, 247, 245, 0.92)';
            ctx.strokeText(ann.text, tail.x * w + 4, Math.max(16, tail.y * h - 8), 240);
            ctx.fillStyle = ann.color;
            ctx.fillText(ann.text, tail.x * w + 4, Math.max(16, tail.y * h - 8), 240);
          }
        } else if (ann.tool === 'text' && ann.text) {
          const p0 = ann.points[0];
          const tx = p0.x * w;
          const ty = Math.max(20, p0.y * h);
          ctx.globalAlpha = Math.min(1, pClamp * 1.4);
          const lines = ann.text.split('\n').slice(0, 4);
          ctx.font = '600 15px "DM Sans", sans-serif';
          ctx.textBaseline = 'alphabetic';
          lines.forEach((line, idx) => {
            const ly = ty + idx * 19;
            ctx.lineWidth = 4;
            ctx.strokeStyle = 'rgba(247, 247, 245, 0.94)';
            ctx.strokeText(line, tx, ly, 300);
            ctx.fillStyle = ann.color || '#0D1520';
            ctx.fillText(line, tx, ly, 300);
          });
        }

        ctx.restore();
      },
      []
    );

    // Render annotation overlay with progressive start-to-end human ink playback for AI teacher marks
    useEffect(() => {
      const canvas = overlayCanvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const TEACHER_DRAW_DURATION_MS = 850;
      let rafId = 0;

      const renderFrame = () => {
        const dpr = window.devicePixelRatio || 1;
        const W = stageSize.width;
        const H = stageSize.height;
        canvas.width = W * dpr;
        canvas.height = H * dpr;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        ctx.clearRect(0, 0, W, H);

        ctx.save();
        if (document.kind !== 'youtube') {
          ctx.translate(W / 2 + viewport.panX, H / 2 + viewport.panY);
          ctx.scale(viewport.zoom, viewport.zoom);
          ctx.translate(-W / 2, -H / 2);
        }

        const now = Date.now();
        let needsAnotherFrame = false;
        const pageAnnotations = annotations.filter((a) => !a.page || a.page === currentPage);

        for (const ann of pageAnnotations) {
          let prog = 1;
          if (ann.author === 'teacher') {
            const elapsed = now - ann.createdAt;
            if (elapsed >= 0 && elapsed < TEACHER_DRAW_DURATION_MS) {
              const rawT = elapsed / TEACHER_DRAW_DURATION_MS;
              prog = 1 - Math.pow(1 - rawT, 2);
              needsAnotherFrame = true;
            }
          }
          drawAnnotationItem(ctx, ann, W, H, prog);
          if (hoveredAnnId === ann.id && activeTool === 'eraser') {
            let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
            for (const p of ann.points) {
              x1 = Math.min(x1, p.x);
              y1 = Math.min(y1, p.y);
              x2 = Math.max(x2, p.x);
              y2 = Math.max(y2, p.y);
            }
            ctx.save();
            ctx.strokeStyle = '#FF5D22';
            ctx.lineWidth = 2;
            ctx.setLineDash([4, 3]);
            ctx.strokeRect(
              x1 * W - 8,
              y1 * H - 16,
              Math.max(24, (x2 - x1) * W + 16),
              Math.max(24, (y2 - y1) * H + 24)
            );
            ctx.restore();
          }
        }
        if (draftAnnotation) {
          drawAnnotationItem(ctx, draftAnnotation, W, H, 1);
        }
        if (laserPos) {
          ctx.save();
          ctx.fillStyle = '#FF5D22';
          ctx.beginPath();
          ctx.arc(laserPos.x * W, laserPos.y * H, 7, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#5298FF';
          ctx.lineWidth = 3;
          ctx.stroke();
          ctx.restore();
        }
        ctx.restore();

        if (needsAnotherFrame) {
          rafId = window.requestAnimationFrame(renderFrame);
        }
      };

      renderFrame();
      return () => {
        if (rafId) window.cancelAnimationFrame(rafId);
      };
    }, [annotations, draftAnnotation, laserPos, stageSize, currentPage, drawAnnotationItem, hoveredAnnId, activeTool, viewport, document.kind]);

    // Expose composite screenshot for Gemini Live & Flash (includes visible canvas artifacts + ink over them!)
    useImperativeHandle(ref, () => ({
      captureSnapshot: () => {
        const overlay = overlayCanvasRef.current;
        if (!overlay) return null;

        const paintArtifactFrames = (ctx: CanvasRenderingContext2D, targetW: number, targetH: number) => {
          const stageEl = stageRef.current;
          if (!stageEl) return;
          const overlayRect = overlay.getBoundingClientRect();
          if (overlayRect.width <= 0 || overlayRect.height <= 0) return;
          const cards = stageEl.querySelectorAll<HTMLElement>('[data-canvas-artifact]');
          cards.forEach((card) => {
            const title = card.getAttribute('data-canvas-artifact') || 'Artifact';
            const cr = card.getBoundingClientRect();
            const nx = (cr.left - overlayRect.left) / overlayRect.width;
            const ny = (cr.top - overlayRect.top) / overlayRect.height;
            const nw = cr.width / overlayRect.width;
            const nh = cr.height / overlayRect.height;
            const px = nx * targetW;
            const py = ny * targetH;
            const pw = nw * targetW;
            const ph = nh * targetH;
            ctx.save();
            ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
            ctx.strokeStyle = '#0D1520';
            ctx.lineWidth = 2;
            ctx.fillRect(px, py, pw, ph);
            ctx.strokeRect(px, py, pw, ph);
            ctx.fillStyle = '#0D1520';
            ctx.font = '700 12px "DM Sans", sans-serif';
            ctx.fillText(`[ARTIFACT: ${title}]`, px + 10, py + 20, Math.max(40, pw - 20));
            ctx.restore();
          });
        };

        if (document.kind === 'youtube') {
          const merged = window.document.createElement('canvas');
          merged.width = 960;
          merged.height = 540;
          const ctx = merged.getContext('2d');
          if (!ctx) return null;
          ctx.fillStyle = '#0D1520';
          ctx.fillRect(0, 0, merged.width, merged.height);
          ctx.fillStyle = '#FFFFFF';
          ctx.font = '600 14px "JetBrains Mono", monospace';
          const mm = String(Math.floor(ytSeekSeconds / 60)).padStart(2, '0');
          const ss = String(Math.floor(ytSeekSeconds % 60)).padStart(2, '0');
          ctx.fillText(`YOUTUBE FRAME [${mm}:${ss}] — ${document.title}`, 24, 34);
          paintArtifactFrames(ctx, merged.width, merged.height);
          ctx.drawImage(overlay, 0, 0, merged.width, merged.height);
          return merged.toDataURL('image/jpeg', 0.8);
        }
        const base = baseCanvasRef.current;
        if (!base) return null;
        const merged = window.document.createElement('canvas');
        merged.width = 960;
        merged.height = Math.round((stageSize.height / stageSize.width) * 960);
        const ctx = merged.getContext('2d');
        if (!ctx) return null;
        ctx.drawImage(base, 0, 0, merged.width, merged.height);
        paintArtifactFrames(ctx, merged.width, merged.height);
        ctx.drawImage(overlay, 0, 0, merged.width, merged.height);
        return merged.toDataURL('image/jpeg', 0.8);
      },
    }));

    const getPoint = (e: React.PointerEvent<HTMLCanvasElement>): StrokePoint => {
      const rect = e.currentTarget.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      if (document.kind === 'youtube') {
        return {
          x: Math.min(1, Math.max(0, sx / Math.max(1, rect.width))),
          y: Math.min(1, Math.max(0, sy / Math.max(1, rect.height))),
        };
      }
      const W = rect.width || stageSize.width;
      const H = rect.height || stageSize.height;
      return {
        x: ((sx - viewport.panX - W / 2) / viewport.zoom + W / 2) / W,
        y: ((sy - viewport.panY - H / 2) / viewport.zoom + H / 2) / H,
      };
    };

    const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (activeTool === 'hand' || spaceHeld || e.button === 1) {
        e.currentTarget.setPointerCapture(e.pointerId);
        setIsPanning(true);
        panStartRef.current = {
          clientX: e.clientX,
          clientY: e.clientY,
          panX: viewport.panX,
          panY: viewport.panY,
        };
        return;
      }
      if (activeTool === 'select') return;
      const pt = getPoint(e);
      if (activeTool === 'eraser') {
        const pageAnns = annotations.filter((a) => !a.page || a.page === currentPage);
        for (let i = pageAnns.length - 1; i >= 0; i--) {
          if (hitTestAnnotation(pt, pageAnns[i])) {
            onRemoveAnnotation?.(pageAnns[i].id);
            setHoveredAnnId(null);
            return;
          }
        }
        return;
      }
      if (activeTool === 'text') {
        setTextPromptPos(pt);
        setTextDraft('');
        return;
      }
      if (activeTool === 'laser') {
        setLaserPos(pt);
        return;
      }
      e.currentTarget.setPointerCapture(e.pointerId);
      const mappedTool = activeTool === 'pen' || activeTool === 'highlighter' || activeTool === 'rect' || activeTool === 'arrow' ? activeTool : 'pen';
      setDraftAnnotation({
        id: `ann-${Date.now()}`,
        author: 'student',
        tool: mappedTool,
        color: activeTool === 'highlighter' && activeColor === '#0D1520' ? '#FF5D22' : activeColor,
        strokeWidth: activeTool === 'highlighter' ? 22 : 3,
        points: [pt],
        page: currentPage,
        createdAt: Date.now(),
      });
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (isPanning && panStartRef.current) {
        const dx = e.clientX - panStartRef.current.clientX;
        const dy = e.clientY - panStartRef.current.clientY;
        const next = clampViewport(
          panStartRef.current.panX + dx,
          panStartRef.current.panY + dy,
          viewportRef.current.zoom
        );
        setViewport(next);
        return;
      }
      const pt = getPoint(e);
      if (activeTool === 'eraser') {
        const pageAnns = annotations.filter((a) => !a.page || a.page === currentPage);
        let found: string | null = null;
        for (let i = pageAnns.length - 1; i >= 0; i--) {
          if (hitTestAnnotation(pt, pageAnns[i])) {
            found = pageAnns[i].id;
            break;
          }
        }
        setHoveredAnnId(found);
        return;
      }
      if (activeTool === 'laser') {
        if (e.buttons > 0) setLaserPos(pt);
        return;
      }
      if (!draftAnnotation) return;
      if (draftAnnotation.tool === 'rect' || draftAnnotation.tool === 'arrow') {
        setDraftAnnotation({ ...draftAnnotation, points: [draftAnnotation.points[0], pt] });
      } else {
        setDraftAnnotation({ ...draftAnnotation, points: [...draftAnnotation.points, pt] });
      }
    };

    const handlePointerUp = () => {
      if (isPanning) {
        setIsPanning(false);
        panStartRef.current = null;
        return;
      }
      if (activeTool === 'laser') {
        setTimeout(() => setLaserPos(null), 900);
        return;
      }
      if (!draftAnnotation) return;
      const finalized = draftAnnotation;
      setDraftAnnotation(null);
      if (finalized.points.length === 0) return;

      onAddAnnotation(finalized);

      // Compute bounding box so AI teacher immediately knows what student highlighted
      let x1 = 1, y1 = 1, x2 = 0, y2 = 0;
      for (const p of finalized.points) {
        x1 = Math.min(x1, p.x);
        y1 = Math.min(y1, p.y);
        x2 = Math.max(x2, p.x);
        y2 = Math.max(y2, p.y);
      }
      if (finalized.tool === 'highlighter' || finalized.tool === 'rect' || finalized.points.length > 4) {
        onHighlightCompleted({ x1, y1, x2, y2 }, finalized);
      }
    };

    const handlePageNav = async (nextPage: number) => {
      if (!pdfDocRef.current) return;
      const clamped = Math.min(Math.max(1, nextPage), pdfDocRef.current.numPages);
      const page = await pdfDocRef.current.getPage(clamped);
      const txt = await page.getTextContent();
      const extracted = txt.items.map((it: any) => it.str || '').join(' ');
      onPageChange(clamped, extracted);
    };

    const showOnboardingCards =
      document.kind === 'whiteboard' &&
      annotations.length === 0 &&
      !draftAnnotation &&
      liveStatus === 'disconnected' &&
      !hasCanvasArtifacts;

    const toolButtons: Array<{ id: CanvasTool; label: string; icon: React.ReactNode }> = [
      { id: 'select', label: 'Pointer', icon: <MousePointer2 className="w-3.5 h-3.5" /> },
      { id: 'hand', label: 'Move', icon: <Hand className="w-3.5 h-3.5" /> },
      { id: 'highlighter', label: 'Highlight', icon: <Highlighter className="w-3.5 h-3.5" /> },
      { id: 'rect', label: 'Box Focus', icon: <Square className="w-3.5 h-3.5" /> },
      { id: 'pen', label: 'Draw', icon: <PenTool className="w-3.5 h-3.5" /> },
      { id: 'arrow', label: 'Arrow', icon: <ArrowUpRight className="w-3.5 h-3.5" /> },
      { id: 'text', label: 'Note', icon: <Type className="w-3.5 h-3.5" /> },
      { id: 'eraser', label: 'Erase', icon: <Eraser className="w-3.5 h-3.5" /> },
      { id: 'laser', label: 'Laser', icon: <Sparkles className="w-3.5 h-3.5" /> },
    ];

    return (
      <div className="flex flex-col h-full bg-[#F7F7F5] border border-[#0D1520] rounded-lg overflow-hidden">
        {/* Minimal Non-Scrolling Single Canvas Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-1.5 px-2.5 py-1.5 bg-[#FFFFFF] border-b border-[#C9D3E0]">
          <div className="flex flex-wrap items-center gap-0.5">
            {toolButtons.map((t) => (
              <button
                key={t.id}
                type="button"
                title={t.label}
                aria-label={t.label}
                onClick={() => onToolChange(t.id)}
                className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-md text-[11px] font-mono uppercase tracking-wide transition-colors cursor-pointer ${
                  activeTool === t.id
                    ? 'bg-[#0D1520] text-[#FFFFFF] font-semibold'
                    : 'bg-transparent text-[#1E293B] hover:bg-[#F1F5F9] hover:text-[#0D1520]'
                }`}
              >
                {t.icon}
                <span className="hidden 2xl:inline">{t.label}</span>
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {/* Minimal Color Selector */}
            <div className="flex items-center gap-1.5 px-2 py-1 rounded-full bg-[#F7F7F5] border border-[#C9D3E0]">
              {PALETTE.map((c) => {
                const isSelected = activeColor === c.hex;
                return (
                  <button
                    key={c.hex}
                    type="button"
                    title={c.name}
                    aria-label={c.name}
                    onClick={() => onColorChange(c.hex)}
                    style={{ backgroundColor: c.hex }}
                    className={`w-3 h-3 rounded-full transition-all cursor-pointer ${
                      isSelected
                        ? 'ring-2 ring-[#0D1520] ring-offset-1 ring-offset-[#F7F7F5]'
                        : 'opacity-85 hover:opacity-100'
                    }`}
                  />
                );
              })}
            </div>

            {document.kind === 'pdf' && document.pdfPageCount && document.pdfPageCount > 1 && (
              <div className="flex items-center gap-0.5 px-1 py-0.5 rounded-md bg-[#F7F7F5] border border-[#C9D3E0] font-mono text-xs text-[#0D1520]">
                <button
                  type="button"
                  onClick={() => handlePageNav(currentPage - 1)}
                  disabled={currentPage <= 1}
                  className="p-1 rounded hover:bg-[#E2E8F0] disabled:opacity-35 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <span className="px-1 text-[11px] font-semibold">
                  {currentPage}/{document.pdfPageCount}
                </span>
                <button
                  type="button"
                  onClick={() => handlePageNav(currentPage + 1)}
                  disabled={currentPage >= document.pdfPageCount}
                  className="p-1 rounded hover:bg-[#E2E8F0] disabled:opacity-35 cursor-pointer"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <div className="flex items-center gap-0.5 pl-1 border-l border-[#C9D3E0]">
              <button
                type="button"
                onClick={onUndoAnnotation}
                title="Undo last mark"
                className="p-1.5 rounded-md text-[#1E293B] hover:bg-[#F1F5F9] hover:text-[#0D1520] transition-colors cursor-pointer"
              >
                <Undo2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={onClearAnnotations}
                title="Clear screen & open fresh whiteboard"
                className="p-1.5 rounded-md text-[#1E293B] hover:bg-[#FFF0EB] hover:text-[#FF5D22] transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Main Interactive Stage */}
        {document.kind === 'youtube' && document.youtubeVideoId ? (
          <div className="relative flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-0 overflow-y-auto lg:overflow-hidden bg-[#F7F7F5]">
            {canvasOverlay}
            <div className="lg:col-span-7 flex flex-col border-b lg:border-b-0 lg:border-r border-[#C9D3E0] p-3 sm:p-4 gap-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-[#0D1520] font-semibold truncate">
                  <Youtube className="w-4 h-4 text-[#FF5D22] shrink-0" />
                  <span className="truncate">{document.title}</span>
                </span>
                <span className="px-2 py-0.5 rounded-full bg-[#0D1520] text-[#FFFFFF] border border-[#0D1520] font-mono text-[10px] font-semibold shrink-0">
                  {Math.floor(ytSeekSeconds / 60)}:{String(Math.floor(ytSeekSeconds % 60)).padStart(2, '0')}
                </span>
              </div>
              <div ref={stageRef} className="relative w-full aspect-video rounded-[6px] overflow-hidden border border-[#0D1520] bg-[#0D1520] select-none">
                <iframe
                  key={`${document.youtubeVideoId}-${ytSeekSeconds}-${ytAutoplay ? 1 : 0}`}
                  src={`https://www.youtube.com/embed/${document.youtubeVideoId}?start=${ytSeekSeconds}&autoplay=${ytAutoplay ? 1 : 0}&rel=0`}
                  title={document.title}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                  className="w-full h-full"
                />
                <canvas
                  ref={overlayCanvasRef}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  className={`absolute inset-0 w-full h-full z-10 ${
                    activeTool === 'select' ? 'pointer-events-none' : 'pointer-events-auto cursor-crosshair touch-none'
                  }`}
                />
                {textPromptPos && (
                  <div
                    style={{
                      left: `${Math.min(68, textPromptPos.x * 100)}%`,
                      top: `${Math.min(78, textPromptPos.y * 100)}%`,
                    }}
                    className="absolute z-20 bg-[#FFFFFF] border border-[#0D1520] p-2 rounded-[4px] shadow-[3px_3px_0px_#0D1520] flex items-center gap-1.5"
                  >
                    <input
                      type="text"
                      autoFocus
                      value={textDraft}
                      onChange={(e) => setTextDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && textDraft.trim()) {
                          onAddAnnotation({
                            id: `ann-${Date.now()}`,
                            author: 'student',
                            tool: 'text',
                            color: activeColor,
                            strokeWidth: 2,
                            points: [textPromptPos],
                            text: textDraft.trim(),
                            page: currentPage,
                            createdAt: Date.now(),
                          });
                          setTextPromptPos(null);
                        } else if (e.key === 'Escape') {
                          setTextPromptPos(null);
                        }
                      }}
                      placeholder="Video note..."
                      className="bg-[#F7F7F5] border border-[#C9D3E0] text-[#0D1520] px-2 py-1 text-xs rounded-[2px] outline-none focus:border-[#0D1520] w-36"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (textDraft.trim()) {
                          onAddAnnotation({
                            id: `ann-${Date.now()}`,
                            author: 'student',
                            tool: 'text',
                            color: activeColor,
                            strokeWidth: 2,
                            points: [textPromptPos],
                            text: textDraft.trim(),
                            page: currentPage,
                            createdAt: Date.now(),
                          });
                        }
                        setTextPromptPos(null);
                      }}
                      className="px-2 py-1 bg-[#0D1520] text-[#FFFFFF] border border-[#0D1520] font-mono text-[10px] font-semibold uppercase rounded-[2px] cursor-pointer"
                    >
                      Pin
                    </button>
                  </div>
                )}
              </div>
              <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-[#334155]">
                <span>
                  {activeTool === 'select'
                    ? 'Video interactive — pick Highlight or Draw above to sketch over the video.'
                    : 'Drawing over video — switch to Pointer to play or pause.'}
                </span>
                {activeTool !== 'select' && (
                  <button
                    type="button"
                    onClick={() => onToolChange('select')}
                    className="px-2.5 py-0.5 rounded-[3px] bg-[#0D1520] text-[#FFFFFF] font-semibold uppercase text-[10px] shrink-0 cursor-pointer"
                  >
                    Use Pointer
                  </button>
                )}
              </div>
              {document.youtubeOverview && (
                <p className="text-xs leading-relaxed text-[#1E293B] bg-[#FFFFFF] border border-[#C9D3E0] rounded-[4px] p-2.5">
                  {document.youtubeOverview}
                </p>
              )}
              {onToggleLiveSession && (
                <div className="flex justify-center pt-1">
                  {liveStatus === 'connected' ? (
                    <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#0D1520] text-[#FFFFFF] shadow-sm">
                      <span
                        className={`w-2 h-2 rounded-full ${
                          teacherSpeaking ? 'bg-[#4ADE80] animate-pulse' : 'bg-[#FF5D22]'
                        }`}
                      />
                      <span className="font-mono text-[10px] uppercase tracking-wider font-semibold">
                        {teacherSpeaking ? 'Speaking' : micMuted ? 'Muted' : 'Listening'}
                      </span>
                      {onToggleMicMute && (
                        <button
                          type="button"
                          onClick={onToggleMicMute}
                          className="p-1 rounded-full bg-white/15 hover:bg-white/25 text-white cursor-pointer"
                        >
                          {micMuted ? <MicOff className="w-3 h-3" /> : <Mic className="w-3 h-3" />}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={onToggleLiveSession}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#FF5D22] text-white font-mono text-[10px] font-semibold uppercase cursor-pointer"
                      >
                        <PhoneOff className="w-2.5 h-2.5" /> End
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={onToggleLiveSession}
                      disabled={liveStatus === 'connecting'}
                      className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-[#0D1520] hover:bg-[#1E293B] text-[#FFFFFF] font-display text-xs uppercase tracking-wider shadow-sm cursor-pointer disabled:opacity-60"
                    >
                      {liveStatus === 'connecting' ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#FFFFFF]" />
                          Connecting...
                        </>
                      ) : (
                        <>
                          <PhoneCall className="w-3.5 h-3.5 text-[#5298FF]" />
                          Start the session
                        </>
                      )}
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="lg:col-span-5 flex flex-col min-h-[260px] lg:min-h-0 p-3 sm:p-4">
              <div className="flex items-center justify-between gap-2 mb-2.5">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setYtSideTab('chapters')}
                    className={`px-2.5 py-1 rounded-[3px] border font-mono text-[10px] font-semibold uppercase cursor-pointer ${
                      ytSideTab === 'chapters'
                        ? 'bg-[#0D1520] text-[#FFFFFF] border-[#0D1520]'
                        : 'bg-[#FFFFFF] border-[#C9D3E0] text-[#0D1520]'
                    }`}
                  >
                    Video Tour ({document.youtubeChapters?.length || 0})
                  </button>
                  <button
                    type="button"
                    onClick={() => setYtSideTab('transcript')}
                    className={`px-2.5 py-1 rounded-[3px] border font-mono text-[10px] font-semibold uppercase cursor-pointer ${
                      ytSideTab === 'transcript'
                        ? 'bg-[#0D1520] text-[#FFFFFF] border-[#0D1520]'
                        : 'bg-[#FFFFFF] border-[#C9D3E0] text-[#0D1520]'
                    }`}
                  >
                    Transcript ({document.youtubeTranscript?.length || 0})
                  </button>
                </div>

                {onExploreMoreYouTube && (
                  <button
                    type="button"
                    disabled={isExploringYouTube}
                    onClick={() => {
                      const lastSec =
                        document.youtubeChapters && document.youtubeChapters.length > 0
                          ? document.youtubeChapters[document.youtubeChapters.length - 1].seconds + 30
                          : ytSeekSeconds + 180;
                      onExploreMoreYouTube(lastSec);
                    }}
                    className="px-2.5 py-1 rounded-[3px] bg-[#5298FF] text-[#0D1520] font-semibold border border-[#0D1520] font-mono text-[10px] uppercase cursor-pointer disabled:opacity-50"
                  >
                    {isExploringYouTube ? 'Scanning...' : '+ Scan Next'}
                  </button>
                )}
              </div>

              <div className="flex-1 overflow-y-auto space-y-2 pr-1">
                {ytSideTab === 'chapters' ? (
                  document.youtubeChapters && document.youtubeChapters.length > 0 ? (
                    document.youtubeChapters.map((ch, i) => (
                      <div
                        key={i}
                        className="rounded-[4px] bg-[#FFFFFF] border border-[#C9D3E0] hover:border-[#0D1520] p-3 transition-colors space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setYtSeekSeconds(ch.seconds);
                              setYtAutoplay(true);
                              onYouTubeSeeked?.(ch.seconds);
                            }}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[3px] bg-[#0D1520] text-[#FFFFFF] font-mono text-[10px] font-semibold cursor-pointer"
                          >
                            <Clock className="w-2.5 h-2.5" /> {ch.timestamp}
                          </button>
                          {onAskAboutTimestamp && (
                            <button
                              type="button"
                              onClick={() => {
                                setYtSeekSeconds(ch.seconds);
                                setYtAutoplay(true);
                                onYouTubeSeeked?.(ch.seconds);
                                onAskAboutTimestamp(ch.seconds, `${ch.title}: ${ch.summary}`);
                              }}
                              className="px-2.5 py-0.5 rounded-[3px] bg-[#5298FF] text-[#0D1520] font-semibold border border-[#0D1520] font-mono text-[10px] uppercase cursor-pointer"
                            >
                              Explain
                            </button>
                          )}
                        </div>
                        <div className="font-display text-xs font-bold uppercase text-[#0D1520]">
                          {ch.title}
                        </div>
                        <p className="text-xs text-[#334155] leading-relaxed">{ch.summary}</p>
                      </div>
                    ))
                  ) : (
                    <div className="p-4 rounded-[4px] bg-[#FFFFFF] border border-[#C9D3E0] text-xs text-[#334155] space-y-2">
                      <p>Your teacher can watch and explore any part of this video.</p>
                      {onExploreMoreYouTube && (
                        <button
                          type="button"
                          disabled={isExploringYouTube}
                          onClick={() => onExploreMoreYouTube(0)}
                          className="px-3 py-1.5 rounded-[3px] bg-[#5298FF] text-[#0D1520] font-semibold border border-[#0D1520] font-mono text-[10px] uppercase cursor-pointer"
                        >
                          {isExploringYouTube ? 'Exploring Video...' : 'Explore Video Chapters'}
                        </button>
                      )}
                    </div>
                  )
                ) : document.youtubeTranscript && document.youtubeTranscript.length > 0 ? (
                  document.youtubeTranscript.map((line, i) => {
                    const sec = Math.floor(line.offset / 1000);
                    const mm = String(Math.floor(sec / 60)).padStart(2, '0');
                    const ss = String(sec % 60).padStart(2, '0');
                    return (
                      <div
                        key={i}
                        className="group flex items-start gap-2 p-2 rounded-[3px] bg-[#FFFFFF] border border-[#C9D3E0] hover:border-[#0D1520] transition-colors"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setYtSeekSeconds(sec);
                            setYtAutoplay(true);
                            onYouTubeSeeked?.(sec);
                          }}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[2px] bg-[#0D1520] text-[#FFFFFF] font-mono text-[10px] font-semibold shrink-0 cursor-pointer"
                        >
                          <Clock className="w-2.5 h-2.5" /> {mm}:{ss}
                        </button>
                        <p className="text-xs text-[#0D1520] leading-snug flex-1">{line.text}</p>
                        {onAskAboutTimestamp && (
                          <button
                            type="button"
                            onClick={() => {
                              setYtSeekSeconds(sec);
                              setYtAutoplay(true);
                              onYouTubeSeeked?.(sec);
                              onAskAboutTimestamp(sec, line.text);
                            }}
                            className="sm:opacity-0 sm:group-hover:opacity-100 px-2 py-0.5 rounded-[2px] bg-[#5298FF] text-[#0D1520] font-semibold border border-[#0D1520] font-mono text-[9px] uppercase cursor-pointer shrink-0"
                          >
                            Ask
                          </button>
                        )}
                      </div>
                    );
                  })
                ) : (
                  <div className="p-4 rounded-[4px] bg-[#FFFFFF] border border-[#C9D3E0] text-xs text-[#334155]">
                    Captions are unavailable for this video, but the Video Tour still inspects frames and audio directly.
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div
            ref={stageRef}
            className="relative flex-1 min-h-0 overflow-hidden select-none touch-none overscroll-none bg-[#F7F7F5]"
          >
            {/* Full-viewport base document & infinite grid canvas (never slides off screen) */}
            <canvas ref={baseCanvasRef} className="absolute inset-0 w-full h-full pointer-events-none" />

            {/* Canvas Artifacts & Inline Note layer synced 1:1 with camera pan & zoom */}
            <div
              style={{
                transform: `translate(${viewport.panX}px, ${viewport.panY}px) scale(${viewport.zoom})`,
                transformOrigin: 'center center',
              }}
              className="pointer-events-none absolute inset-0 z-20"
            >
              {canvasOverlay}

              {/* Inline Note Input Popup */}
              {textPromptPos && (
                <div
                  style={{
                    left: `${textPromptPos.x * 100}%`,
                    top: `${textPromptPos.y * 100}%`,
                  }}
                  className="pointer-events-auto absolute z-40 bg-[#FFFFFF] border border-[#C9D3E0] p-2 rounded-md shadow-md flex items-center gap-1.5"
                >
                  <input
                    type="text"
                    autoFocus
                    value={textDraft}
                    onChange={(e) => setTextDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && textDraft.trim()) {
                        onAddAnnotation({
                          id: `ann-${Date.now()}`,
                          author: 'student',
                          tool: 'text',
                          color: activeColor,
                          strokeWidth: 2,
                          points: [textPromptPos],
                          text: textDraft.trim(),
                          page: currentPage,
                          createdAt: Date.now(),
                        });
                        setTextPromptPos(null);
                      } else if (e.key === 'Escape') {
                        setTextPromptPos(null);
                      }
                    }}
                    placeholder="Canvas ink note..."
                    className="bg-[#F7F7F5] border border-[#C9D3E0] text-[#0D1520] px-2 py-1 text-xs rounded-[2px] outline-none focus:border-[#0D1520] w-40"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (textDraft.trim()) {
                        onAddAnnotation({
                          id: `ann-${Date.now()}`,
                          author: 'student',
                          tool: 'text',
                          color: activeColor,
                          strokeWidth: 2,
                          points: [textPromptPos],
                          text: textDraft.trim(),
                          page: currentPage,
                          createdAt: Date.now(),
                        });
                      }
                      setTextPromptPos(null);
                    }}
                    className="px-2.5 py-1 bg-[#0D1520] text-[#FFFFFF] border border-[#0D1520] font-mono text-[10px] font-semibold uppercase rounded-[2px] cursor-pointer"
                  >
                    Pin
                  </button>
                </div>
              )}
            </div>

            {/* Full-viewport Ink Overlay fixed over base canvas & artifacts (infinite world coordinates) */}
            <canvas
              ref={overlayCanvasRef}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              className={`absolute inset-0 w-full h-full z-30 ${
                activeTool === 'select'
                  ? 'pointer-events-none'
                  : activeTool === 'hand' || spaceHeld
                  ? isPanning
                    ? 'cursor-grabbing touch-none'
                    : 'cursor-grab touch-none'
                  : activeTool === 'eraser'
                  ? 'cursor-pointer touch-none'
                  : 'cursor-crosshair touch-none'
              }`}
            />

            {/* Editorial Welcome Cards when Whiteboard is fresh (hides once session starts, drawings exist, or artifacts appear) */}
            {showOnboardingCards && (
              <div className="absolute inset-0 z-40 flex flex-col items-center justify-start sm:justify-center p-5 sm:p-8 overflow-y-auto pointer-events-none">
                <div className="max-w-xl w-full text-center mb-5 mt-2 sm:mt-0 pointer-events-auto">
                  <h2 className="font-display text-lg sm:text-[26px] font-bold uppercase tracking-tight leading-tight text-[#0D1520]">
                    LEARN COMPLEX TOPICS LIKE A LIVE STUDIO SESSION.
                  </h2>
                  {onToggleLiveSession && (
                    <div className="mt-4 flex justify-center">
                      <SplitSessionButton
                        label="Start the session"
                        onClick={onToggleLiveSession}
                      />
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 max-w-4xl w-full pointer-events-auto pb-4">
                  <button
                    type="button"
                    onClick={() => onSelectQuickMode('upload')}
                    className="group bg-[#FFFFFF] border border-[#C9D3E0] hover:border-[#0D1520] hover:shadow-[3px_3px_0px_#5298FF] rounded-[4px] p-4 flex flex-col items-center text-center transition-all cursor-pointer"
                  >
                    <div className="w-full flex justify-start mb-1">
                      <IndexBadge num="01" />
                    </div>
                    <div className="font-display text-[11px] sm:text-xs font-bold uppercase tracking-wider text-[#0D1520] mb-3">
                      UPLOAD DOCS
                    </div>
                    <UploadDocsIllustration className="w-16 h-16 sm:w-20 sm:h-20 my-1 group-hover:scale-105 transition-transform" />
                    <p className="text-[11px] leading-snug text-[#334155] mt-3">
                      PDFs, textbook photos, or handwritten notes.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => onSelectQuickMode('youtube')}
                    className="group bg-[#FFFFFF] border border-[#C9D3E0] hover:border-[#0D1520] hover:shadow-[3px_3px_0px_#FF5D22] rounded-[4px] p-4 flex flex-col items-center text-center transition-all cursor-pointer"
                  >
                    <div className="w-full flex justify-start mb-1">
                      <IndexBadge num="02" />
                    </div>
                    <div className="font-display text-[11px] sm:text-xs font-bold uppercase tracking-wider text-[#0D1520] mb-3">
                      YOUTUBE LINK
                    </div>
                    <VideoLectureIllustration className="w-20 h-16 sm:w-24 sm:h-20 my-1 group-hover:scale-105 transition-transform" />
                    <p className="text-[11px] leading-snug text-[#334155] mt-3">
                      Paste any lecture URL with synced transcript.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => onToolChange('highlighter')}
                    className="group bg-[#FFFFFF] border border-[#C9D3E0] hover:border-[#0D1520] hover:shadow-[3px_3px_0px_#4ADE80] rounded-[4px] p-4 flex flex-col items-center text-center transition-all cursor-pointer"
                  >
                    <div className="w-full flex justify-start mb-1">
                      <IndexBadge num="03" />
                    </div>
                    <div className="font-display text-[11px] sm:text-xs font-bold uppercase tracking-wider text-[#0D1520] mb-3">
                      LIVE DRAW
                    </div>
                    <LiveDrawIllustration className="w-16 h-16 sm:w-20 sm:h-20 my-1 group-hover:scale-105 transition-transform" />
                    <p className="text-[11px] leading-snug text-[#334155] mt-3">
                      Circle or highlight — your teacher sees it live.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => onSelectQuickMode('sample')}
                    className="group bg-[#FFFFFF] border border-[#C9D3E0] hover:border-[#0D1520] hover:shadow-[3px_3px_0px_#C084FC] rounded-[4px] p-4 flex flex-col items-center text-center transition-all cursor-pointer"
                  >
                    <div className="w-full flex justify-start mb-1">
                      <IndexBadge num="04" />
                    </div>
                    <div className="font-display text-[11px] sm:text-xs font-bold uppercase tracking-wider text-[#0D1520] mb-3">
                      TRY SAMPLE
                    </div>
                    <FourierSampleIllustration className="w-16 h-16 sm:w-20 sm:h-20 my-1 group-hover:scale-105 transition-transform" />
                    <p className="text-[11px] leading-snug text-[#334155] mt-3">
                      Load a Fourier Physics sample sheet.
                    </p>
                  </button>
                </div>
              </div>
            )}

            {/* Centered Session Control Pill when working on a document or board */}
            {!showOnboardingCards && onToggleLiveSession && (
              <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-20 pointer-events-auto">
                {liveStatus === 'connected' ? (
                  <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#0D1520] text-[#FFFFFF] shadow-md">
                    <span
                      className={`w-2 h-2 rounded-full ${
                        teacherSpeaking ? 'bg-[#4ADE80] animate-pulse' : micLevel > 0.1 ? 'bg-[#FF5D22]' : 'bg-[#94A3B8]'
                      }`}
                    />
                    <span className="font-mono text-[10px] uppercase tracking-wider font-semibold whitespace-nowrap">
                      {teacherSpeaking ? 'Speaking' : micMuted ? 'Muted' : 'Listening'}
                    </span>
                    {!micMuted && !teacherSpeaking && (
                      <span className="inline-flex items-end gap-[2px] h-2.5">
                        {[0.1, 0.3, 0.55, 0.8].map((thresh, i) => (
                          <span
                            key={i}
                            className={`w-[2.5px] rounded-[1px] transition-all ${
                              micLevel >= thresh ? 'bg-[#FF5D22] h-2.5' : 'bg-white/25 h-1'
                            }`}
                          />
                        ))}
                      </span>
                    )}
                    {onToggleMicMute && (
                      <button
                        type="button"
                        onClick={onToggleMicMute}
                        className="p-1 rounded-full bg-white/15 hover:bg-white/25 text-white cursor-pointer"
                        title={micMuted ? 'Unmute Mic' : 'Mute Mic'}
                      >
                        {micMuted ? <MicOff className="w-3 h-3" /> : <Mic className="w-3 h-3" />}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={onToggleLiveSession}
                      className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#FF5D22] text-white font-mono text-[10px] font-semibold uppercase cursor-pointer"
                    >
                      <PhoneOff className="w-2.5 h-2.5" /> End
                    </button>
                  </div>
                ) : (
                  <SplitSessionButton
                    label={liveStatus === 'connecting' ? 'Connecting...' : 'Start the session'}
                    onClick={onToggleLiveSession}
                    disabled={liveStatus === 'connecting'}
                    loading={liveStatus === 'connecting'}
                  />
                )}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }
);
