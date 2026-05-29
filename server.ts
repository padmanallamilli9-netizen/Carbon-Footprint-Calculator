import express from "express";
import { createServer as createViteServer } from "vite";
import path from "path";
import { fileURLToPath } from "url";
import Database from "better-sqlite3";
import axios from "axios";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const db = new Database("carbon.db");

// Initialize database
db.exec(`
  CREATE TABLE IF NOT EXISTS carbon_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    type TEXT,
    value REAL,
    unit TEXT,
    timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
    details TEXT
  )
`);

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json());

  // API Routes
  app.get("/api/logs", (req, res) => {
    const logs = db.prepare("SELECT * FROM carbon_logs ORDER BY timestamp DESC LIMIT 50").all();
    res.json(logs);
  });

  app.post("/api/logs", (req, res) => {
    const { type, value, unit, details } = req.body;
    const stmt = db.prepare("INSERT INTO carbon_logs (type, value, unit, details) VALUES (?, ?, ?, ?)");
    const info = stmt.run(type, value, unit, JSON.stringify(details));
    res.json({ id: info.lastInsertRowid });
  });

  app.get("/api/stats", (req, res) => {
    const stats = db.prepare(`
      SELECT type, SUM(value) as total 
      FROM carbon_logs 
      GROUP BY type
    `).all();
    res.json(stats);
  });

  app.get("/api/bin-status", (req, res) => {
    // Simulate bin filling up over a 24-hour cycle
    const now = new Date();
    const hours = now.getHours();
    const minutes = now.getMinutes();
    const seconds = now.getSeconds();
    
    const totalSecondsInDay = 24 * 60 * 60;
    const currentSeconds = (hours * 3600) + (minutes * 60) + seconds;
    
    // Fill from 0 to 100% over the day
    const fullness = (currentSeconds / totalSecondsInDay) * 100;
    
    res.json({ 
      fullness: parseFloat(fullness.toFixed(2)),
      lastUpdated: now.toISOString(),
      status: fullness > 90 ? "Full" : fullness > 50 ? "Partially Full" : "Empty"
    });
  });

  app.post("/api/estimate", async (req, res) => {
    const apiKey = process.env.CLIMATIQ_API_KEY;
    if (!apiKey) {
      return res.status(500).json({ error: "CLIMATIQ_API_KEY not configured" });
    }

    try {
      const response = await axios.post("https://api.climatiq.io/data/v1/estimate", req.body, {
        headers: { Authorization: `Bearer ${apiKey}` }
      });
      res.json(response.data);
    } catch (error: any) {
      console.error("Climatiq API error:", error.response?.data || error.message);
      res.status(error.response?.status || 500).json(error.response?.data || { error: "Failed to fetch estimate" });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.join(__dirname, "dist")));
    app.get("*", (req, res) => {
      res.sendFile(path.join(__dirname, "dist", "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
