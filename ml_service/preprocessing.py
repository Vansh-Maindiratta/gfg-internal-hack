from __future__ import annotations

from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

MODEL_VERSION = "student-savings-linear-regression-v1"
INCOME_COLUMN = "monthly_income"
AID_COLUMN = "financial_aid"
TUITION_COLUMN = "tuition"
RECURRING_EXPENSE_COLUMNS = [
    "housing",
    "food",
    "transportation",
    "books_supplies",
    "entertainment",
    "personal_care",
    "technology",
    "health_wellness",
    "miscellaneous",
]
FEATURE_COLUMNS = [
    "financial_aid_share",
    "expense_share_housing",
    "expense_share_food",
    "expense_share_transportation",
    "expense_share_education",
    "expense_share_entertainment",
    "expense_share_health",
    "expense_share_other",
]

DATASET_PATH = Path(__file__).resolve().parent.parent / "student_spending (1).csv"


def analyze_dataset(path: Path = DATASET_PATH) -> tuple[pd.DataFrame, dict[str, Any]]:
    """Load and inspect the supplied cross-sectional profile dataset."""
    raw_data = pd.read_csv(path)
    data = raw_data.copy()
    data_types = {str(column): str(dtype) for column, dtype in raw_data.dtypes.items()}
    original_shape = list(data.shape)
    unnamed_columns = [column for column in data.columns if str(column).startswith("Unnamed:") or str(column).strip() == ""]
    data = data.drop(columns=unnamed_columns)

    required = [INCOME_COLUMN, AID_COLUMN, TUITION_COLUMN, *RECURRING_EXPENSE_COLUMNS]
    missing_columns = sorted(set(required) - set(data.columns))
    if missing_columns:
        raise ValueError(f"Dataset is missing required financial columns: {', '.join(missing_columns)}")

    numeric_columns = [column for column in data.columns if pd.api.types.is_numeric_dtype(data[column])]
    categorical_columns = [column for column in data.columns if column not in numeric_columns]
    missing_values = {str(key): int(value) for key, value in data.isna().sum().items()}
    duplicates = int(data.duplicated().sum())

    financial_columns = [INCOME_COLUMN, AID_COLUMN, TUITION_COLUMN, *RECURRING_EXPENSE_COLUMNS]
    for column in financial_columns:
        data[column] = pd.to_numeric(data[column], errors="coerce")

    complete = data.dropna(subset=financial_columns)
    invalid_financial = int(
        ((complete[INCOME_COLUMN] <= 0) | (complete[financial_columns] < 0).any(axis=1)).sum()
    )
    data = data.drop_duplicates().dropna(subset=financial_columns)
    data = data[(data[INCOME_COLUMN] > 0) & ~(data[financial_columns] < 0).any(axis=1)].copy()

    ranges = {
        column: {"min": float(data[column].min()), "max": float(data[column].max())}
        for column in numeric_columns
        if column in data.columns and not data.empty
    }
    categories = {
        column: sorted(str(value) for value in data[column].dropna().unique().tolist())
        for column in categorical_columns
    }
    diagnostics = {
        "source": path.name,
        "original_shape": original_shape,
        "columns": [str(column) for column in pd.read_csv(path, nrows=0).columns],
        "data_types": data_types,
        "numeric_columns": numeric_columns,
        "categorical_columns": categorical_columns,
        "missing_values": missing_values,
        "duplicate_rows": duplicates,
        "invalid_financial_rows": invalid_financial,
        "clean_rows": int(len(data)),
        "ranges": ranges,
        "categories": categories,
        "tuition_note": "Tuition is present, but its billing period is unspecified; it is excluded from the monthly savings target.",
    }
    return data, diagnostics


def build_training_data(data: pd.DataFrame) -> tuple[pd.DataFrame, pd.Series, pd.Series]:
    """Build leakage-controlled features and the savings-rate target.

    The target uses income and recurring expense totals. Features contain only
    the composition of expenses and the income share represented by aid; raw
    income and expense amounts and the resulting savings total are excluded.
    """
    income_total = data[INCOME_COLUMN] + data[AID_COLUMN]
    expense_total = data[RECURRING_EXPENSE_COLUMNS].sum(axis=1)
    target_rate = (income_total - expense_total) / income_total

    other_expenses = data[["personal_care", "technology", "miscellaneous"]].sum(axis=1)
    denominator = expense_total.replace(0, np.nan)
    feature_data = pd.DataFrame(index=data.index)
    feature_data["financial_aid_share"] = (data[AID_COLUMN] / income_total).fillna(0)
    feature_data["expense_share_housing"] = (data["housing"] / denominator).fillna(0)
    feature_data["expense_share_food"] = (data["food"] / denominator).fillna(0)
    feature_data["expense_share_transportation"] = (data["transportation"] / denominator).fillna(0)
    feature_data["expense_share_education"] = (data["books_supplies"] / denominator).fillna(0)
    feature_data["expense_share_entertainment"] = (data["entertainment"] / denominator).fillna(0)
    feature_data["expense_share_health"] = (data["health_wellness"] / denominator).fillna(0)
    feature_data["expense_share_other"] = (other_expenses / denominator).fillna(0)

    feature_data = feature_data[FEATURE_COLUMNS].astype(float)
    target_rate = target_rate.astype(float)
    income_total = income_total.astype(float)
    if not np.isfinite(feature_data.to_numpy()).all() or not np.isfinite(target_rate.to_numpy()).all():
        raise ValueError("Preprocessing produced a non-finite model value.")
    return feature_data, target_rate, income_total


def build_inference_features(
    monthly_income: float,
    additional_income: float,
    category_spending: dict[str, float] | None = None,
) -> tuple[pd.DataFrame, float]:
    """Map a student's current app data to the same independent model features."""
    values = [monthly_income, additional_income, *((category_spending or {}).values())]
    try:
        numeric_values = [float(value) for value in values]
    except (TypeError, ValueError) as error:
        raise ValueError("Financial inputs must be numeric.") from error
    if any(not np.isfinite(value) or value < 0 for value in numeric_values):
        raise ValueError("Financial inputs must be finite and non-negative.")

    income_total = float(monthly_income) + float(additional_income)
    aid_share = float(additional_income) / income_total if income_total else 0.0
    categories: dict[str, float] = {
        "housing": 0.0,
        "food": 0.0,
        "transportation": 0.0,
        "education": 0.0,
        "entertainment": 0.0,
        "health": 0.0,
        "other": 0.0,
    }
    aliases = {
        "housing": "housing",
        "food": "food",
        "transport": "transportation",
        "transportation": "transportation",
        "education": "education",
        "books_supplies": "education",
        "entertainment": "entertainment",
        "health": "health",
        "health_wellness": "health",
        "other": "other",
        "shopping": "other",
        "bills": "other",
        "personal_care": "other",
        "technology": "other",
        "miscellaneous": "other",
    }
    for name, amount in (category_spending or {}).items():
        bucket = aliases.get(str(name).strip().lower())
        if bucket:
            categories[bucket] += float(amount)
    expense_total = sum(categories.values())
    shares = {name: value / expense_total if expense_total else 0.0 for name, value in categories.items()}
    features = pd.DataFrame([{
        "financial_aid_share": aid_share,
        "expense_share_housing": shares["housing"],
        "expense_share_food": shares["food"],
        "expense_share_transportation": shares["transportation"],
        "expense_share_education": shares["education"],
        "expense_share_entertainment": shares["entertainment"],
        "expense_share_health": shares["health"],
        "expense_share_other": shares["other"],
    }], columns=FEATURE_COLUMNS)
    return features.astype(float), income_total
