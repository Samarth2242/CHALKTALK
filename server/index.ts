import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { createApp } from './app.js';
import { attachGeminiLiveProxy } from './services/geminiLiveProxy.js';

const app = createApp();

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
