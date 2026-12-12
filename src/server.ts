import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig } from "./config.js";
import { buildSteveCapitalManifest, runAutonomousCapitalCycle } from "./agents/orchestrator.js";
import { renderDashboardHtml } from "./dashboard/renderHtml.js";
import type { SimulationRunReport } from "./types.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, "..");
const SIM_PATH = path.join(PROJECT_ROOT, "test_outputs", "simulation_run.json");

async function loadInitialReport(): Promise<SimulationRunReport> {
  if (fs.existsSync(SIM_PATH)) {
    const raw = fs.readFileSync(SIM_PATH, "utf8");
    return JSON.parse(raw) as SimulationRunReport;
  }
  const config = loadConfig();
  const report = await runAutonomousCapitalCycle(config);
  fs.mkdirSync(path.dirname(SIM_PATH), { recursive: true });
  fs.writeFileSync(SIM_PATH, JSON.stringify(report, null, 2), "utf8");
  return report;
}

async function startServer(): Promise<void> {
  const config = loadConfig();
  let latestReport = await loadInitialReport();

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", `http://127.0.0.1:${config.dashboardPort}`);

    if (req.method === "GET" && url.pathname === "/api/health") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          status: "ok",
          agent: latestReport.agentName,
          runId: latestReport.runId,
          slot: latestReport.solana.slot,
          sapMcpTools: latestReport.oobeSap.mcpGateway.totalTools,
        }),
      );
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/state") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(latestReport, null, 2));
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/manifest") {
      const manifest = buildSteveCapitalManifest(
        latestReport.mandate,
        config.agentWalletPubkey || latestReport.solana.walletAddress,
      );
      res.writeHead(200, {
        "Content-Type": "application/json",
        "Content-Disposition": 'inline; filename="steve_capital_strategy.json"',
      });
      res.end(JSON.stringify(manifest, null, 2));
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/run-cycle") {
      try {
        latestReport = await runAutonomousCapitalCycle(config);
        fs.mkdirSync(path.dirname(SIM_PATH), { recursive: true });
        fs.writeFileSync(SIM_PATH, JSON.stringify(latestReport, null, 2), "utf8");
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(latestReport));
      } catch (err) {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            error: err instanceof Error ? err.message : String(err),
          }),
        );
      }
      return;
    }

    if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/index.html")) {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(renderDashboardHtml(latestReport));
      return;
    }

    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Not found" }));
  });

  server.listen(config.dashboardPort, "127.0.0.1", () => {
    console.log(
      `[AEGIS DASHBOARD] Live control plane running at http://127.0.0.1:${config.dashboardPort}/`,
    );
  });
}

startServer().catch((err) => {
  console.error("[AEGIS SERVER ERROR]", err);
  process.exit(1);
});
