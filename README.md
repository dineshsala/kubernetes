# Node.js + Docker + Kubernetes – DevOps Learning Project

> A **production-grade** reference project that walks you through:
> 1. Building a simple **Node.js / Express** REST API
> 2. Containerising it with **Docker** (multi-stage, non-root, read-only filesystem)
> 3. Deploying it on **Kubernetes** with 3 replicas, rolling updates, autoscaling, and an Ingress

---

## Table of Contents

- [Project Structure](#project-structure)
- [Prerequisites](#prerequisites)
- [1 – Run the App Locally (without Docker)](#1--run-the-app-locally-without-docker)
- [2 – Build & Run with Docker](#2--build--run-with-docker)
- [3 – Push Image to Docker Hub](#3--push-image-to-docker-hub)
- [4 – Deploy to Kubernetes](#4--deploy-to-kubernetes)
- [5 – Verify the Deployment](#5--verify-the-deployment)
- [6 – Test Auto-Scaling (HPA)](#6--test-auto-scaling-hpa)
- [7 – Tear Down](#7--tear-down)
- [API Endpoints](#api-endpoints)
- [Kubernetes Manifests Explained](#kubernetes-manifests-explained)
- [Production Checklist](#production-checklist)

---

## Project Structure

```
.
├── app/                        # Node.js application
│   ├── src/
│   │   └── index.js            # Express server (routes, probes, graceful shutdown)
│   └── package.json            # npm manifest
│
├── k8s/                        # Kubernetes manifests (apply in order)
│   ├── namespace.yaml          # Isolates resources in the "nodejs-app" namespace
│   ├── configmap.yaml          # Non-secret config injected as env-vars
│   ├── deployment.yaml         # 3 replicas, rolling update, probes, security contexts
│   ├── service.yaml            # ClusterIP Service (internal load balancer)
│   ├── hpa.yaml                # HorizontalPodAutoscaler (3-10 replicas)
│   └── ingress.yaml            # Exposes the app to the internet via NGINX Ingress
│
├── Dockerfile                  # Multi-stage Docker build
├── .dockerignore               # Files excluded from the Docker build context
├── .gitignore
└── README.md
```

---

## Prerequisites

| Tool | Minimum version | Install guide |
|------|----------------|---------------|
| Node.js | 18 LTS | https://nodejs.org |
| Docker | 20+ | https://docs.docker.com/get-docker/ |
| kubectl | 1.27+ | https://kubernetes.io/docs/tasks/tools/ |
| A Kubernetes cluster | – | Minikube (local), kind, GKE, EKS, or AKS |
| Docker Hub account | – | https://hub.docker.com/signup |

> **Quick local cluster with Minikube:**
> ```bash
> minikube start --cpus 2 --memory 4096
> minikube addons enable ingress   # installs the NGINX Ingress Controller
> ```

---

## 1 – Run the App Locally (without Docker)

```bash
# 1. Install dependencies
cd app
npm install

# 2. Start the server
npm start
# → Server running on port 3000

# 3. Test the endpoints
curl http://localhost:3000/
curl http://localhost:3000/api/info
curl http://localhost:3000/health
curl http://localhost:3000/ready
```

---

## 2 – Build & Run with Docker

```bash
# Build the image (run from the repository root, not the app/ directory)
# The Dockerfile is a multi-stage build:
#   Stage 1 (builder) – installs dependencies
#   Stage 2 (production) – copies only what's needed, runs as non-root
docker build -t nodejs-k8s-demo:1.0.0 .

# Verify the image was created
docker images nodejs-k8s-demo

# Run the container locally
docker run -d \
  --name nodejs-demo \
  -p 3000:3000 \
  -e NODE_ENV=production \
  nodejs-k8s-demo:1.0.0

# Test it
curl http://localhost:3000/health

# View logs
docker logs nodejs-demo

# Stop and remove the container
docker stop nodejs-demo && docker rm nodejs-demo
```

---

## 3 – Push Image to Docker Hub

```bash
# Log in to Docker Hub
docker login

# Tag the image with your Docker Hub username
# Replace YOUR_DOCKERHUB_USERNAME with your actual username
docker tag nodejs-k8s-demo:1.0.0 YOUR_DOCKERHUB_USERNAME/nodejs-k8s-demo:1.0.0

# Push to Docker Hub (makes it available to your Kubernetes cluster)
docker push YOUR_DOCKERHUB_USERNAME/nodejs-k8s-demo:1.0.0
```

> **Important:** Before applying the Kubernetes Deployment, open
> `k8s/deployment.yaml` and replace `YOUR_DOCKERHUB_USERNAME` with your
> actual Docker Hub username on the `image:` line.

---

## 4 – Deploy to Kubernetes

Apply the manifests **in order** (each resource depends on the one before it):

```bash
# Step 1 – Create the Namespace
# All other resources live inside this namespace for isolation.
kubectl apply -f k8s/namespace.yaml

# Step 2 – Create the ConfigMap
# Injects non-secret environment variables (NODE_ENV, PORT, APP_VERSION)
# into the Pods without rebuilding the image.
kubectl apply -f k8s/configmap.yaml

# Step 3 – Create the Deployment
# Runs 3 identical Pod replicas with:
#   • Rolling update strategy (zero-downtime deployments)
#   • Liveness & readiness probes
#   • Resource requests & limits
#   • Non-root security context
kubectl apply -f k8s/deployment.yaml

# Step 4 – Create the Service
# Gives the Deployment a stable internal DNS name and virtual IP.
# Traffic is load-balanced across all healthy Pods.
kubectl apply -f k8s/service.yaml

# Step 5 – Create the HorizontalPodAutoscaler (optional but recommended)
# Automatically scales between 3 and 10 replicas based on CPU & memory.
# Requires metrics-server to be installed in the cluster.
kubectl apply -f k8s/hpa.yaml

# Step 6 – Create the Ingress (optional – requires an Ingress controller)
# Before applying, edit k8s/ingress.yaml and replace "your-domain.com".
kubectl apply -f k8s/ingress.yaml
```

> **Apply all at once (after editing deployment.yaml and ingress.yaml):**
> ```bash
> kubectl apply -f k8s/
> ```

---

## 5 – Verify the Deployment

```bash
# Watch Pods come up (all 3 should reach Running status)
kubectl get pods -n nodejs-app -w

# Check the Deployment status
kubectl get deployment nodejs-k8s-demo -n nodejs-app

# Describe a Pod to see events, probe results, and resource allocation
kubectl describe pod -l app=nodejs-k8s-demo -n nodejs-app

# Check the Service
kubectl get svc -n nodejs-app

# Check the HPA (wait ~1 min for metrics to appear)
kubectl get hpa -n nodejs-app

# --- Port-forward for quick local testing (no Ingress required) ---
kubectl port-forward svc/nodejs-k8s-demo-svc 8080:80 -n nodejs-app &

curl http://localhost:8080/
curl http://localhost:8080/api/info   # shows which Pod (hostname) is responding
curl http://localhost:8080/health
curl http://localhost:8080/ready

# View live logs from all 3 Pods simultaneously
kubectl logs -l app=nodejs-k8s-demo -n nodejs-app --follow

# --- Test rolling update (zero-downtime) ---
# Change the image tag in deployment.yaml to 2.0.0, then:
kubectl apply -f k8s/deployment.yaml
kubectl rollout status deployment/nodejs-k8s-demo -n nodejs-app

# Roll back if something goes wrong
kubectl rollout undo deployment/nodejs-k8s-demo -n nodejs-app
```

---

## 6 – Test Auto-Scaling (HPA)

```bash
# Install metrics-server if not already present
kubectl apply -f https://github.com/kubernetes-sigs/metrics-server/releases/latest/download/components.yaml

# Generate artificial load (runs in a separate terminal)
kubectl run load-generator \
  --image=busybox:1.28 \
  --restart=Never \
  -n nodejs-app \
  -- /bin/sh -c "while true; do wget -qO- http://nodejs-k8s-demo-svc/api/info; done"

# Watch the HPA react (replica count should increase above 3)
kubectl get hpa nodejs-k8s-demo-hpa -n nodejs-app -w

# Stop the load generator when done
kubectl delete pod load-generator -n nodejs-app
```

---

## 7 – Tear Down

```bash
# Remove all resources in the namespace (keeps the cluster intact)
kubectl delete namespace nodejs-app

# Or remove individual resources
kubectl delete -f k8s/
```

---

## API Endpoints

| Method | Path | Description |
|--------|------|-------------|
| GET | `/` | Welcome message |
| GET | `/api/info` | App metadata: version, env, hostname (Pod name), uptime |
| GET | `/health` | Kubernetes **liveness** probe – returns `200 {"status":"healthy"}` |
| GET | `/ready` | Kubernetes **readiness** probe – returns `200 {"status":"ready"}` |

---

## Kubernetes Manifests Explained

### `namespace.yaml`
Creates an isolated namespace called `nodejs-app`. All resources (Pods,
Services, ConfigMaps) live here, preventing name collisions with other
workloads in the same cluster.

### `configmap.yaml`
Stores non-sensitive configuration (`NODE_ENV`, `PORT`, `APP_VERSION`) as
key-value pairs. The Deployment pulls these in as environment variables.
Changing a ConfigMap value and re-applying does **not** require a new Docker
image – just a Pod restart.

> ⚠️ **Never store passwords, API keys, or tokens in a ConfigMap.**
> Use a Kubernetes `Secret` or an external secret manager (Vault, AWS Secrets
> Manager) for sensitive values.

### `deployment.yaml`
The core workload resource. Key production features:

| Feature | Setting | Why |
|---------|---------|-----|
| Replicas | 3 | Survive a node failure; serve traffic during rolling updates |
| Rolling update | `maxSurge: 1`, `maxUnavailable: 0` | Zero downtime – new Pods join before old ones leave |
| Liveness probe | `GET /health` every 20 s | Auto-restart if the app deadlocks |
| Readiness probe | `GET /ready` every 10 s | No traffic until the app is ready |
| CPU request / limit | 100 m / 500 m | Predictable scheduling; prevents noisy-neighbour |
| Memory request / limit | 128 Mi / 256 Mi | OOM protection |
| Non-root user | UID 1001 | Reduces blast radius of a container escape |
| Read-only root fs | `readOnlyRootFilesystem: true` | Prevents runtime code injection |
| Dropped capabilities | `drop: [ALL]` | Minimal Linux privileges |
| Topology spread | `maxSkew: 1` across nodes | Pods spread across different nodes |
| Graceful shutdown | SIGTERM → 30 s | In-flight requests complete before the Pod exits |

### `service.yaml`
A `ClusterIP` Service creates a stable virtual IP and DNS name
(`nodejs-k8s-demo-svc.nodejs-app.svc.cluster.local`) inside the cluster.
kube-proxy load-balances requests across all healthy Pod endpoints.

### `hpa.yaml`
The HorizontalPodAutoscaler watches CPU (target 70%) and memory (target 80%)
metrics and adjusts replica count between 3 and 10. Scale-down is intentionally
slow (5-minute stabilisation window) to avoid thrashing.

### `ingress.yaml`
Routes external HTTP/HTTPS traffic to the Service via an NGINX Ingress
Controller. Includes security headers and rate limiting annotations.

---

## Production Checklist

- [x] Non-root container user
- [x] Read-only root filesystem
- [x] Dropped Linux capabilities
- [x] Resource requests & limits on every container
- [x] Liveness & readiness probes
- [x] Rolling update with `maxUnavailable: 0`
- [x] Graceful SIGTERM handling in the app
- [x] Topology spread across nodes
- [x] HorizontalPodAutoscaler (3 – 10 replicas)
- [x] ConfigMap for externalised configuration
- [x] Dedicated Namespace for isolation
- [x] Security headers on Ingress
- [x] Rate limiting on Ingress
- [ ] TLS/HTTPS (configure cert-manager + update `ingress.yaml`)
- [ ] Network Policies (restrict Pod-to-Pod communication)
- [ ] PodDisruptionBudget (guarantee minimum availability during node maintenance)
- [ ] Centralised logging (Fluentd / Loki)
- [ ] Metrics & dashboards (Prometheus + Grafana)
- [ ] Image vulnerability scanning (Trivy / Snyk)

---

## License

MIT