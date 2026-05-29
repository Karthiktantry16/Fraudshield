# FraudShield AI - Cybersecurity Guardian for First-Time Digital Users

**FraudShield AI** is an advanced, high-reliability, and premium-looking cybersecurity hackathon prototype designed to protect new internet users (elderly, rural populations, and first-time smartphone owners) from digital traps: phishing links, utility bill scams, UPI payment frauds, fake gift card tricks, and social engineering texts.

Built using React + Tailwind for a glassmorphic dark-mode dashboard, Node/Express for robust REST APIs, and a Python Scikit-Learn TF-IDF classifier, this system identifies scam message indicators in real-time, calculates a consolidated Risk Score (0-100), offers VirusTotal and Google Safe Browsing reputation feeds, and explains risks in **simple, non-technical plain language**.

---

## 🚀 Key Architectural Strengths

1. **Dual AI & Heuristic Core**: The platform uses a Scikit-Learn Multinomial Naive Bayes text model trained on typical SMS spam and phishing attempts. To guarantee 100% resilience, the model is supplemented by a Node.js structural heuristics checker (typosquatting checks, suspicious cheap TLD tracking, IP-link alerts, and brand spoofing filters).
2. **Beginner-Friendly Threat Translate**: Standard antivirus systems show confusing logs like "403 Phishing Match". FraudShield AI converts these into extremely direct advice: *"This is a bank phishing scam trying to steal your card. Do not click. Block this sender immediately."*
3. **Double Fallback Architecture (Demo-Proof)**:
   - **Database Fallback**: If a live MySQL server is not active during evaluation, the server seamlessly shifts to a localized JSON file ledger (`scans_fallback.json`), maintaining full analytics logging.
   - **Cybersecurity APIs Fallback**: If Google Safe Browsing or VirusTotal API keys are omitted in `.env`, the system runs a deep heuristic analyzer that behaves dynamically and accurately for the live demo.

---

## 📂 Folder Architecture

```text
fraudshield-ai/
 ├─ database/
 │   └─ schema.sql                 # MySQL Table Schema for Logs
 ├─ ai-model/
 │   ├─ dataset.csv                # SMS/Email scam vs safe corpus
 │   ├─ train.py                   # Scikit-learn Pipeline Training
 │   ├─ predict.py                 # Flask inference microservice (Port 5000)
 │   └─ model.pkl                  # Serialized trained TF-IDF classifier
 ├─ backend/
 │   ├─ routes/
 │   │   └─ analyze.js             # API endpoints (text/URL checker + DB storage)
 │   ├─ data/
 │   │   └─ scans_fallback.json    # JSON ledger (active in offline database mode)
 │   ├─ .env                       # App keys & port configs
 │   ├─ package.json               # Express dependencies
 │   └─ server.js                  # Entry server (Port 3001)
 └─ frontend/
     ├─ src/
     │   ├─ App.jsx                # Responsive glassmorphic Dashboard
     │   ├─ index.css              # Custom neon styling & scrollbars
     │   └─ main.jsx               # React Vite entry point
     ├─ package.json               # Client-side node libraries
     ├─ tailwind.config.js         # Security theme colors
     ├─ postcss.config.js          # Autoprefixer settings
     ├─ vite.config.js             # Proxy hooks pointing /api -> port 3001
     └─ index.html                 # HTML Layout with Outfit & Inter fonts
```

---

## ⚡ Step-by-Step Local Setup

Follow these simple commands to start the entire ecosystem in minutes.

### 1. Start the AI Inference Engine
From your terminal, navigate to the `ai-model` directory, install packages, and train the model:
```bash
cd ai-model
pip install pandas scikit-learn joblib flask

# Train the model (produces model.pkl)
python train.py

# Launch the inference service on http://localhost:5000
python predict.py
```

### 2. Launch the Express Backend API
Open a separate terminal window, navigate to `backend`, configure settings, and spin up Express:
```bash
cd backend
npm install

# Start Node API on http://localhost:3001
npm start
```
*(Note: If MySQL is not running or credentials in `.env` are blank, the backend automatically transitions to local JSON file logging! No config headaches).*

### 3. Spin up the React Frontend Dashboard
Open a third terminal window, navigate to the `frontend` folder, install libraries, and run the developer preview:
```bash
cd frontend
npm install

# Start Vite React server on http://localhost:3000
npm run dev
```

Open your browser to `http://localhost:3000` to interact with **FraudShield AI**!

---

## 🧪 Quick Test Scenarios (Demo Presets)
To show the judges how the machine learning and cybersecurity APIs perform:
* **SMS Phishing**: *"Your bank card will be suspended today. Verify your identity immediately on https://sbi-verification.xyz to prevent account closure."* (Returns: **FRAUD ALERT, Risk Score > 90%**).
* **Payment Urgency Scam**: *"Your electricity connection is unpaid. Power supply cut at 9:30 tonight. Call department helpline at 9876543210 immediately."* (Returns: **FRAUD ALERT, Risk Score > 80%**).
* **Safe Text**: *"Hi Suresh, is our meeting still scheduled at 3 PM in the main office?"* (Returns: **VERIFIED SAFE, Risk Score < 10%**).
* **Fake Brand Link**: Paste `http://paytm-kyc-points.xyz/login` in the URL scanner (Returns: **DANGEROUS LINK, Risk Score > 90%** due to suspicious TLD and brand spoofing).
