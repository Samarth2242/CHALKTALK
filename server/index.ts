import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { routeWithDecisionModel } from './services/decisionRouter.js';
import { explainWithGeminiFlash } from './services/geminiFlashTutor.js';
import { exploreYouTubeChapters, ingestYouTubeVideo } from './services/youtubeService.js';
import { attachGeminiLiveProxy } from './services/geminiLiveProxy.js';

const app = express();
app.use(cors());
app.use(express.json({ limit: '25mb' }));

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    models: {
      geminiLive: process.env.GEMINI_LIVE_MODEL || 'gemini-3.8-live',
      geminiFlash: process.env.GEMINI_FLASH_MODEL || 'gemini-3.8-flash',
      decisionModel: process.env.OPENROUTER_DECISION_MODEL || 'microsoft/microsoft-decision-1:free',
    },
    hasEnvKeys: {
      gemini: Boolean(process.env.GEMINI_API_KEY),
      openRouter: Boolean(process.env.OPENROUTER_API_KEY),
    },
  });
});

app.post('/api/decision/route', async (req, res) => {
  try {
    const decision = await routeWithDecisionModel(req.body || {});
    res.json(decision);
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Decision routing failed' });
  }
});

app.post('/api/tutor/explain', async (req, res) => {
  try {
    const body = req.body || {};
    const decisionResult =
      body.decisionResult ||
      (await routeWithDecisionModel({
        question: body.question || '',
        hasHighlight: Boolean(body.highlightBounds),
        hasDocument: Boolean(body.documentExcerpt || body.documentTitle),
        documentKind: body.documentKind || 'whiteboard',
        openRouterApiKey: body.openRouterApiKey,
        decisionModel: body.decisionModel,
      }));

    const result = await explainWithGeminiFlash({
      question: body.question || 'Explain this highlighted part.',
      documentTitle: body.documentTitle || 'Live Whiteboard',
      documentKind: body.documentKind || 'whiteboard',
      documentExcerpt: body.documentExcerpt,
      allDocumentsContext: body.allDocumentsContext,
      studentAnnotationsSummary: body.studentAnnotationsSummary,
      highlightBounds: body.highlightBounds,
      imageDataUrl: body.imageDataUrl,
      uploadedImages: body.uploadedImages,
      uploadedYoutubeUrls: body.uploadedYoutubeUrls,
      youtubeUrl: body.youtubeUrl,
      youtubeCurrentSeconds: body.youtubeCurrentSeconds,
      decisionResult,
      uiState: body.uiState,
      geminiApiKey: body.geminiApiKey,
      geminiFlashModel: body.geminiFlashModel,
    });

    res.json({ ...result, decisionResult });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Tutor explain failed' });
  }
});

app.post('/api/youtube/ingest', async (req, res) => {
  try {
    const url = req.body?.url;
    if (!url || typeof url !== 'string') {
      res.status(400).json({ error: 'Please provide a valid YouTube URL.' });
      return;
    }
    const result = await ingestYouTubeVideo(url, {
      geminiApiKey: req.body?.geminiApiKey,
      geminiFlashModel: req.body?.geminiFlashModel,
    });
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Could not load YouTube video' });
  }
});

app.post('/api/youtube/explore', async (req, res) => {
  try {
    const { videoId, title, startSeconds, endSeconds, geminiApiKey, geminiFlashModel } = req.body || {};
    if (!videoId) {
      res.status(400).json({ error: 'videoId is required' });
      return;
    }
    const explored = await exploreYouTubeChapters({
      videoId,
      title: title || 'YouTube Lecture',
      startSeconds,
      endSeconds,
      geminiApiKey,
      geminiFlashModel,
    });
    res.json(explored);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Could not explore video segment' });
  }
});

// Serve built React frontend in production / Docker
const distPath = path.resolve(process.cwd(), 'dist');
if (fs.existsSync(distPath)) {
  app.use(express.static(distPath));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/ws')) {
      return next();
    }
    res.sendFile(path.join(distPath, 'index.html'));
  });
}

const server = http.createServer(app);
attachGeminiLiveProxy(server);

const PORT = Number(process.env.PORT || 3000);
server.listen(PORT, '0.0.0.0', () => {
  console.log(`ChalkTalk Studio listening on http://0.0.0.0:${PORT}`);
});
