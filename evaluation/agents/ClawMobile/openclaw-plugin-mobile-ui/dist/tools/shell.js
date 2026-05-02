"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.android_shell = android_shell;
const child_process_1 = require("child_process");
const fs_1 = __importDefault(require("fs"));
const DEFAULT_TIMEOUT_MS = 20000;
const MAX_OUTPUT_BYTES = 8 * 1024;
const DENYLIST = [
    /(^|\s)rm\s+-rf(\s|$)/i,
    /(^|\s)mkfs(\.|\s|$)/i,
    /(^|\s)dd(\s|$)/i,
    /(^|\s)shutdown(\s|$)/i,
    /(^|\s)reboot(\s|$)/i,
    /(^|\s)poweroff(\s|$)/i,
    /(^|\s)halt(\s|$)/i,
    /(^|\s)init\s+0(\s|$)/i,
    /(^|\s)wipefs(\s|$)/i,
    /(^|\s)fdisk(\s|$)/i,
    /(^|\s)parted(\s|$)/i,
];
function truncate(text, maxBytes = MAX_OUTPUT_BYTES) {
    if (text.length <= maxBytes)
        return text;
    return text.slice(0, maxBytes) + `\n...truncated ${text.length - maxBytes} bytes`;
}
function denied(cmd) {
    return DENYLIST.some((re) => re.test(cmd));
}
async function runWithTimeout(command, args, timeoutMs) {
    return await new Promise((resolve) => {
        const p = (0, child_process_1.spawn)(command, args, {
            env: process.env,
            stdio: ["ignore", "pipe", "pipe"],
        });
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
            resolve({
                ok: false,
                code: -1,
                stdout: truncate(stdout),
                stderr: truncate(stderr || "timeout"),
            });
        }, timeoutMs);
        p.on("error", (e) => {
            if (done)
                return;
            done = true;
            clearTimeout(timer);
            resolve({
                ok: false,
                code: -1,
                stdout: truncate(stdout),
                stderr: truncate(String(e?.message || e || "spawn failed")),
            });
        });
        p.stdout.on("data", (d) => (stdout += d.toString()));
        p.stderr.on("data", (d) => (stderr += d.toString()));
        p.on("close", (code) => {
            if (done)
                return;
            done = true;
            clearTimeout(timer);
            resolve({
                ok: code === 0,
                code: typeof code === "number" ? code : -1,
                stdout: truncate(stdout),
                stderr: truncate(stderr),
            });
        });
    });
}
async function android_shell(input) {
    const backend = input?.backend;
    const cmd = input?.cmd ?? "";
    const timeoutMs = input?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    if (!backend || !cmd) {
        return { ok: false, code: -1, stdout: "", stderr: "backend and cmd are required" };
    }
    if (denied(cmd)) {
        return { ok: false, code: -1, stdout: "", stderr: "command blocked by safety denylist" };
    }
    if (backend === "adb") {
        return await runWithTimeout("adb", ["shell", cmd], timeoutMs);
    }
    if (backend === "termux") {
        const preferred = process.env.CLAW_MOBILE_TERMUX_SHELL ||
            "/data/data/com.termux/files/usr/bin/bash";
        const fallback = "/data/data/com.termux/files/usr/bin/sh";
        const termuxShell = fs_1.default.existsSync(preferred) ? preferred : fallback;
        if (!fs_1.default.existsSync(termuxShell)) {
            return {
                ok: false,
                code: -1,
                stdout: "",
                stderr: "termux shell not found (install pkg termux-api and ensure Termux paths are visible)",
            };
        }
        return await runWithTimeout(termuxShell, ["-lc", cmd], timeoutMs);
    }
    return await runWithTimeout("bash", ["-lc", cmd], timeoutMs);
}
