import { YoutubeTranscript } from 'youtube-transcript';
import { GoogleGenAI } from '@google/genai';

export function extractYouTubeVideoId(inputUrl: string): string | null {
  try {
    const trimmed = inputUrl.trim();
    if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;
    const url = new URL(trimmed);
    if (url.hostname.includes('youtu.be')) {
      const id = url.pathname.replace('/', '').split('/')[0];
      return id || null;
    }
    if (url.hostname.includes('youtube.com')) {
      const v = url.searchParams.get('v');
      if (v) return v;
      const parts = url.pathname.split('/').filter(Boolean);
      const idx = parts.findIndex((p) => p === 'embed' || p === 'shorts' || p === 'live');
      if (idx !== -1 && parts[idx + 1]) return parts[idx + 1];
    }
    return null;
  } catch {
    return null;
  }
}

export interface YouTubeChapter {
  timestamp: string;
  seconds: number;
  title: string;
  summary: string;
}

export interface YouTubeIngestResult {
  videoId: string;
  canonicalUrl: string;
  title: string;
  author: string;
  thumbnailUrl: string;
  transcript: { text: string; offset: number; duration: number }[];
  transcriptText: string;
  chapters: YouTubeChapter[];
  overview: string;
}

function parseTimestampToSeconds(ts: string): number {
  const parts = ts.trim().split(':').map((n) => Number(n));
  if (parts.some((n) => Number.isNaN(n))) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

export async function exploreYouTubeChapters(options: {
  videoId: string;
  title: string;
  startSeconds?: number;
  endSeconds?: number;
  geminiApiKey?: string;
  geminiFlashModel?: string;
}): Promise<{ overview: string; chapters: YouTubeChapter[]; modelUsed: string }> {
  const apiKey = options.geminiApiKey || process.env.GEMINI_API_KEY || '';
  if (!apiKey) {
    return { overview: '', chapters: [], modelUsed: 'none' };
  }

  const canonicalUrl = `https://www.youtube.com/watch?v=${options.videoId}`;
  const start = Math.max(0, Math.floor(options.startSeconds ?? 0));
  const end = Math.max(start + 120, Math.floor(options.endSeconds ?? start + 480));

  const ai = new GoogleGenAI({ apiKey, apiVersion: 'v1beta' });
  const requested = options.geminiFlashModel || process.env.GEMINI_FLASH_MODEL || 'gemini-3.8-flash';
  const candidates = [
    requested,
    ...['gemini-3-flash-preview', 'gemini-flash-lite-latest', 'gemini-3.8-flash'].filter((m) => m !== requested),
  ];

  const prompt = `Watch and listen to this YouTube video ("${options.title}") from ${start}s to ${end}s.
Return valid JSON ONLY (no markdown fences) with:
{
  "overview": "2-sentence crisp summary of what the video teaches and shows visually.",
  "chapters": [
    {
      "timestamp": "MM:SS",
      "seconds": 45,
      "title": "Short 3-5 word chapter title",
      "summary": "1 concise sentence describing what is explained or drawn on screen here."
    }
  ]
}
Include 4 to 6 key visual chapters evenly spread across the video.`;

  for (const model of candidates) {
    const timeoutMs = model === 'gemini-3.5-flash' ? 5000 : 14000;
    try {
      const response: any = await Promise.race([
        ai.models.generateContent({
          model,
          contents: [
            {
              role: 'user',
              parts: [
                {
                  fileData: { fileUri: canonicalUrl },
                  videoMetadata: { startOffset: `${start}s`, endOffset: `${end}s`, fps: 0.35 },
                } as any,
                { text: prompt },
              ],
            },
          ],
          config: {
            temperature: 0.2,
            responseMimeType: 'application/json',
          },
        }),
        new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), timeoutMs)),
      ]);

      const raw = (response.text || '{}').replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
      const parsed = JSON.parse(raw);
      const chapters: YouTubeChapter[] = Array.isArray(parsed.chapters)
        ? parsed.chapters.map((c: any) => {
            const ts = typeof c.timestamp === 'string' ? c.timestamp : '00:00';
            const secs = typeof c.seconds === 'number' ? Math.max(0, Math.round(c.seconds)) : parseTimestampToSeconds(ts);
            return {
              timestamp: ts,
              seconds: secs,
              title: String(c.title || 'Key Moment'),
              summary: String(c.summary || ''),
            };
          })
        : [];
      return {
        overview: String(parsed.overview || ''),
        chapters,
        modelUsed: model,
      };
    } catch {
      continue;
    }
  }

  return { overview: '', chapters: [], modelUsed: 'fallback' };
}

export async function ingestYouTubeVideo(
  url: string,
  options?: { geminiApiKey?: string; geminiFlashModel?: string }
): Promise<YouTubeIngestResult> {
  const videoId = extractYouTubeVideoId(url);
  if (!videoId) {
    throw new Error('Could not parse a valid YouTube video ID from that link.');
  }

  const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;
  let title = `YouTube Lecture (${videoId})`;
  let author = 'YouTube';
  let thumbnailUrl = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

  try {
    const oembedRes = await fetch(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`,
      { signal: AbortSignal.timeout(5000) }
    );
    if (oembedRes.ok) {
      const meta: any = await oembedRes.json();
      if (meta.title) title = meta.title;
      if (meta.author_name) author = meta.author_name;
      if (meta.thumbnail_url) thumbnailUrl = meta.thumbnail_url;
    }
  } catch {
    // Non-fatal metadata fallback
  }

  let transcript: { text: string; offset: number; duration: number }[] = [];
  try {
    const raw = await YoutubeTranscript.fetchTranscript(videoId);
    transcript = raw.map((item) => ({
      text: item.text.replace(/\s+/g, ' ').trim(),
      offset: Math.round(item.offset),
      duration: Math.round(item.duration),
    }));
  } catch {
    transcript = [];
  }

  const transcriptText = transcript
    .slice(0, 180)
    .map((t) => {
      const secs = Math.floor(t.offset / 1000);
      const mm = String(Math.floor(secs / 60)).padStart(2, '0');
      const ss = String(secs % 60).padStart(2, '0');
      return `[${mm}:${ss}] ${t.text}`;
    })
    .join('\n');

  // Visually & aurally explore the video using Gemini multimodal video understanding
  const explored = await exploreYouTubeChapters({
    videoId,
    title,
    startSeconds: 0,
    endSeconds: 480,
    geminiApiKey: options?.geminiApiKey,
    geminiFlashModel: options?.geminiFlashModel,
  });

  const combinedContext = [
    explored.overview ? `Video Overview: ${explored.overview}` : '',
    explored.chapters.length > 0
      ? `Visual Chapters:\n${explored.chapters.map((c) => `[${c.timestamp}] ${c.title}: ${c.summary}`).join('\n')}`
      : '',
    transcriptText ? `Transcript:\n${transcriptText}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  return {
    videoId,
    canonicalUrl,
    title,
    author,
    thumbnailUrl,
    transcript,
    transcriptText: combinedContext,
    chapters: explored.chapters,
    overview: explored.overview,
  };
}
