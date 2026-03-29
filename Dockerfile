# ─── Stage 1: Builder ─────────────────────────────────────────────────────────
# Use an official Node.js LTS image as the build base.
# The "alpine" variant is much smaller than the full Debian image (~50 MB vs
# ~350 MB), which reduces attack surface and speeds up pulls.
FROM node:20-alpine AS builder

# Set the working directory inside the container
WORKDIR /app

# Copy only the dependency manifests first so that Docker can cache this layer.
# This means subsequent builds that only change source code will NOT re-run
# npm install – saving significant CI time.
COPY app/package*.json ./

# Install only production dependencies.
# --omit=dev skips devDependencies (e.g. nodemon) to keep the image lean.
RUN npm ci --omit=dev

# ─── Stage 2: Production Image ────────────────────────────────────────────────
# Start fresh from the same small base. Only the artifacts we need are copied
# from the builder stage – build tools and npm cache are left behind.
FROM node:20-alpine AS production

# Add labels so the image is self-documenting (OCI standard).
LABEL org.opencontainers.image.title="nodejs-k8s-demo" \
      org.opencontainers.image.description="Simple Node.js demo app for Docker & Kubernetes learning" \
      org.opencontainers.image.version="1.0.0" \
      org.opencontainers.image.licenses="MIT"

# Security best-practice: do NOT run as root.
# Create a non-root user and group called "appuser".
RUN addgroup -S appgroup && adduser -S appuser -G appgroup

WORKDIR /app

# Copy the production node_modules from the builder stage
COPY --from=builder /app/node_modules ./node_modules

# Copy application source code
COPY app/src ./src

# Give ownership of the working directory to our non-root user
RUN chown -R appuser:appgroup /app

# Switch to the non-root user for all subsequent instructions and at runtime
USER appuser

# Expose the port the app listens on (informational; does not publish the port)
EXPOSE 3000

# Environment variables with sensible defaults.
# These can be overridden by Kubernetes ConfigMaps or Secrets.
ENV NODE_ENV=production \
    PORT=3000

# Healthcheck lets Docker (and container runtimes) know the app is alive.
# Kubernetes uses its own liveness/readiness probes, but this is useful for
# local docker run and docker-compose scenarios.
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://localhost:3000/health || exit 1

# The command to run when the container starts.
# Using the exec form (JSON array) ensures SIGTERM is delivered directly to
# the Node process instead of to a shell wrapper.
CMD ["node", "src/index.js"]
