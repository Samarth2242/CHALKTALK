export type CanvasTool = 'select' | 'hand' | 'eraser' | 'pen' | 'highlighter' | 'laser' | 'rect' | 'arrow' | 'text';

export type DocumentKind = 'whiteboard' | 'pdf' | 'image' | 'youtube' | 'notes';

export interface StrokePoint {
  x: number; // normalized 0..1 relative to canvas width
  y: number; // normalized 0..1 relative to canvas height
}

export interface CanvasAnnotation {
  id: string;
  author: 'student' | 'teacher';
  tool: 'pen' | 'highlighter' | 'rect' | 'arrow' | 'text' | 'spotlight';
  color: string;
  strokeWidth: number;
  points: StrokePoint[]; // for pen/highlighter: polyline; for rect/arrow/spotlight: [start, end]
  text?: string;
  page?: number;
  label?: string;
  createdAt: number;
}

export interface YouTubeChapter {
  timestamp: string;
  seconds: number;
  title: string;
  summary: string;
}

export interface StudyDocument {
  id: string;
  kind: DocumentKind;
  title: string;
  dataUrl?: string; // for uploaded image or PDF data URL
  pdfPageCount?: number;
  currentPage?: number;
  textContent?: string;
  youtubeUrl?: string;
  youtubeVideoId?: string;
  youtubeTranscript?: { text: string; offset: number; duration: number }[];
  youtubeChapters?: YouTubeChapter[];
  youtubeOverview?: string;
}

export interface A2UIComponentDef {
  id: string;
  component: string;
  props: Record<string, any>;
  children?: string[];
}

export interface A2UISurfaceData {
  surfaceId: string;
  title: string;
  subtitle?: string;
  topicTag?: string;
  rootId: string;
  components: Record<string, A2UIComponentDef>;
  dataModel: Record<string, any>;
  createdAt: number;
}

export interface ArtifactControlState {
  surfaceId?: string;
  stepIndex?: number;
  selectedNodeId?: string;
  sliderValues?: Record<string, number>;
  playing?: boolean;
  caption?: string;
  nonce?: number;
}

export interface ChatTurn {
  id: string;
  role: 'student' | 'teacher' | 'system';
  text: string;
  modelBadge?: string; // e.g., "Gemini 3.8 Live" | "Gemini 3.8 Flash"
  surfaceId?: string;
  decisionRouting?: DecisionRoutingResult;
  timestamp: number;
}

export interface DecisionRoutingResult {
  intent: 'explain_highlight' | 'create_artifact' | 'quiz_check' | 'draw_diagram' | 'quick_clarify' | 'video_timestamp';
  needArtifact: boolean;
  shouldDrawOnCanvas: boolean;
  complexityScore: number;
  suggestedArtifactType?: 'concept_explorer' | 'step_stepper' | 'formula_lab' | 'interactive_quiz' | 'comparison_matrix';
  latencyMs?: number;
  source?: 'openrouter-decision-1' | 'local-fallback';
  modelUsed?: string;
}

export interface ApiSettings {
  geminiApiKey: string;
  openRouterApiKey: string;
  geminiLiveModel: string;
  geminiFlashModel: string;
  decisionModel: string;
}
