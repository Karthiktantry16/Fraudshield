import os
import pandas as pd
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.naive_bayes import MultinomialNB
from sklearn.pipeline import Pipeline
import joblib

def train_model():
    print("--- FraudShield AI: Starting Model Training ---")
    
    # Path to dataset
    dataset_path = os.path.join(os.path.dirname(__file__), "dataset.csv")
    if not os.path.exists(dataset_path):
        print(f"Error: Dataset not found at {dataset_path}")
        return

    # Load dataset
    print(f"Loading dataset from {dataset_path}...")
    df = pd.read_csv(dataset_path)
    
    X = df['text']
    y = df['label']
    
    print(f"Loaded {len(df)} samples. Class distribution:")
    print(df['label'].value_counts())
    
    # Create text classification pipeline: TF-IDF Vectorizer + Multinomial Naive Bayes
    pipeline = Pipeline([
        ('vectorizer', TfidfVectorizer(
            lowercase=True, 
            stop_words='english', 
            ngram_range=(1, 2),
            use_idf=True
        )),
        ('classifier', MultinomialNB(alpha=0.1)) # Small alpha for smoothing with sparse data
    ])
    
    print("Training model...")
    pipeline.fit(X, y)
    
    # Save the pipeline to disk
    model_path = os.path.join(os.path.dirname(__file__), "model.pkl")
    print(f"Saving model pipeline to {model_path}...")
    joblib.dump(pipeline, model_path)
    
    # Quick self-verification test
    test_texts = [
        "Urgent: Your account is blocked. Verify KYC now at http://bank.com",
        "Hi, are we meeting for coffee today at 5?"
    ]
    
    print("\n--- Running Quick Self-Tests ---")
    predictions = pipeline.predict(test_texts)
    probabilities = pipeline.predict_proba(test_texts)
    
    for text, pred, prob in zip(test_texts, predictions, probabilities):
        prob_score = prob[1] if pred == 'fraud' else prob[0]
        print(f"Input: '{text}'")
        print(f"Prediction: {pred.upper()} (Confidence: {prob_score * 100:.2f}%)")
        print("-" * 30)

    print("\nTraining complete! FraudShield AI model is ready.")

if __name__ == "__main__":
    train_model()
