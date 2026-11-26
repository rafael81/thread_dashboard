"use strict";

// Operated X account identity. Values are read at call time so that a
// .env loaded after require() (mirror_server.js loadDotEnvFile) still applies.
// Defaults keep the original @terafabXai instance unchanged.
const DEFAULT_HANDLE = "terafabXai";
const DEFAULT_PERSONA = "과즙루피";
const DEFAULT_USER_ID = "1371642956088627200";

function xHandle() {
  return String(process.env.X_HANDLE || DEFAULT_HANDLE).trim().replace(/^@/, "") || DEFAULT_HANDLE;
}

function xHandleLower() {
  return xHandle().toLowerCase();
}

function isDefaultAccount() {
  return xHandleLower() === DEFAULT_HANDLE.toLowerCase();
}

function xPersonaName() {
  if (process.env.X_PERSONA_NAME !== undefined) return String(process.env.X_PERSONA_NAME).trim();
  return isDefaultAccount() ? DEFAULT_PERSONA : "";
}

function xAccountLabel() {
  const persona = xPersonaName();
  return persona ? `@${xHandle()}(${persona})` : `@${xHandle()}`;
}

function xUserId() {
  if (process.env.X_USER_ID !== undefined) return String(process.env.X_USER_ID).trim();
  return isDefaultAccount() ? DEFAULT_USER_ID : "";
}

function xProfileUrl(suffix = "") {
  return `https://x.com/${xHandle()}${suffix}`;
}

function xStatusUrl(id) {
  return xProfileUrl(`/status/${id}`);
}

function isOwnStatusUrl(url) {
  return String(url || "").toLowerCase().includes(`/${xHandleLower()}/status/`);
}

module.exports = {
  xHandle,
  xHandleLower,
  xPersonaName,
  xAccountLabel,
  xUserId,
  xProfileUrl,
  xStatusUrl,
  isOwnStatusUrl,
};
