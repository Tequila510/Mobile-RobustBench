"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.DroidrunExecutor = void 0;
const child_process_1 = require("child_process");
const path_1 = __importDefault(require("path"));
const protocol_1 = require("./protocol");
function truncate(s, max = 2000) {
    if (!s)
        return "";
    return s.length > max ? s.slice(0, max) : s;
}
function buildEnv(py) {
    return {
        ...process.env,
        CLAW_MOBILE_PYTHON: py,
        DROIDRUN_SERIAL: process.env.DROIDRUN_SERIAL || "",
        DROIDRUN_PROVIDER: process.env.DROIDRUN_PROVIDER || "",
        DROIDRUN_MODEL: process.env.DROIDRUN_MODEL || "",
        DROIDRUN_USE_TCP: process.env.DROIDRUN_USE_TCP || "",
    };
}
function runPython(args, timeoutMs = 30000) {
    return new Promise((resolve) => {
        const script = path_1.default.resolve(__dirname, "..", "..", "pyexec", "android_exec.py");
        const PY = process.env.CLAW_MOBILE_PYTHON || "python3";
        const p = (0, child_process_1.spawn)(PY, [script, ...args], {
            stdio: ["ignore", "pipe", "pipe"],
            env: buildEnv(PY),
        });
        let out = "";
        let err = "";
        const timer = setTimeout(() => {
            try {
                p.kill("SIGKILL");
            }
            catch { }
            resolve({ ok: false, error: "timeout", extra: { timeoutMs } });
        }, timeoutMs);
        p.on("error", (e) => {
            clearTimeout(timer);
            resolve({ ok: false, error: "spawn_failed", extra: { message: String(e), code: e?.code, PY } });
        });
        p.stdout.on("data", (d) => (out += d.toString()));
        p.stderr.on("data", (d) => (err += d.toString()));
        p.on("close", (code) => {
            clearTimeout(timer);
            const exitCode = typeof code === "number" ? code : -1;
            const parsed = (0, protocol_1.parseJsonFromStdout)(out);
            if (parsed && typeof parsed === "object" && typeof parsed.ok === "boolean") {
                if (err) {
                    parsed.extra = { ...(parsed.extra || {}), stderr_snip: truncate(err) };
                }
                parsed.extra = { ...(parsed.extra || {}), exit_code: exitCode };
                resolve(parsed);
                return;
            }
            if (!(out || "").trim()) {
                resolve({
                    ok: false,
                    error: "empty_output",
                    extra: { stderr: truncate(err), stderr_snip: truncate(err), exit_code: exitCode },
                });
                return;
            }
            resolve({
                ok: false,
                error: exitCode === 0 ? "invalid_json" : "python_failed",
                extra: { stdout: truncate(out), stderr: truncate(err), stderr_snip: truncate(err), exit_code: exitCode },
            });
        });
    });
}
class DroidrunExecutor {
    async health() {
        return runPython(["health"], 10000);
    }
}
exports.DroidrunExecutor = DroidrunExecutor;
