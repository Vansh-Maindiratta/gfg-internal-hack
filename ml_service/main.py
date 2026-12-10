from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

from predictor import SavingsPredictor

predictor: SavingsPredictor | None = None


@asynccontextmanager
async def lifespan(_app: FastAPI):
    global predictor
    try:
        predictor = SavingsPredictor()
    except FileNotFoundError:
        predictor = None
    yield
    predictor = None


app = FastAPI(title="Sprout Savings Estimator", version="1.0.0", lifespan=lifespan)


class PredictionRequest(BaseModel):
    monthly_income: float = Field(ge=0, le=10_000_000)
    additional_income: float = Field(default=0, ge=0, le=10_000_000)
    category_spending: dict[str, float] = Field(default_factory=dict)


@app.get("/health")
def health():
    return {"status": "ok", "model_loaded": predictor is not None}


@app.post("/predict")
def predict(request: PredictionRequest):
    if predictor is None:
        raise HTTPException(status_code=503, detail="Model not trained. Run python train_model.py in ml_service.")
    try:
        if any(value < 0 or value > 10_000_000 for value in request.category_spending.values()):
            raise ValueError("Expense amounts must be between ₹0 and ₹10,000,000.")
        return predictor.predict(request.monthly_income, request.additional_income, request.category_spending)
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
