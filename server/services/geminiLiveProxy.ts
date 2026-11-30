import { WebSocket, WebSocketServer } from 'ws';
import type { Server } from 'http';

interface ClientInitMessage {
  type: 'init';
  apiKey?: string;
  model?: string;
  documentTitle?: string;
  documentKind?: string;
  documentExcerpt?: string;
  allDocumentsContext?: string;
  uploadedImages?: Array<{ title: string; dataUrl: string }>;
  youtubeUrl?: string;
}

export function attachGeminiLiveProxy(server: Server) {
  const wss = new WebSocketServer({ server, path: '/ws/live' });

  wss.on('connection', (clientWs) => {
    let upstreamWs: WebSocket | null = null;
    let isClosed = false;

    const sendToClient = (payload: Record<string, unknown>) => {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    const closeAll = () => {
      if (isClosed) return;
      isClosed = true;
      if (upstreamWs && upstreamWs.readyState === WebSocket.OPEN) {
        upstreamWs.close();
      }
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.close();
      }
    };

    clientWs.on('message', (raw) => {
      let msg: any;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }

      if (msg.type === 'init') {
        const initMsg = msg as ClientInitMessage;
        const apiKey = initMsg.apiKey || process.env.GEMINI_API_KEY || '';
        const requestedModel = initMsg.model || process.env.GEMINI_LIVE_MODEL || 'gemini-3.8-live';

        if (!apiKey) {
          sendToClient({
            type: 'error',
            code: 'MISSING_GEMINI_KEY',
            message: 'No Gemini AI Studio API key configured. Add GEMINI_API_KEY in .env or open Settings.',
          });
          return;
        }

        const connectUpstream = (modelToUse: string, allowFallback: boolean) => {
          console.log(`[Live] opening upstream session with model=${modelToUse}`);
          let gotSetupComplete = false;
          const wsUrl = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(apiKey)}`;
          const ws = new WebSocket(wsUrl);
          upstreamWs = ws;

          ws.on('open', () => {
            const rawContext = initMsg.allDocumentsContext || initMsg.documentExcerpt || '';
            const contextSnippet = rawContext
              ? `\nALL UPLOADED DOCUMENTS & SOURCES:\n${rawContext.slice(0, 24000)}`
              : '';
            const ytSnippet = initMsg.youtubeUrl
              ? `\nActive YouTube lecture URL: ${initMsg.youtubeUrl}. Use "seek_youtube_video" whenever you want to jump the student's player to a specific timestamp while explaining!`
              : '';

            const setupFrame = {
              setup: {
                model: `models/${modelToUse}`,
                generationConfig: {
                  responseModalities: ['AUDIO'],
                  speechConfig: {
                    voiceConfig: {
                      prebuiltVoiceConfig: {
                        voiceName: 'Aoede',
                      },
                    },
                  },
                },
                inputAudioTranscription: {},
                outputAudioTranscription: {},
                systemInstruction: {
                  parts: [
                    {
                      text: `You are an inspiring, patient, human-like teacher conducting a live 1-on-1 study session on a shared canvas.
You receive live screen frames showing the student's document (${initMsg.documentTitle || 'Whiteboard'}, mode: ${initMsg.documentKind || 'whiteboard'}) along with any highlights or drawings the student makes in real time.
Speak naturally, clearly, and concisely—pause and check for understanding like a real mentor.

COORDINATE GUIDE & HUMAN-LIKE START-TO-END INK DRAWING:
Use normalized coordinates (0.05 to 0.95) matching the exact location in the live screen frames (top-left=0.15,0.15; center=0.50,0.50; bottom-right=0.85,0.85).
- Think like a human hand holding a pen (computer-use cursor path): move to an explicit "startPoint" {x, y}, trace smoothly through "waypoints" (or ordered "points" from start to end), and finish at "endPoint" {x, y}!
- For curves, orbits, circles, sine waves, or brackets: trace 8-20 ordered points along the continuous curve from start to finish (for a circle, trace around the perimeter returning cleanly to the start point).
- For underlining or arrows: start at the exact left/tail position ("startPoint") and drag smoothly to the exact target/tip ("endPoint").
- You can draw directly onto/over both the student's existing drawing AND any artifact on the canvas! NEVER spam stacked boxes or duplicate overlapping labels.

ARTIFACTS & LIVE CONTROL:
- For greetings, quick factual answers, or casual chat, ONLY speak naturally (and optionally use "draw_on_screen" with clean ink or "seek_youtube_video")—do NOT generate an artifact.
- Whenever a topic involves a mechanism, process, wave/physics/math relationship, comparison, or visual concept where seeing an animated diagram or labeled graph helps the student understand—EVEN IF the student did not explicitly ask for a visual—proactively call "create_interactive_artifact" (you can add MORE than one artifact onto the same canvas when multiple visuals help!).
- Once artifact(s) are on the canvas, use "control_canvas_artifact" (passing surfaceId when multiple are open) to walk through steps, adjust sliders, switch phases, or play/pause animation while you explain!
- WHOLE SCREEN & ORCHESTRATOR CONTROL: You have full awareness of all open sources, drawings, pen color, tools, tabs, and artifacts in the studio.
  * Use "draw_on_screen" (optionally setting replaceExisting=true to clear the student's sketch first and replace it with your own clean ink!), "control_pen_and_canvas" (to switch penColor, switch activeTool, clear/remove existing drawings), "manage_canvas_artifacts" (to delete artifacts or clear all), and "switch_workspace_view" (to switch tabs/sources/pages/sidebars).
  * Call "create_interactive_artifact" to hand off complex visual/screen orchestration to the Gemini 3.8 Flash Backend Orchestrator!${ytSnippet}${contextSnippet}`,
                    },
                  ],
                },
                tools: [
                  {
                    functionDeclarations: [
                      {
                        name: 'draw_on_screen',
                        description:
                          'Draw a human-like continuous ink stroke from startPoint through optional waypoints to endPoint (or ordered points[]) directly on the shared canvas or over any artifact.',
                        parameters: {
                          type: 'OBJECT',
                          properties: {
                            tool: {
                              type: 'STRING',
                              enum: ['pen', 'arrow', 'highlighter', 'text'],
                            },
                            color: {
                              type: 'STRING',
                              description: 'Studio ink hex color: #0D1520 (dark ink), #FF5D22 (coral), #5298FF (blue), #4ADE80 (mint), or #C084FC (lavender)',
                            },
                            replaceExisting: {
                              type: 'BOOLEAN',
                              description: 'Set true to remove the student’s existing drawings on the canvas first and replace them cleanly with this new drawing.',
                            },
                            startPoint: {
                              type: 'OBJECT',
                              description: 'Exact starting point {x, y} (0.05..0.95) where the pen touches down',
                              properties: { x: { type: 'NUMBER' }, y: { type: 'NUMBER' } },
                              required: ['x', 'y'],
                            },
                            waypoints: {
                              type: 'ARRAY',
                              description: 'Ordered intermediate curve points {x, y} traced smoothly between startPoint and endPoint',
                              items: {
                                type: 'OBJECT',
                                properties: { x: { type: 'NUMBER' }, y: { type: 'NUMBER' } },
                                required: ['x', 'y'],
                              },
                            },
                            endPoint: {
                              type: 'OBJECT',
                              description: 'Exact ending point {x, y} (0.05..0.95) where the pen finishes/lifts',
                              properties: { x: { type: 'NUMBER' }, y: { type: 'NUMBER' } },
                              required: ['x', 'y'],
                            },
                            points: {
                              type: 'ARRAY',
                              description: 'Alternative ordered array of normalized {x, y} points from start to end (2 to 30 points).',
                              items: {
                                type: 'OBJECT',
                                properties: {
                                  x: { type: 'NUMBER' },
                                  y: { type: 'NUMBER' },
                                },
                                required: ['x', 'y'],
                              },
                            },
                            text: { type: 'STRING', description: 'Short handwritten-style ink note (for tool="text" or small arrow caption)' },
                          },
                          required: ['tool'],
                        },
                      },
                      {
                        name: 'seek_youtube_video',
                        description:
                          'Jump the embedded YouTube lecture player to a specific timestamp (in seconds) while walking the student through the video.',
                        parameters: {
                          type: 'OBJECT',
                          properties: {
                            seconds: { type: 'NUMBER', description: 'Timestamp in seconds from start of video' },
                            reason: { type: 'STRING', description: 'Short label of what happens at this timestamp' },
                          },
                          required: ['seconds'],
                        },
                      },
                      {
                        name: 'create_interactive_artifact',
                        description:
                          'Hand off to the visual generator to create a clean, animated SVG diagram, labeled X/Y graph, or interactive step visual directly on the shared canvas. Call this proactively when a visual will clarify a concept, and skip it for simple greetings or quick chat.',
                        parameters: {
                          type: 'OBJECT',
                          properties: {
                            topic: { type: 'STRING', description: 'Specific concept to visualize clearly for the student' },
                            artifactType: {
                              type: 'STRING',
                              enum: ['animated_svg', 'formula_lab', 'concept_explorer', 'step_stepper', 'interactive_quiz', 'comparison_matrix'],
                            },
                          },
                          required: ['topic', 'artifactType'],
                        },
                      },
                      {
                        name: 'control_canvas_artifact',
                        description:
                          'Control any interactive visual currently on the shared canvas while explaining (advance steps, change a FormulaLab slider value, select a diagram phase/node, or play/pause animation).',
                        parameters: {
                          type: 'OBJECT',
                          properties: {
                            surfaceId: { type: 'STRING', description: 'Optional ID of the specific canvas artifact to control (defaults to latest artifact)' },
                            stepIndex: { type: 'NUMBER', description: '0-based step or diagram phase index to show' },
                            selectedNodeId: { type: 'STRING', description: 'Node id to highlight in a concept map (e.g. n1, n2)' },
                            sliderKey: { type: 'STRING', description: 'Slider parameter key to update in FormulaLab' },
                            sliderValue: { type: 'NUMBER', description: 'New numeric value for that slider' },
                            playing: { type: 'BOOLEAN', description: 'Play or pause the SVG/graph animation' },
                            caption: { type: 'STRING', description: 'Short live teacher caption explaining this state' },
                          },
                        },
                      },
                      {
                        name: 'switch_workspace_view',
                        description:
                          'Switch active tabs, sources, PDF pages, or workspace panes anywhere on the screen when you want to show a document, visual, or tab to the student.',
                        parameters: {
                          type: 'OBJECT',
                          properties: {
                            rightTab: { type: 'STRING', enum: ['dialog', 'artifacts'], description: 'Switch the right pane between Session chat and Visuals gallery' },
                            mobilePane: { type: 'STRING', enum: ['sources', 'board', 'tutor'], description: 'Switch the active mobile pane if on small screens' },
                            sourceId: { type: 'STRING', description: 'Optional ID of an uploaded source/PDF/YouTube/Whiteboard to bring onto the main viewer' },
                            sourceTitle: { type: 'STRING', description: 'Optional title substring of a source to open on the main viewer' },
                            pageNumber: { type: 'NUMBER', description: 'Optional 1-based page number to open if the source is a PDF' },
                            showSurfaceId: { type: 'STRING', description: 'Optional artifact surfaceId to display/focus on the shared canvas' },
                            sourcesCollapsed: { type: 'BOOLEAN', description: 'Collapse or expand the left Sources sidebar' },
                            tutorCollapsed: { type: 'BOOLEAN', description: 'Collapse or expand the right Session/Visuals sidebar' },
                          },
                        },
                      },
                      {
                        name: 'control_pen_and_canvas',
                        description:
                          'Switch the studio pen color, change the active canvas tool, or clear/remove specific drawings on the canvas.',
                        parameters: {
                          type: 'OBJECT',
                          properties: {
                            penColor: {
                              type: 'STRING',
                              enum: ['#0D1520', '#FF5D22', '#5298FF', '#4ADE80', '#C084FC'],
                              description: 'Switch active ink color',
                            },
                            activeTool: {
                              type: 'STRING',
                              enum: ['select', 'hand', 'pen', 'highlighter', 'rect', 'arrow', 'text', 'eraser', 'laser'],
                              description: 'Switch active canvas tool',
                            },
                            clearDrawings: {
                              type: 'BOOLEAN',
                              description: 'Set true to clear all drawings on the current canvas page',
                            },
                            removeAnnotationIds: {
                              type: 'ARRAY',
                              items: { type: 'STRING' },
                              description: 'Specific drawing/annotation IDs to delete from the canvas',
                            },
                          },
                        },
                      },
                      {
                        name: 'manage_canvas_artifacts',
                        description:
                          'Delete a specific artifact or clear all artifacts from the canvas.',
                        parameters: {
                          type: 'OBJECT',
                          properties: {
                            action: { type: 'STRING', enum: ['delete', 'clear_all'] },
                            surfaceId: { type: 'STRING', description: 'ID of the artifact to delete when action="delete"' },
                          },
                          required: ['action'],
                        },
                      },
                    ],
                  },
                ],
              },
            };

            ws.send(JSON.stringify(setupFrame));
          });

          ws.on('message', (upstreamRaw) => {
            let data: any;
            try {
              data = JSON.parse(upstreamRaw.toString());
            } catch {
              return;
            }

            if (data.setupComplete) {
              gotSetupComplete = true;
              if (Array.isArray(initMsg.uploadedImages) && initMsg.uploadedImages.length > 0) {
                const imgParts: Array<any> = [];
                for (const img of initMsg.uploadedImages.slice(0, 5)) {
                  const match = img?.dataUrl?.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
                  if (match) {
                    imgParts.push({ text: `[Uploaded Image Source: "${img.title}"]` });
                    imgParts.push({ inlineData: { mimeType: match[1], data: match[2] } });
                  }
                }
                if (imgParts.length > 0) {
                  ws.send(
                    JSON.stringify({
                      clientContent: {
                        turns: [{ role: 'user', parts: imgParts }],
                        turnComplete: false,
                      },
                    })
                  );
                }
              }
              sendToClient({ type: 'ready', model: modelToUse });
              return;
            }

            if (data.serverContent) {
              const sc = data.serverContent;
              if (sc.interrupted) {
                sendToClient({ type: 'interrupted' });
              }
              if (sc.inputTranscription?.text) {
                sendToClient({ type: 'transcript', role: 'student', text: sc.inputTranscription.text });
              }
              if (sc.outputTranscription?.text) {
                sendToClient({ type: 'transcript', role: 'teacher', text: sc.outputTranscription.text });
              }
              if (sc.modelTurn?.parts) {
                for (const part of sc.modelTurn.parts) {
                  if (part.inlineData?.data) {
                    sendToClient({
                      type: 'audio',
                      data: part.inlineData.data,
                      mimeType: part.inlineData.mimeType || 'audio/pcm;rate=24000',
                    });
                  }
                  if (part.text) {
                    sendToClient({ type: 'text', text: part.text });
                  }
                }
              }
              if (sc.turnComplete) {
                sendToClient({ type: 'turn_complete' });
              }
            }

            if (data.toolCall?.functionCalls) {
              const calls = data.toolCall.functionCalls;
              sendToClient({ type: 'tool_call', calls });

              const functionResponses = calls.map((call: any) => ({
                id: call.id,
                name: call.name,
                response: {
                  result: { ok: true, status: 'rendered_for_student' },
                },
              }));

              ws.send(
                JSON.stringify({
                  toolResponse: { functionResponses },
                })
              );
            }
          });

          ws.on('error', (err) => {
            sendToClient({
              type: 'error',
              code: 'GEMINI_WS_ERROR',
              message: err.message || 'Gemini Live WebSocket error',
            });
          });

          ws.on('close', (code, reason) => {
            const reasonStr = reason?.toString() || 'Upstream session closed';
            if (!gotSetupComplete && allowFallback && modelToUse !== 'gemini-3.8-live') {
              console.warn(`[Live] ${modelToUse} closed (${code}: ${reasonStr}); falling back to gemini-3.8-live`);
              connectUpstream('gemini-3.8-live', false);
              return;
            }
            if (!gotSetupComplete) {
              sendToClient({
                type: 'error',
                code: String(code),
                message: `${modelToUse} closed (${code}): ${reasonStr}`,
              });
            }
            sendToClient({
              type: 'closed',
              code,
              reason: reasonStr,
            });
          });
        };

        connectUpstream(requestedModel, true);
        return;
      }

      if (!upstreamWs || upstreamWs.readyState !== WebSocket.OPEN) {
        return;
      }

      if (msg.type === 'audio' && msg.data) {
        upstreamWs.send(
          JSON.stringify({
            realtimeInput: {
              audio: {
                mimeType: 'audio/pcm;rate=16000',
                data: msg.data,
              },
            },
          })
        );
      } else if (msg.type === 'audio_end') {
        upstreamWs.send(
          JSON.stringify({
            realtimeInput: {
              audioStreamEnd: true,
            },
          })
        );
      } else if (msg.type === 'frame' && msg.data) {
        upstreamWs.send(
          JSON.stringify({
            realtimeInput: {
              video: {
                mimeType: 'image/jpeg',
                data: msg.data,
              },
            },
          })
        );
      } else if (msg.type === 'context_update') {
        const parts: Array<any> = [];
        if (msg.contextText) {
          parts.push({
            text: `[Updated Uploaded Documents Context]\n${String(msg.contextText).slice(0, 16000)}`,
          });
        }
        if (Array.isArray(msg.images)) {
          for (const img of msg.images.slice(0, 4)) {
            const match = img?.dataUrl?.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
            if (match) {
              parts.push({ text: `[Uploaded Image: "${img.title}"]` });
              parts.push({ inlineData: { mimeType: match[1], data: match[2] } });
            }
          }
        }
        if (parts.length > 0) {
          upstreamWs.send(
            JSON.stringify({
              clientContent: {
                turns: [{ role: 'user', parts }],
                turnComplete: false,
              },
            })
          );
        }
      } else if (msg.type === 'text' && msg.text) {
        upstreamWs.send(
          JSON.stringify({
            clientContent: {
              turns: [{ role: 'user', parts: [{ text: msg.text }] }],
              turnComplete: true,
            },
          })
        );
      }
    });

    clientWs.on('close', closeAll);
    clientWs.on('error', closeAll);
  });
}
