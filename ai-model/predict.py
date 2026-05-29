import os
import re
import json
from flask import Flask, request, jsonify
import joblib

app = Flask(__name__)

# Load model pipeline
MODEL_PATH = os.path.join(os.path.dirname(__file__), "model.pkl")
pipeline = None

if os.path.exists(MODEL_PATH):
    try:
        print(f"Loading AI Model from {MODEL_PATH}...")
        pipeline = joblib.load(MODEL_PATH)
        print("AI Model loaded successfully!")
    except Exception as e:
        print(f"Error loading model: {e}. Falling back to Rule-Based Heuristics.")
else:
    print("Warning: model.pkl not found! Running in Rule-Based Heuristics Mode.")

# Heuristic backup model for high-reliability hackathon demos
def analyze_heuristics(text):
    text_lower = text.lower()
    risk_score = 0
    reasons = []
    
    # Core indicators
    if re.search(r'\b(otp|one time password|verification code|pin)\b', text_lower):
        risk_score += 40
        reasons.append("Requests secret OTP, PIN, or verification code.")
        
    if re.search(r'\b(blocked|suspended|deactivated|expire|unblock|unpaid|pending)\b', text_lower):
        risk_score += 25
        reasons.append("Uses high-urgency words or threat of account suspension.")
        
    if re.search(r'\b(lottery|won|reward|cash prize|gift|claim|expire today|free iphone)\b', text_lower):
        risk_score += 30
        reasons.append("Promises suspicious lotteries, high-value rewards, or free gifts.")
        
    if re.search(r'http[s]?://(?:[a-zA-Z]|[0-9]|[$-_@.&+]|[!*\(\),]|(?:%[0-9a-fA-F][0-9a-fA-F]))+', text_lower):
        risk_score += 20
        reasons.append("Contains a web link. Scammers use fake links to steal accounts.")
        
    if re.search(r'\b(upi|gpay|paytm|phonepe|send money|transfer)\b', text_lower):
        risk_score += 20
        reasons.append("Asks for immediate payment, UPI transfer, or financial transaction.")

    # Limit risk score to 95 max under heuristics
    risk_score = min(risk_score, 95)
    
    if risk_score >= 60:
        status = "Fraud"
        explanation = f"High Risk Alert! {reasons[0]}" if reasons else "This message matches common scam and phishing profiles."
    elif risk_score >= 25:
        status = "Suspicious"
        explanation = f"Suspicious Alert. {reasons[0]}" if reasons else "This message shows some indicators of social engineering."
    else:
        status = "Safe"
        explanation = "No standard indicators of fraud or phishing detected. However, always verify unknown sources."
        risk_score = max(5, risk_score)  # baseline risk for unknown messages
        
    return {
        "status": status,
        "riskScore": risk_score,
        "explanation": explanation,
        "mode": "Heuristics (Backup)"
    }

@app.route("/predict", methods=["POST"])
def predict():
    data = request.get_json(silent=True) or {}
    text = data.get("text", "").strip()
    
    if not text:
        return jsonify({"error": "No input text provided"}), 400
        
    # AI model inference if loaded
    if pipeline is not None:
        try:
            pred = pipeline.predict([text])[0]
            prob = pipeline.predict_proba([text])[0]
            
            # Map classes and extract score
            # Safe class vs Fraud class
            classes = pipeline.classes_
            fraud_idx = list(classes).index('fraud') if 'fraud' in classes else -1
            
            if fraud_idx != -1:
                risk_score = int(prob[fraud_idx] * 100)
            else:
                risk_score = 90 if pred == 'fraud' else 10
                
            # Post-process explanation
            if risk_score >= 70:
                status = "Fraud"
                # Determine context to make a beautiful simple explanation
                text_lower = text.lower()
                if "kyc" in text_lower or "block" in text_lower or "bank" in text_lower:
                    explanation = "This is a bank phishing scam. Attackers are trying to steal your bank login credentials or card numbers by threatening to freeze your account."
                elif "lottery" in text_lower or "won" in text_lower or "prize" in text_lower:
                    explanation = "This is a lottery/reward scam. They are attempting to lure you with money to trick you into paying a fake registration fee or sharing private data."
                elif "electricity" in text_lower or "bill" in text_lower or "power" in text_lower:
                    explanation = "This is an utility bill scam. They are creating fake urgency to frighten you into sending money immediately via a phone call or quick link."
                elif "otp" in text_lower or "verification" in text_lower or "pin" in text_lower:
                    explanation = "This is a secret code harvesting scam. No official support will ever ask for your OTP or SMS verification code. Sharing it gives them access to your apps."
                else:
                    explanation = "High risk of fraud detected! This message uses high-urgency words and suspicious links commonly designed to steal your credentials or money."
            elif risk_score >= 35:
                status = "Suspicious"
                explanation = "This message seems unusual and contains minor indicators of social engineering. Verify the sender's identity through official channels before proceeding."
            else:
                status = "Safe"
                explanation = "No indicators of phishing or fraud found. The text patterns match typical safe communications."
                
            # If the model makes a mistake, overlay heuristic checks to protect users
            # (e.g. if the model thinks "send me OTP" is safe, override it!)
            heuristic_check = analyze_heuristics(text)
            if heuristic_check["status"] in ["Fraud", "Suspicious"] and status == "Safe":
                status = heuristic_check["status"]
                risk_score = max(risk_score, heuristic_check["riskScore"])
                explanation = heuristic_check["explanation"] + " (Model reinforced by heuristics)"
                
            return jsonify({
                "status": status,
                "riskScore": risk_score,
                "explanation": explanation,
                "mode": "AI Engine"
            })
            
        except Exception as e:
            print(f"Error in model prediction: {e}. Falling back to heuristics.")
            return jsonify(analyze_heuristics(text))
            
    else:
        # Fall back to heuristic rule based engine
        return jsonify(analyze_heuristics(text))

# Simple CORS header injection for all responses
@app.after_request
def add_cors_headers(response):
    response.headers["Access-Control-Allow-Origin"] = "*"
    response.headers["Access-Control-Allow-Headers"] = "Content-Type,Authorization"
    response.headers["Access-Control-Allow-Methods"] = "POST,GET,OPTIONS"
    return response

if __name__ == "__main__":
    print("Starting FraudShield AI prediction service...")
    app.run(port=5000, debug=True)
