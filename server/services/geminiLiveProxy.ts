import { WebSocket, WebSocketServer } from 'ws';
import type { Server } from 'http';
import { buildLiveSetupFrame, type LiveSetupOptions } from './liveSetup';

export { buildLiveSetupFrame, type LiveSetupOptions };

type ClientInitMessage = LiveSetupOptions & { type: 'init' };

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
            const setupFrame = buildLiveSetupFrame(initMsg, modelToUse);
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
