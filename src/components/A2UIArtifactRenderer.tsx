import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import {
  A2UIViewer,
  ComponentRegistry,
  initializeDefaultCatalog,
  useA2UIComponent,
  type A2UIComponentProps,
  type ComponentInstance,
  type A2UIActionEvent,
} from '@a2ui/react/v0_8';
import {
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  HelpCircle,
  Sparkles,
  Sliders,
  Maximize2,
  Minimize2,
  Minus,
  GripHorizontal,
  ArrowLeftRight,
  X,
  Play,
  Pause,
  Trash2,
} from 'lucide-react';
import type { A2UISurfaceData, ArtifactControlState } from '../types';
import { IndexBadge } from './EditorialIllustrations';
import { MathText } from './MathText';

const ArtifactControlContext = createContext<ArtifactControlState | undefined>(undefined);

let catalogInitialized = false;

function sanitizeSvgMarkup(raw: string): string {
  if (!raw || typeof raw !== 'string') return '';
  return raw
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?>[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(['"]).*?\1/gi, '')
    .replace(/javascript:/gi, '');
}

const CalloutCardComponent: React.FC<A2UIComponentProps<any>> = ({ node }) => {
  const props = node?.properties || {};
  const barColors: Record<string, string> = {
    lime: 'border-l-[#16A34A] bg-[#DCFCE7]/50',
    coral: 'border-l-[#FF5D22] bg-[#FFF0EB]',
    sky: 'border-l-[#5298FF] bg-[#E7F0FF]',
    ochre: 'border-l-[#D97706] bg-[#FEF3C7]/60',
    green: 'border-l-[#16A34A] bg-[#DCFCE7]/50',
  };
  const style = barColors[props.accent || 'coral'] || barColors.coral;

  return (
    <div className={`rounded-lg border border-[#C9D3E0] border-l-4 p-3.5 ${style}`}>
      {props.badge && (
        <span className="inline-block font-mono text-[10px] font-bold tracking-widest uppercase text-[#334155] mb-1">
          {props.badge}
        </span>
      )}
      {props.heading && (
        <h4 className="font-display text-sm font-bold text-[#0D1520] mb-1">
          <MathText text={props.heading} />
        </h4>
      )}
      {props.body && (
        <p className="text-[13px] leading-relaxed text-[#0D1520]">
          <MathText text={props.body} />
        </p>
      )}
    </div>
  );
};

const AnimatedSvgDiagramComponent: React.FC<A2UIComponentProps<any>> = ({ node, surfaceId }) => {
  const { sendAction } = useA2UIComponent(node, surfaceId);
  const control = useContext(ArtifactControlContext);
  const props = node?.properties || {};
  const states: Array<{ label: string; caption: string }> = Array.isArray(props.states) ? props.states : [];
  const [activeState, setActiveState] = useState(0);
  const [playing, setPlaying] = useState(true);

  useEffect(() => {
    if (typeof control?.stepIndex === 'number' && states.length > 0) {
      setActiveState(Math.min(Math.max(0, control.stepIndex), states.length - 1));
    }
  }, [control?.stepIndex, control?.nonce, states.length]);

  useEffect(() => {
    if (typeof control?.playing === 'boolean') {
      setPlaying(control.playing);
    }
  }, [control?.playing, control?.nonce]);

  const safeSvg = useMemo(() => sanitizeSvgMarkup(props.svgMarkup || ''), [props.svgMarkup]);
  const currentState = states[activeState];

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#334155]">
          {props.diagramLabel || 'Interactive Visual'}
        </span>
        <button
          type="button"
          onClick={() => {
            const next = !playing;
            setPlaying(next);
            sendAction({
              name: 'toggle_animation',
              context: [{ key: 'playing', value: { literalBoolean: next } }],
            });
          }}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-[#0D1520] bg-[#FFFFFF] hover:bg-[#E7F0FF] font-mono text-[10px] font-semibold uppercase text-[#0D1520] cursor-pointer"
        >
          {playing ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
          {playing ? 'Pause' : 'Animate'}
        </button>
      </div>

      <div
        className={`rounded-xl bg-white border border-[#C9D3E0] p-3 flex items-center justify-center overflow-hidden ${
          playing ? '' : 'anim-paused'
        }`}
      >
        {safeSvg ? (
          <div
            className="w-full [&>svg]:w-full [&>svg]:h-auto"
            dangerouslySetInnerHTML={{ __html: safeSvg }}
          />
        ) : (
          <div className="py-10 text-xs text-[#334155]">Visual diagram ready</div>
        )}
      </div>

      {states.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center gap-1.5 flex-wrap">
            {states.map((st, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => {
                  setActiveState(idx);
                  sendAction({
                    name: 'diagram_phase',
                    context: [
                      { key: 'stepIndex', value: { literalNumber: idx } },
                      { key: 'label', value: { literalString: st.label } },
                    ],
                  });
                }}
                className={`px-2.5 py-1 rounded-full border font-mono text-[10px] font-semibold uppercase transition-colors cursor-pointer ${
                  idx === activeState
                    ? 'bg-[#0D1520] text-[#FFFFFF] border-[#0D1520]'
                    : 'bg-[#FFFFFF] text-[#0D1520] border-[#C9D3E0] hover:border-[#0D1520]'
                }`}
              >
                {String(idx + 1).padStart(2, '0')} · {st.label}
              </button>
            ))}
          </div>
          {(control?.caption || currentState?.caption) && (
            <p className="text-xs leading-relaxed text-[#0D1520] bg-[#F7F7F5] border border-[#C9D3E0] rounded-lg px-3 py-2">
              <MathText text={control?.caption || currentState?.caption || ''} />
            </p>
          )}
        </div>
      )}
    </div>
  );
};

const InteractiveStepperComponent: React.FC<A2UIComponentProps<any>> = ({ node, surfaceId }) => {
  const { sendAction } = useA2UIComponent(node, surfaceId);
  const control = useContext(ArtifactControlContext);
  const steps: Array<{ title: string; summary: string; visualHint?: string; formula?: string }> =
    Array.isArray(node?.properties?.steps) ? node.properties.steps : [];
  const [active, setActive] = useState(0);

  useEffect(() => {
    if (typeof control?.stepIndex === 'number' && steps.length > 0) {
      setActive(Math.min(Math.max(0, control.stepIndex), steps.length - 1));
    }
  }, [control?.stepIndex, control?.nonce, steps.length]);

  if (steps.length === 0) return null;
  const idx = Math.min(active, steps.length - 1);
  const current = steps[idx];
  const progressPct = ((idx + 1) / steps.length) * 100;

  const goTo = (nextIdx: number) => {
    setActive(nextIdx);
    sendAction({
      name: 'stepper_navigate',
      context: [
        { key: 'stepIndex', value: { literalNumber: nextIdx } },
        { key: 'stepTitle', value: { literalString: steps[nextIdx]?.title || '' } },
      ],
    });
  };

  return (
    <div className="space-y-3.5">
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 flex-wrap">
            {steps.map((_, i) => (
              <button
                key={i}
                type="button"
                onClick={() => goTo(i)}
                className={`w-7 h-7 rounded-full font-mono text-[11px] font-semibold border transition-all cursor-pointer flex items-center justify-center ${
                  i === idx
                    ? 'bg-[#0D1520] text-[#FFFFFF] border-[#0D1520]'
                    : i < idx
                    ? 'bg-[#DCFCE7] text-[#0D1520] border-[#16A34A]'
                    : 'bg-white text-[#0D1520] border-[#C9D3E0] hover:border-[#0D1520]'
                }`}
              >
                {i + 1}
              </button>
            ))}
          </div>
          <span className="font-mono text-[11px] font-semibold text-[#334155] shrink-0">
            Step {idx + 1} / {steps.length}
          </span>
        </div>
        <div className="w-full h-1.5 rounded-full bg-[#E2E8F0] overflow-hidden">
          <div className="h-full bg-[#0D1520] transition-all duration-300" style={{ width: `${progressPct}%` }} />
        </div>
      </div>

      <div className="rounded-xl bg-white border border-[#C9D3E0] p-4 sm:p-5 space-y-2.5">
        <div className="flex items-center gap-2.5">
          <IndexBadge num={String(idx + 1).padStart(2, '0')} />
          <h4 className="font-display text-[15px] font-bold text-[#0D1520] leading-snug">
            <MathText text={current.title} />
          </h4>
        </div>

        <p className="text-[13.5px] leading-relaxed text-[#1E293B]">
          <MathText text={current.summary} />
        </p>

        {current.formula && (
          <div className="px-3.5 py-2.5 rounded-lg bg-[#0D1520] text-[#FFFFFF] text-sm overflow-x-auto">
            <MathText text={current.formula} formulaBlock />
          </div>
        )}

        {current.visualHint && (
          <div className="flex items-start gap-2 pt-2 border-t border-[#E2E8F0] text-xs text-[#334155]">
            <Sparkles className="w-3.5 h-3.5 text-[#FF5D22] shrink-0 mt-0.5" />
            <MathText text={current.visualHint} />
          </div>
        )}
      </div>

      <div className="flex items-center justify-between pt-0.5">
        <button
          type="button"
          disabled={idx === 0}
          onClick={() => goTo(Math.max(0, idx - 1))}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#C9D3E0] bg-white hover:border-[#0D1520] text-xs font-semibold text-[#0D1520] transition-colors disabled:opacity-35 cursor-pointer"
        >
          <ChevronLeft className="w-3.5 h-3.5" /> Previous
        </button>
        <button
          type="button"
          disabled={idx >= steps.length - 1}
          onClick={() => goTo(Math.min(steps.length - 1, idx + 1))}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-[#0D1520] bg-[#0D1520] hover:bg-[#1E293B] text-xs font-semibold text-[#FFFFFF] transition-colors disabled:opacity-35 cursor-pointer"
        >
          Next Step <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};

const ConceptNodeGraphComponent: React.FC<A2UIComponentProps<any>> = ({ node, surfaceId }) => {
  const { sendAction } = useA2UIComponent(node, surfaceId);
  const control = useContext(ArtifactControlContext);
  const centralLabel: string = node?.properties?.centralLabel || 'Core Concept';
  const nodes: Array<{ id: string; label: string; role: string; detail: string; color?: string }> =
    Array.isArray(node?.properties?.nodes) ? node.properties.nodes.slice(0, 5) : [];
  const [selectedId, setSelectedId] = useState<string>(nodes[0]?.id || '');

  useEffect(() => {
    if (control?.selectedNodeId && nodes.some((n) => n.id === control.selectedNodeId)) {
      setSelectedId(control.selectedNodeId);
    }
  }, [control?.selectedNodeId, control?.nonce, nodes]);

  const selected = nodes.find((n) => n.id === selectedId) || nodes[0];
  const colorHex: Record<string, string> = {
    coral: '#FF5D22',
    sky: '#5298FF',
    green: '#16A34A',
    ochre: '#D97706',
    lime: '#16A34A',
  };

  const cx = 180;
  const cy = 115;
  const rx = 118;
  const ry = 76;

  const positioned = nodes.map((item, i) => {
    const angle = -Math.PI / 2 + (i * 2 * Math.PI) / Math.max(1, nodes.length);
    return {
      ...item,
      x: cx + rx * Math.cos(angle),
      y: cy + ry * Math.sin(angle),
      fill: colorHex[item.color || 'coral'] || '#FF5D22',
    };
  });

  return (
    <div className="space-y-3">
      <div className="rounded-xl bg-white border border-[#C9D3E0] p-3">
        <svg viewBox="0 0 360 230" className="w-full h-52 sm:h-56 select-none">
          {positioned.map((p) => {
            const isSel = p.id === selected?.id;
            return (
              <line
                key={`line-${p.id}`}
                x1={cx}
                y1={cy}
                x2={p.x}
                y2={p.y}
                stroke={isSel ? '#FF5D22' : '#CBD5E1'}
                strokeWidth={isSel ? 2.4 : 1.5}
                className={isSel ? 'anim-flow' : undefined}
              />
            );
          })}

          <g>
            <rect x={cx - 56} y={cy - 20} width={112} height={40} rx={20} fill="#0D1520" />
            <text
              x={cx}
              y={cy + 4}
              textAnchor="middle"
              fill="#FFFFFF"
              fontSize="11"
              fontWeight="700"
              fontFamily="Space Grotesk, sans-serif"
            >
              {centralLabel.length > 16 ? centralLabel.slice(0, 15) + '…' : centralLabel}
            </text>
          </g>

          {positioned.map((p) => {
            const isSel = p.id === selected?.id;
            const shortLabel = p.label.length > 15 ? p.label.slice(0, 14) + '…' : p.label;
            return (
              <g
                key={p.id}
                onClick={() => {
                  setSelectedId(p.id);
                  sendAction({
                    name: 'select_concept_node',
                    context: [{ key: 'label', value: { literalString: p.label } }],
                  });
                }}
                className="cursor-pointer"
              >
                <rect
                  x={p.x - 52}
                  y={p.y - 18}
                  width={104}
                  height={36}
                  rx={8}
                  fill={isSel ? '#E7F0FF' : '#FFFFFF'}
                  stroke={isSel ? '#0D1520' : '#94A3B8'}
                  strokeWidth={isSel ? 2 : 1.2}
                />
                <circle cx={p.x - 38} cy={p.y} r={5} fill={p.fill} stroke="#0D1520" strokeWidth={1} />
                <text
                  x={p.x - 27}
                  y={p.y + 3.5}
                  fill="#0D1520"
                  fontSize="10.5"
                  fontWeight={isSel ? '700' : '600'}
                  fontFamily="DM Sans, sans-serif"
                >
                  {shortLabel}
                </text>
              </g>
            );
          })}
        </svg>
        <p className="text-center font-mono text-[10px] font-semibold uppercase tracking-wider text-[#334155] mt-1">
          Click any node to explore
        </p>
      </div>

      {selected && (
        <div className="rounded-xl bg-white border border-[#C9D3E0] p-4">
          <div className="flex items-center gap-2 mb-1">
            <span
              className="w-2.5 h-2.5 rounded-full border border-[#0D1520]"
              style={{ backgroundColor: colorHex[selected.color || 'coral'] || '#FF5D22' }}
            />
            <span className="font-mono text-[10px] font-semibold uppercase tracking-widest text-[#334155]">
              {selected.role}
            </span>
          </div>
          <h4 className="font-display text-sm font-bold text-[#0D1520] mb-1">
            <MathText text={selected.label} />
          </h4>
          <p className="text-[13px] leading-relaxed text-[#1E293B]">
            <MathText text={selected.detail} />
          </p>
        </div>
      )}
    </div>
  );
};

const FormulaLabComponent: React.FC<A2UIComponentProps<any>> = ({ node, surfaceId }) => {
  const { sendAction } = useA2UIComponent(node, surfaceId);
  const control = useContext(ArtifactControlContext);
  const props = node?.properties || {};
  const sliders: Array<{
    key: string;
    label: string;
    min: number;
    max: number;
    step: number;
    unit?: string;
    defaultValue: number;
  }> = Array.isArray(props.sliders) ? props.sliders : [];

  const [values, setValues] = useState<Record<string, number>>(() => {
    const init: Record<string, number> = {};
    sliders.forEach((s) => {
      init[s.key] = typeof s.defaultValue === 'number' ? s.defaultValue : s.min;
    });
    return init;
  });
  const [animating, setAnimating] = useState(true);
  const [sweepPhase, setSweepPhase] = useState(0.35);

  useEffect(() => {
    if (control?.sliderValues) {
      setValues((prev) => ({ ...prev, ...control.sliderValues }));
    }
  }, [control?.sliderValues, control?.nonce]);

  useEffect(() => {
    if (typeof control?.playing === 'boolean') {
      setAnimating(control.playing);
    }
  }, [control?.playing, control?.nonce]);

  useEffect(() => {
    if (!animating) return;
    const id = window.setInterval(() => {
      setSweepPhase((p) => (p + 0.02 > 1 ? 0 : p + 0.02));
    }, 60);
    return () => window.clearInterval(id);
  }, [animating]);

  const keys = sliders.map((s) => values[s.key] ?? s.defaultValue ?? 1);
  const v0 = keys[0] ?? 2;
  const v1 = keys[1] ?? 1;
  const v2 = keys[2] ?? 0;
  const rule = props.computeRule || 'wave';

  const xMin = typeof props.xMin === 'number' ? props.xMin : 0;
  const xMax = typeof props.xMax === 'number' ? props.xMax : rule === 'wave' ? 6.28 : 10;
  const xLabel = props.xLabel || (rule === 'wave' ? 'Time / Phase (x)' : 'Input (x)');
  const yLabel = props.yLabel || props.outputLabel || 'Value (y)';

  const { linePoints, areaPoints, pts, yMinLabel, yMidLabel, yMaxLabel } = useMemo(() => {
    const plotLeft = 44;
    const plotRight = 312;
    const plotTop = 14;
    const plotBottom = 120;
    const plotW = plotRight - plotLeft;
    const plotH = plotBottom - plotTop;

    const rawY: number[] = [];
    for (let i = 0; i <= 60; i++) {
      const xNorm = i / 60;
      const xVal = xMin + xNorm * (xMax - xMin);
      let yVal = 0;
      if (rule === 'linear') yVal = v0 * xVal + v1;
      else if (rule === 'quadratic') yVal = v0 * Math.pow(xVal - (xMin + xMax) / 2, 2) + v1;
      else if (rule === 'exponential') yVal = v1 * Math.exp(v0 * 0.25 * xVal);
      else if (rule === 'ratio') yVal = (v0 * 10) / Math.max(0.4, xVal + v1);
      else yVal = v0 * Math.sin(v1 * xVal + v2);
      rawY.push(yVal);
    }

    let minY = Math.min(...rawY);
    let maxY = Math.max(...rawY);
    if (Math.abs(maxY - minY) < 0.01) {
      minY -= 1;
      maxY += 1;
    }

    const mapped = rawY.map((yv, i) => {
      const xNorm = i / 60;
      const yNorm = (yv - minY) / (maxY - minY);
      return {
        x: Number((plotLeft + xNorm * plotW).toFixed(1)),
        y: Number((plotBottom - yNorm * plotH).toFixed(1)),
        rawX: xMin + xNorm * (xMax - xMin),
        rawY: yv,
      };
    });

    const lp = mapped.map((p) => `${p.x},${p.y}`).join(' ');
    const ap = `${plotLeft},${plotBottom} ${lp} ${plotRight},${plotBottom}`;
    return {
      linePoints: lp,
      areaPoints: ap,
      pts: mapped,
      yMinLabel: minY.toFixed(1),
      yMidLabel: ((minY + maxY) / 2).toFixed(1),
      yMaxLabel: maxY.toFixed(1),
    };
  }, [rule, v0, v1, v2, xMin, xMax]);

  const activeIdx = Math.min(pts.length - 1, Math.floor(sweepPhase * (pts.length - 1)));
  const focusPoint = pts[activeIdx] || pts[0];

  return (
    <div className="space-y-3.5">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <Sliders className="w-4 h-4 text-[#FF5D22]" />
          <h4 className="font-display text-sm font-bold text-[#0D1520]">
            {props.title || 'Interactive Graph'}
          </h4>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setAnimating((a) => !a)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-full border border-[#0D1520] bg-white hover:bg-[#E7F0FF] font-mono text-[10px] font-semibold uppercase text-[#0D1520] cursor-pointer"
          >
            {animating ? <Pause className="w-2.5 h-2.5" /> : <Play className="w-2.5 h-2.5" />}
            {animating ? 'Pause' : 'Play'}
          </button>
          <span className="px-2.5 py-1 rounded-full bg-[#0D1520] text-[#FFFFFF] font-mono text-[10px] font-semibold">
            x={focusPoint?.rawX.toFixed(1)} → y={focusPoint?.rawY.toFixed(2)} {props.outputUnit || ''}
          </span>
        </div>
      </div>

      {props.formulaDisplay && (
        <div className="px-3.5 py-2.5 rounded-lg bg-[#0D1520] text-[#FFFFFF] text-sm text-center overflow-x-auto">
          <MathText text={props.formulaDisplay} formulaBlock />
        </div>
      )}

      {/* Labeled X & Y Axis SVG Graph */}
      <div className="rounded-xl border border-[#C9D3E0] bg-white p-3">
        <svg viewBox="0 0 340 162" className="w-full h-40 overflow-visible">
          <line x1="44" y1="14" x2="312" y2="14" stroke="#E2E8F0" strokeWidth="1" />
          <line x1="44" y1="67" x2="312" y2="67" stroke="#E2E8F0" strokeWidth="1" strokeDasharray="3 3" />
          <line x1="44" y1="120" x2="312" y2="120" stroke="#0D1520" strokeWidth="1.2" />

          <line x1="44" y1="14" x2="44" y2="120" stroke="#0D1520" strokeWidth="1.2" />
          <line x1="178" y1="14" x2="178" y2="120" stroke="#E2E8F0" strokeWidth="1" strokeDasharray="3 3" />
          <line x1="312" y1="14" x2="312" y2="120" stroke="#E2E8F0" strokeWidth="1" />

          <text x="40" y="18" textAnchor="end" fontSize="8.5" fill="#334155" fontFamily="JetBrains Mono, monospace">
            {yMaxLabel}
          </text>
          <text x="40" y="70" textAnchor="end" fontSize="8.5" fill="#334155" fontFamily="JetBrains Mono, monospace">
            {yMidLabel}
          </text>
          <text x="40" y="122" textAnchor="end" fontSize="8.5" fill="#334155" fontFamily="JetBrains Mono, monospace">
            {yMinLabel}
          </text>

          <text
            x="11"
            y="67"
            textAnchor="middle"
            fontSize="9"
            fontWeight="700"
            fill="#0D1520"
            fontFamily="DM Sans, sans-serif"
            transform="rotate(-90 11 67)"
          >
            {yLabel.length > 18 ? yLabel.slice(0, 17) + '…' : yLabel}
          </text>

          <text x="44" y="133" textAnchor="middle" fontSize="8.5" fill="#334155" fontFamily="JetBrains Mono, monospace">
            {xMin}
          </text>
          <text x="178" y="133" textAnchor="middle" fontSize="8.5" fill="#334155" fontFamily="JetBrains Mono, monospace">
            {((xMin + xMax) / 2).toFixed(1)}
          </text>
          <text x="312" y="133" textAnchor="middle" fontSize="8.5" fill="#334155" fontFamily="JetBrains Mono, monospace">
            {xMax.toFixed(1)}
          </text>

          <text
            x="178"
            y="150"
            textAnchor="middle"
            fontSize="9.5"
            fontWeight="700"
            fill="#0D1520"
            fontFamily="DM Sans, sans-serif"
          >
            {xLabel} {props.xUnit ? `(${props.xUnit})` : ''}
          </text>

          <polygon points={areaPoints} fill="#5298FF" fillOpacity="0.16" />
          <polyline fill="none" stroke="#FF5D22" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" points={linePoints} />

          {focusPoint && (
            <>
              <line x1={focusPoint.x} y1={focusPoint.y} x2={focusPoint.x} y2="120" stroke="#0D1520" strokeOpacity="0.3" strokeDasharray="2 2" />
              <circle cx={focusPoint.x} cy={focusPoint.y} r="4.5" fill="#FF5D22" stroke="#FFFFFF" strokeWidth="2" />
            </>
          )}
        </svg>
      </div>

      {/* Sliders */}
      <div className="rounded-xl bg-white border border-[#C9D3E0] p-3.5 space-y-2.5">
        {sliders.map((s) => {
          const val = values[s.key] ?? s.defaultValue ?? s.min;
          return (
            <div key={s.key}>
              <div className="flex justify-between text-xs mb-1">
                <span className="font-semibold text-[#0D1520]">{s.label}</span>
                <span className="font-mono text-[11px] font-semibold text-[#0D1520] bg-[#E7F0FF] px-2 py-0.5 rounded-md">
                  {val} {s.unit || ''}
                </span>
              </div>
              <input
                type="range"
                min={s.min}
                max={s.max}
                step={s.step || 0.1}
                value={val}
                onChange={(e) => {
                  const next = Number(e.target.value);
                  setValues((prev) => ({ ...prev, [s.key]: next }));
                }}
                onMouseUp={() =>
                  sendAction({
                    name: 'formula_param_change',
                    context: [{ key: s.key, value: { literalNumber: val } }],
                  })
                }
                className="w-full accent-[#0D1520] cursor-pointer"
              />
            </div>
          );
        })}
      </div>

      {props.expressionHint && (
        <p className="text-xs text-[#334155] leading-relaxed">
          <MathText text={props.expressionHint} />
        </p>
      )}
    </div>
  );
};

const QuizCardComponent: React.FC<A2UIComponentProps<any>> = ({ node, surfaceId }) => {
  const { sendAction } = useA2UIComponent(node, surfaceId);
  const props = node?.properties || {};
  const options: Array<{ id: string; text: string }> = Array.isArray(props.options) ? props.options : [];
  const [picked, setPicked] = useState<string | null>(null);
  const [showHint, setShowHint] = useState(false);

  const isCorrect = picked && picked === props.correctId;
  const letters = ['A', 'B', 'C', 'D', 'E'];

  return (
    <div className="rounded-xl bg-white border border-[#C9D3E0] p-4 sm:p-5 space-y-3.5">
      <div className="flex items-center justify-between">
        <span className="px-2.5 py-0.5 rounded-full bg-[#E7F0FF] border border-[#5298FF] font-mono text-[10px] font-bold uppercase tracking-wider text-[#0D1520]">
          Quick Check
        </span>
        {props.hint && (
          <button
            type="button"
            onClick={() => setShowHint((v) => !v)}
            className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-[#0D1520] hover:text-[#5298FF] cursor-pointer"
          >
            <HelpCircle className="w-3.5 h-3.5" /> {showHint ? 'Hide Hint' : 'Hint'}
          </button>
        )}
      </div>

      <p className="font-display text-[15px] font-semibold text-[#0D1520] leading-snug">
        <MathText text={props.question} />
      </p>

      {showHint && props.hint && (
        <div className="p-3 rounded-lg bg-[#FEF3C7]/60 border border-[#D97706] text-xs text-[#0D1520]">
          <strong>Hint:</strong> <MathText text={props.hint} />
        </div>
      )}

      <div className="space-y-2">
        {options.map((opt, idx) => {
          const selected = picked === opt.id;
          const correct = opt.id === props.correctId;
          let cls = 'bg-[#F7F7F5] border-[#C9D3E0] text-[#0D1520] hover:border-[#0D1520]';
          if (picked) {
            if (correct) cls = 'bg-[#DCFCE7] border-[#16A34A] text-[#0D1520]';
            else if (selected) cls = 'bg-[#FFF0EB] border-[#FF5D22] text-[#0D1520]';
          }
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                setPicked(opt.id);
                sendAction({
                  name: 'quiz_answer',
                  context: [
                    { key: 'picked', value: { literalString: opt.id } },
                    { key: 'isCorrect', value: { literalBoolean: opt.id === props.correctId } },
                  ],
                });
              }}
              className={`w-full text-left px-3.5 py-2.5 rounded-lg border text-[13px] transition-all flex items-center justify-between gap-2.5 cursor-pointer ${cls}`}
            >
              <div className="flex items-center gap-2.5">
                <span className="w-6 h-6 rounded-full bg-white border border-[#0D1520] font-mono text-[11px] font-bold text-[#0D1520] flex items-center justify-center shrink-0">
                  {letters[idx] || idx + 1}
                </span>
                <span>
                  <MathText text={opt.text} />
                </span>
              </div>
              {picked && correct && <CheckCircle2 className="w-4 h-4 text-[#16A34A] shrink-0" />}
            </button>
          );
        })}
      </div>

      {picked && props.explanation && (
        <div
          className={`p-3.5 rounded-lg text-xs leading-relaxed border text-[#0D1520] ${
            isCorrect ? 'bg-[#DCFCE7]/60 border-[#16A34A]' : 'bg-[#F7F7F5] border-[#C9D3E0]'
          }`}
        >
          <strong className="font-mono uppercase text-[10px] mr-1.5">
            {isCorrect ? 'Correct:' : 'Why:'}
          </strong>
          <MathText text={props.explanation} />
        </div>
      )}
    </div>
  );
};

const ComparisonTableComponent: React.FC<A2UIComponentProps<any>> = ({ node }) => {
  const props = node?.properties || {};
  const headers: string[] = Array.isArray(props.headers) ? props.headers : [];
  const rows: Array<{ aspect: string; values: string[] }> = Array.isArray(props.rows) ? props.rows : [];

  return (
    <div className="rounded-xl border border-[#C9D3E0] bg-white overflow-x-auto">
      <table className="w-full text-left border-collapse text-xs">
        <thead>
          <tr className="bg-[#F7F7F5] border-b border-[#C9D3E0]">
            <th className="p-3 font-mono text-[10px] font-bold uppercase tracking-wider text-[#334155]">Aspect</th>
            {headers.map((h, i) => (
              <th key={i} className="p-3 font-display text-xs font-bold uppercase tracking-wide text-[#0D1520]">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, ri) => (
            <tr key={ri} className="border-b border-[#E2E8F0] last:border-b-0">
              <td className="p-3 font-bold text-[#0D1520] bg-[#F7F7F5]">
                <MathText text={r.aspect} />
              </td>
              {(r.values || []).map((v, vi) => (
                <td key={vi} className="p-3 text-[#1E293B] leading-relaxed">
                  <MathText text={v} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

const VideoTimelineComponent: React.FC<A2UIComponentProps<any>> = ({ node, surfaceId }) => {
  const { sendAction } = useA2UIComponent(node, surfaceId);
  const chapters: Array<{ timestamp: string; seconds: number; title: string; summary: string }> =
    Array.isArray(node?.properties?.chapters) ? node.properties.chapters : [];

  return (
    <div className="space-y-2">
      {chapters.map((ch, idx) => (
        <button
          key={idx}
          type="button"
          onClick={() =>
            sendAction({
              name: 'seek_youtube',
              context: [
                { key: 'seconds', value: { literalNumber: ch.seconds } },
                { key: 'title', value: { literalString: ch.title } },
              ],
            })
          }
          className="w-full text-left rounded-xl bg-white hover:bg-[#F7F7F5] border border-[#C9D3E0] hover:border-[#0D1520] p-3.5 transition-all flex items-start gap-3 cursor-pointer"
        >
          <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#0D1520] text-[#FFFFFF] font-mono text-[11px] font-semibold shrink-0">
            <Play className="w-2.5 h-2.5 fill-current text-[#5298FF]" /> {ch.timestamp}
          </span>
          <div className="min-w-0">
            <div className="font-display text-xs font-bold uppercase tracking-wide text-[#0D1520]">
              {ch.title}
            </div>
            <p className="text-xs text-[#334155] leading-relaxed mt-0.5">{ch.summary}</p>
          </div>
        </button>
      ))}
    </div>
  );
};

export function ensureA2UICatalog() {
  if (catalogInitialized) return;
  catalogInitialized = true;
  initializeDefaultCatalog();
  const registry = ComponentRegistry.getInstance();
  registry.register('CalloutCard', { component: CalloutCardComponent });
  registry.register('AnimatedSvgDiagram', { component: AnimatedSvgDiagramComponent });
  registry.register('InteractiveStepper', { component: InteractiveStepperComponent });
  registry.register('ConceptNodeGraph', { component: ConceptNodeGraphComponent });
  registry.register('FormulaLab', { component: FormulaLabComponent });
  registry.register('QuizCard', { component: QuizCardComponent });
  registry.register('ComparisonTable', { component: ComparisonTableComponent });
  registry.register('VideoTimeline', { component: VideoTimelineComponent });
}

function toV08ComponentInstances(surface: A2UISurfaceData): ComponentInstance[] {
  return Object.values(surface.components).map((comp) => {
    const rawProps = { ...(comp.props || {}) };

    if (comp.component === 'Column' || comp.component === 'Row') {
      const childrenIds = Array.isArray(comp.children) ? comp.children : [];
      return {
        id: comp.id,
        component: {
          [comp.component]: {
            children: { explicitList: childrenIds },
            alignment: rawProps.align || 'stretch',
          },
        },
      };
    }

    if (comp.component === 'Text') {
      const textVal = typeof rawProps.text === 'string' ? rawProps.text : JSON.stringify(rawProps.text || '');
      return {
        id: comp.id,
        component: {
          Text: {
            text: { literalString: textVal },
            usageHint: rawProps.variant === 'title' ? 'h3' : rawProps.variant === 'subtitle' ? 'h4' : 'body',
          },
        },
      };
    }

    return {
      id: comp.id,
      component: {
        [comp.component]: rawProps,
      },
    };
  });
}

export const A2UIArtifactRenderer: React.FC<{
  surface: A2UISurfaceData;
  controlState?: ArtifactControlState;
  onUserInteract?: (action: A2UIActionEvent) => void;
  onDismiss?: () => void;
  onDelete?: () => void;
  minimized?: boolean;
  onToggleMinimize?: () => void;
  dockSide?: 'left' | 'right';
  onToggleSide?: () => void;
  onHeaderPointerDown?: (e: React.PointerEvent<HTMLDivElement>) => void;
}> = ({
  surface,
  controlState,
  onUserInteract,
  onDismiss,
  onDelete,
  minimized = false,
  onToggleMinimize,
  dockSide,
  onToggleSide,
  onHeaderPointerDown,
}) => {
  ensureA2UICatalog();
  const [expanded, setExpanded] = useState(false);

  const instances = useMemo(() => toV08ComponentInstances(surface), [surface]);

  if (minimized && !expanded) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-lg border border-[#0D1520] bg-[#FFFFFF] px-3 py-2 shadow-[2px_2px_0px_#0D1520]">
        <div
          onPointerDown={onHeaderPointerDown}
          className={`flex items-center gap-2 min-w-0 flex-1 ${
            onHeaderPointerDown ? 'cursor-grab active:cursor-grabbing select-none' : ''
          }`}
        >
          {onHeaderPointerDown && <GripHorizontal className="w-3.5 h-3.5 text-[#334155] shrink-0" />}
          <span className="font-display text-xs font-bold uppercase tracking-tight text-[#0D1520] truncate">
            {surface.title}
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {onToggleSide && (
            <button
              type="button"
              onClick={onToggleSide}
              title={dockSide === 'left' ? 'Move to right side' : 'Move to left side'}
              className="p-1 rounded border border-[#C9D3E0] bg-[#F7F7F5] hover:border-[#0D1520] text-[#0D1520] cursor-pointer"
            >
              <ArrowLeftRight className="w-3 h-3" />
            </button>
          )}
          {onToggleMinimize && (
            <button
              type="button"
              onClick={onToggleMinimize}
              title="Restore visual"
              className="p-1 rounded border border-[#0D1520] bg-[#5298FF] text-[#0D1520] hover:bg-[#3B82F6] hover:text-white cursor-pointer"
            >
              <Maximize2 className="w-3 h-3" />
            </button>
          )}
          {onDelete && (
            <button
              type="button"
              onClick={onDelete}
              title="Delete visual"
              className="p-1 rounded border border-[#C9D3E0] bg-[#F7F7F5] hover:border-[#FF5D22] hover:text-[#FF5D22] text-[#334155] cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>
    );
  }

  const cardBody = (
    <ArtifactControlContext.Provider value={controlState}>
      <div className="rounded-xl border border-[#0D1520] bg-[#FFFFFF] p-4 sm:p-5 shadow-[0_6px_20px_rgba(13,21,32,0.12)]">
        <div className="flex items-start justify-between gap-2 pb-3 mb-3.5 border-b border-[#E2E8F0]">
          <div
            onPointerDown={!expanded ? onHeaderPointerDown : undefined}
            className={`min-w-0 flex-1 ${
              !expanded && onHeaderPointerDown ? 'cursor-grab active:cursor-grabbing select-none' : ''
            }`}
          >
            <div className="flex items-center gap-1.5 flex-wrap mb-1">
              {!expanded && onHeaderPointerDown && (
                <GripHorizontal className="w-3.5 h-3.5 text-[#334155] shrink-0" />
              )}
              {surface.topicTag && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#0D1520] font-mono text-[10px] font-semibold uppercase tracking-wider text-[#FFFFFF]">
                  {surface.topicTag}
                </span>
              )}
            </div>
            <h3 className="font-display text-sm sm:text-base font-bold uppercase tracking-tight text-[#0D1520]">
              <MathText text={surface.title} />
            </h3>
            {surface.subtitle && (
              <p className="text-xs text-[#334155] mt-0.5 leading-relaxed">
                <MathText text={surface.subtitle} />
              </p>
            )}
          </div>
          {(onDelete || onDismiss) && (
            <button
              type="button"
              onClick={onDelete || onDismiss}
              title="Remove artifact"
              className="p-1.5 rounded-md text-[#334155] hover:bg-[#FFF0EB] hover:text-[#FF5D22] transition-colors cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <A2UIViewer
          root={surface.rootId || 'root'}
          components={instances}
          data={surface.dataModel || {}}
          onAction={onUserInteract}
          className="space-y-3.5"
        />
      </div>
    </ArtifactControlContext.Provider>
  );

  if (expanded) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0D1520]/50 backdrop-blur-[2px] p-4 sm:p-8">
        <div className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-xl shadow-2xl">
          {cardBody}
        </div>
      </div>
    );
  }

  return cardBody;
};
