"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.runTermuxCommand = runTermuxCommand;
exports.tx_notify = tx_notify;
exports.tx_tts = tx_tts;
exports.tx_toast = tx_toast;
exports.tx_clipboard_get = tx_clipboard_get;
exports.tx_clipboard_set = tx_clipboard_set;
exports.tx_battery_status = tx_battery_status;
const child_process_1 = require("child_process");
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const DEFAULT_TIMEOUT_MS = 15000;
const TERMUX_BIN = process.env.CLAW_MOBILE_TERMUX_BIN || "/data/data/com.termux/files/usr/bin";
function resolveTermuxCmd(cmd) {
    const p = path_1.default.join(TERMUX_BIN, cmd);
    if (fs_1.default.existsSync(p))
        return p;
    return "";
}
function runTermuxCommand(cmd, args, timeoutMs = DEFAULT_TIMEOUT_MS) {
    const resolved = resolveTermuxCmd(cmd);
    if (!resolved) {
        return Promise.resolve({
            ok: false,
            code: -1,
            stdout: "",
            stderr: `termux command not found: ${cmd} (install pkg termux-api + Termux:API app)`,
        });
    }
    return new Promise((resolve) => {
        const p = (0, child_process_1.spawn)(resolved, args, { env: process.env, stdio: ["ignore", "pipe", "pipe"] });
        let stdout = "";
        let stderr = "";
        let done = false;
        const timer = setTimeout(() => {
            if (done)
                return;
            done = true;
            try {
                p.kill("SIGKILL");
            }
            catch { }
            resolve({ ok: false, code: -1, stdout, stderr: stderr || "timeout" });
        }, timeoutMs);
        p.on("error", (e) => {
            if (done)
                return;
            done = true;
            clearTimeout(timer);
            resolve({ ok: false, code: -1, stdout, stderr: String(e?.message || e) });
        });
        p.stdout.on("data", (d) => (stdout += d.toString()));
        p.stderr.on("data", (d) => (stderr += d.toString()));
        p.on("close", (code) => {
            if (done)
                return;
            done = true;
            clearTimeout(timer);
            resolve({ ok: code === 0, code: typeof code === "number" ? code : -1, stdout, stderr });
        });
    });
}
async function tx_notify(input) {
    return runTermuxCommand("termux-notification", [
        "--title",
        input?.title ?? "",
        "--content",
        input?.content ?? "",
    ]);
}
async function tx_tts(input) {
    if (input?.text == null)
        return { ok: false, code: -1, stdout: "", stderr: "text is required" };
    return runTermuxCommand("termux-tts-speak", [String(input.text)], 30000);
}
async function tx_toast(input) {
    if (input?.text == null)
        return { ok: false, code: -1, stdout: "", stderr: "text is required" };
    return runTermuxCommand("termux-toast", [String(input.text)]);
}
async function tx_clipboard_get() {
    return runTermuxCommand("termux-clipboard-get", []);
}
async function tx_clipboard_set(input) {
    if (input?.text == null)
        return { ok: false, code: -1, stdout: "", stderr: "text is required" };
    return runTermuxCommand("termux-clipboard-set", [String(input.text)]);
}
async function tx_battery_status() {
    const res = await runTermuxCommand("termux-battery-status", []);
    if (!res.ok)
        return res;
    try {
        return { ...res, data: JSON.parse(res.stdout) };
    }
    catch {
        return { ...res, data: null };
    }
}
