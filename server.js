import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const webDir = path.join(__dirname, 'web');

// Disable caching for HTML/JS/CSS while allowing long-lived caching for the pose model
app.use('/models', express.static(path.join(webDir, 'models'), {
  maxAge: '365d',
  immutable: true,
}));

app.use(express.static(webDir, {
  etag: false,
  lastModified: false,
  setHeaders: (res, filePath) => {
    if (!filePath.endsWith('.task')) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
    }
  },
}));

app.get('/health', (_req, res) => {
  res.json({ status: 'ok' });
});

app.get('*', (_req, res) => {
  res.sendFile(path.join(webDir, 'index.html'));
});

app.listen(PORT, HOST, () => {
  console.log(`Kettlebell Pro TV & Mobile listening on http://${HOST}:${PORT}`);
});
