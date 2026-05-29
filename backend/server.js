const express = require('express');
const cors = require('cors');
const mysql = require('mysql2');
const fs = require('fs');
const path = require('path');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3001;

// Express Middleware
app.use(cors());
app.use(express.json());

// Fallback JSON Storage Setup
const FALLBACK_DIR = path.join(__dirname, 'data');
const FALLBACK_FILE = path.join(FALLBACK_DIR, 'scans_fallback.json');

if (!fs.existsSync(FALLBACK_DIR)) {
    fs.mkdirSync(FALLBACK_DIR, { recursive: true });
}
if (!fs.existsSync(FALLBACK_FILE)) {
    fs.writeFileSync(FALLBACK_FILE, JSON.stringify([], null, 2));
}

// Database Connection Attempt
let db = null;
let useFallbackDb = false;

const dbConfig = {
    host: process.env.DB_HOST || 'localhost',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'fraudshield_db'
};

console.log("Attempting connection to MySQL Database...");
const pool = mysql.createPool({
    ...dbConfig,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0
});

// Test connection
pool.getConnection((err, connection) => {
    if (err) {
        console.warn("\n====================================================================");
        console.warn("⚠️  WARNING: Could not connect to MySQL Database at localhost!");
        console.warn(`Reason: ${err.message}`);
        console.warn("🛡️  FraudShield AI is switching to high-reliability JSON Fallback Mode.");
        console.warn(`All scans will be logged locally to: \n   ${FALLBACK_FILE}`);
        console.warn("====================================================================\n");
        useFallbackDb = true;
    } else {
        console.log("✅ Successfully connected to MySQL Database!");
        connection.release();
        db = pool.promise();
    }
});

// Expose DB status and handlers helper to request context
app.use((req, res, next) => {
    req.db = db;
    req.useFallbackDb = useFallbackDb;
    req.fallbackFilePath = FALLBACK_FILE;
    next();
});

// Import and use routes
const analyzeRoutes = require('./routes/analyze');
app.use('/api', analyzeRoutes);

// Base Route
app.get('/', (req, res) => {
    res.json({
        name: "FraudShield AI API Service",
        status: "Running",
        databaseMode: useFallbackDb ? "JSON File Fallback" : "MySQL Live DB",
        endpoints: [
            "POST /api/analyze - Scan text with AI model",
            "POST /api/check-url - Scan URL using Cyber Security indicators",
            "GET /api/scans - Get scanning logs history"
        ]
    });
});

// Error handling middleware
app.use((err, req, res, next) => {
    console.error("Unhandled Server Error:", err);
    res.status(500).json({ error: "Internal Server Error", details: err.message });
});

app.listen(PORT, () => {
    console.log(`\n🚀 FraudShield AI Backend is running on http://localhost:${PORT}`);
    console.log(`📡 Ready to analyze threats and scams.`);
});
