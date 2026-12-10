import unittest

from preprocessing import build_inference_features
from predictor import SavingsPredictor


class SavingsPredictionTests(unittest.TestCase):
    def test_features_are_composition_shares_and_do_not_use_expense_scale(self):
        first, first_income = build_inference_features(1000, 200, {"Food": 200, "Housing": 300})
        second, second_income = build_inference_features(1000, 200, {"Food": 2000, "Housing": 3000})
        self.assertEqual(first_income, 1200)
        self.assertEqual(second_income, 1200)
        self.assertEqual(first.iloc[0].to_dict(), second.iloc[0].to_dict())
        self.assertAlmostEqual(first.iloc[0]["expense_share_food"], 0.4)

    def test_negative_financial_inputs_are_rejected(self):
        with self.assertRaises(ValueError):
            build_inference_features(1000, 0, {"Food": -1})

    def test_prediction_is_non_negative_and_bounded_by_profile_income(self):
        predictor = SavingsPredictor()
        result = predictor.predict(1000, 0, {"Food": 100, "Housing": 300})
        self.assertGreaterEqual(result["predicted_savings"], 0)
        self.assertLessEqual(result["predicted_savings"], 1000)

    def test_negative_model_savings_are_clamped_to_zero(self):
        result = SavingsPredictor().predict(1000, 0, {})
        self.assertEqual(result["predicted_savings"], 0)
        self.assertEqual(result["savings_rate"], 0)


if __name__ == "__main__":
    unittest.main()
