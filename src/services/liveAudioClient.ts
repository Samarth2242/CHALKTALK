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

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}/ws/live`;
    const ws = new WebSocket(wsUrl);
    this.ws = ws;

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
        msg = JSON.parse(event.data);
      } catch {
        return;
      }

      if (msg.type === 'ready') {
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
      this.events.onStatus('error', 'WebSocket connection error');
    };

    ws.onclose = () => {
      this.stopMic();
      this.events.onStatus('disconnected');
    };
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
          this.ws.send(JSON.stringify({ type: 'audio_end' }));
        }

        const pcm16 = downsampleTo16k(floatData, this.inputCtx!.sampleRate);
        const base64 = arrayBufferToBase64(pcm16.buffer as ArrayBuffer);
        this.ws.send(JSON.stringify({ type: 'audio', data: base64 }));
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
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({ type: 'text', text: combined }));
      }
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
      this.ws.send(JSON.stringify({ type: 'audio_end' }));
    }
  }

  sendScreenFrame(dataUrl: string) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const base64 = dataUrl.replace(/^data:image\/\w+;base64,/, '');
    this.ws.send(JSON.stringify({ type: 'frame', data: base64 }));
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
    this.ws.send(JSON.stringify({ type: 'text', text }));
  }

  sendContextUpdate(payload: {
    contextText?: string;
    images?: Array<{ title: string; dataUrl: string }>;
  }) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(
      JSON.stringify({
        type: 'context_update',
        contextText: payload.contextText,
        images: payload.images,
      })
    );
  }

  disconnect() {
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
