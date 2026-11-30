import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { GoogleGenAI } from '@google/genai';
import { routeWithDecisionModel } from './services/decisionRouter.js';
import { explainWithGeminiFlash } from './services/geminiFlashTutor.js';
import { exploreYouTubeChapters, ingestYouTubeVideo } from './services/youtubeService.js';
import { buildLiveSetupFrame } from './services/geminiLiveProxy.js';

export function createApp() {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '25mb' }));

  app.get('/api/health', (_req, res) => {
    const isVercel = Boolean(process.env.VERCEL);
    res.json({
      ok: true,
      liveProxyAvailable: !isVercel,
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

  app.post('/api/live/token', async (req, res) => {
    try {
      const body = req.body || {};
      const userApiKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
      const envApiKey = process.env.GEMINI_API_KEY || '';
      const requestedModel = body.model || process.env.GEMINI_LIVE_MODEL || 'gemini-3.8-live';
      const setupFrame = buildLiveSetupFrame(
        {
          documentTitle: body.documentTitle,
          documentKind: body.documentKind,
          documentExcerpt: body.documentExcerpt,
          allDocumentsContext: body.allDocumentsContext,
          youtubeUrl: body.youtubeUrl,
        },
        requestedModel
      );

      // When user supplied their own key in Settings, browser connects directly without exposing any server secret
      if (userApiKey) {
        res.json({
          directMode: 'apiKey',
          model: requestedModel,
          setupFrame,
        });
        return;
      }

      if (!envApiKey) {
        res.status(400).json({
          error: 'MISSING_GEMINI_KEY',
          message: 'No Gemini AI Studio API key configured. Add GEMINI_API_KEY in Vercel env or open Settings.',
        });
        return;
      }

      // Mint a short-lived single-use ephemeral token so Vercel never exposes GEMINI_API_KEY to clients
      const ai = new GoogleGenAI({ apiKey: envApiKey, apiVersion: 'v1alpha' });
      const tok = await ai.authTokens.create({
        config: {
          uses: 2,
          expireTime: new Date(Date.now() + 30 * 60_000).toISOString(),
          newSessionExpireTime: new Date(Date.now() + 2 * 60_000).toISOString(),
        },
      });

      if (!tok?.name) {
        res.status(502).json({
          error: 'TOKEN_CREATE_FAILED',
          message: 'Could not mint ephemeral live token from Gemini AI Studio.',
        });
        return;
      }

      res.json({
        directMode: 'ephemeralToken',
        token: tok.name,
        model: requestedModel,
        setupFrame,
      });
    } catch (err: any) {
      res.status(502).json({
        error: 'TOKEN_CREATE_FAILED',
        message: err?.message || 'Failed to prepare live session token.',
      });
    }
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

  return app;
}
