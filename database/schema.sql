-- MySQL Schema for FraudShield AI scans log
CREATE DATABASE IF NOT EXISTS fraudshield_db;
USE fraudshield_db;

CREATE TABLE IF NOT EXISTS scans (
    id INT AUTO_INCREMENT PRIMARY KEY,
    type VARCHAR(20) NOT NULL,            -- 'message', 'url', or 'transaction'
    input_text TEXT NOT NULL,             -- The scanned SMS, Email, URL, Transaction, etc.
    risk_score INT NOT NULL,              -- Risk score from 0 to 100
    status VARCHAR(20) NOT NULL,          -- 'Safe', 'Suspicious', or 'Fraud'
    explanation TEXT NOT NULL,            -- Human-readable explainable security breakdown
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
