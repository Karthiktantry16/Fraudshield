const express = require('express');
const router = express.Router();
const axios = require('axios');
const fs = require('fs');

// Helper to save scan history
async function saveScan(req, type, inputText, riskScore, status, explanation) {
    if (!req.useFallbackDb && req.db) {
        try {
            // Check if scan already exists for this type and input text
            const checkQuery = 'SELECT id FROM scans WHERE type = ? AND input_text = ? LIMIT 1';
            const [existing] = await req.db.query(checkQuery, [type, inputText]);

            if (existing && existing.length > 0) {
                // Update existing record
                const updateQuery = 'UPDATE scans SET risk_score = ?, status = ?, explanation = ?, created_at = CURRENT_TIMESTAMP WHERE id = ?';
                await req.db.query(updateQuery, [riskScore, status, explanation, existing[0].id]);
                console.log(`[DB] Updated existing scan in MySQL: ${inputText.substring(0, 30)}...`);
            } else {
                // Insert new record
                const insertQuery = 'INSERT INTO scans (type, input_text, risk_score, status, explanation) VALUES (?, ?, ?, ?, ?)';
                await req.db.query(insertQuery, [type, inputText, riskScore, status, explanation]);
                console.log(`[DB] Logged new scan to MySQL: ${inputText.substring(0, 30)}...`);
            }
        } catch (dbErr) {
            console.error("[DB] Error writing to MySQL. Falling back to JSON file:", dbErr.message);
            saveToJSON(req.fallbackFilePath, type, inputText, riskScore, status, explanation);
        }
    } else {
        saveToJSON(req.fallbackFilePath, type, inputText, riskScore, status, explanation);
    }
}

// JSON fallback helper
function saveToJSON(filePath, type, inputText, riskScore, status, explanation) {
    try {
        const fileContent = fs.readFileSync(filePath, 'utf8');
        const logs = JSON.parse(fileContent);

        // Find if a log with the same type and input_text already exists
        const existingIdx = logs.findIndex(log => log.type === type && log.input_text === inputText);

        if (existingIdx !== -1) {
            // Remove the existing log so we can move it to the top
            const existingLog = logs.splice(existingIdx, 1)[0];
            existingLog.risk_score = riskScore;
            existingLog.status = status;
            existingLog.explanation = explanation;
            existingLog.created_at = new Date().toISOString();

            logs.unshift(existingLog); // Put it at the top
            console.log(`[JSON] Updated existing scan in file: ${inputText.substring(0, 30)}...`);
        } else {
            // Create a new log with auto-increment ID
            const nextId = logs.length > 0 ? Math.max(...logs.map(l => l.id)) + 1 : 1;
            const newLog = {
                id: nextId,
                type,
                input_text: inputText,
                risk_score: riskScore,
                status,
                explanation,
                created_at: new Date().toISOString()
            };
            logs.unshift(newLog); // Put newest scans on top
            console.log(`[JSON] Logged new scan to file: ${inputText.substring(0, 30)}...`);
        }

        // Cap the size of the history in fallback file to 50 items to keep it clean
        if (logs.length > 50) logs.pop();

        fs.writeFileSync(filePath, JSON.stringify(logs, null, 2));
    } catch (err) {
        console.error("[JSON] Failed to write to JSON fallback:", err.message);
    }
}

// ---------------------------------------------------------------------
// 1. POST /api/analyze - Text scam detection (calls Python Flask AI)
// ---------------------------------------------------------------------
router.post('/analyze', async (req, res, next) => {
    try {
        const { message } = req.body;
        if (!message || message.trim() === "") {
            return res.status(400).json({ error: "Message text is required" });
        }

        console.log(`\n[API] Analyzing message: "${message.substring(0, 40)}..."`);

        let riskScore = 10;
        let status = "Safe";
        let explanation = "This message looks normal and safe. No phishing or social engineering patterns were detected.";
        let mode = "Local Fallback";

        const aiServiceUrl = process.env.AI_SERVICE_URL || 'http://localhost:5000/predict';

        try {
            // Attempt to hit the Python AI service
            const aiResponse = await axios.post(aiServiceUrl, { text: message }, { timeout: 3000 });
            if (aiResponse.data) {
                riskScore = aiResponse.data.riskScore;
                status = aiResponse.data.status;
                explanation = aiResponse.data.explanation;
                mode = aiResponse.data.mode || "AI Model";
            }
        } catch (aiErr) {
            console.warn(`[AI Engine] Microservice offline or timed out. Using Node heuristics fallback: ${aiErr.message}`);

            // Fast Node-side heuristics if Flask is not running
            const msgLower = message.toLowerCase();
            let heuristicRisk = 5;
            let reasons = [];

            if (msgLower.includes("otp") || msgLower.includes("one time password") || msgLower.includes("verification code")) {
                heuristicRisk += 45;
                reasons.push("asking for private security codes (OTP)");
            }
            if (msgLower.includes("blocked") || msgLower.includes("suspend") || msgLower.includes("expired") || msgLower.includes("unblock")) {
                heuristicRisk += 25;
                reasons.push("creating urgency about account suspension");
            }
            if (msgLower.includes("lottery") || msgLower.includes("won") || msgLower.includes("cash prize") || msgLower.includes("reward")) {
                heuristicRisk += 30;
                reasons.push("claiming fake winnings or lotteries");
            }
            if (msgLower.includes("http://") || msgLower.includes("https://") || msgLower.includes(".com") || msgLower.includes(".xyz")) {
                heuristicRisk += 15;
                reasons.push("including an external web link");
            }
            if (msgLower.includes("upi") || msgLower.includes("paytm") || msgLower.includes("gpay") || msgLower.includes("phonepe")) {
                heuristicRisk += 20;
                reasons.push("requesting a digital payment transaction");
            }
            if (msgLower.includes("electricity") || msgLower.includes("disconnected") || msgLower.includes("power supply") || msgLower.includes("unpaid") || msgLower.includes("utility") || msgLower.includes("smart meter")) {
                heuristicRisk += 55;
                reasons.push("threatening immediate disconnection of essential utility services (electricity/water)");
            }
            if ((msgLower.includes("mom") || msgLower.includes("dad") || msgLower.includes("phone got broken") || msgLower.includes("temporary number") || msgLower.includes("relative")) && (msgLower.includes("urgently") || msgLower.includes("transfer") || msgLower.includes("pay"))) {
                heuristicRisk += 50;
                reasons.push("impersonating a family member requesting urgent emergency funds");
            }

            riskScore = Math.min(heuristicRisk, 95);

            if (riskScore >= 60) {
                status = "Fraud";
                explanation = `High Threat Alert! We detected common scam patterns ${reasons.join(" and ")}. Real companies or bank supports will never rush you or ask for sensitive security details like OTPs.`;
            } else if (riskScore >= 25) {
                status = "Suspicious";
                explanation = `Caution. This text contains suspicious triggers, including ${reasons[0] || "unusual wording"}. Do not share personal information or respond until you verify the sender's identity.`;
            } else {
                status = "Safe";
                explanation = "Safe. No standard phishing phrases, OTP threats, or high-risk scam triggers were detected in this message.";
            }
        }

        // Save scan log to DB or File
        await saveScan(req, 'message', message, riskScore, status, explanation);

        return res.json({
            riskScore,
            status,
            explanation,
            analysisEngine: mode
        });

    } catch (err) {
        next(err);
    }
});

// Levenshtein Distance Helper
function getLevenshteinDistance(a, b) {
    if (a.length === 0) return b.length;
    if (b.length === 0) return a.length;
    const matrix = [];
    for (let i = 0; i <= b.length; i++) {
        matrix[i] = [i];
    }
    for (let j = 0; j <= a.length; j++) {
        matrix[0][j] = j;
    }
    for (let i = 1; i <= b.length; i++) {
        for (let j = 1; j <= a.length; j++) {
            if (b.charAt(i - 1) === a.charAt(j - 1)) {
                matrix[i][j] = matrix[i - 1][j - 1];
            } else {
                matrix[i][j] = Math.min(
                    matrix[i - 1][j - 1] + 1, // substitution
                    Math.min(
                        matrix[i][j - 1] + 1, // insertion
                        matrix[i - 1][j] + 1  // deletion
                    )
                );
            }
        }
    }
    return matrix[b.length][a.length];
}

const targetBrands = [
    { name: 'paytm', officialDomains: ['paytm.com'] },
    { name: 'phonepe', officialDomains: ['phonepe.com'] },
    { name: 'gpay', officialDomains: ['gpay.app'] },
    { name: 'google', officialDomains: ['google.com', 'google.co.in', 'google.co', 'google.net'] },
    { name: 'sbi', officialDomains: ['sbi.co.in', 'onlinesbi.sbi'] },
    { name: 'hdfc', officialDomains: ['hdfcbank.com'] },
    { name: 'icici', officialDomains: ['icicibank.com'] },
    { name: 'amazon', officialDomains: ['amazon.com', 'amazon.in', 'amazon.co.uk'] },
    { name: 'netflix', officialDomains: ['netflix.com'] },
    { name: 'facebook', officialDomains: ['facebook.com'] },
    { name: 'instagram', officialDomains: ['instagram.com'] },
    { name: 'microsoft', officialDomains: ['microsoft.com'] },
    { name: 'apple', officialDomains: ['apple.com'] }
];

function checkBrandSpoofing(rawHostname) {
    const rawHostnameLower = rawHostname.toLowerCase();

    // Helper to normalize lookalike characters
    const normalize = (str) => {
        return str.toLowerCase()
            .replace(/0/g, 'o')
            .replace(/1/g, 'i')
            .replace(/l/g, 'i')
            .replace(/8/g, 'b')
            .replace(/3/g, 'e')
            .replace(/4/g, 'a')
            .replace(/5/g, 's')
            .replace(/vv/g, 'w')
            .replace(/rn/g, 'm')
            .replace(/cl/g, 'd')
            .replace(/[^a-z0-9]/g, ''); // strip hyphens, dots, etc.
    };

    const normalizedHost = normalize(rawHostnameLower);

    for (const brand of targetBrands) {
        const normalizedBrand = normalize(brand.name);

        // 1. Check normalized lookalike match
        if (normalizedHost.includes(normalizedBrand)) {
            // Check if the raw domain exactly matches one of the lowercase official domains
            const isExactlyOfficial = brand.officialDomains.some(official => {
                return rawHostname === official || rawHostname.endsWith('.' + official);
            });

            if (!isExactlyOfficial) {
                return {
                    isSpoofed: true,
                    brandName: brand.name.toUpperCase(),
                    reason: `Impersonates trusted brand ${brand.name.toUpperCase()} using a deceptive lookalike address.`
                };
            }
        }
    }

    // 2. Check Levenshtein distance on domain label parts
    const parts = rawHostnameLower.split('.');
    const tlds = ['com', 'in', 'co', 'org', 'net', 'xyz', 'info', 'app', 'club', 'site', 'online', 'top', 'free'];

    for (const part of parts) {
        if (tlds.includes(part) || part.length < 3) continue;

        for (const brand of targetBrands) {
            const dist = getLevenshteinDistance(part, brand.name);
            if (dist > 0 && dist <= 2) {
                // If it's very close but not the exact lowercase official domain
                const isExactlyOfficial = brand.officialDomains.some(official => {
                    return rawHostname === official || rawHostname.endsWith('.' + official);
                });

                if (!isExactlyOfficial) {
                    return {
                        isSpoofed: true,
                        brandName: brand.name.toUpperCase(),
                        reason: `Uses a deceptive domain spelling ('${part}') extremely similar to the trusted brand ${brand.name.toUpperCase()}.`
                    };
                }
            }
        }
    }

    return { isSpoofed: false };
}

// ---------------------------------------------------------------------
// 2. POST /api/check-url - Phishing URL detection (Heuristics + VT/Google)
// ---------------------------------------------------------------------
router.post('/check-url', async (req, res, next) => {
    try {
        let { url } = req.body;
        if (!url || url.trim() === "") {
            return res.status(400).json({ error: "URL is required" });
        }

        url = url.trim();
        console.log(`\n[API] Scanning URL: "${url}"`);

        // Phase 1: Local Heuristics Checking
        let heuristicRisk = 0;
        const details = [];
        const urlLower = url.toLowerCase();

        // 1. HTTPS Check
        if (urlLower.startsWith('http://')) {
            heuristicRisk += 25;
            details.push("Lacks secure connection (uses 'http' instead of 'https').");
        } else if (!urlLower.startsWith('https://')) {
            heuristicRisk += 15;
            details.push("Missing connection protocol.");
            // Normalize for parser
            url = 'http://' + url;
        }

        // Parse hostname
        let hostname = "";
        try {
            const parsedUrl = new URL(url);
            hostname = parsedUrl.hostname;
        } catch (e) {
            // Regex fallback if URL constructor fails
            const match = urlLower.match(/^(?:https?:\/\/)?(?:www\.)?([^\/]+)/);
            hostname = match ? match[1] : urlLower;
        }

        // Extract raw hostname before any lowercase normalization for case spoofing check
        const rawHostMatch = url.match(/^(?:https?:\/\/)?(?:www\.)?([^\/:]+)/);
        const rawHostname = rawHostMatch ? rawHostMatch[1] : url;

        // 2. High-Risk TLD (Top-Level Domain) Analysis
        const suspiciousTlds = ['.xyz', '.top', '.free', '.gq', '.tk', '.ml', '.ga', '.cf', '.club', '.info', '.work', '.click', '.bid', '.date', '.download', '.site', '.online'];
        const matchedTld = suspiciousTlds.find(tld => hostname.endsWith(tld));
        if (matchedTld) {
            heuristicRisk += 30;
            details.push(`Uses a cheap/suspicious web domain ending (${matchedTld}), commonly registered by hackers.`);
        }

        // 3. Typosquatting / Brand impersonation checks
        const spoofResult = checkBrandSpoofing(rawHostname);
        let brandImpersonated = false;
        if (spoofResult.isSpoofed) {
            brandImpersonated = true;
            heuristicRisk += 70;
            details.push(spoofResult.reason);
        }

        // 4. IP-address based URL
        const ipPattern = /^(?:[0-9]{1,3}\.){3}[0-9]{1,3}$/;
        if (ipPattern.test(hostname)) {
            heuristicRisk += 35;
            details.push("Uses a raw IP address directly. Legitimate platforms almost always use readable web domain names.");
        }

        // 5. Keyword indicators in subdomain/path
        const maliciousKeywords = ['login', 'secure', 'signin', 'verification', 'verify', 'update', 'kyc', 'account', 'banking', 'support', 'free', 'gift', 'claim', 'refund', 'invoice'];
        const foundKeywords = [];
        maliciousKeywords.forEach(word => {
            if (urlLower.includes(word)) {
                // Ignore if it's the actual official domain
                if (!brandImpersonated && hostname.includes(word)) {
                    heuristicRisk += 15;
                    foundKeywords.push(word);
                }
            }
        });

        if (foundKeywords.length > 0) {
            details.push(`Contains urgent/phishing keywords in the address: ${foundKeywords.join(', ')}.`);
        }

        // Phase 2: External API Integrity Checks (with fallbacks)
        let vtDetections = 0;
        let isGsbDangerous = false;
        let apiUsed = false;

        // A. Google Safe Browsing Integration
        const gsbApiKey = process.env.GOOGLE_SAFE_BROWSING_API_KEY;
        if (gsbApiKey) {
            try {
                console.log("[GSB API] Checking URL reputation...");
                const gsbEndpoint = `https://safebrowsing.googleapis.com/v4/threatMatches:find?key=${gsbApiKey}`;
                const gsbPayload = {
                    client: { clientId: "fraudshield-ai", clientVersion: "1.0.0" },
                    threatInfo: {
                        threatTypes: ["MALWARE", "SOCIAL_ENGINEERING", "UNWANTED_SOFTWARE", "POTENTIALLY_HARMFUL_APPLICATION"],
                        platformTypes: ["ANY_PLATFORM"],
                        threatEntryTypes: ["URL"],
                        threatEntries: [{ url }]
                    }
                };
                const gsbRes = await axios.post(gsbEndpoint, gsbPayload);
                if (gsbRes.data && gsbRes.data.matches && gsbRes.data.matches.length > 0) {
                    isGsbDangerous = true;
                    details.push("🚨 Confirmed DANGEROUS by Google Safe Browsing registry.");
                    console.log("[GSB API] Threat Match Found!");
                }
                apiUsed = true;
            } catch (apiErr) {
                console.warn("[GSB API] Request failed or key invalid, relying on local heuristics.");
            }
        }

        // B. VirusTotal API Integration
        const vtApiKey = process.env.VIRUSTOTAL_API_KEY;
        if (vtApiKey) {
            try {
                console.log("[VirusTotal API] Checking URL reputation...");
                // VirusTotal API v3 requires URL to be submitted or hashed
                // For direct check, base64 encode without padding
                const urlBase64 = Buffer.from(url).toString('base64').replace(/=/g, '');
                const vtRes = await axios.get(`https://www.virustotal.com/api/v3/urls/${urlBase64}`, {
                    headers: { 'x-apikey': vtApiKey }
                });

                if (vtRes.data && vtRes.data.data && vtRes.data.data.attributes) {
                    const stats = vtRes.data.data.attributes.last_analysis_stats;
                    vtDetections = (stats.malicious || 0) + (stats.phishing || 0);
                    if (vtDetections > 0) {
                        details.push(`🚨 Detected as malicious by ${vtDetections} antivirus scanner(s) on VirusTotal.`);
                        console.log(`[VirusTotal API] Malicious detections: ${vtDetections}`);
                    }
                }
                apiUsed = true;
            } catch (apiErr) {
                console.warn("[VirusTotal API] Request failed or key invalid, relying on local heuristics.");
            }
        }

        // Final score compounding
        let finalRiskScore = heuristicRisk;
        if (isGsbDangerous) {
            finalRiskScore = Math.max(finalRiskScore, 98);
        } else if (vtDetections > 0) {
            // Compound score based on number of security engines flagged
            const boost = vtDetections * 20;
            finalRiskScore = Math.max(finalRiskScore, Math.min(60 + boost, 99));
        }

        finalRiskScore = Math.min(finalRiskScore, 100);
        finalRiskScore = Math.max(finalRiskScore, hostname ? 4 : 0); // Baseline risk

        // Generate user friendly explainers
        let status = "Safe";
        let explanation = "";

        if (finalRiskScore >= 70) {
            status = "Dangerous";
            explanation = `DO NOT CLICK THIS LINK! This web address has a extremely high risk of being a scam. Indicators show it ${details.join(' Also, it ')} Cybercriminals create pages that look exactly like your bank or service to steal your passwords and drain your money.`;
        } else if (finalRiskScore >= 30) {
            status = "Suspicious";
            explanation = `Use Caution. This web address shows suspicious signals: ${details[0] || "unusual formatting"}. It is highly recommended that you search for the company's official website on Google instead of clicking this link.`;
        } else {
            status = "Safe";
            explanation = "This URL looks clean. It uses secure HTTPS encryption and shows no typical patterns of typosquatting or malicious brand spoofing.";
        }

        // Save scan log to DB or File
        await saveScan(req, 'url', url, finalRiskScore, status, explanation);

        return res.json({
            url,
            hostname,
            riskScore: finalRiskScore,
            status,
            explanation,
            analysisDetails: details,
            apiTriggered: apiUsed
        });

    } catch (err) {
        next(err);
    }
});

// ---------------------------------------------------------------------
// 2.5. POST /api/check-transaction - Transaction fraud heuristics
// ---------------------------------------------------------------------
router.post('/check-transaction', async (req, res, next) => {
    try {
        const { transactionId, amount, time } = req.body;

        if (!transactionId || transactionId.trim() === "") {
            return res.status(400).json({ error: "Transaction ID is required" });
        }
        if (amount === undefined || amount === null || amount === "") {
            return res.status(400).json({ error: "Amount is required" });
        }

        const txnIdTrimmed = transactionId.trim();
        const amountNum = parseFloat(amount);
        const timeTrimmed = (time || "").trim();

        console.log(`\n[API] Scanning Transaction: ID="${txnIdTrimmed}", Amount=${amountNum}, Time="${timeTrimmed}"`);

        const details = [];
        let heuristicRisk = 10; // Baseline risk

        // 1. Blacklisted ID match
        const blacklistedTxnIds = ['314294829482', '123456789012', '999999999999', '482910482901'];
        const isBlacklisted = blacklistedTxnIds.includes(txnIdTrimmed);
        if (isBlacklisted) {
            heuristicRisk = 98;
            details.push("🚨 Confirmed FRAUD: This Transaction ID is blacklisted and matches known UPI scam campaigns.");
        }

        if (!isBlacklisted) {
            // 2. Format validation (UTR/UPI)
            const upiPattern = /^[0-9]{12}$/;
            if (!upiPattern.test(txnIdTrimmed)) {
                heuristicRisk += 45;
                details.push("Invalid or forged transaction ID format. Official UPI / UTR transaction receipts strictly contain exactly 12 numeric digits. Alphanumeric values or wrong lengths are indicators of fake screenshots.");
            }

            // 3. Amount checks
            if (amountNum % 1000 === 999 || amountNum === 4999 || amountNum === 9999 || amountNum === 19999) {
                heuristicRisk += 25;
                details.push("Suspicious amount pattern (ends in 999). Scammers frequently request these odd amounts (e.g. ₹4,999) to execute fast, unverified peer-to-peer transfers under UPI alert thresholds.");
            } else if (amountNum >= 50000) {
                heuristicRisk += 15;
                details.push("High value transaction (exceeds ₹50,000 threshold), which requires direct voice verification before sending.");
            }

            // 4. Time checks
            let hour = 12; // default
            if (timeTrimmed) {
                const match = timeTrimmed.match(/^(\d{2}):(\d{2})/);
                if (match) {
                    hour = parseInt(match[1]);
                }
            }
            if (hour >= 23 || hour < 5) {
                heuristicRisk += 20;
                details.push("Late-night transaction timing (initiated between 11 PM and 5 AM). Scammers often exploit late-night hours when victims are asleep or rushed to carry out unauthorized digital sweepings.");
            }
        }

        // Limit risk score to 100
        const finalRiskScore = Math.min(heuristicRisk, 100);

        let status = "Safe";
        let explanation = "";

        if (finalRiskScore >= 70) {
            status = "Fraud";
            explanation = `HIGH FRAUD RISK! DO NOT proceed with or trust this transaction. ${details.join(' ')}`;
        } else if (finalRiskScore >= 30) {
            status = "Suspicious";
            explanation = `Use Caution. The transaction raises minor security flags: ${details.join(' ')} Verify the identity of the requester by phone call before sending funds.`;
        } else {
            status = "Safe";
            explanation = "Verified Safe Transaction details. The transaction reference number matches valid 12-digit digital receipts, amount is within safe limits, and timing is outside midnight fraud hours.";
        }

        const formattedInput = `Txn ID: ${txnIdTrimmed} | Amt: ₹${amountNum} | Time: ${timeTrimmed}`;

        // Save scan log to DB or File
        await saveScan(req, 'transaction', formattedInput, finalRiskScore, status, explanation);

        return res.json({
            transactionId: txnIdTrimmed,
            amount: amountNum,
            time: timeTrimmed,
            riskScore: finalRiskScore,
            status,
            explanation,
            analysisDetails: details
        });

    } catch (err) {
        next(err);
    }
});

// ---------------------------------------------------------------------
// 3. GET /api/scans - Fetch scanning history logs
// ---------------------------------------------------------------------
router.get('/scans', async (req, res, next) => {
    try {
        console.log("[API] Fetching scan logs history...");

        if (!req.useFallbackDb && req.db) {
            try {
                const query = 'SELECT * FROM scans ORDER BY created_at DESC LIMIT 30';
                const [rows] = await req.db.query(query);
                return res.json(rows);
            } catch (dbErr) {
                console.error("[DB] Failed reading from MySQL. Falling back to JSON file:", dbErr.message);
            }
        }

        // Fallback to local JSON file
        try {
            const fileContent = fs.readFileSync(req.fallbackFilePath, 'utf8');
            const logs = JSON.parse(fileContent);
            return res.json(logs);
        } catch (err) {
            console.error("[JSON] Failed reading fallback JSON:", err.message);
            return res.json([]);
        }

    } catch (err) {
        next(err);
    }
});

// ---------------------------------------------------------------------
// 4. POST /api/scans - Log any scan type directly (useful for simulations)
// ---------------------------------------------------------------------
router.post('/scans', async (req, res, next) => {
    try {
        const { type, inputText, riskScore, status, explanation } = req.body;
        if (!type || !inputText || riskScore === undefined || !status || !explanation) {
            return res.status(400).json({ error: "Missing required scan parameters" });
        }
        await saveScan(req, type, inputText, riskScore, status, explanation);
        return res.json({ success: true, message: "Scan logged successfully" });
    } catch (err) {
        next(err);
    }
});

module.exports = router;
