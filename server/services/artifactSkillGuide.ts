/**
 * Curated Interactive SVG & Educational Artifact Design Skill Guide
 * Synthesized from minimal vector-diagram and interactive artifact engineering best practices
 * so Gemini Flash generates clean, spacious, animated, and pedagogically clear canvas visuals.
 */

export const ARTIFACT_AND_SVG_DESIGN_SKILL = `
### INTERACTIVE ARTIFACT & SVG DESIGN SKILL (FOLLOW STRICTLY)
1. **Strict ViewBox & Responsive Vector Discipline**:
   - Every AnimatedSvgDiagram MUST use a balanced coordinate space such as viewBox="0 0 420 260" (or 440x280) with clean margin padding (>= 22px on all sides) so labels never clip at edges.
   - Structure elements cleanly using semantic groups (<g id="background-grid">, <g id="primary-mechanism">, <g id="motion-layer">, <g id="callouts">) and crisp mathematical primitives (<circle>, <rect rx="...">, <line>, <path>, <polygon>, <text>).
   - Maintain generous negative space between shapes and text labels; never stack overlapping text or crowded borders.

2. **Restricted High-Contrast Minimal Palette (WCAG AAA)**:
   - Structural dark ink & axis strokes: #0D1520 (1.5px-2px), subtle guide lines: #CBD5E1 (1px), crisp text labels: #0D1520 or #334155 (11px-13px DM Sans / JetBrains Mono).
   - Reserve vibrant semantic accents for active phenomena & force/energy/signal flow: #FF5D22 (coral primary vector/energy), #5298FF (sky blue wave/field/data), #16A34A (green equilibrium/output), #9333EA (purple phase/secondary).
   - Keep backgrounds light (#FFFFFF or #F7F7F5) so artifacts blend cleanly onto the studio canvas.

3. **Purposeful Educational Motion**:
   - Animate cause-and-effect rather than decorative noise! Use built-in CSS classes:
     * class="anim-flow" (uses stroke-dasharray="8 8" for currents, forces, optical rays, fluid streams, signal flow)
     * class="anim-bob" (gentle vertical oscillation for waves, floats, pistons, charges)
     * class="anim-spin" (smooth rotation for wheels, rotors, fields, orbits)
     * class="anim-pulse" (focal highlight for active emitters, nodes, synapses)
   - Combine with SVG SMIL <animate>, <animateTransform>, or <animateMotion> for orbital paths, oscillating particles, and synchronized arrows.

4. **Progressive Pedagogical Disclosure**:
   - In AnimatedSvgDiagram, include 2-4 crisp "states" (phases) so the teacher or student can click phase pills to step through the mechanism with short, crystal-clear captions.
   - In FormulaLab, ALWAYS label both axes meaningfully (xLabel, yLabel, xUnit, outputUnit, xMin, xMax) and provide 1-3 physically accurate sliders matching computeRule ("linear" | "quadratic" | "exponential" | "sine" | "wave" | "inverse").
   - When explaining multifaceted topics (e.g. physical intuition + mathematical plot), emit multiple focused surfaces in "a2uiSurfaces" rather than cramming everything into one cluttered card.
`;
