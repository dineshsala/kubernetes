/**
 * Simple Node.js Express Application
 * ------------------------------------
 * Purpose: Demonstrate a production-ready Node.js API that can be containerised
 * with Docker and deployed on Kubernetes.
 *
 * Endpoints:
 *   GET /          – Welcome message
 *   GET /api/info  – Returns app metadata (version, environment, hostname)
 *   GET /health    – Kubernetes liveness probe (is the process alive?)
 *   GET /ready     – Kubernetes readiness probe (is the app ready to serve traffic?)
 */

'use strict';

const express = require('express');
const os = require('os');

// ─── Configuration ────────────────────────────────────────────────────────────
// Values are read from environment variables so they can be injected via
// Kubernetes ConfigMaps / Secrets without rebuilding the image.
const PORT = process.env.PORT || 3000;
const NODE_ENV = process.env.NODE_ENV || 'development';
const APP_VERSION = process.env.APP_VERSION || '1.0.0';

// ─── App Setup ────────────────────────────────────────────────────────────────
const app = express();

// Parse incoming JSON request bodies
app.use(express.json());

// Simple request logger (replaces a full logger like Winston to keep things minimal)
app.use((req, _res, next) => {
  console.log(`[${new Date().toISOString()}] ${req.method} ${req.url}`);
  next();
});

// ─── Routes ───────────────────────────────────────────────────────────────────

/**
 * Root – welcome message.
 * Useful to confirm the service is reachable.
 */
app.get('/', (_req, res) => {
  res.json({
    message: 'Welcome to the Node.js + Docker + Kubernetes demo app! 🚀',
    docs: 'Try GET /api/info, GET /health, or GET /ready',
  });
});

/**
 * /api/info – returns useful runtime metadata.
 * Demonstrates reading env-vars and exposing them safely.
 */
app.get('/api/info', (_req, res) => {
  res.json({
    app: 'nodejs-k8s-demo',
    version: APP_VERSION,
    environment: NODE_ENV,
    // hostname is the Pod name when running inside Kubernetes – great for
    // showing which replica is serving the request.
    hostname: os.hostname(),
    uptime: `${Math.floor(process.uptime())}s`,
    timestamp: new Date().toISOString(),
  });
});

/**
 * /health – Kubernetes Liveness Probe.
 * Kubernetes calls this endpoint periodically. If it returns a non-2xx status
 * the container is considered unhealthy and will be restarted.
 * Keep this lightweight – just confirm the process is alive.
 */
app.get('/health', (_req, res) => {
  res.status(200).json({ status: 'healthy' });
});

/**
 * /ready – Kubernetes Readiness Probe.
 * Kubernetes calls this before sending traffic to a Pod. Returning non-2xx
 * keeps the Pod out of the Service's endpoint list until it is truly ready.
 * You can add real checks here (e.g. DB connectivity) for production use.
 */
app.get('/ready', (_req, res) => {
  // In a real app you might verify DB / cache connectivity here before
  // returning 200. For this demo we return ready immediately.
  res.status(200).json({ status: 'ready' });
});

// ─── 404 Handler ──────────────────────────────────────────────────────────────
app.use((_req, res) => {
  res.status(404).json({ error: 'Route not found' });
});

// ─── Global Error Handler ─────────────────────────────────────────────────────
// Catches any unhandled errors thrown inside route handlers.
// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  console.error(`[ERROR] ${err.message}`);
  res.status(500).json({ error: 'Internal Server Error' });
});

// ─── Start Server ─────────────────────────────────────────────────────────────
const server = app.listen(PORT, () => {
  console.log(`[${new Date().toISOString()}] Server running on port ${PORT} (env: ${NODE_ENV})`);
});

// ─── Graceful Shutdown ────────────────────────────────────────────────────────
// Kubernetes sends SIGTERM before terminating a Pod (during rolling updates,
// scale-down, etc.). We catch the signal, stop accepting new connections, and
// allow in-flight requests to finish before exiting.
const shutdown = (signal) => {
  console.log(`\n[${new Date().toISOString()}] Received ${signal}. Shutting down gracefully...`);
  server.close(() => {
    console.log(`[${new Date().toISOString()}] All connections closed. Exiting.`);
    process.exit(0);
  });

  // Force-exit after 10 s if graceful close takes too long
  setTimeout(() => {
    console.error('Graceful shutdown timed out. Forcing exit.');
    process.exit(1);
  }, 10_000);
};

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
