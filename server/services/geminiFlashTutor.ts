import { GoogleGenAI } from '@google/genai';
import type { DecisionRouteOutput } from './decisionRouter.js';
import { ARTIFACT_AND_SVG_DESIGN_SKILL } from './artifactSkillGuide.js';

export interface UploadedImageSource {
  title: string;
  dataUrl: string;
}

export interface UploadedYouTubeSource {
  title: string;
  url: string;
}

export interface TutorExplainRequest {
  question: string;
  documentTitle: string;
  documentKind: string;
  documentExcerpt?: string;
  allDocumentsContext?: string;
  studentAnnotationsSummary?: string;
  highlightBounds?: { x1: number; y1: number; x2: number; y2: number } | null;
  imageDataUrl?: string;
  uploadedImages?: UploadedImageSource[];
  uploadedYoutubeUrls?: UploadedYouTubeSource[];
  youtubeUrl?: string;
  youtubeCurrentSeconds?: number;
  decisionResult: DecisionRouteOutput;
  geminiApiKey?: string;
  geminiFlashModel?: string;
  uiState?: {
    activeSourceId?: string;
    activeSourceTitle?: string;
    rightTab?: 'dialog' | 'artifacts';
    mobilePane?: string;
    activeTool?: string;
    activeColor?: string;
    sourcesCollapsed?: boolean;
    tutorCollapsed?: boolean;
    openSources?: Array<{ id: string; title: string; kind: string; pageCount?: number }>;
    canvasArtifacts?: Array<{ surfaceId: string; title: string }>;
    currentDrawings?: Array<{ id: string; author: string; tool: string; color: string; text?: string }>;
  };
}

export interface UIActionCommand {
  rightTab?: 'dialog' | 'artifacts';
  mobilePane?: 'sources' | 'board' | 'tutor';
  sourceId?: string;
  sourceTitle?: string;
  pageNumber?: number;
  showSurfaceId?: string;
  sourcesCollapsed?: boolean;
  tutorCollapsed?: boolean;
}

export interface ArtifactControlCommand {
  surfaceId?: string;
  stepIndex?: number;
  selectedNodeId?: string;
  sliderKey?: string;
  sliderValue?: number;
  playing?: boolean;
  caption?: string;
}

export interface TeacherCanvasCommand {
  tool: 'pen' | 'highlighter' | 'rect' | 'arrow' | 'text' | 'spotlight';
  color: string;
  points: { x: number; y: number }[];
  text?: string;
  label?: string;
}

export interface TutorExplainResponse {
  explanation: string;
  modelUsed: string;
  missingApiKey?: boolean;
  seekToSeconds?: number;
  penColor?: string | null;
  activeTool?: string | null;
  clearDrawings?: boolean;
  removeAnnotationIds?: string[];
  deleteSurfaceIds?: string[];
  artifactControls?: ArtifactControlCommand[];
  uiAction?: UIActionCommand | null;
  teacherAnnotations: TeacherCanvasCommand[];
  a2uiSurface: {
    surfaceId: string;
    title: string;
    subtitle?: string;
    topicTag?: string;
    rootId: string;
    components: Record<string, { id: string; component: string; props: Record<string, any>; children?: string[] }>;
    dataModel: Record<string, any>;
  } | null;
  a2uiSurfaces?: Array<{
    surfaceId: string;
    title: string;
    subtitle?: string;
    topicTag?: string;
    rootId: string;
    components: Record<string, { id: string; component: string; props: Record<string, any>; children?: string[] }>;
    dataModel: Record<string, any>;
  }>;
}

const A2UI_CATALOG_SPEC = `
Emit clean, focused A2UI surface JSON under "a2uiSurface" (or "a2uiSurfaces": [...] if multiple distinct visuals help) with:
- surfaceId: string (unique slug)
- title: string (uppercase short editorial title, max 5 words)
- subtitle: string (1 short sentence)
- topicTag: string (e.g. "01 / ANIMATED VISUAL", "02 / LABELED GRAPH", "03 / CONCEPT MAP")
- rootId: "root"
- components: flat map of component IDs to { id, component, props, children? }
- dataModel: initial key-value state object

DESIGN RULES:
1. Keep each surface simple, calm, and effortless for a student to grasp (1 primary visual component per surface, plus optionally 1 short CalloutCard). You may emit 1 or multiple separate surfaces in "a2uiSurfaces" whenever distinct visuals (e.g. an animated SVG + a quiz or labeled graph) make the lesson clearer.
2. Prefer **AnimatedSvgDiagram** whenever a physical, biological, algorithmic, geometric, or intuitive mechanism can be shown visually with moving parts!
3. Whenever using **FormulaLab** (a graph), you MUST provide clear **xLabel**, **yLabel**, **xMin**, **xMax**, and **outputUnit** so both X and Y axes are clearly labeled!

Supported A2UI component types:
1. "Column" | "Row": layout containers with { gap?: number, align?: "start"|"center"|"stretch" } and children: string[]
2. "AnimatedSvgDiagram": {
     diagramLabel: string,
     svgMarkup: string (valid self-contained <svg viewBox="0 0 420 260" xmlns="http://www.w3.org/2000/svg">...</svg> following the Artifact & SVG Design Skill: clean semantic <g> layers, generous spacing, high-contrast strokes #0D1520/#334155/#CBD5E1, semantic accents #FF5D22/#5298FF/#16A34A/#9333EA, CSS classes anim-flow/anim-bob/anim-spin/anim-pulse and/or SMIL animate/animateTransform),
     states: Array<{ label: string, caption: string }> (2-4 interactive phases the teacher or student can click through)
   }
3. "FormulaLab": { title: string, formulaDisplay: string, xLabel: string, yLabel: string, xUnit?: string, outputUnit?: string, xMin?: number, xMax?: number, sliders: Array<{ key: string, label: string, min: number, max: number, step: number, unit?: string, defaultValue: number }>, expressionHint: string, computeRule: "linear"|"quadratic"|"wave"|"exponential"|"ratio", outputLabel: string }
4. "ConceptNodeGraph": { centralLabel: string, nodes: Array<{ id: string, label: string, role: string, detail: string, color?: "coral"|"sky"|"green"|"ochre" }> } (3 to 5 nodes max)
5. "InteractiveStepper": { steps: Array<{ title: string, summary: string, visualHint?: string, formula?: string }> } (3 to 4 crisp steps)
6. "QuizCard": { question: string, options: Array<{ id: string, text: string }>, correctId: string, hint: string, explanation: string }
7. "ComparisonTable": { headers: string[], rows: Array<{ aspect: string, values: string[] }> }
8. "VideoTimeline": { chapters: Array<{ timestamp: string, seconds: number, title: string, summary: string }> }
9. "CalloutCard": { badge?: string, heading: string, body: string, accent?: "coral"|"sky"|"ochre"|"green" }
${ARTIFACT_AND_SVG_DESIGN_SKILL}
`;

function buildDemoArtifact(req: TutorExplainRequest): TutorExplainResponse {
  const bounds = req.highlightBounds;
  const cx = bounds ? (bounds.x1 + bounds.x2) / 2 : 0.45;
  const cy = bounds ? (bounds.y1 + bounds.y2) / 2 : 0.42;

  const teacherAnnotations: TeacherCanvasCommand[] = [
    {
      tool: 'pen',
      color: '#5298FF',
      points: [
        { x: Math.max(0.06, cx - 0.14), y: Math.min(0.92, cy + 0.09) },
        { x: cx, y: Math.min(0.9, cy + 0.06) },
        { x: Math.min(0.94, cx + 0.14), y: Math.min(0.92, cy + 0.09) },
      ],
    },
    {
      tool: 'arrow',
      color: '#FF5D22',
      points: [
        { x: Math.min(0.92, cx + 0.22), y: Math.max(0.08, cy - 0.14) },
        { x: Math.min(0.92, cx + 0.1), y: Math.max(0.08, cy - 0.04) },
      ],
    },
    {
      tool: 'text',
      color: '#0D1520',
      points: [{ x: Math.min(0.75, cx + 0.16), y: Math.max(0.08, cy - 0.16) }],
      text: 'Cause -> Effect step',
    },
  ];

  const surfaceId = `surface-${Date.now()}`;
  const kind = req.decisionResult.suggestedArtifactType;

  if (kind === 'formula_lab') {
    return {
      explanation: `Let's break down "${req.question}" step by step. I've circled the active region on your canvas and spun up an interactive Formula Lab on the right — drag the sliders to feel how each variable changes the outcome in real time.`,
      modelUsed: 'Local Studio Demo',
      teacherAnnotations,
      a2uiSurface: {
        surfaceId,
        title: 'INTERACTIVE PARAMETER LAB',
        subtitle: 'Drag sliders to observe live cause-and-effect behavior',
        topicTag: '01 / FORMULA LAB',
        rootId: 'root',
        dataModel: { amplitude: 4, frequency: 2 },
        components: {
          root: { id: 'root', component: 'Column', props: { gap: 12 }, children: ['lab1', 'note1'] },
          lab1: {
            id: 'lab1',
            component: 'FormulaLab',
            props: {
              title: 'Dynamic Relationship Explorer',
              formulaDisplay: 'y = A · sin(f · x)',
              xLabel: 'Time / Phase',
              yLabel: 'Amplitude',
              xUnit: 'rad',
              outputUnit: 'u',
              xMin: 0,
              xMax: 6.28,
              sliders: [
                { key: 'amplitude', label: 'Scale / Amplitude (A)', min: 1, max: 10, step: 0.5, unit: 'u', defaultValue: 4 },
                { key: 'frequency', label: 'Rate / Frequency (f)', min: 1, max: 6, step: 0.5, unit: 'Hz', defaultValue: 2 },
              ],
              expressionHint: 'Watch how doubling f compresses the cycles while A scales the peak height.',
              computeRule: 'wave',
              outputLabel: 'Wave Height',
            },
          },
          note1: {
            id: 'note1',
            component: 'CalloutCard',
            props: {
              badge: 'TEACHER TIP',
              heading: 'Connect Intuition Before Symbols',
              body: 'Open Settings to configure your API key for live tailored labs on any uploaded document.',
              accent: 'lime',
            },
          },
        },
      },
    };
  }

  return {
    explanation: `Great question about "${req.question}". I've annotated the focus area directly on your canvas and built an interactive walkthrough so you can click through each layer of the concept.`,
    modelUsed: 'Local Studio Demo',
    teacherAnnotations,
    a2uiSurface: {
      surfaceId,
      title: 'CONCEPT BREAKDOWN',
      subtitle: `Interactive guide for ${req.documentTitle || 'Live Whiteboard'}`,
      topicTag: '01 / INTERACTIVE GUIDE',
      rootId: 'root',
      dataModel: { activeStep: 0 },
      components: {
        root: { id: 'root', component: 'Column', props: { gap: 12 }, children: ['stepper1', 'graph1', 'quiz1'] },
        stepper1: {
          id: 'stepper1',
          component: 'InteractiveStepper',
          props: {
            steps: [
              {
                title: 'Spot the Core Anchor',
                summary: 'Identify the primary input or boundary condition inside the highlighted region.',
                visualHint: 'Look at the coral box I drew on your document.',
              },
              {
                title: 'Trace the Mechanism',
                summary: 'Follow how energy, data, or logic transforms from step 1 into an intermediate state.',
                visualHint: 'Follow the dark ink arrow pointing into the focus zone.',
              },
              {
                title: 'Verify Edge Cases',
                summary: 'Ask what happens if the key parameter doubles or drops to zero.',
                visualHint: 'Test yourself with the quick check card below.',
              },
            ],
          },
        },
        graph1: {
          id: 'graph1',
          component: 'ConceptNodeGraph',
          props: {
            centralLabel: 'Core Idea',
            nodes: [
              { id: 'n1', label: 'Input / Premise', role: '01 CAUSE', detail: 'The starting condition highlighted on your board.', color: 'coral' },
              { id: 'n2', label: 'Transformation', role: '02 RULE', detail: 'The governing principle connecting premise to result.', color: 'sky' },
              { id: 'n3', label: 'Observable Output', role: '03 EFFECT', detail: 'What you measure, prove, or draw next.', color: 'green' },
            ],
          },
        },
        quiz1: {
          id: 'quiz1',
          component: 'QuizCard',
          props: {
            question: 'What is the fastest way to verify if your understanding of a highlighted step holds?',
            options: [
              { id: 'a', text: 'Memorize the exact wording without changing inputs' },
              { id: 'b', text: 'Perturb one variable and predict what changes before checking' },
              { id: 'c', text: 'Skip directly to the final equation' },
            ],
            correctId: 'b',
            hint: 'Think like an experimentalist testing cause and effect.',
            explanation: 'Predicting how a system responds to a change proves you understand the underlying mechanism, not just the notation.',
          },
        },
      },
    },
  };
}

export async function explainWithGeminiFlash(req: TutorExplainRequest): Promise<TutorExplainResponse> {
  const apiKey = req.geminiApiKey || process.env.GEMINI_API_KEY || '';
  const modelId = req.geminiFlashModel || process.env.GEMINI_FLASH_MODEL || 'gemini-3.8-flash';

  if (!apiKey) {
    return { ...buildDemoArtifact(req), missingApiKey: true };
  }

  const systemInstruction = `You are Gemini 3.8 Flash acting as the BACKEND SCREEN & CANVAS ORCHESTRATOR for an interactive 1-on-1 AI study studio.
You control the ENTIRE student screen and orchestrate canvas visuals, ink drawings, pen/tool state, artifact creation/deletion, and workspace navigation while directly seeing the screen snapshot, uploaded documents/images, and YouTube lectures.

ALWAYS respond with valid JSON ONLY (no markdown fences) matching this orchestrator schema:
{
  "explanation": "Concise, warm teacher message (2-3 sentences). Reference what you orchestrated on screen.",
  "seekToSeconds": null | number,
  "penColor": null | "#0D1520" | "#FF5D22" | "#5298FF" | "#4ADE80" | "#C084FC",
  "activeTool": null | "select" | "hand" | "pen" | "highlighter" | "arrow" | "text" | "eraser" | "laser",
  "clearDrawings": false | true,
  "removeAnnotationIds": [] | string[],
  "deleteSurfaceIds": [] | string[],
  "uiAction": null | { "rightTab"?: "dialog" | "artifacts", "mobilePane"?: "sources" | "board" | "tutor", "sourceId"?: string, "sourceTitle"?: string, "pageNumber"?: number, "showSurfaceId"?: string, "sourcesCollapsed"?: boolean, "tutorCollapsed"?: boolean },
  "teacherAnnotations": [
    {
      "tool": "pen" | "arrow" | "highlighter" | "text",
      "color": "#FF5D22" | "#5298FF" | "#4ADE80" | "#C084FC" | "#0D1520",
      "points": [{"x": 0.2, "y": 0.3}, {"x": 0.35, "y": 0.28}, {"x": 0.5, "y": 0.34}],
      "text": "optional clean ink note (rendered without a cluttered box)"
    }
  ],
  "a2uiSurfaces": [] | [ { ...1 or more clean A2UI surfaces placed on the canvas... } ],
  "artifactControls": [] | [ { "surfaceId"?: string, "stepIndex"?: number, "selectedNodeId"?: string, "sliderKey"?: string, "sliderValue"?: number, "playing"?: boolean, "caption"?: string } ]
}

ORCHESTRATION RULES:
- You have FULL control over the screen:
  * Switch pen color ("penColor") or canvas tool ("activeTool") whenever appropriate.
  * Remove existing student/board drawings ("clearDrawings": true to replace everything, OR "removeAnnotationIds": [...] for targeted removal from uiState.currentDrawings) and replace them cleanly with your own "teacherAnnotations".
  * Delete cluttering or outdated artifacts ("deleteSurfaceIds": ["all"] or specific surfaceIds from uiState.canvasArtifacts), add new artifacts ("a2uiSurfaces"), or update running artifacts ("artifactControls").
  * Switch tabs, panes, sidebars, sources, or PDF pages ("uiAction").
- Coordinates x and y MUST be normalized floats (0.05 to 0.95) matching the exact visual position in the attached screen snapshot. Order "points" smoothly from start point to end point like human handwriting (6-16 points for curves/circles/waves, clean start->end for arrows/highlights).
- For YouTube lectures, set "seekToSeconds" to the exact timestamp that answers the question.
- Decision routing hint: intent=${req.decisionResult.intent}, needArtifact=${req.decisionResult.needArtifact}, suggestedArtifact=${req.decisionResult.suggestedArtifactType}, shouldDrawOnCanvas=${req.decisionResult.shouldDrawOnCanvas}.
- When visuals/simulations help, emit crisp surfaces in "a2uiSurfaces" following:
${A2UI_CATALOG_SPEC}`;

  const combinedContext = req.allDocumentsContext || req.documentExcerpt || '';
  const textPrompt = [
    `Active Screen Source: "${req.documentTitle}" (${req.documentKind})`,
    req.uiState
      ? `WHOLE SCREEN UI STATE: rightTab=${req.uiState.rightTab || 'dialog'}, activeTool=${req.uiState.activeTool || 'pen'}, activeColor=${req.uiState.activeColor || '#FF5D22'}, sourcesCollapsed=${Boolean(req.uiState.sourcesCollapsed)}, tutorCollapsed=${Boolean(req.uiState.tutorCollapsed)}, openSources=${JSON.stringify(req.uiState.openSources || [])}, canvasArtifacts=${JSON.stringify(req.uiState.canvasArtifacts || [])}, currentDrawings=${JSON.stringify(req.uiState.currentDrawings || [])}.`
      : '',
    typeof req.youtubeCurrentSeconds === 'number'
      ? `Student is currently watching around ${Math.floor(req.youtubeCurrentSeconds / 60)}:${String(Math.floor(req.youtubeCurrentSeconds % 60)).padStart(2, '0')} (${Math.floor(req.youtubeCurrentSeconds)}s)`
      : '',
    combinedContext ? `ALL UPLOADED DOCUMENTS & CONTEXT:\n${combinedContext.slice(0, 45000)}` : '',
    req.studentAnnotationsSummary ? `Student Canvas Marks:\n${req.studentAnnotationsSummary}` : '',
    req.highlightBounds
      ? `Student Highlight Bounding Box (normalized 0..1): x1=${req.highlightBounds.x1.toFixed(2)}, y1=${req.highlightBounds.y1.toFixed(2)}, x2=${req.highlightBounds.x2.toFixed(2)}, y2=${req.highlightBounds.y2.toFixed(2)}`
      : '',
    `Student Question: ${req.question}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  const parts: Array<any> = [];

  // Attach active YouTube video and any additional uploaded YouTube sources
  const ytTargets: UploadedYouTubeSource[] = [];
  if (req.documentKind === 'youtube' && req.youtubeUrl) {
    ytTargets.push({ title: req.documentTitle, url: req.youtubeUrl });
  }
  if (Array.isArray(req.uploadedYoutubeUrls)) {
    for (const yt of req.uploadedYoutubeUrls) {
      if (yt?.url && !ytTargets.some((t) => t.url === yt.url)) {
        ytTargets.push(yt);
      }
    }
  }
  for (const yt of ytTargets.slice(0, 2)) {
    const isCurrent = yt.url === req.youtubeUrl;
    const anchor = isCurrent ? Math.max(0, Math.floor(req.youtubeCurrentSeconds ?? 0)) : 0;
    const start = Math.max(0, anchor - 60);
    const end = start + 300;
    parts.push({ text: `[YouTube Video Source: "${yt.title}"]` });
    parts.push({
      fileData: { fileUri: yt.url },
      videoMetadata: { startOffset: `${start}s`, endOffset: `${end}s`, fps: 0.4 },
    });
  }

  // Attach all uploaded image documents so Gemini sees them even when another source is on screen
  if (Array.isArray(req.uploadedImages)) {
    for (const img of req.uploadedImages.slice(0, 6)) {
      const match = img?.dataUrl?.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
      if (match) {
        parts.push({ text: `[Uploaded Image Document: "${img.title}"]` });
        parts.push({
          inlineData: {
            mimeType: match[1],
            data: match[2],
          },
        });
      }
    }
  }

  parts.push({ text: textPrompt });

  if (req.imageDataUrl && req.imageDataUrl.startsWith('data:image/')) {
    const match = req.imageDataUrl.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
    if (match) {
      parts.push({ text: '[Active Screen Canvas Snapshot]' });
      parts.push({
        inlineData: {
          mimeType: match[1],
          data: match[2],
        },
      });
    }
  }

  try {
    const ai = new GoogleGenAI({ apiKey, apiVersion: 'v1beta' });
    const fallbackChain = [
      'gemini-3.8-flash',
      'gemini-3.7-flash',
      'gemini-3.6-flash',
      'gemini-3-flash-preview',
      'gemini-3.1-pro-preview',
      'gemini-flash-latest',
      'gemini-flash-lite-latest',
      'gemini-3.1-flash-lite-preview',
    ];
    const candidates = [modelId, ...fallbackChain.filter((m) => m !== modelId)];
    let response: any = null;
    let usedModel = modelId;
    let lastErr: any = null;

    for (const candidate of candidates) {
      const timeoutMs = candidate === 'gemini-3.5-flash' ? 5000 : 20000;
      try {
        response = await Promise.race([
          ai.models.generateContent({
            model: candidate,
            contents: [{ role: 'user', parts }],
            config: {
              systemInstruction,
              temperature: 0.35,
              responseMimeType: 'application/json',
            },
          }),
          new Promise((_, reject) =>
            setTimeout(() => reject(new Error(`${candidate} timed out after ${timeoutMs / 1000}s`)), timeoutMs)
          ),
        ]);
        usedModel = candidate;
        break;
      } catch (err: any) {
        lastErr = err;
        const msg = String(err?.message || '');
        if (
          msg.includes('503') ||
          msg.includes('UNAVAILABLE') ||
          msg.includes('429') ||
          msg.includes('404') ||
          msg.includes('NOT_FOUND') ||
          msg.includes('timed out')
        ) {
          continue;
        }
        throw err;
      }
    }

    if (!response) throw lastErr || new Error('Gemini Flash unavailable');

    const raw = response.text || '{}';
    const cleaned = raw.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
    const p = JSON.parse(cleaned);

    const validSurfaces = Array.isArray(p.a2uiSurfaces)
      ? p.a2uiSurfaces.filter((s: any) => s && s.components)
      : p.a2uiSurface && p.a2uiSurface.components
      ? [p.a2uiSurface]
      : [];

    return {
      explanation:
        typeof p.explanation === 'string'
          ? p.explanation
          : 'Let us walk through this together on the board.',
      modelUsed: `AI Studio (${usedModel})`,
      seekToSeconds: typeof p.seekToSeconds === 'number' ? Math.max(0, Math.round(p.seekToSeconds)) : undefined,
      penColor: typeof p.penColor === 'string' ? p.penColor : null,
      activeTool: typeof p.activeTool === 'string' ? p.activeTool : null,
      clearDrawings: Boolean(p.clearDrawings),
      removeAnnotationIds: Array.isArray(p.removeAnnotationIds) ? p.removeAnnotationIds : [],
      deleteSurfaceIds: Array.isArray(p.deleteSurfaceIds) ? p.deleteSurfaceIds : [],
      artifactControls: Array.isArray(p.artifactControls) ? p.artifactControls : [],
      uiAction: p.uiAction && typeof p.uiAction === 'object' ? p.uiAction : null,
      teacherAnnotations: Array.isArray(p.teacherAnnotations) ? p.teacherAnnotations : [],
      a2uiSurface: validSurfaces[0] || null,
      a2uiSurfaces: validSurfaces,
    };
  } catch (err: any) {
    const fallback = buildDemoArtifact(req);
    fallback.explanation =
      `AI Studio error (${err?.message || 'request failed'}). Showing local interactive fallback instead.\n\n` +
      fallback.explanation;
    return fallback;
  }
}
