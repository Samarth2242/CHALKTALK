export interface LiveClientEvents {
  onStatus: (status: 'connecting' | 'connected' | 'disconnected' | 'error', detail?: string) => void;
  onTranscript: (role: 'student' | 'teacher', text: string) => void;
  onToolCall: (calls: Array<{ id?: string; name: string; args?: Record<string, any> }>) => void;
  onMicLevel?: (level: number) => void;
  onTeacherSpeaking?: (speaking: boolean) => void;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToInt16(base64: string): Int16Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Int16Array(bytes.buffer);
}

function downsampleTo16k(input: Float32Array, inputSampleRate: number): Int16Array {
  if (inputSampleRate === 16000) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) {
      const s = Math.max(-1, Math.min(1, input[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }
  const ratio = inputSampleRate / 16000;
  const newLen = Math.floor(input.length / ratio);
  const out = new Int16Array(newLen);
  for (let i = 0; i < newLen; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let j = start; j < end; j++) sum += input[j];
    const avg = sum / Math.max(1, end - start);
    const s = Math.max(-1, Math.min(1, avg));
    out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return out;
}

export class GeminiLiveClient {
  private ws: WebSocket | null = null;
  private mode: 'proxy' | 'direct' = 'proxy';
  private isDisconnecting = false;
  private micStream: MediaStream | null = null;
  private inputCtx: AudioContext | null = null;
  private processor: ScriptProcessorNode | null = null;
  private silentGain: GainNode | null = null;
  private outputCtx: AudioContext | null = null;
  private nextPlayTime = 0;
  private activeSources: AudioBufferSourceNode[] = [];
  private muted = false;
  private isSpeechActive = false;
  private lastSpeechAt = 0;
  private isServerTurnActive = false;
  private queuedAutoWakeTexts: string[] = [];
  private flushTimer: number | null = null;
  private events: LiveClientEvents;

  constructor(events: LiveClientEvents) {
    this.events = events;
  }

  /**
   * Must be invoked directly from a user click/tap so Chrome/Edge unlocks
   * both AudioContext playback and mic capture immediately.
   */
  async connect(options: {
    apiKey?: string;
    model?: string;
    documentTitle: string;
    documentKind: string;
    documentExcerpt?: string;
    allDocumentsContext?: string;
    uploadedImages?: Array<{ title: string; dataUrl: string }>;
    youtubeUrl?: string;
  }) {
    this.disconnect();
    this.isDisconnecting = false;
    this.events.onStatus('connecting');

    // Unlock output AudioContext synchronously inside user gesture
    try {
      try {
        this.outputCtx = new AudioContext({ sampleRate: 24000 });
      } catch {
        this.outputCtx = new AudioContext();
      }
      if (this.outputCtx.state === 'suspended') {
        await this.outputCtx.resume();
      }
      const silentBuf = this.outputCtx.createBuffer(1, 1, 24000);
      const silentSrc = this.outputCtx.createBufferSource();
      silentSrc.buffer = silentBuf;
      silentSrc.connect(this.outputCtx.destination);
      silentSrc.start();
    } catch (err) {
      console.warn('Could not initialize output AudioContext:', err);
    }

    // Detect serverless hosts (e.g. Vercel) where /ws/live upgrade is unavailable
    let useProxy = true;
    try {
      const ctrl = new AbortController();
      const t = window.setTimeout(() => ctrl.abort(), 1800);
      const healthRes = await fetch('/api/health', { signal: ctrl.signal });
      window.clearTimeout(t);
      if (healthRes.ok) {
        const health = await healthRes.json();
        if (health && health.liveProxyAvailable === false) {
          useProxy = false;
        }
      }
    } catch {
      // ignore probe errors; try proxy first with automatic direct fallback
    }

    if (this.isDisconnecting) return;

    if (!useProxy) {
      await this.connectDirect(options);
      return;
    }

    this.mode = 'proxy';
    let proxyReady = false;
    let fellBackToDirect = false;

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}/ws/live`;
    const ws = new WebSocket(wsUrl);
    this.ws = ws;

    const tryDirectFallback = () => {
      if (proxyReady || fellBackToDirect || this.isDisconnecting) return;
      fellBackToDirect = true;
      try {
        ws.close();
      } catch {
        // ignore
      }
      if (this.ws === ws) this.ws = null;
      void this.connectDirect(options);
    };

    ws.onopen = () => {
      ws.send(
        JSON.stringify({
          type: 'init',
          apiKey: options.apiKey,
          model: options.model,
          documentTitle: options.documentTitle,
          documentKind: options.documentKind,
          documentExcerpt: options.documentExcerpt,
          allDocumentsContext: options.allDocumentsContext,
          uploadedImages: options.uploadedImages,
          youtubeUrl: options.youtubeUrl,
        })
      );
    };

    ws.onmessage = async (event) => {
      let msg: any;
      try {
        const rawText = typeof event.data === 'string' ? event.data : await (event.data as Blob).text();
        msg = JSON.parse(rawText);
      } catch {
        return;
      }

      if (msg.type === 'ready') {
        proxyReady = true;
        this.events.onStatus('connected', msg.model);
        await this.startMic();
        // Trigger a brief spoken greeting so the student immediately hears the teacher
        this.sendTextTurn(
          'Hi! I just joined the live session. Greet me warmly in one short sentence and ask what we should focus on.'
        );
      } else if (msg.type === 'audio' && msg.data) {
        this.isServerTurnActive = true;
        this.playPcm24k(msg.data);
      } else if (msg.type === 'interrupted') {
        this.isServerTurnActive = false;
        this.stopPlayback();
        this.scheduleFlushAutoWake();
      } else if (msg.type === 'turn_complete') {
        this.isServerTurnActive = false;
        this.scheduleFlushAutoWake();
      } else if (msg.type === 'transcript' && msg.text) {
        if ((msg.role || 'teacher') === 'teacher') {
          this.isServerTurnActive = true;
        }
        this.events.onTranscript(msg.role || 'teacher', msg.text);
      } else if (msg.type === 'tool_call' && Array.isArray(msg.calls)) {
        this.events.onToolCall(msg.calls);
      } else if (msg.type === 'error') {
        this.events.onStatus('error', msg.message || 'Live session error');
      } else if (msg.type === 'closed') {
        this.events.onStatus('disconnected', msg.reason);
      }
    };

    ws.onerror = () => {
      if (!proxyReady && !this.isDisconnecting) {
        tryDirectFallback();
        return;
      }
      this.events.onStatus('error', 'WebSocket connection error');
    };

    ws.onclose = () => {
      if (!proxyReady && !fellBackToDirect && !this.isDisconnecting) {
        tryDirectFallback();
        return;
      }
      if (fellBackToDirect) return;
      this.stopMic();
      this.events.onStatus('disconnected');
    };
  }

  private async connectDirect(options: {
    apiKey?: string;
    model?: string;
    documentTitle: string;
    documentKind: string;
    documentExcerpt?: string;
    allDocumentsContext?: string;
    uploadedImages?: Array<{ title: string; dataUrl: string }>;
    youtubeUrl?: string;
  }) {
    this.mode = 'direct';
    let tokenData: any;
    try {
      const res = await fetch('/api/live/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          apiKey: options.apiKey,
          model: options.model,
          documentTitle: options.documentTitle,
          documentKind: options.documentKind,
          documentExcerpt: options.documentExcerpt,
          allDocumentsContext: options.allDocumentsContext,
          youtubeUrl: options.youtubeUrl,
        }),
      });
      tokenData = await res.json();
      if (!res.ok) {
        this.events.onStatus('error', tokenData?.message || 'Could not start live session token');
        return;
      }
    } catch (err: any) {
      this.events.onStatus('error', err?.message || 'Failed to contact /api/live/token');
      return;
    }

    if (this.isDisconnecting) return;

    const directUrl =
      tokenData.directMode === 'ephemeralToken' && tokenData.token
        ? `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContentConstrained?access_token=${encodeURIComponent(tokenData.token)}`
        : options.apiKey
        ? `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(options.apiKey)}`
        : '';

    if (!directUrl) {
      this.events.onStatus('error', 'No Gemini AI Studio key or ephemeral token available for Live WebSocket.');
      return;
    }

    let gotSetupComplete = false;
    const ws = new WebSocket(directUrl);
    this.ws = ws;

    ws.onopen = () => {
      ws.send(JSON.stringify(tokenData.setupFrame));
    };

    ws.onmessage = async (event) => {
      let data: any;
      try {
        const rawText = typeof event.data === 'string' ? event.data : await (event.data as Blob).text();
        data = JSON.parse(rawText);
      } catch {
        return;
      }

      if (data.setupComplete) {
        gotSetupComplete = true;
        if (Array.isArray(options.uploadedImages) && options.uploadedImages.length > 0) {
          const imgParts: Array<any> = [];
          for (const img of options.uploadedImages.slice(0, 5)) {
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
        this.events.onStatus('connected', tokenData.model || options.model);
        await this.startMic();
        this.sendTextTurn(
          'Hi! I just joined the live session. Greet me warmly in one short sentence and ask what we should focus on.'
        );
        return;
      }

      if (data.serverContent) {
        const sc = data.serverContent;
        if (sc.interrupted) {
          this.isServerTurnActive = false;
          this.stopPlayback();
          this.scheduleFlushAutoWake();
        }
        if (sc.inputTranscription?.text) {
          this.events.onTranscript('student', sc.inputTranscription.text);
        }
        if (sc.outputTranscription?.text) {
          this.isServerTurnActive = true;
          this.events.onTranscript('teacher', sc.outputTranscription.text);
        }
        if (sc.modelTurn?.parts) {
          for (const part of sc.modelTurn.parts) {
            if (part.inlineData?.data) {
              this.isServerTurnActive = true;
              this.playPcm24k(part.inlineData.data);
            }
          }
        }
        if (sc.turnComplete) {
          this.isServerTurnActive = false;
          this.scheduleFlushAutoWake();
        }
      }

      if (data.toolCall?.functionCalls) {
        const calls = data.toolCall.functionCalls;
        this.events.onToolCall(calls);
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
    };

    ws.onerror = () => {
      if (!this.isDisconnecting) {
        this.events.onStatus('error', 'Direct Gemini Live WebSocket connection error');
      }
    };

    ws.onclose = (ev) => {
      this.stopMic();
      if (!gotSetupComplete && !this.isDisconnecting) {
        this.events.onStatus('error', ev.reason || `Live session closed (${ev.code})`);
      } else {
        this.events.onStatus('disconnected', ev.reason);
      }
    };
  }

  private sendOutbound(msg:
    | { type: 'audio'; data: string }
    | { type: 'audio_end' }
    | { type: 'frame'; data: string }
    | { type: 'text'; text: string }
    | { type: 'context_update'; contextText?: string; images?: Array<{ title: string; dataUrl: string }> }
  ) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    if (this.mode === 'proxy') {
      this.ws.send(JSON.stringify(msg));
      return;
    }

    if (msg.type === 'audio') {
      this.ws.send(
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
      this.ws.send(
        JSON.stringify({
          realtimeInput: {
            audioStreamEnd: true,
          },
        })
      );
    } else if (msg.type === 'frame') {
      this.ws.send(
        JSON.stringify({
          realtimeInput: {
            video: {
              mimeType: 'image/jpeg',
              data: msg.data,
            },
          },
        })
      );
    } else if (msg.type === 'text') {
      this.ws.send(
        JSON.stringify({
          clientContent: {
            turns: [{ role: 'user', parts: [{ text: msg.text }] }],
            turnComplete: true,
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
        this.ws.send(
          JSON.stringify({
            clientContent: {
              turns: [{ role: 'user', parts }],
              turnComplete: false,
            },
          })
        );
      }
    }
  }

  private async startMic() {
    try {
      this.micStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      this.inputCtx = new AudioContext();
      if (this.inputCtx.state === 'suspended') {
        await this.inputCtx.resume();
      }
      const source = this.inputCtx.createMediaStreamSource(this.micStream);
      this.processor = this.inputCtx.createScriptProcessor(4096, 1, 1);
      this.silentGain = this.inputCtx.createGain();
      this.silentGain.gain.value = 0;

      this.processor.onaudioprocess = (e) => {
        if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
        const floatData = e.inputBuffer.getChannelData(0);

        let sumSq = 0;
        for (let i = 0; i < floatData.length; i += 4) {
          sumSq += floatData[i] * floatData[i];
        }
        const rms = Math.sqrt(sumSq / Math.max(1, floatData.length / 4));
        const normalized = this.muted ? 0 : Math.min(1, rms * 8);
        this.events.onMicLevel?.(normalized);

        if (this.muted) return;

        const now = Date.now();
        if (rms > 0.004) {
          this.isSpeechActive = true;
          this.lastSpeechAt = now;
        } else if (this.isSpeechActive && now - this.lastSpeechAt > 900) {
          this.isSpeechActive = false;
          this.sendOutbound({ type: 'audio_end' });
        }

        const pcm16 = downsampleTo16k(floatData, this.inputCtx!.sampleRate);
        const base64 = arrayBufferToBase64(pcm16.buffer as ArrayBuffer);
        this.sendOutbound({ type: 'audio', data: base64 });
      };

      source.connect(this.processor);
      this.processor.connect(this.silentGain);
      this.silentGain.connect(this.inputCtx.destination);
    } catch (err: any) {
      this.events.onStatus('error', `Mic permission error: ${err?.message || 'denied'}`);
    }
  }

  private playPcm24k(base64Data: string) {
    if (!this.outputCtx) {
      try {
        this.outputCtx = new AudioContext({ sampleRate: 24000 });
      } catch {
        this.outputCtx = new AudioContext();
      }
    }
    if (this.outputCtx.state === 'suspended') {
      void this.outputCtx.resume();
    }
    const pcm = base64ToInt16(base64Data);
    if (pcm.length === 0) return;

    const float32 = new Float32Array(pcm.length);
    for (let i = 0; i < pcm.length; i++) {
      float32[i] = pcm[i] / 32768;
    }

    const audioBuffer = this.outputCtx.createBuffer(1, float32.length, 24000);
    audioBuffer.getChannelData(0).set(float32);

    const src = this.outputCtx.createBufferSource();
    src.buffer = audioBuffer;
    src.connect(this.outputCtx.destination);

    const now = this.outputCtx.currentTime;
    const startAt = Math.max(now + 0.02, this.nextPlayTime);
    src.start(startAt);
    this.nextPlayTime = startAt + audioBuffer.duration;
    this.activeSources.push(src);
    this.events.onTeacherSpeaking?.(true);

    src.onended = () => {
      this.activeSources = this.activeSources.filter((s) => s !== src);
      if (this.activeSources.length === 0) {
        this.events.onTeacherSpeaking?.(false);
        this.scheduleFlushAutoWake();
      }
    };
  }

  private scheduleFlushAutoWake() {
    if (this.flushTimer !== null) {
      window.clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    if (this.queuedAutoWakeTexts.length === 0) return;
    if (this.isServerTurnActive) return;

    const remainingMs = this.outputCtx
      ? Math.max(0, (this.nextPlayTime - this.outputCtx.currentTime) * 1000)
      : 0;
    const delay = remainingMs + 260;

    this.flushTimer = window.setTimeout(() => {
      this.flushTimer = null;
      if (this.isServerTurnActive || this.activeSources.length > 0) {
        this.scheduleFlushAutoWake();
        return;
      }
      if (this.queuedAutoWakeTexts.length === 0) return;
      const combined = this.queuedAutoWakeTexts.splice(0, this.queuedAutoWakeTexts.length).join('\n');
      this.sendOutbound({ type: 'text', text: combined });
    }, delay);
  }

  private stopPlayback() {
    for (const s of this.activeSources) {
      try {
        s.stop();
      } catch {
        // ignore
      }
    }
    this.activeSources = [];
    this.nextPlayTime = 0;
    this.events.onTeacherSpeaking?.(false);
  }

  private stopMic() {
    this.events.onMicLevel?.(0);
    if (this.processor) {
      this.processor.disconnect();
      this.processor = null;
    }
    if (this.silentGain) {
      this.silentGain.disconnect();
      this.silentGain = null;
    }
    if (this.inputCtx) {
      this.inputCtx.close().catch(() => {});
      this.inputCtx = null;
    }
    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => t.stop());
      this.micStream = null;
    }
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    if (muted && this.isSpeechActive && this.ws?.readyState === WebSocket.OPEN) {
      this.isSpeechActive = false;
      this.sendOutbound({ type: 'audio_end' });
    }
  }

  sendScreenFrame(dataUrl: string) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const base64 = dataUrl.replace(/^data:image\/\w+;base64,/, '');
    this.sendOutbound({ type: 'frame', data: base64 });
  }

  sendTextTurn(text: string, options?: { waitForSpeechEnd?: boolean }) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const isBusySpeaking =
      this.isServerTurnActive ||
      this.activeSources.length > 0 ||
      Boolean(this.outputCtx && this.nextPlayTime > this.outputCtx.currentTime + 0.05);

    if (options?.waitForSpeechEnd && isBusySpeaking) {
      this.queuedAutoWakeTexts.push(text);
      this.scheduleFlushAutoWake();
      return;
    }
    this.sendOutbound({ type: 'text', text });
  }

  sendContextUpdate(payload: {
    contextText?: string;
    images?: Array<{ title: string; dataUrl: string }>;
  }) {
    this.sendOutbound({
      type: 'context_update',
      contextText: payload.contextText,
      images: payload.images,
    });
  }

  disconnect() {
    this.isDisconnecting = true;
    if (this.flushTimer !== null) {
      window.clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    this.queuedAutoWakeTexts = [];
    this.isServerTurnActive = false;
    this.stopMic();
    this.stopPlayback();
    if (this.outputCtx) {
      this.outputCtx.close().catch(() => {});
      this.outputCtx = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }
}
