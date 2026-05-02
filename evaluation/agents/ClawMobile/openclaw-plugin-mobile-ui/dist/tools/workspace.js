"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.DEFAULT_MAX_OUTPUT_BYTES = void 0;
exports.getWorkspaceDir = getWorkspaceDir;
exports.resetWorkspaceDirCache = resetWorkspaceDirCache;
exports.ensureScreenshotsDir = ensureScreenshotsDir;
exports.ensureLogsDir = ensureLogsDir;
exports.writeLog = writeLog;
exports.appendToolAudit = appendToolAudit;
exports.makeScreenshotPath = makeScreenshotPath;
exports.pngDimensions = pngDimensions;
exports.truncateString = truncateString;
exports.truncateLargeStrings = truncateLargeStrings;
const fs_1 = __importDefault(require("fs"));
const os_1 = __importDefault(require("os"));
const path_1 = __importDefault(require("path"));
exports.DEFAULT_MAX_OUTPUT_BYTES = 8 * 1024;
const AUDIT_MAX_BYTES = 2000;
let _cachedWorkspaceDir = null;
function resolveWorkspaceDir() {
    if (process.env.OPENCLAW_WORKSPACE)
        return process.env.OPENCLAW_WORKSPACE;
    const stateDir = process.env.OPENCLAW_STATE_DIR || path_1.default.join(os_1.default.homedir(), ".openclaw");
    const configPath = path_1.default.join(stateDir, "config.json");
    try {
        if (fs_1.default.existsSync(configPath)) {
            const raw = fs_1.default.readFileSync(configPath, "utf8");
            const parsed = JSON.parse(raw);
            const ws = parsed?.agents?.defaults?.workspace;
            if (typeof ws === "string" && ws.trim())
                return ws.trim();
        }
    }
    catch {
        // ignore and fall back
    }
    if (process.env.OPENCLAW_STATE_DIR)
        return path_1.default.join(stateDir, "workspace");
    return "/root/.openclaw/workspace";
}
function getWorkspaceDir() {
    if (_cachedWorkspaceDir !== null)
        return _cachedWorkspaceDir;
    _cachedWorkspaceDir = resolveWorkspaceDir();
    return _cachedWorkspaceDir;
}
function resetWorkspaceDirCache() {
    _cachedWorkspaceDir = null;
}
function ensureScreenshotsDir() {
    const ws = getWorkspaceDir();
    const dir = path_1.default.join(ws, "screenshots");
    fs_1.default.mkdirSync(dir, { recursive: true });
    return dir;
}
function ensureLogsDir() {
    const ws = getWorkspaceDir();
    const dir = path_1.default.join(ws, "logs");
    fs_1.default.mkdirSync(dir, { recursive: true });
    return dir;
}
function writeLog(dir, prefix, content) {
    const ts = Date.now();
    const rand = Math.floor(Math.random() * 1e6);
    const file = path_1.default.join(dir, `${prefix}_${ts}_${rand}.log`);
    fs_1.default.writeFileSync(file, truncateString(content, exports.DEFAULT_MAX_OUTPUT_BYTES));
    return file;
}
function safeJsonLine(obj, maxBytes = AUDIT_MAX_BYTES) {
    let line = "";
    try {
        line = JSON.stringify(obj);
    }
    catch {
        line = JSON.stringify({ tool: obj?.tool, time: obj?.time, error: "stringify_failed" });
    }
    if (line.length <= maxBytes)
        return line;
    return JSON.stringify({
        truncated: true,
        original_len: line.length,
        head: line.slice(0, maxBytes - 100),
    });
}
function appendToolAudit(entry) {
    const dir = ensureLogsDir();
    const file = path_1.default.join(dir, "tool-audit.jsonl");
    const line = safeJsonLine(entry, AUDIT_MAX_BYTES);
    fs_1.default.appendFileSync(file, line + "\n");
    return file;
}
function makeScreenshotPath() {
    const dir = ensureScreenshotsDir();
    const ts = Date.now();
    const rand = Math.floor(Math.random() * 1e6);
    return path_1.default.join(dir, `shot_${ts}_${rand}.png`);
}
function pngDimensions(buf) {
    if (!buf || buf.length < 24)
        return { width: 0, height: 0 };
    const signature = "89504e470d0a1a0a";
    if (buf.slice(0, 8).toString("hex") !== signature)
        return { width: 0, height: 0 };
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}
function truncateString(text, maxBytes = exports.DEFAULT_MAX_OUTPUT_BYTES) {
    if (text.length <= maxBytes)
        return text;
    return text.slice(0, maxBytes) + `\n...truncated ${text.length - maxBytes} bytes`;
}
function truncateLargeStrings(value, maxBytes = exports.DEFAULT_MAX_OUTPUT_BYTES) {
    if (typeof value === "string") {
        return truncateString(value, maxBytes);
    }
    if (Array.isArray(value)) {
        return value.map((v) => truncateLargeStrings(v, maxBytes));
    }
    if (value && typeof value === "object") {
        const out = {};
        for (const [k, v] of Object.entries(value)) {
            out[k] = truncateLargeStrings(v, maxBytes);
        }
        return out;
    }
    return value;
}
