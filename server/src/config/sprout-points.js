const pointValue = (key, fallback) => {
  const value = Number(process.env[key])
  return Number.isSafeInteger(value) && value >= 0 && value <= 100000 ? value : fallback
}

export const sproutPointValues = Object.freeze({
  qualifyingDay: pointValue('SPROUT_POINTS_QUALIFYING_DAY', 10),
  milestone3: pointValue('SPROUT_POINTS_MILESTONE_3', 20),
  milestone7: pointValue('SPROUT_POINTS_MILESTONE_7', 50),
  milestone14: pointValue('SPROUT_POINTS_MILESTONE_14', 100),
  milestone21: pointValue('SPROUT_POINTS_MILESTONE_21', 150),
  challenge30: pointValue('SPROUT_POINTS_CHALLENGE_30', 300)
})

export const streakPointMilestones = Object.freeze([
  { days: 3, points: sproutPointValues.milestone3, title: '3-day streak bonus' },
  { days: 7, points: sproutPointValues.milestone7, title: '7-day streak bonus' },
  { days: 14, points: sproutPointValues.milestone14, title: '14-day streak bonus' },
  { days: 21, points: sproutPointValues.milestone21, title: '21-day streak bonus' }
])
