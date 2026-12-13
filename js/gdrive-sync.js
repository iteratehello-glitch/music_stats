/**
 * MuStats - Zero-Backend Google Drive Two-Way Auto-Sync
 * Uses Google Identity Services (GIS) OAuth2 + Google Drive REST API v3.
 * Supports:
 *  - Auto-creating or linking a dedicated "MuStats Backups" Drive folder
 *  - Auto-ingesting new/updated bitchord-backup-*.json files
 *  - Pulling & pushing a single consolidated mustats-master.json for cross-device sync
 */

const CONFIG_KEY = "mustats_gdrive_config";
const SYNCED_FILES_KEY = "mustats_gdrive_synced_files";
const MASTER_FILENAME = "mustats-master.json";
const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive";

// Configure your Google OAuth Client ID (and optional Folder ID) directly here:
export const GDRIVE_CONFIG = {
  CLIENT_ID: "616490950369-dmb367liliblvegui7aurrb31kvcro59.apps.googleusercontent.com", // e.g. "1234567890-abcdef.apps.googleusercontent.com"
  FOLDER_ID: ""  // Optional: e.g. "1AbCdEfGhIjKlMnOpQrStUvWxYz"
};

class GoogleDriveSync {
  constructor() {
    this.tokenClient = null;
    this.accessToken = null;
    this.tokenExpiresAt = 0;
    this.config = this.loadConfig();
    this.syncedFiles = this.loadSyncedFiles();
  }

  loadConfig() {
    let saved = {};
    try {
      saved = JSON.parse(localStorage.getItem(CONFIG_KEY) || "{}") || {};
    } catch (_) { }
    return {
      ...saved,
      clientId: (GDRIVE_CONFIG.CLIENT_ID || saved.clientId || "").trim(),
      folderId: (GDRIVE_CONFIG.FOLDER_ID || saved.folderId || "").trim()
    };
  }

  saveConfig(patch = {}) {
    this.config = { ...this.config, ...patch };
    try {
      localStorage.setItem(CONFIG_KEY, JSON.stringify(this.config));
    } catch (_) { }
    return this.config;
  }

  loadSyncedFiles() {
    try {
      return JSON.parse(localStorage.getItem(SYNCED_FILES_KEY) || "{}") || {};
    } catch (_) {
      return {};
    }
  }

  saveSyncedFiles() {
    try {
      localStorage.setItem(SYNCED_FILES_KEY, JSON.stringify(this.syncedFiles));
    } catch (_) { }
  }

  extractFolderId(raw) {
    const s = String(raw || "").trim();
    if (!s) return "";
    const m = s.match(/\/folders\/([a-zA-Z0-9_-]+)/);
    if (m) return m[1];
    return s.split("?")[0].trim();
  }

  isConfigured() {
    return Boolean(this.config.clientId && (this.config.folderId || this.config.lastSynced || this.hasValidToken()));
  }

  hasValidToken() {
    return Boolean(this.accessToken && Date.now() < this.tokenExpiresAt - 30000);
  }

  async ensureToken(interactive = true) {
    if (this.hasValidToken()) return this.accessToken;
    if (!this.config.clientId) {
      throw new Error("Save your Google OAuth Client ID first.");
    }
    if (!window.google?.accounts?.oauth2) {
      throw new Error("Google Sign-In library is still loading. Please try again.");
    }

    return new Promise((resolve, reject) => {
      try {
        this.tokenClient = window.google.accounts.oauth2.initTokenClient({
          client_id: this.config.clientId,
          scope: DRIVE_SCOPE,
          callback: (resp) => {
            if (resp.error) {
              reject(new Error(resp.error_description || resp.error));
              return;
            }
            this.accessToken = resp.access_token;
            this.tokenExpiresAt = Date.now() + (Number(resp.expires_in) || 3600) * 1000;
            resolve(this.accessToken);
          }
        });
        this.tokenClient.requestAccessToken({ prompt: interactive ? "" : "none" });
      } catch (err) {
        reject(err);
      }
    });
  }

  async driveFetch(url, options = {}) {
    const token = await this.ensureToken(true);
    const headers = new Headers(options.headers || {});
    headers.set("Authorization", `Bearer ${token}`);
    const res = await fetch(url, { ...options, headers });
    if (res.status === 401) {
      this.accessToken = null;
      this.tokenExpiresAt = 0;
      throw new Error("Google Drive session expired. Please reconnect.");
    }
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`Drive API error (${res.status}): ${text.slice(0, 140)}`);
    }
    return res;
  }

  async findOrCreateBackupFolder(name = "MuStats Backups") {
    const q = encodeURIComponent(`mimeType='application/vnd.google-apps.folder' and name='${name}' and trashed=false`);
    const url = `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)&pageSize=5`;
    const res = await this.driveFetch(url);
    const data = await res.json();
    const existing = data.files && data.files[0];
    if (existing) {
      this.saveConfig({ folderId: existing.id, folderName: existing.name || name });
      return existing;
    }
    return this.createBackupFolder(name);
  }

  async createBackupFolder(name = "MuStats Backups") {
    const res = await this.driveFetch("https://www.googleapis.com/drive/v3/files", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name,
        mimeType: "application/vnd.google-apps.folder"
      })
    });
    const folder = await res.json();
    this.saveConfig({ folderId: folder.id, folderName: name });
    return folder;
  }

  async listJsonFiles(folderId) {
    const q = encodeURIComponent(`'${folderId}' in parents and trashed=false and mimeType='application/json'`);
    const url = `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name,modifiedTime,size)&pageSize=100`;
    const res = await this.driveFetch(url);
    const data = await res.json();
    return data.files || [];
  }

  async downloadJsonFile(fileId) {
    const res = await this.driveFetch(`https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`);
    return res.json();
  }

  async pushMasterCopy(masterData, folderId = this.config.folderId) {
    if (!folderId || !masterData) return null;
    const payload = JSON.stringify(masterData);
    const existingId = this.config.masterFileId;

    if (existingId) {
      const res = await this.driveFetch(`https://www.googleapis.com/upload/drive/v3/files/${existingId}?uploadType=media`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: payload
      });
      const updated = await res.json();
      this.saveConfig({ lastSynced: new Date().toISOString() });
      return updated;
    }

    const boundary = "mustats_boundary_" + Date.now();
    const metadata = JSON.stringify({
      name: MASTER_FILENAME,
      mimeType: "application/json",
      parents: [folderId]
    });
    const body =
      `--${boundary}\r\n` +
      `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
      `${metadata}\r\n` +
      `--${boundary}\r\n` +
      `Content-Type: application/json\r\n\r\n` +
      `${payload}\r\n` +
      `--${boundary}--`;

    const res = await this.driveFetch(`https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart`, {
      method: "POST",
      headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
      body
    });
    const created = await res.json();
    this.saveConfig({ masterFileId: created.id, lastSynced: new Date().toISOString() });
    return created;
  }

  async syncFolder({
    onProgress = () => { },
    onMergeJson = async () => { },
    onRestoreMaster = null,
    getMasterSnapshot = async () => null,
    isLocalEmpty = false,
    localWatermark = ""
  } = {}) {
    await this.ensureToken(true);
    if (!this.config.folderId) {
      onProgress("Preparing MuStats cloud backup...");
      await this.findOrCreateBackupFolder("MuStats Backups");
    }

    onProgress("Checking Drive...");
    const files = await this.listJsonFiles(this.config.folderId);

    const masterFile = files.find(f => f.name === MASTER_FILENAME);
    if (masterFile) {
      this.saveConfig({ masterFileId: masterFile.id });
    }

    let mergedCount = 0;
    let restoredFromMaster = false;

    // 1. Drive master copy is FINAL / authoritative — replace local cleanly without doubling
    if (masterFile) {
      const prevMasterMod = this.syncedFiles[masterFile.id]?.modifiedTime || "";
      const masterTime = new Date(masterFile.modifiedTime || 0).getTime();
      const shouldRestore = isLocalEmpty || masterFile.modifiedTime !== prevMasterMod;

      if (shouldRestore) {
        onProgress("Restoring authoritative cloud master copy...");
        const masterJson = await this.downloadJsonFile(masterFile.id);
        if (typeof onRestoreMaster === "function") {
          await onRestoreMaster(masterJson, masterFile.name);
        } else {
          await onMergeJson(masterJson, masterFile.name, true);
        }
        this.syncedFiles[masterFile.id] = { fileId: masterFile.id, modifiedTime: masterFile.modifiedTime };
        this.saveSyncedFiles();
        mergedCount++;
        restoredFromMaster = true;
      }

      // Only ingest backup JSONs strictly NEWER than the Drive master copy
      const backups = files
        .filter(f => f.name !== MASTER_FILENAME)
        .filter(f => {
          const prev = this.syncedFiles[f.id];
          const fTime = new Date(f.modifiedTime || 0).getTime();
          if (fTime <= masterTime) return false;
          return !prev || prev.modifiedTime !== f.modifiedTime;
        })
        .sort((a, b) => new Date(a.modifiedTime || 0) - new Date(b.modifiedTime || 0));

      for (const file of backups) {
        onProgress(`Downloading newer backup ${file.name}...`);
        const json = await this.downloadJsonFile(file.id);
        await onMergeJson(json, file.name, false);
        this.syncedFiles[file.id] = { fileId: file.id, modifiedTime: file.modifiedTime };
        this.saveSyncedFiles();
        mergedCount++;
      }

      // Push updated master copy only if newer backups were merged on top of it
      if (mergedCount > (restoredFromMaster ? 1 : 0)) {
        const snap = await getMasterSnapshot();
        if (snap) {
          onProgress("Updating cloud master copy...");
          await this.pushMasterCopy(snap, this.config.folderId);
        }
      }
    } else {
      // No master file yet: take the latest Drive backup as authoritative if present
      const backups = files
        .filter(f => f.name !== MASTER_FILENAME)
        .sort((a, b) => new Date(a.modifiedTime || 0) - new Date(b.modifiedTime || 0));

      if (backups.length > 0) {
        const latest = backups[backups.length - 1];
        onProgress(`Applying ${latest.name}...`);
        const json = await this.downloadJsonFile(latest.id);
        if (typeof onRestoreMaster === "function") {
          await onRestoreMaster(json, latest.name);
        } else {
          await onMergeJson(json, latest.name, true);
        }
        backups.forEach(f => {
          this.syncedFiles[f.id] = { fileId: f.id, modifiedTime: f.modifiedTime };
        });
        this.saveSyncedFiles();
        mergedCount++;
      }

      const snap = await getMasterSnapshot();
      if (snap && (snap.tracks?.length > 0)) {
        onProgress("Creating cloud master copy...");
        await this.pushMasterCopy(snap, this.config.folderId);
      }
    }

    this.saveConfig({ lastSynced: new Date().toISOString() });
    const msg = restoredFromMaster && mergedCount === 1
      ? "Synced authoritative master copy from Drive"
      : (mergedCount > 0
        ? `Synced ${mergedCount} file${mergedCount === 1 ? "" : "s"} & updated master copy`
        : "Already up to date");
    onProgress(msg);
    return { mergedCount, restoredFromMaster, message: msg };
  }
}

export const gdriveSync = new GoogleDriveSync();
