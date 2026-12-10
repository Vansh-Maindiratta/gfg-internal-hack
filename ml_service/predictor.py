from __future__ import annotations

from pathlib import Path

import joblib

from preprocessing import build_inference_features

MODEL_PATH = Path(__file__).resolve().parent / "models" / "student_savings.joblib"


class SavingsPredictor:
    def __init__(self, model_path: Path = MODEL_PATH):
        if not model_path.exists():
            raise FileNotFoundError("Trained model is missing. Run python train_model.py first.")
        self.bundle = joblib.load(model_path)

    def predict(self, monthly_income: float, additional_income: float, category_spending: dict[str, float] | None = None) -> dict:
        features, income_total = build_inference_features(monthly_income, additional_income, category_spending)
        raw_rate = float(self.bundle["model"].predict(features[self.bundle["feature_columns"]])[0])
        # A modeled deficit is never presented as investable savings. Bound a
        # positive estimate to the actual profile income as a second guardrail.
        savings_rate = min(1.0, max(0.0, raw_rate))
        predicted_savings = round(income_total * savings_rate, 2)
        return {
            "predicted_savings": predicted_savings,
            "savings_rate": round(savings_rate, 5),
            "model_version": self.bundle["model_version"],
            "evaluation": self.bundle["evaluation"],
            "interpretation": "Cross-sectional estimate scaled to profile income; not a guarantee of future savings.",
        }
