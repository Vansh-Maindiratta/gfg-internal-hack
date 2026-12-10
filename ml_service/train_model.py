from __future__ import annotations

import argparse
import json
from pathlib import Path

import joblib
import numpy as np
from sklearn.linear_model import LinearRegression
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
from sklearn.model_selection import train_test_split

from preprocessing import DATASET_PATH, MODEL_VERSION, analyze_dataset, build_training_data

SERVICE_DIR = Path(__file__).resolve().parent
MODEL_PATH = SERVICE_DIR / "models" / "student_savings.joblib"
METRICS_PATH = SERVICE_DIR / "models" / "metrics.json"


def train(dataset_path: Path = DATASET_PATH) -> dict:
    data, diagnostics = analyze_dataset(dataset_path)
    features, savings_rate, income_total = build_training_data(data)
    x_train, x_test, rate_train, rate_test, income_train, income_test = train_test_split(
        features,
        savings_rate,
        income_total,
        test_size=0.2,
        random_state=42,
    )

    # Cap only the training target's extreme 1% tails. Plausible negative
    # savings remain in the data and the held-out evaluation remains untouched.
    lower, upper = rate_train.quantile([0.01, 0.99]).tolist()
    clipped_train = rate_train.clip(lower=lower, upper=upper)
    model = LinearRegression()
    model.fit(x_train, clipped_train)

    predicted_rate = model.predict(x_test)
    actual_savings = rate_test.to_numpy() * income_test.to_numpy()
    predicted_savings = predicted_rate * income_test.to_numpy()
    evaluation = {
        "r2": round(float(r2_score(actual_savings, predicted_savings)), 4),
        "mae": round(float(mean_absolute_error(actual_savings, predicted_savings)), 2),
        "rmse": round(float(np.sqrt(mean_squared_error(actual_savings, predicted_savings))), 2),
        "unit": "dataset amount units; the source does not specify a currency",
        "test_rows": int(len(x_test)),
    }
    # Report the clipping bounds and input choices alongside the model for
    # reproducibility and to make its limited cross-sectional source clear.
    bundle = {
        "model": model,
        "feature_columns": list(features.columns),
        "model_version": MODEL_VERSION,
        "target_rate_clip": [float(lower), float(upper)],
        "evaluation": evaluation,
    }
    MODEL_PATH.parent.mkdir(parents=True, exist_ok=True)
    joblib.dump(bundle, MODEL_PATH)

    feature_notes = (
        "The CSV contains one row per student profile, not dated monthly history. "
        "Savings rate is (monthly_income + financial_aid - recurring expenses) / total income. "
        "The unspecified-period tuition field is excluded. To avoid target leakage, LinearRegression "
        "uses only financial-aid share and recurring-expense composition shares, not raw income, "
        "aid, expense totals, tuition, or the derived savings value. The app scales the predicted "
        "rate by the student's own profile income in rupees."
    )
    report = {
        "model_version": MODEL_VERSION,
        "dataset": diagnostics,
        "selected_features": list(features.columns),
        "target": "Savings rate, converted to the dataset's monthly savings amount for evaluation.",
        "target_outlier_clipping": {
            "method": "Training target clipped to the training split's 1st and 99th percentiles; held-out rows are not clipped.",
            "lower_rate": round(float(lower), 5),
            "upper_rate": round(float(upper), 5),
        },
        "feature_notes": feature_notes,
        "evaluation": evaluation,
        "model_path": "ml_service/models/student_savings.joblib",
    }
    METRICS_PATH.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps(report, indent=2))
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Train the Sprout student savings Linear Regression model.")
    parser.add_argument("--dataset", type=Path, default=DATASET_PATH, help="Path to the supplied student spending CSV")
    arguments = parser.parse_args()
    train(arguments.dataset)
