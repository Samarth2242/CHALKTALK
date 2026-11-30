import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FileUp,
  Youtube,
  Settings,
  Send,
  Sparkles,
  Layers,
  MessageSquare,
  Loader2,
  X,
  PenLine,
  FileText,
  Image as ImageIcon,
  Plus,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  ArrowLeftRight,
  Trash2,
  CheckSquare,
  Square as SquareIcon,
  FolderOpen,
} from 'lucide-react';
import type {
  A2UISurfaceData,
  ApiSettings,
  ArtifactControlState,
  CanvasAnnotation,
  CanvasTool,
  ChatTurn,
  StudyDocument,
} from './types';
import { InteractiveCanvas, type InteractiveCanvasHandle } from './components/InteractiveCanvas';
import { A2UIArtifactRenderer } from './components/A2UIArtifactRenderer';
import { MathText } from './components/MathText';
import { SettingsModal } from './components/SettingsModal';
import { IndexBadge } from './components/EditorialIllustrations';
import { GeminiLiveClient } from './services/liveAudioClient';
import { extractFullPdfText } from './utils/pdfExtractor';

const STORAGE_KEY = 'atelier_live_settings_v2';

const DEFAULT_SETTINGS: ApiSettings = {
  geminiApiKey: '',
  openRouterApiKey: '',
  geminiLiveModel: '',
  geminiFlashModel: '',
  decisionModel: '',
};

const SAMPLE_PHYSICS_NOTES = `FOURIER TRANSFORM & WAVE SUPERPOSITION (STUDY SHEET)

1. Core Idea: Any periodic signal f(t) can be decomposed into a sum of simple sine and cosine waves of different frequencies.
   F(ω) = ∫ f(t) · e^(-iωt) dt

2. Time vs Frequency Domain:
   - Narrow pulse in time -> Wide spread in frequency (Heisenberg / Bandwidth trade-off).
   - Pure sine wave sin(2π f₀ t) -> Single sharp spike at f₀.

3. Why Students Get Stuck:
   The complex exponential e^(-iωt) = cos(ωt) - i·sin(ωt) isn't "imaginary magic" — it's a rotating unit vector spinning at angular velocity ω that measures how much f(t) resonates with frequency ω.`;

export default function App() {
  const canvasRef = useRef<InteractiveCanvasHandle | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const liveClientRef = useRef<GeminiLiveClient | null>(null);
  const frameIntervalRef = useRef<number | null>(null);

  const [settings, setSettings] = useState<ApiSettings>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      return saved ? { ...DEFAULT_SETTINGS, ...JSON.parse(saved) } : DEFAULT_SETTINGS;
    } catch {
      return DEFAULT_SETTINGS;
    }
  });
  const [envStatus, setEnvStatus] = useState({ gemini: false, openRouter: false });
  const [serverModels, setServerModels] = useState({
    geminiLive: 'gemini-3.8-live',
    geminiFlash: 'gemini-3.8-flash',
    decisionModel: 'microsoft/microsoft-decision-1:free',
  });
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [apiKeyPromptOpen, setApiKeyPromptOpen] = useState(false);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const dragCounterRef = useRef(0);

  const [sources, setSources] = useState<StudyDocument[]>([
    {
      id: 'wb-1',
      kind: 'whiteboard',
      title: 'Studio Whiteboard',
      currentPage: 1,
    },
  ]);
  const [activeSourceId, setActiveSourceId] = useState<string>('wb-1');
  const [checkedSourceIds, setCheckedSourceIds] = useState<string[]>(['wb-1']);
  const [sourcesCollapsed, setSourcesCollapsed] = useState(false);
  const [tutorCollapsed, setTutorCollapsed] = useState(false);
  const [sidebarOrderSwapped, setSidebarOrderSwapped] = useState(false);

  const document = useMemo(
    () => sources.find((s) => s.id === activeSourceId) || sources[0],
    [sources, activeSourceId]
  );

  const [annotationsByDoc, setAnnotationsByDoc] = useState<Record<string, CanvasAnnotation[]>>({});
  const annotations = useMemo(
    () => annotationsByDoc[document.id] || [],
    [annotationsByDoc, document.id]
  );

  const setAnnotations = useCallback(
    (updater: CanvasAnnotation[] | ((prev: CanvasAnnotation[]) => CanvasAnnotation[])) => {
      setAnnotationsByDoc((prevMap) => {
        const cur = prevMap[document.id] || [];
        const next = typeof updater === 'function' ? updater(cur) : updater;
        return { ...prevMap, [document.id]: next };
      });
    },
    [document.id]
  );

  const [activeTool, setActiveTool] = useState<CanvasTool>('highlighter');
  const [activeColor, setActiveColor] = useState<string>('#FF5D22');
  const [lastHighlightBounds, setLastHighlightBounds] = useState<{
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  } | null>(null);

  const [youtubePopoverOpen, setYoutubePopoverOpen] = useState(false);
  const [youtubeUrlInput, setYoutubeUrlInput] = useState('');
  const [youtubeLoading, setYoutubeLoading] = useState(false);
  const [ytSeekRequest, setYtSeekRequest] = useState<{ seconds: number; nonce: number } | null>(null);
  const [ytCurrentSeconds, setYtCurrentSeconds] = useState<number>(0);
  const [isExploringYouTube, setIsExploringYouTube] = useState<boolean>(false);

  const [liveStatus, setLiveStatus] = useState<'disconnected' | 'connecting' | 'connected' | 'error'>('disconnected');
  const [liveError, setLiveError] = useState<string | null>(null);
  const [micMuted, setMicMuted] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [teacherSpeaking, setTeacherSpeaking] = useState(false);

  const [rightTab, setRightTab] = useState<'dialog' | 'artifacts'>('dialog');
  const [mobilePane, setMobilePane] = useState<'sources' | 'board' | 'tutor'>('board');
  const [surfaces, setSurfaces] = useState<A2UISurfaceData[]>([]);
  const [activeSurfaceId, setActiveSurfaceId] = useState<string | null>(null);
  const [canvasSurfaceIds, setCanvasSurfaceIds] = useState<string[]>([]);
  const [artifactControlsById, setArtifactControlsById] = useState<Record<string, ArtifactControlState>>({});
  const [artifactOffsets, setArtifactOffsets] = useState<Record<string, { x: number; y: number }>>({});
  const [canvasZoom, setCanvasZoom] = useState<number>(1);
  const [loaderMessage, setLoaderMessage] = useState<string>('Preparing explanation & canvas visual...');

  const startArtifactDrag = useCallback(
    (surfaceId: string, e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      const startX = e.clientX;
      const startY = e.clientY;
      const orig = artifactOffsets[surfaceId] || { x: 0, y: 0 };
      const zoomScale = canvasZoom || 1;

      const onMove = (mv: PointerEvent) => {
        setArtifactOffsets((prev) => ({
          ...prev,
          [surfaceId]: {
            x: orig.x + (mv.clientX - startX) / zoomScale,
            y: orig.y + (mv.clientY - startY) / zoomScale,
          },
        }));
      };
      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    },
    [artifactOffsets, canvasZoom]
  );

  const liveStatusRef = useRef<'disconnected' | 'connecting' | 'connected' | 'error'>(liveStatus);
  const surfacesRef = useRef<A2UISurfaceData[]>(surfaces);
  const canvasSurfaceIdsRef = useRef<string[]>(canvasSurfaceIds);
  const sourcesRef = useRef<StudyDocument[]>(sources);

  useEffect(() => {
    liveStatusRef.current = liveStatus;
  }, [liveStatus]);

  useEffect(() => {
    surfacesRef.current = surfaces;
  }, [surfaces]);

  useEffect(() => {
    canvasSurfaceIdsRef.current = canvasSurfaceIds;
  }, [canvasSurfaceIds]);

  useEffect(() => {
    sourcesRef.current = sources;
  }, [sources]);

  const hideArtifactFromCanvas = useCallback((surfaceId: string) => {
    setCanvasSurfaceIds((prev) => prev.filter((id) => id !== surfaceId));
  }, []);

  const deleteArtifact = useCallback((surfaceId: string) => {
    setCanvasSurfaceIds((prev) => prev.filter((id) => id !== surfaceId));
    setSurfaces((prev) => {
      const next = prev.filter((s) => s.surfaceId !== surfaceId);
      setActiveSurfaceId((curr) => (curr === surfaceId ? next[0]?.surfaceId || null : curr));
      return next;
    });
    setArtifactControlsById((prev) => {
      if (!(surfaceId in prev)) return prev;
      const copy = { ...prev };
      delete copy[surfaceId];
      return copy;
    });
  }, []);

  const applyUiAction = useCallback((action: Record<string, any> | null | undefined) => {
    if (!action || typeof action !== 'object') return;
    if (action.rightTab === 'dialog' || action.rightTab === 'artifacts') {
      setRightTab(action.rightTab);
      setTutorCollapsed(false);
    }
    if (action.mobilePane === 'sources' || action.mobilePane === 'board' || action.mobilePane === 'tutor') {
      setMobilePane(action.mobilePane);
    }
    if (action.sourceId || action.sourceTitle) {
      const match = sourcesRef.current.find(
        (s) =>
          (action.sourceId && s.id === action.sourceId) ||
          (action.sourceTitle && s.title.toLowerCase().includes(String(action.sourceTitle).toLowerCase()))
      );
      if (match) {
        setActiveSourceId(match.id);
        setLastHighlightBounds(null);
        if (typeof action.pageNumber === 'number' && match.kind === 'pdf') {
          const targetPage = Math.max(1, Math.min(match.pdfPageCount || 999, Math.round(action.pageNumber)));
          setSources((prev) => prev.map((s) => (s.id === match.id ? { ...s, currentPage: targetPage } : s)));
        }
      }
    } else if (typeof action.pageNumber === 'number') {
      setSources((prev) =>
        prev.map((s) =>
          s.id === activeSourceId && s.kind === 'pdf'
            ? { ...s, currentPage: Math.max(1, Math.min(s.pdfPageCount || 999, Math.round(action.pageNumber))) }
            : s
        )
      );
    }
    if (typeof action.sourcesCollapsed === 'boolean') {
      setSourcesCollapsed(action.sourcesCollapsed);
    }
    if (typeof action.tutorCollapsed === 'boolean') {
      setTutorCollapsed(action.tutorCollapsed);
    }
    if (typeof action.showSurfaceId === 'string' && action.showSurfaceId.trim()) {
      const sid = action.showSurfaceId.trim();
      if (surfacesRef.current.some((s) => s.surfaceId === sid)) {
        setActiveSurfaceId(sid);
        setCanvasSurfaceIds((prev) => (prev.includes(sid) ? prev : [sid, ...prev]));
      }
    }
  }, [activeSourceId]);

  interface ChatSession {
    id: string;
    title: string;
    messages: ChatTurn[];
    createdAt: number;
  }

  const createWelcomeTurn = (): ChatTurn => ({
    id: `welcome-${Date.now()}`,
    role: 'teacher',
    text: 'Welcome to your live study studio. Upload a PDF, image, or YouTube link — or highlight anything on the board and ask me to break it down interactively.',
    timestamp: Date.now(),
  });

  const [chats, setChats] = useState<ChatSession[]>([
    {
      id: 'chat-1',
      title: 'Session 1',
      messages: [createWelcomeTurn()],
      createdAt: Date.now(),
    },
  ]);
  const [activeChatId, setActiveChatId] = useState<string>('chat-1');
  const activeChatIdRef = useRef<string>(activeChatId);
  useEffect(() => {
    activeChatIdRef.current = activeChatId;
  }, [activeChatId]);

  const activeChat = useMemo(
    () => chats.find((c) => c.id === activeChatId) || chats[0],
    [chats, activeChatId]
  );
  const messages = activeChat?.messages || [];

  const setMessages = useCallback(
    (updater: ChatTurn[] | ((prev: ChatTurn[]) => ChatTurn[])) => {
      const targetId = activeChatIdRef.current;
      setChats((prevChats) =>
        prevChats.map((chat) => {
          if (chat.id !== targetId) return chat;
          const nextMsgs = typeof updater === 'function' ? updater(chat.messages) : updater;
          let nextTitle = chat.title;
          if (/^(Session \d+|New Chat)$/i.test(chat.title)) {
            const firstStudent = nextMsgs.find((m) => m.role === 'student' && m.text.trim());
            if (firstStudent) {
              nextTitle =
                firstStudent.text.trim().slice(0, 26) + (firstStudent.text.trim().length > 26 ? '…' : '');
            }
          }
          return { ...chat, title: nextTitle, messages: nextMsgs };
        })
      );
    },
    []
  );

  const createNewChat = useCallback(() => {
    const id = `chat-${Date.now()}`;
    const newSession: ChatSession = {
      id,
      title: 'New Chat',
      messages: [createWelcomeTurn()],
      createdAt: Date.now(),
    };
    setChats((prev) => [newSession, ...prev]);
    setActiveChatId(id);
    setRightTab('dialog');
    setTutorCollapsed(false);
  }, []);

  const deleteChat = useCallback((chatId: string) => {
    setChats((prev) => {
      const remaining = prev.filter((c) => c.id !== chatId);
      if (remaining.length === 0) {
        const fresh: ChatSession = {
          id: `chat-${Date.now()}`,
          title: 'New Chat',
          messages: [createWelcomeTurn()],
          createdAt: Date.now(),
        };
        setActiveChatId(fresh.id);
        return [fresh];
      }
      setActiveChatId((curr) => (curr === chatId ? remaining[0].id : curr));
      return remaining;
    });
  }, []);

  const [promptInput, setPromptInput] = useState('');
  const [isThinking, setIsThinking] = useState(false);

  useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json())
      .then((data) => {
        if (data?.hasEnvKeys) {
          setEnvStatus(data.hasEnvKeys);
          if (!data.hasEnvKeys.gemini && !settings.geminiApiKey.trim()) {
            setApiKeyPromptOpen(true);
          }
        }
        if (data?.models) setServerModels(data.models);
      })
      .catch(() => {});
  }, []);

  const saveSettings = (next: ApiSettings) => {
    setSettings(next);
    if (next.geminiApiKey.trim() || envStatus.gemini) {
      setApiKeyPromptOpen(false);
    }
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  };

  const pushSnapshotToLive = useCallback(() => {
    if (liveStatus !== 'connected' || !liveClientRef.current || !canvasRef.current) return;
    const snap = canvasRef.current.captureSnapshot();
    if (snap) liveClientRef.current.sendScreenFrame(snap);
  }, [liveStatus]);

  // Periodically share canvas view with Gemini 3.8 Live while live call is active
  useEffect(() => {
    if (liveStatus === 'connected') {
      pushSnapshotToLive();
      frameIntervalRef.current = window.setInterval(pushSnapshotToLive, 2500);
    } else if (frameIntervalRef.current) {
      window.clearInterval(frameIntervalRef.current);
      frameIntervalRef.current = null;
    }
    return () => {
      if (frameIntervalRef.current) {
        window.clearInterval(frameIntervalRef.current);
        frameIntervalRef.current = null;
      }
    };
  }, [liveStatus, pushSnapshotToLive]);

  // Build complete multi-document context across ALL uploaded files, PDFs, notes, YouTube lectures, and marks
  const fullContextPayload = useMemo(() => {
    const includedSources = sources.filter(
      (s) => s.id === document.id || checkedSourceIds.includes(s.id) || s.kind !== 'whiteboard'
    );

    const textSections = includedSources
      .map((s, idx) => {
        const isCurrent = s.id === document.id;
        const header = `[Source ${idx + 1}: "${s.title}" (${s.kind})${isCurrent ? ' — ACTIVE ON SCREEN' : ''}${s.kind === 'pdf' && s.pdfPageCount ? `, ${s.pdfPageCount} pages, viewing page ${s.currentPage || 1}` : ''}]`;
        const marks = (annotationsByDoc[s.id] || [])
          .map((a) => `${a.author}:${a.tool}${a.text ? `("${a.text}")` : ''}`)
          .join(', ');
        const bodyParts = [
          s.textContent ? s.textContent : '',
          marks ? `Annotations on this source: ${marks}` : '',
        ].filter(Boolean);
        if (bodyParts.length === 0 && s.kind === 'whiteboard') return '';
        return `${header}\n${bodyParts.join('\n') || '(Visual source attached)'}`;
      })
      .filter(Boolean)
      .join('\n\n---\n\n');

    const uploadedImages = includedSources
      .filter((s) => s.kind === 'image' && s.dataUrl)
      .map((s) => ({ title: s.title, dataUrl: s.dataUrl! }));

    const uploadedYoutubeUrls = includedSources
      .filter((s) => s.kind === 'youtube' && s.youtubeUrl)
      .map((s) => ({ title: s.title, url: s.youtubeUrl! }));

    return {
      allDocumentsContext: textSections,
      uploadedImages,
      uploadedYoutubeUrls,
    };
  }, [sources, document.id, checkedSourceIds, annotationsByDoc]);

  const uiStateManifest = useMemo(
    () => ({
      activeSourceId: document.id,
      activeSourceTitle: document.title,
      rightTab,
      mobilePane,
      activeTool,
      activeColor,
      sourcesCollapsed,
      tutorCollapsed,
      openSources: sources.map((s) => ({
        id: s.id,
        title: s.title,
        kind: s.kind,
        pageCount: s.pdfPageCount,
      })),
      canvasArtifacts: surfaces
        .filter((s) => canvasSurfaceIds.includes(s.surfaceId))
        .map((s) => ({ surfaceId: s.surfaceId, title: s.title })),
      currentDrawings: annotations.slice(-24).map((a) => ({
        id: a.id,
        author: a.author,
        tool: a.tool,
        color: a.color,
        text: a.text,
      })),
    }),
    [
      document.id,
      document.title,
      rightTab,
      mobilePane,
      activeTool,
      activeColor,
      sourcesCollapsed,
      tutorCollapsed,
      sources,
      surfaces,
      canvasSurfaceIds,
      annotations,
    ]
  );

  const lastSyncedContextRef = useRef<string>('');
  useEffect(() => {
    if (liveStatus !== 'connected' || !liveClientRef.current) return;
    const screenSummary = `\n[WHOLE SCREEN STATE: Active Source="${uiStateManifest.activeSourceTitle}" (${uiStateManifest.activeSourceId}), RightTab="${uiStateManifest.rightTab}", ActiveTool="${uiStateManifest.activeTool}", PenColor="${uiStateManifest.activeColor}", OpenSources=${JSON.stringify(uiStateManifest.openSources)}, OnCanvasArtifacts=${JSON.stringify(uiStateManifest.canvasArtifacts)}, CurrentDrawings=${JSON.stringify(uiStateManifest.currentDrawings)}]`;
    const signature = `${fullContextPayload.allDocumentsContext.length}:${fullContextPayload.uploadedImages.length}:${sources.length}:${screenSummary}`;
    if (signature === lastSyncedContextRef.current) return;
    lastSyncedContextRef.current = signature;
    liveClientRef.current.sendContextUpdate({
      contextText: `${fullContextPayload.allDocumentsContext}${screenSummary}`,
      images: fullContextPayload.uploadedImages,
    });
  }, [liveStatus, fullContextPayload, sources.length, uiStateManifest]);

  const askTutor = useCallback(
    async (
      questionText: string,
      overrideArtifactType?: string,
      options?: { fromLiveHandoff?: boolean }
    ) => {
      const q = questionText.trim();
      if (!q || isThinking) return;

      if (!options?.fromLiveHandoff) {
        const userTurn: ChatTurn = {
          id: `u-${Date.now()}`,
          role: 'student',
          text: q,
          timestamp: Date.now(),
        };
        setMessages((prev) => [...prev, userTurn]);
        setPromptInput('');
      }
      setLoaderMessage(
        overrideArtifactType
          ? 'Generating interactive canvas visual...'
          : 'Thinking & preparing visual notes...'
      );
      setIsThinking(true);

      // If Gemini Live is connected and student typed manually, forward live frame + text turn
      if (!options?.fromLiveHandoff && liveStatus === 'connected' && liveClientRef.current) {
        pushSnapshotToLive();
        liveClientRef.current.sendTextTurn(q);
      }

      try {
        const snapshot = canvasRef.current?.captureSnapshot() || undefined;
        const studentMarks = annotations
          .filter((a) => a.author === 'student')
          .slice(-6)
          .map((a) => `${a.tool}${a.text ? `("${a.text}")` : ''}`)
          .join(', ');

        // 1. Decision model routing via OpenRouter (.env default unless overridden in Settings)
        const decisionRes = await fetch('/api/decision/route', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            question: q,
            hasHighlight: Boolean(lastHighlightBounds),
            hasDocument: document.kind !== 'whiteboard' || sources.some((s) => s.kind !== 'whiteboard'),
            documentKind: document.kind,
            openRouterApiKey: settings.openRouterApiKey.trim() || undefined,
            decisionModel: settings.decisionModel.trim() || undefined,
          }),
        });
        const decisionResult = await decisionRes.json();
        if (overrideArtifactType) {
          decisionResult.needArtifact = true;
          decisionResult.suggestedArtifactType = overrideArtifactType;
        }

        // 2. Gemini Flash (AI Studio) multimodal explanation + canvas marks + A2UI surface
        const explainRes = await fetch('/api/tutor/explain', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            question: q,
            documentTitle: document.title,
            documentKind: document.kind,
            documentExcerpt: document.textContent || undefined,
            allDocumentsContext: fullContextPayload.allDocumentsContext || undefined,
            studentAnnotationsSummary: studentMarks,
            highlightBounds: lastHighlightBounds,
            imageDataUrl: snapshot,
            uploadedImages: fullContextPayload.uploadedImages,
            uploadedYoutubeUrls: fullContextPayload.uploadedYoutubeUrls,
            youtubeUrl: document.youtubeUrl,
            youtubeCurrentSeconds: document.kind === 'youtube' ? ytCurrentSeconds : undefined,
            decisionResult,
            uiState: uiStateManifest,
            geminiApiKey: settings.geminiApiKey.trim() || undefined,
            geminiFlashModel: settings.geminiFlashModel.trim() || undefined,
          }),
        });
        const data = await explainRes.json();

        if (data.missingApiKey) {
          setApiKeyPromptOpen(true);
        }

        // Orchestrator screen controls: pen color, active tool, drawings cleanup/replacement, artifact delete/control, workspace tabs
        if (typeof data.penColor === 'string' && data.penColor) {
          setActiveColor(data.penColor);
        }
        if (typeof data.activeTool === 'string' && data.activeTool) {
          setActiveTool(data.activeTool as CanvasTool);
        }
        if (data.clearDrawings) {
          setAnnotations([]);
          setLastHighlightBounds(null);
        } else if (Array.isArray(data.removeAnnotationIds) && data.removeAnnotationIds.length > 0) {
          const dropSet = new Set<string>(data.removeAnnotationIds);
          setAnnotations((prev) => prev.filter((a) => !dropSet.has(a.id)));
        }
        if (Array.isArray(data.deleteSurfaceIds) && data.deleteSurfaceIds.length > 0) {
          if (data.deleteSurfaceIds.includes('all')) {
            setCanvasSurfaceIds([]);
            setSurfaces([]);
            setActiveSurfaceId(null);
          } else {
            data.deleteSurfaceIds.forEach((sid: string) => deleteArtifact(sid));
          }
        }
        if (data.uiAction) {
          applyUiAction(data.uiAction);
        }

        if (typeof data.seekToSeconds === 'number' && document.kind === 'youtube') {
          setYtCurrentSeconds(data.seekToSeconds);
          setYtSeekRequest({ seconds: data.seekToSeconds, nonce: Date.now() });
        }

        if (Array.isArray(data.teacherAnnotations) && data.teacherAnnotations.length > 0) {
          const newMarks: CanvasAnnotation[] = data.teacherAnnotations.map((ta: any, idx: number) => ({
            id: `t-${Date.now()}-${idx}`,
            author: 'teacher',
            tool: ta.tool || 'pen',
            color: ta.color || data.penColor || '#FF5D22',
            strokeWidth: ta.tool === 'highlighter' ? 18 : 2.8,
            points: Array.isArray(ta.points) ? ta.points : [{ x: 0.3, y: 0.3 }, { x: 0.7, y: 0.6 }],
            text: ta.text,
            label: ta.label,
            page: document.currentPage || 1,
            createdAt: Date.now(),
          }));
          setAnnotations((prev) => [...prev, ...newMarks]);
        }

        if (Array.isArray(data.artifactControls) && data.artifactControls.length > 0) {
          for (const ctrl of data.artifactControls) {
            const targetId =
              (typeof ctrl.surfaceId === 'string' && ctrl.surfaceId.trim()) ||
              canvasSurfaceIdsRef.current[0] ||
              surfacesRef.current[0]?.surfaceId;
            if (!targetId) continue;
            setArtifactControlsById((prev) => {
              const cur = prev[targetId] || {};
              return {
                ...prev,
                [targetId]: {
                  ...cur,
                  surfaceId: targetId,
                  stepIndex: typeof ctrl.stepIndex === 'number' ? ctrl.stepIndex : cur.stepIndex,
                  selectedNodeId: typeof ctrl.selectedNodeId === 'string' ? ctrl.selectedNodeId : cur.selectedNodeId,
                  playing: typeof ctrl.playing === 'boolean' ? ctrl.playing : cur.playing,
                  caption: typeof ctrl.caption === 'string' ? ctrl.caption : cur.caption,
                  sliderValues:
                    typeof ctrl.sliderKey === 'string' && typeof ctrl.sliderValue === 'number'
                      ? { ...(cur.sliderValues || {}), [ctrl.sliderKey]: ctrl.sliderValue }
                      : cur.sliderValues,
                  nonce: Date.now(),
                },
              };
            });
          }
        }

        const rawSurfaces: any[] =
          Array.isArray(data.a2uiSurfaces) && data.a2uiSurfaces.length > 0
            ? data.a2uiSurfaces
            : data.a2uiSurface
            ? [data.a2uiSurface]
            : [];

        let createdSurfaceId: string | undefined;
        if (rawSurfaces.length > 0) {
          const now = Date.now();
          const newSurfaces: A2UISurfaceData[] = rawSurfaces.map((raw, idx) => ({
            ...raw,
            surfaceId: raw.surfaceId || `a2ui-${now}-${idx}`,
            createdAt: now + idx,
          }));
          createdSurfaceId = newSurfaces[0].surfaceId;
          setSurfaces((prev) => [...newSurfaces, ...prev]);
          setActiveSurfaceId(createdSurfaceId);
          setCanvasSurfaceIds((prev) => [...newSurfaces.map((s) => s.surfaceId), ...prev]);

          // Auto-wake Gemini 3.8 Live so the teacher sees the generated artifact(s), explains them aloud, and can control them live
          if (liveStatusRef.current === 'connected' && liveClientRef.current) {
            const summaryList = newSurfaces
              .map((surf) => {
                const compSummary = Object.values(surf.components || {})
                  .map((c: any) => `${c.component}(${JSON.stringify(c.props || {}).slice(0, 220)})`)
                  .join('; ');
                return `surfaceId="${surf.surfaceId}" title="${surf.title}": ${compSummary}`;
              })
              .join(' | ');
            liveClientRef.current.sendTextTurn(
              `[SYSTEM AUTO-WAKE: Interactive canvas artifact(s) ready -> ${summaryList}. Immediately walk the student through what appeared on the canvas and use control_canvas_artifact with surfaceId to animate/step/highlight while you explain.]`,
              { waitForSpeechEnd: true }
            );
          }
        }

        if (!options?.fromLiveHandoff) {
          setMessages((prev) => [
            ...prev,
            {
              id: `t-${Date.now()}`,
              role: 'teacher',
              text: data.explanation || 'Here is a visual breakdown.',
              surfaceId: createdSurfaceId,
              timestamp: Date.now(),
            },
          ]);
        }
      } catch (err: any) {
        setMessages((prev) => [
          ...prev,
          {
            id: `err-${Date.now()}`,
            role: 'system',
            text: `Could not reach tutor backend: ${err?.message || 'Unknown error'}`,
            timestamp: Date.now(),
          },
        ]);
      } finally {
        setIsThinking(false);
      }
    },
    [annotations, document, fullContextPayload, isThinking, lastHighlightBounds, liveStatus, pushSnapshotToLive, settings, sources, ytCurrentSeconds]
  );

  const toggleLiveSession = async () => {
    if (liveStatus === 'connected' || liveStatus === 'connecting') {
      liveClientRef.current?.disconnect();
      setLiveStatus('disconnected');
      return;
    }

    setLiveError(null);
    const client = new GeminiLiveClient({
      onStatus: (status, detail) => {
        setLiveStatus(status);
        if (status === 'error' && detail) {
          setLiveError(detail);
          if (/api key|missing_gemini_key|401|403|unauthorized/i.test(detail)) {
            setApiKeyPromptOpen(true);
          }
        }
        if (status === 'disconnected') {
          setTeacherSpeaking(false);
          setMicLevel(0);
        }
      },
      onMicLevel: (lvl) => setMicLevel(lvl),
      onTeacherSpeaking: (speaking) => setTeacherSpeaking(speaking),
      onTranscript: (role, text) => {
        setMessages((prev) => {
          const last = prev[prev.length - 1];
          if (last && last.role === role && last.id.startsWith('live-') && Date.now() - last.timestamp < 4500) {
            return [...prev.slice(0, -1), { ...last, text: `${last.text} ${text}`.trim(), timestamp: Date.now() }];
          }
          return [
            ...prev,
            {
              id: `live-${Date.now()}`,
              role,
              text,
              timestamp: Date.now(),
            },
          ];
        });
      },
      onToolCall: (calls) => {
        for (const call of calls) {
          if (call.name === 'draw_on_screen' && call.args) {
            const a = call.args;
            const clampCoord = (v: unknown, fallback: number) => {
              const n = Number(v);
              return Number.isFinite(n) ? Math.min(0.98, Math.max(0.02, n)) : fallback;
            };
            const validPt = (p: any) =>
              p && typeof p.x === 'number' && typeof p.y === 'number'
                ? { x: clampCoord(p.x, 0.5), y: clampCoord(p.y, 0.5) }
                : null;

            const orderedPts: Array<{ x: number; y: number }> = [];
            if (Array.isArray(a.points) && a.points.length > 0) {
              for (const p of a.points) {
                const vp = validPt(p);
                if (vp) orderedPts.push(vp);
              }
            } else {
              const sp = validPt(a.startPoint);
              if (sp) orderedPts.push(sp);
              if (Array.isArray(a.waypoints)) {
                for (const wp of a.waypoints) {
                  const vwp = validPt(wp);
                  if (vwp) orderedPts.push(vwp);
                }
              }
              const ep = validPt(a.endPoint);
              if (ep) orderedPts.push(ep);
            }

            const pts =
              orderedPts.length > 0
                ? orderedPts
                : typeof a.x2 === 'number' && typeof a.y2 === 'number'
                ? [
                    { x: clampCoord(a.x1, 0.25), y: clampCoord(a.y1, 0.25) },
                    { x: clampCoord(a.x2, 0.45), y: clampCoord(a.y2, 0.45) },
                  ]
                : [{ x: clampCoord(a.x1, 0.35), y: clampCoord(a.y1, 0.35) }];
            const chosenTool = a.tool === 'rect' ? 'pen' : a.tool || 'pen';
            if (typeof a.color === 'string' && a.color) {
              setActiveColor(a.color);
            }
            const nextAnn: CanvasAnnotation = {
              id: `live-draw-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              author: 'teacher',
              tool: chosenTool,
              color: a.color || '#FF5D22',
              strokeWidth: chosenTool === 'highlighter' ? 18 : 2.8,
              points: pts,
              text: typeof a.text === 'string' ? a.text : undefined,
              page: document.currentPage || 1,
              createdAt: Date.now(),
            };
            setAnnotations((prev) => (a.replaceExisting ? [nextAnn] : [...prev, nextAnn]));
          } else if (call.name === 'control_pen_and_canvas' && call.args) {
            const a = call.args;
            if (typeof a.penColor === 'string' && a.penColor) setActiveColor(a.penColor);
            if (typeof a.activeTool === 'string' && a.activeTool) setActiveTool(a.activeTool as CanvasTool);
            if (a.clearDrawings) {
              setAnnotations([]);
              setLastHighlightBounds(null);
            } else if (Array.isArray(a.removeAnnotationIds) && a.removeAnnotationIds.length > 0) {
              const dropSet = new Set<string>(a.removeAnnotationIds);
              setAnnotations((prev) => prev.filter((ann) => !dropSet.has(ann.id)));
            }
          } else if (call.name === 'manage_canvas_artifacts' && call.args) {
            const a = call.args;
            if (a.action === 'clear_all') {
              setCanvasSurfaceIds([]);
              setSurfaces([]);
              setActiveSurfaceId(null);
            } else if (a.action === 'delete' && typeof a.surfaceId === 'string') {
              deleteArtifact(a.surfaceId);
            }
          } else if (call.name === 'seek_youtube_video' && typeof call.args?.seconds === 'number') {
            const secs = Math.max(0, Math.round(call.args.seconds));
            setYtCurrentSeconds(secs);
            setYtSeekRequest({ seconds: secs, nonce: Date.now() });
            setMobilePane('board');
          } else if (call.name === 'create_interactive_artifact' && call.args?.topic) {
            // Handoff from Gemini 3.8 Live -> Gemini 3.8 Flash to synthesize clean animated SVG/A2UI directly onto the canvas
            void askTutor(
              `Create a clean, understandable ${call.args.artifactType || 'animated_svg'} visual on the shared canvas for: ${call.args.topic}`,
              call.args.artifactType || 'animated_svg',
              { fromLiveHandoff: true }
            );
          } else if (call.name === 'control_canvas_artifact' && call.args) {
            const a = call.args;
            const targetId =
              (typeof a.surfaceId === 'string' && a.surfaceId.trim()) ||
              canvasSurfaceIdsRef.current[0] ||
              surfacesRef.current[0]?.surfaceId;
            if (targetId) {
              setCanvasSurfaceIds((prev) => (prev.includes(targetId) ? prev : [targetId, ...prev]));
              setActiveSurfaceId(targetId);
              setArtifactControlsById((prev) => {
                const current = prev[targetId] || {};
                return {
                  ...prev,
                  [targetId]: {
                    ...current,
                    surfaceId: targetId,
                    stepIndex: typeof a.stepIndex === 'number' ? a.stepIndex : current.stepIndex,
                    selectedNodeId: typeof a.selectedNodeId === 'string' ? a.selectedNodeId : current.selectedNodeId,
                    playing: typeof a.playing === 'boolean' ? a.playing : current.playing,
                    caption: typeof a.caption === 'string' ? a.caption : current.caption,
                    sliderValues:
                      typeof a.sliderKey === 'string' && typeof a.sliderValue === 'number'
                        ? { ...(current.sliderValues || {}), [a.sliderKey]: a.sliderValue }
                        : current.sliderValues,
                    nonce: Date.now(),
                  },
                };
              });
            }
          } else if (call.name === 'switch_workspace_view' && call.args) {
            applyUiAction(call.args);
          }
        }
      },
    });
    liveClientRef.current = client;
    await client.connect({
      apiKey: settings.geminiApiKey.trim() || undefined,
      model: settings.geminiLiveModel.trim() || undefined,
      documentTitle: document.title,
      documentKind: document.kind,
      documentExcerpt: document.textContent,
      allDocumentsContext: fullContextPayload.allDocumentsContext,
      uploadedImages: fullContextPayload.uploadedImages,
      youtubeUrl: document.youtubeUrl,
    });
  };

  const addAndOpenSource = useCallback((doc: StudyDocument, switchToBoard = true) => {
    setSources((prev) => [...prev, doc]);
    setCheckedSourceIds((prev) => [...prev, doc.id]);
    setActiveSourceId(doc.id);
    setLastHighlightBounds(null);
    if (switchToBoard) setMobilePane('board');
  }, []);

  const readFileAsDataUrl = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });

  const ingestFiles = useCallback(
    async (fileList: File[]) => {
      if (fileList.length === 0) return;

      const created: StudyDocument[] = [];
      for (let i = 0; i < fileList.length; i++) {
        const file = fileList[i];
        const ext = file.name.split('.').pop()?.toLowerCase() || '';
        const uid = `${Date.now()}-${i}`;
        if (ext === 'pdf' || file.type === 'application/pdf') {
          const dataUrl = await readFileAsDataUrl(file);
          let pdfPageCount = 1;
          let fullText = '';
          try {
            const extracted = await extractFullPdfText(dataUrl);
            pdfPageCount = extracted.pageCount;
            fullText = extracted.fullText;
          } catch (err) {
            console.error('PDF full extraction failed:', err);
          }
          created.push({
            id: `pdf-${uid}`,
            kind: 'pdf',
            title: file.name,
            dataUrl,
            pdfPageCount,
            textContent: fullText,
            currentPage: 1,
          });
        } else if (file.type.startsWith('image/')) {
          const dataUrl = await readFileAsDataUrl(file);
          created.push({
            id: `img-${uid}`,
            kind: 'image',
            title: file.name,
            dataUrl,
            currentPage: 1,
          });
        } else {
          const text = await file.text();
          created.push({
            id: `notes-${uid}`,
            kind: 'notes',
            title: file.name,
            textContent: text,
            currentPage: 1,
          });
        }
      }

      if (created.length > 0) {
        setSources((prev) => [...prev, ...created]);
        setCheckedSourceIds((prev) => [...prev, ...created.map((c) => c.id)]);
        setActiveSourceId(created[0].id);
        setLastHighlightBounds(null);
        setMobilePane('board');
      }
    },
    []
  );

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = Array.from(e.target.files || []);
    e.target.value = '';
    await ingestFiles(fileList);
  };

  const handleLoadYouTube = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!youtubeUrlInput.trim() || youtubeLoading) return;
    setYoutubeLoading(true);
    try {
      const res = await fetch('/api/youtube/ingest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: youtubeUrlInput.trim(),
          geminiApiKey: settings.geminiApiKey.trim() || undefined,
          geminiFlashModel: settings.geminiFlashModel.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load video');
      const newDoc: StudyDocument = {
        id: `yt-${Date.now()}`,
        kind: 'youtube',
        title: data.title,
        youtubeUrl: data.canonicalUrl || youtubeUrlInput.trim(),
        youtubeVideoId: data.videoId,
        youtubeTranscript: data.transcript,
        youtubeChapters: data.chapters || [],
        youtubeOverview: data.overview || '',
        textContent: data.transcriptText,
        currentPage: 1,
      };
      addAndOpenSource(newDoc);
      setActiveTool('select');
      setYtCurrentSeconds(0);
      setYtSeekRequest(null);

      if (Array.isArray(data.chapters) && data.chapters.length > 0) {
        const timelineSurface: A2UISurfaceData = {
          surfaceId: `yt-tour-${Date.now()}`,
          title: 'VIDEO CHAPTER TOUR',
          subtitle: data.overview || data.title,
          topicTag: '01 / VIDEO GUIDE',
          rootId: 'root',
          components: {
            root: { id: 'root', component: 'Column', props: { gap: 12 }, children: ['tl1'] },
            tl1: { id: 'tl1', component: 'VideoTimeline', props: { chapters: data.chapters } },
          },
          dataModel: {},
          createdAt: Date.now(),
        };
        setSurfaces((prev) => [timelineSurface, ...prev]);
        setActiveSurfaceId(timelineSurface.surfaceId);
      }

      if (data.overview) {
        setMessages((prev) => [
          ...prev,
          {
            id: `yt-msg-${Date.now()}`,
            role: 'teacher',
            text: `I watched "${data.title}". ${data.overview} Click any chapter in Video Tour to jump right to that scene or ask me to explain any moment.`,
            timestamp: Date.now(),
          },
        ]);
      }

      setYoutubePopoverOpen(false);
      setYoutubeUrlInput('');
    } catch (err: any) {
      const msg = err?.message || 'Could not load YouTube URL';
      if (/api key|401|403/i.test(msg)) setApiKeyPromptOpen(true);
      else alert(msg);
    } finally {
      setYoutubeLoading(false);
    }
  };

  const handleExploreMoreYouTube = async (startSeconds: number) => {
    if (!document.youtubeVideoId || isExploringYouTube) return;
    setIsExploringYouTube(true);
    try {
      const res = await fetch('/api/youtube/explore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          videoId: document.youtubeVideoId,
          title: document.title,
          startSeconds,
          endSeconds: startSeconds + 420,
          geminiApiKey: settings.geminiApiKey.trim() || undefined,
          geminiFlashModel: settings.geminiFlashModel.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (Array.isArray(data.chapters) && data.chapters.length > 0) {
        setSources((prev) =>
          prev.map((s) => {
            if (s.id !== document.id) return s;
            const merged = [...(s.youtubeChapters || []), ...data.chapters];
            const extraText = data.chapters
              .map((c: any) => `[${c.timestamp}] ${c.title}: ${c.summary}`)
              .join('\n');
            return {
              ...s,
              youtubeChapters: merged,
              youtubeOverview: s.youtubeOverview || data.overview,
              textContent: [s.textContent, extraText].filter(Boolean).join('\n'),
            };
          })
        );
      }
    } catch {
      // ignore non-fatal scan failure
    } finally {
      setIsExploringYouTube(false);
    }
  };

  const loadSampleStudySheet = () => {
    addAndOpenSource({
      id: `sample-${Date.now()}`,
      kind: 'notes',
      title: 'Fourier Transform Study Sheet',
      textContent: SAMPLE_PHYSICS_NOTES,
      currentPage: 1,
    });
    setActiveTool('rect');
  };

  const removeSource = (id: string) => {
    setSources((prev) => {
      const filtered = prev.filter((s) => s.id !== id);
      if (filtered.length === 0) {
        const wb: StudyDocument = {
          id: `wb-${Date.now()}`,
          kind: 'whiteboard',
          title: 'Studio Whiteboard',
          currentPage: 1,
        };
        setActiveSourceId(wb.id);
        setCheckedSourceIds([wb.id]);
        return [wb];
      }
      if (activeSourceId === id) {
        setActiveSourceId(filtered[0].id);
      }
      return filtered;
    });
    setCheckedSourceIds((prev) => prev.filter((cid) => cid !== id));
    setLastHighlightBounds(null);
  };

  const toggleCheckedSource = (id: string) => {
    setCheckedSourceIds((prev) =>
      prev.includes(id) ? prev.filter((cid) => cid !== id) : [...prev, id]
    );
  };

  const activeSurface = surfaces.find((s) => s.surfaceId === activeSurfaceId) || surfaces[0] || null;
  const visibleCanvasSurfaces = canvasSurfaceIds
    .map((id) => surfaces.find((s) => s.surfaceId === id))
    .filter((s): s is A2UISurfaceData => Boolean(s));

  const sourceIcon = (kind: StudyDocument['kind']) => {
    if (kind === 'pdf') return <FileText className="w-3.5 h-3.5 text-[#FF5D22] shrink-0" />;
    if (kind === 'image') return <ImageIcon className="w-3.5 h-3.5 text-[#22A354] shrink-0" />;
    if (kind === 'youtube') return <Youtube className="w-3.5 h-3.5 text-[#FF5D22] shrink-0" />;
    if (kind === 'notes') return <FileText className="w-3.5 h-3.5 text-[#5298FF] shrink-0" />;
    return <PenLine className="w-3.5 h-3.5 text-[#334155] shrink-0" />;
  };

  return (
    <div
      onDragEnter={(e) => {
        if (e.dataTransfer?.types?.includes('Files')) {
          e.preventDefault();
          dragCounterRef.current += 1;
          setIsDraggingFiles(true);
        }
      }}
      onDragOver={(e) => {
        if (e.dataTransfer?.types?.includes('Files')) {
          e.preventDefault();
        }
      }}
      onDragLeave={(e) => {
        if (e.dataTransfer?.types?.includes('Files')) {
          e.preventDefault();
          dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
          if (dragCounterRef.current === 0) setIsDraggingFiles(false);
        }
      }}
      onDrop={(e) => {
        if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
          e.preventDefault();
          dragCounterRef.current = 0;
          setIsDraggingFiles(false);
          void ingestFiles(Array.from(e.dataTransfer.files));
        }
      }}
      className="relative h-[100dvh] flex flex-col bg-[#F7F7F5] text-[#0D1520] overflow-hidden"
    >
      {isDraggingFiles && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-[#0D1520]/35 backdrop-blur-[2px] p-6">
          <div className="w-full max-w-md rounded-xl border-2 border-dashed border-[#5298FF] bg-[#FFFFFF] p-8 text-center shadow-2xl">
            <FileUp className="w-10 h-10 text-[#2563EB] mx-auto mb-3" />
            <h2 className="font-display text-base font-bold uppercase tracking-wide text-[#0D1520]">
              Drop Documents to Open
            </h2>
            <p className="text-xs text-[#334155] mt-1">
              Release PDFs, images, or study notes anywhere to load them onto your ChalkTalk canvas.
            </p>
          </div>
        </div>
      )}

      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".pdf,image/*,.txt,.md,.py,.ts,.tsx,.js,.json,.csv"
        onChange={handleFileUpload}
        className="hidden"
      />

      {/* Sui-Inspired Architectural Header */}
      <header className="flex items-center justify-between gap-2 px-3 sm:px-5 py-2.5 bg-[#FFFFFF] border-b border-[#0D1520] shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-2.5 h-2.5 rounded-[2px] bg-[#5298FF] border border-[#0D1520] shrink-0" />
          <h1 className="font-display text-sm sm:text-base font-bold uppercase tracking-tight whitespace-nowrap text-[#0D1520]">
            CHALKTALK
          </h1>
          <span className="hidden md:inline-block font-mono text-[10px] font-semibold uppercase tracking-widest text-[#334155] border-l border-[#C9D3E0] pl-3 truncate max-w-[240px]">
            {document.title}
          </span>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setSidebarOrderSwapped((v) => !v)}
            title="Move side panels (swap left & right)"
            className="hidden lg:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[4px] border border-[#0D1520] bg-[#FFFFFF] hover:bg-[#F1F5F9] shadow-[2px_2px_0px_#0D1520] hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-none active:translate-x-[2px] active:translate-y-[2px] active:shadow-none text-[#0D1520] font-mono text-[11px] font-semibold uppercase cursor-pointer transition-all"
          >
            <ArrowLeftRight className="w-3.5 h-3.5 text-[#2563EB]" />
            <span>Swap Sides</span>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title="Upload one or multiple files"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[4px] border border-[#0D1520] bg-[#FFFFFF] hover:bg-[#E7F0FF] shadow-[2px_2px_0px_#0D1520] hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-none active:translate-x-[2px] active:translate-y-[2px] active:shadow-none text-[#0D1520] font-mono text-[11px] font-semibold uppercase cursor-pointer transition-all"
          >
            <FileUp className="w-3.5 h-3.5 text-[#2563EB]" />
            <span className="hidden sm:inline">Add Files</span>
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setYoutubePopoverOpen((v) => !v)}
              title="Add YouTube Lecture"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[4px] border border-[#0D1520] bg-[#FFFFFF] hover:bg-[#FFF0EB] shadow-[2px_2px_0px_#0D1520] hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-none active:translate-x-[2px] active:translate-y-[2px] active:shadow-none text-[#0D1520] font-mono text-[11px] font-semibold uppercase cursor-pointer transition-all"
            >
              <Youtube className="w-3.5 h-3.5 text-[#FF5D22]" />
              <span className="hidden sm:inline">YouTube</span>
            </button>
            {youtubePopoverOpen && (
              <form
                onSubmit={handleLoadYouTube}
                className="fixed sm:absolute left-3 right-3 sm:left-auto sm:right-0 top-14 sm:top-auto sm:mt-2 z-40 sm:w-80 bg-[#FFFFFF] border border-[#0D1520] rounded-[4px] p-3 shadow-[4px_4px_0px_#0D1520]"
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-[#0D1520] font-semibold">
                    Add YouTube Source
                  </span>
                  <button
                    type="button"
                    onClick={() => setYoutubePopoverOpen(false)}
                    className="cursor-pointer p-1 text-[#0D1520] hover:text-[#FF5D22]"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="flex gap-1.5">
                  <input
                    type="url"
                    required
                    value={youtubeUrlInput}
                    onChange={(e) => setYoutubeUrlInput(e.target.value)}
                    placeholder="https://youtube.com/watch?v=..."
                    className="flex-1 px-2.5 py-2 sm:py-1.5 rounded-[3px] bg-[#F7F7F5] border border-[#C9D3E0] text-[#0D1520] text-xs outline-none focus:border-[#0D1520]"
                  />
                  <button
                    type="submit"
                    disabled={youtubeLoading}
                    className="px-3 py-2 sm:py-1.5 rounded-[3px] bg-[#0D1520] text-[#FFFFFF] font-semibold border border-[#0D1520] font-mono text-[11px] uppercase cursor-pointer disabled:opacity-50"
                  >
                    {youtubeLoading ? '...' : 'Add'}
                  </button>
                </div>
              </form>
            )}
          </div>

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            title="Settings"
            className="relative p-1.5 rounded-[4px] border border-[#0D1520] bg-[#FFFFFF] text-[#0D1520] hover:bg-[#E7F0FF] shadow-[2px_2px_0px_#0D1520] hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-none active:translate-x-[2px] active:translate-y-[2px] active:shadow-none cursor-pointer transition-all"
          >
            <Settings className="w-4 h-4" />
            {!settings.geminiApiKey && !envStatus.gemini && (
              <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-[#FF5D22] border border-[#0D1520]" />
            )}
          </button>
        </div>
      </header>

      {/* Mobile 4-Tab Workspace Switcher (< lg) */}
      <div className="lg:hidden grid grid-cols-4 gap-1 px-2.5 py-2 bg-[#EFEFE9] border-b border-[#C9D3E0] shrink-0">
        <button
          type="button"
          onClick={() => setMobilePane('sources')}
          className={`flex items-center justify-center gap-1 py-2 rounded-[3px] border font-mono text-[10px] font-semibold uppercase cursor-pointer ${
            mobilePane === 'sources'
              ? 'bg-[#0D1520] text-[#FFFFFF] border-[#0D1520]'
              : 'bg-[#FFFFFF] text-[#0D1520] border-[#C9D3E0]'
          }`}
        >
          <FolderOpen className="w-3.5 h-3.5" /> Sources ({sources.length})
        </button>
        <button
          type="button"
          onClick={() => setMobilePane('board')}
          className={`flex items-center justify-center gap-1 py-2 rounded-[3px] border font-mono text-[10px] font-semibold uppercase cursor-pointer ${
            mobilePane === 'board'
              ? 'bg-[#0D1520] text-[#FFFFFF] border-[#0D1520]'
              : 'bg-[#FFFFFF] text-[#0D1520] border-[#C9D3E0]'
          }`}
        >
          <PenLine className="w-3.5 h-3.5" /> Viewer
        </button>
        <button
          type="button"
          onClick={() => {
            setMobilePane('tutor');
            setRightTab('dialog');
          }}
          className={`flex items-center justify-center gap-1 py-2 rounded-[3px] border font-mono text-[10px] font-semibold uppercase cursor-pointer ${
            mobilePane === 'tutor' && rightTab === 'dialog'
              ? 'bg-[#0D1520] text-[#FFFFFF] border-[#0D1520]'
              : 'bg-[#FFFFFF] text-[#0D1520] border-[#C9D3E0]'
          }`}
        >
          <MessageSquare className="w-3.5 h-3.5" /> Chat
        </button>
        <button
          type="button"
          onClick={() => {
            setMobilePane('tutor');
            setRightTab('artifacts');
          }}
          className={`flex items-center justify-center gap-1 py-2 rounded-[3px] border font-mono text-[10px] font-semibold uppercase cursor-pointer ${
            mobilePane === 'tutor' && rightTab === 'artifacts'
              ? 'bg-[#0D1520] text-[#FFFFFF] border-[#0D1520]'
              : 'bg-[#FFFFFF] text-[#0D1520] border-[#C9D3E0]'
          }`}
        >
          <Layers className="w-3.5 h-3.5" /> Visuals ({surfaces.length})
        </button>
      </div>

      {liveError && (
        <div className="flex items-center justify-between px-4 sm:px-6 py-1.5 bg-[#FFF0EB] border-b border-[#FF5D22] text-xs shrink-0 text-[#0D1520]">
          <span className="truncate pr-2">
            <strong>Live Session:</strong> {liveError}
          </span>
          <button
            type="button"
            onClick={() => setLiveError(null)}
            className="font-mono text-[10px] uppercase underline cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* NotebookLM-Inspired 3-Pane Classroom Skeleton */}
      <main className="flex-1 min-h-0 flex gap-3 p-2.5 sm:p-3.5 overflow-hidden">
        {/* Left Pane: Sources Sidebar */}
        <aside
          className={`flex-col min-h-0 bg-[#EFEFE9] border border-[#0D1520] rounded-lg overflow-hidden shrink-0 transition-all ${
            sidebarOrderSwapped ? 'lg:order-3' : 'lg:order-1'
          } ${
            mobilePane === 'sources'
              ? 'flex w-full lg:w-64'
              : sourcesCollapsed
              ? 'hidden lg:flex lg:w-12'
              : 'hidden lg:flex lg:w-64 xl:w-72'
          }`}
        >
          {sourcesCollapsed ? (
            <div className="hidden lg:flex flex-col items-center py-2.5 gap-3">
              <button
                type="button"
                onClick={() => setSourcesCollapsed(false)}
                title="Expand Sources"
                className="p-1.5 rounded-[3px] bg-[#FFFFFF] border border-[#C9D3E0] hover:border-[#0D1520] cursor-pointer"
              >
                <PanelLeftOpen className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                title="Add Sources"
                className="p-1.5 rounded-[3px] bg-[#5298FF] text-[#0D1520] border border-[#0D1520] cursor-pointer"
              >
                <Plus className="w-4 h-4" />
              </button>
              <span className="font-mono text-[10px] font-semibold uppercase tracking-widest text-[#334155] [writing-mode:vertical-rl] rotate-180 mt-2">
                SOURCES ({sources.length})
              </span>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between px-3 py-2 bg-[#FFFFFF] border-b border-[#C9D3E0]">
                <div className="flex items-center gap-1.5">
                  <FolderOpen className="w-3.5 h-3.5 text-[#0D1520]" />
                  <span className="font-display text-xs font-semibold uppercase tracking-wider text-[#0D1520]">
                    Sources ({sources.length})
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setSourcesCollapsed(true)}
                  title="Collapse Sources"
                  className="hidden lg:inline-flex p-1 rounded-[3px] hover:bg-[#EFEFE9] cursor-pointer"
                >
                  <PanelLeftClose className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Add Sources Actions (Pressable Buttons with Direct Clean Icons) */}
              <div className="p-2.5 border-b border-[#C9D3E0] space-y-2 bg-[#F7F7F5]">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-[4px] bg-[#FFFFFF] hover:bg-[#E7F0FF] border border-[#0D1520] shadow-[2px_2px_0px_#0D1520] hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-none active:translate-x-[2px] active:translate-y-[2px] active:shadow-none font-mono text-[11px] font-semibold text-[#0D1520] uppercase cursor-pointer transition-all"
                >
                  <Plus className="w-4 h-4 text-[#2563EB]" /> Add Sources
                </button>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setYoutubePopoverOpen(true)}
                    className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-[4px] bg-[#FFFFFF] hover:bg-[#FFF0EB] border border-[#0D1520] shadow-[2px_2px_0px_#0D1520] hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-none active:translate-x-[2px] active:translate-y-[2px] active:shadow-none font-mono text-[10px] font-semibold text-[#0D1520] uppercase cursor-pointer transition-all"
                  >
                    <Youtube className="w-4 h-4 text-[#FF5D22] shrink-0" />
                    <span>YouTube</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      addAndOpenSource({
                        id: `wb-${Date.now()}`,
                        kind: 'whiteboard',
                        title: `Whiteboard ${sources.filter((s) => s.kind === 'whiteboard').length + 1}`,
                        currentPage: 1,
                      })
                    }
                    className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-[4px] bg-[#FFFFFF] hover:bg-[#E7F0FF] border border-[#0D1520] shadow-[2px_2px_0px_#0D1520] hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-none active:translate-x-[2px] active:translate-y-[2px] active:shadow-none font-mono text-[10px] font-semibold text-[#0D1520] uppercase cursor-pointer transition-all"
                  >
                    <PenLine className="w-4 h-4 text-[#2563EB] shrink-0" />
                    <span>Blank Board</span>
                  </button>
                </div>
              </div>

              {/* Uploaded Sources List */}
              <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
                {sources.map((src) => {
                  const isOpen = src.id === document.id;
                  const isChecked = checkedSourceIds.includes(src.id);
                  const markCount = (annotationsByDoc[src.id] || []).length;
                  return (
                    <div
                      key={src.id}
                      className={`group flex items-center gap-2 p-2 rounded-md border transition-colors ${
                        isOpen
                          ? 'bg-[#FFFFFF] border-[#0D1520] shadow-[2px_2px_0px_#5298FF]'
                          : 'bg-[#FFFFFF]/70 border-transparent hover:border-[#C9D3E0]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => toggleCheckedSource(src.id)}
                        title={isChecked ? 'Included in teacher context' : 'Excluded from context'}
                        className="text-[#0D1520] shrink-0 cursor-pointer"
                      >
                        {isChecked ? (
                          <CheckSquare className="w-3.5 h-3.5 text-[#0D1520]" />
                        ) : (
                          <SquareIcon className="w-3.5 h-3.5 text-[#475569]" />
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setActiveSourceId(src.id);
                          setLastHighlightBounds(null);
                          setMobilePane('board');
                        }}
                        className="flex-1 min-w-0 flex items-center gap-2 text-left cursor-pointer"
                      >
                        {sourceIcon(src.kind)}
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-medium text-[#0D1520] truncate">
                            {src.title}
                          </div>
                          <div className="flex items-center gap-1.5 font-mono text-[9px] font-semibold uppercase text-[#334155]">
                            <span>{src.kind}</span>
                            {markCount > 0 && <span>· {markCount} marks</span>}
                          </div>
                        </div>
                      </button>

                      {sources.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeSource(src.id)}
                          title="Remove source"
                          className="opacity-70 sm:opacity-0 group-hover:opacity-100 p-1 text-[#334155] hover:text-[#FF5D22] cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="px-3 py-2 border-t border-[#C9D3E0] bg-[#FFFFFF] font-mono text-[10px] font-semibold text-[#334155] flex items-center justify-between">
                <span>Checked: {checkedSourceIds.length}/{sources.length}</span>
                <button
                  type="button"
                  onClick={() =>
                    setCheckedSourceIds(
                      checkedSourceIds.length === sources.length ? [] : sources.map((s) => s.id)
                    )
                  }
                  className="underline cursor-pointer hover:text-[#0D1520]"
                >
                  {checkedSourceIds.length === sources.length ? 'Clear' : 'Select All'}
                </button>
              </div>
            </>
          )}
        </aside>

        {/* Center Pane: Active Source Viewer & Interactive Board */}
        <section
          className={`flex-1 flex-col min-w-0 min-h-0 relative lg:order-2 ${
            mobilePane === 'board' ? 'flex' : 'hidden lg:flex'
          }`}
        >
          <InteractiveCanvas
            ref={canvasRef}
            document={document}
            annotations={annotations}
            activeTool={activeTool}
            activeColor={activeColor}
            onToolChange={setActiveTool}
            onColorChange={setActiveColor}
            onAddAnnotation={(ann) => {
              setAnnotations((prev) => [...prev, ann]);
            }}
            onUndoAnnotation={() => setAnnotations((prev) => prev.slice(0, -1))}
            onRemoveAnnotation={(id) => {
              setAnnotations((prev) => prev.filter((a) => a.id !== id));
            }}
            onClearAnnotations={() => {
              setAnnotations([]);
              setLastHighlightBounds(null);
              setCanvasSurfaceIds([]);
              const existingWb = sources.find((s) => s.kind === 'whiteboard');
              if (existingWb) {
                setAnnotationsByDoc((prevMap) => ({ ...prevMap, [document.id]: [], [existingWb.id]: [] }));
                setActiveSourceId(existingWb.id);
              } else {
                const freshWb: StudyDocument = {
                  id: `wb-${Date.now()}`,
                  kind: 'whiteboard',
                  title: 'Studio Whiteboard',
                  currentPage: 1,
                };
                setSources((prev) => [freshWb, ...prev]);
                setCheckedSourceIds((prev) => [freshWb.id, ...prev]);
                setActiveSourceId(freshWb.id);
              }
            }}
            onHighlightCompleted={(bounds) => {
              setLastHighlightBounds(bounds);
              pushSnapshotToLive();
            }}
            onPageChange={(page, extractedText) => {
              setSources((prev) =>
                prev.map((s) =>
                  s.id === document.id
                    ? { ...s, currentPage: page, textContent: s.textContent || extractedText }
                    : s
                )
              );
            }}
            onPdfLoaded={(pageCount, firstPageText) => {
              setSources((prev) =>
                prev.map((s) =>
                  s.id === document.id
                    ? {
                        ...s,
                        pdfPageCount: pageCount,
                        currentPage: s.currentPage || 1,
                        textContent: s.textContent || firstPageText,
                      }
                    : s
                )
              );
            }}
            onSelectQuickMode={(mode) => {
              if (mode === 'upload') fileInputRef.current?.click();
              else if (mode === 'youtube') setYoutubePopoverOpen(true);
              else if (mode === 'sample') loadSampleStudySheet();
            }}
            onAskAboutTimestamp={(sec, lineText) => {
              const mm = String(Math.floor(sec / 60)).padStart(2, '0');
              const ss = String(sec % 60).padStart(2, '0');
              askTutor(`At [${mm}:${ss}] in the video: "${lineText}" — explain what is happening visually and conceptually.`);
            }}
            youtubeSeekRequest={ytSeekRequest}
            onYouTubeSeeked={(sec) => setYtCurrentSeconds(sec)}
            onExploreMoreYouTube={handleExploreMoreYouTube}
            isExploringYouTube={isExploringYouTube}
            liveStatus={liveStatus}
            micMuted={micMuted}
            micLevel={micLevel}
            teacherSpeaking={teacherSpeaking}
            onToggleLiveSession={toggleLiveSession}
            onToggleMicMute={() => {
              const next = !micMuted;
              setMicMuted(next);
              liveClientRef.current?.setMuted(next);
            }}
            onZoomChange={setCanvasZoom}
            hasCanvasArtifacts={visibleCanvasSurfaces.length > 0}
            canvasOverlay={
              visibleCanvasSurfaces.length > 0 ? (
                <div className="pointer-events-none absolute inset-0 z-20">
                  {visibleCanvasSurfaces.map((surf, idx) => {
                    const offset = artifactOffsets[surf.surfaceId] || { x: 0, y: 0 };
                    const col = idx % 2;
                    const row = Math.floor(idx / 2);
                    const defaultRight = 16 + col * 356;
                    const defaultTop = 16 + row * 440;
                    return (
                      <div
                        key={surf.surfaceId}
                        data-canvas-artifact={surf.title}
                        style={{
                          top: `${defaultTop}px`,
                          right: `${defaultRight}px`,
                          transform: `translate(${offset.x}px, ${offset.y}px)`,
                        }}
                        className="pointer-events-auto absolute w-[320px] sm:w-[344px] max-w-[calc(100%-2rem)] rounded-xl shadow-md"
                      >
                        <A2UIArtifactRenderer
                          surface={surf}
                          controlState={artifactControlsById[surf.surfaceId]}
                          onHeaderPointerDown={(e) => startArtifactDrag(surf.surfaceId, e)}
                          onDelete={() => deleteArtifact(surf.surfaceId)}
                          onUserInteract={(action) => {
                            if (action.actionName === 'seek_youtube' && typeof action.context?.seconds === 'number') {
                              const secs = Math.max(0, Math.round(action.context.seconds));
                              setYtCurrentSeconds(secs);
                              setYtSeekRequest({ seconds: secs, nonce: Date.now() });
                            } else if (action.actionName === 'quiz_answer' && action.context?.isCorrect === false) {
                              if (liveStatusRef.current === 'connected' && liveClientRef.current) {
                                liveClientRef.current.sendTextTurn(
                                  'The student just missed a quiz option on the quiz card. Gently offer a helpful hint!'
                                );
                              }
                            }
                          }}
                        />
                      </div>
                    );
                  })}
                </div>
              ) : null
            }
          />

          {/* Live Canvas Generation / Exploration Loader */}
          {(isThinking || youtubeLoading || isExploringYouTube) && (
            <div className="pointer-events-none absolute top-14 left-3 z-30 flex items-center gap-2.5 px-3.5 py-2 rounded-lg bg-[#0D1520] text-[#FFFFFF] border border-[#0D1520] shadow-[3px_3px_0px_#5298FF]">
              <Loader2 className="w-4 h-4 animate-spin text-[#FFFFFF] shrink-0" />
              <div className="min-w-0">
                <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#93C5FD]">
                  {youtubeLoading
                    ? 'Loading Video'
                    : isExploringYouTube
                    ? 'Analyzing Lecture'
                    : 'Generating Visual'}
                </div>
                <div className="text-xs font-medium text-[#FFFFFF] truncate">
                  {youtubeLoading
                    ? 'Fetching video & key chapters...'
                    : isExploringYouTube
                    ? 'Scanning next scenes in the video...'
                    : loaderMessage}
                </div>
              </div>
            </div>
          )}

          {/* Floating Highlight Prompt Chip */}
          {lastHighlightBounds && (
            <div className="absolute bottom-3 left-3 right-3 sm:right-auto z-20 flex items-center justify-between sm:justify-start gap-2 bg-[#0D1520] text-[#FFFFFF] px-3 py-2 rounded-[4px] border border-[#0D1520] shadow-[4px_4px_0px_#5298FF]">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-2 h-2 rounded-full bg-[#5298FF] shrink-0" />
                <span className="text-xs font-medium truncate">Region highlighted</span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setMobilePane('tutor');
                    askTutor('Explain the region I just highlighted and break it down interactively.');
                  }}
                  className="px-2.5 py-1 rounded-[2px] bg-[#5298FF] text-[#0D1520] font-mono text-[10px] font-semibold uppercase cursor-pointer hover:bg-[#3f88f5]"
                >
                  Ask Teacher
                </button>
                <button
                  type="button"
                  onClick={() => setLastHighlightBounds(null)}
                  className="p-1 text-[#C9D3E0] hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Right Pane: Teacher Chat & Interactive Visuals */}
        <aside
          className={`flex-col min-h-0 bg-[#EFEFE9] border border-[#0D1520] rounded-lg overflow-hidden shrink-0 transition-all ${
            sidebarOrderSwapped ? 'lg:order-1' : 'lg:order-3'
          } ${
            mobilePane === 'tutor'
              ? 'flex w-full lg:w-[350px] xl:w-[400px]'
              : tutorCollapsed
              ? 'hidden lg:flex lg:w-12'
              : 'hidden lg:flex lg:w-[350px] xl:w-[400px]'
          }`}
        >
          {tutorCollapsed ? (
            <div className="hidden lg:flex flex-col items-center py-2.5 gap-3">
              <button
                type="button"
                onClick={() => setTutorCollapsed(false)}
                title="Expand Tutor Panel"
                className="p-1.5 rounded-[3px] bg-[#FFFFFF] border border-[#C9D3E0] hover:border-[#0D1520] text-[#0D1520] cursor-pointer"
              >
                <PanelRightOpen className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setTutorCollapsed(false);
                  setRightTab('artifacts');
                }}
                title="Open Visuals"
                className="p-1.5 rounded-[3px] bg-[#0D1520] text-[#FFFFFF] border border-[#0D1520] cursor-pointer"
              >
                <Layers className="w-4 h-4" />
              </button>
              <span className="font-mono text-[10px] font-semibold uppercase tracking-widest text-[#334155] [writing-mode:vertical-rl] rotate-180 mt-2">
                TUTOR · VISUALS ({surfaces.length})
              </span>
            </div>
          ) : (
            <>
              {/* Desktop Pane Tabs */}
              <div className="hidden lg:flex items-center justify-between px-3 py-2 bg-[#FFFFFF] border-b border-[#C9D3E0]">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setRightTab('dialog')}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[3px] border font-mono text-[11px] font-semibold uppercase cursor-pointer ${
                      rightTab === 'dialog'
                        ? 'bg-[#0D1520] text-[#FFFFFF] border-[#0D1520]'
                        : 'bg-[#F7F7F5] text-[#0D1520] border-[#C9D3E0] hover:border-[#0D1520]'
                    }`}
                  >
                    <MessageSquare className="w-3 h-3" /> Session
                  </button>
                  <button
                    type="button"
                    onClick={() => setRightTab('artifacts')}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[3px] border font-mono text-[11px] font-semibold uppercase cursor-pointer ${
                      rightTab === 'artifacts'
                        ? 'bg-[#0D1520] text-[#FFFFFF] border-[#0D1520]'
                        : 'bg-[#F7F7F5] text-[#0D1520] border-[#C9D3E0] hover:border-[#0D1520]'
                    }`}
                  >
                    <Layers className="w-3 h-3" /> Visuals ({surfaces.length})
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setTutorCollapsed(true)}
                  title="Minimize Tutor Panel"
                  className="p-1 rounded-[3px] text-[#0D1520] hover:bg-[#E7F0FF] cursor-pointer"
                >
                  <PanelRightClose className="w-3.5 h-3.5" />
                </button>
              </div>

          {/* Sticky Multi-Chat Switcher & + New Chat Bar */}
          {rightTab === 'dialog' && (
            <div className="shrink-0 flex items-center justify-between gap-1.5 px-3.5 py-2 bg-[#F7F7F5] border-b border-[#C9D3E0]">
              <div className="flex items-center gap-1 overflow-x-auto min-w-0">
                {chats.map((chat) => {
                  const isCur = chat.id === activeChat?.id;
                  return (
                    <div
                      key={chat.id}
                      className={`inline-flex items-center rounded-[3px] border shrink-0 overflow-hidden ${
                        isCur
                          ? 'bg-[#0D1520] text-[#FFFFFF] border-[#0D1520]'
                          : 'bg-[#FFFFFF] text-[#0D1520] border-[#C9D3E0] hover:border-[#0D1520]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setActiveChatId(chat.id)}
                        className="px-2 py-1 font-mono text-[10px] font-semibold uppercase whitespace-nowrap cursor-pointer max-w-[120px] truncate"
                      >
                        {chat.title}
                      </button>
                      {chats.length > 1 && (
                        <button
                          type="button"
                          onClick={() => deleteChat(chat.id)}
                          title="Close chat"
                          className={`px-1 py-1 border-l cursor-pointer ${
                            isCur
                              ? 'border-white/20 hover:bg-[#FF5D22]'
                              : 'border-[#C9D3E0] hover:bg-[#FFF0EB] hover:text-[#FF5D22]'
                          }`}
                        >
                          <X className="w-2.5 h-2.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={createNewChat}
                title="Create new chat"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[4px] bg-[#FFFFFF] hover:bg-[#E7F0FF] text-[#0D1520] font-semibold border border-[#0D1520] shadow-[2px_2px_0px_#0D1520] hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-none active:translate-x-[2px] active:translate-y-[2px] active:shadow-none font-mono text-[10px] uppercase whitespace-nowrap shrink-0 cursor-pointer transition-all"
              >
                <Plus className="w-3.5 h-3.5 text-[#2563EB]" /> New Chat
              </button>
            </div>
          )}

          {/* Tab Content */}
          <div className="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-3">
            {rightTab === 'artifacts' ? (
              activeSurface ? (
                <div className="space-y-3">
                  {surfaces.length > 0 && (
                    <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                      {surfaces.map((s, i) => (
                        <div
                          key={s.surfaceId}
                          className={`inline-flex items-center rounded-[3px] border overflow-hidden shrink-0 ${
                            s.surfaceId === activeSurface.surfaceId
                              ? 'bg-[#0D1520] border-[#0D1520] text-[#FFFFFF]'
                              : 'bg-[#FFFFFF] border-[#C9D3E0] text-[#0D1520]'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => setActiveSurfaceId(s.surfaceId)}
                            className="px-2 py-1 font-mono text-[10px] uppercase whitespace-nowrap cursor-pointer font-semibold"
                          >
                            {String(i + 1).padStart(2, '0')} · {s.title.slice(0, 18)}
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteArtifact(s.surfaceId)}
                            title="Delete visual"
                            className="px-1.5 py-1 border-l border-[#0D1520]/20 hover:bg-[#FF5D22] hover:text-white cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {!canvasSurfaceIds.includes(activeSurface.surfaceId) && (
                    <button
                      type="button"
                      onClick={() => {
                        setCanvasSurfaceIds((prev) =>
                          prev.includes(activeSurface.surfaceId) ? prev : [activeSurface.surfaceId, ...prev]
                        );
                        setMobilePane('board');
                      }}
                      className="w-full py-1.5 rounded-[3px] bg-[#0D1520] text-[#FFFFFF] hover:bg-[#192536] border border-[#0D1520] font-mono text-[10px] uppercase cursor-pointer"
                    >
                      Show Visual on Canvas
                    </button>
                  )}

                  <A2UIArtifactRenderer
                    surface={activeSurface}
                    controlState={artifactControlsById[activeSurface.surfaceId]}
                    onDelete={() => deleteArtifact(activeSurface.surfaceId)}
                    onUserInteract={(action) => {
                      if (action.actionName === 'seek_youtube' && typeof action.context?.seconds === 'number') {
                        const secs = Math.max(0, Math.round(action.context.seconds));
                        setYtCurrentSeconds(secs);
                        setYtSeekRequest({ seconds: secs, nonce: Date.now() });
                        setMobilePane('board');
                      } else if (action.actionName === 'quiz_answer' && action.context?.isCorrect === false) {
                        if (liveStatusRef.current === 'connected' && liveClientRef.current) {
                          liveClientRef.current.sendTextTurn(
                            'The student just missed a quiz option on the quiz card. Gently offer a helpful hint!'
                          );
                        }
                      }
                    }}
                  />
                </div>
              ) : (
                <div className="h-full flex flex-col items-center justify-center text-center p-6 border border-dashed border-[#C9D3E0] rounded-[4px] bg-[#FFFFFF]">
                  <Sparkles className="w-8 h-8 text-[#5298FF] mb-2" />
                  <h3 className="font-display text-sm font-semibold uppercase tracking-wide mb-1">
                    No Interactive Visuals Yet
                  </h3>
                  <p className="text-xs text-[#334155] max-w-xs mb-3">
                    Ask a complex question or highlight something on the board to generate an interactive learning module here.
                  </p>
                  <button
                    type="button"
                    onClick={() => askTutor('Walk me through Fourier Transforms interactively with a live formula lab!', 'formula_lab')}
                    className="px-3.5 py-2 rounded-[4px] bg-[#FFFFFF] hover:bg-[#E7F0FF] text-[#0D1520] font-semibold border border-[#0D1520] shadow-[2px_2px_0px_#0D1520] hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-none active:translate-x-[2px] active:translate-y-[2px] active:shadow-none font-mono text-[11px] uppercase cursor-pointer transition-all"
                  >
                    Generate Sample Lab
                  </button>
                </div>
              )
            ) : (
              <>
                {messages.map((m) => (
                  <div
                    key={m.id}
                    className={`rounded-[4px] border p-3 ${
                      m.role === 'student'
                        ? 'bg-[#FFFFFF] border-[#0D1520] ml-4 shadow-[2px_2px_0px_#5298FF]'
                        : m.role === 'system'
                        ? 'bg-[#FFF0EB] border-[#FF5D22]'
                        : 'bg-[#FFFFFF] border-[#C9D3E0] mr-2'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 mb-1.5">
                      <IndexBadge num={m.role === 'student' ? 'ST' : 'AI'} />
                      <span className="font-display text-[11px] font-semibold uppercase tracking-wider text-[#0D1520]">
                        {m.role === 'student' ? 'You' : 'Teacher'}
                      </span>
                    </div>

                    <p className="text-[13px] leading-relaxed whitespace-pre-wrap text-[#0D1520]">
                      <MathText text={m.text} />
                    </p>

                    {m.surfaceId && surfaces.some((s) => s.surfaceId === m.surfaceId) && (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveSurfaceId(m.surfaceId!);
                          setCanvasSurfaceIds((prev) =>
                            prev.includes(m.surfaceId!) ? prev : [m.surfaceId!, ...prev]
                          );
                          setRightTab('artifacts');
                          setMobilePane('tutor');
                        }}
                        className="mt-2.5 inline-flex items-center gap-1.5 px-2.5 py-1.5 sm:py-1 rounded-[4px] bg-[#FFFFFF] border border-[#0D1520] shadow-[2px_2px_0px_#0D1520] hover:bg-[#E7F0FF] hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-none active:translate-x-[2px] active:translate-y-[2px] active:shadow-none font-mono text-[10px] font-semibold uppercase cursor-pointer transition-all"
                      >
                        <Layers className="w-3 h-3 text-[#2563EB]" /> Open Interactive Visual
                      </button>
                    )}
                  </div>
                ))}

                {isThinking && (
                  <div className="flex items-center gap-2 p-3 rounded-[4px] bg-[#FFFFFF] border border-[#0D1520] text-xs font-mono text-[#0D1520] shadow-[2px_2px_0px_#5298FF]">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#5298FF]" />
                    {loaderMessage}
                  </div>
                )}
              </>
            )}
          </div>

          {/* Ask / Prompt Composer */}
          <div className="p-3 bg-[#FFFFFF] border-t border-[#C9D3E0] space-y-2">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => askTutor('Explain my highlighted area step by step.', 'step_stepper')}
                className="px-2.5 py-1 rounded-[4px] bg-[#FFFFFF] border border-[#0D1520] shadow-[2px_2px_0px_#0D1520] hover:bg-[#FFF0EB] hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-none active:translate-x-[2px] active:translate-y-[2px] active:shadow-none font-mono text-[10px] font-semibold text-[#0D1520] uppercase whitespace-nowrap cursor-pointer transition-all"
              >
                Explain Highlight
              </button>
              <button
                type="button"
                onClick={() => askTutor('Build an interactive Formula Lab for this topic.', 'formula_lab')}
                className="px-2.5 py-1 rounded-[4px] bg-[#FFFFFF] border border-[#0D1520] shadow-[2px_2px_0px_#0D1520] hover:bg-[#E7F0FF] hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-none active:translate-x-[2px] active:translate-y-[2px] active:shadow-none font-mono text-[10px] font-semibold text-[#0D1520] uppercase whitespace-nowrap cursor-pointer transition-all"
              >
                + Formula Lab
              </button>
              <button
                type="button"
                onClick={() => askTutor('Quiz me on what we just covered.', 'interactive_quiz')}
                className="px-2.5 py-1 rounded-[4px] bg-[#FFFFFF] border border-[#0D1520] shadow-[2px_2px_0px_#0D1520] hover:bg-[#DCFCE7] hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-none active:translate-x-[2px] active:translate-y-[2px] active:shadow-none font-mono text-[10px] font-semibold text-[#0D1520] uppercase whitespace-nowrap cursor-pointer transition-all"
              >
                + Quick Quiz
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                askTutor(promptInput);
              }}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                value={promptInput}
                onChange={(e) => setPromptInput(e.target.value)}
                placeholder="Ask your teacher anything..."
                className="flex-1 px-3 py-2.5 sm:py-2 rounded-[3px] bg-[#F7F7F5] border border-[#C9D3E0] focus:border-[#0D1520] outline-none text-sm sm:text-xs"
              />
              <button
                type="submit"
                disabled={isThinking || !promptInput.trim()}
                className="inline-flex items-center justify-center px-3.5 py-2.5 sm:px-3 sm:py-2 rounded-[4px] bg-[#0D1520] text-[#FFFFFF] border border-[#0D1520] shadow-[2px_2px_0px_#5298FF] hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-none active:translate-x-[2px] active:translate-y-[2px] active:shadow-none disabled:opacity-40 cursor-pointer transition-all"
              >
                <Send className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
              </button>
            </form>
          </div>
            </>
          )}
        </aside>
      </main>

      {apiKeyPromptOpen && !settingsOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0D1520]/45 backdrop-blur-[2px] p-4">
          <div className="w-full max-w-sm rounded-xl border border-[#0D1520] bg-[#FFFFFF] p-5 shadow-2xl space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-[#FF5D22] shrink-0" />
                <h2 className="font-display text-base font-bold uppercase tracking-tight text-[#0D1520]">
                  Add API key
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setApiKeyPromptOpen(false)}
                className="p-1 rounded-md text-[#334155] hover:bg-[#F1F5F9] hover:text-[#0D1520] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs leading-relaxed text-[#334155]">
              No Google AI Studio API key is currently accessible. Add an API key in Settings to unlock live voice tutoring, canvas orchestration, and interactive visuals.
            </p>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setApiKeyPromptOpen(false)}
                className="px-3 py-1.5 rounded-[4px] border border-[#0D1520] bg-[#FFFFFF] hover:bg-[#F1F5F9] shadow-[2px_2px_0px_#0D1520] hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-none active:translate-x-[2px] active:translate-y-[2px] active:shadow-none font-mono text-[11px] font-semibold uppercase text-[#0D1520] cursor-pointer transition-all"
              >
                Later
              </button>
              <button
                type="button"
                onClick={() => {
                  setApiKeyPromptOpen(false);
                  setSettingsOpen(true);
                }}
                className="px-3.5 py-1.5 rounded-[4px] border border-[#0D1520] bg-[#5298FF] hover:bg-[#3f88f5] shadow-[2px_2px_0px_#0D1520] hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-none active:translate-x-[2px] active:translate-y-[2px] active:shadow-none font-mono text-[11px] font-semibold uppercase text-[#0D1520] cursor-pointer transition-all"
              >
                Add API key
              </button>
            </div>
          </div>
        </div>
      )}

      <SettingsModal
        open={settingsOpen}
        settings={settings}
        envStatus={envStatus}
        serverModels={serverModels}
        onClose={() => setSettingsOpen(false)}
        onSave={saveSettings}
      />
    </div>
  );
}
