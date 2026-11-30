export interface DecisionRouteInput {
  question: string;
  hasHighlight: boolean;
  hasDocument: boolean;
  documentKind: string;
  openRouterApiKey?: string;
  decisionModel?: string;
}

export interface DecisionRouteOutput {
  intent: 'explain_highlight' | 'create_artifact' | 'quiz_check' | 'draw_diagram' | 'quick_clarify' | 'video_timestamp';
  needArtifact: boolean;
  shouldDrawOnCanvas: boolean;
  complexityScore: number;
  suggestedArtifactType: 'animated_svg' | 'concept_explorer' | 'step_stepper' | 'formula_lab' | 'interactive_quiz' | 'comparison_matrix';
  latencyMs: number;
  source: 'openrouter-decision-1' | 'local-fallback';
  modelUsed: string;
}

function localFallbackRoute(input: DecisionRouteInput, model: string, startTime: number): DecisionRouteOutput {
  const q = input.question.toLowerCase();
  const isGreeting = /^(hi|hello|hey|ok|thanks|thank you|got it|yes|no)\b[!.\s]*$/i.test(q.trim());
  const isQuiz = /\b(quiz|test me|practice|check my|question me|mcq)\b/.test(q);
  const isFormula = /\b(formula|equation|calculate|graph|derive|math|physics|wave|derivative|integral|rate|velocity|circuit|sine|cosine|plot)\b/.test(q);
  const isVisualMech = /\b(how does|how do|explain|work|mechanism|cycle|process|animate|show|visual|diagram|wrap|fourier|orbit|flow|cell|heart|algorithm)\b/.test(q);
  const isSteps = /\b(step|walk through|prove)\b/.test(q);
  const isCompare = /\b(compare|difference|vs|versus|contrast|tradeoff)\b/.test(q);
  const isVideo = input.documentKind === 'youtube' && /\b(timestamp|minute|second|clip|video|part)\b/.test(q);

  let intent: DecisionRouteOutput['intent'] = 'quick_clarify';
  if (isQuiz) intent = 'quiz_check';
  else if (isVideo) intent = 'video_timestamp';
  else if (input.hasHighlight) intent = 'explain_highlight';
  else if (isVisualMech || isFormula || isSteps || isCompare) intent = 'create_artifact';

  let suggestedArtifactType: DecisionRouteOutput['suggestedArtifactType'] = 'animated_svg';
  if (isQuiz) suggestedArtifactType = 'interactive_quiz';
  else if (isFormula) suggestedArtifactType = 'formula_lab';
  else if (isSteps) suggestedArtifactType = 'step_stepper';
  else if (isCompare) suggestedArtifactType = 'comparison_matrix';
  else if (isVisualMech) suggestedArtifactType = 'animated_svg';

  const complexityScore = isGreeting
    ? 0.1
    : Math.min(
        1,
        0.35 + (q.length > 45 ? 0.2 : 0) + (isFormula || isVisualMech || isSteps ? 0.3 : 0) + (input.hasHighlight ? 0.15 : 0)
      );

  return {
    intent,
    needArtifact: !isGreeting && (complexityScore >= 0.5 || isQuiz || isFormula || isVisualMech || isCompare),
    shouldDrawOnCanvas: !isGreeting && (input.hasHighlight || isSteps || isFormula || isVisualMech || q.includes('draw') || q.includes('highlight')),
    complexityScore: Number(complexityScore.toFixed(2)),
    suggestedArtifactType,
    latencyMs: Date.now() - startTime,
    source: 'local-fallback',
    modelUsed: model,
  };
}

export async function routeWithDecisionModel(input: DecisionRouteInput): Promise<DecisionRouteOutput> {
  const startTime = Date.now();
  const apiKey = input.openRouterApiKey || process.env.OPENROUTER_API_KEY || '';
  const model =
    input.decisionModel ||
    process.env.OPENROUTER_DECISION_MODEL ||
    'microsoft/microsoft-decision-1:free';

  if (!apiKey) {
    return localFallbackRoute(input, model, startTime);
  }

  try {
    const response = await fetch('https://openrouter.ai/api/alpha/decisions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
        'HTTP-Referer': process.env.APP_URL || 'http://localhost:3000',
        'X-Title': 'Atelier Live Classroom',
      },
      body: JSON.stringify({
        model,
        state: {
          student_prompt: input.question,
          has_student_highlight_on_screen: input.hasHighlight,
          has_uploaded_document: input.hasDocument,
          document_kind: input.documentKind,
        },
        questions: {
          intent: {
            type: 'choice',
            instructions: 'Classify the primary pedagogical intent of the student turn.',
            criteria: {
              explain_highlight: 'Student highlighted/circled something on screen or asks about a visual region.',
              create_artifact: 'Topic is complex and benefits from an interactive diagram, lab, or stepper.',
              quiz_check: 'Student wants to test understanding or practice questions.',
              draw_diagram: 'Student asks to sketch, annotate, or draw visually on the canvas.',
              quick_clarify: 'Short conceptual question or follow-up clarification.',
              video_timestamp: 'Question references a YouTube lecture or video segment.',
            },
          },
          need_artifact: {
            type: 'noul',
            instructions: 'True ONLY if the question is complex enough (multi-step mechanism, interactive formula, comparison, or explicit quiz/visual request) that an interactive visual is truly needed. False for simple questions, greetings, or short clarifications.',
          },
          should_draw_on_canvas: {
            type: 'noul',
            instructions: 'True if the teacher should draw highlights, boxes, or arrows onto the live whiteboard/document.',
          },
          suggested_artifact: {
            type: 'choice',
            instructions: 'Pick the best interactive visual template for this topic.',
            criteria: {
              animated_svg: 'Animated SVG diagram showing how a physical, biological, or conceptual mechanism moves and works.',
              concept_explorer: 'Interactive clickable concept nodes and relationship map.',
              step_stepper: 'Multi-step interactive walkthrough with Next/Prev.',
              formula_lab: 'Interactive parameter sliders & labeled X/Y graph.',
              interactive_quiz: 'Interactive self-check quiz card with instant hints.',
              comparison_matrix: 'Side-by-side interactive comparison table.',
            },
          },
          complexity: {
            type: 'score',
            instructions: 'Rate conceptual complexity across the rubric levels.',
            criteria: [
              'Trivial single-fact lookup or simple yes/no clarification',
              'Moderate conceptual question or highlighted snippet explanation',
              'Complex multi-step mechanism, math/physics derivation, or comparison',
            ],
          },
        },
      }),
      signal: AbortSignal.timeout(4500),
    });

    if (!response.ok) {
      return localFallbackRoute(input, model, startTime);
    }

    const data: any = await response.json();
    const answers = data?.answers || data?.results || data || {};

    const pickChoice = (val: any, fallback: string) => {
      if (typeof val === 'string') return val;
      if (val?.choice) return val.choice;
      if (val?.answer) return val.answer;
      if (val?.value) return val.value;
      return fallback;
    };

    const pickBool = (val: any, fallback: boolean) => {
      if (typeof val === 'boolean') return val;
      if (typeof val?.probability === 'number') return val.probability >= 0.5;
      if (typeof val?.probabilities?.yes === 'number') return val.probabilities.yes >= 0.5;
      if (typeof val?.answer === 'boolean') return val.answer;
      if (typeof val?.value === 'boolean') return val.value;
      return fallback;
    };

    const pickScore = (val: any, fallback: number) => {
      if (typeof val === 'number') return val;
      if (typeof val?.score === 'number') return Math.min(1, val.score / 2);
      if (typeof val?.value === 'number') return Math.min(1, val.value / 2);
      return fallback;
    };

    const fallback = localFallbackRoute(input, model, startTime);
    return {
      intent: pickChoice(answers.intent, fallback.intent) as DecisionRouteOutput['intent'],
      needArtifact: pickBool(answers.need_artifact, fallback.needArtifact),
      shouldDrawOnCanvas: pickBool(answers.should_draw_on_canvas, fallback.shouldDrawOnCanvas),
      suggestedArtifactType: pickChoice(
        answers.suggested_artifact,
        fallback.suggestedArtifactType
      ) as DecisionRouteOutput['suggestedArtifactType'],
      complexityScore: Number(pickScore(answers.complexity, fallback.complexityScore).toFixed(2)),
      latencyMs: Date.now() - startTime,
      source: 'openrouter-decision-1',
      modelUsed: model,
    };
  } catch {
    return localFallbackRoute(input, model, startTime);
  }
}
