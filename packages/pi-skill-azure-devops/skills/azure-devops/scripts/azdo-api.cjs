#!/usr/bin/env node
"use strict";

const { execFileSync } = require("node:child_process");
const fs = require("node:fs/promises");
const path = require("node:path");
const azdev = require("azure-devops-node-api");

class AzdoError extends Error {
  constructor(message, status) {
    super(message);
    this.name = "AzdoError";
    this.status = status;
  }
}

function parseGitRemote(remote) {
  let host;
  let pathname;
  if (remote.includes("://")) {
    try {
      const parsed = new URL(remote);
      host = parsed.hostname.toLowerCase();
      pathname = parsed.pathname;
    } catch {
      return undefined;
    }
  } else {
    const match = /^(?:[^@/]+@)?([^:/]+):(.+)$/.exec(remote);
    if (!match) return undefined;
    host = match[1].toLowerCase();
    pathname = match[2];
  }

  let parts;
  try {
    parts = pathname.split("/").filter(Boolean).map(decodeURIComponent);
  } catch {
    return undefined;
  }
  if (host === "dev.azure.com" && parts.length >= 2) return [parts[0], parts[1]];
  if (host === "ssh.dev.azure.com" && parts.length >= 3 && parts[0] === "v3") {
    return [parts[1], parts[2]];
  }
  const suffix = ".visualstudio.com";
  if (host.endsWith(suffix) && parts.length) return [host.slice(0, -suffix.length), parts[0]];
  return undefined;
}

function inferOrgProject(cwd = process.cwd()) {
  try {
    const remote = execFileSync("git", ["remote", "get-url", "origin"], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return parseGitRemote(remote);
  } catch {
    return undefined;
  }
}

function getConfiguration(env = process.env, cwd = process.cwd()) {
  const token = env.AZURE_DEVOPS_EXT_PAT || env.AZDO_PAT;
  if (!token) {
    throw new AzdoError("Set AZURE_DEVOPS_EXT_PAT (or legacy AZDO_PAT) in the environment.");
  }

  let organization = env.AZDO_ORG || "";
  let project = env.AZDO_PROJECT || "";
  if (!organization || !project) {
    const inferred = inferOrgProject(cwd);
    if (!inferred) {
      throw new AzdoError(
        "Set AZDO_ORG and AZDO_PROJECT, or run from a repository with an Azure DevOps origin remote.",
      );
    }
    organization ||= inferred[0];
    project ||= inferred[1];
  }
  return { token, organization, project };
}

function createConnection(config) {
  const orgUrl = `https://dev.azure.com/${encodeURIComponent(config.organization)}`;
  return new azdev.WebApi(orgUrl, azdev.getPersonalAccessTokenHandler(config.token));
}

function getErrorStatus(error) {
  return error?.statusCode ?? error?.status ?? error?.response?.statusCode ?? error?.response?.status;
}

function sanitizeError(error) {
  if (error instanceof AzdoError) return error;
  const status = getErrorStatus(error);
  if (Number.isInteger(status)) return new AzdoError(`Azure DevOps API returned HTTP ${status}.`, status);
  if (error?.code === "ENOTFOUND" || error?.code === "ECONNREFUSED" || error?.code === "ETIMEDOUT") {
    return new AzdoError("Could not connect to Azure DevOps API.");
  }
  return new AzdoError(`Azure DevOps request failed (${error?.name || "Error"}).`);
}

function validateId(value, label, { allowZero = false } = {}) {
  const expression = allowZero ? /^(0|[1-9][0-9]*)$/ : /^[1-9][0-9]*$/;
  if (!expression.test(String(value))) {
    throw new AzdoError(`${label} must be ${allowZero ? "numeric" : "a positive numeric ID"}.`);
  }
  const numericId = Number(value);
  if (!Number.isSafeInteger(numericId)) throw new AzdoError(`${label} is outside the safe integer range.`);
  return numericId;
}

async function readStream(stream, maxBytes) {
  const chunks = [];
  let total = 0;
  for await (const chunk of stream) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buffer.length;
    if (total > maxBytes) throw new AzdoError(`Azure DevOps response exceeds the ${maxBytes}-byte limit.`);
    chunks.push(buffer);
  }
  return Buffer.concat(chunks, total);
}

function stringsIn(value) {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(stringsIn);
  if (value && typeof value === "object") return Object.values(value).flatMap(stringsIn);
  return [];
}

async function writeDownload(outputPath, stream, limit) {
  const destination = path.resolve(outputPath);
  const partialPath = `${destination}.part.${process.pid}`;
  await fs.mkdir(path.dirname(destination), { recursive: true });
  try {
    const data = await readStream(stream, limit);
    await fs.writeFile(partialPath, data, { flag: "wx" });
    await fs.rename(partialPath, destination);
  } catch (error) {
    await fs.rm(partialPath, { force: true }).catch(() => {});
    throw error;
  }
}

function getAttachmentLimit(env = process.env) {
  const value = env.AZDO_MAX_ATTACHMENT_BYTES || String(50 * 1024 * 1024);
  if (!/^[1-9][0-9]*$/.test(value)) {
    throw new AzdoError("AZDO_MAX_ATTACHMENT_BYTES must be a positive integer.");
  }
  const limit = Number(value);
  if (!Number.isSafeInteger(limit)) throw new AzdoError("AZDO_MAX_ATTACHMENT_BYTES must be a safe positive integer.");
  return limit;
}

function printJson(value) {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

function printCliError(error) {
  const safe = sanitizeError(error);
  process.stderr.write(`Error: ${safe.message}\n`);
}

module.exports = {
  AzdoError,
  createConnection,
  getAttachmentLimit,
  getConfiguration,
  inferOrgProject,
  parseGitRemote,
  printCliError,
  printJson,
  readStream,
  sanitizeError,
  stringsIn,
  validateId,
  writeDownload,
};
