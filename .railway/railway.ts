// Optional Railway CLI path for a fresh environment. The dashboard uses the Dockerfile directly.
import { defineRailway, github, project, service, volume } from "railway/iac";

export const partial = "workplace";

export default defineRailway(ctx => {
  const repo = process.env.DEPLOY_REPOSITORY;
  if (!repo || !/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error("Set DEPLOY_REPOSITORY to owner/repo.");
  const data = volume("workplace-data");
  const app = service("workplace", {
    source: github(repo, {branch: process.env.DEPLOY_BRANCH || "master"}),
    build: {builder: "DOCKERFILE", dockerfilePath: "Dockerfile"},
    replicas: 1,
    healthcheck: "/api/health/",
    healthcheckTimeout: 300,
    deploy: {restartPolicyType: "ON_FAILURE", restartPolicyMaxRetries: 3, sleepApplication: false},
    volumeMounts: {"/var/data": data},
    env: {
      DJANGO_SECRET_KEY: {generator: "${{secret(64)}}", isSealed: true},
      FRONTEND_ORIGIN: ctx.shared.FRONTEND_ORIGIN,
      RAILWAY_HEALTHCHECK_HOST: ctx.shared.RAILWAY_HEALTHCHECK_HOST,
      SEED_DEMO_DATA: "1",
    },
  });
  return project(ctx.projectName || "workplace", {resources: [app, data]});
});
